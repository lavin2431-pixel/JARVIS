import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type LiveOrbMode = 'idle' | 'connecting' | 'listening' | 'speaking' | 'searching' | 'muted' | 'error';

export interface AnchorPoint {
  x: number;
  y: number;
  visible: boolean;
}

export interface OrbAnchors {
  topLeft: AnchorPoint;
  topRight: AnchorPoint;
  bottomLeft: AnchorPoint;
  bottomRight: AnchorPoint;
}

interface LiveMode3DSceneProps {
  orbMode: LiveOrbMode;
  audioEnergy: number; // 0..1
  statusRibbonText: string;
  onAnchorsUpdate?: (anchors: OrbAnchors) => void;
  className?: string;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _projAnchors: Array<{ key: keyof OrbAnchors; local: THREE.Vector3 }> = [
  { key: 'topLeft', local: new THREE.Vector3(-1.38, 0.96, 0.35) },
  { key: 'topRight', local: new THREE.Vector3(1.38, 0.92, 0.3) },
  { key: 'bottomLeft', local: new THREE.Vector3(-1.42, -0.78, 0.25) },
  { key: 'bottomRight', local: new THREE.Vector3(1.42, -0.78, 0.25) },
];

function createRibbonTextTexture(
  text: string,
  renderer: THREE.WebGLRenderer,
  accentHex = '#FFD54F'
): THREE.CanvasTexture {
  const width = 2048;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);

    // Translucent dark obsidian band with thin glowing edge lines
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, 'rgba(10, 10, 12, 0.0)');
    grad.addColorStop(0.14, 'rgba(14, 15, 19, 0.82)');
    grad.addColorStop(0.5, 'rgba(20, 21, 26, 0.92)');
    grad.addColorStop(0.86, 'rgba(14, 15, 19, 0.82)');
    grad.addColorStop(1, 'rgba(10, 10, 12, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 10, width, height - 20);

    // Crisp metallic gold edge borders
    ctx.strokeStyle = 'rgba(255, 200, 75, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 18);
    ctx.lineTo(width, 18);
    ctx.moveTo(0, height - 18);
    ctx.lineTo(width, height - 18);
    ctx.stroke();

    // Repeated luminous tracking text around the curved band
    ctx.font = '600 34px "JetBrains Mono", "Space Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F5EFE2';
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 10;

    const unit = `   ${text}   •   `;
    const unitWidth = Math.max(ctx.measureText(unit).width, 400);
    let x = 0;
    while (x < width + unitWidth) {
      ctx.fillText(unit, x, height / 2 + 1);
      x += unitWidth;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.needsUpdate = true;
  return tex;
}

function createFloorGlowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 208, 70, 0.58)');
    grad.addColorStop(0.28, 'rgba(255, 165, 20, 0.28)');
    grad.addColorStop(0.62, 'rgba(180, 110, 10, 0.08)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 248, 210, 1)');
    grad.addColorStop(0.25, 'rgba(255, 205, 70, 0.9)');
    grad.addColorStop(0.6, 'rgba(255, 150, 20, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildChamberGridLines(): THREE.LineSegments {
  const positions: number[] = [];
  const colors: number[] = [];

  const W = 8.4; // half width
  const H = 4.6; // half height
  const Z_NEAR = 5.5;
  const Z_FAR = -9.5;
  const DIV_X = 14;
  const DIV_Y = 8;
  const DIV_Z = 12;

  const baseColor = new THREE.Color('#4a4a4e');
  const goldTint = new THREE.Color('#8a6b2e');
  const cNear = new THREE.Color();
  const cFar = new THREE.Color();

  const pushSeg = (
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    fade = 1.0,
    warm = 0.0
  ) => {
    positions.push(x1, y1, z1, x2, y2, z2);
    cNear.copy(baseColor).lerp(goldTint, warm).multiplyScalar(fade);
    const zRatio1 = THREE.MathUtils.clamp((z1 - Z_FAR) / (Z_NEAR - Z_FAR), 0, 1);
    const zRatio2 = THREE.MathUtils.clamp((z2 - Z_FAR) / (Z_NEAR - Z_FAR), 0, 1);
    const f1 = fade * (0.28 + 0.72 * zRatio1);
    const f2 = fade * (0.28 + 0.72 * zRatio2);
    cNear.copy(baseColor).lerp(goldTint, warm).multiplyScalar(f1);
    cFar.copy(baseColor).lerp(goldTint, warm).multiplyScalar(f2);
    colors.push(cNear.r, cNear.g, cNear.b, cFar.r, cFar.g, cFar.b);
  };

  // Floor & Ceiling lines running deep into Z
  for (let i = 0; i <= DIV_X; i++) {
    const x = -W + (2 * W * i) / DIV_X;
    const centerWarm = 1 - Math.abs(x) / W;
    pushSeg(x, -H, Z_NEAR, x, -H, Z_FAR, 0.72, centerWarm * 0.45);
    pushSeg(x, H, Z_NEAR, x, H, Z_FAR, 0.56, centerWarm * 0.25);
  }
  // Cross lines on Floor & Ceiling
  for (let j = 0; j <= DIV_Z; j++) {
    const z = Z_FAR + ((Z_NEAR - Z_FAR) * j) / DIV_Z;
    pushSeg(-W, -H, z, W, -H, z, 0.65, 0.22);
    pushSeg(-W, H, z, W, H, z, 0.52, 0.14);
  }

  // Left & Right Wall lines
  for (let i = 0; i <= DIV_Y; i++) {
    const y = -H + (2 * H * i) / DIV_Y;
    pushSeg(-W, y, Z_NEAR, -W, y, Z_FAR, 0.6, 0.18);
    pushSeg(W, y, Z_NEAR, W, y, Z_FAR, 0.6, 0.18);
  }
  for (let j = 0; j <= DIV_Z; j++) {
    const z = Z_FAR + ((Z_NEAR - Z_FAR) * j) / DIV_Z;
    pushSeg(-W, -H, z, -W, H, z, 0.54, 0.15);
    pushSeg(W, -H, z, W, H, z, 0.54, 0.15);
  }

  // Back wall crisp recessed box grid
  for (let i = 0; i <= DIV_X; i++) {
    const x = -W + (2 * W * i) / DIV_X;
    pushSeg(x, -H, Z_FAR, x, H, Z_FAR, 0.42, 0.12);
  }
  for (let i = 0; i <= DIV_Y; i++) {
    const y = -H + (2 * H * i) / DIV_Y;
    pushSeg(-W, y, Z_FAR, W, y, Z_FAR, 0.42, 0.12);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  return new THREE.LineSegments(geo, mat);
}

const PLASMA_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  varying float vNoise;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3D(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
        mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x),
        f.y
      ),
      mix(
        mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
        mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3D(p);
      p = p * 2.05 + vec3(0.31, 0.17, 0.53);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vLocalPos = normalize(position);
    float n = fbm(vLocalPos * 3.1 + vec3(uTime * 0.24, -uTime * 0.19, uTime * 0.15));
    float ridge = 1.0 - abs(n * 2.0 - 1.0);
    vNoise = ridge;
    float disp = (n - 0.5) * (0.045 + uEnergy * 0.11);
    vec3 displaced = position + normal * disp;
    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vViewPos = -mvPos.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PLASMA_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform vec3 uPrimaryColor;
  uniform vec3 uCoreColor;
  uniform vec3 uRimColor;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  varying float vNoise;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3D(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
        mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x),
        f.y
      ),
      mix(
        mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
        mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x),
        f.y
      ),
      f.z
    );
  }

  void main() {
    vec3 viewDir = normalize(vViewPos);
    float ndv = clamp(abs(dot(normalize(vNormal), viewDir)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.2);

    vec3 p1 = vLocalPos * 4.2 + vec3(uTime * 0.28, -uTime * 0.21, uTime * 0.16);
    vec3 p2 = vLocalPos * 5.8 - vec3(uTime * 0.18, uTime * 0.27, -uTime * 0.12);
    float w1 = abs(noise3D(p1) * 2.0 - 1.0);
    float w2 = abs(noise3D(p2) * 2.0 - 1.0);

    // Thin incandescent molten filament ribbons
    float filament1 = smoothstep(0.16, 0.0, w1);
    float filament2 = smoothstep(0.14, 0.0, w2);
    float vein = clamp(filament1 * 0.9 + filament2 * 0.75 + pow(vNoise, 4.0) * 0.45, 0.0, 1.6);

    vec3 col = mix(uPrimaryColor * 0.16, uPrimaryColor * 1.15, vein);
    col += uCoreColor * pow(vein, 2.4) * (0.65 + uEnergy * 0.7);
    col += uRimColor * fresnel * (1.1 + uEnergy * 0.55);

    float alpha = clamp(0.14 + vein * 0.62 + fresnel * 0.85, 0.0, 0.98);
    gl_FragColor = vec4(col, alpha);
  }
`;

export const LiveMode3DScene: React.FC<LiveMode3DSceneProps> = ({
  orbMode,
  audioEnergy,
  statusRibbonText,
  onAnchorsUpdate,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const orbModeRef = useRef<LiveOrbMode>(orbMode);
  const audioEnergyRef = useRef<number>(audioEnergy);
  const onAnchorsUpdateRef = useRef(onAnchorsUpdate);
  const statusTextureUpdaterRef = useRef<((text: string, accent: string) => void) | null>(null);

  orbModeRef.current = orbMode;
  audioEnergyRef.current = audioEnergy;
  onAnchorsUpdateRef.current = onAnchorsUpdate;

  // Update curved ribbon texture dynamically whenever live status label changes
  useEffect(() => {
    const accent = orbMode === 'error' ? '#FF3B30' : orbMode === 'searching' ? '#FFE27A' : '#FFD54F';
    statusTextureUpdaterRef.current?.(statusRibbonText, accent);
  }, [statusRibbonText, orbMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL strictly for rendering cost pacing
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param) || '');
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040406');
    scene.fog = new THREE.FogExp2('#040406', 0.052);

    const camera = new THREE.PerspectiveCamera(44, width / Math.max(height, 1), 0.1, 80);
    camera.position.set(0, 0.25, 7.6);
    camera.lookAt(0, -0.05, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Procedural Studio Environment Map
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Balanced warm/cool lighting rig
    const hemiLight = new THREE.HemisphereLight('#8ca0bd', '#2d2108', 0.55);
    scene.add(hemiLight);

    const keyLight = new THREE.PointLight('#ffd25d', 28, 22, 1.5);
    keyLight.position.set(0, 0.1, 1.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#ffb000', 1.4);
    rimLight.position.set(-4, 5, -5);
    scene.add(rimLight);

    // 1. 3D Perspective Wireframe Chamber
    const chamberGrid = buildChamberGridLines();
    scene.add(chamberGrid);

    // Glowing golden pool on the floor directly beneath the orb
    const floorGlowTex = createFloorGlowTexture();
    const floorGlowMat = new THREE.MeshBasicMaterial({
      map: floorGlowTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), floorGlowMat);
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.set(0, -4.54, 0);
    scene.add(floorGlow);

    // Subtle secondary ambient reflection halo directly under orb
    const subGlowMat = new THREE.MeshBasicMaterial({
      map: floorGlowTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const subGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), subGlowMat);
    subGlow.position.set(0, 0, -0.8);
    scene.add(subGlow);

    // 2. Hero 3D Plasma Orb Composite Group
    const orbGroup = new THREE.Group();
    orbGroup.position.set(0, 0.12, 0);
    scene.add(orbGroup);

    // Inner incandescent core
    const innerCoreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.2 },
        uPrimaryColor: { value: new THREE.Color('#ffaa00') },
        uCoreColor: { value: new THREE.Color('#fff5cf') },
        uRimColor: { value: new THREE.Color('#ffd046') },
      },
      vertexShader: PLASMA_VERTEX_SHADER,
      fragmentShader: PLASMA_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
    });
    const innerCore = new THREE.Mesh(new THREE.SphereGeometry(0.94, 48, 48), innerCoreMat);
    orbGroup.add(innerCore);

    // Primary swirling plasma membrane
    const plasmaMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.2 },
        uPrimaryColor: { value: new THREE.Color('#ffb81c') },
        uCoreColor: { value: new THREE.Color('#fff8d6') },
        uRimColor: { value: new THREE.Color('#ffdd6b') },
      },
      vertexShader: PLASMA_VERTEX_SHADER,
      fragmentShader: PLASMA_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const plasmaSphere = new THREE.Mesh(new THREE.SphereGeometry(1.32, 64, 64), plasmaMat);
    plasmaSphere.renderOrder = 2;
    orbGroup.add(plasmaSphere);

    // Outer optical containment shell
    const glassShellMat = new THREE.MeshPhysicalMaterial({
      color: '#ffd670',
      emissive: '#3d2400',
      emissiveIntensity: 0.45,
      metalness: 0.15,
      roughness: 0.18,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      clearcoat: 1.0,
    });
    const glassShell = new THREE.Mesh(new THREE.SphereGeometry(1.38, 40, 40), glassShellMat);
    glassShell.renderOrder = 3;
    orbGroup.add(glassShell);

    // Tilted glowing orbital plasma rings
    const orbitalRingsGroup = new THREE.Group();
    orbGroup.add(orbitalRingsGroup);

    const ringConfigs = [
      { r: 1.54, tube: 0.011, rx: 0.55, ry: 0.22, rz: 0.18, speed: 0.45, opacity: 0.78 },
      { r: 1.66, tube: 0.008, rx: -0.68, ry: 0.4, rz: 0.5, speed: -0.35, opacity: 0.6 },
      { r: 1.44, tube: 0.013, rx: 1.08, ry: -0.35, rz: 0.2, speed: 0.58, opacity: 0.72 },
      { r: 1.78, tube: 0.006, rx: 0.28, ry: 0.85, rz: -0.6, speed: -0.28, opacity: 0.46 },
      { r: 1.88, tube: 0.005, rx: -0.25, ry: -0.62, rz: 0.88, speed: 0.22, opacity: 0.34 },
    ];
    const ringEntries: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; speed: number; axis: number }> = [];
    ringConfigs.forEach((cfg, idx) => {
      const mat = new THREE.MeshBasicMaterial({
        color: idx % 2 === 0 ? '#ffd86b' : '#ffb000',
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(cfg.r, cfg.tube, 10, 128), mat);
      mesh.rotation.set(cfg.rx, cfg.ry, cfg.rz);
      orbitalRingsGroup.add(mesh);
      ringEntries.push({ mesh, mat, speed: cfg.speed, axis: idx });
    });

    // Two thin glowing equatorial accent arcs outside the sphere
    const arcGeo = new THREE.TorusGeometry(2.08, 0.007, 8, 96, Math.PI * 0.62);
    const arcMat1 = new THREE.MeshBasicMaterial({
      color: '#ffcf4d',
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arc1 = new THREE.Mesh(arcGeo, arcMat1);
    arc1.rotation.set(Math.PI * 0.05, 0.2, Math.PI * 0.78);
    orbGroup.add(arc1);

    const arc2 = new THREE.Mesh(arcGeo, arcMat1.clone());
    arc2.rotation.set(-Math.PI * 0.08, -0.35, -Math.PI * 0.22);
    orbGroup.add(arc2);

    // 3. Curved 3D Orbital Text Ribbon Bands (signature element from reference!)
    const protocolTex = createRibbonTextTexture('J.A.R.V.I.S. MARK VI  //  STARK AI PROTOCOL', renderer, '#FFD54F');
    const ribbonGeo1 = new THREE.CylinderGeometry(1.94, 1.94, 0.26, 72, 1, true);
    const ribbonMat1 = new THREE.MeshBasicMaterial({
      map: protocolTex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ribbon1 = new THREE.Mesh(ribbonGeo1, ribbonMat1);
    ribbon1.rotation.set(0.24, 0.4, -0.14);
    ribbon1.renderOrder = 5;
    orbGroup.add(ribbon1);

    let statusTex = createRibbonTextTexture(statusRibbonText, renderer, '#FFD54F');
    const ribbonGeo2 = new THREE.CylinderGeometry(2.06, 2.06, 0.25, 72, 1, true);
    const ribbonMat2 = new THREE.MeshBasicMaterial({
      map: statusTex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ribbon2 = new THREE.Mesh(ribbonGeo2, ribbonMat2);
    ribbon2.rotation.set(-0.22, -0.6, 0.26);
    ribbon2.renderOrder = 5;
    orbGroup.add(ribbon2);

    statusTextureUpdaterRef.current = (newText: string, accent: string) => {
      const nextTex = createRibbonTextTexture(newText, renderer, accent);
      ribbonMat2.map = nextTex;
      ribbonMat2.needsUpdate = true;
      statusTex.dispose();
      statusTex = nextTex;
    };

    // 4. Golden Swirling Energy Particle Field
    const PARTICLE_COUNT = 640;
    const pPositions = new Float32Array(PARTICLE_COUNT * 3);
    const pColors = new Float32Array(PARTICLE_COUNT * 3);
    const goldA = new THREE.Color('#fff1bd');
    const goldB = new THREE.Color('#ffb000');
    const tempCol = new THREE.Color();

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const r = 1.05 + Math.pow(Math.random(), 0.72) * 1.48;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pPositions[i * 3 + 2] = r * Math.cos(phi);
      tempCol.copy(goldA).lerp(goldB, Math.random());
      pColors[i * 3] = tempCol.r;
      pColors[i * 3 + 1] = tempCol.g;
      pColors[i * 3 + 2] = tempCol.b;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));

    const particleTex = createParticleTexture();
    const pMat = new THREE.PointsMaterial({
      size: 0.068,
      map: particleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const particles = new THREE.Points(pGeo, pMat);
    particles.frustumCulled = false;
    orbGroup.add(particles);

    // Interactive Pointer Parallax & Drag-to-Orbit (smooth damped)
    let isDragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let targetOrbitY = 0;
    let targetOrbitX = 0;
    let currentOrbitY = 0;
    let currentOrbitX = 0;
    let pointerNormX = 0;
    let pointerNormY = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNormX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      pointerNormY = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
      if (isDragging) {
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        targetOrbitY = THREE.MathUtils.clamp(targetOrbitY + dx * 0.0055, -0.75, 0.75);
        targetOrbitX = THREE.MathUtils.clamp(targetOrbitX + dy * 0.0045, -0.45, 0.45);
      }
    };
    const onPointerUp = () => {
      isDragging = false;
    };
    const onDoubleClick = () => {
      targetOrbitX = 0;
      targetOrbitY = 0;
    };

    const el = renderer.domElement;
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    el.addEventListener('dblclick', onDoubleClick);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    el.addEventListener('webglcontextlost', onContextLost);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Pre-warm shaders once on GPU devices
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Animation loop with software-WebGL pacing
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let smoothEnergy = 0.12;
    let lastAnchorPush = 0;

    const targetPrimary = new THREE.Color('#ffb81c');
    const targetCore = new THREE.Color('#fff8d6');
    const targetRim = new THREE.Color('#ffdd6b');

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl && gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const delta = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;
      elapsed += delta;

      const mode = orbModeRef.current;
      const rawEnergy = audioEnergyRef.current;

      // Target visual energy & palette by mode
      let baseEnergy = 0.14;
      let speedMul = 1.0;
      if (mode === 'speaking') {
        baseEnergy = 0.62;
        speedMul = 1.85;
        targetPrimary.set('#ffcc33');
        targetCore.set('#fffbe6');
        targetRim.set('#ffe27a');
      } else if (mode === 'searching') {
        baseEnergy = 0.56;
        speedMul = 2.35;
        targetPrimary.set('#ffcf3d');
        targetCore.set('#ffffff');
        targetRim.set('#ffe89a');
      } else if (mode === 'connecting') {
        baseEnergy = 0.32;
        speedMul = 1.45;
        targetPrimary.set('#f5a623');
        targetCore.set('#ffefc2');
        targetRim.set('#ffd052');
      } else if (mode === 'error') {
        baseEnergy = 0.35;
        speedMul = 0.85;
        targetPrimary.set('#e04434');
        targetCore.set('#ffd4cc');
        targetRim.set('#ff5b4d');
      } else if (mode === 'muted') {
        baseEnergy = 0.06;
        speedMul = 0.55;
        targetPrimary.set('#9c7a36');
        targetCore.set('#d9c9a0');
        targetRim.set('#b88e3d');
      } else {
        baseEnergy = 0.2;
        speedMul = 1.0;
        targetPrimary.set('#ffb81c');
        targetCore.set('#fff6cf');
        targetRim.set('#ffda6b');
      }

      const desiredEnergy = Math.max(baseEnergy, rawEnergy);
      smoothEnergy = THREE.MathUtils.damp(smoothEnergy, desiredEnergy, 6.5, delta);

      // Update plasma shaders
      plasmaMat.uniforms.uTime.value = elapsed * (0.85 + speedMul * 0.45);
      plasmaMat.uniforms.uEnergy.value = smoothEnergy;
      plasmaMat.uniforms.uPrimaryColor.value.lerp(targetPrimary, Math.min(1, delta * 5));
      plasmaMat.uniforms.uCoreColor.value.lerp(targetCore, Math.min(1, delta * 5));
      plasmaMat.uniforms.uRimColor.value.lerp(targetRim, Math.min(1, delta * 5));

      innerCoreMat.uniforms.uTime.value = elapsed * (1.1 + speedMul * 0.55);
      innerCoreMat.uniforms.uEnergy.value = smoothEnergy;
      innerCoreMat.uniforms.uPrimaryColor.value.copy(plasmaMat.uniforms.uPrimaryColor.value);
      innerCoreMat.uniforms.uCoreColor.value.copy(plasmaMat.uniforms.uCoreColor.value);
      innerCoreMat.uniforms.uRimColor.value.copy(plasmaMat.uniforms.uRimColor.value);

      // Gentle breathing scale & vertical hover
      const pulseScale = 1 + Math.sin(elapsed * 2.1) * 0.018 + smoothEnergy * 0.065;
      orbGroup.scale.setScalar(pulseScale);
      orbGroup.position.y = 0.12 + Math.sin(elapsed * 1.15) * 0.07;

      // Rotate plasma, rings, ribbons & particles
      plasmaSphere.rotation.y += delta * 0.16 * speedMul;
      plasmaSphere.rotation.x = Math.sin(elapsed * 0.4) * 0.18;
      innerCore.rotation.y -= delta * 0.25 * speedMul;

      ringEntries.forEach((entry) => {
        entry.mesh.rotation.z += delta * entry.speed * speedMul;
        entry.mesh.rotation.y += delta * entry.speed * 0.42 * speedMul;
        entry.mat.color.copy(plasmaMat.uniforms.uRimColor.value);
      });

      arc1.rotation.z += delta * 0.14 * speedMul;
      arc2.rotation.z -= delta * 0.18 * speedMul;

      // Continuously scroll text along the 3D ribbons
      protocolTex.offset.x += delta * 0.048 * speedMul;
      statusTex.offset.x -= delta * 0.056 * speedMul;
      ribbon1.rotation.y = 0.4 + Math.sin(elapsed * 0.22) * 0.18;
      ribbon2.rotation.y = -0.6 - Math.cos(elapsed * 0.19) * 0.16;

      particles.rotation.y += delta * 0.095 * speedMul;
      particles.rotation.x = Math.sin(elapsed * 0.18) * 0.12;
      pMat.size = 0.062 + smoothEnergy * 0.032;

      // Floor & aura pulse synced to orb energy
      floorGlowMat.opacity = 0.65 + smoothEnergy * 0.35;
      subGlowMat.opacity = 0.22 + smoothEnergy * 0.24;
      keyLight.intensity = 22 + smoothEnergy * 24;
      keyLight.color.copy(plasmaMat.uniforms.uRimColor.value);

      // Smooth pointer parallax + drag-to-orbit camera
      const desiredX = targetOrbitX + pointerNormY * 0.12;
      const desiredY = targetOrbitY + pointerNormX * 0.22;
      currentOrbitX = THREE.MathUtils.damp(currentOrbitX, desiredX, 4.2, delta);
      currentOrbitY = THREE.MathUtils.damp(currentOrbitY, desiredY, 4.2, delta);

      const camRadius = 7.65;
      camera.position.x = Math.sin(currentOrbitY) * camRadius;
      camera.position.z = Math.cos(currentOrbitY) * Math.cos(currentOrbitX) * camRadius;
      camera.position.y = 0.24 + Math.sin(currentOrbitX) * 2.2;
      camera.lookAt(0, 0.05, 0);

      renderer.render(scene, camera);

      // Project 3D perimeter anchors for DOM leader lines (~30fps max to avoid React churn)
      if (onAnchorsUpdateRef.current && now - lastAnchorPush > 32) {
        lastAnchorPush = now;
        const w = renderer.domElement.clientWidth || window.innerWidth;
        const h = renderer.domElement.clientHeight || window.innerHeight;
        orbGroup.updateMatrixWorld();
        const nextAnchors: any = {};
        for (const item of _projAnchors) {
          _vec3A.copy(item.local).applyMatrix4(orbGroup.matrixWorld).project(camera);
          nextAnchors[item.key] = {
            x: (_vec3A.x * 0.5 + 0.5) * w,
            y: (-_vec3A.y * 0.5 + 0.5) * h,
            visible: _vec3A.z < 1 && _vec3A.z > -1,
          };
        }
        onAnchorsUpdateRef.current(nextAnchors as OrbAnchors);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = window.requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('dblclick', onDoubleClick);
      el.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('resize', onResize);
      statusTextureUpdaterRef.current = null;

      scene.traverse((obj: any) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m: any) => {
            if (m.map) m.map.dispose();
            m.dispose();
          });
        }
      });
      envTex.dispose();
      floorGlowTex.dispose();
      particleTex.dispose();
      protocolTex.dispose();
      statusTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className={`absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing ${className}`}
      aria-label="Interactive 3D J.A.R.V.I.S. Plasma Core"
    />
  );
};

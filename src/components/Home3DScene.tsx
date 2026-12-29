import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type HomeOrbMode = 'idle' | 'listening' | 'speaking' | 'thinking' | 'searching' | 'offline';

export interface Home3DAnchors {
  coreTopRight: { x: number; y: number; dotX: number; dotY: number };
  coreBottomLeft: { x: number; y: number; dotX: number; dotY: number };
  micPedestal: { x: number; y: number };
  width: number;
  height: number;
}

interface Home3DSceneProps {
  mode: HomeOrbMode;
  audioLevel?: number;
  micHovered?: boolean;
  onAnchorsUpdate?: (anchors: Home3DAnchors) => void;
  onTiltUpdate?: (tiltX: number, tiltY: number) => void;
  onCoreClick?: () => void;
}

const CORE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;

  void main() {
    vLocalPos = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform vec3 uCoreColor;
  uniform vec3 uRimColor;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vViewDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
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
      v += a * noise(p);
      p = p * 2.05 + vec3(0.45, -0.32, 0.28);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.1);

    float t = uTime * (0.55 + uEnergy * 0.9);
    vec3 q = vLocalPos * 2.8 + vec3(t * 0.4, -t * 0.3, t * 0.25);
    float f = fbm(q);
    float filaments = pow(abs(sin((f * 6.0 + vLocalPos.y * 2.2 - t) * 1.6)), 5.0);
    float corePulse = 0.55 + 0.45 * sin(uTime * 1.7 + uEnergy * 2.0);

    float innerGlow = pow(max(dot(n, v), 0.0), 1.6);
    vec3 col = mix(vec3(0.24, 0.14, 0.03), uCoreColor, innerGlow * 0.9 + filaments * 0.7);
    col += uRimColor * fresnel * (1.25 + uEnergy * 0.55);
    col += vec3(1.0, 0.96, 0.80) * filaments * (0.5 + uEnergy * 0.65);

    float alpha = clamp(0.28 + innerGlow * 0.42 + fresnel * 0.55 + filaments * 0.4 + corePulse * 0.08, 0.0, 0.95);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Reusable module-scope math helpers (zero GC inside tick loop)
const _vAnchorA = new THREE.Vector3();
const _vAnchorB = new THREE.Vector3();
const _vAnchorMic = new THREE.Vector3();
const _vProj = new THREE.Vector3();

function projectToScreen(
  vec: THREE.Vector3,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number
): { x: number; y: number } {
  _vProj.copy(vec).project(camera);
  return {
    x: (_vProj.x * 0.5 + 0.5) * width,
    y: (-_vProj.y * 0.5 + 0.5) * height,
  };
}

function createRadialGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.38, midRgba);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const Home3DScene: React.FC<Home3DSceneProps> = ({
  mode,
  audioLevel = 0,
  micHovered = false,
  onAnchorsUpdate,
  onTiltUpdate,
  onCoreClick,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<HomeOrbMode>(mode);
  const audioRef = useRef<number>(audioLevel);
  const micHoveredRef = useRef<boolean>(micHovered);
  const onAnchorsUpdateRef = useRef(onAnchorsUpdate);
  const onTiltUpdateRef = useRef(onTiltUpdate);
  const onCoreClickRef = useRef(onCoreClick);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    audioRef.current = audioLevel;
  }, [audioLevel]);
  useEffect(() => {
    micHoveredRef.current = micHovered;
  }, [micHovered]);
  useEffect(() => {
    onAnchorsUpdateRef.current = onAnchorsUpdate;
  }, [onAnchorsUpdate]);
  useEffect(() => {
    onTiltUpdateRef.current = onTiltUpdate;
  }, [onTiltUpdate]);
  useEffect(() => {
    onCoreClickRef.current = onCoreClick;
  }, [onCoreClick]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#030406');
    scene.fog = new THREE.FogExp2('#030406', 0.048);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.35, 11.2);
    camera.lookAt(0, -0.35, 0);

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
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // Procedural Studio Environment Map (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Lighting rig (warm key + cool fill + amber rim)
    const keyLight = new THREE.DirectionalLight('#FFD97A', 2.4);
    keyLight.position.set(4, 6, 6);
    scene.add(keyLight);

    const fillLight = new THREE.HemisphereLight('#8CA4C8', '#261808', 0.75);
    scene.add(fillLight);

    const coreLight = new THREE.PointLight('#FFB830', 5.2, 18, 1.6);
    coreLight.position.set(0, -0.45, 0);
    scene.add(coreLight);

    const pedLight = new THREE.PointLight('#FFD54F', 2.6, 8, 1.8);
    pedLight.position.set(0, -2.55, 0.8);
    scene.add(pedLight);

    // Disposables registry
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    // --- 1. 3D PERSPECTIVE WIREFRAME FLOOR GRID ---
    const floorGroup = new THREE.Group();
    floorGroup.position.set(0, -3.15, 0);
    scene.add(floorGroup);

    const gridPositions: number[] = [];
    const gridExtentX = 24;
    const gridExtentZ = 22;
    const step = 1.25;
    for (let x = -gridExtentX; x <= gridExtentX; x += step) {
      gridPositions.push(x, 0, -gridExtentZ, x, 0, gridExtentZ);
    }
    for (let z = -gridExtentZ; z <= gridExtentZ; z += step) {
      gridPositions.push(-gridExtentX, 0, z, gridExtentX, 0, z);
    }
    const gridGeo = trackGeo(new THREE.BufferGeometry());
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
    const gridMat = trackMat(
      new THREE.LineBasicMaterial({
        color: '#6E5020',
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    const floorGrid = new THREE.LineSegments(gridGeo, gridMat);
    floorGroup.add(floorGrid);

    // Floor golden reflection pool
    const floorGlowTex = trackTex(
      createRadialGlowTexture('rgba(255, 200, 72, 0.42)', 'rgba(205, 130, 18, 0.14)')
    );
    const floorGlowGeo = trackGeo(new THREE.PlaneGeometry(13, 13));
    const floorGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: floorGlowTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const floorGlow = new THREE.Mesh(floorGlowGeo, floorGlowMat);
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.y = 0.02;
    floorGroup.add(floorGlow);

    // --- 2. HERO COMPOSITE 3D ARC REACTOR / ATOM CORE ---
    const coreRoot = new THREE.Group();
    coreRoot.position.set(-0.25, -0.45, 0);
    scene.add(coreRoot);

    // Halo sprite behind core
    const coreHaloTex = trackTex(
      createRadialGlowTexture('rgba(255, 215, 105, 0.65)', 'rgba(210, 130, 16, 0.18)')
    );
    const coreHaloMat = trackMat(
      new THREE.SpriteMaterial({
        map: coreHaloTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.78,
      })
    );
    const coreHalo = new THREE.Sprite(coreHaloMat);
    coreHalo.scale.set(6.8, 6.8, 1);
    coreRoot.add(coreHalo);

    // Inner incandescent nucleus
    const innerSunGeo = trackGeo(new THREE.SphereGeometry(0.46, 32, 32));
    const innerSunMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFF4C8',
        transparent: true,
        opacity: 0.94,
      })
    );
    const innerSun = new THREE.Mesh(innerSunGeo, innerSunMat);
    coreRoot.add(innerSun);

    // Mid plasma shell (custom GLSL shader)
    const plasmaGeo = trackGeo(new THREE.SphereGeometry(0.86, 48, 48));
    const plasmaMat = trackMat(
      new THREE.ShaderMaterial({
        vertexShader: CORE_VERTEX_SHADER,
        fragmentShader: CORE_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0.25 },
          uCoreColor: { value: new THREE.Color('#FFB830') },
          uRimColor: { value: new THREE.Color('#FFE88A') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const plasmaShell = new THREE.Mesh(plasmaGeo, plasmaMat);
    coreRoot.add(plasmaShell);

    // Outer optical Fresnel sphere
    const outerGlassGeo = trackGeo(new THREE.SphereGeometry(1.74, 48, 48));
    const outerGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#FFB830',
        roughness: 0.14,
        metalness: 0.1,
        transparent: true,
        opacity: 0.12,
        clearcoat: 1.0,
        depthWrite: false,
        side: THREE.FrontSide,
      })
    );
    const outerGlass = new THREE.Mesh(outerGlassGeo, outerGlassMat);
    outerGlass.renderOrder = 3;
    coreRoot.add(outerGlass);

    // Outer geodesic wireframe lattice sphere
    const latticeGeo = trackGeo(new THREE.IcosahedronGeometry(1.88, 2));
    const latticeWireGeo = trackGeo(new THREE.WireframeGeometry(latticeGeo));
    const latticeMat = trackMat(
      new THREE.LineBasicMaterial({
        color: '#E6AF48',
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const latticeMesh = new THREE.LineSegments(latticeWireGeo, latticeMat);
    coreRoot.add(latticeMesh);

    // Tilted concentric orbital torus rings + glowing orbiting energy nodes
    const ringConfigs = [
      { r: 2.38, tube: 0.018, rx: Math.PI / 2.2, ry: 0.14, rz: 0.18, speed: 0.35, color: '#FFD870' },
      { r: 2.02, tube: 0.022, rx: 0.85, ry: 0.55, rz: 0.25, speed: -0.52, color: '#FFB830' },
      { r: 1.66, tube: 0.02, rx: -0.68, ry: 0.92, rz: -0.4, speed: 0.68, color: '#FFE99D' },
      { r: 1.24, tube: 0.026, rx: 1.25, ry: -0.35, rz: 0.5, speed: -0.84, color: '#FFD257' },
      { r: 0.96, tube: 0.015, rx: 0.35, ry: 1.15, rz: -0.8, speed: 1.05, color: '#FFF0B8' },
    ];
    const rings: Array<{ group: THREE.Group; speed: number; axisTilt: number }> = [];
    const nodeGeo = trackGeo(new THREE.SphereGeometry(0.055, 12, 12));
    ringConfigs.forEach((cfg, idx) => {
      const g = new THREE.Group();
      g.rotation.set(cfg.rx, cfg.ry, cfg.rz);
      const tGeo = trackGeo(new THREE.TorusGeometry(cfg.r, cfg.tube, 12, 96));
      const tMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.color,
          emissive: cfg.color,
          emissiveIntensity: idx === 0 ? 1.25 : 1.75,
          metalness: 0.92,
          roughness: 0.18,
          transparent: true,
          opacity: 0.86,
        })
      );
      g.add(new THREE.Mesh(tGeo, tMat));

      // Orbiting bright bead
      const beadMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: '#FFF6D4',
        })
      );
      const bead = new THREE.Mesh(nodeGeo, beadMat);
      bead.position.set(cfg.r, 0, 0);
      g.add(bead);

      if (idx < 3) {
        const bead2 = new THREE.Mesh(nodeGeo, beadMat);
        bead2.position.set(-cfg.r, 0, 0);
        bead2.scale.setScalar(0.7);
        g.add(bead2);
      }

      coreRoot.add(g);
      rings.push({ group: g, speed: cfg.speed, axisTilt: idx % 2 === 0 ? 1 : -1 });
    });

    // Spherical golden particle dust cloud around core
    const particleCount = 480;
    const pPositions = new Float32Array(particleCount * 3);
    const pColors = new Float32Array(particleCount * 3);
    const colorBright = new THREE.Color('#FFF0B8');
    const colorAmber = new THREE.Color('#FFB020');
    for (let i = 0; i < particleCount; i++) {
      const radius = 0.95 + Math.pow(Math.random(), 0.72) * 2.15;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      pPositions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      pPositions[i * 3 + 2] = radius * Math.cos(phi);
      const mixC = Math.random();
      const c = colorAmber.clone().lerp(colorBright, mixC);
      pColors[i * 3] = c.r;
      pColors[i * 3 + 1] = c.g;
      pColors[i * 3 + 2] = c.b;
    }
    const particleGeo = trackGeo(new THREE.BufferGeometry());
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
    const particleMat = trackMat(
      new THREE.PointsMaterial({
        size: 0.048,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const particles = new THREE.Points(particleGeo, particleMat);
    coreRoot.add(particles);

    // --- 3. 3D SYMMETRICAL AUDIO WAVEFORM WINGS ---
    const waveSamples = 110;
    const waveLayers: Array<{
      line: THREE.Line;
      positions: Float32Array;
      phaseOffset: number;
      ampScale: number;
    }> = [];
    for (let l = 0; l < 3; l++) {
      const posArr = new Float32Array(waveSamples * 3);
      const wGeo = trackGeo(new THREE.BufferGeometry());
      wGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const wMat = trackMat(
        new THREE.LineBasicMaterial({
          color: l === 0 ? '#FFE28A' : l === 1 ? '#FFB830' : '#A66F14',
          transparent: true,
          opacity: l === 0 ? 0.56 : l === 1 ? 0.36 : 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const line = new THREE.Line(wGeo, wMat);
      line.position.set(0, 0, -0.35 - l * 0.28);
      coreRoot.add(line);
      waveLayers.push({
        line,
        positions: posArr,
        phaseOffset: l * 1.45,
        ampScale: 1 - l * 0.2,
      });
    }

    // --- 4. 3D GLOWING FLOOR MICROPHONE PEDESTAL ---
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.set(-0.25, -3.14, 1.35);
    scene.add(pedestalGroup);

    const baseGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.78, 0.16, 48));
    const baseMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#17191F',
        metalness: 0.9,
        roughness: 0.28,
      })
    );
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = 0.08;
    pedestalGroup.add(baseMesh);

    const rimTorusGeo = trackGeo(new THREE.TorusGeometry(0.64, 0.028, 16, 64));
    const rimTorusMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#FFD54F',
        emissive: '#FFB000',
        emissiveIntensity: 2.2,
        metalness: 0.8,
        roughness: 0.2,
      })
    );
    const rimTorus = new THREE.Mesh(rimTorusGeo, rimTorusMat);
    rimTorus.rotation.x = Math.PI / 2;
    rimTorus.position.y = 0.165;
    pedestalGroup.add(rimTorus);

    const discGeo = trackGeo(new THREE.CircleGeometry(0.56, 48));
    const discMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFB830',
        transparent: true,
        opacity: 0.36,
      })
    );
    const discMesh = new THREE.Mesh(discGeo, discMat);
    discMesh.rotation.x = -Math.PI / 2;
    discMesh.position.y = 0.168;
    pedestalGroup.add(discMesh);

    // Pedestal floating aura column
    const columnGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 0.9, 32, 1, true));
    const columnMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFD54F',
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const columnMesh = new THREE.Mesh(columnGeo, columnMat);
    columnMesh.position.y = 0.62;
    pedestalGroup.add(columnMesh);

    // --- 5. CURVED 3D OVERHEAD VISOR ARC ---
    const visorArcGroup = new THREE.Group();
    visorArcGroup.position.set(0, 3.22, 1.4);
    scene.add(visorArcGroup);

    const curvePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const angle = (u - 0.5) * 1.18;
      curvePts.push(new THREE.Vector3(Math.sin(angle) * 10.5, (1 - Math.cos(angle)) * 2.15, (Math.cos(angle) - 1) * 4.4));
    }
    const arcCurve = new THREE.CatmullRomCurve3(curvePts);
    const arcTubeGeo = trackGeo(new THREE.TubeGeometry(arcCurve, 48, 0.025, 8, false));
    const arcTubeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFD54F',
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const arcTube = new THREE.Mesh(arcTubeGeo, arcTubeMat);
    visorArcGroup.add(arcTube);

    // Subtle secondary inner golden rail for true 3D thickness
    const arcTubeLower = new THREE.Mesh(arcTubeGeo, trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFB020',
        transparent: true,
        opacity: 0.25,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ));
    arcTubeLower.position.set(0, -0.18, -0.22);
    visorArcGroup.add(arcTubeLower);

    // Ambient chamber golden dust embers drifting gently in 3D space
    const emberCount = 160;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i++) {
      emberPos[i * 3] = (Math.random() - 0.5) * 18;
      emberPos[i * 3 + 1] = -3.1 + Math.random() * 7.6;
      emberPos[i * 3 + 2] = -6 + Math.random() * 10;
    }
    const emberGeo = trackGeo(new THREE.BufferGeometry());
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = trackMat(
      new THREE.PointsMaterial({
        color: '#FFD875',
        size: 0.042,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const embers = new THREE.Points(emberGeo, emberMat);
    scene.add(embers);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // --- INTERACTIVE ORBIT & PARALLAX ---
    let pointerNormX = 0;
    let pointerNormY = 0;
    let dragYaw = 0;
    let dragPitch = 0;
    let isDragging = false;
    let lastClientX = 0;
    let lastClientY = 0;
    let downX = 0;
    let downY = 0;
    let smoothYaw = 0;
    let smoothPitch = 0;
    let smoothEnergy = 0.25;
    let smoothHover = 0;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNormX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNormY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      if (isDragging) {
        const dx = e.clientX - lastClientX;
        const dy = e.clientY - lastClientY;
        lastClientX = e.clientX;
        lastClientY = e.clientY;
        dragYaw = Math.max(-0.55, Math.min(0.55, dragYaw - dx * 0.0045));
        dragPitch = Math.max(-0.28, Math.min(0.32, dragPitch + dy * 0.0038));
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      isDragging = true;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (isDragging) {
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (dist < 6 && onCoreClickRef.current) {
          // Only trigger core click if near center sphere area
          const rect = container.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.46;
          const cy = rect.top + rect.height * 0.56;
          if (Math.hypot(e.clientX - cx, e.clientY - cy) < Math.min(rect.width, rect.height) * 0.22) {
            onCoreClickRef.current();
          }
        }
      }
      isDragging = false;
    };

    const handleDoubleClick = () => {
      dragYaw = 0;
      dragPitch = 0;
    };

    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('dblclick', handleDoubleClick);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    let currentW = width;
    let currentH = height;
    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 320);
      const nh = Math.max(container.clientHeight, 320);
      currentW = nw;
      currentH = nh;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    resizeObserver.observe(container);

    // Animation loop (with software WebGL pacing via afterDraw)
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastAnchorEmit = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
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

    function tick(now: number) {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const curMode = modeRef.current;
      const targetEnergy =
        curMode === 'speaking'
          ? 0.92
          : curMode === 'thinking' || curMode === 'searching'
          ? 0.8
          : curMode === 'listening'
          ? 0.65
          : curMode === 'offline'
          ? 0.08
          : 0.28;

      smoothEnergy = THREE.MathUtils.damp(smoothEnergy, targetEnergy + audioRef.current * 0.6, 5.0, dt);
      smoothHover = THREE.MathUtils.damp(smoothHover, micHoveredRef.current ? 1 : 0, 7.0, dt);

      // Update plasma shader
      plasmaMat.uniforms.uTime.value = elapsed;
      plasmaMat.uniforms.uEnergy.value = smoothEnergy;

      // Rotate reactor layers
      const speedMult = 1 + smoothEnergy * 1.15;
      rings.forEach((r, idx) => {
        r.group.rotation.z += r.speed * speedMult * dt;
        r.group.rotation.x += Math.sin(elapsed * 0.4 + idx) * 0.08 * dt * r.axisTilt;
      });
      latticeMesh.rotation.y += 0.14 * speedMult * dt;
      latticeMesh.rotation.x -= 0.06 * speedMult * dt;
      particles.rotation.y -= 0.11 * speedMult * dt;
      particles.rotation.z += 0.04 * dt;

      // Core breathing scale
      const pulse = 1 + Math.sin(elapsed * (2.2 + smoothEnergy * 1.8)) * (0.025 + smoothEnergy * 0.035);
      innerSun.scale.setScalar(pulse);
      coreHalo.scale.setScalar(6.5 + smoothEnergy * 1.3 + Math.sin(elapsed * 1.8) * 0.25);
      coreLight.intensity = 4.6 + smoothEnergy * 2.8;

      // Update pedestal hover glow
      rimTorusMat.emissiveIntensity = 2.0 + smoothHover * 1.4 + Math.sin(elapsed * 2.5) * 0.22;
      columnMat.opacity = 0.08 + smoothHover * 0.12 + smoothEnergy * 0.04;
      discMat.opacity = 0.32 + smoothHover * 0.26;
      pedLight.intensity = 2.4 + smoothHover * 2.0;

      // Update horizontal 3D audio waveform wings
      const waveAmpBase = 0.18 + smoothEnergy * 0.85;
      waveLayers.forEach((wl) => {
        const arr = wl.positions;
        for (let i = 0; i < waveSamples; i++) {
          const u = i / (waveSamples - 1);
          const x = (u - 0.5) * 11.4;
          const distFromCenter = Math.abs(x);
          const envelope = Math.exp(-Math.pow((distFromCenter - 1.5) / 2.9, 2)) * (1 - Math.exp(-Math.pow(distFromCenter / 1.15, 2)));
          const wave =
            Math.sin(x * 3.8 - elapsed * (2.6 + smoothEnergy * 2.5) + wl.phaseOffset) * 0.6 +
            Math.sin(x * 8.4 + elapsed * 3.9 - wl.phaseOffset) * 0.3 +
            Math.cos(x * 14.0 - elapsed * 5.1) * 0.15;
          arr[i * 3] = x;
          arr[i * 3 + 1] = wave * envelope * waveAmpBase * wl.ampScale;
          arr[i * 3 + 2] = Math.sin(x * 0.9 + elapsed * 0.7) * 0.18;
        }
        wl.line.geometry.attributes.position.needsUpdate = true;
      });

      // Drift ambient embers upward smoothly
      const eArr = emberGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < emberCount; i++) {
        eArr[i * 3 + 1] += (0.14 + (i % 5) * 0.03) * dt;
        if (eArr[i * 3 + 1] > 4.5) eArr[i * 3 + 1] = -3.1;
      }
      emberGeo.attributes.position.needsUpdate = true;

      // Smooth camera orbit + pointer parallax
      const targetYaw = dragYaw + pointerNormX * 0.16;
      const targetPitch = dragPitch + pointerNormY * 0.075;
      smoothYaw = THREE.MathUtils.damp(smoothYaw, targetYaw, 4.2, dt);
      smoothPitch = THREE.MathUtils.damp(smoothPitch, targetPitch, 4.2, dt);

      if (onTiltUpdateRef.current) {
        onTiltUpdateRef.current(smoothYaw, smoothPitch);
      }

      const radius = 11.2;
      camera.position.x = Math.sin(smoothYaw) * radius;
      camera.position.y = 0.35 + Math.sin(smoothPitch) * 2.6;
      camera.position.z = Math.cos(smoothYaw) * radius;
      camera.lookAt(-0.15, -0.45, 0);

      renderer.render(scene, camera);

      // Export projected anchors (~30fps) for crisp SVG leader lines & interactive 3D mic overlay
      if (onAnchorsUpdateRef.current && now - lastAnchorEmit > 32) {
        lastAnchorEmit = now;
        _vAnchorA.set(coreRoot.position.x + 1.55, coreRoot.position.y + 1.48, 0.2);
        _vAnchorB.set(coreRoot.position.x - 1.55, coreRoot.position.y - 1.25, 0.2);
        _vAnchorMic.set(pedestalGroup.position.x, pedestalGroup.position.y + 0.72, pedestalGroup.position.z);

        const dotTR = projectToScreen(_vAnchorA, camera, currentW, currentH);
        const dotBL = projectToScreen(_vAnchorB, camera, currentW, currentH);
        const micPt = projectToScreen(_vAnchorMic, camera, currentW, currentH);

        onAnchorsUpdateRef.current({
          coreTopRight: {
            dotX: dotTR.x,
            dotY: dotTR.y,
            x: dotTR.x + 54,
            y: dotTR.y - 36,
          },
          coreBottomLeft: {
            dotX: dotBL.x,
            dotY: dotBL.y,
            x: dotBL.x - 56,
            y: dotBL.y + 34,
          },
          micPedestal: micPt,
          width: currentW,
          height: currentH,
        });
      }

      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      container.removeEventListener('dblclick', handleDoubleClick);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing select-none"
      aria-label="Interactive 3D J.A.R.V.I.S. Arc Reactor Core"
    />
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Camera,
  Eye,
  EyeOff,
  FlipHorizontal,
  Hand,
  Laptop,
  MousePointer2,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  X,
  ArrowUpDown,
  MoveHorizontal,
  Play,
} from 'lucide-react';
import { acquireCameraStream, attachStreamToVideo, diagnoseCameraError } from '../utils/cameraStream';
import {
  HAND_CONNECTIONS,
  HandGestureEngine,
  HandGestureType,
  HandLandmark3D,
} from '../utils/handGestureEngine';
import { laptopBridgeClient } from '../utils/laptopBridge';
import { audioManager } from '../utils/audio';

interface HandGesture3DModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLaptopConnected: boolean;
  currentUserEmail?: string;
  onOpenDevices?: () => void;
}

interface ActionLogEntry {
  id: string;
  label: string;
  time: string;
  dispatched: boolean;
}

const GESTURE_LABELS: Record<HandGestureType, string> = {
  NONE: 'Waiting for Hand',
  OPEN_PALM: 'Neutral Hover / Clutch',
  POINT: 'Smooth Cursor Glide',
  PINCH_LEFT: 'Left Click Pinch',
  PINCH_RIGHT: 'Right Click Pinch',
  SCROLL: 'Two-Finger Scroll',
  FIST: 'Play / Pause Hold',
  THUMBS_UP: 'Volume Up',
  THUMBS_DOWN: 'Volume Down',
  SWIPE_LEFT: 'Swipe Left (Prev Tab)',
  SWIPE_RIGHT: 'Swipe Right (Next Tab)',
};

const UP_VEC = new THREE.Vector3(0, 1, 0);

export const HandGesture3DModal: React.FC<HandGesture3DModalProps> = ({
  isOpen,
  onClose,
  isLaptopConnected,
  currentUserEmail,
  onOpenDevices,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detachVideoRef = useRef<(() => void) | null>(null);
  const engineRef = useRef<HandGestureEngine | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string>('');
  const [isCameraReady, setIsCameraReady] = useState<boolean>(false);
  const [engineStatus, setEngineStatus] = useState<string>('Initializing 3D hand tracker...');
  const [trackingMode, setTrackingMode] = useState<'mediapipe' | 'optical-fallback'>('optical-fallback');
  const [showCameraPip, setShowCameraPip] = useState<boolean>(true);
  const [showSettings, setShowSettings] = useState<boolean>(true);

  // Control toggles & calibration
  const [sendToLaptop, setSendToLaptop] = useState<boolean>(isLaptopConnected);
  const [enableCursor, setEnableCursor] = useState<boolean>(true);
  const [enableClicks, setEnableClicks] = useState<boolean>(true);
  const [enableScroll, setEnableScroll] = useState<boolean>(true);
  const [enableSwipes, setEnableSwipes] = useState<boolean>(true);
  const [enableMediaKeys, setEnableMediaKeys] = useState<boolean>(true);
  const [smoothness, setSmoothness] = useState<number>(0.68);
  const [sensitivity, setSensitivity] = useState<number>(1.4);

  // HUD live readout (throttled state updates so WebGL stays 60fps silky)
  const [activeGesture, setActiveGesture] = useState<HandGestureType>('NONE');
  const [handDetected, setHandDetected] = useState<boolean>(false);
  const [cursorReadout, setCursorReadout] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [actionLog, setActionLog] = useState<ActionLogEntry[]>([]);

  // Live refs read inside animation loop (zero stale closures!)
  const sendToLaptopRef = useRef(sendToLaptop);
  const isLaptopConnectedRef = useRef(isLaptopConnected);
  const emailRef = useRef(currentUserEmail);
  const facingModeRef = useRef(facingMode);
  const smoothnessRef = useRef(smoothness);
  const showCameraPipRef = useRef(showCameraPip);
  const togglesRef = useRef({
    cursor: enableCursor,
    clicks: enableClicks,
    scroll: enableScroll,
    swipes: enableSwipes,
    media: enableMediaKeys,
  });

  useEffect(() => { sendToLaptopRef.current = sendToLaptop; }, [sendToLaptop]);
  useEffect(() => {
    isLaptopConnectedRef.current = isLaptopConnected;
    if (isLaptopConnected) setSendToLaptop(true);
  }, [isLaptopConnected]);
  useEffect(() => { emailRef.current = currentUserEmail; }, [currentUserEmail]);
  useEffect(() => { facingModeRef.current = facingMode; }, [facingMode]);
  useEffect(() => { smoothnessRef.current = smoothness; }, [smoothness]);
  useEffect(() => { showCameraPipRef.current = showCameraPip; }, [showCameraPip]);
  useEffect(() => {
    togglesRef.current = {
      cursor: enableCursor,
      clicks: enableClicks,
      scroll: enableScroll,
      swipes: enableSwipes,
      media: enableMediaKeys,
    };
  }, [enableCursor, enableClicks, enableScroll, enableSwipes, enableMediaKeys]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.smoothing = smoothness;
      engineRef.current.sensitivity = sensitivity;
    }
  }, [smoothness, sensitivity]);

  // Action cooldown & gesture state refs
  const dispatchStateRef = useRef({
    lastCursorSentMs: 0,
    lastCursorX: -1,
    lastCursorY: -1,
    wasPinchingLeft: false,
    wasPinchingRight: false,
    lastLeftClickMs: 0,
    lastRightClickMs: 0,
    lastScrollSentMs: 0,
    lastSwipeSentMs: 0,
    fistStartMs: 0,
    fistFired: false,
    thumbStartMs: 0,
    thumbFiredMs: 0,
    lastThumbDir: '' as '' | 'up' | 'down',
    lastHudSyncMs: 0,
    rippleStrength: 0,
    rippleColorHex: 0xffd54f,
    targetCursorX: 0.5,
    targetCursorY: 0.5,
    smoothCursorX: 0.5,
    smoothCursorY: 0.5,
    latestLandmarks: [] as HandLandmark3D[],
    handVisible: false,
    gesture: 'NONE' as HandGestureType,
    pinchStrength: 0,
  });

  const pushLog = useCallback((label: string, dispatched: boolean) => {
    const time = new Date().toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' });
    setActionLog((prev) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label, time, dispatched },
      ...prev.slice(0, 3),
    ]);
  }, []);

  const dispatchLaptopAction = useCallback(
    (action: string, params: Record<string, any>, logLabel?: string) => {
      const canSend = sendToLaptopRef.current && isLaptopConnectedRef.current;
      if (canSend) {
        laptopBridgeClient.executeAction(action, params, emailRef.current).catch(() => {});
      }
      if (logLabel) {
        pushLog(logLabel, canSend);
      }
    },
    [pushLog]
  );

  const stopCamera = useCallback(() => {
    if (detachVideoRef.current) {
      detachVideoRef.current();
      detachVideoRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraReady(false);
  }, []);

  const startCamera = useCallback(
    async (preferred: 'user' | 'environment' = facingMode) => {
      stopCamera();
      setCameraError('');
      setIsCameraReady(false);
      try {
        const acquired = await acquireCameraStream({
          preferredFacing: preferred,
          width: 640,
          height: 480,
        });
        const track = acquired.stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            if (streamRef.current === acquired.stream) {
              setIsCameraReady(false);
            }
          };
        }
        streamRef.current = acquired.stream;
        setFacingMode(acquired.facingMode);
        if (videoRef.current) {
          detachVideoRef.current = attachStreamToVideo(
            videoRef.current,
            acquired.stream,
            () => setIsCameraReady(true)
          );
        }
        audioManager.playHudChirp('startup');
      } catch (err) {
        setCameraError(diagnoseCameraError(err));
        setIsCameraReady(false);
        audioManager.playHudChirp('alert');
      }
    },
    [facingMode, stopCamera]
  );

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Camera & HandGestureEngine lifecycle
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      engineRef.current?.dispose();
      engineRef.current = null;
      return;
    }

    const engine = new HandGestureEngine();
    engine.smoothing = smoothness;
    engine.sensitivity = sensitivity;
    engineRef.current = engine;

    engine.init((msg) => setEngineStatus(msg)).then((m) => {
      if (engineRef.current === engine) {
        setTrackingMode(m);
      }
    });

    startCamera(facingMode);

    return () => {
      stopCamera();
      engine.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Main Three.js 3D Holographic Hand + Virtual Screen Scene
  useEffect(() => {
    if (!isOpen || !mountRef.current) return;
    const container = mountRef.current;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040508');
    scene.fog = new THREE.FogExp2('#040508', 0.085);

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 60);
    camera.position.set(0, 0.3, 6.2);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const gl = renderer.getContext();
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererStr);

    // Lighting
    const ambient = new THREE.AmbientLight(0xffe0a0, 0.55);
    scene.add(ambient);
    const keyLight = new THREE.PointLight(0xffd54f, 18, 22);
    keyLight.position.set(2.5, 3.2, 4.5);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0xff9800, 10, 18);
    rimLight.position.set(-3.2, -1.5, 2.5);
    scene.add(rimLight);

    // Subtle 3D Perspective Chamber Floor Grid
    const floorGrid = new THREE.GridHelper(18, 24, 0xffc845, 0x3b2a0a);
    floorGrid.position.y = -2.2;
    const gridMats = Array.isArray(floorGrid.material) ? floorGrid.material : [floorGrid.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.28;
    });
    scene.add(floorGrid);

    // Floating 3D Holographic Virtual Laptop Screen Plane
    const screenW = 5.4;
    const screenH = 3.1;
    const screenGroup = new THREE.Group();
    screenGroup.position.set(0, 0.15, -0.8);
    scene.add(screenGroup);

    const screenGeo = new THREE.PlaneGeometry(screenW, screenH);
    const screenMat = new THREE.MeshBasicMaterial({
      color: 0xffb830,
      transparent: true,
      opacity: 0.045,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenGroup.add(screenMesh);

    const screenEdgesGeo = new THREE.EdgesGeometry(screenGeo);
    const screenEdgesMat = new THREE.LineBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0.42,
    });
    const screenFrame = new THREE.LineSegments(screenEdgesGeo, screenEdgesMat);
    screenGroup.add(screenFrame);

    // 3D Floating Corner Reticles on Virtual Screen
    const subtleGridLines: THREE.BufferGeometry[] = [];
    for (let i = -2; i <= 2; i++) {
      if (i === 0) continue;
      const gx = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3((screenW / 6) * i, -screenH / 2, 0.01),
        new THREE.Vector3((screenW / 6) * i, screenH / 2, 0.01),
      ]);
      subtleGridLines.push(gx);
      screenGroup.add(
        new THREE.Line(gx, new THREE.LineBasicMaterial({ color: 0xffb830, transparent: true, opacity: 0.08 }))
      );
    }

    // Smooth 3D Precision Cursor Reticle on the Virtual Laptop Screen
    const cursorGroup = new THREE.Group();
    cursorGroup.position.set(0, 0.15, -0.68);
    scene.add(cursorGroup);

    const cursorCoreGeo = new THREE.SphereGeometry(0.065, 20, 20);
    const cursorCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff5c0 });
    const cursorCore = new THREE.Mesh(cursorCoreGeo, cursorCoreMat);
    cursorGroup.add(cursorCore);

    const cursorRingGeo = new THREE.RingGeometry(0.11, 0.145, 36);
    const cursorRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const cursorRing = new THREE.Mesh(cursorRingGeo, cursorRingMat);
    cursorGroup.add(cursorRing);

    const cursorOuterGeo = new THREE.RingGeometry(0.19, 0.205, 48);
    const cursorOuterMat = new THREE.MeshBasicMaterial({
      color: 0xffb000,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const cursorOuter = new THREE.Mesh(cursorOuterGeo, cursorOuterMat);
    cursorGroup.add(cursorOuter);

    // Expanding Click/Pinch Shockwave Ripple
    const rippleGeo = new THREE.RingGeometry(0.12, 0.19, 48);
    const rippleMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat);
    cursorGroup.add(rippleMesh);

    // Articulated 3D Holographic Hand Skeleton (21 joints + 21 bones)
    const handGroup = new THREE.Group();
    scene.add(handGroup);

    const jointGeo = new THREE.SphereGeometry(0.055, 16, 16);
    const tipGeo = new THREE.SphereGeometry(0.072, 18, 18);
    const jointMat = new THREE.MeshStandardMaterial({
      color: 0xffd54f,
      emissive: 0xffa000,
      emissiveIntensity: 0.9,
      metalness: 0.8,
      roughness: 0.22,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0xfff6d0,
      emissive: 0xffd54f,
      emissiveIntensity: 1.5,
      metalness: 0.6,
      roughness: 0.15,
    });
    const pinchTipMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x38bdf8,
      emissiveIntensity: 2.0,
      metalness: 0.5,
      roughness: 0.1,
    });

    const tipSet = new Set([4, 8, 12, 16, 20]);
    const jointMeshes: THREE.Mesh[] = Array.from({ length: 21 }, (_, i) => {
      const m = new THREE.Mesh(tipSet.has(i) ? tipGeo : jointGeo, tipSet.has(i) ? tipMat : jointMat);
      m.visible = false;
      handGroup.add(m);
      return m;
    });

    const boneGeo = new THREE.CylinderGeometry(0.018, 0.024, 1, 10);
    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xffc845,
      emissive: 0xff9800,
      emissiveIntensity: 0.68,
      metalness: 0.72,
      roughness: 0.28,
      transparent: true,
      opacity: 0.92,
    });
    const boneMeshes: THREE.Mesh[] = HAND_CONNECTIONS.map(() => {
      const m = new THREE.Mesh(boneGeo, boneMat);
      m.visible = false;
      handGroup.add(m);
      return m;
    });

    // Soft Glowing Palm Core Halo
    const palmGeo = new THREE.RingGeometry(0.14, 0.21, 32);
    const palmMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const palmRing = new THREE.Mesh(palmGeo, palmMat);
    palmRing.visible = false;
    handGroup.add(palmRing);

    // Smooth Decaying 3D Fingertip Motion Trail
    const trailCount = 28;
    const trailPositions = new Float32Array(trailCount * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    scene.add(trailLine);

    // Ambient Golden Dust Field
    const dustCount = 160;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 14;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 7;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 8 - 1.2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xffd54f,
      size: 0.035,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    // Pre-allocated vectors & quaternion for zero-GC animation loop
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const jointWorldPos: THREE.Vector3[] = Array.from({ length: 21 }, () => new THREE.Vector3());

    let rafId = 0;
    let softwareTimer = 0;
    let disposed = false;

    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const drawOverlay2D = (landmarks: HandLandmark3D[], gesture: HandGestureType, visible: boolean) => {
      const cvs = overlayCanvasRef.current;
      if (!cvs) return;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      if (!visible || landmarks.length < 21) return;

      ctx.strokeStyle = gesture === 'PINCH_LEFT' ? '#38BDF8' : 'rgba(255, 213, 79, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(landmarks[a].x * cvs.width, landmarks[a].y * cvs.height);
        ctx.lineTo(landmarks[b].x * cvs.width, landmarks[b].y * cvs.height);
      }
      ctx.stroke();

      for (let i = 0; i < 21; i++) {
        const isTip = tipSet.has(i);
        ctx.fillStyle = isTip ? '#FFF6CE' : '#FFB000';
        ctx.beginPath();
        ctx.arc(landmarks[i].x * cvs.width, landmarks[i].y * cvs.height, isTip ? 3.5 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const tSec = nowMs * 0.001;
      const st = dispatchStateRef.current;

      // 1) Process real webcam frame through HandGestureEngine
      const vid = videoRef.current;
      const eng = engineRef.current;
      if (vid && eng && vid.readyState >= 2 && vid.videoWidth > 0) {
        const frame = eng.processVideoFrame(vid, facingModeRef.current === 'user');
        if (frame.detected && frame.landmarks.length === 21) {
          st.handVisible = true;
          st.latestLandmarks = frame.landmarks;
          st.gesture = frame.gesture;
          st.pinchStrength = frame.pinchStrength;

          // Update target cursor (freeze comfortably during neutral open palm hover or right after swipe)
          if (frame.gesture !== 'OPEN_PALM' && frame.gesture !== 'FIST' && frame.gesture !== 'SWIPE_LEFT' && frame.gesture !== 'SWIPE_RIGHT') {
            st.targetCursorX = frame.cursorX;
            st.targetCursorY = frame.cursorY;
          }

          // Dispatch smooth laptop cursor & gesture events
          const tg = togglesRef.current;

          if (tg.cursor && (frame.gesture === 'POINT' || frame.gesture === 'PINCH_LEFT')) {
            const nx = Math.round(st.targetCursorX * 1000);
            const ny = Math.round(st.targetCursorY * 1000);
            const movedEnough = Math.abs(nx - st.lastCursorX) >= 4 || Math.abs(ny - st.lastCursorY) >= 4;
            if (movedEnough && nowMs - st.lastCursorSentMs >= 42) {
              st.lastCursorSentMs = nowMs;
              st.lastCursorX = nx;
              st.lastCursorY = ny;
              dispatchLaptopAction('move_cursor', { x: nx, y: ny, normalized: true });
            }
          }

          // Left click pinch (with double-pinch detection)
          if (tg.clicks) {
            const isPinchL = frame.gesture === 'PINCH_LEFT';
            if (isPinchL && !st.wasPinchingLeft) {
              const isDouble = nowMs - st.lastLeftClickMs < 420;
              st.lastLeftClickMs = nowMs;
              st.rippleStrength = 1;
              st.rippleColorHex = 0x38bdf8;
              audioManager.playHudChirp('click');
              dispatchLaptopAction(
                'mouse_click',
                { button: isDouble ? 'double' : 'left' },
                isDouble ? 'Double Click' : 'Left Click'
              );
            }
            st.wasPinchingLeft = isPinchL;

            const isPinchR = frame.gesture === 'PINCH_RIGHT';
            if (isPinchR && !st.wasPinchingRight && nowMs - st.lastRightClickMs > 450) {
              st.lastRightClickMs = nowMs;
              st.rippleStrength = 1;
              st.rippleColorHex = 0xf59e0b;
              audioManager.playHudChirp('click');
              dispatchLaptopAction('mouse_click', { button: 'right' }, 'Right Click');
            }
            st.wasPinchingRight = isPinchR;
          }

          // Two-finger smooth scroll
          if (tg.scroll && frame.gesture === 'SCROLL' && Math.abs(frame.scrollDeltaY) > 0.012 && nowMs - st.lastScrollSentMs > 95) {
            st.lastScrollSentMs = nowMs;
            const direction = frame.scrollDeltaY > 0 ? 'down' : 'up';
            st.rippleStrength = 0.65;
            st.rippleColorHex = 0xffd54f;
            dispatchLaptopAction('mouse_scroll', { direction, amount: 3 }, `Scroll ${direction.toUpperCase()}`);
          }

          // Open palm swipe left / right -> switch browser tab smoothly
          if (tg.swipes && frame.swipeEvent && nowMs - st.lastSwipeSentMs > 950) {
            st.lastSwipeSentMs = nowMs;
            st.rippleStrength = 1;
            st.rippleColorHex = 0xffe082;
            audioManager.playHudChirp('engage');
            const keys = frame.swipeEvent === 'right' ? ['ctrl', 'tab'] : ['ctrl', 'shift', 'tab'];
            dispatchLaptopAction(
              'hotkey',
              { keys },
              frame.swipeEvent === 'right' ? 'Swipe Right → Next Tab' : 'Swipe Left → Prev Tab'
            );
          }

          // Media keys: Fist hold -> Play/Pause, Thumbs Up/Down -> Volume
          if (tg.media) {
            if (frame.gesture === 'FIST') {
              if (!st.fistStartMs) st.fistStartMs = nowMs;
              if (!st.fistFired && nowMs - st.fistStartMs > 580) {
                st.fistFired = true;
                st.rippleStrength = 0.9;
                st.rippleColorHex = 0xffb000;
                audioManager.playHudChirp('response');
                dispatchLaptopAction('press_key', { key: 'space' }, 'Play / Pause');
              }
            } else {
              st.fistStartMs = 0;
              st.fistFired = false;
            }

            if (frame.gesture === 'THUMBS_UP' || frame.gesture === 'THUMBS_DOWN') {
              const dir = frame.gesture === 'THUMBS_UP' ? 'up' : 'down';
              if (st.lastThumbDir !== dir) {
                st.lastThumbDir = dir;
                st.thumbStartMs = nowMs;
              } else if (nowMs - st.thumbStartMs > 320 && nowMs - st.thumbFiredMs > 380) {
                st.thumbFiredMs = nowMs;
                st.rippleStrength = 0.7;
                st.rippleColorHex = 0x34d399;
                dispatchLaptopAction(
                  'press_key',
                  { key: dir === 'up' ? 'volume_up' : 'volume_down' },
                  dir === 'up' ? 'Volume Up' : 'Volume Down'
                );
              }
            } else {
              st.lastThumbDir = '';
              st.thumbStartMs = 0;
            }
          }
        } else if (frame.gesture === 'NONE') {
          st.handVisible = false;
          st.gesture = 'NONE';
          st.wasPinchingLeft = false;
          st.wasPinchingRight = false;
        }
      }

      // 2) Silky exponential smoothing for 3D virtual cursor
      const lerpAlpha = 0.2 + (1 - smoothnessRef.current) * 0.18;
      st.smoothCursorX += (st.targetCursorX - st.smoothCursorX) * lerpAlpha;
      st.smoothCursorY += (st.targetCursorY - st.smoothCursorY) * lerpAlpha;

      const worldCursorX = (st.smoothCursorX - 0.5) * screenW;
      const worldCursorY = (0.5 - st.smoothCursorY) * screenH + 0.15;
      cursorGroup.position.set(worldCursorX, worldCursorY, -0.66);
      cursorOuter.rotation.z = tSec * 0.9;
      cursorRing.scale.setScalar(1 - st.pinchStrength * 0.32 + Math.sin(tSec * 4) * 0.03);
      cursorRingMat.color.setHex(st.gesture === 'PINCH_LEFT' ? 0x38bdf8 : 0xffd54f);
      cursorCoreMat.color.setHex(st.gesture === 'PINCH_LEFT' ? 0xe0f2fe : 0xfff5c0);

      // Update ripple shockwave
      if (st.rippleStrength > 0.01) {
        st.rippleStrength *= 0.89;
        const rScale = 1 + (1 - st.rippleStrength) * 3.8;
        rippleMesh.scale.setScalar(rScale);
        rippleMat.opacity = st.rippleStrength * 0.85;
        rippleMat.color.setHex(st.rippleColorHex);
      } else {
        rippleMat.opacity = 0;
      }

      // Update 3D fingertip trail
      for (let i = trailCount - 1; i > 0; i--) {
        trailPositions[i * 3] = trailPositions[(i - 1) * 3];
        trailPositions[i * 3 + 1] = trailPositions[(i - 1) * 3 + 1];
        trailPositions[i * 3 + 2] = trailPositions[(i - 1) * 3 + 2];
      }
      trailPositions[0] = worldCursorX;
      trailPositions[1] = worldCursorY;
      trailPositions[2] = -0.62;
      trailGeo.attributes.position.needsUpdate = true;

      // 3) Subtle 3D parallax tilt tracking the hand/cursor
      const targetCamX = (st.smoothCursorX - 0.5) * 0.65;
      const targetCamY = 0.3 + (0.5 - st.smoothCursorY) * 0.35;
      camera.position.x += (targetCamX - camera.position.x) * 0.05;
      camera.position.y += (targetCamY - camera.position.y) * 0.05;
      camera.lookAt(0, 0.1, -0.5);
      screenGroup.rotation.y = (st.smoothCursorX - 0.5) * -0.09;
      screenGroup.rotation.x = (st.smoothCursorY - 0.5) * 0.07;

      // 4) Position 21 articulated 3D hand joints & bones
      if (st.handVisible && st.latestLandmarks.length === 21) {
        for (let i = 0; i < 21; i++) {
          const lm = st.latestLandmarks[i];
          const wx = (lm.x - 0.5) * 4.8;
          const wy = (0.5 - lm.y) * 3.1 + 0.12;
          const wz = 0.85 - (lm.z || 0) * 5.2;
          jointWorldPos[i].set(wx, wy, wz);
          jointMeshes[i].position.copy(jointWorldPos[i]);
          jointMeshes[i].visible = true;
          if (i === 4 || i === 8) {
            jointMeshes[i].material = st.gesture === 'PINCH_LEFT' ? pinchTipMat : tipMat;
          }
        }

        for (let i = 0; i < HAND_CONNECTIONS.length; i++) {
          const [a, b] = HAND_CONNECTIONS[i];
          tmpA.copy(jointWorldPos[a]);
          tmpB.copy(jointWorldPos[b]);
          tmpDir.subVectors(tmpB, tmpA);
          const len = tmpDir.length();
          if (len > 0.001) {
            boneMeshes[i].position.copy(tmpA).add(tmpB).multiplyScalar(0.5);
            boneMeshes[i].scale.set(1, len, 1);
            tmpQuat.setFromUnitVectors(UP_VEC, tmpDir.normalize());
            boneMeshes[i].quaternion.copy(tmpQuat);
            boneMeshes[i].visible = true;
          }
        }

        // Palm energy ring centered on landmark 9
        palmRing.visible = true;
        palmRing.position.copy(jointWorldPos[9]);
        palmRing.rotation.z = -tSec * 1.6;
        palmRing.scale.setScalar(1 + Math.sin(tSec * 3.5) * 0.08);
      } else {
        for (let i = 0; i < 21; i++) jointMeshes[i].visible = false;
        for (let i = 0; i < boneMeshes.length; i++) boneMeshes[i].visible = false;
        palmRing.visible = false;
      }

      // Gentle ambient dust drift
      dustPoints.rotation.y = tSec * 0.025;

      // 5) Draw 2D skeleton PIP overlay & throttle React state HUD updates (~12Hz)
      if (showCameraPipRef.current) {
        drawOverlay2D(st.latestLandmarks, st.gesture, st.handVisible);
      }

      if (nowMs - st.lastHudSyncMs > 85) {
        st.lastHudSyncMs = nowMs;
        setHandDetected(st.handVisible);
        setActiveGesture(st.gesture);
        setCursorReadout({
          x: Math.round(st.smoothCursorX * 100),
          y: Math.round(st.smoothCursorY * 100),
        });
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        softwareTimer = window.setTimeout(() => {
          rafId = window.requestAnimationFrame(tick);
        }, 28);
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
      window.cancelAnimationFrame(rafId);
      if (softwareTimer) window.clearTimeout(softwareTimer);
      screenGeo.dispose();
      screenMat.dispose();
      screenEdgesGeo.dispose();
      screenEdgesMat.dispose();
      subtleGridLines.forEach((g) => g.dispose());
      cursorCoreGeo.dispose();
      cursorCoreMat.dispose();
      cursorRingGeo.dispose();
      cursorRingMat.dispose();
      cursorOuterGeo.dispose();
      cursorOuterMat.dispose();
      rippleGeo.dispose();
      rippleMat.dispose();
      jointGeo.dispose();
      tipGeo.dispose();
      jointMat.dispose();
      tipMat.dispose();
      pinchTipMat.dispose();
      boneGeo.dispose();
      boneMat.dispose();
      palmGeo.dispose();
      palmMat.dispose();
      trailGeo.dispose();
      trailMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      renderer.dispose();
    };
  }, [isOpen, dispatchLaptopAction]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-[#040508] overflow-hidden select-none">
      {/* Full-Viewport 3D Holographic Hand & Virtual Screen Stage (No backdrop-blur over WebGL!) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Top Glass Header Bar */}
      <div className="fixed top-3 inset-x-3 sm:inset-x-5 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-2xl bg-[#0B0D12]/90 border border-[#FFD54F]/45 shadow-[0_12px_32px_rgba(0,0,0,0.85)]">
          <div className="w-8 h-8 rounded-xl bg-[#FFD54F]/15 border border-[#FFD54F]/60 flex items-center justify-center">
            <Hand className="w-4 h-4 text-[#FFD54F]" />
          </div>
          <div>
            <div className="text-xs sm:text-sm font-orbitron font-bold tracking-[0.12em] text-[#FFD54F]">
              3D HAND GESTURE CONTROL
            </div>
            <div className="text-[10px] font-mono-hud text-[#D7CEB4] flex items-center gap-2">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  handDetected ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-[#FFD54F]/60'
                }`}
              />
              <span>{handDetected ? GESTURE_LABELS[activeGesture] : engineStatus}</span>
              <span className="opacity-50 hidden sm:inline">•</span>
              <span className="hidden sm:inline opacity-80 tabular-nums">
                {cursorReadout.x}%, {cursorReadout.y}%
              </span>
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {/* Laptop Control Status / Toggle */}
          <button
            type="button"
            onClick={() => {
              if (!isLaptopConnected && onOpenDevices) {
                onOpenDevices();
              } else {
                setSendToLaptop((v) => !v);
                audioManager.playHudChirp('click');
              }
            }}
            className={`hud-3d-btn px-3 py-2 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
              isLaptopConnected && sendToLaptop
                ? '!border-emerald-400/80 text-emerald-300'
                : 'text-[#FFD54F]'
            }`}
            title={isLaptopConnected ? 'Toggle sending live gestures to laptop' : 'Connect Laptop Agent'}
          >
            <Laptop className="w-3.5 h-3.5" />
            <span>
              {isLaptopConnected
                ? sendToLaptop
                  ? 'Laptop Live ON'
                  : 'Preview Mode'
                : 'Pair Laptop'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="hud-3d-btn p-2 rounded-xl text-[#FFD54F] cursor-pointer"
            title="Toggle gesture settings"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowCameraPip((v) => !v)}
            className="hud-3d-btn p-2 rounded-xl text-[#FFD54F] cursor-pointer"
            title="Show/Hide Camera Feed"
          >
            {showCameraPip ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="hud-3d-btn px-3 py-2 rounded-xl !border-[#FF3B30]/55 text-[#FF8A80] flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
            title="Exit Hand Gesture Mode"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      {/* Live Camera Preview PIP (Bottom Left) */}
      <div
        className={`fixed bottom-4 left-3 sm:left-5 z-20 w-[210px] sm:w-[252px] rounded-2xl overflow-hidden bg-[#0B0D12]/95 border border-[#FFD54F]/45 shadow-[0_14px_38px_rgba(0,0,0,0.9)] transition-opacity duration-200 ${
          showCameraPip ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-white/10 text-[10px] font-mono-hud text-[#FFD54F]">
          <span className="flex items-center gap-1.5">
            <Camera className="w-3 h-3" />
            {trackingMode === 'mediapipe' ? '21-PT 3D TRACK' : 'OPTICAL TRACK'}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const next = facingMode === 'user' ? 'environment' : 'user';
                setFacingMode(next);
                startCamera(next);
              }}
              className="p-1 rounded hover:bg-white/10 text-[#FFD54F] cursor-pointer"
              title="Flip Camera"
            >
              <FlipHorizontal className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="p-1 rounded hover:bg-white/10 text-[#FFD54F] cursor-pointer"
              title="Retry Camera"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="relative aspect-[4/3] bg-black">
          {cameraError ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-3 text-center gap-2 text-[10px] text-[#FF8A80]">
              <p>{cameraError}</p>
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="px-2.5 py-1 rounded bg-[#FFD54F] text-[#07080A] font-bold cursor-pointer"
              >
                Retry Camera
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => e.currentTarget.play().catch(() => {})}
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              <canvas
                ref={overlayCanvasRef}
                width={256}
                height={192}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
              {!isCameraReady && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#07080A]/85 text-[#FFD54F] text-[10px] font-mono-hud gap-1.5">
                  <span className="w-5 h-5 rounded-full border-2 border-[#FFD54F]/30 border-t-[#FFD54F] animate-spin" />
                  <span>Starting camera...</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Right Calibration & Gesture Guide Drawer */}
      {showSettings && (
        <aside className="fixed top-[72px] right-3 sm:right-5 bottom-4 z-20 w-[260px] sm:w-[276px] rounded-2xl bg-[#0B0D12]/90 border border-[#FFD54F]/40 shadow-[0_18px_48px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden pointer-events-auto">
          <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between">
            <span className="text-[11px] font-orbitron font-bold tracking-[0.1em] text-[#FFD54F]">
              GESTURE MATRIX
            </span>
            <span className="text-[10px] font-mono-hud text-[#D7CEB4]">
              {isLaptopConnected && sendToLaptop ? 'LIVE' : 'SANDBOX'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
            {/* Sliders */}
            <div className="space-y-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <div className="flex justify-between text-[10px] font-mono-hud text-[#D7CEB4] mb-1">
                  <span>3D Smoothness</span>
                  <span className="text-[#FFD54F]">{Math.round(smoothness * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.95}
                  step={0.05}
                  value={smoothness}
                  onChange={(e) => setSmoothness(Number(e.target.value))}
                  className="w-full accent-[#FFD54F] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-[10px] font-mono-hud text-[#D7CEB4] mb-1">
                  <span>Reach Sensitivity</span>
                  <span className="text-[#FFD54F]">{sensitivity.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={2.1}
                  step={0.05}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                  className="w-full accent-[#FFD54F] cursor-pointer"
                />
              </div>
            </div>

            {/* Feature Toggles */}
            <div className="grid grid-cols-1 gap-1.5">
              {[
                { label: 'Index Point → Smooth Cursor', icon: MousePointer2, val: enableCursor, set: setEnableCursor },
                { label: 'Pinch → Click / Right-Click', icon: Hand, val: enableClicks, set: setEnableClicks },
                { label: 'Two Fingers → Smooth Scroll', icon: ArrowUpDown, val: enableScroll, set: setEnableScroll },
                { label: 'Palm Swipe → Switch Tabs', icon: MoveHorizontal, val: enableSwipes, set: setEnableSwipes },
                { label: 'Fist / Thumbs → Media & Vol', icon: Volume2, val: enableMediaKeys, set: setEnableMediaKeys },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => item.set((v) => !v)}
                    className={`w-full px-2.5 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      item.val
                        ? 'bg-[#FFD54F]/12 border-[#FFD54F]/50 text-[#F5F2EB]'
                        : 'bg-white/[0.02] border-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    <span className="flex items-center gap-2 text-[10.5px]">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${item.val ? 'text-[#FFD54F]' : 'text-[#6B7280]'}`} />
                      <span>{item.label}</span>
                    </span>
                    <span
                      className={`text-[9px] font-mono-hud font-bold px-1.5 py-0.5 rounded ${
                        item.val ? 'bg-[#FFD54F] text-[#07080A]' : 'bg-white/10 text-[#9CA3AF]'
                      }`}
                    >
                      {item.val ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Quick Hint */}
            <div className="p-2.5 rounded-xl bg-[#FFD54F]/8 border border-[#FFD54F]/25 text-[10px] text-[#E8DFC5] space-y-1">
              <div className="font-semibold text-[#FFD54F] flex items-center gap-1.5">
                <Play className="w-3 h-3" /> Quick Tip
              </div>
              <p className="leading-relaxed opacity-90">
                Raise an <strong>open palm</strong> to freeze the cursor while repositioning your hand. Double-pinch thumb + index for double click.
              </p>
            </div>

            {/* Live Action Log */}
            <div className="space-y-1">
              <div className="text-[9.5px] font-mono-hud uppercase tracking-wider text-[#9CA3AF]">
                Recent Gesture Actions
              </div>
              {actionLog.length === 0 ? (
                <div className="text-[10px] text-[#6B7280] font-mono-hud italic py-1">
                  Move your hand in view to start…
                </div>
              ) : (
                actionLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white/[0.04] border border-white/10 text-[10px] font-mono-hud"
                  >
                    <span className={entry.dispatched ? 'text-emerald-300 truncate' : 'text-[#FFD54F] truncate'}>
                      {entry.label}
                    </span>
                    <span className="text-[#9CA3AF] shrink-0">{entry.time}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};

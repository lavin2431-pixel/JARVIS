import React, { useEffect, useRef, useState, useCallback } from 'react';
import { audioManager } from '../utils/audio';
import { safeFetchJson } from '../utils/safeFetch';
import { CvAnalysisResult, CvDetectedObject, ScreenDecisionResult } from '../types';
import {
  Camera,
  VideoOff,
  ScanSearch,
  FlipHorizontal,
  Radio,
  Sparkles,
  AlertCircle,
  MessageSquare,
  Monitor,
  MonitorOff,
  BrainCircuit,
  Upload,
  RefreshCw,
  X,
} from 'lucide-react';

interface PlasmaEnergyOrbProps {
  isSpeaking: boolean;
  isListening: boolean;
  isLoading: boolean;
  isSearching: boolean;
  isThinking: boolean;
  isHighPriority?: boolean;
  isVisionActive: boolean;
  isCameraActive?: boolean;
  isScreenActive?: boolean;
  visionMode?: 'off' | 'camera' | 'screen' | 'both';
  onToggleVision: (active: boolean) => void;
  onToggleCamera?: (active: boolean) => void;
  onToggleScreen?: (active: boolean) => void;
  onChangeVisionMode?: (mode: 'off' | 'camera' | 'screen' | 'both') => void;
  onOpenLiveVoice: (visionMode?: boolean | 'camera' | 'screen' | 'both') => void;
  onSendVisionMessage?: (text: string, image?: { data: string; mimeType: string; name: string }) => void;
  onLogActivity?: (tag: string, message: string) => void;
  onRegisterCaptureFn?: (fn: (() => { data: string; mimeType: string; name: string } | null) | null) => void;
}

export const PlasmaEnergyOrb: React.FC<PlasmaEnergyOrbProps> = ({
  isSpeaking,
  isListening,
  isLoading,
  isSearching,
  isThinking,
  isHighPriority: isHighPriorityProp = false,
  isVisionActive,
  isCameraActive: isCameraActiveProp,
  isScreenActive: isScreenActiveProp,
  visionMode: visionModeProp,
  onToggleVision,
  onToggleCamera,
  onToggleScreen,
  onChangeVisionMode,
  onOpenLiveVoice,
  onSendVisionMessage,
  onLogActivity,
  onRegisterCaptureFn,
}) => {
  const isOverdrive = Boolean(
    isHighPriorityProp ||
      isThinking ||
      isSpeaking ||
      (isListening && (isLoading || isSearching))
  );
  const isCoreActive = Boolean(isOverdrive || isListening || isLoading || isSearching);
  const isCamOn =
    typeof isCameraActiveProp === 'boolean'
      ? isCameraActiveProp
      : visionModeProp === 'camera' || visionModeProp === 'both' || (!visionModeProp && isVisionActive);
  const isScreenOn =
    typeof isScreenActiveProp === 'boolean'
      ? isScreenActiveProp
      : visionModeProp === 'screen' || visionModeProp === 'both';

  const effectiveVisionMode: 'off' | 'camera' | 'screen' | 'both' =
    isCamOn && isScreenOn ? 'both' : isScreenOn ? 'screen' : isCamOn ? 'camera' : 'off';
  const isFeedActive = isCamOn || isScreenOn;

  const setCameraActive = useCallback(
    (next: boolean) => {
      if (onToggleCamera) {
        onToggleCamera(next);
      } else if (onChangeVisionMode) {
        const computed = next && isScreenOn ? 'both' : next ? 'camera' : isScreenOn ? 'screen' : 'off';
        onChangeVisionMode(computed);
      } else {
        onToggleVision(next);
      }
    },
    [onToggleCamera, onChangeVisionMode, onToggleVision, isScreenOn]
  );

  const setScreenActive = useCallback(
    (next: boolean) => {
      if (onToggleScreen) {
        onToggleScreen(next);
      } else if (onChangeVisionMode) {
        const computed = isCamOn && next ? 'both' : next ? 'screen' : isCamOn ? 'camera' : 'off';
        onChangeVisionMode(computed);
      } else {
        onToggleVision(next);
      }
    },
    [onToggleScreen, onChangeVisionMode, onToggleVision, isCamOn]
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const preAcquiredScreenStreamRef = useRef<MediaStream | null>(null);
  const screenFileInputRef = useRef<HTMLInputElement | null>(null);
  const freqDataRef = useRef(new Uint8Array(64));

  const voiceSyncRef = useRef<HTMLSpanElement | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string>('');
  const [screenError, setScreenError] = useState<string>('');
  const [uploadedScreenUrl, setUploadedScreenUrl] = useState<string | null>(null);
  const [cvResult, setCvResult] = useState<CvAnalysisResult | null>(null);
  const [selectedObj, setSelectedObj] = useState<CvDetectedObject | null>(null);
  const [isScanningCv, setIsScanningCv] = useState<boolean>(false);
  const [autoScan, setAutoScan] = useState<boolean>(false);
  const [screenDecision, setScreenDecision] = useState<ScreenDecisionResult | null>(null);
  const [isAnalyzingScreen, setIsAnalyzingScreen] = useState<boolean>(false);
  const orbTiltRef = useRef<{ tx: number; ty: number; cx: number; cy: number }>({
    tx: 0,
    ty: 0,
    cx: 0,
    cy: 0,
  });
  const surgeRef = useRef<number>(0);
  const orbStageContainerRef = useRef<HTMLDivElement | null>(null);

  const captureCameraDataUrl = useCallback((): string | null => {
    const video = cameraVideoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(320, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(240, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    }
    return null;
  }, []);

  const captureScreenDataUrl = useCallback((): string | null => {
    const video = screenVideoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(320, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(240, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    }
    if (isScreenOn && uploadedScreenUrl) {
      return uploadedScreenUrl;
    }
    return null;
  }, [isScreenOn, uploadedScreenUrl]);

  // Capture composite dual-vision frame if both camera and screen are active, otherwise active feed
  const captureFrameDataUrl = useCallback((): string | null => {
    const camFrame = isCamOn ? captureCameraDataUrl() : null;
    const scrFrame = isScreenOn ? captureScreenDataUrl() : null;

    if (camFrame && scrFrame) {
      const scrVid = screenVideoRef.current;
      const camVid = cameraVideoRef.current;
      if (scrVid && scrVid.videoWidth > 0 && camVid && camVid.videoWidth > 0) {
        const out = document.createElement('canvas');
        out.width = 1280;
        out.height = 540;
        const ctx = out.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#07080A';
          ctx.fillRect(0, 0, out.width, out.height);
          ctx.drawImage(scrVid, 0, 28, 636, 512);
          ctx.drawImage(camVid, 644, 28, 636, 512);
          ctx.fillStyle = '#FFB000';
          ctx.font = 'bold 16px sans-serif';
          ctx.fillText('SHARED SCREEN', 14, 20);
          ctx.fillText('LIVE CAMERA VISION', 658, 20);
          return out.toDataURL('image/jpeg', 0.82);
        }
      }
      return scrFrame;
    }
    return scrFrame || camFrame;
  }, [isCamOn, isScreenOn, captureCameraDataUrl, captureScreenDataUrl]);

  // Register frame capture callback with App.tsx so chat queries can auto-attach live orb camera/screen frame
  useEffect(() => {
    if (!onRegisterCaptureFn) return;
    if (!isFeedActive) {
      onRegisterCaptureFn(null);
      return;
    }
    onRegisterCaptureFn(() => {
      const dataUrl = captureFrameDataUrl();
      if (!dataUrl) return null;
      const prefix =
        effectiveVisionMode === 'both'
          ? 'Dual-Screen-Camera'
          : effectiveVisionMode === 'screen'
          ? 'Screen-Frame'
          : 'Orb-Vision';
      return {
        data: dataUrl.split(',')[1],
        mimeType: 'image/jpeg',
        name: `${prefix}-${Date.now()}.jpg`,
      };
    });
    return () => onRegisterCaptureFn(null);
  }, [isFeedActive, effectiveVisionMode, captureFrameDataUrl, onRegisterCaptureFn]);

  // Independent stop helpers for Camera & Screen
  const stopCameraMedia = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
  }, []);

  const stopScreenMedia = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (preAcquiredScreenStreamRef.current) {
      preAcquiredScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      preAcquiredScreenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCameraMedia();
      setCameraError('');
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        cameraStreamRef.current = s;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = s;
          cameraVideoRef.current.play().catch(() => {});
        }
        onLogActivity?.('VISION_ACTIVE', 'Optical camera feed locked inside Center Orb');
      } catch {
        try {
          const fallback = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
          cameraStreamRef.current = fallback;
          if (cameraVideoRef.current) {
            cameraVideoRef.current.srcObject = fallback;
            cameraVideoRef.current.play().catch(() => {});
          }
          onLogActivity?.('VISION_ACTIVE', 'Optical camera feed initialized');
        } catch {
          setCameraError('Camera hardware unavailable or permission denied.');
          onLogActivity?.('VISION_ERR', 'Camera permission denied or unavailable');
        }
      }
    },
    [stopCameraMedia, onLogActivity]
  );

  const runScreenDecisionScan = useCallback(
    async (silent = false, frameOverride?: string) => {
      if (isAnalyzingScreen) return;
      const frame = frameOverride || captureScreenDataUrl();
      if (!frame) return;
      const mimeMatch = frame.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
      const detectedMime = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg';
      setIsAnalyzingScreen(true);
      if (!silent) {
        setScreenError('');
        audioManager.playHudChirp('engage');
      }
      try {
        const res = await safeFetchJson<ScreenDecisionResult & { success: boolean; error?: string }>(
          '/api/vision/screen-decide',
          {
            method: 'POST',
            body: JSON.stringify({
              imageBase64: frame,
              mimeType: detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime,
              saveMemory: !silent,
            }),
          }
        );
        if (res.ok && res.data?.success) {
          setScreenError('');
          setScreenDecision({
            screenSummary: res.data.screenSummary,
            detectedContext: res.data.detectedContext,
            recommendedDecision: res.data.recommendedDecision,
            actionSteps: Array.isArray(res.data.actionSteps) ? res.data.actionSteps : [],
            urgency: res.data.urgency || 'medium',
            suggestedTool: res.data.suggestedTool,
            modelUsed: res.data.modelUsed,
          });
          if (!silent) {
            audioManager.playHudChirp('response');
            onLogActivity?.(
              'SCREEN_DECISION',
              `${res.data.detectedContext}: ${res.data.recommendedDecision.slice(0, 72)}`
            );
          }
        } else if (!silent) {
          setScreenError(res.data?.error || res.error || 'Screen analysis failed. Click Scan & Decide to retry.');
          audioManager.playHudChirp('alert');
        }
      } catch (err: any) {
        if (!silent) {
          setScreenError(err?.message || 'Screen analysis failed. Click Scan & Decide to retry.');
        }
      } finally {
        setIsAnalyzingScreen(false);
      }
    },
    [isAnalyzingScreen, captureScreenDataUrl, onLogActivity]
  );

  const acquireDisplayMediaStream = useCallback(async (): Promise<MediaStream> => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('UNSUPPORTED');
    }
    try {
      return await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: 'always',
        } as any,
        audio: false,
      });
    } catch (firstErr: any) {
      if (firstErr?.name === 'NotAllowedError' || firstErr?.name === 'AbortError') {
        throw firstErr;
      }
      return await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    }
  }, []);

  const attachScreenStream = useCallback(
    (s: MediaStream) => {
      if (screenStreamRef.current && screenStreamRef.current !== s) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      setUploadedScreenUrl(null);
      setScreenError('');
      setScreenDecision(null);

      const vTrack = s.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => {
          stopScreenMedia();
          setScreenActive(false);
          onLogActivity?.('SCREEN_OFF', 'Screen Share ended by operator');
        };
      }

      screenStreamRef.current = s;
      const vid = screenVideoRef.current;
      if (vid) {
        let initialScanFired = false;
        const triggerInitialScan = () => {
          if (initialScanFired || screenStreamRef.current !== s) return;
          if (vid.videoWidth > 0 && vid.videoHeight > 0) {
            initialScanFired = true;
            runScreenDecisionScan(false);
          }
        };
        vid.onloadeddata = triggerInitialScan;
        vid.oncanplay = triggerInitialScan;
        vid.srcObject = s;
        vid.play().catch(() => {});
        setTimeout(triggerInitialScan, 1400);
      }
      onLogActivity?.('SCREEN_ACTIVE', 'Screen Share feed locked inside Center Orb');
    },
    [stopScreenMedia, setScreenActive, onLogActivity, runScreenDecisionScan]
  );

  const startScreenShare = useCallback(
    async (explicitClick = false) => {
      setScreenError('');
      setScreenDecision(null);

      if (preAcquiredScreenStreamRef.current) {
        const readyStream = preAcquiredScreenStreamRef.current;
        preAcquiredScreenStreamRef.current = null;
        attachScreenStream(readyStream);
        return;
      }

      stopScreenMedia();
      try {
        const s = await acquireDisplayMediaStream();
        attachScreenStream(s);
      } catch (err: any) {
        const name = err?.name || '';
        const msg = err?.message || '';
        if (msg === 'UNSUPPORTED') {
          setScreenError(
            'Android/Mobile browsers do not expose tab capture. Upload/paste a screenshot below OR open Laptop / Android Control for live remote screen vision.'
          );
        } else if (name === 'AbortError') {
          setScreenError(
            'Screen selection canceled. Click SHARE SCREEN NOW to select a window/tab, or upload a screenshot.'
          );
        } else if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'InvalidStateError') {
          setScreenError(
            explicitClick
              ? 'Screen share permission was blocked by browser/frame policy. Try SHARE SCREEN NOW in a full tab or upload/paste a screenshot.'
              : 'Click SHARE SCREEN NOW below to authorize browser screen capture (or upload a screenshot).'
          );
        } else {
          setScreenError(
            `Screen capture unavailable (${name || 'error'}). Click retry or upload a screenshot.`
          );
        }
        onLogActivity?.('SCREEN_NOTICE', 'Awaiting screen share authorization or screenshot');
      }
    },
    [acquireDisplayMediaStream, attachScreenStream, stopScreenMedia, onLogActivity]
  );

  const handleDirectScreenClick = useCallback(async () => {
    audioManager.playHudChirp('click');
    if (isScreenOn) {
      stopScreenMedia();
      setUploadedScreenUrl(null);
      setScreenError('');
      setScreenActive(false);
      return;
    }

    // Acquire getDisplayMedia synchronously inside the user click handler without disturbing camera!
    setScreenError('');
    try {
      const s = await acquireDisplayMediaStream();
      preAcquiredScreenStreamRef.current = s;
      setScreenActive(true);
    } catch (err: any) {
      const name = err?.name || '';
      const msg = err?.message || '';
      if (msg === 'UNSUPPORTED') {
        setScreenError(
          'Live browser tab capture is unavailable on this mobile/PWA browser. Use UPLOAD SCREENSHOT below so J.A.R.V.I.S. can inspect your screen.'
        );
      } else if (name === 'AbortError') {
        setScreenError(
          'Screen selection canceled. Click SHARE SCREEN NOW to pick a tab/window, or upload a screenshot.'
        );
      } else {
        setScreenError(
          'Browser/iframe blocked display capture permission. Click SHARE SCREEN NOW to retry or use UPLOAD SCREENSHOT.'
        );
      }
      setScreenActive(true);
    }
  }, [isScreenOn, acquireDisplayMediaStream, stopScreenMedia, setScreenActive]);

  const handleScreenImageUpload = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!rawDataUrl) return;
        const img = new Image();
        img.onload = () => {
          const maxDim = 1280;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((img.naturalWidth || 640) * scale));
          canvas.height = Math.max(1, Math.round((img.naturalHeight || 360) * scale));
          const ctx = canvas.getContext('2d');
          const normalizedUrl = ctx
            ? (ctx.drawImage(img, 0, 0, canvas.width, canvas.height), canvas.toDataURL('image/jpeg', 0.85))
            : rawDataUrl;
          stopScreenMedia();
          setScreenError('');
          setUploadedScreenUrl(normalizedUrl);
          onLogActivity?.('SCREEN_UPLOAD', `Analyzing uploaded screenshot (${file.name})`);
          runScreenDecisionScan(false, normalizedUrl);
        };
        img.onerror = () => {
          stopScreenMedia();
          setScreenError('');
          setUploadedScreenUrl(rawDataUrl);
          onLogActivity?.('SCREEN_UPLOAD', `Analyzing uploaded screenshot (${file.name})`);
          runScreenDecisionScan(false, rawDataUrl);
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    },
    [stopScreenMedia, onLogActivity, runScreenDecisionScan]
  );

  // Independent Camera lifecycle (never stops Screen Share!)
  useEffect(() => {
    if (!isCamOn) {
      setCvResult(null);
      setSelectedObj(null);
      setCameraError('');
      stopCameraMedia();
      return;
    }
    startCamera(facingMode);
    return () => stopCameraMedia();
  }, [isCamOn, facingMode, startCamera, stopCameraMedia]);

  // Independent Screen Share lifecycle (never stops Camera!)
  useEffect(() => {
    if (!isScreenOn) {
      setScreenDecision(null);
      setUploadedScreenUrl(null);
      setScreenError('');
      stopScreenMedia();
      return;
    }
    startScreenShare(false);
    return () => {
      if (!preAcquiredScreenStreamRef.current) {
        stopScreenMedia();
      }
    };
  }, [isScreenOn, startScreenShare, stopScreenMedia]);

  // Re-bind video elements when layout switches between single and dual split panes
  useEffect(() => {
    if (isCamOn && cameraStreamRef.current && cameraVideoRef.current) {
      if (cameraVideoRef.current.srcObject !== cameraStreamRef.current) {
        cameraVideoRef.current.srcObject = cameraStreamRef.current;
      }
      cameraVideoRef.current.play().catch(() => {});
    }
    if (isScreenOn && screenStreamRef.current && screenVideoRef.current) {
      if (screenVideoRef.current.srcObject !== screenStreamRef.current) {
        screenVideoRef.current.srcObject = screenStreamRef.current;
      }
      screenVideoRef.current.play().catch(() => {});
    }
  }, [isCamOn, isScreenOn]);

  useEffect(() => {
    if (!isFeedActive) setAutoScan(false);
  }, [isFeedActive]);

  const runOrbCvScan = useCallback(
    async (silent = false) => {
      if (isScanningCv) return;
      const frame = captureCameraDataUrl();
      if (!frame) return;
      setIsScanningCv(true);
      if (!silent) audioManager.playHudChirp('engage');
      try {
        const res = await safeFetchJson<CvAnalysisResult & { success: boolean }>('/api/cv/analyze', {
          method: 'POST',
          body: JSON.stringify({
            imageBase64: frame,
            mimeType: 'image/jpeg',
            mode: 'detect',
          }),
        });
        if (res.ok && res.data?.success) {
          const parsed: CvAnalysisResult = {
            sceneSummary: res.data.sceneSummary,
            dominantCategory: res.data.dominantCategory,
            objects: Array.isArray(res.data.objects) ? res.data.objects : [],
            modelUsed: res.data.modelUsed,
          };
          setCvResult(parsed);
          setSelectedObj(parsed.objects[0] || null);
          if (!silent) {
            audioManager.playHudChirp('response');
            onLogActivity?.(
              'CV_SCAN',
              `Identified ${parsed.objects.length} object(s): ${parsed.objects
                .slice(0, 3)
                .map((o) => o.label)
                .join(', ') || 'scene locked'}`
            );
          }
        }
      } catch {
        // Ignore transient CV error
      } finally {
        setIsScanningCv(false);
      }
    },
    [isScanningCv, captureCameraDataUrl, onLogActivity]
  );

  useEffect(() => {
    if (!isFeedActive || !autoScan) return;
    if (isScreenOn) runScreenDecisionScan(true);
    if (isCamOn) runOrbCvScan(true);
    const id = window.setInterval(() => {
      if (isScreenOn) runScreenDecisionScan(true);
      if (isCamOn) runOrbCvScan(true);
    }, 5500);
    return () => window.clearInterval(id);
  }, [isFeedActive, isScreenOn, isCamOn, autoScan, runOrbCvScan, runScreenDecisionScan]);

  const [reactorCfg, setReactorCfg] = useState<{
    coreColor: 'cyan' | 'blue' | 'gold' | 'magenta';
    powerOutput: number;
    shieldFrequency: number;
    rotationSpeed: number;
  }>(() => {
    try {
      const saved = localStorage.getItem('jarvis_arc_reactor_config');
      if (saved) return JSON.parse(saved);
    } catch {}
    return { coreColor: 'cyan', powerOutput: 180, shieldFrequency: 450, rotationSpeed: 3 };
  });

  useEffect(() => {
    const syncCfg = () => {
      try {
        const saved = localStorage.getItem('jarvis_arc_reactor_config');
        if (saved) setReactorCfg(JSON.parse(saved));
      } catch {}
    };
    window.addEventListener('jarvis-reactor-updated', syncCfg);
    return () => window.removeEventListener('jarvis-reactor-updated', syncCfg);
  }, []);

  // Real-time Liquid Amber Plasma Canvas Renderer (with volumetric tendrils + orbiting sparks)
  useEffect(() => {
    if (isFeedActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const paletteMap = {
      cyan: { highlight: '#FFF6CC', bright: '#FFD54F', mid: '#FFB000', deep: '#7C4B0C' },
      blue: { highlight: '#FFFBEB', bright: '#FFE082', mid: '#FFD54F', deep: '#926114' },
      gold: { highlight: '#FFF3D1', bright: '#FFC107', mid: '#FF8F00', deep: '#6A3805' },
      magenta: { highlight: '#FDE68A', bright: '#D97706', mid: '#8C5E1A', deep: '#3B2308' },
    };
    const palette = paletteMap[reactorCfg.coreColor] || paletteMap.cyan;

    const particles3D = Array.from({ length: 28 }).map((_, idx) => {
      const phi = Math.acos(1 - (2 * (idx + 0.5)) / 28);
      const theta = Math.PI * (1 + Math.sqrt(5)) * idx;
      return {
        phi,
        theta,
        radiusRatio: 0.72 + ((idx * 13) % 45) / 100,
        speed: (0.011 + (idx % 5) * 0.004) * (idx % 2 === 0 ? 1 : -1),
        size: 1.2 + (idx % 3) * 0.65,
        phase: idx * 0.85,
      };
    });

    let rafId = 0;
    let time = 0;
    const speedFactor = Math.max(0.45, 3 / Math.max(1, reactorCfg.rotationSpeed || 3));
    const powerFactor = Math.min(1.25, Math.max(0.85, (reactorCfg.powerOutput || 180) / 180));

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const renderPlasma = () => {
      let level = 0;
      audioManager.getFrequencyData(freqDataRef.current);
      let sum = 0;
      for (let i = 0; i < 20; i++) {
        sum += freqDataRef.current[i];
      }
      const freqAvg = sum / (20 * 255);
      if (isOverdrive) {
        level = Math.max(0.46 + Math.sin(time * 4.2) * 0.11, freqAvg * 1.9);
      } else if (isSpeaking || isListening) {
        level = Math.max(0.28, freqAvg * 1.65);
      } else if (isLoading || isSearching || isThinking) {
        level = 0.36 + Math.sin(time * 3.1) * 0.1;
      } else {
        level = Math.max(freqAvg, 0.09);
      }

      // Smooth damped surge ramp (0 = calm idle, 0.45 = active, 1.0 = high-priority directive overdrive)
      const targetSurge = isOverdrive ? 1 : isCoreActive ? 0.42 : 0;
      surgeRef.current += (targetSurge - surgeRef.current) * 0.075;
      const surge = surgeRef.current;

      if (voiceSyncRef.current) {
        voiceSyncRef.current.textContent = `${(98.4 + Math.min(1.5, level * 1.45 + surge * 0.4)).toFixed(1)}%`;
      }

      // Interpolate subtle specular pointer parallax inside the 2D plasma canvas (no DOM 3D CSS transforms)
      const tilt = orbTiltRef.current;
      tilt.cx += (tilt.tx - tilt.cx) * 0.08;
      tilt.cy += (tilt.ty - tilt.cy) * 0.08;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 280;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const breathe = Math.sin(time * (2.4 + surge * 3.0)) * (1.2 + surge * 3.8);
      const baseRadius = (80 + level * 12 + surge * 4 + breathe) * (0.95 + (powerFactor - 1) * 0.25);
      const speedBoost = (1 + level * 2.1 + surge * 1.45) * speedFactor;

      // Outer radiant multi-layered containment halo
      const haloRadius = Math.min(size * 0.495, baseRadius * (1.5 + surge * 0.2));
      const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.22, cx, cy, haloRadius);
      halo.addColorStop(0, `rgba(255, 246, 204, ${Math.min(0.88, 0.48 + level * 0.26 + surge * 0.22)})`);
      halo.addColorStop(0.45, `rgba(255, 196, 64, ${Math.min(0.68, 0.26 + level * 0.2 + surge * 0.22)})`);
      halo.addColorStop(0.78, `rgba(255, 152, 0, ${Math.min(0.32, 0.06 + surge * 0.16)})`);
      halo.addColorStop(1, 'rgba(255, 176, 0, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Expanding concentric plasma shockwave pulses when executing high-priority directives
      if (surge > 0.2 && !prefersReducedMotion) {
        for (let w = 0; w < 2; w++) {
          const waveProgress = (time * 0.68 + w * 0.5) % 1;
          const waveR = baseRadius * (0.96 + waveProgress * 0.48);
          const waveAlpha = (1 - waveProgress) * (1 - waveProgress) * surge * 0.58;
          ctx.beginPath();
          ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 232, 148, ${waveAlpha.toFixed(3)})`;
          ctx.lineWidth = 2.4 - waveProgress * 1.4;
          ctx.stroke();
        }
      }

      // Clip interior of plasma containment sphere
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.clip();

      // Volumetric off-center 3D specular sphere shading
      const coreShiftX = cx + Math.cos(time * (0.7 + surge * 0.9)) * (6 + surge * 3) - tilt.cx * 10;
      const coreShiftY = cy + Math.sin(time * (0.85 + surge * 0.9)) * (6 + surge * 3) - tilt.cy * 10;
      const coreBg = ctx.createRadialGradient(coreShiftX, coreShiftY, 3, cx, cy, baseRadius);
      coreBg.addColorStop(0, '#FFFFFF');
      coreBg.addColorStop(0.18 + surge * 0.08, palette.highlight);
      coreBg.addColorStop(0.36 + surge * 0.08, palette.bright);
      coreBg.addColorStop(0.7, palette.mid);
      coreBg.addColorStop(0.92, palette.deep);
      coreBg.addColorStop(1, '#120C04');
      ctx.fillStyle = coreBg;
      ctx.fillRect(cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);

      // Swirling multi-harmonic liquid plasma ribbons (extra incandescent filament during surge)
      const ribbonCount = surge > 0.3 ? 6 : 5;
      for (let layer = 0; layer < ribbonCount; layer++) {
        ctx.beginPath();
        const points = 88;
        for (let i = 0; i <= points; i++) {
          const angle = (i / points) * Math.PI * 2;
          const wave1 = Math.sin(angle * 3 + time * (0.95 + layer * 0.24) * speedBoost + layer * 1.3);
          const wave2 = Math.cos(angle * 5 - time * (0.72 + layer * 0.18) * speedBoost + layer);
          const wave3 = Math.sin(angle * (7 + (layer >= 5 ? 2 : 0)) + time * (1.4 + surge * 0.9) * speedBoost);
          const amp = (7.5 + level * 15 + surge * 6) * (1 - layer * 0.11);
          const r =
            baseRadius * (0.81 - layer * 0.1) +
            (wave1 * 0.52 + wave2 * 0.3 + wave3 * 0.18) * amp;
          const px = cx + Math.cos(angle) * r;
          const py = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle =
          layer % 2 === 0
            ? `rgba(255, 252, 226, ${Math.min(0.96, 0.54 + level * 0.32 + surge * 0.18)})`
            : `rgba(255, 192, 48, ${Math.min(0.92, 0.52 + level * 0.3 + surge * 0.18)})`;
        ctx.lineWidth = (2.1 - layer * 0.24) + surge * 0.45;
        ctx.stroke();

        ctx.fillStyle =
          layer === 0
            ? `rgba(14, 10, 4, ${Math.max(0.1, 0.24 - surge * 0.1)})`
            : layer % 2 === 1
            ? `rgba(255, 176, 0, ${0.16 + surge * 0.08})`
            : `rgba(255, 240, 186, ${0.12 + surge * 0.08})`;
        ctx.fill();
      }

      // 3D Projected Geodesic Wireframe Lattice inside the Plasma Sphere
      const rotY = time * (0.45 + surge * 0.48) * speedFactor + tilt.cx * 0.65;
      const rotX = 0.38 + Math.sin(time * (0.32 + surge * 0.25)) * 0.18 + tilt.cy * 0.55;
      const cosRY = Math.cos(rotY);
      const sinRY = Math.sin(rotY);
      const cosRX = Math.cos(rotX);
      const sinRX = Math.sin(rotX);

      const projectSpherePt = (x: number, y: number, z: number) => {
        const x1 = x * cosRY + z * sinRY;
        const z1 = -x * sinRY + z * cosRY;
        const y2 = y * cosRX - z1 * sinRX;
        const z2 = y * sinRX + z1 * cosRX;
        const fov = 260;
        const s = fov / (fov - z2 * 0.45);
        return { sx: cx + x1 * s, sy: cy + y2 * s, z: z2 };
      };

      const wireR = baseRadius * 0.86;
      // 3D Latitude & Longitude rings
      for (let latIdx = -2; latIdx <= 2; latIdx++) {
        const lat = (latIdx / 3) * (Math.PI * 0.48);
        const rr = Math.cos(lat) * wireR;
        const yy = Math.sin(lat) * wireR;
        ctx.beginPath();
        for (let seg = 0; seg <= 36; seg++) {
          const lon = (seg / 36) * Math.PI * 2;
          const pt = projectSpherePt(Math.cos(lon) * rr, yy, Math.sin(lon) * rr);
          if (seg === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.strokeStyle = `rgba(255, 244, 200, ${Math.min(0.46, 0.14 + level * 0.14 + surge * 0.12)})`;
        ctx.lineWidth = 0.85 + surge * 0.35;
        ctx.stroke();
      }
      for (let lonIdx = 0; lonIdx < 6; lonIdx++) {
        const lon = (lonIdx / 6) * Math.PI;
        ctx.beginPath();
        for (let seg = 0; seg <= 36; seg++) {
          const lat = (seg / 36) * Math.PI * 2;
          const pt = projectSpherePt(
            Math.cos(lon) * Math.cos(lat) * wireR,
            Math.sin(lat) * wireR,
            Math.sin(lon) * Math.cos(lat) * wireR
          );
          if (seg === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.strokeStyle = `rgba(255, 204, 72, ${Math.min(0.44, 0.14 + level * 0.13 + surge * 0.12)})`;
        ctx.lineWidth = 0.8 + surge * 0.35;
        ctx.stroke();
      }

      // Inner harmonic photon singularity pulse
      const innerPulseRadius = baseRadius * (0.24 + level * 0.15 + surge * 0.12);
      const innerGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, innerPulseRadius);
      innerGrad.addColorStop(0, 'rgba(255, 255, 250, 1)');
      innerGrad.addColorStop(0.48, `rgba(255, 232, 152, ${Math.min(0.9, 0.6 + surge * 0.24)})`);
      innerGrad.addColorStop(1, 'rgba(255, 176, 0, 0)');
      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, innerPulseRadius, 0, Math.PI * 2);
      ctx.fill();

      // Luminous Fresnel containment rim
      const rim = ctx.createRadialGradient(cx, cy, baseRadius * 0.7, cx, cy, baseRadius);
      rim.addColorStop(0, 'rgba(255, 213, 79, 0)');
      rim.addColorStop(0.82, `rgba(255, 213, 79, ${Math.min(0.82, 0.56 + surge * 0.22)})`);
      rim.addColorStop(1, 'rgba(255, 252, 232, 0.99)');
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Crisp orbital plasma arc filaments hugging the rim during high-priority directives
      if (surge > 0.25 && !prefersReducedMotion) {
        ctx.save();
        for (let arcIdx = 0; arcIdx < 4; arcIdx++) {
          const baseAngle = time * (arcIdx % 2 === 0 ? 1.85 : -1.55) + arcIdx * (Math.PI / 2);
          const span = 0.58 + Math.sin(time * 3.4 + arcIdx) * 0.22;
          ctx.beginPath();
          for (let s = 0; s <= 14; s++) {
            const frac = s / 14;
            const ang = baseAngle + frac * span;
            const jitter =
              Math.sin(frac * Math.PI) *
              (Math.sin(time * 16 + s * 2.1 + arcIdx * 5) * 4.2 + 2.2) *
              surge;
            const r = baseRadius + 3 + jitter;
            const ax = cx + Math.cos(ang) * r;
            const ay = cy + Math.sin(ang) * r;
            if (s === 0) ctx.moveTo(ax, ay);
            else ctx.lineTo(ax, ay);
          }
          ctx.strokeStyle = `rgba(255, 248, 212, ${(0.52 * surge).toFixed(3)})`;
          ctx.lineWidth = 1.45;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3D Depth-Sorted Orbiting Holographic Motes inside & outside the sphere
      const projectedMotes = particles3D
        .map((p) => {
          const deltaTheta = p.speed * (1 + level * 2.2 + surge * 1.4) * speedFactor;
          const prevTheta = p.theta;
          p.theta += deltaTheta;
          const r3d = baseRadius * (p.radiusRatio + surge * 0.06) + Math.sin(time * (2.2 + surge * 2) + p.phase) * 4;
          const x = r3d * Math.sin(p.phi) * Math.cos(p.theta);
          const y = r3d * Math.cos(p.phi);
          const z = r3d * Math.sin(p.phi) * Math.sin(p.theta);
          const pt = projectSpherePt(x, y, z);
          const tailPt =
            surge > 0.3
              ? projectSpherePt(
                  r3d * Math.sin(p.phi) * Math.cos(prevTheta - deltaTheta * 2.5),
                  y,
                  r3d * Math.sin(p.phi) * Math.sin(prevTheta - deltaTheta * 2.5)
                )
              : null;
          return { ...pt, tailPt, size: p.size, phase: p.phase };
        })
        .sort((a, b) => a.z - b.z);

      for (const m of projectedMotes) {
        const depthNorm = (m.z + baseRadius) / (baseRadius * 2);
        const alpha = Math.max(0.18, Math.min(0.99, 0.25 + depthNorm * 0.72 + surge * 0.12));
        const r = Math.max(0.7, (m.size + level * 0.85 + surge * 0.45) * (0.65 + depthNorm * 0.65));
        if (m.tailPt && !prefersReducedMotion) {
          ctx.beginPath();
          ctx.moveTo(m.tailPt.sx, m.tailPt.sy);
          ctx.lineTo(m.sx, m.sy);
          ctx.strokeStyle = `rgba(255, 224, 130, ${(alpha * surge * 0.42).toFixed(2)})`;
          ctx.lineWidth = r * 0.85;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(m.sx, m.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 250, 228, ${alpha.toFixed(2)})`;
        ctx.fill();
      }

      time += prefersReducedMotion ? 0.01 : 0.024;
      rafId = requestAnimationFrame(renderPlasma);
    };

    rafId = requestAnimationFrame(renderPlasma);
    return () => cancelAnimationFrame(rafId);
  }, [isFeedActive, isSpeaking, isListening, isLoading, isSearching, isThinking, isOverdrive, isCoreActive, reactorCfg]);

  const statusLabel = effectiveVisionMode === 'both'
    ? 'DUAL_VISION_&_SCREEN'
    : effectiveVisionMode === 'screen'
    ? 'SCREEN_DECISION_AI'
    : effectiveVisionMode === 'camera'
    ? 'VISION_HUD'
    : isSearching
    ? 'SEARCHING'
    : isThinking
    ? 'THINKING'
    : isOverdrive
    ? 'DIRECTIVE_OVERDRIVE'
    : isSpeaking
    ? 'SPEAKING'
    : isLoading
    ? 'PROCESSING'
    : isListening
    ? 'LISTENING'
    : 'LISTENING';

  return (
    <div
      className={`hud-orb-stage orb-stage-panel rounded-2xl min-h-0 flex flex-col items-center justify-between p-2.5 sm:p-3.5 overflow-hidden ${
        isOverdrive ? 'hud-orb-stage-overdrive' : isCoreActive ? 'hud-orb-stage-active' : ''
      }`}
    >
      <div className="holo-scan-beam" />
      {/* Subtle Inner Corner Crosshairs & Vision Controls */}
      <div className="w-full flex items-center justify-between z-20 shrink-0 gap-2">
        <span className="text-[11px] sm:text-xs font-medium tracking-wide text-[#9CA3AF] truncate">
          {effectiveVisionMode === 'both'
            ? 'Dual Vision + Screen Share Active'
            : effectiveVisionMode === 'screen'
            ? 'Screen Share · AI Decision Active'
            : effectiveVisionMode === 'camera'
            ? 'Live Camera Vision'
            : 'JARVIS Arc Reactor Core'}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              setCameraActive(!isCamOn);
            }}
            className={`px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-lg border text-[10px] sm:text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
              isCamOn
                ? 'bg-[#FFB000] text-[#07080A] border-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.45)]'
                : 'hud-glass-subtle text-[#FFD54F] hover:border-[#FFD54F]'
            }`}
            title={isCamOn ? 'Turn Off Camera Vision' : 'Activate Camera Vision (can run together with Screen Share)'}
          >
            {isCamOn ? <VideoOff className="w-3 h-3" /> : <Camera className="w-3 h-3" />}
            <span>{isCamOn ? 'Cam On' : 'Camera'}</span>
          </button>

          <button
            type="button"
            onClick={handleDirectScreenClick}
            className={`px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-lg border text-[10px] sm:text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
              isScreenOn
                ? 'bg-[#FFB000] text-[#07080A] border-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.45)]'
                : 'hud-glass-subtle text-[#FFD54F] hover:border-[#FFD54F]'
            }`}
            title={isScreenOn ? 'Stop Screen Share' : 'Share Screen & Take AI Decisions (works together with Camera)'}
          >
            {isScreenOn ? <MonitorOff className="w-3 h-3" /> : <Monitor className="w-3 h-3" />}
            <span>{isScreenOn ? 'Screen On' : 'Screen'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('startup');
              onOpenLiveVoice(effectiveVisionMode === 'off' ? false : effectiveVisionMode);
            }}
            className="px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-lg hud-glass-subtle hover:border-[#FFD54F] text-[#FFB000] hover:text-[#FFD54F] text-[10px] sm:text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap"
            title="Launch Fullscreen Live Voice HUD"
          >
            <Radio className="w-3 h-3" />
            <span>Live Voice</span>
          </button>
        </div>
      </div>

      {/* Main Viewport: Either Plasma Orb OR Single/Dual Optical Camera + Screen Share */}
      {isFeedActive ? (
        <div
          onPaste={(e) => {
            if (!isScreenOn) return;
            const file = e.clipboardData?.files?.[0];
            if (file && file.type.startsWith('image/')) {
              handleScreenImageUpload(file);
            }
          }}
          className="relative w-full flex-1 min-h-0 my-1.5 flex flex-col items-center justify-between rounded-xl hud-glass-tile overflow-hidden"
        >
          <input
            ref={screenFileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleScreenImageUpload(f);
              e.target.value = '';
            }}
            className="hidden"
          />

          {/* Feed Grid: Single or Side-by-Side Dual Screen + Camera */}
          <div
            className={`w-full flex-1 min-h-0 p-1.5 overflow-hidden ${
              isCamOn && isScreenOn ? 'grid grid-cols-2 gap-1.5 items-stretch' : 'flex items-center justify-center'
            }`}
          >
            {/* PANE A: Screen Share + Decision */}
            {isScreenOn && (
              <div className="relative flex-1 min-h-0 w-full h-full flex items-center justify-center rounded-lg bg-[#07080A]/65 border border-[#FFB000]/25 overflow-hidden">
                {screenError ? (
                  <div className="p-2.5 text-center space-y-2 text-[11px] font-mono-hud text-[#FFD54F]">
                    <AlertCircle className="w-5 h-5 mx-auto text-[#FFB000]" />
                    <p className="text-[#F5F2EB] leading-snug line-clamp-3">{screenError}</p>
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startScreenShare(true)}
                        className="px-2 py-1 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>SHARE SCREEN</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => screenFileInputRef.current?.click()}
                        className="px-2 py-1 rounded bg-[#12141A] border border-[#FFB000]/55 text-[#FFD54F] font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        <span>UPLOAD</span>
                      </button>
                    </div>
                  </div>
                ) : uploadedScreenUrl ? (
                  <img
                    src={uploadedScreenUrl}
                    alt="Uploaded Screen Snapshot"
                    className="block max-w-full max-h-full w-auto h-auto object-contain rounded"
                  />
                ) : (
                  <video
                    ref={screenVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="block max-w-full max-h-full w-auto h-auto object-contain rounded"
                  />
                )}
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#07080A]/80 border border-[#FFB000]/45 text-[9px] font-mono-hud font-bold text-[#FFD54F] pointer-events-none">
                  SCREEN
                </span>
              </div>
            )}

            {/* PANE B: Live Camera Vision + CV Bounding Boxes */}
            {isCamOn && (
              <div className="relative flex-1 min-h-0 w-full h-full flex items-center justify-center rounded-lg bg-[#07080A]/65 border border-[#FFB000]/25 overflow-hidden">
                {cameraError ? (
                  <div className="p-2.5 text-center space-y-2 text-[11px] font-mono-hud text-[#FFD54F]">
                    <AlertCircle className="w-5 h-5 mx-auto text-[#FFB000]" />
                    <p className="text-[#F5F2EB] leading-snug">{cameraError}</p>
                  </div>
                ) : (
                  <>
                    <video
                      ref={cameraVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="block max-w-full max-h-full w-auto h-auto object-contain rounded"
                    />
                    <div className="absolute inset-1.5 pointer-events-none">
                      <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-[#FFD54F]" />
                      <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-[#FFD54F]" />
                      <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-[#FFD54F]" />
                      <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-[#FFD54F]" />
                    </div>
                    {cvResult && cvResult.objects.length > 0 && (
                      <div className="absolute inset-0 pointer-events-none">
                        {cvResult.objects.map((obj) => {
                          const [ymin, xmin, ymax, xmax] = obj.box2d;
                          const isSel = selectedObj?.id === obj.id;
                          return (
                            <button
                              key={obj.id}
                              type="button"
                              onClick={() => {
                                setSelectedObj(obj);
                                audioManager.playHudChirp('click');
                              }}
                              style={{
                                top: `${ymin / 10}%`,
                                left: `${xmin / 10}%`,
                                height: `${Math.max(4, (ymax - ymin) / 10)}%`,
                                width: `${Math.max(4, (xmax - xmin) / 10)}%`,
                              }}
                              className={`pointer-events-auto absolute cursor-pointer transition-all ${
                                isSel
                                  ? 'border-2 border-[#FFD54F] bg-[#FFD54F]/15 shadow-[0_0_16px_rgba(255,213,79,0.55)]'
                                  : 'border border-[#FFB000]/80 bg-[#FFB000]/5 hover:border-[#FFD54F]'
                              }`}
                            >
                              <span
                                className={`absolute -top-4 left-0 px-1 py-0.5 rounded text-[8px] font-mono-hud font-bold whitespace-nowrap ${
                                  isSel
                                    ? 'bg-[#FFD54F] text-[#07080A]'
                                    : 'bg-[#12141A]/90 border border-[#FFB000]/60 text-[#FFB000]'
                                }`}
                              >
                                {obj.label} {obj.confidence}%
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#07080A]/80 border border-[#FFB000]/45 text-[9px] font-mono-hud font-bold text-[#FFD54F] pointer-events-none">
                  CAMERA
                </span>
              </div>
            )}
          </div>

          {/* Screen Decision Quick Card (when Screen Share active) */}
          {isScreenOn && screenDecision && (
            <div className="shrink-0 w-full px-2.5 py-1.5 bg-[#12141A]/95 border-t border-[#FFD54F]/40 text-[10px] sm:text-[11px] font-mono-hud space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#FFD54F] truncate">
                  DECISION // {screenDecision.detectedContext}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onSendVisionMessage && (
                    <button
                      type="button"
                      onClick={() => {
                        const frame = captureFrameDataUrl();
                        onSendVisionMessage(
                          `Meri screen par abhi yeh dikh raha hai: ${screenDecision.screenSummary}. Recommended decision hai "${screenDecision.recommendedDecision}". Is par next step explain ya execute karo.`,
                          frame
                            ? { data: frame.split(',')[1], mimeType: 'image/jpeg', name: `Screen-Decision-${Date.now()}.jpg` }
                            : undefined
                        );
                      }}
                      className="px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold text-[10px] cursor-pointer"
                    >
                      ACT IN CHAT
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setScreenDecision(null)}
                    className="text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <p className="text-[#F5F2EB] line-clamp-2 leading-snug">
                {screenDecision.recommendedDecision}
              </p>
            </div>
          )}

          {/* Selected Object Quick Summary Bar */}
          {isCamOn && selectedObj && (
            <div className="shrink-0 w-full px-2.5 py-1 bg-[#12141A]/90 border-t border-[#8C5E1A]/45 text-[10px] sm:text-[11px] font-mono-hud flex items-center justify-between gap-2">
              <span className="truncate text-[#FFD54F] font-bold">
                {selectedObj.label}: <span className="text-[#F5F2EB] font-normal">{selectedObj.summary}</span>
              </span>
              {onSendVisionMessage && (
                <button
                  type="button"
                  onClick={() => {
                    const frame = captureCameraDataUrl();
                    onSendVisionMessage(
                      `Analyze and explain full details about the ${selectedObj.label} in this frame.`,
                      frame
                        ? { data: frame.split(',')[1], mimeType: 'image/jpeg', name: `CV-${selectedObj.label}.jpg` }
                        : undefined
                    );
                  }}
                  className="shrink-0 px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold text-[10px] cursor-pointer"
                >
                  ASK CHAT
                </button>
              )}
            </div>
          )}

          {/* Embedded Camera / Screen Controls */}
          <div className="shrink-0 w-full px-2.5 py-1.5 hud-glass-subtle border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {isScreenOn && (
                <button
                  type="button"
                  onClick={() => runScreenDecisionScan(false)}
                  disabled={isAnalyzingScreen}
                  className="px-2 py-1 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-mono-hud font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                >
                  <BrainCircuit className={`w-3 h-3 ${isAnalyzingScreen ? 'animate-spin' : ''}`} />
                  <span>{isAnalyzingScreen ? 'DECIDING...' : 'DECIDE SCREEN'}</span>
                </button>
              )}

              {isCamOn && (
                <button
                  type="button"
                  onClick={() => runOrbCvScan(false)}
                  disabled={isScanningCv}
                  className="px-2 py-1 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-mono-hud font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                >
                  <ScanSearch className={`w-3 h-3 ${isScanningCv ? 'animate-spin' : ''}`} />
                  <span>{isScanningCv ? 'SCANNING...' : 'SCAN CV'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setAutoScan((v) => !v)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-mono-hud font-bold cursor-pointer ${
                  autoScan
                    ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                    : 'bg-[#12141A] border-[#8C5E1A]/50 text-[#9CA3AF] hover:text-[#FFD54F]'
                }`}
              >
                AUTO {autoScan ? 'ON' : 'OFF'}
              </button>

              {onSendVisionMessage && (
                <button
                  type="button"
                  onClick={() => {
                    const frame = captureFrameDataUrl();
                    if (!frame) return;
                    const prompt =
                      effectiveVisionMode === 'both'
                        ? 'Meri shared screen aur live camera dono dekho aur batao kya ho raha hai aur best decision / next step kya hona chahiye.'
                        : isScreenOn
                        ? 'Meri shared screen dekho aur batao kya ho raha hai aur best decision / next step kya hona chahiye.'
                        : 'Identify all objects visible on my camera and explain details.';
                    onSendVisionMessage(prompt, {
                      data: frame.split(',')[1],
                      mimeType: 'image/jpeg',
                      name: `${effectiveVisionMode}-Frame-${Date.now()}.jpg`,
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-[#12141A] border border-[#FFB000]/40 hover:border-[#FFD54F] text-[#FFD54F] text-[10px] font-mono-hud font-bold flex items-center gap-1 cursor-pointer"
                >
                  <MessageSquare className="w-3 h-3" />
                  <span>{effectiveVisionMode === 'both' ? 'ASK BOTH' : isScreenOn ? 'DECIDE CHAT' : 'ASK CHAT'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isCamOn && (
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="px-2 py-1 rounded-lg bg-[#12141A] border border-[#8C5E1A]/50 text-[#FFB000] hover:text-[#FFD54F] text-[10px] font-mono-hud flex items-center gap-1 cursor-pointer"
                  title="Flip Camera"
                >
                  <FlipHorizontal className="w-3 h-3" />
                  <span>FLIP</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCameraActive(false);
                  setScreenActive(false);
                }}
                className="px-2 py-1 rounded-lg bg-[#FF3B30]/20 border border-[#FF3B30]/60 text-[#FF3B30] text-[10px] font-mono-hud font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>OFF</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          className="relative flex-1 min-h-0 w-full flex items-center justify-center my-0.5 overflow-hidden"
          style={{ containerType: 'size' }}
        >
          <div
            ref={orbStageContainerRef}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
              const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
              orbTiltRef.current.tx = Math.max(-1, Math.min(1, nx));
              orbTiltRef.current.ty = Math.max(-1, Math.min(1, ny));
            }}
            onPointerLeave={() => {
              orbTiltRef.current.tx = 0;
              orbTiltRef.current.ty = 0;
            }}
            onClick={() => {
              audioManager.playHudChirp('startup');
              onOpenLiveVoice(false);
            }}
            style={{
              width: 'clamp(112px, min(92cqw, 92cqh), 360px)',
              height: 'clamp(112px, min(92cqw, 92cqh), 360px)',
            }}
            className="relative flex items-center justify-center cursor-pointer group select-none transition-transform duration-150 ease-out"
            title="Click Arc Reactor to Engage Live Voice Protocol"
          >
            {/* Smooth 2D Frosted Glass Orbital Containment Rings */}
            <div className={`gyro-ring-glass-a ${isOverdrive ? 'gyro-ring-overdrive-a' : ''}`} />
            <div className={`gyro-ring-glass-b ${isOverdrive ? 'gyro-ring-overdrive-b' : ''}`} />
            <div className={`gyro-ring-glass-c ${isOverdrive ? 'gyro-ring-overdrive-c' : ''}`} />

            {/* Mark-85 Multi-Coil Arc Reactor Housing SVG */}
            <svg
              viewBox="0 0 360 360"
              className="w-full h-full pointer-events-none"
            >
            <defs>
              <path id="orbTopArc" d="M 66,180 A 114,114 0 0,1 294,180" />
              <path id="orbBottomArc" d="M 294,180 A 114,114 0 0,1 66,180" />
              <radialGradient id="coilCoreGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFD54F" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#FFB000" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Outer Subtle Precision Compass Crosshairs */}
            <line x1="180" y1="6" x2="180" y2="20" stroke="#8C5E1A" strokeWidth="1.2" opacity="0.7" />
            <line x1="180" y1="340" x2="180" y2="354" stroke="#8C5E1A" strokeWidth="1.2" opacity="0.7" />
            <line x1="6" y1="180" x2="20" y2="180" stroke="#8C5E1A" strokeWidth="1.2" opacity="0.7" />
            <line x1="340" y1="180" x2="354" y2="180" stroke="#8C5E1A" strokeWidth="1.2" opacity="0.7" />

            {/* Static Outer Titanium Bezel Frame */}
            <circle
              cx="180"
              cy="180"
              r="164"
              fill="none"
              stroke="rgba(140, 94, 26, 0.35)"
              strokeWidth="1.2"
              strokeDasharray="2 6"
            />

            {/* Rotating Degree Tick Ring */}
            <g
              className={isSpeaking || isListening || isLoading ? 'animate-spin-fast' : 'animate-spin-slow'}
              style={{ transformOrigin: '180px 180px' }}
            >
              <circle
                cx="180"
                cy="180"
                r="154"
                fill="none"
                stroke="rgba(255, 176, 0, 0.42)"
                strokeWidth="1.2"
              />
              {Array.from({ length: 72 }).map((_, idx) => {
                const deg = idx * 5;
                const isMajor = idx % 6 === 0;
                const y1 = isMajor ? 18 : 23;
                const y2 = 29;
                return (
                  <line
                    key={deg}
                    x1="180"
                    y1={y1}
                    x2="180"
                    y2={y2}
                    stroke={isMajor ? '#FFD54F' : '#FFB000'}
                    strokeWidth={isMajor ? '1.8' : '0.95'}
                    opacity={isMajor ? '0.94' : '0.48'}
                    transform={`rotate(${deg} 180 180)`}
                  />
                );
              })}
            </g>

            {/* 10 Mark-85 Beveled Stator Inductor Coils Assembly */}
            <g className="animate-spin-reverse" style={{ transformOrigin: '180px 180px' }}>
              <circle
                cx="180"
                cy="180"
                r="141"
                fill="none"
                stroke="#8C5E1A"
                strokeWidth="1.6"
                opacity="0.75"
              />
              {Array.from({ length: 10 }).map((_, idx) => {
                const deg = idx * 36;
                return (
                  <g key={deg} transform={`rotate(${deg} 180 180)`}>
                    {/* Smoked Onyx Coil Housing */}
                    <rect
                      x="170"
                      y="33"
                      width="20"
                      height="24"
                      rx="3"
                      fill="#0B0D12"
                      stroke="#8C5E1A"
                      strokeWidth="1.3"
                    />
                    {/* Dual Copper/Gold Induction Windings */}
                    <line x1="173" y1="39" x2="187" y2="39" stroke="#FFB000" strokeWidth="1.8" opacity="0.9" />
                    <line x1="173" y1="44" x2="187" y2="44" stroke="#FFD54F" strokeWidth="1.6" opacity="0.95" />
                    <line x1="173" y1="49" x2="187" y2="49" stroke="#FFB000" strokeWidth="1.8" opacity="0.9" />
                    {/* Micro-LED Containment Pip */}
                    <circle cx="180" cy="54" r="1.6" fill="#FFD54F" />
                  </g>
                );
              })}

              {/* Segmented Orbital Telemetry Arcs */}
              <circle
                cx="180"
                cy="180"
                r="119"
                fill="none"
                stroke="#FFD54F"
                strokeWidth="1.5"
                strokeDasharray="46 18 12 24 68 26"
                opacity="0.78"
              />
              <circle
                cx="180"
                cy="180"
                r="109"
                fill="none"
                stroke="#8C5E1A"
                strokeWidth="1"
                strokeDasharray="4 6"
                opacity="0.75"
              />
            </g>

            {/* Top & Bottom Arc Inscriptions */}
            <text
              fill="#FFD54F"
              fontSize="8.5"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="600"
              letterSpacing="1.6"
              opacity="0.86"
            >
              <textPath href="#orbTopArc" startOffset="50%" textAnchor="middle">
                J.A.R.V.I.S. · CORE SYSTEM
              </textPath>
            </text>
          </svg>

          {/* Liquid Amber Plasma Canvas Sphere */}
          <canvas
            ref={canvasRef}
            className="absolute w-[75%] h-[75%] pointer-events-none transition-transform duration-300 group-hover:scale-[1.03]"
          />

          {/* Subtle Mark-85 Inverted Triangular Containment Overlay Framing the Core */}
          <svg
            viewBox="0 0 220 220"
            className={`absolute w-[62%] h-[62%] pointer-events-none transition-opacity duration-300 ${
              isOverdrive
                ? 'orb-aperture-overdrive opacity-100'
                : isSpeaking || isListening || isLoading
                ? 'opacity-90'
                : 'opacity-60 group-hover:opacity-90'
            }`}
          >
            {/* Outer Inverted Triangular Aperture */}
            <polygon
              points="110,188 38,64 182,64"
              fill="none"
              stroke={isOverdrive ? '#FFF2B2' : '#FFD54F'}
              strokeWidth={isOverdrive ? '2' : '1.6'}
              strokeLinejoin="round"
              opacity={isOverdrive ? '0.96' : '0.75'}
            />
            {/* Inner Chamfered Triangle */}
            <polygon
              points="110,174 50,71 170,71"
              fill="none"
              stroke="#FFF2B2"
              strokeWidth={isOverdrive ? '1.2' : '0.9'}
              strokeDasharray="6 4"
              opacity={isOverdrive ? '0.88' : '0.65'}
            />
            {/* Glowing Apex Nodes */}
            <circle cx="110" cy="188" r={isOverdrive ? '4.2' : '3.2'} fill={isOverdrive ? '#FFFBEB' : '#FFD54F'} />
            <circle cx="38" cy="64" r={isOverdrive ? '4.2' : '3.2'} fill={isOverdrive ? '#FFFBEB' : '#FFD54F'} />
            <circle cx="182" cy="64" r={isOverdrive ? '4.2' : '3.2'} fill={isOverdrive ? '#FFFBEB' : '#FFD54F'} />
            {/* Center Photon Reticle */}
            <circle cx="110" cy="110" r={isOverdrive ? '18' : '14'} fill="none" stroke="#FFF6CC" strokeWidth={isOverdrive ? '1.3' : '1'} opacity={isOverdrive ? '0.85' : '0.55'} />
          </svg>

          {/* Subtle Mode Cue Pill */}
          {(isSearching || isThinking || isOverdrive) && (
            <div
              className={`absolute bottom-2 px-2.5 py-0.5 rounded-lg bg-[#07080A]/88 border text-[#FFD54F] font-mono-hud text-[10px] font-semibold flex items-center gap-1 pointer-events-none ${
                isOverdrive
                  ? 'border-[#FFF2B2]/80 shadow-[0_0_18px_rgba(255,196,64,0.45)]'
                  : 'border-[#FFD54F]/50'
              }`}
            >
              <Sparkles className="w-3 h-3 animate-spin" />
              <span>
                {isSearching
                  ? 'TAVILY LIVE WEB'
                  : isThinking
                  ? 'DEEP REASONING'
                  : 'PRIORITY DIRECTIVE'}
              </span>
            </div>
          )}
          </div>
        </div>
      )}

      {/* Micro-Status Footer Text */}
      <div className="text-center text-[11px] sm:text-xs text-[#9CA3AF] leading-snug shrink-0 relative z-10">
        <div>
          <span className="text-[#F5F2EB] font-semibold">JARVIS</span> ·{' '}
          <span className="text-[#FFD54F] font-semibold">Active</span> ·{' '}
          <span className="capitalize">{statusLabel.toLowerCase()}</span>
        </div>
        <div className="hud-short-hide tabular-nums text-[#9CA3AF]/90 text-[10px] sm:text-[11px]">
          Core Power:{' '}
          <span className="text-[#FFD54F] font-semibold">{reactorCfg.powerOutput} GW</span> · Voice Sync:{' '}
          <span ref={voiceSyncRef} className="text-[#FFB000] font-semibold">
            98.4%
          </span>
        </div>
      </div>
    </div>
  );
};

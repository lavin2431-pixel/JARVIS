import React, { useRef, useState, useEffect, useCallback } from 'react';
import { audioManager } from '../utils/audio';
import { safeFetchJson } from '../utils/safeFetch';
import { acquireCameraStream, attachStreamToVideo, diagnoseCameraError } from '../utils/cameraStream';
import { CvAnalysisResult, CvDetectedObject } from '../types';
import {
  X,
  Camera,
  RefreshCw,
  Eye,
  AlertCircle,
  ScanSearch,
  Send,
  Sparkles,
  Upload,
  Volume2,
  Mic,
  MicOff,
  Radio,
  FlipHorizontal,
  Layers,
  CheckCircle2,
  Hand,
} from 'lucide-react';

interface OpticalCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptureFrame?: (dataUrl: string, analysisSummary?: string) => void;
  onSpeakText?: (text: string) => void;
  onOpenLiveWithVision?: () => void;
  onOpenHandGestures?: () => void;
}

interface QaTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
}

const QUICK_QA_PROMPTS = [
  'Identify everything & explain details',
  'Read any visible text or labels',
  'How does this object work or get used?',
  'Check condition, specs & safety notes',
];

export const OpticalCameraModal: React.FC<OpticalCameraModalProps> = ({
  isOpen,
  onClose,
  onCaptureFrame,
  onSpeakText,
  onOpenLiveWithVision,
  onOpenHandGestures,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoScanTimerRef = useRef<number | null>(null);
  const recognitionRef = useRef<any>(null);
  const qaEndRef = useRef<HTMLDivElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string>('');
  const [isCameraReady, setIsCameraReady] = useState<boolean>(false);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<CvAnalysisResult | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [autoScanEnabled, setAutoScanEnabled] = useState<boolean>(false);
  const [voiceReadoutEnabled, setVoiceReadoutEnabled] = useState<boolean>(true);
  const [qaHistory, setQaHistory] = useState<QaTurn[]>([]);
  const [questionInput, setQuestionInput] = useState<string>('');
  const [isAskingQa, setIsAskingQa] = useState<boolean>(false);
  const [isListeningMic, setIsListeningMic] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string>('');

  const detachVideoRef = useRef<(() => void) | null>(null);

  const stopCameraStream = useCallback(() => {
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

  const startCameraStream = useCallback(
    async (preferredFacing: 'environment' | 'user') => {
      stopCameraStream();
      setError('');
      setIsCameraReady(false);
      try {
        const acquired = await acquireCameraStream({
          preferredFacing,
          width: 1280,
          height: 720,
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
        if (videoRef.current) {
          detachVideoRef.current = attachStreamToVideo(
            videoRef.current,
            acquired.stream,
            () => setIsCameraReady(true)
          );
        }
        audioManager.playHudChirp('startup');
      } catch (err) {
        console.warn('Camera access error:', err);
        setError(diagnoseCameraError(err));
        setIsCameraReady(false);
        audioManager.playHudChirp('alert');
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (!isOpen) {
      if (autoScanTimerRef.current) {
        window.clearInterval(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (_) {}
        recognitionRef.current = null;
      }
      setIsListeningMic(false);
      setAutoScanEnabled(false);
      stopCameraStream();
      return;
    }

    if (!capturedDataUrl) {
      startCameraStream(facingMode);
    }

    return () => {
      stopCameraStream();
    };
  }, [isOpen, facingMode, capturedDataUrl, startCameraStream, stopCameraStream]);

  useEffect(() => {
    qaEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [qaHistory]);

  const captureCurrentVideoFrame = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(320, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(240, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }, []);

  const runObjectScan = useCallback(
    async (opts?: { freezeFrame?: boolean; silent?: boolean; overrideDataUrl?: string }) => {
      if (isAnalyzing) return;
      const sourceDataUrl =
        opts?.overrideDataUrl ||
        capturedDataUrl ||
        captureCurrentVideoFrame();

      if (!sourceDataUrl) {
        if (!opts?.silent) {
          setScanError('Camera frame not ready yet. Please wait a moment or upload an image.');
        }
        return;
      }

      if (opts?.freezeFrame && !capturedDataUrl) {
        setCapturedDataUrl(sourceDataUrl);
      }

      setIsAnalyzing(true);
      setScanError('');
      if (!opts?.silent) {
        audioManager.playHudChirp('engage');
      }

      try {
        const res = await safeFetchJson<CvAnalysisResult & { success: boolean; error?: string }>(
          '/api/cv/analyze',
          {
            method: 'POST',
            body: JSON.stringify({
              imageBase64: sourceDataUrl,
              mimeType: sourceDataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
              mode: 'detect',
            }),
          }
        );

        if (!res.ok || !res.data?.success) {
          setScanError(res.data?.error || res.error || 'Optical CV scan failed.');
          audioManager.playHudChirp('alert');
          return;
        }

        const result: CvAnalysisResult = {
          sceneSummary: res.data.sceneSummary,
          dominantCategory: res.data.dominantCategory,
          objects: Array.isArray(res.data.objects) ? res.data.objects : [],
          answer: res.data.answer,
          modelUsed: res.data.modelUsed,
        };

        setAnalysis(result);
        setSelectedObjectId(result.objects[0]?.id || null);

        if (!opts?.silent) {
          audioManager.playHudChirp('response');
          if (voiceReadoutEnabled && onSpeakText && result.objects.length > 0) {
            const topLabels = result.objects
              .slice(0, 3)
              .map((o) => `${o.label} (${o.confidence}%)`)
              .join(', ');
            onSpeakText(`${result.sceneSummary} Primary detected targets: ${topLabels}.`);
          }
        }
      } catch (err: any) {
        setScanError(err?.message || 'Optical CV scan interrupted.');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [isAnalyzing, capturedDataUrl, captureCurrentVideoFrame, voiceReadoutEnabled, onSpeakText]
  );

  // Auto-scan live loop every 4.5s when enabled and in live feed view
  useEffect(() => {
    if (!isOpen || !autoScanEnabled || capturedDataUrl) {
      if (autoScanTimerRef.current) {
        window.clearInterval(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
      return;
    }

    runObjectScan({ freezeFrame: false, silent: true });
    autoScanTimerRef.current = window.setInterval(() => {
      runObjectScan({ freezeFrame: false, silent: true });
    }, 4500);

    return () => {
      if (autoScanTimerRef.current) {
        window.clearInterval(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
    };
  }, [isOpen, autoScanEnabled, capturedDataUrl, runObjectScan]);

  const handleAskQuestion = async (rawQuestion?: string) => {
    const q = (rawQuestion ?? questionInput).trim();
    if (!q || isAskingQa) return;

    const frameUrl = capturedDataUrl || captureCurrentVideoFrame();
    if (!frameUrl) {
      setScanError('No camera frame or image available to answer your question.');
      return;
    }

    if (!capturedDataUrl) {
      setCapturedDataUrl(frameUrl);
    }

    const userTurn: QaTurn = { id: `q-${Date.now()}`, role: 'user', text: q };
    const nextHistory = [...qaHistory, userTurn];
    setQaHistory(nextHistory);
    if (!rawQuestion) setQuestionInput('');
    setIsAskingQa(true);
    setScanError('');
    audioManager.playHudChirp('click');

    try {
      const res = await safeFetchJson<{
        success: boolean;
        answer?: string;
        objects?: CvDetectedObject[];
        sceneSummary?: string;
        dominantCategory?: string;
        error?: string;
      }>('/api/cv/analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: frameUrl,
          mimeType: frameUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          mode: analysis ? 'qa' : 'detect',
          question: q,
          objects: analysis?.objects || [],
          history: nextHistory.slice(-8).map((t) => ({ role: t.role, text: t.text })),
        }),
      });

      if (!res.ok || !res.data?.success) {
        setQaHistory((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'model',
            text: res.data?.error || res.error || 'Unable to inspect frame for that question, Sir.',
          },
        ]);
        audioManager.playHudChirp('alert');
        return;
      }

      if (Array.isArray(res.data.objects) && res.data.objects.length > 0) {
        setAnalysis({
          sceneSummary: res.data.sceneSummary || 'Optical frame analyzed.',
          dominantCategory: res.data.dominantCategory || 'Visual Scan',
          objects: res.data.objects,
          answer: res.data.answer,
        });
        setSelectedObjectId(res.data.objects[0]?.id || null);
      }

      const answerText =
        res.data.answer ||
        res.data.sceneSummary ||
        'Inspection complete, Sir.';

      setQaHistory((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'model', text: answerText },
      ]);
      audioManager.playHudChirp('response');

      if (voiceReadoutEnabled && onSpeakText) {
        onSpeakText(answerText);
      }
    } catch (err: any) {
      setQaHistory((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: err?.message || 'Visual telemetry interrupted.',
        },
      ]);
    } finally {
      setIsAskingQa(false);
    }
  };

  const toggleMicQuestion = () => {
    if (isListeningMic && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (_) {}
      setIsListeningMic(false);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setScanError('Voice recognition is not supported in this browser.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';
      rec.onresult = (evt: any) => {
        const spoken = evt.results?.[0]?.[0]?.transcript?.trim();
        if (spoken) {
          setQuestionInput(spoken);
          handleAskQuestion(spoken);
        }
      };
      rec.onerror = () => setIsListeningMic(false);
      rec.onend = () => setIsListeningMic(false);
      recognitionRef.current = rec;
      rec.start();
      setIsListeningMic(true);
      audioManager.playHudChirp('click');
    } catch {
      setIsListeningMic(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      setAutoScanEnabled(false);
      setCapturedDataUrl(dataUrl);
      setQaHistory([]);
      setAnalysis(null);
      setSelectedObjectId(null);
      runObjectScan({ overrideDataUrl: dataUrl });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetLive = () => {
    setCapturedDataUrl(null);
    setAnalysis(null);
    setSelectedObjectId(null);
    setQaHistory([]);
    setScanError('');
  };

  const handleSendToChat = () => {
    const dataUrl = capturedDataUrl || captureCurrentVideoFrame();
    if (!dataUrl) return;
    const summaryText = analysis
      ? `Analyze this optical CV scan (${analysis.objects.length} detected: ${analysis.objects
          .map((o) => `${o.label} [${o.confidence}%]`)
          .join(', ')}). Scene: ${analysis.sceneSummary}`
      : 'Analyze optical camera scan frame telemetry';
    audioManager.playHudChirp('response');
    if (onCaptureFrame) {
      onCaptureFrame(dataUrl, summaryText);
    }
    onClose();
  };

  if (!isOpen) return null;

  const selectedObject: CvDetectedObject | null =
    analysis?.objects.find((o) => o.id === selectedObjectId) ||
    analysis?.objects[0] ||
    null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#07080A]/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-6xl max-h-[94vh] flex flex-col hud-glass-modal rounded-2xl border border-[#FFB000]/30 overflow-hidden shadow-[0_0_40px_rgba(255,176,0,0.3)]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-[#8C5E1A]/40 bg-[#12141A]/75">
          <div className="flex items-center space-x-2.5">
            <ScanSearch className="w-5 h-5 text-[#FFB000]" />
            <div>
              <div className="flex items-center gap-2">
                <span className="hud-heading text-sm font-bold text-[#FFD54F] hud-title-glow tracking-wider">
                  STARK COMPUTER VISION & OBJECT MATRIX
                </span>
                {analysis && (
                  <span className="px-2 py-0.5 rounded bg-[#FFB000]/20 border border-[#FFB000]/50 text-[10px] font-mono-hud text-[#FFD54F] font-bold">
                    {analysis.objects.length} TARGETS LOCKED
                  </span>
                )}
              </div>
              <p className="text-[10px] text-[#9CA3AF] font-mono-hud">
                REAL-TIME OBJECT DETECTION • SPECIFICATION INSPECTOR • MULTI-TURN VISUAL Q&A
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setVoiceReadoutEnabled((v) => !v)}
              className={`px-2.5 py-1 rounded border text-[10px] font-mono-hud flex items-center gap-1 transition-colors cursor-pointer ${
                voiceReadoutEnabled
                  ? 'bg-[#FFB000]/20 border-[#FFB000]/60 text-[#FFD54F]'
                  : 'bg-[#07080A]/60 border-[#8C5E1A]/40 text-[#9CA3AF]'
              }`}
              title="Speak CV scan details & Q&A replies aloud"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>VOICE {voiceReadoutEnabled ? 'ON' : 'OFF'}</span>
            </button>

            {onOpenHandGestures && (
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  onOpenHandGestures();
                }}
                className="px-2.5 py-1 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/28 border border-[#FFD54F]/60 text-[10px] font-mono-hud text-[#FFD54F] font-bold flex items-center gap-1 cursor-pointer"
                title="Open 3D Hand Gesture Laptop Control"
              >
                <Hand className="w-3.5 h-3.5 text-[#FFD54F]" />
                <span>3D GESTURES</span>
              </button>
            )}

            {onOpenLiveWithVision && (
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  onOpenLiveWithVision();
                }}
                className="px-2.5 py-1 rounded bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFD54F]/60 text-[10px] font-mono-hud text-[#FFD54F] font-bold flex items-center gap-1 cursor-pointer"
                title="Switch directly into Live Voice + Continuous Camera Vision mode"
              >
                <Radio className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>LIVE VOICE + CV</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#12141A] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left: Optical Viewport + Bounding Box HUD */}
          <div className="lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-r border-[#8C5E1A]/40 bg-[#07080A]/90 min-h-[280px]">
            {/* Camera Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-[#8C5E1A]/35 bg-[#12141A]/60 text-[10px] font-mono-hud">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => runObjectScan({ freezeFrame: !capturedDataUrl })}
                  disabled={isAnalyzing}
                  className="px-2.5 py-1 rounded bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-bold flex items-center gap-1 cursor-pointer shadow-[0_0_12px_rgba(255,176,0,0.35)]"
                >
                  <ScanSearch className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                  <span>{isAnalyzing ? 'SCANNING...' : capturedDataUrl ? 'RE-SCAN FRAME' : 'SCAN & INSPECT'}</span>
                </button>

                {!capturedDataUrl && (
                  <button
                    type="button"
                    onClick={() => setAutoScanEnabled((v) => !v)}
                    className={`px-2.5 py-1 rounded border flex items-center gap-1 font-bold cursor-pointer ${
                      autoScanEnabled
                        ? 'bg-[#FFB000]/25 border-[#FFD54F] text-[#FFD54F]'
                        : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#F5F2EB]'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    <span>AUTO-CV {autoScanEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                )}

                {capturedDataUrl && (
                  <button
                    type="button"
                    onClick={handleResetLive}
                    className="px-2.5 py-1 rounded bg-[#07080A]/60 border border-[#FFB000]/35 text-[#F5F2EB] hover:text-[#FFD54F] hover:border-[#FFD54F] flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>LIVE FEED</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {!capturedDataUrl && (
                  <button
                    type="button"
                    onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                    className="px-2 py-1 rounded bg-[#07080A]/60 border border-[#8C5E1A]/45 text-[#F5F2EB] hover:text-[#FFD54F] flex items-center gap-1 cursor-pointer"
                    title="Switch front/rear camera"
                  >
                    <FlipHorizontal className="w-3 h-3" />
                    <span>{facingMode === 'environment' ? 'REAR' : 'FRONT'}</span>
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1 rounded bg-[#07080A]/60 border border-[#8C5E1A]/45 text-[#F5F2EB] hover:text-[#FFD54F] flex items-center gap-1 cursor-pointer"
                  title="Upload any image for CV object detection & Q&A"
                >
                  <Upload className="w-3 h-3" />
                  <span>UPLOAD IMAGE</span>
                </button>
              </div>
            </div>

            {/* Optical Frame + Accurate Bounding Box Overlay */}
            <div className="relative flex-1 flex items-center justify-center p-3 overflow-hidden bg-[radial-gradient(#8C5E1A_1px,transparent_1px)] [background-size:22px_22px]">
              {error && !capturedDataUrl ? (
                <div className="p-6 text-center text-[#FF6B63] font-mono-hud text-xs space-y-3 max-w-sm">
                  <AlertCircle className="w-8 h-8 mx-auto text-[#FF6B63]" />
                  <p>{error}</p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => startCameraStream(facingMode)}
                      className="px-3 py-1.5 rounded bg-[#FFB000] text-[#07080A] font-bold cursor-pointer"
                    >
                      RETRY CAMERA
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded bg-[#FFB000]/20 border border-[#FFB000] text-[#FFD54F] font-bold cursor-pointer"
                    >
                      UPLOAD PHOTO
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative inline-block max-w-full max-h-[390px] rounded-xl overflow-hidden border border-[#FFB000]/35 shadow-[0_0_25px_rgba(255,176,0,0.2)]">
                  {capturedDataUrl ? (
                    <img
                      src={capturedDataUrl}
                      alt="Captured CV frame"
                      className="block max-w-full max-h-[390px] w-auto h-auto object-contain"
                    />
                  ) : (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        onLoadedMetadata={(e) => {
                          e.currentTarget.play().catch(() => {});
                        }}
                        className={`block max-w-full max-h-[390px] w-auto h-auto min-w-[280px] min-h-[180px] bg-black ${
                          facingMode === 'user' ? 'scale-x-[-1]' : ''
                        }`}
                      />
                      {!isCameraReady && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#07080A]/82 text-[#FFD54F] text-[11px] font-mono-hud gap-2 pointer-events-none">
                          <span className="w-6 h-6 rounded-full border-2 border-[#FFD54F]/30 border-t-[#FFD54F] animate-spin" />
                          <span>Initializing optical sensor...</span>
                        </div>
                      )}
                    </>
                  )}

                  {/* Bounding Box Overlays scaled 0..1000 */}
                  {analysis && analysis.objects.length > 0 && (
                    <div className="absolute inset-0 pointer-events-none">
                      {analysis.objects.map((obj) => {
                        const [ymin, xmin, ymax, xmax] = obj.box2d;
                        const isSelected = selectedObject?.id === obj.id;
                        return (
                          <button
                            key={obj.id}
                            type="button"
                            onClick={() => {
                              setSelectedObjectId(obj.id);
                              audioManager.playHudChirp('click');
                            }}
                            style={{
                              top: `${ymin / 10}%`,
                              left: `${xmin / 10}%`,
                              height: `${Math.max(4, (ymax - ymin) / 10)}%`,
                              width: `${Math.max(4, (xmax - xmin) / 10)}%`,
                            }}
                            className={`pointer-events-auto absolute transition-all cursor-pointer ${
                              isSelected
                                ? 'border-2 border-[#FFD54F] bg-[#FFD54F]/15 shadow-[0_0_16px_rgba(255,213,79,0.55)] z-20'
                                : 'border border-[#FFB000]/80 bg-[#FFB000]/5 hover:border-[#FFD54F] hover:bg-[#FFB000]/15 z-10'
                            }`}
                          >
                            {/* Label badge */}
                            <span
                              className={`absolute -top-5 left-0 px-1.5 py-0.5 rounded text-[9px] font-mono-hud font-bold whitespace-nowrap shadow ${
                                isSelected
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

                  {/* HUD Status Badge */}
                  <div className="absolute top-2.5 right-2.5 pointer-events-none font-mono-hud text-[9px] px-2 py-0.5 rounded bg-[#07080A]/80 border border-[#FFB000]/40 text-[#FFD54F]">
                    {isAnalyzing
                      ? 'ANALYZING OBJECTS...'
                      : capturedDataUrl
                      ? 'FRAME LOCKED'
                      : autoScanEnabled
                      ? 'AUTO-CV ACTIVE'
                      : 'LIVE OPTICAL FEED'}
                  </div>
                </div>
              )}
            </div>

            {scanError && (
              <div className="px-4 py-1.5 bg-[#FF3B30]/15 border-t border-[#FF3B30]/40 text-[11px] font-mono-hud text-[#FF3B30]">
                {scanError}
              </div>
            )}
          </div>

          {/* Right: Object Specs Inspector + Visual Q&A Console */}
          <div className="lg:col-span-5 flex flex-col bg-[#12141A]/55 min-h-[320px] max-h-[540px] lg:max-h-full overflow-hidden">
            {/* Object Detection Summary & Chips */}
            <div className="p-3.5 border-b border-[#8C5E1A]/40 space-y-2.5 overflow-y-auto max-h-[250px]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono-hud font-bold text-[#FFD54F] tracking-wider">
                  DETECTED OBJECTS & TELEMETRY
                </span>
                {analysis?.dominantCategory && (
                  <span className="text-[10px] font-mono-hud px-2 py-0.5 rounded bg-[#07080A]/75 border border-[#FFB000]/35 text-[#FFB000]">
                    {analysis.dominantCategory}
                  </span>
                )}
              </div>

              {!analysis ? (
                <div className="p-3 rounded-xl bg-[#07080A]/60 border border-[#8C5E1A]/35 text-[11px] font-mono-hud text-[#9CA3AF] space-y-1">
                  <p>Point camera at any object and click <strong className="text-[#F5F2EB]">SCAN & INSPECT</strong>, turn on <strong className="text-[#FFD54F]">AUTO-CV</strong>, or ask a question below.</p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-[#F5F2EB] font-mono-hud leading-relaxed bg-[#07080A]/60 p-2.5 rounded-lg border border-[#8C5E1A]/35">
                    {analysis.sceneSummary}
                  </p>

                  {analysis.objects.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.objects.map((obj) => {
                        const active = selectedObject?.id === obj.id;
                        return (
                          <button
                            key={obj.id}
                            type="button"
                            onClick={() => {
                              setSelectedObjectId(obj.id);
                              audioManager.playHudChirp('click');
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-mono-hud font-bold transition-all border cursor-pointer flex items-center gap-1 ${
                              active
                                ? 'bg-[#FFB000]/25 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_10px_rgba(255,176,0,0.3)]'
                                : 'bg-[#07080A]/70 border-[#FFB000]/30 text-[#F5F2EB] hover:border-[#FFD54F]'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3 text-[#FFB000]" />
                            <span>{obj.label}</span>
                            <span className="opacity-70">{obj.confidence}%</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Selected Object Detailed Specifications */}
                  {selectedObject && (
                    <div className="p-3 rounded-xl bg-[#07080A]/75 border border-[#FFB000]/35 space-y-2 text-[11px] font-mono-hud">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#FFD54F] text-xs">
                          {selectedObject.label}
                        </span>
                        <span className="text-[10px] text-[#FFB000]">
                          {selectedObject.category} • {selectedObject.confidence}%
                        </span>
                      </div>
                      <p className="text-[#F5F2EB]/90 leading-relaxed">{selectedObject.summary}</p>
                      <div className="grid grid-cols-2 gap-1.5 text-[10px] pt-1">
                        {selectedObject.details?.brandOrModel && (
                          <div className="bg-[#12141A]/80 px-2 py-1 rounded border border-[#8C5E1A]/40">
                            <span className="text-[#9CA3AF]">BRAND/MODEL: </span>
                            <span className="text-[#F5F2EB]">{selectedObject.details.brandOrModel}</span>
                          </div>
                        )}
                        {selectedObject.details?.material && (
                          <div className="bg-[#12141A]/80 px-2 py-1 rounded border border-[#8C5E1A]/40">
                            <span className="text-[#9CA3AF]">MATERIAL: </span>
                            <span className="text-[#F5F2EB]">{selectedObject.details.material}</span>
                          </div>
                        )}
                        {selectedObject.details?.color && (
                          <div className="bg-[#12141A]/80 px-2 py-1 rounded border border-[#8C5E1A]/40">
                            <span className="text-[#9CA3AF]">COLOR: </span>
                            <span className="text-[#F5F2EB]">{selectedObject.details.color}</span>
                          </div>
                        )}
                        {selectedObject.details?.conditionOrState && (
                          <div className="bg-[#12141A]/80 px-2 py-1 rounded border border-[#8C5E1A]/40">
                            <span className="text-[#9CA3AF]">STATE: </span>
                            <span className="text-[#F5F2EB]">{selectedObject.details.conditionOrState}</span>
                          </div>
                        )}
                      </div>
                      {selectedObject.details?.notableFeatures &&
                        selectedObject.details.notableFeatures.length > 0 && (
                          <ul className="list-disc list-inside text-[10px] text-[#F5F2EB]/85 space-y-0.5 pt-0.5">
                            {selectedObject.details.notableFeatures.map((feat, idx) => (
                              <li key={idx}>{feat}</li>
                            ))}
                          </ul>
                        )}
                      <button
                        type="button"
                        onClick={() =>
                          handleAskQuestion(
                            `Tell me full details, exact purpose, and interesting facts about the ${selectedObject.label}.`
                          )
                        }
                        className="w-full mt-1 px-2.5 py-1 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#FFB000]/45 text-[#FFD54F] text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>DEEP INSPECT {selectedObject.label.toUpperCase()}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Interactive Visual Q&A Thread */}
            <div className="flex-1 min-h-0 flex flex-col p-3.5 space-y-2.5 overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono-hud font-bold text-[#FFD54F] tracking-wider">
                  ASK J.A.R.V.I.S. ABOUT THIS VIEW
                </span>
                {qaHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQaHistory([])}
                    className="text-[10px] font-mono-hud text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                  >
                    CLEAR Q&A
                  </button>
                )}
              </div>

              {/* Quick Q&A Prompts */}
              <div className="flex flex-wrap gap-1">
                {QUICK_QA_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleAskQuestion(q)}
                    disabled={isAskingQa}
                    className="px-2 py-0.5 rounded bg-[#07080A]/65 hover:bg-[#FFB000]/15 border border-[#8C5E1A]/45 hover:border-[#FFB000]/60 text-[10px] font-mono-hud text-[#F5F2EB] disabled:opacity-50 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Conversation History */}
              <div className="flex-1 min-h-[100px] overflow-y-auto rounded-xl bg-[#07080A]/70 border border-[#8C5E1A]/40 p-2.5 space-y-2 text-xs font-mono-hud">
                {qaHistory.length === 0 ? (
                  <p className="text-[#9CA3AF] italic text-[11px] text-center py-4">
                    Ask any question about detected objects, text, specs, usage, or repairs.
                  </p>
                ) : (
                  qaHistory.map((item) => (
                    <div
                      key={item.id}
                      className={`p-2 rounded-lg text-[11px] leading-relaxed ${
                        item.role === 'user'
                          ? 'bg-[#FFB000]/15 border border-[#FFB000]/35 text-[#FFD54F] ml-4'
                          : 'bg-[#12141A]/85 border border-[#8C5E1A]/45 text-[#F5F2EB] mr-4'
                      }`}
                    >
                      <span className="font-bold opacity-80 mr-1.5">
                        {item.role === 'user' ? '[YOU]:' : '[J.A.R.V.I.S.]:'}
                      </span>
                      <span className="whitespace-pre-wrap">{item.text}</span>
                    </div>
                  ))
                )}
                {isAskingQa && (
                  <div className="text-[11px] text-[#FFB000] animate-pulse px-2">
                    Analyzing visual telemetry...
                  </div>
                )}
                <div ref={qaEndRef} />
              </div>

              {/* Question Input + Mic */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskQuestion();
                }}
                className="flex items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={toggleMicQuestion}
                  className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                    isListeningMic
                      ? 'bg-[#FF3B30]/25 border-[#FF3B30] text-[#FF3B30] animate-pulse'
                      : 'bg-[#07080A]/75 border-[#8C5E1A]/50 text-[#FFB000] hover:text-[#FFD54F]'
                  }`}
                  title="Ask question by voice"
                >
                  {isListeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  placeholder="Ask anything about any object on camera..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#07080A]/80 border border-[#FFB000]/35 text-xs font-mono-hud text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFD54F]"
                />
                <button
                  type="submit"
                  disabled={!questionInput.trim() || isAskingQa}
                  className="px-3 py-2 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-bold text-xs font-mono-hud flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>ASK</span>
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[#8C5E1A]/40 bg-[#12141A]/75 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono-hud text-[#9CA3AF]">
            {analysis
              ? `Last scan model: ${analysis.modelUsed || 'gemini-4-hydrogen'} • ${analysis.objects.length} objects mapped`
              : 'Ready for live CV object recognition and visual diagnostics'}
          </span>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-[#07080A]/60 border border-[#8C5E1A]/45 text-xs font-mono-hud text-[#9CA3AF] hover:text-[#F5F2EB] cursor-pointer"
            >
              DISENGAGE
            </button>
            <button
              type="button"
              onClick={handleSendToChat}
              className="px-4 py-1.5 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs font-mono-hud transition-colors flex items-center space-x-1.5 shadow-[0_0_12px_rgba(255,176,0,0.45)] cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>TRANSMIT TO CHAT</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Mic,
  Square,
  Play,
  RotateCcw,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Sliders,
  CheckCircle2,
  Eye,
  EyeOff,
  Activity,
  Volume2,
} from 'lucide-react';
import { JarvisSettings } from '../types';
import { audioManager } from '../utils/audio';
import {
  VOICE_ENROLLMENT_PROMPTS,
  VoiceAudioFrameFeatures,
  VoiceSampleRecord,
  StoredVoiceProfile,
  clearStoredVoiceProfile,
  encodeFloat32ToWavBlob,
  extractAudioFrameFeatures,
  hashBackupPin,
  loadStoredVoiceProfile,
  mergeVoiceSampleVectors,
  saveStoredVoiceProfile,
  summarizeFrameWindow,
} from '../utils/voiceBiometrics';

interface VoiceProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  onProfileChanged?: (profile: StoredVoiceProfile | null) => void;
}

interface SlotCaptureState {
  record: VoiceSampleRecord | null;
  playbackUrl: string | null;
}

const SAMPLE_DURATION_MS = 3000;

export const VoiceProfileModal: React.FC<VoiceProfileModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onProfileChanged,
}) => {
  const [enrolledProfile, setEnrolledProfile] = useState<StoredVoiceProfile | null>(() =>
    loadStoredVoiceProfile()
  );
  const [slots, setSlots] = useState<[SlotCaptureState, SlotCaptureState, SlotCaptureState]>([
    { record: null, playbackUrl: null },
    { record: null, playbackUrl: null },
    { record: null, playbackUrl: null },
  ]);
  const [recordingSlot, setRecordingSlot] = useState<0 | 1 | 2 | null>(null);
  const [countdownMs, setCountdownMs] = useState<number>(SAMPLE_DURATION_MS);
  const [playingSlot, setPlayingSlot] = useState<0 | 1 | 2 | null>(null);
  const [backupPin, setBackupPin] = useState<string>('');
  const [showPin, setShowPin] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<{
    rms: number;
    pitchHz: number;
    centroidHz: number;
    zcr: number;
    gateOpen: boolean;
  }>({ rms: 0, pitchHz: 0, centroidHz: 0, zcr: 0, gateOpen: false });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const recordTimeoutRef = useRef<number | null>(null);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const noiseFloorRef = useRef<number>(settings.voiceNoiseGateFloor ?? 0.012);

  useEffect(() => {
    noiseFloorRef.current = settings.voiceNoiseGateFloor ?? 0.012;
  }, [settings.voiceNoiseGateFloor]);

  // Sync existing profile slots on open
  useEffect(() => {
    if (!isOpen) return;
    const loaded = loadStoredVoiceProfile();
    setEnrolledProfile(loaded);
    setStatusNotice(null);
    if (loaded && Array.isArray(loaded.samples) && loaded.samples.length === 3) {
      setSlots((prev) => [
        { record: loaded.samples[0] || null, playbackUrl: prev[0].playbackUrl },
        { record: loaded.samples[1] || null, playbackUrl: prev[1].playbackUrl },
        { record: loaded.samples[2] || null, playbackUrl: prev[2].playbackUrl },
      ]);
    }
  }, [isOpen]);

  const stopActiveCapture = () => {
    if (recordTimeoutRef.current !== null) {
      window.clearTimeout(recordTimeoutRef.current);
      recordTimeoutRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {}
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setRecordingSlot(null);
    setCountdownMs(SAMPLE_DURATION_MS);
  };

  useEffect(() => {
    if (!isOpen) {
      stopActiveCapture();
      if (playbackAudioRef.current) {
        playbackAudioRef.current.pause();
        playbackAudioRef.current = null;
      }
      setPlayingSlot(null);
    }
    return () => {
      stopActiveCapture();
    };
  }, [isOpen]);

  const drawCircularWaveform = (
    timeBuf: Float32Array,
    rms: number,
    gateOpen: boolean,
    progressPct: number
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.min(w, h) * 0.3;

    ctx.clearRect(0, 0, w, h);

    // Outer ambient ring
    ctx.beginPath();
    ctx.arc(cx, cy, baseR + 26, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(140, 94, 26, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Countdown arc
    ctx.beginPath();
    ctx.arc(
      cx,
      cy,
      baseR + 26,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, progressPct))
    );
    ctx.strokeStyle = '#FFD54F';
    ctx.lineWidth = 3;
    ctx.shadowBlur = 12;
    ctx.shadowColor = '#FFB000';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Circular radial audio waveform
    const points = 96;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const idx = Math.floor(((i % points) / points) * timeBuf.length);
      const sample = timeBuf[idx] || 0;
      const angle = (i / points) * Math.PI * 2 - Math.PI / 2;
      const amp = gateOpen ? sample * 46 : sample * 14;
      const r = baseR + amp + Math.min(16, rms * 80);
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = gateOpen ? '#FFB000' : 'rgba(156, 163, 175, 0.45)';
    ctx.lineWidth = gateOpen ? 2.4 : 1.4;
    ctx.shadowBlur = gateOpen ? 14 : 0;
    ctx.shadowColor = '#FFB000';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner core circle
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = gateOpen ? 'rgba(255, 176, 0, 0.14)' : 'rgba(18, 20, 26, 0.8)';
    ctx.fill();
    ctx.strokeStyle = gateOpen ? '#FFD54F' : 'rgba(140, 94, 26, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };

  const startSlotRecording = async (slotIndex: 0 | 1 | 2) => {
    stopActiveCapture();
    setStatusNotice(null);
    if (playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      playbackAudioRef.current = null;
      setPlayingSlot(null);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.25;
      analyserRef.current = analyser;

      const processor = audioCtx.createScriptProcessor(2048, 1, 1);
      processorRef.current = processor;

      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      const pcmChunks: Float32Array[] = [];
      const capturedFrames: VoiceAudioFrameFeatures[] = [];
      const timeBuf = new Float32Array(analyser.fftSize) as Float32Array<ArrayBuffer>;
      const freqBuf = new Uint8Array(analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>;
      const startedAt = performance.now();

      processor.onaudioprocess = (ev) => {
        const ch = ev.inputBuffer.getChannelData(0);
        pcmChunks.push(new Float32Array(ch));
      };

      setRecordingSlot(slotIndex);
      setCountdownMs(SAMPLE_DURATION_MS);
      audioManager.playHudChirp('mic');

      const sampleFrame = () => {
        if (!analyserRef.current || !audioCtxRef.current) return;
        const elapsed = performance.now() - startedAt;
        const remaining = Math.max(0, SAMPLE_DURATION_MS - elapsed);
        setCountdownMs(remaining);

        const floor = noiseFloorRef.current;
        const feat = extractAudioFrameFeatures(
          analyserRef.current,
          audioCtxRef.current.sampleRate,
          timeBuf,
          freqBuf,
          Math.max(0.004, floor * 0.75)
        );
        const gateOpen = feat.rms >= floor;
        setLiveTelemetry({
          rms: feat.rms,
          pitchHz: Math.round(feat.pitchHz),
          centroidHz: Math.round(feat.spectralCentroidHz),
          zcr: Number(feat.zeroCrossingRate.toFixed(3)),
          gateOpen,
        });

        if (gateOpen) {
          capturedFrames.push(feat);
        }

        drawCircularWaveform(timeBuf, feat.rms, gateOpen, elapsed / SAMPLE_DURATION_MS);

        if (elapsed < SAMPLE_DURATION_MS) {
          rafRef.current = requestAnimationFrame(sampleFrame);
        }
      };

      rafRef.current = requestAnimationFrame(sampleFrame);

      recordTimeoutRef.current = window.setTimeout(() => {
        const sampleRate = audioCtx.sampleRate || 44100;
        stopActiveCapture();

        const vector = summarizeFrameWindow(capturedFrames, Math.max(0.004, noiseFloorRef.current));
        if (!vector || capturedFrames.length < 4) {
          setStatusNotice({
            type: 'err',
            text: `Sample ${slotIndex + 1} was too quiet or below the RMS noise gate (${noiseFloorRef.current.toFixed(3)}). Please speak clearly and re-record.`,
          });
          audioManager.playHudChirp('reject');
          return;
        }

        const wavBlob = encodeFloat32ToWavBlob(pcmChunks, sampleRate);
        const url = URL.createObjectURL(wavBlob);

        const record: VoiceSampleRecord = {
          slotIndex,
          promptText: VOICE_ENROLLMENT_PROMPTS[slotIndex],
          durationMs: SAMPLE_DURATION_MS,
          recordedAt: Date.now(),
          voicedFrameCount: capturedFrames.filter((f) => f.isVoiced).length || capturedFrames.length,
          features: vector,
        };

        setSlots((prev) => {
          const next = [...prev] as [SlotCaptureState, SlotCaptureState, SlotCaptureState];
          if (next[slotIndex].playbackUrl) {
            try {
              URL.revokeObjectURL(next[slotIndex].playbackUrl!);
            } catch {}
          }
          next[slotIndex] = { record, playbackUrl: url };
          return next;
        });

        audioManager.playHudChirp('response');
        setStatusNotice({
          type: 'ok',
          text: `Sample ${slotIndex + 1} captured (${vector.meanPitchHz} Hz · ${Math.round(vector.spectralCentroidHz)} Hz centroid).`,
        });
      }, SAMPLE_DURATION_MS);
    } catch (err: any) {
      stopActiveCapture();
      setStatusNotice({
        type: 'err',
        text: err?.message || 'Microphone permission denied or unavailable.',
      });
      audioManager.playHudChirp('alert');
    }
  };

  const handlePlayBack = (slotIndex: 0 | 1 | 2) => {
    const slot = slots[slotIndex];
    if (!slot.playbackUrl) {
      setStatusNotice({
        type: 'err',
        text: `No audio buffer in memory for Sample ${slotIndex + 1}. Click Re-record to audition live.`,
      });
      return;
    }

    if (playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      playbackAudioRef.current = null;
    }

    if (playingSlot === slotIndex) {
      setPlayingSlot(null);
      return;
    }

    const audio = new Audio(slot.playbackUrl);
    playbackAudioRef.current = audio;
    setPlayingSlot(slotIndex);
    audio.onended = () => {
      setPlayingSlot(null);
      playbackAudioRef.current = null;
    };
    audio.onerror = () => {
      setPlayingSlot(null);
      playbackAudioRef.current = null;
    };
    audio.play().catch(() => setPlayingSlot(null));
  };

  const handleDeleteSample = (slotIndex: 0 | 1 | 2) => {
    if (playingSlot === slotIndex && playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      playbackAudioRef.current = null;
      setPlayingSlot(null);
    }
    setSlots((prev) => {
      const next = [...prev] as [SlotCaptureState, SlotCaptureState, SlotCaptureState];
      if (next[slotIndex].playbackUrl) {
        try {
          URL.revokeObjectURL(next[slotIndex].playbackUrl!);
        } catch {}
      }
      next[slotIndex] = { record: null, playbackUrl: null };
      return next;
    });
    audioManager.playHudChirp('click');
  };

  const handleSaveVoiceprint = async () => {
    const records = slots.map((s) => s.record);
    if (records.some((r) => !r)) {
      setStatusNotice({
        type: 'err',
        text: 'Please record all 3 voice samples before saving your Voiceprint.',
      });
      audioManager.playHudChirp('reject');
      return;
    }

    const cleanPin = backupPin.trim();
    if (!cleanPin && !enrolledProfile?.backupPinHash) {
      setStatusNotice({
        type: 'err',
        text: 'Enter a custom Backup PIN passphrase (at least 4 characters) for emergency unlock.',
      });
      audioManager.playHudChirp('reject');
      return;
    }
    if (cleanPin && cleanPin.length < 4) {
      setStatusNotice({
        type: 'err',
        text: 'Backup PIN passphrase must be at least 4 characters long.',
      });
      audioManager.playHudChirp('reject');
      return;
    }

    const validRecords = records as VoiceSampleRecord[];
    const merged = mergeVoiceSampleVectors(validRecords.map((r) => r.features));
    const pinHash = cleanPin
      ? await hashBackupPin(cleanPin)
      : enrolledProfile!.backupPinHash;

    const profile: StoredVoiceProfile = {
      version: 1,
      enrolledAt: enrolledProfile?.enrolledAt || Date.now(),
      updatedAt: Date.now(),
      sampleCount: 3,
      samples: validRecords,
      voiceprint: merged,
      backupPinHash: pinHash,
    };

    saveStoredVoiceProfile(profile);
    setEnrolledProfile(profile);
    setBackupPin('');
    onProfileChanged?.(profile);
    audioManager.playHudChirp('startup');
    setStatusNotice({
      type: 'ok',
      text: `Voiceprint Enrolled & Sealed (${merged.meanPitchHz} Hz avg pitch · ${Math.round(merged.spectralCentroidHz)} Hz centroid).`,
    });
  };

  const handleClearVoiceprint = () => {
    clearStoredVoiceProfile();
    setEnrolledProfile(null);
    setSlots([
      { record: null, playbackUrl: null },
      { record: null, playbackUrl: null },
      { record: null, playbackUrl: null },
    ]);
    onUpdateSettings({ voiceLockEnabled: false });
    onProfileChanged?.(null);
    audioManager.playHudChirp('click');
    setStatusNotice({ type: 'ok', text: 'Voiceprint cleared from local storage.' });
  };

  if (!isOpen) return null;

  const allSlotsFilled = slots.every((s) => Boolean(s.record));
  const noiseFloor = settings.voiceNoiseGateFloor ?? 0.012;
  const strictness = settings.voiceLockStrictness || 'balanced';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-[#07080A]/88 backdrop-blur-xl animate-in fade-in duration-150">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col hud-glass-modal glass-sheen rounded-3xl border border-[#FFB000]/40 overflow-hidden shadow-[0_25px_75px_rgba(0,0,0,0.95),0_0_32px_rgba(255,176,0,0.28)]">
        {/* Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#8C5E1A]/45 bg-[#12141A]/85">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/50 flex items-center justify-center">
              <Activity className="w-5 h-5 text-[#FFB000]" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#FFD54F]">
                Voice Profile &amp; Speaker Lock
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Record 3 short phrases so JARVIS recognizes your voice and filters background noise
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {enrolledProfile ? (
              <span className="px-3 py-1 rounded-lg hud-glass-active text-[#FFD54F] text-xs font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#FFD54F]" />
                <span>Voiceprint Enrolled</span>
              </span>
            ) : (
              <span className="px-3 py-1 rounded-lg hud-glass-subtle text-[#9CA3AF] text-xs flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>Not Enrolled</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                stopActiveCapture();
                onClose();
              }}
              className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 text-xs">
          {/* Notice Banner */}
          {statusNotice && (
            <div
              className={`px-4 py-2.5 rounded-xl border flex items-center justify-between gap-2 backdrop-blur-md ${
                statusNotice.type === 'err'
                  ? 'bg-[#FF3B30]/15 border-[#FF3B30]/70 text-[#FF3B30]'
                  : 'hud-glass-active text-[#FFD54F]'
              }`}
            >
              <span>{statusNotice.text}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className="opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Top Calibration Grid: Live Circular Visualizer + RMS Noise Gate & Voice Lock Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Circular Live Waveform Visualizer */}
            <div className="lg:col-span-5 p-4 rounded-2xl hud-glass-tile flex flex-col items-center justify-center space-y-3">
              <div className="relative flex items-center justify-center">
                <canvas
                  ref={canvasRef}
                  width={210}
                  height={210}
                  className="w-[180px] h-[180px] sm:w-[210px] sm:h-[210px]"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="font-orbitron text-lg font-bold text-[#FFD54F] tabular-nums">
                    {recordingSlot !== null
                      ? `${(countdownMs / 1000).toFixed(1)}s`
                      : enrolledProfile
                      ? `${enrolledProfile.voiceprint.meanPitchHz}Hz`
                      : 'READY'}
                  </span>
                  <span className="text-[10px] text-[#9CA3AF]">
                    {recordingSlot !== null
                      ? `SAMPLE ${recordingSlot + 1} REC`
                      : enrolledProfile
                      ? 'ENROLLED BASELINE'
                      : 'HOLD MIC STEADY'}
                  </span>
                </div>
              </div>

              {/* Countdown Progress Bar */}
              <div className="w-full space-y-1">
                <div className="h-2 w-full rounded-full bg-[#12141A] border border-[#8C5E1A]/40 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#FFB000] to-[#FFD54F] transition-all duration-75"
                    style={{
                      width:
                        recordingSlot !== null
                          ? `${Math.max(0, Math.min(100, ((SAMPLE_DURATION_MS - countdownMs) / SAMPLE_DURATION_MS) * 100))}%`
                          : '0%',
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#9CA3AF] tabular-nums">
                  <span>RMS: {liveTelemetry.rms.toFixed(3)}</span>
                  <span>PITCH: {liveTelemetry.pitchHz} Hz</span>
                  <span>CENTROID: {liveTelemetry.centroidHz} Hz</span>
                  <span>ZCR: {liveTelemetry.zcr.toFixed(3)}</span>
                </div>
              </div>
            </div>

            {/* Noise Gate Floor, Strictness & Voice Lock Controls */}
            <div className="lg:col-span-7 p-4 rounded-2xl hud-glass-tile space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#FFD54F] font-bold">
                  <Sliders className="w-4 h-4 text-[#FFB000]" />
                  <span>Noise Gate &amp; Voice Lock</span>
                </div>
                <button
                  type="button"
                  disabled={!enrolledProfile}
                  onClick={() => {
                    onUpdateSettings({ voiceLockEnabled: !settings.voiceLockEnabled });
                    audioManager.playHudChirp('click');
                  }}
                  className={`px-3 py-1 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-40 ${
                    settings.voiceLockEnabled && enrolledProfile
                      ? 'bg-[#FFB000] border-[#FFD54F] text-[#07080A]'
                      : 'hud-glass-subtle text-[#9CA3AF]'
                  }`}
                >
                  Voice Lock: {settings.voiceLockEnabled && enrolledProfile ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Adjustable RMS Volume Floor Gate */}
              <div className="p-3 rounded-xl hud-glass-subtle space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F2EB] flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-[#FFB000]" />
                    <span>Background Noise Filter Level</span>
                  </span>
                  <span className="text-[#FFD54F] font-bold tabular-nums">
                    {noiseFloor.toFixed(3)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.004"
                  max="0.060"
                  step="0.002"
                  value={noiseFloor}
                  onChange={(e) =>
                    onUpdateSettings({ voiceNoiseGateFloor: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#FFB000] cursor-pointer"
                />
                <p className="text-[10px] text-[#9CA3AF]">
                  Audio below this RMS energy floor (distant TV or background chatter) is gated out and never triggers recording or commands.
                </p>
              </div>

              {/* Strictness Selector */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-[#9CA3AF]">SPEAKER VERIFICATION STRICTNESS</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'strict', label: 'Strict', sub: '≥ 82% match' },
                      { id: 'balanced', label: 'Balanced', sub: '≥ 72% match' },
                      { id: 'relaxed', label: 'Relaxed', sub: '≥ 60% match' },
                    ] as const
                  ).map((opt) => {
                    const active = strictness === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ voiceLockStrictness: opt.id });
                          audioManager.playHudChirp('click');
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.25)]'
                            : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#F5F2EB]'
                        }`}
                      >
                        <div className="font-bold text-xs">{opt.label}</div>
                        <div className="text-[10px] opacity-80">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {enrolledProfile && (
                <div className="p-2.5 rounded-xl bg-[#FFB000]/10 border border-[#FFB000]/35 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                  <div>
                    <span className="text-[#9CA3AF] block">MEAN PITCH</span>
                    <span className="text-[#FFD54F] font-bold">{enrolledProfile.voiceprint.meanPitchHz} Hz</span>
                  </div>
                  <div>
                    <span className="text-[#9CA3AF] block">PITCH VAR</span>
                    <span className="text-[#FFD54F] font-bold">{enrolledProfile.voiceprint.pitchVariance}</span>
                  </div>
                  <div>
                    <span className="text-[#9CA3AF] block">CENTROID</span>
                    <span className="text-[#FFD54F] font-bold">{Math.round(enrolledProfile.voiceprint.spectralCentroidHz)} Hz</span>
                  </div>
                  <div>
                    <span className="text-[#9CA3AF] block">ZCR BASE</span>
                    <span className="text-[#FFD54F] font-bold">{enrolledProfile.voiceprint.zeroCrossingRate.toFixed(3)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 3 Guided Voice Enrollment Slots */}
          <div className="space-y-2.5">
            <div className="text-[#FFD54F] font-bold tracking-wider">
              GUIDED 3-SAMPLE VOICEPRINT CAPTURE (3.0 SECONDS EACH)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {([0, 1, 2] as const).map((slotIdx) => {
                const slot = slots[slotIdx];
                const isRec = recordingSlot === slotIdx;
                const isPlay = playingSlot === slotIdx;
                const hasSample = Boolean(slot.record);

                return (
                  <div
                    key={slotIdx}
                    className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-3 transition-all ${
                      isRec
                        ? 'hud-glass-active'
                        : hasSample
                        ? 'hud-glass-tile border-[#FFB000]/45'
                        : 'hud-glass-subtle'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#FFB000]">
                          SAMPLE {slotIdx + 1} / 3
                        </span>
                        {hasSample && (
                          <span className="text-[10px] text-[#FFD54F] flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>CAPTURED</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#F5F2EB] font-semibold leading-snug">
                        Say: &ldquo;{VOICE_ENROLLMENT_PROMPTS[slotIdx]}&rdquo;
                      </p>
                      {slot.record && (
                        <div className="text-[10px] text-[#9CA3AF] pt-1 space-y-0.5 tabular-nums">
                          <div>
                            Pitch: <span className="text-[#FFD54F]">{slot.record.features.meanPitchHz} Hz</span> · Centroid:{' '}
                            <span className="text-[#FFD54F]">{Math.round(slot.record.features.spectralCentroidHz)} Hz</span>
                          </div>
                          <div>Voiced Frames: {slot.record.voicedFrameCount}</div>
                        </div>
                      )}
                    </div>

                    {/* Actions: Record / Re-record, Play Back, Delete */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={recordingSlot !== null && !isRec}
                        onClick={() => (isRec ? stopActiveCapture() : startSlotRecording(slotIdx))}
                        className={`flex-1 py-2 px-2.5 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                          isRec
                            ? 'bg-[#FF3B30] text-[#F5F2EB]'
                            : 'bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A]'
                        }`}
                      >
                        {isRec ? (
                          <>
                            <Square className="w-3.5 h-3.5" />
                            <span>RECORDING...</span>
                          </>
                        ) : hasSample ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Re-record</span>
                          </>
                        ) : (
                          <>
                            <Mic className="w-3.5 h-3.5" />
                            <span>Record (3s)</span>
                          </>
                        )}
                      </button>

                      {hasSample && (
                        <>
                          <button
                            type="button"
                            disabled={!slot.playbackUrl || recordingSlot !== null}
                            onClick={() => handlePlayBack(slotIdx)}
                            className="py-2 px-2.5 rounded-xl bg-[#12141A] hover:bg-[#FFB000]/15 border border-[#FFB000]/40 text-[#FFD54F] disabled:opacity-40 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            title={
                              slot.playbackUrl
                                ? 'Play back recorded sample'
                                : 'Re-record to listen to live audio buffer'
                            }
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{isPlay ? 'Stop' : 'Play Back'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={recordingSlot !== null}
                            onClick={() => handleDeleteSample(slotIdx)}
                            className="p-2 rounded-xl bg-[#FF3B30]/15 hover:bg-[#FF3B30]/25 border border-[#FF3B30]/45 text-[#FF3B30] cursor-pointer"
                            title="Delete Sample"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Backup PIN Passphrase & Save Voiceprint */}
          <div className="p-4 rounded-2xl hud-glass-tile flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-3">
            <div className="flex-1 space-y-1.5">
              <label className="text-[11px] text-[#FFD54F] font-bold flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>
                  BACKUP PIN PASSPHRASE{' '}
                  {enrolledProfile?.backupPinHash ? '(Optional update — existing PIN active)' : '(Required)'}
                </span>
              </label>
              <div className="relative flex items-center">
                <input
                  type={showPin ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={32}
                  value={backupPin}
                  onChange={(e) => setBackupPin(e.target.value)}
                  placeholder={
                    enrolledProfile?.backupPinHash
                      ? '•••• (leave blank to keep current PIN)'
                      : 'Enter backup PIN or passphrase (min 4 chars)'
                  }
                  className="hud-glass-input w-full pl-3.5 pr-10 py-2.5 rounded-xl text-xs text-[#F5F2EB] placeholder:text-[#9CA3AF]/55 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute right-3 text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                  title={showPin ? 'Hide PIN' : 'Show PIN'}
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {enrolledProfile && (
                <button
                  type="button"
                  onClick={handleClearVoiceprint}
                  className="px-3.5 py-2.5 rounded-xl bg-[#FF3B30]/15 hover:bg-[#FF3B30]/25 border border-[#FF3B30]/50 text-[#FF3B30] font-bold text-xs cursor-pointer"
                >
                  RESET
                </button>
              )}
              <button
                type="button"
                disabled={!allSlotsFilled || recordingSlot !== null}
                onClick={handleSaveVoiceprint}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 disabled:opacity-45 text-[#07080A] font-orbitron font-bold text-xs flex items-center gap-2 shadow-[0_0_20px_rgba(255,176,0,0.4)] cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Save Voiceprint</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

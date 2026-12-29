/**
 * Web Audio Manager for Stark HUD Sound FX, 24kHz PCM Playback,
 * Pitch Shifting, and Audio Visualizer Analysis.
 */

class StarkAudioManager {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private isMuted: boolean = false;
  private soundFxEnabled: boolean = true;

  public getContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx({ sampleRate: 24000 });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.8;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  public async resumeContext(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch (_) {}
    }
  }

  public setSoundFxEnabled(enabled: boolean) {
    this.soundFxEnabled = enabled;
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      this.stopPlayback();
      this.stopStreamPCM();
    }
  }

  public isMutedState(): boolean {
    return this.isMuted;
  }

  // Synthesize futuristic Stark HUD UI sounds
  public playHudChirp(
    type:
      | 'click'
      | 'engage'
      | 'response'
      | 'alert'
      | 'startup'
      | 'mic'
      | 'reject'
      | 'tactical_warn'
      | 'scanner'
      | 'briefing'
  ) {
    if (!this.soundFxEnabled || this.isMuted) return;
    try {
      const ctx = this.getContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;

      if (type === 'click') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1400, now);
        osc.frequency.exponentialRampToValueAtTime(700, now + 0.04);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
        osc.start(now);
        osc.stop(now + 0.04);
      } else if (type === 'engage') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (type === 'response') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.setValueAtTime(880, now + 0.06); // A5
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'mic') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.09); // C6
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (type === 'startup') {
        // Multi-frequency Arc Reactor charge sound
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.exponentialRampToValueAtTime(1200, now + 0.35);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
      } else if (type === 'alert') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(800, now);
        osc.frequency.setValueAtTime(600, now + 0.08);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.22);
      } else if (type === 'reject') {
        // Subtle low-tone voice-lock rejection chime
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(135, now + 0.18);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.24);
      } else if (type === 'tactical_warn') {
        // Subtle two-pulse amber tactical warning chime for proactive alerts
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(680, now);
        osc.frequency.setValueAtTime(510, now + 0.11);
        osc.frequency.setValueAtTime(680, now + 0.24);
        osc.frequency.setValueAtTime(480, now + 0.35);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.008, now + 0.2);
        gain.gain.linearRampToValueAtTime(0.08, now + 0.25);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.start(now);
        osc.stop(now + 0.5);
      } else if (type === 'scanner') {
        // Sci-fi HUD optical screen scanner sweep
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(1850, now + 0.22);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.42);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.065, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
        osc.start(now);
        osc.stop(now + 0.46);
      } else if (type === 'briefing') {
        // Smooth ascending arrival chime
        osc.type = 'sine';
        osc.frequency.setValueAtTime(392.0, now); // G4
        osc.frequency.setValueAtTime(523.25, now + 0.09); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.18); // E5
        osc.frequency.setValueAtTime(783.99, now + 0.28); // G5
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.055, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.start(now);
        osc.stop(now + 0.56);
      }
    } catch (_) {}
  }

  // Convert raw 24kHz 16-bit little-endian PCM (or RIFF WAV) base64 string to Web Audio Buffer
  public pcmBase64ToAudioBuffer(base64: string, sampleRate = 24000): AudioBuffer {
    const ctx = this.getContext();
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    let dataOffset = 0;
    let effectiveSampleRate = sampleRate;
    // Detect RIFF/WAVE header (unary Gemini TTS returns complete 24kHz WAV)
    if (
      len >= 44 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x41 && // A
      bytes[10] === 0x56 && // V
      bytes[11] === 0x45 // E
    ) {
      const view = new DataView(bytes.buffer);
      const parsedRate = view.getUint32(24, true);
      if (parsedRate >= 8000 && parsedRate <= 96000) {
        effectiveSampleRate = parsedRate;
      }
      // Scan chunks starting at byte 12 to find 'data' chunk cleanly
      let pos = 12;
      dataOffset = 44;
      while (pos + 8 <= len) {
        const chunkId =
          String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
        const chunkSize = view.getUint32(pos + 4, true);
        if (chunkId === 'data') {
          dataOffset = pos + 8;
          break;
        }
        pos += 8 + chunkSize + (chunkSize % 2);
      }
    }

    const availableBytes = Math.max(0, len - dataOffset);
    const evenByteLen = availableBytes - (availableBytes % 2);
    const pcmSlice = bytes.slice(dataOffset, dataOffset + evenByteLen);
    const int16 = new Int16Array(pcmSlice.buffer);
    const sampleCount = Math.max(1, int16.length);
    const audioBuffer = ctx.createBuffer(1, sampleCount, effectiveSampleRate);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < int16.length; i++) {
      channelData[i] = int16[i] / 32768.0;
    }
    return audioBuffer;
  }

  private nextStreamTime = 0;
  private activeStreamSources: AudioBufferSourceNode[] = [];
  private lastChunkQueuedAt = 0;
  private lastPlaybackEndedAt = 0;

  // Seamlessly schedule incoming streaming PCM audio chunks on the hardware clock
  public queueStreamPCM(base64: string, pitchFactor = 1.0, sampleRate = 24000) {
    if (this.isMuted) return;
    try {
      const buffer = this.pcmBase64ToAudioBuffer(base64, sampleRate);
      const ctx = this.getContext();
      if (ctx.state === 'suspended') {
        try { ctx.resume(); } catch (_) {}
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const rate = Math.max(0.65, Math.min(1.45, pitchFactor));
      source.playbackRate.value = rate;

      if (this.analyser) {
        source.connect(this.analyser);
      } else {
        source.connect(ctx.destination);
      }

      const duration = buffer.duration / rate;
      // Guard against runaway nextStreamTime drift if ctx paused/resumed
      if (this.nextStreamTime < ctx.currentTime) {
        this.nextStreamTime = ctx.currentTime;
      }
      const startTime = Math.max(ctx.currentTime, this.nextStreamTime);
      source.start(startTime);
      this.nextStreamTime = startTime + duration;
      this.lastChunkQueuedAt = Date.now();

      this.activeStreamSources.push(source);
      source.onended = () => {
        const idx = this.activeStreamSources.indexOf(source);
        if (idx >= 0) this.activeStreamSources.splice(idx, 1);
        if (this.activeStreamSources.length === 0) {
          this.lastPlaybackEndedAt = Date.now();
          const currentContext = this.getContext();
          this.nextStreamTime = currentContext ? currentContext.currentTime : 0;
        }
      };
    } catch (e) {
      console.error('Queue stream PCM error:', e);
    }
  }

  // Instantly cancel all scheduled streaming audio (e.g. user barge-in)
  public stopStreamPCM() {
    for (const src of this.activeStreamSources) {
      try {
        src.stop();
        src.disconnect();
      } catch (_) {}
    }
    this.activeStreamSources = [];
    this.lastChunkQueuedAt = 0;
    this.lastPlaybackEndedAt = Date.now();
    const ctx = this.getContext();
    this.nextStreamTime = ctx ? ctx.currentTime : 0;
  }

  public isStreamingAudioActive(): boolean {
    if (this.activeStreamSources.length === 0) return false;
    const ctx = this.getContext();
    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (_) {}
      // Never lock microphone forever if browser suspended playback AudioContext
      if (this.lastChunkQueuedAt > 0 && Date.now() - this.lastChunkQueuedAt > 6000) {
        this.stopStreamPCM();
        return false;
      }
    }
    if (ctx.currentTime >= this.nextStreamTime + 0.1) {
      this.activeStreamSources = [];
      this.nextStreamTime = ctx.currentTime;
      this.lastPlaybackEndedAt = Date.now();
      return false;
    }
    if (this.lastChunkQueuedAt > 0 && Date.now() - this.lastChunkQueuedAt > 25000) {
      this.stopStreamPCM();
      return false;
    }
    return ctx.currentTime < this.nextStreamTime;
  }

  public isAnyAudioPlaying(): boolean {
    if (this.isStreamingAudioActive()) return true;
    if (this.currentSource !== null) return true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking) return true;
      } catch (_) {}
    }
    return false;
  }

  public getTimeSinceLastPlaybackMs(): number {
    if (this.isAnyAudioPlaying()) return 0;
    if (this.lastPlaybackEndedAt <= 0) return Infinity;
    return Date.now() - this.lastPlaybackEndedAt;
  }

  // Play audio buffer with customized pitch & speed factor
  public playAudioBuffer(
    buffer: AudioBuffer,
    pitchFactor = 1.0,
    onEnded?: () => void
  ): AudioBufferSourceNode {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    this.stopPlayback();
    this.stopStreamPCM();
    if (this.isMuted) {
      if (onEnded) onEnded();
      return {} as any;
    }

    const ctx = this.getContext();
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Pitch adjustment: playbackRate adjusts pitch and speed simultaneously.
    // 0.8x gives a deeper classic Stark JARVIS voice.
    // 1.18x gives a clean, cute, energetic aesthetic male AI voice.
    source.playbackRate.value = Math.max(0.65, Math.min(1.45, pitchFactor));

    if (this.analyser) {
      source.connect(this.analyser);
    } else {
      source.connect(ctx.destination);
    }

    source.onended = () => {
      if (this.currentSource === source) {
        this.currentSource = null;
      }
      if (onEnded) onEnded();
    };

    source.start();
    this.currentSource = source;
    return source;
  }

  // Play raw PCM base64 directly with pitch factor
  public playPCM(
    base64: string,
    pitchFactor = 1.0,
    sampleRate = 24000,
    onEnded?: () => void
  ) {
    try {
      const buffer = this.pcmBase64ToAudioBuffer(base64, sampleRate);
      return this.playAudioBuffer(buffer, pitchFactor, onEnded);
    } catch (e) {
      console.error('Failed to play PCM audio:', e);
      if (onEnded) onEnded();
    }
  }

  public stopPlayback() {
    if (this.currentSource) {
      try {
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch (_) {}
      this.currentSource = null;
    }
  }

  // Get frequency data for visualizer (0 - 255 values)
  public getFrequencyData(array: Uint8Array): void {
    if (this.analyser) {
      this.analyser.getByteFrequencyData(array as any);
    } else {
      array.fill(0);
    }
  }

  // Check if currently playing
  public isPlaying(): boolean {
    return this.currentSource !== null;
  }
}

export const audioManager = new StarkAudioManager();

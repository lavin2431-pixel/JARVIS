/**
 * J.A.R.V.I.S. Voice Biometrics, Real-Time Web Audio DSP & Speaker Verification Engine.
 * Extracts RMS volume, Autocorrelation Pitch (Hz), Spectral Centroid (Hz),
 * Zero-Crossing Rate, and Normalized Spectral/Temporal Energy Envelope.
 */

export type VoiceLockStrictness = 'strict' | 'balanced' | 'relaxed';

export const VOICE_PROFILE_STORAGE_KEY = 'jarvis_voice_profile';

export const VOICE_ENROLLMENT_PROMPTS = [
  'J.A.R.V.I.S., run system diagnostics',
  'J.A.R.V.I.S., authorize primary user protocol',
  'J.A.R.V.I.S., execute command sequence',
] as const;

export interface VoiceAudioFrameFeatures {
  rms: number;
  pitchHz: number;
  spectralCentroidHz: number;
  zeroCrossingRate: number;
  bandEnergies: number[]; // 12 L2-normalized vocal band bins
  isVoiced: boolean;
  timestamp: number;
}

export interface VoiceprintVector {
  meanPitchHz: number;
  pitchVariance: number;
  spectralCentroidHz: number;
  centroidVariance: number;
  zeroCrossingRate: number;
  zcrVariance: number;
  energyEnvelope: number[]; // 12 spectral band bins + 4 temporal energy bins (L2-normalized)
  meanRms: number;
}

export interface VoiceSampleRecord {
  slotIndex: 0 | 1 | 2;
  promptText: string;
  durationMs: number;
  recordedAt: number;
  voicedFrameCount: number;
  features: VoiceprintVector;
}

export interface StoredVoiceProfile {
  version: 1;
  enrolledAt: number;
  updatedAt: number;
  sampleCount: number;
  samples: VoiceSampleRecord[];
  voiceprint: VoiceprintVector;
  backupPinHash: string;
}

export interface VoiceSimilarityEvaluation {
  scorePct: number;
  cosinePct: number;
  featurePct: number;
  pitchHz: number;
  centroidHz: number;
  zcr: number;
  thresholdPct: number;
  authorized: boolean;
}

const BAND_EDGES_HZ: Array<[number, number]> = [
  [80, 150],
  [150, 250],
  [250, 400],
  [400, 600],
  [600, 850],
  [850, 1200],
  [1200, 1700],
  [1700, 2300],
  [2300, 3100],
  [3100, 4000],
  [4000, 5000],
  [5000, 6500],
];

export function getStrictnessThreshold(strictness: VoiceLockStrictness = 'balanced'): number {
  if (strictness === 'strict') return 82;
  if (strictness === 'relaxed') return 60;
  return 72;
}

export function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-9) {
    return vec.map(() => 0);
  }
  return vec.map((v) => v / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-9) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

/**
 * Estimate fundamental pitch (Hz) via normalized autocorrelation with parabolic peak refinement.
 * Operates over human vocal fundamental range (65 Hz - 420 Hz).
 */
export function estimatePitchAutocorrelation(
  buffer: Float32Array<ArrayBufferLike>,
  sampleRate: number,
  rmsThreshold = 0.004
): number {
  const N = buffer.length;
  if (N < 256 || sampleRate <= 0) return 0;

  // Remove DC offset and measure energy
  let mean = 0;
  for (let i = 0; i < N; i++) mean += buffer[i];
  mean /= N;

  let energy = 0;
  const centered = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = buffer[i] - mean;
    centered[i] = v;
    energy += v * v;
  }
  const rms = Math.sqrt(energy / N);
  if (rms < rmsThreshold || energy <= 1e-9) return 0;

  const minLag = Math.max(8, Math.floor(sampleRate / 420));
  const maxLag = Math.min(Math.floor(N / 2) - 2, Math.floor(sampleRate / 65));
  if (maxLag <= minLag) return 0;

  // Compute normalized autocorrelation across candidate vocal lags
  const corr = new Float32Array(maxLag + 2);
  let pastFirstDip = false;
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let normA = 0;
    let normB = 0;
    const limit = N - lag;
    for (let i = 0; i < limit; i++) {
      const a = centered[i];
      const b = centered[i + lag];
      sum += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const val = denom > 1e-9 ? sum / denom : 0;
    corr[lag] = val;

    if (!pastFirstDip && val < 0.15) {
      pastFirstDip = true;
    }
    if (pastFirstDip && val > bestCorr) {
      bestCorr = val;
      bestLag = lag;
    }
  }

  // If signal stayed correlated from minLag (high pitch voice), allow direct peak search
  if (bestLag === -1) {
    for (let lag = minLag + 1; lag < maxLag; lag++) {
      if (corr[lag] > corr[lag - 1] && corr[lag] >= corr[lag + 1] && corr[lag] > bestCorr) {
        bestCorr = corr[lag];
        bestLag = lag;
      }
    }
  }

  // Clarity gate to avoid noise false positives
  if (bestLag <= 0 || bestCorr < 0.42) return 0;

  // Parabolic interpolation around peak lag
  const y0 = corr[bestLag - 1] ?? bestCorr;
  const y1 = corr[bestLag];
  const y2 = corr[bestLag + 1] ?? bestCorr;
  const denom = 2 * (2 * y1 - y0 - y2);
  const shift = Math.abs(denom) > 1e-6 ? (y2 - y0) / denom : 0;
  const refinedLag = bestLag + Math.max(-0.5, Math.min(0.5, shift));

  const pitch = sampleRate / refinedLag;
  if (!Number.isFinite(pitch) || pitch < 65 || pitch > 420) return 0;
  return pitch;
}

/**
 * Extracts real-time acoustic features from an AnalyserNode (fftSize = 2048).
 */
export function extractAudioFrameFeatures(
  analyser: AnalyserNode,
  sampleRate: number,
  timeBuf?: Float32Array<ArrayBuffer>,
  freqBuf?: Uint8Array<ArrayBuffer>,
  minVoicedRms = 0.005
): VoiceAudioFrameFeatures {
  const fftSize = analyser.fftSize || 2048;
  const tBuf =
    timeBuf && timeBuf.length === fftSize ? timeBuf : (new Float32Array(fftSize) as Float32Array<ArrayBuffer>);
  const binCount = analyser.frequencyBinCount || fftSize / 2;
  const fBuf =
    freqBuf && freqBuf.length === binCount ? freqBuf : (new Uint8Array(binCount) as Uint8Array<ArrayBuffer>);

  analyser.getFloatTimeDomainData(tBuf);
  analyser.getByteFrequencyData(fBuf);

  // 1. RMS & Zero-Crossing Rate
  let sumSq = 0;
  let zeroCrossings = 0;
  let prev = tBuf[0] || 0;
  for (let i = 0; i < tBuf.length; i++) {
    const x = tBuf[i];
    sumSq += x * x;
    if (i > 0 && ((prev >= 0 && x < 0) || (prev < 0 && x >= 0))) {
      zeroCrossings++;
    }
    prev = x;
  }
  const rms = Math.sqrt(sumSq / tBuf.length);
  const zeroCrossingRate = tBuf.length > 1 ? zeroCrossings / (tBuf.length - 1) : 0;

  // 2. Autocorrelation Pitch (Hz)
  const pitchHz = estimatePitchAutocorrelation(tBuf, sampleRate, Math.max(0.003, minVoicedRms * 0.7));

  // 3. Spectral Centroid & 12-band energy envelope
  const binHz = sampleRate / fftSize;
  let weightedFreqSum = 0;
  let magSum = 0;
  const rawBands = new Array<number>(BAND_EDGES_HZ.length).fill(0);
  const bandCounts = new Array<number>(BAND_EDGES_HZ.length).fill(0);

  const minBin = Math.max(1, Math.floor(60 / binHz));
  const maxBin = Math.min(binCount - 1, Math.ceil(7500 / binHz));

  for (let i = minBin; i <= maxBin; i++) {
    const freq = i * binHz;
    const mag = fBuf[i] / 255;
    if (mag > 0.01) {
      weightedFreqSum += freq * mag;
      magSum += mag;
    }
    for (let b = 0; b < BAND_EDGES_HZ.length; b++) {
      const [lo, hi] = BAND_EDGES_HZ[b];
      if (freq >= lo && freq < hi) {
        rawBands[b] += mag;
        bandCounts[b]++;
        break;
      }
    }
  }

  for (let b = 0; b < rawBands.length; b++) {
    if (bandCounts[b] > 0) {
      rawBands[b] /= bandCounts[b];
    }
  }

  const spectralCentroidHz = magSum > 1e-6 ? weightedFreqSum / magSum : 0;
  const bandEnergies = l2Normalize(rawBands);
  const isVoiced = rms >= minVoicedRms && pitchHz >= 65 && pitchHz <= 420;

  return {
    rms,
    pitchHz,
    spectralCentroidHz,
    zeroCrossingRate,
    bandEnergies,
    isVoiced,
    timestamp: Date.now(),
  };
}

function computeMeanAndVariance(values: number[], minVariance = 1e-6): { mean: number; variance: number } {
  if (values.length === 0) return { mean: 0, variance: minVariance };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / Math.max(1, values.length);
  return { mean, variance: Math.max(minVariance, variance) };
}

/**
 * Summarizes a window of captured audio frames into a speaker voiceprint vector.
 */
export function summarizeFrameWindow(
  frames: VoiceAudioFrameFeatures[],
  rmsFloor = 0.008
): VoiceprintVector | null {
  if (!frames || frames.length === 0) return null;

  const voiced = frames.filter((f) => f.isVoiced && f.rms >= rmsFloor);
  const active = voiced.length >= 3 ? voiced : frames.filter((f) => f.rms >= rmsFloor);
  if (active.length === 0) return null;

  const pitchVals = active.filter((f) => f.pitchHz > 0).map((f) => f.pitchHz);
  const centroidVals = active.filter((f) => f.spectralCentroidHz > 0).map((f) => f.spectralCentroidHz);
  const zcrVals = active.map((f) => f.zeroCrossingRate);
  const rmsVals = active.map((f) => f.rms);

  const pitchStats = computeMeanAndVariance(pitchVals.length > 0 ? pitchVals : [145], 25);
  const centroidStats = computeMeanAndVariance(centroidVals.length > 0 ? centroidVals : [1400], 15000);
  const zcrStats = computeMeanAndVariance(zcrVals, 0.0004);
  const meanRms = rmsVals.reduce((a, b) => a + b, 0) / Math.max(1, rmsVals.length);

  // Average 12 spectral bands
  const avgSpectral = new Array<number>(12).fill(0);
  for (const frame of active) {
    for (let b = 0; b < 12; b++) {
      avgSpectral[b] += frame.bandEnergies[b] || 0;
    }
  }
  const normSpectral = l2Normalize(avgSpectral);

  // 4-bin temporal energy envelope across utterance quartiles
  const temporal = [0, 0, 0, 0];
  const temporalCounts = [0, 0, 0, 0];
  for (let i = 0; i < active.length; i++) {
    const q = Math.min(3, Math.floor((i / active.length) * 4));
    temporal[q] += active[i].rms;
    temporalCounts[q]++;
  }
  for (let q = 0; q < 4; q++) {
    if (temporalCounts[q] > 0) temporal[q] /= temporalCounts[q];
  }
  const normTemporal = l2Normalize(temporal);

  const energyEnvelope = l2Normalize([...normSpectral, ...normTemporal]);

  return {
    meanPitchHz: Math.round(pitchStats.mean * 10) / 10,
    pitchVariance: Math.round(pitchStats.variance * 10) / 10,
    spectralCentroidHz: Math.round(centroidStats.mean * 10) / 10,
    centroidVariance: Math.round(centroidStats.variance * 10) / 10,
    zeroCrossingRate: Math.round(zcrStats.mean * 10000) / 10000,
    zcrVariance: Math.round(zcrStats.variance * 1000000) / 1000000,
    energyEnvelope,
    meanRms: Math.round(meanRms * 10000) / 10000,
  };
}

/**
 * Merges the 3 calibration sample feature vectors into a single averaged enrolled voiceprint.
 */
export function mergeVoiceSampleVectors(samples: VoiceprintVector[]): VoiceprintVector {
  const n = Math.max(1, samples.length);
  const meanPitchHz = samples.reduce((s, v) => s + v.meanPitchHz, 0) / n;
  const meanCentroid = samples.reduce((s, v) => s + v.spectralCentroidHz, 0) / n;
  const meanZcr = samples.reduce((s, v) => s + v.zeroCrossingRate, 0) / n;
  const meanRms = samples.reduce((s, v) => s + v.meanRms, 0) / n;

  const pooledPitchVar =
    samples.reduce((s, v) => s + v.pitchVariance + Math.pow(v.meanPitchHz - meanPitchHz, 2), 0) / n;
  const pooledCentroidVar =
    samples.reduce(
      (s, v) => s + v.centroidVariance + Math.pow(v.spectralCentroidHz - meanCentroid, 2),
      0
    ) / n;
  const pooledZcrVar =
    samples.reduce((s, v) => s + v.zcrVariance + Math.pow(v.zeroCrossingRate - meanZcr, 2), 0) / n;

  const envLen = 16;
  const avgEnv = new Array<number>(envLen).fill(0);
  for (const sample of samples) {
    for (let i = 0; i < envLen; i++) {
      avgEnv[i] += sample.energyEnvelope[i] || 0;
    }
  }
  const energyEnvelope = l2Normalize(avgEnv);

  return {
    meanPitchHz: Math.round(meanPitchHz * 10) / 10,
    pitchVariance: Math.round(Math.max(30, pooledPitchVar) * 10) / 10,
    spectralCentroidHz: Math.round(meanCentroid * 10) / 10,
    centroidVariance: Math.round(Math.max(20000, pooledCentroidVar) * 10) / 10,
    zeroCrossingRate: Math.round(meanZcr * 10000) / 10000,
    zcrVariance: Math.round(Math.max(0.0005, pooledZcrVar) * 1000000) / 1000000,
    energyEnvelope,
    meanRms: Math.round(meanRms * 10000) / 10000,
  };
}

/**
 * Evaluates a live audio frame window against the enrolled speaker voiceprint.
 */
export function evaluateVoiceSimilarity(
  liveFrames: VoiceAudioFrameFeatures[],
  enrolled: VoiceprintVector,
  strictness: VoiceLockStrictness = 'balanced',
  rmsFloor = 0.008
): VoiceSimilarityEvaluation | null {
  const liveVec = summarizeFrameWindow(liveFrames, rmsFloor);
  if (!liveVec) return null;

  const thresholdPct = getStrictnessThreshold(strictness);

  // 1. Cosine similarity on the text-independent 12-bin spectral timbre profile
  const liveSpectral = l2Normalize(liveVec.energyEnvelope.slice(0, 12));
  const enrolledSpectral = l2Normalize(enrolled.energyEnvelope.slice(0, 12));
  const cos = cosineSimilarity(liveSpectral, enrolledSpectral);
  // Map typical vocal cosine range [0.55..0.99] into [0..100]
  const cosinePct = Math.max(0, Math.min(100, ((cos - 0.52) / 0.45) * 100));

  // 2. Weighted Gaussian distance similarity across Pitch, Spectral Centroid, and ZCR
  const pitchStd = Math.max(24, Math.min(85, Math.sqrt(enrolled.pitchVariance) * 2.2));
  const pitchDiff = Math.abs(liveVec.meanPitchHz - enrolled.meanPitchHz);
  const pitchScore = Math.exp(-0.5 * Math.pow(pitchDiff / pitchStd, 2)) * 100;

  const centroidStd = Math.max(320, Math.min(1100, Math.sqrt(enrolled.centroidVariance) * 2.3));
  const centroidDiff = Math.abs(liveVec.spectralCentroidHz - enrolled.spectralCentroidHz);
  const centroidScore = Math.exp(-0.5 * Math.pow(centroidDiff / centroidStd, 2)) * 100;

  const zcrStd = Math.max(0.032, Math.min(0.1, Math.sqrt(enrolled.zcrVariance) * 2.5));
  const zcrDiff = Math.abs(liveVec.zeroCrossingRate - enrolled.zeroCrossingRate);
  const zcrScore = Math.exp(-0.5 * Math.pow(zcrDiff / zcrStd, 2)) * 100;

  const featurePct = pitchScore * 0.46 + centroidScore * 0.34 + zcrScore * 0.2;
  const scorePct = Math.round(Math.max(0, Math.min(100, cosinePct * 0.48 + featurePct * 0.52)));

  return {
    scorePct,
    cosinePct: Math.round(cosinePct),
    featurePct: Math.round(featurePct),
    pitchHz: Math.round(liveVec.meanPitchHz),
    centroidHz: Math.round(liveVec.spectralCentroidHz),
    zcr: Number(liveVec.zeroCrossingRate.toFixed(3)),
    thresholdPct,
    authorized: scorePct >= thresholdPct,
  };
}

/**
 * Deterministic salted SHA-256 hash for Backup PIN storage in localStorage.
 */
export async function hashBackupPin(pin: string): Promise<string> {
  const clean = pin.trim();
  const salted = `stark-voice-pin-v1:${clean}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(salted);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic multi-round hash if subtle crypto unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < salted.length; i++) {
    const c = salted.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyBackupPin(candidate: string, storedProfile: StoredVoiceProfile | null): Promise<boolean> {
  if (!storedProfile?.backupPinHash || !candidate.trim()) return false;
  const hash = await hashBackupPin(candidate);
  return hash === storedProfile.backupPinHash;
}

export function loadStoredVoiceProfile(): StoredVoiceProfile | null {
  try {
    const raw = localStorage.getItem(VOICE_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredVoiceProfile;
    if (
      parsed &&
      parsed.voiceprint &&
      typeof parsed.voiceprint.meanPitchHz === 'number' &&
      Array.isArray(parsed.voiceprint.energyEnvelope)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredVoiceProfile(profile: StoredVoiceProfile): void {
  localStorage.setItem(VOICE_PROFILE_STORAGE_KEY, JSON.stringify(profile));
}

export function clearStoredVoiceProfile(): void {
  localStorage.removeItem(VOICE_PROFILE_STORAGE_KEY);
}

/**
 * Encodes Float32 PCM chunks into a standard WAV Blob for instant Play Back verification.
 */
export function encodeFloat32ToWavBlob(chunks: Float32Array[], sampleRate: number): Blob {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;

  const buffer = new ArrayBuffer(44 + totalLength * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalLength * 2, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

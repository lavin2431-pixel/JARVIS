import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

export interface HandLandmark3D {
  x: number; // normalized 0..1 (mirrored for natural front-camera control)
  y: number; // normalized 0..1
  z: number; // relative depth (~ -0.2 .. +0.2)
}

export type HandGestureType =
  | 'NONE'
  | 'OPEN_PALM'
  | 'POINT'
  | 'PINCH_LEFT'
  | 'PINCH_RIGHT'
  | 'SCROLL'
  | 'FIST'
  | 'THUMBS_UP'
  | 'THUMBS_DOWN'
  | 'SWIPE_LEFT'
  | 'SWIPE_RIGHT';

export interface HandTrackingFrame {
  detected: boolean;
  landmarks: HandLandmark3D[]; // 21 landmarks
  cursorX: number; // smoothed 0..1 laptop coordinate
  cursorY: number; // smoothed 0..1 laptop coordinate
  rawCursorX: number;
  rawCursorY: number;
  gesture: HandGestureType;
  pinchStrength: number; // 0..1
  rightPinchStrength: number; // 0..1
  scrollDeltaY: number; // signed delta for two-finger scroll
  swipeEvent: 'left' | 'right' | null;
  confidence: number;
  mode: 'mediapipe' | 'optical-fallback';
  handedness: 'Left' | 'Right' | 'Hand';
}

// Official 21-landmark MediaPipe hand bone topology
export const HAND_CONNECTIONS: ReadonlyArray<[number, number]> = [
  // Palm
  [0, 1], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17],
  // Thumb
  [1, 2], [2, 3], [3, 4],
  // Index
  [5, 6], [6, 7], [7, 8],
  // Middle
  [9, 10], [10, 11], [11, 12],
  // Ring
  [13, 14], [14, 15], [15, 16],
  // Pinky
  [17, 18], [18, 19], [19, 20],
];

// Low-latency adaptive One-Euro filter for jitter-free yet snappy 3D hand tracking
class OneEuroFilter {
  private prevValue = 0;
  private prevDeriv = 0;
  private prevTime = 0;
  private initialized = false;

  reset() {
    this.initialized = false;
    this.prevValue = 0;
    this.prevDeriv = 0;
    this.prevTime = 0;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2.0 * Math.PI * Math.max(0.001, cutoff));
    return 1.0 / (1.0 + tau / Math.max(0.001, dt));
  }

  filter(value: number, timestampSec: number, minCutoff = 1.35, beta = 12.0, dCutoff = 1.0): number {
    if (!this.initialized) {
      this.initialized = true;
      this.prevValue = value;
      this.prevDeriv = 0;
      this.prevTime = timestampSec;
      return value;
    }
    const dt = Math.max(1 / 120, Math.min(0.2, timestampSec - this.prevTime));
    this.prevTime = timestampSec;

    const rawDeriv = (value - this.prevValue) / dt;
    const ad = this.alpha(dCutoff, dt);
    const smoothDeriv = ad * rawDeriv + (1 - ad) * this.prevDeriv;
    this.prevDeriv = smoothDeriv;

    const cutoff = minCutoff + beta * Math.abs(smoothDeriv);
    const a = this.alpha(cutoff, dt);
    const result = a * value + (1 - a) * this.prevValue;
    this.prevValue = result;
    return result;
  }
}

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const MEDIAPIPE_HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function dist2D(a: HandLandmark3D, b: HandLandmark3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

// Build a clean articulated 21-point synthetic hand centered on optical motion centroid
function buildFallbackHand(cx: number, cy: number, spread: number, tSec: number): HandLandmark3D[] {
  const s = Math.max(0.08, Math.min(0.22, spread));
  const breathe = Math.sin(tSec * 2.5) * 0.004;
  const wrist: HandLandmark3D = { x: cx, y: Math.min(0.96, cy + s * 0.85), z: 0 };
  const pts: HandLandmark3D[] = [wrist];
  // Thumb 1..4
  pts.push({ x: cx - s * 0.34, y: cy + s * 0.56, z: -0.02 });
  pts.push({ x: cx - s * 0.56, y: cy + s * 0.28, z: -0.04 });
  pts.push({ x: cx - s * 0.68, y: cy - s * 0.02, z: -0.05 });
  pts.push({ x: cx - s * 0.72, y: cy - s * 0.26 + breathe, z: -0.06 });
  // Index 5..8
  pts.push({ x: cx - s * 0.28, y: cy + s * 0.14, z: -0.01 });
  pts.push({ x: cx - s * 0.32, y: cy - s * 0.25, z: -0.03 });
  pts.push({ x: cx - s * 0.34, y: cy - s * 0.58, z: -0.045 });
  pts.push({ x: cx - s * 0.35, y: cy - s * 0.85 + breathe, z: -0.055 });
  // Middle 9..12
  pts.push({ x: cx - s * 0.03, y: cy + s * 0.09, z: 0 });
  pts.push({ x: cx - s * 0.03, y: cy - s * 0.32, z: -0.02 });
  pts.push({ x: cx - s * 0.03, y: cy - s * 0.66, z: -0.035 });
  pts.push({ x: cx - s * 0.03, y: cy - s * 0.94 - breathe, z: -0.045 });
  // Ring 13..16
  pts.push({ x: cx + s * 0.22, y: cy + s * 0.15, z: 0.01 });
  pts.push({ x: cx + s * 0.24, y: cy - s * 0.22, z: -0.005 });
  pts.push({ x: cx + s * 0.26, y: cy - s * 0.54, z: -0.018 });
  pts.push({ x: cx + s * 0.27, y: cy - s * 0.78 + breathe, z: -0.026 });
  // Pinky 17..20
  pts.push({ x: cx + s * 0.44, y: cy + s * 0.27, z: 0.025 });
  pts.push({ x: cx + s * 0.48, y: cy - s * 0.03, z: 0.012 });
  pts.push({ x: cx + s * 0.51, y: cy - s * 0.28, z: 0.004 });
  pts.push({ x: cx + s * 0.53, y: cy - s * 0.49 - breathe, z: -0.004 });
  return pts;
}

export class HandGestureEngine {
  private landmarker: HandLandmarker | null = null;
  private mode: 'mediapipe' | 'optical-fallback' = 'optical-fallback';
  private initPromise: Promise<'mediapipe' | 'optical-fallback'> | null = null;
  private disposed = false;

  // Per-landmark 3D One-Euro filters
  private xFilters: OneEuroFilter[] = Array.from({ length: 21 }, () => new OneEuroFilter());
  private yFilters: OneEuroFilter[] = Array.from({ length: 21 }, () => new OneEuroFilter());
  private zFilters: OneEuroFilter[] = Array.from({ length: 21 }, () => new OneEuroFilter());
  private cursorXFilter = new OneEuroFilter();
  private cursorYFilter = new OneEuroFilter();

  // Motion & gesture state
  private lastVideoTime = -1;
  private lastScrollY: number | null = null;
  private palmHistory: Array<{ x: number; y: number; t: number }> = [];
  private lastSwipeMs = 0;
  private lastGesture: HandGestureType = 'NONE';
  private gestureHoldCount = 0;
  private stableGesture: HandGestureType = 'NONE';

  // Optical fallback buffers
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private fallbackCtx: CanvasRenderingContext2D | null = null;
  private prevGray: Uint8Array | null = null;
  private fbX = 0.5;
  private fbY = 0.5;
  private fbActiveFrames = 0;

  // Calibration parameters (updatable live)
  public smoothing = 0.65; // 0 (snappy) .. 1 (ultra silky)
  public sensitivity = 1.35; // active region zoom factor (1.0 .. 2.2)

  async init(onStatus?: (label: string) => void): Promise<'mediapipe' | 'optical-fallback'> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        onStatus?.('Loading 3D hand tracking neural model...');
        const vision = await Promise.race([
          FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error('WASM load timeout')), 9000)
          ),
        ]);
        if (this.disposed) return 'optical-fallback';

        let lm: HandLandmarker | null = null;
        try {
          lm = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MEDIAPIPE_HAND_MODEL_URL,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.45,
            minHandPresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        } catch {
          // Graceful CPU fallback when GPU delegate isn't available
          lm = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MEDIAPIPE_HAND_MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.45,
            minHandPresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        }

        if (this.disposed) {
          lm.close();
          return 'optical-fallback';
        }
        this.landmarker = lm;
        this.mode = 'mediapipe';
        onStatus?.('3D 21-Point Hand Tracking Active');
        return 'mediapipe';
      } catch (err) {
        console.warn('[HandGestureEngine] Falling back to optical motion tracker:', err);
        this.mode = 'optical-fallback';
        onStatus?.('Optical Motion Hand Tracking Active');
        return 'optical-fallback';
      }
    })();

    return this.initPromise;
  }

  private getCutoffParams() {
    // Higher smoothing -> lower minCutoff & lower beta (silky gliding)
    const s = clamp01(this.smoothing);
    return {
      minCutoff: 0.55 + (1 - s) * 2.4,
      beta: 4.5 + (1 - s) * 18.0,
      cursorMinCutoff: 0.45 + (1 - s) * 2.1,
      cursorBeta: 6.0 + (1 - s) * 20.0,
    };
  }

  private mapToActiveScreen(normVal: number): number {
    // Shrinks active tracking area around center so tiny wrist motions reach screen corners
    const sens = Math.max(1.0, Math.min(2.4, this.sensitivity));
    const halfSpan = 0.5 / sens;
    const mapped = (normVal - (0.5 - halfSpan)) / (halfSpan * 2);
    return clamp01(mapped);
  }

  private classifyGesture(lm: HandLandmark3D[]): {
    gesture: HandGestureType;
    pinchStrength: number;
    rightPinchStrength: number;
  } {
    const wrist = lm[0];
    const thumbTip = lm[4];
    const indexMcp = lm[5];
    const indexPip = lm[6];
    const indexTip = lm[8];
    const middleMcp = lm[9];
    const middlePip = lm[10];
    const middleTip = lm[12];
    const ringPip = lm[14];
    const ringTip = lm[16];
    const pinkyPip = lm[18];
    const pinkyTip = lm[20];

    const palmScale = Math.max(0.06, dist2D(wrist, middleMcp));
    const thumbIndexDist = dist2D(thumbTip, indexTip) / palmScale;
    const thumbMiddleDist = dist2D(thumbTip, middleTip) / palmScale;

    // Extension measured by tip-to-wrist distance vs pip-to-wrist distance
    const isExt = (tip: HandLandmark3D, pip: HandLandmark3D) =>
      dist2D(tip, wrist) > dist2D(pip, wrist) * 1.12;
    const isCurl = (tip: HandLandmark3D, pip: HandLandmark3D) =>
      dist2D(tip, wrist) < dist2D(pip, wrist) * 1.03;

    const indexUp = isExt(indexTip, indexPip);
    const middleUp = isExt(middleTip, middlePip);
    const ringUp = isExt(ringTip, ringPip);
    const pinkyUp = isExt(pinkyTip, pinkyPip);

    const thumbUpVertical =
      thumbTip.y < indexMcp.y - palmScale * 0.42 &&
      isCurl(indexTip, indexPip) &&
      isCurl(middleTip, middlePip) &&
      isCurl(ringTip, ringPip) &&
      isCurl(pinkyTip, pinkyPip);

    const thumbDownVertical =
      thumbTip.y > middleMcp.y + palmScale * 0.45 &&
      isCurl(indexTip, indexPip) &&
      isCurl(middleTip, middlePip) &&
      isCurl(ringTip, ringPip) &&
      isCurl(pinkyTip, pinkyPip);

    const pinchStrength = clamp01(1 - (thumbIndexDist - 0.24) / 0.52);
    const rightPinchStrength = clamp01(1 - (thumbMiddleDist - 0.24) / 0.52);

    // Clear priority hierarchy
    if (thumbUpVertical) {
      return { gesture: 'THUMBS_UP', pinchStrength, rightPinchStrength };
    }
    if (thumbDownVertical) {
      return { gesture: 'THUMBS_DOWN', pinchStrength, rightPinchStrength };
    }
    if (thumbIndexDist < 0.36) {
      return { gesture: 'PINCH_LEFT', pinchStrength: 1, rightPinchStrength };
    }
    if (thumbMiddleDist < 0.34 && indexUp) {
      return { gesture: 'PINCH_RIGHT', pinchStrength, rightPinchStrength: 1 };
    }
    if (!indexUp && !middleUp && !ringUp && !pinkyUp) {
      return { gesture: 'FIST', pinchStrength, rightPinchStrength };
    }
    if (indexUp && middleUp && !ringUp && !pinkyUp) {
      return { gesture: 'SCROLL', pinchStrength, rightPinchStrength };
    }
    if (indexUp && !middleUp && !ringUp && !pinkyUp) {
      return { gesture: 'POINT', pinchStrength, rightPinchStrength };
    }
    if (indexUp && middleUp && ringUp && pinkyUp) {
      return { gesture: 'OPEN_PALM', pinchStrength, rightPinchStrength };
    }
    return { gesture: 'POINT', pinchStrength, rightPinchStrength };
  }

  private detectOpticalFallback(video: HTMLVideoElement, nowMs: number): HandTrackingFrame {
    const w = 96;
    const h = 72;
    if (!this.fallbackCanvas) {
      this.fallbackCanvas = document.createElement('canvas');
      this.fallbackCanvas.width = w;
      this.fallbackCanvas.height = h;
      this.fallbackCtx = this.fallbackCanvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this.fallbackCtx;
    if (!ctx) {
      return this.emptyFrame(nowMs / 1000);
    }

    // Mirror horizontally for natural webcam feel
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(video, -w, 0, w, h);
    ctx.restore();

    const img = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    let sumX = 0;
    let sumY = 0;
    let sumW = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        const r = img[p];
        const g = img[p + 1];
        const b = img[p + 2];
        const luma = (r * 77 + g * 150 + b * 29) >> 8;
        gray[idx] = luma;

        if (this.prevGray) {
          const diff = Math.abs(luma - this.prevGray[idx]);
          if (diff > 22) {
            const weight = diff * diff;
            sumX += (x / w) * weight;
            sumY += (y / h) * weight;
            sumW += weight;
          }
        }
      }
    }
    this.prevGray = gray;

    const motionDetected = sumW > 65000;
    if (motionDetected) {
      const targetX = sumX / sumW;
      const targetY = sumY / sumW;
      const alpha = 0.22 + (1 - this.smoothing) * 0.22;
      this.fbX += (targetX - this.fbX) * alpha;
      this.fbY += (targetY - this.fbY) * alpha;
      this.fbActiveFrames = Math.min(20, this.fbActiveFrames + 3);
    } else {
      this.fbActiveFrames = Math.max(0, this.fbActiveFrames - 1);
    }

    const tSec = nowMs / 1000;
    const detected = this.fbActiveFrames > 2;
    const rawLm = buildFallbackHand(this.fbX, this.fbY, motionDetected ? 0.14 : 0.125, tSec);
    const { cursorMinCutoff, cursorBeta } = this.getCutoffParams();
    const mappedX = this.mapToActiveScreen(this.fbX);
    const mappedY = this.mapToActiveScreen(this.fbY);
    const cx = this.cursorXFilter.filter(mappedX, tSec, cursorMinCutoff, cursorBeta);
    const cy = this.cursorYFilter.filter(mappedY, tSec, cursorMinCutoff, cursorBeta);

    // Swipe check on optical centroid
    let swipeEvent: 'left' | 'right' | null = null;
    if (detected) {
      this.palmHistory.push({ x: cx, y: cy, t: nowMs });
      while (this.palmHistory.length > 0 && nowMs - this.palmHistory[0].t > 320) {
        this.palmHistory.shift();
      }
      if (this.palmHistory.length >= 4 && nowMs - this.lastSwipeMs > 950) {
        const dx = cx - this.palmHistory[0].x;
        if (Math.abs(dx) > 0.34) {
          swipeEvent = dx > 0 ? 'right' : 'left';
          this.lastSwipeMs = nowMs;
          this.palmHistory = [];
        }
      }
    }

    return {
      detected,
      landmarks: rawLm,
      cursorX: cx,
      cursorY: cy,
      rawCursorX: mappedX,
      rawCursorY: mappedY,
      gesture: swipeEvent ? (swipeEvent === 'left' ? 'SWIPE_LEFT' : 'SWIPE_RIGHT') : detected ? 'POINT' : 'OPEN_PALM',
      pinchStrength: 0,
      rightPinchStrength: 0,
      scrollDeltaY: 0,
      swipeEvent,
      confidence: detected ? 0.65 : 0.2,
      mode: 'optical-fallback',
      handedness: 'Hand',
    };
  }

  private emptyFrame(_tSec: number): HandTrackingFrame {
    return {
      detected: false,
      landmarks: [],
      cursorX: 0.5,
      cursorY: 0.5,
      rawCursorX: 0.5,
      rawCursorY: 0.5,
      gesture: 'NONE',
      pinchStrength: 0,
      rightPinchStrength: 0,
      scrollDeltaY: 0,
      swipeEvent: null,
      confidence: 0,
      mode: this.mode,
      handedness: 'Hand',
    };
  }

  processVideoFrame(video: HTMLVideoElement, mirror = true): HandTrackingFrame {
    const nowMs = performance.now();
    const tSec = nowMs / 1000;

    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return this.emptyFrame(tSec);
    }

    if (this.mode !== 'mediapipe' || !this.landmarker) {
      return this.detectOpticalFallback(video, nowMs);
    }

    if (video.currentTime === this.lastVideoTime) {
      // No new camera frame decoded yet — return no-op so caller keeps smoothly interpolating
      return {
        ...this.emptyFrame(tSec),
        gesture: this.stableGesture,
      };
    }
    this.lastVideoTime = video.currentTime;

    let result;
    try {
      result = this.landmarker.detectForVideo(video, nowMs);
    } catch {
      return this.emptyFrame(tSec);
    }

    const rawHand = result?.landmarks?.[0];
    if (!rawHand || rawHand.length < 21) {
      this.lastScrollY = null;
      this.palmHistory = [];
      return this.emptyFrame(tSec);
    }

    const { minCutoff, beta, cursorMinCutoff, cursorBeta } = this.getCutoffParams();
    const smoothed: HandLandmark3D[] = new Array(21);
    for (let i = 0; i < 21; i++) {
      const p = rawHand[i];
      const rx = mirror ? 1 - p.x : p.x;
      smoothed[i] = {
        x: this.xFilters[i].filter(rx, tSec, minCutoff, beta),
        y: this.yFilters[i].filter(p.y, tSec, minCutoff, beta),
        z: this.zFilters[i].filter(p.z || 0, tSec, minCutoff, beta),
      };
    }

    // Use midpoint of index tip & palm anchor for ultra-stable pointing during pinches
    const rawCls = this.classifyGesture(smoothed);
    const pointSource = rawCls.gesture === 'PINCH_LEFT' ? smoothed[4] : smoothed[8];
    const mappedX = this.mapToActiveScreen(pointSource.x);
    const mappedY = this.mapToActiveScreen(pointSource.y);
    const cursorX = this.cursorXFilter.filter(mappedX, tSec, cursorMinCutoff, cursorBeta);
    const cursorY = this.cursorYFilter.filter(mappedY, tSec, cursorMinCutoff, cursorBeta);

    // Debounce gesture transitions slightly (2 frames) so clicks never flicker
    if (rawCls.gesture === this.lastGesture) {
      this.gestureHoldCount++;
    } else {
      this.lastGesture = rawCls.gesture;
      this.gestureHoldCount = 1;
    }
    if (this.gestureHoldCount >= 2 || rawCls.gesture === 'PINCH_LEFT' || rawCls.gesture === 'PINCH_RIGHT') {
      this.stableGesture = rawCls.gesture;
    }

    // Two-finger smooth scroll delta
    let scrollDeltaY = 0;
    if (this.stableGesture === 'SCROLL') {
      const midY = (smoothed[8].y + smoothed[12].y) * 0.5;
      if (this.lastScrollY !== null) {
        scrollDeltaY = midY - this.lastScrollY;
      }
      this.lastScrollY = midY;
    } else {
      this.lastScrollY = null;
    }

    // Open-palm swipe detection (horizontal velocity burst)
    let swipeEvent: 'left' | 'right' | null = null;
    if (this.stableGesture === 'OPEN_PALM') {
      const palmX = smoothed[9].x;
      const palmY = smoothed[9].y;
      this.palmHistory.push({ x: palmX, y: palmY, t: nowMs });
      while (this.palmHistory.length > 0 && nowMs - this.palmHistory[0].t > 320) {
        this.palmHistory.shift();
      }
      if (this.palmHistory.length >= 4 && nowMs - this.lastSwipeMs > 950) {
        const first = this.palmHistory[0];
        const dx = palmX - first.x;
        const dy = palmY - first.y;
        if (Math.abs(dx) > 0.24 && Math.abs(dx) > Math.abs(dy) * 1.8) {
          swipeEvent = dx > 0 ? 'right' : 'left';
          this.lastSwipeMs = nowMs;
          this.palmHistory = [];
        }
      }
    } else {
      this.palmHistory = [];
    }

    const rawHandLabel = result.handednesses?.[0]?.[0]?.categoryName;
    const handedness: 'Left' | 'Right' | 'Hand' =
      rawHandLabel === 'Left' ? 'Left' : rawHandLabel === 'Right' ? 'Right' : 'Hand';
    const confidence = result.handednesses?.[0]?.[0]?.score ?? 0.9;

    return {
      detected: true,
      landmarks: smoothed,
      cursorX,
      cursorY,
      rawCursorX: mappedX,
      rawCursorY: mappedY,
      gesture: swipeEvent ? (swipeEvent === 'left' ? 'SWIPE_LEFT' : 'SWIPE_RIGHT') : this.stableGesture,
      pinchStrength: rawCls.pinchStrength,
      rightPinchStrength: rawCls.rightPinchStrength,
      scrollDeltaY,
      swipeEvent,
      confidence,
      mode: 'mediapipe',
      handedness,
    };
  }

  resetFilters() {
    this.xFilters.forEach((f) => f.reset());
    this.yFilters.forEach((f) => f.reset());
    this.zFilters.forEach((f) => f.reset());
    this.cursorXFilter.reset();
    this.cursorYFilter.reset();
    this.lastScrollY = null;
    this.palmHistory = [];
  }

  dispose() {
    this.disposed = true;
    try {
      this.landmarker?.close();
    } catch {}
    this.landmarker = null;
    this.prevGray = null;
  }
}

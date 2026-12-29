export interface CameraAcquireResult {
  stream: MediaStream;
  facingMode: 'user' | 'environment';
  label: string;
}

export function diagnoseCameraError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return 'Camera access unavailable. Check browser permissions or retry.';
  }
  const e = err as { name?: string; message?: string };
  const name = e.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission denied. Allow camera access in your browser site settings and tap Retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera detected on this device. Connect a webcam or upload an image instead.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is currently in use by another app or browser tab. Close it and tap Retry.';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'Requested camera lens or resolution is unavailable on this device.';
  }
  if (name === 'SecurityError') {
    return 'Camera access requires a secure HTTPS connection.';
  }
  return e.message || 'Camera feed could not start. Check permissions or retry.';
}

export async function acquireCameraStream(opts: {
  preferredFacing?: 'user' | 'environment';
  width?: number;
  height?: number;
}): Promise<CameraAcquireResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    const err = new Error(
      'Camera API is unavailable in this browser or context (HTTPS required).'
    );
    err.name = 'SecurityError';
    throw err;
  }

  const preferredFacing = opts.preferredFacing ?? 'user';
  const width = opts.width ?? 640;
  const height = opts.height ?? 480;

  const attempts: MediaStreamConstraints[] = [
    {
      audio: false,
      video: {
        facingMode: { ideal: preferredFacing },
        width: { ideal: width },
        height: { ideal: height },
      },
    },
    {
      audio: false,
      video: {
        width: { ideal: Math.min(width, 640) },
        height: { ideal: Math.min(height, 480) },
      },
    },
    {
      audio: false,
      video: true,
    },
  ];

  let lastErr: unknown = null;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.() || {};
      const actualFacing: 'user' | 'environment' =
        settings.facingMode === 'environment'
          ? 'environment'
          : settings.facingMode === 'user'
          ? 'user'
          : preferredFacing;
      return {
        stream,
        facingMode: actualFacing,
        label: track?.label || 'Optical Sensor',
      };
    } catch (err) {
      lastErr = err;
      const name = (err as { name?: string })?.name || '';
      // Do not keep retrying if the user explicitly denied permission
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Camera unavailable.');
}

export function attachStreamToVideo(
  video: HTMLVideoElement | null,
  stream: MediaStream | null,
  onReady?: () => void
): () => void {
  if (!video) return () => {};
  if (!stream) {
    video.srcObject = null;
    return () => {};
  }

  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('muted', 'true');
  video.autoplay = true;

  if (video.srcObject !== stream) {
    video.srcObject = stream;
  }

  let notified = false;
  const markReady = () => {
    if (notified) return;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      notified = true;
      onReady?.();
    }
  };

  const tryPlay = () => {
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Retry once after next tick for Safari/iOS/embedded frames
        window.setTimeout(() => {
          video.play().catch(() => {});
        }, 120);
      });
    }
  };

  const onLoaded = () => {
    tryPlay();
    markReady();
  };
  const onCanPlay = () => {
    tryPlay();
    markReady();
  };
  const onPlaying = () => markReady();

  video.addEventListener('loadedmetadata', onLoaded);
  video.addEventListener('canplay', onCanPlay);
  video.addEventListener('playing', onPlaying);

  if (video.readyState >= 1) {
    tryPlay();
    markReady();
  }

  return () => {
    video.removeEventListener('loadedmetadata', onLoaded);
    video.removeEventListener('canplay', onCanPlay);
    video.removeEventListener('playing', onPlaying);
  };
}

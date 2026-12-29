import { safeFetchJson } from './safeFetch';

export type ProactiveAlertKind =
  | 'battery_low'
  | 'battery_full'
  | 'network_offline'
  | 'network_online';

export interface ProactiveAlertEvent {
  id: string;
  kind: ProactiveAlertKind;
  message: string;
  severity: 'warning' | 'info' | 'success';
  timestamp: number;
}

export interface HardwareSnapshot {
  batteryLevel: number | null;
  charging: boolean | null;
  online: boolean;
  effectiveType: string | null;
  downlinkMbps: number | null;
}

const KAITHAL_LAT = 29.8015;
const KAITHAL_LON = 76.3996;

function describeWeatherCode(code: number): string {
  if (code === 0) return 'clear skies';
  if (code === 1) return 'mainly clear conditions';
  if (code === 2) return 'partly cloudy skies';
  if (code === 3) return 'overcast skies';
  if (code === 45 || code === 48) return 'foggy conditions';
  if (code >= 51 && code <= 57) return 'light drizzle';
  if (code >= 61 && code <= 67) return 'rain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 80 && code <= 86) return 'passing showers';
  if (code >= 95) return 'thunderstorm activity';
  return 'ambient conditions';
}

class ProactiveIntelligenceEngine {
  private batteryObj: any = null;
  private initialized = false;
  private listeners = new Set<(alert: ProactiveAlertEvent) => void>();

  // Deduplication guards so alerts feel smart and never spam
  private lastLowAlertLevel = -1;
  private lastLowAlertMs = 0;
  private fullChargeNotified = false;
  private lastOnlineState: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private pollTimer: number | null = null;
  private briefingDeliveredThisSession = false;

  public start() {
    if (this.initialized || typeof window === 'undefined' || typeof navigator === 'undefined') {
      return;
    }
    this.initialized = true;
    this.lastOnlineState = navigator.onLine;

    // 1. Network Information API + Online/Offline listeners
    const onOffline = () => {
      if (this.lastOnlineState !== false) {
        this.lastOnlineState = false;
        this.emitAlert(
          'network_offline',
          'Warning: Network uplink lost, Sir. Transitioning to local standby mode.',
          'warning'
        );
      }
    };
    const onOnline = () => {
      if (this.lastOnlineState !== true) {
        this.lastOnlineState = true;
        this.emitAlert('network_online', 'Network link restored, Sir.', 'success');
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    // Optional Network Information connection change hook
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    if (conn && typeof conn.addEventListener === 'function') {
      conn.addEventListener('change', () => {
        if (!navigator.onLine) {
          onOffline();
        } else if (!this.lastOnlineState) {
          onOnline();
        }
      });
    }

    // 2. Battery Status API (navigator.getBattery())
    if ('getBattery' in navigator && typeof (navigator as any).getBattery === 'function') {
      (navigator as any)
        .getBattery()
        .then((battery: any) => {
          this.batteryObj = battery;
          const evaluate = () => this.evaluateBattery(battery);
          evaluate();
          battery.addEventListener('levelchange', evaluate);
          battery.addEventListener('chargingchange', evaluate);
        })
        .catch(() => {
          // Silently skip when Battery API is restricted
        });
    }

    // Periodic safety poll (every 30s)
    this.pollTimer = window.setInterval(() => {
      if (this.batteryObj) this.evaluateBattery(this.batteryObj);
      if (navigator.onLine && !this.lastOnlineState) onOnline();
      if (!navigator.onLine && this.lastOnlineState) onOffline();
    }, 30000);
  }

  private evaluateBattery(battery: any) {
    if (!battery || typeof battery.level !== 'number') return;
    const level = Math.round(battery.level * 100);
    const charging = Boolean(battery.charging);
    const now = Date.now();

    // Battery drops below 20% while unplugged
    if (level < 20 && !charging) {
      this.fullChargeNotified = false;
      const shouldFire =
        this.lastLowAlertLevel === -1 ||
        level <= this.lastLowAlertLevel - 3 ||
        now - this.lastLowAlertMs > 5 * 60 * 1000;
      if (shouldFire) {
        this.lastLowAlertLevel = level;
        this.lastLowAlertMs = now;
        this.emitAlert(
          'battery_low',
          `Warning: Power reserves are down to ${level} percent, Sir.`,
          'warning'
        );
      }
      return;
    }

    if (charging || level >= 25) {
      this.lastLowAlertLevel = -1;
    }

    // Battery finishes charging to 100%
    if (level >= 100 && charging && !this.fullChargeNotified) {
      this.fullChargeNotified = true;
      this.emitAlert(
        'battery_full',
        'Power reserves have reached 100 percent, Sir. Charging complete.',
        'success'
      );
    } else if (level < 98) {
      this.fullChargeNotified = false;
    }
  }

  private emitAlert(
    kind: ProactiveAlertKind,
    message: string,
    severity: 'warning' | 'info' | 'success'
  ) {
    const evt: ProactiveAlertEvent = {
      id: `proactive-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      message,
      severity,
      timestamp: Date.now(),
    };
    this.listeners.forEach((fn) => {
      try {
        fn(evt);
      } catch {}
    });
  }

  public subscribeAlerts(fn: (alert: ProactiveAlertEvent) => void): () => void {
    this.start();
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public async getHardwareSnapshot(): Promise<HardwareSnapshot> {
    let batteryLevel: number | null = null;
    let charging: boolean | null = null;
    try {
      const b =
        this.batteryObj ||
        (typeof navigator !== 'undefined' && 'getBattery' in navigator
          ? await (navigator as any).getBattery()
          : null);
      if (b && typeof b.level === 'number') {
        this.batteryObj = b;
        batteryLevel = Math.round(b.level * 100);
        charging = Boolean(b.charging);
      }
    } catch {}

    const conn =
      typeof navigator !== 'undefined'
        ? (navigator as any).connection ||
          (navigator as any).mozConnection ||
          (navigator as any).webkitConnection
        : null;

    return {
      batteryLevel,
      charging,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : null,
      downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : null,
    };
  }

  /**
   * Captures a single display frame via getDisplayMedia, encodes to JPEG base64,
   * and immediately stops the share track so the browser sharing bar disappears.
   */
  public async captureSingleScreenFrame(): Promise<{
    dataUrl: string;
    base64: string;
    mimeType: string;
  }> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      throw new Error('Screen capture API is not supported in this browser.');
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;

      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Screen capture timed out.')), 5000);
        video.onloadedmetadata = () => {
          window.clearTimeout(timer);
          video
            .play()
            .then(() => resolve())
            .catch(() => resolve());
        };
        video.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Unable to read display capture frame.'));
        };
      });

      // Allow compositor to deliver a painted frame
      await new Promise((r) => window.setTimeout(r, 120));

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(vw, vh));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(320, Math.round(vw * scale));
      canvas.height = Math.max(180, Math.round(vh * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas rendering context unavailable.');

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

      video.srcObject = null;
      return { dataUrl, base64, mimeType: 'image/jpeg' };
    } finally {
      // Immediately terminate every track so browser sharing bar vanishes right after snapshot
      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
    }
  }

  public async analyzeScreenSnapshot(
    base64: string,
    mimeType: string,
    question?: string
  ): Promise<{ answer: string; modelUsed?: string }> {
    const res = await safeFetchJson<{
      success: boolean;
      answer?: string;
      modelUsed?: string;
      error?: string;
    }>('/api/proactive/analyze', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'screen',
        imageBase64: base64,
        mimeType,
        question,
      }),
    });

    if (!res.ok || !res.data?.success || !res.data?.answer) {
      throw new Error(res.data?.error || res.error || 'Screen analysis failed.');
    }
    return { answer: res.data.answer, modelUsed: res.data.modelUsed };
  }

  public async readAndAnalyzeClipboard(question?: string): Promise<{
    clipText: string;
    answer: string;
    modelUsed?: string;
  }> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.readText !== 'function'
    ) {
      throw new Error('Clipboard access is unavailable in this browser.');
    }

    let clipText = '';
    try {
      clipText = (await navigator.clipboard.readText()).trim();
    } catch {
      throw new Error('Clipboard permission denied. Please allow clipboard access and try again.');
    }

    if (!clipText) {
      throw new Error('Your clipboard is currently empty, Sir.');
    }

    const res = await safeFetchJson<{
      success: boolean;
      answer?: string;
      modelUsed?: string;
      error?: string;
    }>('/api/proactive/analyze', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'clipboard',
        text: clipText.slice(0, 12000),
        question,
      }),
    });

    if (!res.ok || !res.data?.success || !res.data?.answer) {
      throw new Error(res.data?.error || res.error || 'Clipboard analysis failed.');
    }
    return { clipText, answer: res.data.answer, modelUsed: res.data.modelUsed };
  }

  public hasDeliveredSessionBriefing(): boolean {
    return this.briefingDeliveredThisSession;
  }

  public markBriefingDelivered() {
    this.briefingDeliveredThisSession = true;
  }

  /**
   * Fetches live weather for Kaithal via Open-Meteo (no key required) + local time + battery + network.
   */
  public async generateKaithalBriefing(): Promise<{
    text: string;
    tempC: number | null;
    conditionLabel: string;
    batteryLevel: number | null;
    online: boolean;
    timeLabel: string;
  }> {
    const now = new Date();
    const hour = now.getHours();
    const greeting =
      hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const timeLabel = now.toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });

    const hw = await this.getHardwareSnapshot();
    let tempC: number | null = null;
    let conditionLabel = 'ambient conditions';

    // Direct no-key Open-Meteo fetch for Kaithal
    try {
      const wxRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${KAITHAL_LAT}&longitude=${KAITHAL_LON}&current=temperature_2m,weather_code&timezone=auto`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (wxRes.ok) {
        const wx: any = await wxRes.json();
        const cur = wx?.current;
        if (typeof cur?.temperature_2m === 'number') {
          tempC = Math.round(cur.temperature_2m);
        }
        if (typeof cur?.weather_code === 'number') {
          conditionLabel = describeWeatherCode(cur.weather_code);
        }
      }
    } catch {
      // Fallback to server proxy weather endpoint if direct fetch fails
      const srv = await safeFetchJson<any>('/api/weather');
      if (srv.ok && typeof srv.data?.tempC === 'number') {
        tempC = Math.round(srv.data.tempC);
        conditionLabel = String(srv.data.conditionLabel || conditionLabel).toLowerCase();
      }
    }

    const parts: string[] = [`${greeting}, Sir. It is ${timeLabel}.`];
    if (tempC !== null) {
      parts.push(
        `Current temperature in Kaithal is ${tempC} degrees Celsius with ${conditionLabel}.`
      );
    } else {
      parts.push('Kaithal weather telemetry is currently recalibrating.');
    }

    if (hw.batteryLevel !== null) {
      parts.push(
        `Power reserves are at ${hw.batteryLevel} percent${hw.charging ? ' and charging' : ''}.`
      );
    }

    parts.push(
      hw.online
        ? 'Network link is online. All systems are operational.'
        : 'Warning: network uplink is offline, operating in local mode.'
    );

    return {
      text: parts.join(' '),
      tempC,
      conditionLabel,
      batteryLevel: hw.batteryLevel,
      online: hw.online,
      timeLabel,
    };
  }

  public destroy() {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.listeners.clear();
  }
}

export const proactiveIntelligence = new ProactiveIntelligenceEngine();

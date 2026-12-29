/**
 * System Telemetry Utility
 * Reads real client browser & device telemetry (Battery API, Hardware Concurrency,
 * Device Memory, Network State, Time, Date, Timezone, Screen Resolution)
 * and fetches server host environment telemetry (CPU, Memory, Load, Uptime).
 */

export interface SystemTelemetryData {
  // Device & Client Telemetry
  timestamp: number;
  timeFormatted: string;
  dateFormatted: string;
  timeZone: string;
  userAgent: string;
  platform: string;
  screenResolution: string;
  
  // Hardware & Memory
  logicalCpuCores: number;
  deviceMemoryGb?: number; // Navigator.deviceMemory (RAM in GB)
  jsHeapUsedMb?: number;   // performance.memory
  jsHeapTotalMb?: number;
  jsHeapLimitMb?: number;
  
  // Battery Status
  batterySupported: boolean;
  batteryLevel?: number;   // 0 - 100%
  batteryCharging?: boolean;
  batteryChargingTime?: number;
  batteryDischargingTime?: number;

  // Network State
  online: boolean;
  networkDownlinkMb?: number;
  networkEffectiveType?: string; // '4g', '3g', etc.
  networkRttMs?: number;

  // Server Host Telemetry (if available)
  serverHost?: {
    platform: string;
    arch: string;
    totalMemGb: number;
    freeMemGb: number;
    usedMemGb: number;
    memUsagePercent: number;
    cpuCores: number;
    cpuModel: string;
    cpuSpeedMhz: number;
    loadAvg: number[];
    uptimeHours: number;
    nodeVersion: string;
  };
}

let cachedBattery: any = null;

// Initialize Battery listener if supported
if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
  try {
    (navigator as any).getBattery().then((battery: any) => {
      cachedBattery = battery;
    }).catch(() => {});
  } catch (_) {}
}

export async function getClientSystemTelemetry(): Promise<SystemTelemetryData> {
  const now = new Date();
  
  // Battery readings
  let batteryLevel: number | undefined = undefined;
  let batteryCharging: boolean | undefined = undefined;
  let batteryChargingTime: number | undefined = undefined;
  let batteryDischargingTime: number | undefined = undefined;
  let batterySupported = false;

  if (cachedBattery) {
    batterySupported = true;
    batteryLevel = Math.round(cachedBattery.level * 100);
    batteryCharging = cachedBattery.charging;
    batteryChargingTime = cachedBattery.chargingTime;
    batteryDischargingTime = cachedBattery.dischargingTime;
  } else if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
    try {
      const b = await (navigator as any).getBattery();
      cachedBattery = b;
      batterySupported = true;
      batteryLevel = Math.round(b.level * 100);
      batteryCharging = b.charging;
      batteryChargingTime = b.chargingTime;
      batteryDischargingTime = b.dischargingTime;
    } catch (_) {}
  }

  // Network connection telemetry
  const navAny = typeof navigator !== 'undefined' ? (navigator as any) : {};
  const conn = navAny.connection || navAny.mozConnection || navAny.webkitConnection;
  const networkDownlinkMb = conn?.downlink;
  const networkEffectiveType = conn?.effectiveType;
  const networkRttMs = conn?.rtt;

  // JS Heap memory telemetry
  const perfAny = typeof performance !== 'undefined' ? (performance as any) : {};
  let jsHeapUsedMb: number | undefined;
  let jsHeapTotalMb: number | undefined;
  let jsHeapLimitMb: number | undefined;
  if (perfAny.memory) {
    jsHeapUsedMb = Math.round((perfAny.memory.usedJSHeapSize / 1024 / 1024) * 10) / 10;
    jsHeapTotalMb = Math.round((perfAny.memory.totalJSHeapSize / 1024 / 1024) * 10) / 10;
    jsHeapLimitMb = Math.round((perfAny.memory.jsHeapSizeLimit / 1024 / 1024) * 10) / 10;
  }

  const base: SystemTelemetryData = {
    timestamp: now.getTime(),
    timeFormatted: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    dateFormatted: now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    platform: typeof navigator !== 'undefined' ? (navAny.userAgentData?.platform || navigator.platform || 'Unknown') : 'Unknown',
    screenResolution: typeof window !== 'undefined' ? `${window.screen.width}x${window.screen.height} (ratio ${window.devicePixelRatio || 1}x)` : '1920x1080',
    logicalCpuCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
    deviceMemoryGb: navAny.deviceMemory,
    jsHeapUsedMb,
    jsHeapTotalMb,
    jsHeapLimitMb,
    batterySupported,
    batteryLevel,
    batteryCharging,
    batteryChargingTime,
    batteryDischargingTime,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    networkDownlinkMb,
    networkEffectiveType,
    networkRttMs,
  };

  // Try fetching server-side host hardware telemetry
  try {
    const res = await fetch('/api/system-telemetry', { cache: 'no-store' });
    if (res.ok) {
      const serverData = await res.json();
      base.serverHost = serverData;
    }
  } catch (_) {
    // Continue with client telemetry
  }

  return base;
}

/**
 * Synthesizes a natural language telemetry summary string suitable for passing
 * directly into J.A.R.V.I.S. model context so he can fluently answer queries like
 * "What is my battery?", "What time and date is it?", "How much RAM/CPU am I using?", etc.
 */
export function formatTelemetryForJarvis(data: SystemTelemetryData): string {
  const parts: string[] = [];

  parts.push(`Current Time: ${data.timeFormatted} (${data.timeZone})`);
  parts.push(`Current Date: ${data.dateFormatted}`);
  parts.push(`Operating Platform: ${data.platform}`);
  parts.push(`Display Resolution: ${data.screenResolution}`);
  parts.push(`Logical CPU Cores: ${data.logicalCpuCores}`);

  if (data.deviceMemoryGb) {
    parts.push(`Client Device Memory: approx ${data.deviceMemoryGb} GB RAM`);
  }
  if (data.jsHeapUsedMb && data.jsHeapLimitMb) {
    parts.push(`Browser JS Heap Memory: ${data.jsHeapUsedMb} MB used / ${data.jsHeapLimitMb} MB allocated`);
  }

  if (data.batterySupported && data.batteryLevel !== undefined) {
    const status = data.batteryCharging ? 'Charging' : 'On Battery (Discharging)';
    parts.push(`Battery Level: ${data.batteryLevel}% [Status: ${status}]`);
  } else {
    parts.push(`Battery Status: Desktop / Constant A/C Power Connected (Battery API unexposed)`);
  }

  if (data.networkEffectiveType) {
    parts.push(`Network Telemetry: ${data.networkEffectiveType.toUpperCase()} uplink, ${data.networkDownlinkMb || 10} Mbps, latency ${data.networkRttMs || 15}ms`);
  }

  if (data.serverHost) {
    const s = data.serverHost;
    parts.push(
      `Host Server Infrastructure: ${s.platform} ${s.arch}, ${s.cpuCores} Cores (${s.cpuModel}), CPU Load Avg [${s.loadAvg.map((l) => l.toFixed(2)).join(', ')}], Server RAM ${s.usedMemGb} GB used / ${s.totalMemGb} GB total (${s.memUsagePercent}% utilization), Node ${s.nodeVersion}, Host Uptime ${s.uptimeHours} hrs`
    );
  }

  return parts.join('\n');
}

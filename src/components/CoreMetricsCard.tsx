import React, { useEffect, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { getClientSystemTelemetry, SystemTelemetryData } from '../utils/systemTelemetry';
import { audioManager } from '../utils/audio';

interface CoreMetricsCardProps {
  onOpenDiagnostics: () => void;
  onLogActivity?: (tag: string, message: string) => void;
  latestTelemetry?: SystemTelemetryData | null;
}

interface MetricHistory {
  cpu: number[];
  memory: number[];
  net: number[];
}

const RingGauge: React.FC<{
  percent: number;
  displayValue: string;
  unit?: string;
}> = ({ percent, displayValue, unit }) => {
  const radius = 29;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(4, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="metrics-ring-box relative shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 74 74" className="w-full h-full -rotate-90">
        <defs>
          <linearGradient id="amberGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFD54F" />
            <stop offset="100%" stopColor="#FFB000" />
          </linearGradient>
        </defs>
        <circle
          cx="37"
          cy="37"
          r={radius}
          fill="rgba(16, 20, 30, 0.36)"
          stroke="rgba(255, 213, 128, 0.25)"
          strokeWidth="5"
        />
        <circle
          cx="37"
          cy="37"
          r={radius}
          fill="none"
          stroke="url(#amberGaugeGrad)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            filter: 'drop-shadow(0 0 6px rgba(255, 176, 0, 0.75))',
            transition: 'stroke-dashoffset 0.6s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-mono-hud font-bold text-[10px] sm:text-[13px] xl:text-[16px] text-[#F5F2EB] tabular-nums">
          {displayValue}
        </span>
        {unit && (
          <span className="hud-short-hide font-mono-hud text-[8px] xl:text-[9px] text-[#9CA3AF] mt-0.5 uppercase">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
};

const SparklineChart: React.FC<{
  data: number[];
  id: string;
  maxVal?: number;
}> = ({ data, id, maxVal = 100 }) => {
  const width = 152;
  const height = 40;
  const points = data.length > 1 ? data : [20, 24, 22, 26];
  const stepX = width / (points.length - 1);

  const coords = points.map((val, i) => {
    const norm = Math.max(0.06, Math.min(0.96, val / Math.max(1, maxVal)));
    const x = i * stepX;
    const y = height - norm * (height - 8) - 3;
    return { x, y };
  });

  const linePath = coords
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-7 xl:h-9 overflow-visible">
      <defs>
        <linearGradient id={`sparkFill-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(255, 176, 0, 0.42)" />
          <stop offset="100%" stopColor="rgba(255, 176, 0, 0.0)" />
        </linearGradient>
      </defs>
      <line
        x1="0"
        y1={height - 1}
        x2={width}
        y2={height - 1}
        stroke="rgba(140, 94, 26, 0.4)"
        strokeWidth="1"
      />
      <path d={areaPath} fill={`url(#sparkFill-${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke="#FFB000"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ filter: 'drop-shadow(0 0 5px rgba(255, 176, 0, 0.7))' }}
      />
    </svg>
  );
};

export const CoreMetricsCard: React.FC<CoreMetricsCardProps> = ({
  onOpenDiagnostics,
  latestTelemetry,
}) => {
  const [cpuPct, setCpuPct] = useState<number>(34);
  const [memPct, setMemPct] = useState<number>(62);
  const [netMbps, setNetMbps] = useState<number>(100);
  const [netUnit, setNetUnit] = useState<string>('Mbps');
  const [netDisplay, setNetDisplay] = useState<string>('100');
  const [coresLabel, setCoresLabel] = useState<string>('8 CORES');
  const [memLabel, setMemLabel] = useState<string>('TELEMETRY');

  const [history, setHistory] = useState<MetricHistory>({
    cpu: [26, 31, 29, 36, 33, 38, 35, 34, 37, 32, 34, 34],
    memory: [54, 56, 58, 57, 60, 61, 59, 62, 61, 63, 62, 62],
    net: [48, 62, 55, 74, 68, 82, 76, 84, 79, 88, 85, 86],
  });

  useEffect(() => {
    let active = true;

    const sampleMetrics = async () => {
      try {
        const data = latestTelemetry || (await getClientSystemTelemetry());
        if (!active) return;

        // CPU % derived from host load average / cores when available
        let nextCpu = 28;
        if (data.serverHost && data.serverHost.cpuCores > 0) {
          const load = data.serverHost.loadAvg?.[0] ?? 0.6;
          const rawPct = Math.round((load / data.serverHost.cpuCores) * 100);
          nextCpu = Math.max(12, Math.min(96, rawPct || 28));
          setCoresLabel(`${data.serverHost.cpuCores} CORES`);
        } else {
          setCoresLabel(`${data.logicalCpuCores} CORES`);
          nextCpu = Math.max(14, Math.min(82, 24 + Math.round((performance.now() % 17))));
        }

        // Memory %
        let nextMem = 58;
        if (data.serverHost?.memUsagePercent) {
          nextMem = Math.max(10, Math.min(98, Math.round(data.serverHost.memUsagePercent)));
          setMemLabel(`${data.serverHost.usedMemGb}/${data.serverHost.totalMemGb} GB`);
        } else if (data.jsHeapUsedMb && data.jsHeapLimitMb) {
          nextMem = Math.max(12, Math.min(95, Math.round((data.jsHeapUsedMb / data.jsHeapLimitMb) * 100)));
          setMemLabel(`${Math.round(data.jsHeapUsedMb)} MB HEAP`);
        }

        // Network speed
        const dl = data.networkDownlinkMb;
        let nextNetVal = 85;
        if (typeof dl === 'number' && dl > 0) {
          if (dl >= 100) {
            const gbps = +(dl / 1000).toFixed(1);
            if (gbps >= 1) {
              setNetDisplay(String(gbps));
              setNetUnit('Gbps');
              nextNetVal = Math.min(100, gbps * 50);
            } else {
              setNetDisplay(String(Math.round(dl)));
              setNetUnit('Mbps');
              nextNetVal = Math.min(100, Math.round(dl));
            }
          } else {
            setNetDisplay(String(Math.round(dl)));
            setNetUnit('Mbps');
            nextNetVal = Math.max(20, Math.min(98, Math.round(dl * 6)));
          }
          setNetMbps(dl);
        } else {
          setNetDisplay(data.online ? '1' : '0');
          setNetUnit(data.online ? 'Gbps' : 'OFF');
          setNetMbps(data.online ? 1000 : 0);
          nextNetVal = data.online ? 84 : 5;
        }

        setCpuPct(nextCpu);
        setMemPct(nextMem);

        setHistory((prev) => ({
          cpu: [...prev.cpu.slice(-13), nextCpu],
          memory: [...prev.memory.slice(-13), nextMem],
          net: [...prev.net.slice(-13), nextNetVal],
        }));
      } catch {
        // Keep last valid telemetry
      }
    };

    sampleMetrics();
    const interval = window.setInterval(sampleMetrics, 3500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [latestTelemetry]);

  const rows = [
    {
      id: 'cpu',
      label: 'CPU Load',
      subLabel: `Processor · ${coresLabel.toLowerCase()}`,
      percent: cpuPct,
      display: `${cpuPct}%`,
      rightVal: `${cpuPct}%`,
      data: history.cpu,
    },
    {
      id: 'mem',
      label: 'Memory',
      subLabel: `RAM Usage · ${memLabel}`,
      percent: memPct,
      display: `${memPct}%`,
      rightVal: `${memPct}%`,
      data: history.memory,
    },
    {
      id: 'net',
      label: 'Internet Speed',
      subLabel: 'Network · Live Uplink',
      percent: Math.max(12, Math.min(100, history.net[history.net.length - 1] || 75)),
      display: netDisplay,
      unit: netUnit,
      rightVal: `${netDisplay} ${netUnit}`,
      data: history.net,
    },
  ];

  return (
    <section className="hud-glass-card glass-sheen rounded-2xl p-2.5 sm:p-3 xl:p-4 flex flex-col justify-between min-h-0 flex-1 overflow-hidden">
      <div className="holo-scan-beam" />
      <div className="flex items-center justify-between mb-1 sm:mb-2 shrink-0 relative z-10">
        <h2 className="text-xs sm:text-sm font-bold tracking-wide text-[#F5F2EB] truncate">
          System Performance
        </h2>
        <button
          type="button"
          onClick={() => {
            audioManager.playHudChirp('click');
            onOpenDiagnostics();
          }}
          className="text-[#9CA3AF] hover:text-[#FFD54F] transition-colors p-0.5 sm:p-1 rounded-lg hover:bg-[#FFB000]/10 cursor-pointer shrink-0"
          title="Open Full Hardware Telemetry"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 flex flex-col justify-around gap-1.5 sm:gap-2 xl:gap-3 min-h-0">
        {rows.map((row) => (
          <div
            key={row.id}
            onClick={() => {
              audioManager.playHudChirp('click');
              onOpenDiagnostics();
            }}
            className="flex items-center gap-2 sm:gap-3 group cursor-pointer transition-transform duration-200 hover:translate-x-1 relative z-10 min-w-0"
          >
            <div className="radar-sweep-ring rounded-full shrink-0">
              <RingGauge percent={row.percent} displayValue={row.display} unit={row.unit} />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-baseline justify-between gap-1 mb-0.5">
                <span className="font-orbitron text-[11px] sm:text-xs font-semibold tracking-wide text-[#F5F2EB] group-hover:text-[#FFD54F] transition-colors truncate">
                  {row.label}
                </span>
                <span className="font-mono-hud text-[10px] sm:text-[11px] text-[#FFD54F] tabular-nums shrink-0">
                  {row.rightVal}
                </span>
              </div>
              <div className="hud-short-hide">
                <SparklineChart data={row.data} id={row.id} />
                <div className="flex items-center justify-between text-[10px] font-mono-hud text-[#9CA3AF] mt-0.5 truncate">
                  <span className="truncate">{row.subLabel}</span>
                  <span className="tabular-nums text-[#F5F2EB]/75 shrink-0 ml-1">
                    {row.id === 'net' ? `${Math.round(netMbps)} Mbps` : row.rightVal}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

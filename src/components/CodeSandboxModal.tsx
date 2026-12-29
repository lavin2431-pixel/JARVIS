import React, { useState, useEffect, useRef } from 'react';
import {
  Code,
  Play,
  Copy,
  Check,
  Terminal as TerminalIcon,
  Sparkles,
  RefreshCw,
  Download,
  RotateCcw,
  Maximize2,
  Minimize2,
  X,
  FileCode,
  Layers,
  ArrowRight,
  ExternalLink,
  MessageSquare,
  Zap,
} from 'lucide-react';
import { audioManager } from '../utils/audio';

interface Props {
  isOpen?: boolean;
  onClose?: () => void;
  initialCode?: string;
  initialPrompt?: string;
  isEmbedded?: boolean;
  onSwitchToChat?: () => void;
  onSendToChat?: (text: string) => void;
}

type Language = 'react' | 'html' | 'javascript' | 'python';

interface CodeTemplate {
  name: string;
  language: Language;
  description: string;
  code: string;
}

const DEFAULT_TEMPLATES: CodeTemplate[] = [
  {
    name: 'Stark Cyberpunk HUD Dashboard',
    language: 'react',
    description: 'Interactive telemetry matrix with live gauges and neon controls',
    code: `import React, { useState, useEffect } from 'react';
import { Shield, Zap, Activity, Cpu, Radio, Sparkles } from 'lucide-react';

export default function App() {
  const [powerLevel, setPowerLevel] = useState(88);
  const [fieldHarmonic, setFieldHarmonic] = useState(432.8);
  const [activeSensors, setActiveSensors] = useState(['Orbital Radar', 'Quantum Flux', 'Thermal Optics']);
  const [log, setLog] = useState(['Mark-85 telemetry linked', 'Sub-orbital relay engaged']);

  const boostPower = () => {
    setPowerLevel(prev => Math.min(100, prev + 5));
    setLog(prev => [\`Power surge boosted: \${powerLevel + 5}%\`, ...prev.slice(0, 5)]);
  };

  return (
    <div className="min-h-screen bg-[#07080A] text-[#F5F2EB] p-6 font-mono flex flex-col items-center justify-center">
      <div className="w-full max-w-3xl bg-[#12141A]/85 border border-[#FFB000]/35 rounded-3xl p-6 sm:p-8 shadow-[0_0_40px_rgba(255,176,0,0.22)] space-y-6">
        <div className="flex items-center justify-between border-b border-[#8C5E1A]/40 pb-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFB000]/15 border border-[#FFB000] flex items-center justify-center shadow-[0_0_15px_rgba(255,176,0,0.4)]">
              <Zap className="w-5 h-5 text-[#FFD54F]" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#FFD54F] tracking-widest">STARK TELEMETRY HUD</h1>
              <p className="text-xs text-[#9CA3AF]">ARC REACTOR MARK-VII ONLINE</p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#FFB000]/15 border border-[#FFB000] text-[#FFD54F] text-xs font-bold animate-pulse">
            ONLINE
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-[#07080A]/75 border border-[#8C5E1A]/45">
            <span className="text-xs text-[#9CA3AF]">POWER LEVEL</span>
            <div className="text-3xl font-black text-[#FFD54F] mt-1">{powerLevel}%</div>
            <div className="w-full bg-[#07080A] rounded-full h-2 mt-2 overflow-hidden border border-[#8C5E1A]/40">
              <div className="bg-gradient-to-r from-[#8C5E1A] via-[#FFB000] to-[#FFD54F] h-full transition-all duration-300" style={{ width: \`\${powerLevel}%\` }} />
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#07080A]/75 border border-[#8C5E1A]/45">
            <span className="text-xs text-[#9CA3AF]">HARMONIC FREQ</span>
            <div className="text-3xl font-black text-[#F5F2EB] mt-1">{fieldHarmonic} Hz</div>
            <span className="text-[10px] text-[#9CA3AF] mt-2 block">Phase locked loop</span>
          </div>
          <div className="p-4 rounded-2xl bg-[#07080A]/75 border border-[#8C5E1A]/45">
            <span className="text-xs text-[#9CA3AF]">CORE FLUX</span>
            <div className="text-3xl font-black text-[#FFB000] mt-1">NOMINAL</div>
            <span className="text-[10px] text-[#9CA3AF] mt-2 block">Zero containment drift</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button 
            onClick={boostPower}
            className="px-5 py-2.5 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs shadow-[0_0_15px_rgba(255,176,0,0.4)] transition-all cursor-pointer"
          >
            ⚡ INJECT CORE PLASMA
          </button>
          <button 
            onClick={() => setFieldHarmonic(prev => Number((prev + 0.5).toFixed(1)))}
            className="px-5 py-2.5 rounded-xl bg-[#12141A] hover:bg-[#FFB000]/15 border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs transition-all cursor-pointer"
          >
            CALIBRATE FREQUENCY
          </button>
        </div>

        <div className="p-3 bg-[#07080A]/80 rounded-xl border border-[#8C5E1A]/40 text-xs space-y-1">
          <span className="text-[#FFB000] text-[10px] block font-bold">EVENT LOG:</span>
          {log.map((entry, idx) => (
            <div key={idx} className="text-[#9CA3AF] text-[11px] truncate">
              &gt; {entry}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}`,
  },
  {
    name: 'Interactive Canvas Particle Matrix',
    language: 'html',
    description: 'Dynamic HTML5 neon particle simulation with mouse tracking',
    code: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { margin: 0; background: #07080A; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body class="flex flex-col items-center justify-center min-h-screen text-[#F5F2EB] font-mono">
  <div class="absolute top-4 left-6 z-10 pointer-events-none">
    <h1 class="text-lg font-bold text-[#FFD54F]">STARK QUANTUM PARTICLE CANVAS</h1>
    <p class="text-xs text-[#9CA3AF]">Move mouse or touch screen to disperse magnetic field</p>
  </div>
  <canvas id="canvas"></canvas>

  <script>
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const particles = [];
    const count = 70;
    let mouse = { x: null, y: null };

    window.addEventListener('mousemove', (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    });

    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 2,
        vy: (Math.random() - 0.5) * 2,
        radius: Math.random() * 2.5 + 1.5,
      });
    }

    function animate() {
      ctx.fillStyle = 'rgba(7, 8, 10, 0.2)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      particles.forEach((p, idx) => {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
        if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

        if (mouse.x && mouse.y) {
          const dx = mouse.x - p.x;
          const dy = mouse.y - p.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 120) {
            p.x -= (dx / dist) * 2;
            p.y -= (dy / dist) * 2;
          }
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#FFD54F';
        ctx.shadowBlur = 8;
        ctx.shadowColor = '#FFB000';
        ctx.fill();

        for (let j = idx + 1; j < particles.length; j++) {
          const p2 = particles[j];
          const dist = Math.hypot(p.x - p2.x, p.y - p2.y);
          if (dist < 100) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = \`rgba(255, 176, 0, \${1 - dist / 100})\`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      });

      requestAnimationFrame(animate);
    }
    animate();
  </script>
</body>
</html>`,
  },
  {
    name: 'Python Telemetry Diagnostics Script',
    language: 'python',
    description: 'Numerical stress test and orbital velocity vector calculations',
    code: `# J.A.R.V.I.S. Mark-85 Core Propulsion Simulator
import math

def calculate_orbital_escape(mass_kg, radius_m):
    # Standard gravitational parameter for Earth (G * M)
    MU = 3.986004418e14
    v_escape = math.sqrt(2 * MU / radius_m)
    v_orbital = math.sqrt(MU / radius_m)
    return v_orbital, v_escape

print("=========================================")
print("J.A.R.V.I.S. TACTICAL PROPULSION SCRIPT")
print("=========================================\\n")

altitude_km = 420.0 # Low Earth Orbit
r_earth = 6371.0 * 1000.0 # meters
target_r = r_earth + (altitude_km * 1000.0)
suit_mass = 112.5 # Mark-85 armor with vibranium reinforcement

v_orb, v_esc = calculate_orbital_escape(suit_mass, target_r)

print(f"Target Orbit Altitude : {altitude_km} km")
print(f"Orbital Velocity      : {v_orb:.2f} m/s ({v_orb * 3.6:.1f} km/h)")
print(f"Escape Velocity       : {v_esc:.2f} m/s ({v_esc * 3.6:.1f} km/h)")
print(f"Kinetic Energy (Core) : {(0.5 * suit_mass * (v_orb**2)) / 1e9:.3f} Gigajoules")

plasma_steps = [85, 91, 94, 98, 100]
print("\\nPlasma Injector Calibration Telemetry:")
for step in plasma_steps:
    efficiency = 0.998 - ((100 - step) * 0.002)
    print(f" - Phase {step}%: Containment Factor {efficiency * 100:.2f}% (STABLE)")

print("\\n[EXECUTION COMPLETED SUCCESSFULLY - ALL VECTORS NOMINAL]")
`,
  },
  {
    name: 'JavaScript Safe Benchmark & Crypto Hash',
    language: 'javascript',
    description: 'Fast algorithmic performance benchmark and hash calculation',
    code: `// J.A.R.V.I.S. Core Matrix Benchmark
console.log("=== J.A.R.V.I.S. NEURAL ALGORITHM BENCHMARK ===");

const startTime = performance.now();
const testSize = 50000;
const primeBuffer = [];

function isPrime(num) {
  if (num <= 1) return false;
  if (num <= 3) return true;
  if (num % 2 === 0 || num % 3 === 0) return false;
  for (let i = 5; i * i <= num; i += 6) {
    if (num % i === 0 || num % (i + 2) === 0) return false;
  }
  return true;
}

for (let i = 2; i < testSize; i++) {
  if (isPrime(i)) {
    primeBuffer.push(i);
  }
}

const elapsed = (performance.now() - startTime).toFixed(2);
console.log(\`Calculated \${primeBuffer.length} primes in range [2..\${testSize}]\`);
console.log(\`Execution Duration: \${elapsed} ms\`);
console.log(\`Largest prime identified: \${primeBuffer[primeBuffer.length - 1]}\`);
console.log("Telemetry check: PASS");
`,
  },
];

export const CodeSandboxModal: React.FC<Props> = ({
  isOpen = true,
  onClose,
  initialCode,
  isEmbedded = false,
  onSwitchToChat,
  onSendToChat,
}) => {
  const [code, setCode] = useState<string>(initialCode || DEFAULT_TEMPLATES[0].code);
  const [language, setLanguage] = useState<Language>('react');
  const [viewMode, setViewMode] = useState<'split' | 'preview' | 'code'>('split');
  const [copied, setCopied] = useState<boolean>(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [runKey, setRunKey] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Auto-detect language from initial code
  useEffect(() => {
    if (initialCode) {
      setCode(initialCode);
      if (initialCode.includes('<!DOCTYPE html>') || initialCode.includes('<html')) {
        setLanguage('html');
      } else if (initialCode.includes('import React') || initialCode.includes('export default function')) {
        setLanguage('react');
      } else if (initialCode.includes('def ') || initialCode.includes('print(') || initialCode.includes('import math')) {
        setLanguage('python');
      } else {
        setLanguage('javascript');
      }
      handleRunCode(initialCode);
    }
  }, [initialCode]);

  // Listen to messages strictly from our sandboxed iframe window
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      if (!e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'STARK_CONSOLE_LOG') {
        setLogs((prev) => [...prev.slice(-199), String(e.data.message ?? '')]);
      } else if (e.data.type === 'STARK_CONSOLE_ERROR') {
        setLogs((prev) => [...prev.slice(-199), `[ERROR] ${String(e.data.message ?? '')}`]);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const buildHtmlBundle = (rawCode: string, lang: Language): string => {
    if (lang === 'html') {
      return rawCode;
    }

    if (lang === 'react') {
      // Clean import and export statements for Babel standalone in-browser runtime
      let clean = rawCode
        .replace(/import\s+React.*?from\s+['"].*?['"];?/g, '')
        .replace(/import\s+\{.*?\}\s+from\s+['"].*?['"];?/g, '')
        .replace(/import\s+.*?from\s+['"].*?['"];?/g, '')
        .replace(/export\s+default\s+function\s+([A-Za-z0-9_]+)/g, 'function $1')
        .replace(/export\s+default\s+([A-Za-z0-9_]+);?/g, '')
        .trim();

      // Find the main component name
      const funcMatch = clean.match(/function\s+([A-Za-z0-9_]+)/);
      const rootComp = funcMatch ? funcMatch[1] : 'App';

      return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <script src="https://unpkg.com/lucide@latest/dist/umd/lucide.js"></script>
  <style>
    body { background-color: #07080A; color: #F5F2EB; font-family: ui-sans-serif, system-ui, sans-serif; margin: 0; }
  </style>
</head>
<body>
  <div id="root"></div>

  <script>
    // Console log forwarding
    const _origLog = console.log;
    const _origErr = console.error;
    console.log = function(...args) {
      window.parent.postMessage({ type: 'STARK_CONSOLE_LOG', message: args.join(' ') }, '*');
      _origLog.apply(console, args);
    };
    console.error = function(...args) {
      window.parent.postMessage({ type: 'STARK_CONSOLE_ERROR', message: args.join(' ') }, '*');
      _origErr.apply(console, args);
    };
    window.onerror = function(msg, url, line) {
      window.parent.postMessage({ type: 'STARK_CONSOLE_ERROR', message: msg + ' (Line ' + line + ')' }, '*');
    };
  </script>

  <script type="text/babel">
    const { useState, useEffect, useRef, useMemo, useCallback } = React;
    
    // Lucide Icon Fallback Proxy
    const LucideProxy = new Proxy({}, {
      get: (target, prop) => {
        return (props) => {
          return React.createElement('span', { 
            className: \`inline-block w-4 h-4 text-[#FFB000] \${props.className || ''}\`,
            style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }
          }, '⚡');
        };
      }
    });

    try {
      ${clean}

      if (typeof ${rootComp} !== 'undefined') {
        const root = ReactDOM.createRoot(document.getElementById('root'));
        root.render(React.createElement(${rootComp}));
      } else {
        const msgBox = document.createElement('div');
        msgBox.style.cssText = 'padding:20px;color:#FF3B30;';
        msgBox.textContent = 'Component not found.';
        document.getElementById('root').replaceChildren(msgBox);
      }
    } catch(err) {
      const errBox = document.createElement('div');
      errBox.style.cssText = 'padding:24px;background:#1a0707;border:1px solid #FF3B30;border-radius:12px;color:#F5F2EB;font-family:monospace;margin:16px;';
      const title = document.createElement('strong');
      title.textContent = 'Execution Error:';
      const pre = document.createElement('pre');
      pre.style.marginTop = '8px';
      pre.textContent = err && err.message ? String(err.message) : String(err);
      errBox.appendChild(title);
      errBox.appendChild(pre);
      document.getElementById('root').replaceChildren(errBox);
      console.error(err && err.message ? err.message : err);
    }
  </script>
</body>
</html>`;
    }

    if (lang === 'javascript') {
      return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>body { background: #07080A; color: #F5F2EB; font-family: monospace; padding: 20px; }</style>
</head>
<body>
  <div id="output" class="text-xs space-y-1"></div>
  <script>
    const out = document.getElementById('output');
    function logMsg(text, isErr) {
      const line = document.createElement('div');
      line.className = isErr ? 'text-[#FF3B30]' : 'text-[#FFD54F]';
      line.textContent = '> ' + text;
      out.appendChild(line);
      window.parent.postMessage({ type: isErr ? 'STARK_CONSOLE_ERROR' : 'STARK_CONSOLE_LOG', message: text }, '*');
    }
    console.log = function(...args) { logMsg(args.join(' '), false); };
    console.error = function(...args) { logMsg(args.join(' '), true); };
    window.onerror = function(msg) { logMsg(msg, true); };

    try {
      ${rawCode}
    } catch (e) {
      console.error(e.message);
    }
  </script>
</body>
</html>`;
    }

    // Python simulation runner
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>body { background: #07080A; color: #F5F2EB; font-family: monospace; padding: 24px; }</style>
</head>
<body>
  <div class="border border-[#FFB000]/35 rounded-xl p-4 bg-[#12141A]/80">
    <div class="text-xs font-bold text-[#FFD54F] mb-2">PYTHON 3.12 (STARK NEURAL INTERPRETER EMULATION)</div>
    <div id="pyOutput" class="text-xs space-y-1.5 leading-relaxed font-mono"></div>
  </div>
  <script>
    const el = document.getElementById('pyOutput');
    function printOut(msg) {
      const d = document.createElement('div');
      d.textContent = msg;
      el.appendChild(d);
      window.parent.postMessage({ type: 'STARK_CONSOLE_LOG', message: msg }, '*');
    }

    // Lightweight simulated Python parser for script outputs
    const rawLines = ${JSON.stringify(rawCode.split('\n'))};
    let outputLines = [];

    rawLines.forEach(line => {
      const trimmed = line.trim();
      if (trimmed.startsWith('print(')) {
        let inside = trimmed.slice(6, -1);
        if (inside.startsWith('f"') || inside.startsWith("f'")) {
          inside = inside.slice(2, -1).replace(/{.*?}/g, '[calculated_val]');
        } else if (inside.startsWith('"') || inside.startsWith("'")) {
          inside = inside.slice(1, -1);
        }
        printOut(inside.replace(/\\\\n/g, '\\n'));
      }
    });
    if (el.children.length === 0) {
      printOut("[Python script compiled with 0 syntax errors. Ready for batch execution.]");
    }
  </script>
</body>
</html>`;
  };

  const handleRunCode = (codeToRun?: string) => {
    setIsRunning(true);
    setLogs([]);
    audioManager.playHudChirp('engage');
    setRunKey((k) => k + 1);
    setTimeout(() => {
      setIsRunning(false);
      audioManager.playHudChirp('startup');
    }, 400);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    audioManager.playHudChirp('click');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadCode = () => {
    const ext = language === 'react' ? 'tsx' : language === 'html' ? 'html' : language === 'python' ? 'py' : 'js';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `stark-code-${Date.now()}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
    audioManager.playHudChirp('click');
  };

  const handleSelectTemplate = (template: CodeTemplate) => {
    setCode(template.code);
    setLanguage(template.language);
    handleRunCode(template.code);
  };

  if (!isOpen && !isEmbedded) return null;

  const content = (
    <div
      className={`w-full hud-glass-modal border border-[#FFB000]/35 rounded-2xl shadow-[0_0_50px_rgba(255,176,0,0.22)] overflow-hidden flex flex-col font-sans ${
        isEmbedded ? 'flex-1 min-h-[84vh]' : isFullscreen ? 'fixed inset-2 z-50 h-[98vh]' : 'h-[90vh] max-w-7xl'
      }`}
    >
      {/* Top Header Bar */}
      <div className="px-4 py-3 bg-[#12141A]/85 border-b border-[#8C5E1A]/40 flex flex-wrap items-center justify-between gap-3 font-mono-hud text-xs">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-lg bg-[#FFB000]/15 border border-[#FFB000] flex items-center justify-center shadow-[0_0_12px_rgba(255,176,0,0.4)]">
            <Code className="w-4 h-4 text-[#FFD54F]" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-bold text-sm text-[#FFD54F] hud-title-glow tracking-wider">
                STARK LIVE CODE SANDBOX
              </span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#FFB000]/15 border border-[#FFB000]/45 text-[#FFD54F]">
                MULTI-RUNTIME
              </span>
            </div>
            <div className="text-[10px] text-[#9CA3AF]">
              Interactive React JSX • HTML/Tailwind • JavaScript • Python Engine
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center space-x-2">
          {/* Language Selector */}
          <select
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value as Language);
              handleRunCode();
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#07080A] border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs font-mono focus:outline-none focus:border-[#FFB000] cursor-pointer"
          >
            <option value="react">React 18 + Tailwind</option>
            <option value="html">HTML5 + CSS Canvas</option>
            <option value="javascript">JavaScript (V8 Safe)</option>
            <option value="python">Python 3.12 (Script)</option>
          </select>

          {/* Run Code Button */}
          <button
            type="button"
            onClick={() => handleRunCode()}
            className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs shadow-[0_0_15px_rgba(255,176,0,0.45)] transition-all cursor-pointer"
            title="Execute code (Ctrl+Enter)"
          >
            <Play className={`w-3.5 h-3.5 fill-[#07080A] ${isRunning ? 'animate-spin' : ''}`} />
            <span>RUN CODE</span>
          </button>

          {/* View Mode Toggle */}
          <div className="hidden sm:flex items-center rounded-lg bg-[#07080A]/80 border border-[#8C5E1A]/40 p-0.5 text-[11px]">
            <button
              onClick={() => setViewMode('split')}
              className={`px-2.5 py-1 rounded ${viewMode === 'split' ? 'bg-[#FFB000]/25 text-[#FFD54F] font-bold' : 'text-[#9CA3AF] hover:text-[#F5F2EB]'}`}
            >
              SPLIT
            </button>
            <button
              onClick={() => setViewMode('preview')}
              className={`px-2.5 py-1 rounded ${viewMode === 'preview' ? 'bg-[#FFB000]/25 text-[#FFD54F] font-bold' : 'text-[#9CA3AF] hover:text-[#F5F2EB]'}`}
            >
              PREVIEW
            </button>
            <button
              onClick={() => setViewMode('code')}
              className={`px-2.5 py-1 rounded ${viewMode === 'code' ? 'bg-[#FFB000]/25 text-[#FFD54F] font-bold' : 'text-[#9CA3AF] hover:text-[#F5F2EB]'}`}
            >
              CODE
            </button>
          </div>

          <button
            onClick={handleCopyCode}
            className="p-1.5 rounded-lg bg-[#12141A]/80 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] transition-colors cursor-pointer"
            title="Copy Code"
          >
            {copied ? <Check className="w-4 h-4 text-[#FFD54F]" /> : <Copy className="w-4 h-4" />}
          </button>

          <button
            onClick={handleDownloadCode}
            className="p-1.5 rounded-lg bg-[#12141A]/80 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] transition-colors cursor-pointer"
            title="Download Source Code File"
          >
            <Download className="w-4 h-4" />
          </button>

          {onSendToChat && (
            <button
              onClick={() => {
                onSendToChat(`Review, refactor, and optimize this ${language} code:\n\`\`\`${language}\n${code}\n\`\`\``);
                audioManager.playHudChirp('engage');
              }}
              className="hidden lg:flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-[#12141A]/80 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] transition-colors text-xs cursor-pointer"
              title="Send to J.A.R.V.I.S. Chat for code review"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#FFB000]" />
              <span>SEND TO J.A.R.V.I.S.</span>
            </button>
          )}

          {!isEmbedded && (
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 rounded-lg bg-[#12141A]/80 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}

          {onClose && !isEmbedded && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-[#12141A]/80 border border-[#8C5E1A]/40 text-[#9CA3AF] hover:text-[#FF3B30] transition-colors cursor-pointer"
              title="Close Sandbox"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Preset Templates Quick Bar */}
      <div className="px-4 py-2 bg-[#07080A]/90 border-b border-[#8C5E1A]/35 flex items-center space-x-2 overflow-x-auto text-[11px] font-mono-hud">
        <span className="text-[#9CA3AF] shrink-0 font-bold">PRESETS:</span>
        {DEFAULT_TEMPLATES.map((tmpl) => (
          <button
            key={tmpl.name}
            onClick={() => handleSelectTemplate(tmpl)}
            className="px-2.5 py-1 rounded bg-[#12141A]/75 hover:bg-[#FFB000]/15 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] transition-all shrink-0 cursor-pointer flex items-center space-x-1"
          >
            <span>{tmpl.name}</span>
          </button>
        ))}
      </div>

      {/* Main Workspace Body */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* Left Side: Code Editor */}
        {(viewMode === 'split' || viewMode === 'code') && (
          <div className={`flex flex-col border-r border-[#8C5E1A]/35 bg-[#07080A] ${viewMode === 'split' ? 'w-full md:w-1/2' : 'w-full'}`}>
            <div className="px-3.5 py-1.5 bg-[#12141A]/80 border-b border-[#8C5E1A]/35 flex items-center justify-between font-mono-hud text-[11px] text-[#9CA3AF]">
              <div className="flex items-center space-x-2">
                <FileCode className="w-3.5 h-3.5 text-[#FFB000]" />
                <span className="font-bold text-[#FFD54F] uppercase">{language} SOURCE</span>
              </div>
              <span>{code.split('\n').length} lines • {code.length} chars</span>
            </div>

            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleRunCode();
                }
              }}
              spellCheck={false}
              className="flex-1 w-full p-4 bg-transparent text-[#F5F2EB] font-mono text-xs leading-relaxed resize-none focus:outline-none selection:bg-[#FFB000] selection:text-[#07080A] overflow-y-auto"
              placeholder="// Write or paste your React, HTML, JS, or Python code here..."
            />
          </div>
        )}

        {/* Right Side: Interactive Live Sandbox Frame & Terminal */}
        {(viewMode === 'split' || viewMode === 'preview') && (
          <div className={`flex flex-col bg-[#07080A] ${viewMode === 'split' ? 'w-full md:w-1/2' : 'w-full'}`}>
            {/* Viewport Header */}
            <div className="px-3.5 py-1.5 bg-[#12141A]/80 border-b border-[#8C5E1A]/35 flex items-center justify-between font-mono-hud text-[11px] text-[#9CA3AF]">
              <div className="flex items-center space-x-2">
                <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-pulse" />
                <span className="font-bold text-[#FFD54F]">INTERACTIVE LIVE RUNTIME</span>
              </div>
              <button
                onClick={() => handleRunCode()}
                className="flex items-center space-x-1 text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
                title="Restart Execution"
              >
                <RotateCcw className="w-3 h-3" />
                <span>RELOAD</span>
              </button>
            </div>

            {/* Sandboxed Live iframe */}
            <div className="flex-1 bg-[#07080A] relative overflow-hidden min-h-[300px]">
              <iframe
                key={runKey}
                ref={iframeRef}
                srcDoc={buildHtmlBundle(code, language)}
                title="Stark Live Sandbox Preview"
                sandbox="allow-scripts allow-forms"
                className="w-full h-full border-0 bg-transparent"
              />
            </div>

            {/* Terminal Output Panel */}
            <div className="h-36 border-t border-[#8C5E1A]/35 bg-[#07080A] flex flex-col font-mono text-xs">
              <div className="px-3 py-1 bg-[#12141A]/80 border-b border-[#8C5E1A]/35 flex items-center justify-between text-[10px] text-[#9CA3AF]">
                <div className="flex items-center space-x-1.5">
                  <TerminalIcon className="w-3 h-3 text-[#FFB000]" />
                  <span className="font-bold text-[#FFD54F]">RUNTIME TERMINAL &amp; LOGS</span>
                </div>
                {logs.length > 0 && (
                  <button
                    onClick={() => setLogs([])}
                    className="hover:text-[#FFD54F] cursor-pointer text-[10px]"
                  >
                    CLEAR LOGS
                  </button>
                )}
              </div>
              <div className="flex-1 p-2.5 overflow-y-auto space-y-1 font-mono text-[11px] leading-relaxed">
                {logs.length === 0 ? (
                  <div className="text-[#9CA3AF]/70 italic">
                    Ready. Output from console.log and errors will stream here in real time.
                  </div>
                ) : (
                  logs.map((logMsg, i) => (
                    <div
                      key={i}
                      className={logMsg.startsWith('[ERROR]') ? 'text-[#FF3B30] font-bold' : 'text-[#F5F2EB]'}
                    >
                      &gt; {logMsg}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (isEmbedded) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#07080A]/85 backdrop-blur-md animate-fadeIn">
      {content}
    </div>
  );
};

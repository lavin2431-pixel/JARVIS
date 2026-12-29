import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Stark Neural Protocol Exception Caught:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07080A] text-[#F5F2EB] flex flex-col items-center justify-center p-6 selection:bg-[#FFB000]/30">
          <div className="max-w-md w-full hud-glass-modal rounded-2xl p-8 text-center">
            <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-[#FF3B30]/15 border border-[#FF3B30]/50 flex items-center justify-center text-[#FF3B30] animate-pulse shadow-[0_0_24px_rgba(255,59,48,0.28)]">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold font-orbitron hud-title-glow tracking-wider mb-2">
              NEURAL PROTOCOL EXCEPTION
            </h2>
            <p className="text-sm font-rajdhani text-[#9CA3AF] mb-6 leading-relaxed">
              J.A.R.V.I.S. experienced an unexpected runtime telemetry interruption. Core diagnostics are standing by for reboot.
            </p>
            {this.state.error?.message && (
              <div className="mb-6 p-3 bg-[#FF3B30]/10 border border-[#FF3B30]/35 rounded-lg text-xs font-mono text-[#FF3B30] text-left overflow-x-auto max-h-24">
                {this.state.error.message}
              </div>
            )}
            <button
              onClick={() => window.location.reload()}
              className="w-full py-3 px-6 bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-orbitron font-bold text-sm rounded-xl shadow-[0_0_20px_rgba(255,176,0,0.4)] transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              REBOOT NEURAL PROTOCOL
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

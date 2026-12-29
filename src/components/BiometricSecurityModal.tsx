import React, { useState } from 'react';
import { ShieldCheck, Mic, Unlock, Lock } from 'lucide-react';
import { audioManager } from '../utils/audio';
import { safeFetchJson, setSessionAuthToken } from '../utils/safeFetch';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const BiometricSecurityModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const [passInput, setPassInput] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [wakeListening, setWakeListening] = useState(false);

  if (!isOpen) return null;

  const handlePasswordAuth = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = passInput.trim();
    if (!clean || verifying) return;
    setVerifying(true);
    setPassError(null);
    try {
      const res = await safeFetchJson<{ success?: boolean; sessionToken?: string; error?: string }>(
        '/api/auth/session',
        {
          method: 'POST',
          body: JSON.stringify({
            email: 'creator@stark.local',
            passcode: clean,
            userAgent: navigator.userAgent,
          }),
        }
      );
      if (res.ok && res.data?.success) {
        if (res.data.sessionToken) setSessionAuthToken(res.data.sessionToken);
        setAuthenticated(true);
        audioManager.playHudChirp('startup');
        setTimeout(() => {
          onClose();
        }, 900);
      } else {
        setPassInput('');
        setPassError(res.error || res.data?.error || 'Invalid passcode. Access denied.');
        audioManager.playHudChirp('alert');
      }
    } catch {
      setPassError('Security verification unavailable.');
      audioManager.playHudChirp('alert');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-sm hud-glass-modal rounded-2xl p-6 text-center space-y-4">
        {/* Header */}
        <div className="flex items-center justify-center gap-2 text-[#FFB000] font-orbitron text-xs">
          <ShieldCheck className="w-4 h-4 text-[#FFD54F]" />
          <span>STARK DEFENSE SECURITY LOCK</span>
        </div>

        {/* Lock Icon */}
        <div className="w-16 h-16 mx-auto rounded-full border-2 border-[#FFB000]/50 bg-[#07080A] flex items-center justify-center shadow-[0_0_28px_rgba(255,176,0,0.3)]">
          {authenticated ? (
            <Unlock className="w-8 h-8 text-[#FFD54F] animate-bounce" />
          ) : (
            <Lock className="w-8 h-8 text-[#FFB000] animate-pulse" />
          )}
        </div>

        <div>
          <h2 className="text-xl font-bold font-orbitron hud-title-glow tracking-widest mb-1">
            {authenticated ? 'ACCESS GRANTED' : 'SECURITY PASSCODE VERIFICATION'}
          </h2>
          <p className="text-xs font-rajdhani text-[#9CA3AF]">
            Operator Clearance: <span className="text-[#F5F2EB] font-bold">Lavin (CEO)</span>
          </p>
        </div>

        {/* Passcode Entry */}
        <form onSubmit={handlePasswordAuth} className="space-y-3 text-left">
          <label className="text-[11px] font-mono text-[#FFD54F] flex justify-between">
            <span>ENTER SECURITY PASSPHRASE:</span>
            <span className="text-[#9CA3AF]">SCRYPT ENCRYPTED</span>
          </label>
          <div className="flex gap-2">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={32}
              value={passInput}
              onChange={(e) => {
                setPassInput(e.target.value);
                setPassError(null);
              }}
              placeholder="••••"
              autoFocus
              className="flex-1 hud-glass-input rounded-xl px-3.5 py-2.5 text-center text-[#F5F2EB] text-lg font-orbitron tracking-widest focus:outline-none placeholder:text-[#9CA3AF]/50"
            />
            <button
              type="submit"
              disabled={verifying || !passInput.trim()}
              className="px-4 py-2 bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-orbitron text-xs font-bold rounded-xl shadow-[0_0_16px_rgba(255,176,0,0.35)] cursor-pointer transition-colors"
            >
              {verifying ? '...' : 'UNLOCK'}
            </button>
          </div>
          {passError && <p className="text-[10px] font-mono text-[#FF3B30]">{passError}</p>}
        </form>

        {/* Wake-Word Listening Module */}
        <div className="p-3 bg-[#07080A]/80 border border-[#8C5E1A]/45 rounded-xl space-y-2 text-left">
          <div className="flex items-center justify-between text-xs font-orbitron text-[#F5F2EB]">
            <span>CONTINUOUS WAKE-WORD</span>
            <span className={wakeListening ? 'text-[#FFD54F] animate-pulse' : 'text-[#9CA3AF]'}>
              {wakeListening ? 'ACTIVE ("HEY JARVIS")' : 'STANDBY'}
            </span>
          </div>
          <button
            onClick={() => setWakeListening(!wakeListening)}
            className={`w-full py-2 rounded-xl font-orbitron text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
              wakeListening
                ? 'bg-[#FF3B30]/15 border border-[#FF3B30]/50 text-[#FF3B30]'
                : 'bg-[#FFB000]/15 border border-[#FFB000]/45 text-[#FFD54F] hover:bg-[#FFB000]/25'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            {wakeListening ? 'DISABLE WAKE-WORD' : 'ENABLE WAKE-WORD'}
          </button>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-orbitron font-bold text-xs rounded-xl shadow-[0_0_20px_rgba(255,176,0,0.4)] transition-all cursor-pointer"
        >
          CLOSE SECURITY TERMINAL
        </button>
      </div>
    </div>
  );
};

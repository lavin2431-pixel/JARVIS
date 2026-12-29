import React, { useState, useEffect, useRef } from 'react';
import {
  Key,
  Lock,
  Unlock,
  ShieldCheck,
  ShieldAlert,
  Zap,
  Delete,
  ArrowRight,
} from 'lucide-react';
import { audioManager } from '../utils/audio';
import { safeFetchJson, setSessionAuthToken } from '../utils/safeFetch';

interface Props {
  onAuthenticated: () => void;
  userName?: string;
}

export const StartupBiometricGate: React.FC<Props> = ({
  onAuthenticated,
  userName = 'Lavin (CEO & Principal Engineer)',
}) => {
  const [passInput, setPassInput] = useState<string>('');
  const [authStatus, setAuthStatus] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('ENTER SECURITY CIPHER');
  const [shake, setShake] = useState<boolean>(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasSpokenRef = useRef<boolean>(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const speakVoice = (text: string) => {
    if ('speechSynthesis' in window && !hasSpokenRef.current) {
      try {
        hasSpokenRef.current = true;
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        utterance.pitch = 0.95;
        window.speechSynthesis.speak(utterance);
      } catch (e) {
        console.warn('Speech synthesis unavailable:', e);
      }
    }
  };

  const verifyCode = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setStatusMessage('VERIFYING WITH ENCRYPTED SERVER...');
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
      setAuthStatus('granted');
      setStatusMessage('SECURITY PASSCODE CONFIRMED // ACCESS GRANTED');
      audioManager.playHudChirp('startup');
      speakVoice('Security code verified. Welcome back, Lavin. Initializing Stark workstation.');

      setTimeout(() => {
        onAuthenticated();
      }, 1100);
    } else {
      setAuthStatus('denied');
      setStatusMessage(res.error || res.data?.error || 'ACCESS DENIED // INVALID SECURITY CODE');
      setShake(true);
      audioManager.playHudChirp('alert');

      if ('speechSynthesis' in window) {
        try {
          const utterance = new SpeechSynthesisUtterance('Access denied. Invalid code.');
          utterance.rate = 1.05;
          window.speechSynthesis.speak(utterance);
        } catch {
          // ignore
        }
      }

      setTimeout(() => {
        setShake(false);
        setPassInput('');
        setAuthStatus('idle');
        setStatusMessage('ENTER SECURITY CIPHER');
        inputRef.current?.focus();
      }, 1200);
    }
  };

  const handleKeypadPress = (char: string) => {
    if (authStatus === 'granted') return;
    audioManager.playHudChirp('click');
    if (passInput.length < 32) {
      setPassInput((prev) => prev + char);
    }
  };

  const handleDelete = () => {
    if (authStatus === 'granted') return;
    audioManager.playHudChirp('click');
    setPassInput((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (authStatus === 'granted') return;
    audioManager.playHudChirp('click');
    setPassInput('');
    setAuthStatus('idle');
    setStatusMessage('ENTER SECURITY CIPHER');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (authStatus === 'granted') return;

    if (e.key === 'Enter') {
      e.preventDefault();
      if (passInput.length > 0) {
        verifyCode(passInput);
      }
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      handleDelete();
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      handleKeypadPress(e.key);
    }
  };

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#07080A] text-[#F5F2EB] overflow-hidden select-none p-4"
    >
      {/* Hidden real input for mobile/desktop hardware keyboard capture */}
      <input
        ref={inputRef}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={passInput}
        onChange={() => {}}
        onKeyDown={handleKeyDown}
        className="opacity-0 absolute pointer-events-none"
        autoFocus
      />

      {/* Dynamic Background Atmosphere */}
      <div
        className={`absolute inset-0 transition-colors duration-700 pointer-events-none ${
          authStatus === 'denied'
            ? 'bg-[radial-gradient(circle_at_center,rgba(255,59,48,0.18)_0,rgba(7,8,10,0.96)_70%)]'
            : authStatus === 'granted'
            ? 'bg-[radial-gradient(circle_at_center,rgba(255,213,79,0.18)_0,rgba(7,8,10,0.96)_70%)]'
            : 'bg-[radial-gradient(circle_at_center,rgba(255,176,0,0.08)_0,rgba(7,8,10,0.96)_70%)]'
        }`}
      />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(140,94,26,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(140,94,26,0.06)_1px,transparent_1px)] bg-[size:32px_32px] pointer-events-none" />

      {/* Header Protocol Bar */}
      <div className="relative z-10 text-center mb-5 space-y-1.5 max-w-md">
        <div
          className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[11px] font-mono tracking-widest uppercase transition-colors ${
            authStatus === 'denied'
              ? 'bg-[#FF3B30]/15 border-[#FF3B30]/50 text-[#FF3B30]'
              : authStatus === 'granted'
              ? 'bg-[#FFD54F]/15 border-[#FFD54F]/50 text-[#FFD54F]'
              : 'bg-[#12141A]/80 border-[#FFB000]/35 text-[#FFB000]'
          }`}
        >
          {authStatus === 'denied' ? (
            <ShieldAlert className="w-3.5 h-3.5 text-[#FF3B30] animate-pulse" />
          ) : authStatus === 'granted' ? (
            <ShieldCheck className="w-3.5 h-3.5 text-[#FFD54F] animate-pulse" />
          ) : (
            <Zap className="w-3.5 h-3.5 text-[#FFB000] animate-pulse" />
          )}
          <span>STARK DEFENSE PROTOCOL // SEC-CIPHER-ENCRYPTED</span>
        </div>

        <h1
          className={`text-2xl sm:text-4xl font-extrabold font-orbitron tracking-widest transition-all ${
            authStatus === 'denied'
              ? 'text-[#FF3B30] drop-shadow-[0_0_25px_rgba(255,59,48,0.65)]'
              : authStatus === 'granted'
              ? 'text-[#FFD54F] drop-shadow-[0_0_25px_rgba(255,213,79,0.75)]'
              : 'hud-title-glow'
          }`}
        >
          {authStatus === 'granted'
            ? 'ACCESS GRANTED'
            : authStatus === 'denied'
            ? 'ACCESS DENIED'
            : 'J.A.R.V.I.S. SECURITY GATE'}
        </h1>

        <p className="text-xs sm:text-sm font-rajdhani text-[#9CA3AF] tracking-wide">
          AUTHORIZED OPERATOR: <span className="text-[#F5F2EB] font-bold">{userName}</span>
        </p>
      </div>

      {/* Main Stark Passcode Terminal Card */}
      <div
        className={`relative z-10 w-full max-w-sm rounded-2xl p-6 transition-all duration-300 backdrop-blur-[14px] ${
          shake ? 'animate-shake' : ''
        } ${
          authStatus === 'granted'
            ? 'bg-[#12141A]/85 border border-[#FFD54F]/75 shadow-[0_0_45px_rgba(255,213,79,0.35)]'
            : authStatus === 'denied'
            ? 'bg-[#12141A]/85 border border-[#FF3B30]/75 shadow-[0_0_45px_rgba(255,59,48,0.4)]'
            : 'hud-glass-modal'
        }`}
      >
        {/* Arc Reactor Center Hologram / Icon */}
        <div className="flex justify-center mb-4">
          <div
            className={`w-16 h-16 rounded-full border-2 flex items-center justify-center transition-all ${
              authStatus === 'granted'
                ? 'border-[#FFD54F] bg-[#FFD54F]/15 shadow-[0_0_30px_rgba(255,213,79,0.5)]'
                : authStatus === 'denied'
                ? 'border-[#FF3B30] bg-[#FF3B30]/15 shadow-[0_0_30px_rgba(255,59,48,0.5)]'
                : 'border-[#FFB000]/75 bg-[#07080A] shadow-[0_0_22px_rgba(255,176,0,0.35)]'
            }`}
          >
            {authStatus === 'granted' ? (
              <Unlock className="w-8 h-8 text-[#FFD54F] animate-bounce" />
            ) : authStatus === 'denied' ? (
              <Lock className="w-8 h-8 text-[#FF3B30] animate-pulse" />
            ) : (
              <Key className="w-8 h-8 text-[#FFB000] animate-pulse" />
            )}
          </div>
        </div>

        {/* Permanently Masked Dot Display Slots (Zero plaintext character reveal) */}
        <div className="flex items-center justify-center gap-3 mb-5">
          {Array.from({ length: Math.max(4, Math.min(8, passInput.length || 4)) }).map((_, index) => {
            const isFilled = index < passInput.length;
            return (
              <div
                key={index}
                className={`w-11 h-12 rounded-xl border-2 flex items-center justify-center transition-all duration-200 ${
                  authStatus === 'granted'
                    ? 'border-[#FFD54F] bg-[#FFD54F]/15 shadow-[0_0_20px_rgba(255,213,79,0.45)]'
                    : authStatus === 'denied'
                    ? 'border-[#FF3B30] bg-[#FF3B30]/15 shadow-[0_0_20px_rgba(255,59,48,0.45)]'
                    : isFilled
                    ? 'border-[#FFB000] bg-[#FFB000]/15 shadow-[0_0_18px_rgba(255,176,0,0.35)] scale-105'
                    : 'border-[#8C5E1A]/45 bg-[#07080A]'
                }`}
              >
                {isFilled ? (
                  <div className="w-3.5 h-3.5 rounded-full bg-[#FFB000] shadow-[0_0_10px_#FFB000]" />
                ) : (
                  <div className="w-2 h-2 rounded-full bg-[#8C5E1A]/50" />
                )}
              </div>
            );
          })}
        </div>

        {/* Status Text Banner */}
        <div
          className={`py-2 px-3 rounded-lg text-center font-mono text-xs mb-5 transition-colors ${
            authStatus === 'denied'
              ? 'bg-[#FF3B30]/15 text-[#FF3B30] border border-[#FF3B30]/45'
              : authStatus === 'granted'
              ? 'bg-[#FFD54F]/15 text-[#FFD54F] border border-[#FFD54F]/45'
              : 'bg-[#07080A] text-[#FFB000] border border-[#8C5E1A]/45'
          }`}
        >
          {statusMessage}
        </div>

        {/* Stark 12-Button Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeypadPress(digit)}
              disabled={authStatus === 'granted'}
              className="py-3 bg-[#07080A] hover:bg-[#12141A] active:scale-95 border border-[#FFB000]/30 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] font-orbitron font-bold text-lg rounded-xl transition-all shadow-[0_0_10px_rgba(255,176,0,0.12)] hover:shadow-[0_0_18px_rgba(255,176,0,0.3)] cursor-pointer"
            >
              {digit}
            </button>
          ))}

          {/* Clear Key */}
          <button
            type="button"
            onClick={handleClear}
            disabled={authStatus === 'granted'}
            className="py-3 bg-[#FF3B30]/10 hover:bg-[#FF3B30]/20 active:scale-95 border border-[#FF3B30]/40 hover:border-[#FF3B30] text-[#FF3B30] font-mono text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center uppercase"
          >
            CLR
          </button>

          {/* Zero */}
          <button
            type="button"
            onClick={() => handleKeypadPress('0')}
            disabled={authStatus === 'granted'}
            className="py-3 bg-[#07080A] hover:bg-[#12141A] active:scale-95 border border-[#FFB000]/30 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] font-orbitron font-bold text-lg rounded-xl transition-all shadow-[0_0_10px_rgba(255,176,0,0.12)] hover:shadow-[0_0_18px_rgba(255,176,0,0.3)] cursor-pointer"
          >
            0
          </button>

          {/* Delete / Backspace */}
          <button
            type="button"
            onClick={handleDelete}
            disabled={authStatus === 'granted'}
            className="py-3 bg-[#12141A] hover:bg-[#FFB000]/15 active:scale-95 border border-[#8C5E1A]/50 hover:border-[#FFD54F] text-[#FFB000] font-mono text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => verifyCode(passInput)}
          disabled={authStatus === 'granted' || passInput.length === 0}
          className="mt-3 w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 disabled:opacity-45 text-[#07080A] font-orbitron font-bold text-xs flex items-center justify-center gap-2 shadow-[0_0_16px_rgba(255,176,0,0.35)] cursor-pointer transition-all"
        >
          <span>VERIFY CIPHER</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        {/* Bottom Security Status */}
        <div className="flex items-center justify-between text-[11px] font-mono text-[#9CA3AF] pt-3 mt-3 border-t border-[#8C5E1A]/40">
          <span className="text-[#FFB000]/80">MASKED INPUT ACTIVE</span>
          <span className="text-[#9CA3AF]/70">SCRYPT SEALED</span>
        </div>
      </div>
    </div>
  );
};

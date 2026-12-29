import React, { useState, useEffect } from 'react';
import { UserProfile } from '../types/auth';
import { audioManager } from '../utils/audio';
import { safeFetchJson, setSessionAuthToken } from '../utils/safeFetch';
import { securityEnclave } from '../utils/securityEnclave';
import { signInWithFirebaseGoogle } from '../utils/firestoreMemory';
import {
  Lock,
  Unlock,
  ShieldCheck,
  CheckCircle,
  ArrowRight,
  Mail,
  User,
  Zap,
  RefreshCw,
  Eye,
  EyeOff,
  Key,
  ShieldAlert,
  Delete,
  Users,
  Shield,
} from 'lucide-react';

interface GoogleAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onAuthenticated: (user: UserProfile) => void;
}

export const GoogleAuthModal: React.FC<GoogleAuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onAuthenticated,
}) => {
  // Mode: 'creator' (Lavin) | 'operative' (other users)
  const [authMode, setAuthMode] = useState<'creator' | 'operative'>('creator');

  // Creator state (verified strictly server-side; zero hardcoded secrets in client)
  const [creatorConfigured, setCreatorConfigured] = useState<boolean>(true);
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState<string>('');
  const [showPasscode, setShowPasscode] = useState<boolean>(false);

  // Operative state
  const [operativeEmail, setOperativeEmail] = useState<string>('operative@stark.ai');
  const [operativeName, setOperativeName] = useState<string>('Operative');

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [authStatus, setAuthStatus] = useState<'idle' | 'authorizing' | 'granted' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [shakeCard, setShakeCard] = useState<boolean>(false);
  const [lockoutState, setLockoutState] = useState(() => securityEnclave.getLockoutState());
  const [countdownSeconds, setCountdownSeconds] = useState<number>(() =>
    Math.ceil(securityEnclave.getLockoutState().lockoutRemainingMs / 1000)
  );

  useEffect(() => {
    if (isOpen) {
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      setErrorMessage('');
      setAuthStatus('idle');
      const current = securityEnclave.getLockoutState();
      setLockoutState(current);
      setCountdownSeconds(Math.ceil(current.lockoutRemainingMs / 1000));

      safeFetchJson<{ creatorPasscodeConfigured?: boolean }>('/api/auth/creator-status')
        .then((res) => {
          if (res.ok && typeof res.data?.creatorPasscodeConfigured === 'boolean') {
            setCreatorConfigured(res.data.creatorPasscodeConfigured);
          }
        })
        .catch(() => {});

      if (currentUser && !currentUser.isAdmin) {
        setAuthMode('operative');
        setOperativeEmail(currentUser.email || '');
        setOperativeName(currentUser.name || '');
      } else {
        setAuthMode('creator');
      }
    }
  }, [isOpen, currentUser]);

  // Live countdown timer for iPhone-style lockout
  useEffect(() => {
    if (!lockoutState.isLocked || lockoutState.isPermanentLockout) return;
    const timer = setInterval(() => {
      const current = securityEnclave.getLockoutState();
      setLockoutState(current);
      const remainingSecs = Math.ceil(current.lockoutRemainingMs / 1000);
      setCountdownSeconds(remainingSecs);
      if (!current.isLocked) {
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutState.isLocked, lockoutState.isPermanentLockout]);

  if (!isOpen) return null;

  const triggerError = (msg: string) => {
    setAuthStatus('error');
    setErrorMessage(msg);
    audioManager.playHudChirp('alert');
    setShakeCard(true);
    setTimeout(() => setShakeCard(false), 600);
  };

  const handleKeypadPress = (val: string) => {
    if (isLoading || authStatus === 'granted' || lockoutState.isLocked) return;
    audioManager.playHudChirp('click');
    setErrorMessage('');
    if (val === 'del') {
      setPasscodeInput((prev) => prev.slice(0, -1));
    } else if (val === 'clear') {
      setPasscodeInput('');
    } else {
      if (passcodeInput.length < 16) {
        setPasscodeInput((prev) => prev + val);
      }
    }
  };

  // First-Run Creator Passcode Claim (only when server CREATOR_PASSCODE is unconfigured)
  const executeClaimCreatorPasscode = async () => {
    const clean = passcodeInput.trim();
    const confirm = confirmPasscodeInput.trim();
    if (clean.length < 4) {
      triggerError('Choose a Creator passcode of at least 4 characters.');
      return;
    }
    if (clean !== confirm) {
      triggerError('Passcodes do not match. Re-enter to confirm.');
      return;
    }

    setIsLoading(true);
    setAuthStatus('authorizing');
    setErrorMessage('');
    audioManager.playHudChirp('engage');

    try {
      const res = await safeFetchJson<{
        success: boolean;
        sessionToken?: string;
        user?: UserProfile;
        error?: string;
      }>('/api/auth/claim-creator', {
        method: 'POST',
        body: JSON.stringify({ passcode: clean }),
      });

      if (!res.ok || !res.data?.user) {
        triggerError(res.error || 'Unable to register Creator passcode.');
        setIsLoading(false);
        return;
      }

      if (res.data.sessionToken) {
        setSessionAuthToken(res.data.sessionToken);
      }
      setCreatorConfigured(true);
      setAuthStatus('granted');
      audioManager.playHudChirp('startup');
      await securityEnclave.recordSuccessfulAuth();

      setTimeout(() => {
        onAuthenticated(res.data!.user!);
        setIsLoading(false);
        setAuthStatus('idle');
        onClose();
      }, 650);
    } catch (err: any) {
      triggerError(err?.message || 'Creator security bootstrap fault.');
      setIsLoading(false);
    }
  };

  // 1. Creator Authentication (Verified strictly on server via scrypt/timingSafeEqual or Firebase ID token)
  const executeCreatorAuth = async (passcodeToValidate?: string) => {
    if (lockoutState.isLocked) {
      triggerError(
        lockoutState.isPermanentLockout
          ? 'J.A.R.V.I.S. IS DISABLED // Security Lockdown. 10 failed attempts.'
          : `J.A.R.V.I.S. IS DISABLED // Try again in ${countdownSeconds}s.`
      );
      return;
    }

    if (!creatorConfigured) {
      await executeClaimCreatorPasscode();
      return;
    }

    const entered = (passcodeToValidate !== undefined ? passcodeToValidate : passcodeInput).trim();
    if (!entered) {
      triggerError('Security passcode required to authenticate Creator clearance.');
      return;
    }

    setIsLoading(true);
    setAuthStatus('authorizing');
    setErrorMessage('');
    audioManager.playHudChirp('engage');

    try {
      const res = await safeFetchJson<{
        success: boolean;
        sessionToken?: string;
        user?: UserProfile;
        error?: string;
      }>('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({
          email: 'creator@stark.local',
          name: 'Administrator',
          picture: 'https://api.dicebear.com/7.x/bottts/svg?seed=Admin',
          passcode: entered,
          userAgent: navigator.userAgent,
        }),
      });

      if (!res.ok || !res.data?.user) {
        const updated = await securityEnclave.recordFailedAttempt();
        setLockoutState(updated);
        setCountdownSeconds(Math.ceil(updated.lockoutRemainingMs / 1000));
        triggerError(
          res.error || `ACCESS DENIED // INVALID SECURITY PASSCODE. Attempt ${updated.attempts}/10.`
        );
        setIsLoading(false);
        return;
      }

      if (res.data.sessionToken) {
        setSessionAuthToken(res.data.sessionToken);
      }

      setAuthStatus('granted');
      audioManager.playHudChirp('startup');
      await securityEnclave.recordSuccessfulAuth();
      setLockoutState(securityEnclave.getLockoutState());

      setTimeout(() => {
        onAuthenticated(res.data!.user!);
        setIsLoading(false);
        setAuthStatus('idle');
        onClose();
      }, 650);
    } catch (err: any) {
      triggerError(err?.message || 'Creator authorization conduit failure.');
      setIsLoading(false);
    }
  };

  // Google Sign-In Verification (works for Creator or Operative via verified Firebase ID token)
  const executeGoogleSignIn = async () => {
    setIsLoading(true);
    setAuthStatus('authorizing');
    setErrorMessage('');
    try {
      const fbUser = await signInWithFirebaseGoogle();
      const idToken = await fbUser.getIdToken();
      const cleanEmail = (fbUser.email || '').toLowerCase();
      const displayName = fbUser.displayName || cleanEmail.split('@')[0] || 'Google Operator';
      const avatar =
        fbUser.photoURL ||
        `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(fbUser.uid)}`;

      const res = await safeFetchJson<{
        success: boolean;
        sessionToken?: string;
        user?: UserProfile;
        error?: string;
      }>('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          name: displayName,
          picture: avatar,
          idToken,
          userAgent: navigator.userAgent,
        }),
      });

      if (!res.ok || !res.data?.user) {
        triggerError(res.error || 'Server rejected Google identity token.');
        setIsLoading(false);
        return;
      }

      if (res.data.sessionToken) {
        setSessionAuthToken(res.data.sessionToken);
      }

      setAuthStatus('granted');
      audioManager.playHudChirp('startup');
      await securityEnclave.recordSuccessfulAuth();

      setTimeout(() => {
        onAuthenticated(res.data!.user!);
        setIsLoading(false);
        setAuthStatus('idle');
        onClose();
      }, 500);
    } catch (err: any) {
      triggerError(err?.message || 'Google authentication was cancelled or failed.');
      setIsLoading(false);
    }
  };

  // 2. Operative / Other Users Login (Standard Clearance - No Dashboard Access)
  const executeOperativeAuth = async (emailOverride?: string, nameOverride?: string) => {
    const cleanEmail = (emailOverride || operativeEmail).trim().toLowerCase();
    const cleanName = (nameOverride || operativeName).trim() || 'Stark Operative';

    if (!cleanEmail || !cleanEmail.includes('@')) {
      triggerError('Please enter a valid Google email address.');
      return;
    }

    if (cleanEmail === 'creator@stark.local') {
      triggerError('Please use the Admin tab or Continue with Google to sign in.');
      return;
    }

    setIsLoading(true);
    setAuthStatus('authorizing');
    setErrorMessage('');
    audioManager.playHudChirp('engage');

    const avatar = `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(cleanName)}`;

    try {
      const res = await safeFetchJson<{
        success: boolean;
        sessionToken?: string;
        user?: UserProfile;
        error?: string;
      }>('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          name: cleanName,
          picture: avatar,
          userAgent: navigator.userAgent,
        }),
      });

      if (!res.ok || !res.data?.user) {
        triggerError(res.error || 'Operative authentication denied.');
        setIsLoading(false);
        return;
      }

      if (res.data.sessionToken) {
        setSessionAuthToken(res.data.sessionToken);
      }

      const userRecord: UserProfile = {
        ...res.data.user,
        isAdmin: false,
        role: 'Stark Operative',
      };

      setAuthStatus('granted');
      audioManager.playHudChirp('startup');

      setTimeout(() => {
        onAuthenticated(userRecord);
        setIsLoading(false);
        setAuthStatus('idle');
        onClose();
      }, 600);
    } catch (err: any) {
      triggerError(err?.message || 'Operative authentication conduit error.');
      setIsLoading(false);
    }
  };

  const handleCreatorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeCreatorAuth();
  };

  const handleOperativeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeOperativeAuth();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#07080A]/90 backdrop-blur-2xl font-mono-hud text-[#F5F2EB] select-none animate-in fade-in duration-200">
      {/* Subtle Ambient Glow + Burnished Bronze Dot Grid */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,176,0,0.08)_0%,transparent_65%)] pointer-events-none" />
      <div className="absolute inset-0 bg-[radial-gradient(#8C5E1A_1px,transparent_1px)] [background-size:24px_24px] opacity-25 pointer-events-none" />

      {/* Main Lock HUD Card */}
      <div
        className={`relative w-full max-w-md rounded-3xl hud-glass-modal glass-sheen border ${
          authMode === 'creator'
            ? 'border-[#FFD54F]/55 shadow-[0_25px_60px_rgba(0,0,0,0.85),0_0_24px_rgba(255,176,0,0.35)]'
            : 'border-[#FFB000]/40 shadow-[0_25px_60px_rgba(0,0,0,0.85),0_0_18px_rgba(255,176,0,0.35)]'
        } p-6 sm:p-8 text-center overflow-hidden transition-all duration-200 ${
          shakeCard ? 'translate-x-[-8px] animate-pulse' : ''
        }`}
      >
        {/* Arc Core Ring */}
        <div className="flex flex-col items-center justify-center mb-3">
          <div
            className={`relative w-16 h-16 sm:w-18 sm:h-18 rounded-full border-2 ${
              authStatus === 'error'
                ? 'border-[#FF3B30]/80 bg-[#12141A]/85 shadow-[0_0_24px_rgba(255,59,48,0.4)]'
                : authMode === 'creator'
                ? 'border-[#FFD54F]/80 bg-[#12141A]/85 shadow-[0_0_24px_rgba(255,176,0,0.45)]'
                : 'border-[#FFB000]/75 bg-[#12141A]/85 shadow-[0_0_18px_rgba(255,176,0,0.35)]'
            } flex items-center justify-center mb-2`}
          >
            {authStatus === 'granted' ? (
              <div className="animate-in zoom-in-75 duration-300">
                <Unlock className="w-8 h-8 text-[#FFD54F] animate-bounce" />
              </div>
            ) : authStatus === 'authorizing' ? (
              <RefreshCw className="w-7 h-7 text-[#FFB000] animate-spin" />
            ) : authStatus === 'error' ? (
              <ShieldAlert className="w-8 h-8 text-[#FF3B30] animate-pulse" />
            ) : authMode === 'creator' ? (
              <Lock className="w-7 h-7 text-[#FFD54F] animate-pulse" />
            ) : (
              <Users className="w-7 h-7 text-[#FFB000]" />
            )}
            <div
              className="absolute -inset-1 rounded-full border border-[#FFB000]/45 border-dashed animate-spin"
              style={{ animationDuration: '14s' }}
            />
          </div>

          <div
            className={`inline-flex items-center space-x-1.5 px-3 py-0.5 rounded-full ${
              authMode === 'creator'
                ? 'bg-[#12141A]/85 border border-[#FFD54F]/55 text-[#FFD54F]'
                : 'bg-[#12141A]/85 border border-[#FFB000]/40 text-[#FFB000]'
            } text-[10px] font-bold tracking-wider uppercase`}
          >
            <ShieldCheck className="w-3 h-3" />
            <span>{authMode === 'creator' ? 'CREATOR LEVEL CLEARANCE' : 'STANDARD OPERATIVE LOGIN'}</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-black hud-title-glow tracking-wider mt-1.5 flex items-center justify-center space-x-2 font-mono-hud">
            {/* Google Multi-Color G Icon */}
            <svg className="w-5 h-5 inline-block shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.03 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
              />
            </svg>
            <span>GOOGLE AUTHENTICATION</span>
          </h2>
        </div>

        {/* User Role Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl hud-glass-subtle border border-[#8C5E1A]/40 mb-4 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setAuthMode('creator');
              setErrorMessage('');
              audioManager.playHudChirp('click');
            }}
            className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
              authMode === 'creator'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.45)] font-black'
                : 'text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>CREATOR (LAVIN)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAuthMode('operative');
              setErrorMessage('');
              audioManager.playHudChirp('click');
            }}
            className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
              authMode === 'operative'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.45)] font-black'
                : 'text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>OTHER USERS</span>
          </button>
        </div>

        {/* Status Messages */}
        {authStatus === 'granted' ? (
          <div className="p-2.5 rounded-xl bg-[#12141A]/85 border border-[#FFD54F]/70 text-[#FFD54F] shadow-[0_0_18px_rgba(255,176,0,0.3)] font-bold text-xs mb-3 flex items-center justify-center space-x-2 animate-in zoom-in-95">
            <CheckCircle className="w-4 h-4 text-[#FFD54F] shrink-0" />
            <span>SECURITY IDENTITY VERIFIED // UNLOCKING J.A.R.V.I.S.</span>
          </div>
        ) : errorMessage ? (
          <div className="p-2.5 rounded-xl bg-[#FF3B30]/15 border border-[#FF3B30]/85 text-[#FF3B30] font-bold text-xs mb-3 flex items-center justify-center space-x-2 animate-in shake">
            <ShieldAlert className="w-4 h-4 text-[#FF3B30] shrink-0" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {/* TAB 1: CREATOR LOGIN (LAVIN) */}
        {authMode === 'creator' && (
          <form onSubmit={handleCreatorSubmit} className="space-y-3 text-left">
            {/* Creator Profile Card */}
            <div className="p-3 rounded-xl hud-glass-subtle border border-[#FFB000]/35 flex items-center space-x-3">
              <img
                src="https://api.dicebear.com/7.x/bottts/svg?seed=Lavin"
                alt="Lavin"
                className="w-10 h-10 rounded-full border-2 border-[#FFB000] object-cover shrink-0 bg-[#07080A]"
              />
              <div className="overflow-hidden flex-1">
                <div className="font-bold text-sm text-[#F5F2EB]">Lavin</div>
                <div className="text-xs text-[#9CA3AF] truncate font-mono-hud">Creator Account • Verified Identity</div>
                <div className="text-[10px] text-[#FFD54F] font-bold mt-0.5">
                  ★ CREATOR CLEARANCE &amp; DASHBOARD ACCESS
                </div>
              </div>
            </div>

            {/* If Locked Out (iPhone Defense Staircase Active) */}
            {lockoutState.isLocked ? (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#FF3B30]/15 border-2 border-[#FF3B30]/80 shadow-[0_0_28px_rgba(255,59,48,0.35)] text-center space-y-3 animate-in zoom-in-95 my-2">
                <div className="w-14 h-14 mx-auto rounded-full bg-[#FF3B30]/20 border border-[#FF3B30] flex items-center justify-center">
                  <Lock className="w-7 h-7 text-[#FF3B30] animate-pulse" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-black text-[#FF3B30] uppercase tracking-widest font-mono-hud">
                    J.A.R.V.I.S. IS DISABLED
                  </h3>
                  <p className="text-xs text-[#F5F2EB] font-mono-hud font-bold">
                    {lockoutState.isPermanentLockout ? (
                      'Security Defense Lockdown. 10 failed attempts detected. Connect to Creator Lavin or enter Master Token.'
                    ) : (
                      <>
                        Try again in <span className="text-[#FFD54F] font-extrabold text-sm">{countdownSeconds}</span> second{countdownSeconds === 1 ? '' : 's'}.
                      </>
                    )}
                  </p>
                </div>
                <div className="text-[10px] text-[#FF3B30] font-mono-hud bg-[#07080A]/75 py-1.5 px-3 rounded-lg border border-[#FF3B30]/40">
                  Secure Enclave Hardware Lockout Active • Failure Count: {lockoutState.attempts}/10
                </div>
              </div>
            ) : (
              <>
                {/* Secret Passcode Input (Server-Verified; supports First-Run Claim) */}
                <div>
                  <label className="text-[11px] text-[#FFD54F] font-bold flex items-center space-x-1.5 mb-1.5">
                    <Key className="w-3.5 h-3.5 text-[#FFB000]" />
                    <span>
                      {creatorConfigured
                        ? 'CREATOR SECURITY PASSCODE:'
                        : 'FIRST-RUN SETUP: CREATE CREATOR PASSCODE:'}
                    </span>
                  </label>

                  <div className="relative">
                    <input
                      type={showPasscode ? 'text' : 'password'}
                      maxLength={32}
                      value={passcodeInput}
                      onChange={(e) => {
                        setPasscodeInput(e.target.value);
                        setErrorMessage('');
                      }}
                      placeholder={
                        creatorConfigured ? 'Enter security passcode' : 'Create new passcode (4+ chars)'
                      }
                      autoFocus
                      className="hud-glass-input w-full pl-3.5 pr-10 py-2.5 text-sm sm:text-base rounded-xl text-[#F5F2EB] placeholder-[#9CA3AF]/50 border border-[#FFB000]/40 font-mono-hud tracking-widest text-center focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasscode(!showPasscode)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] p-1 cursor-pointer transition-colors"
                      title={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    >
                      {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {!creatorConfigured && (
                    <div className="mt-2">
                      <input
                        type={showPasscode ? 'text' : 'password'}
                        maxLength={32}
                        value={confirmPasscodeInput}
                        onChange={(e) => {
                          setConfirmPasscodeInput(e.target.value);
                          setErrorMessage('');
                        }}
                        placeholder="Confirm Creator passcode"
                        className="hud-glass-input w-full px-3.5 py-2 text-sm rounded-xl text-[#F5F2EB] placeholder-[#9CA3AF]/50 border border-[#FFB000]/40 font-mono-hud tracking-widest text-center focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* Masked PIN Dots Indicator */}
                <div className="flex justify-center items-center space-x-2 py-0.5">
                  {[0, 1, 2, 3].map((idx) => {
                    const isFilled = passcodeInput.length > idx;
                    return (
                      <div
                        key={idx}
                        className={`w-3 h-3 rounded-full border transition-all duration-200 ${
                          isFilled
                            ? 'bg-[#FFB000] border-[#FFD54F] shadow-[0_0_8px_rgba(255,176,0,0.85)] scale-110'
                            : 'border-[#8C5E1A] bg-[#07080A]/60'
                        }`}
                      />
                    );
                  })}
                </div>

                {/* Holographic Keypad for Dialing Passcode */}
                {creatorConfigured && (
                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => handleKeypadPress(digit)}
                        className="hud-glass-button py-2.5 rounded-xl border border-[#FFB000]/30 text-[#F5F2EB] hover:text-[#FFD54F] font-mono-hud font-bold text-sm active:scale-95 cursor-pointer"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleKeypadPress('clear')}
                      className="hud-glass-button py-2.5 rounded-xl bg-[#FF3B30]/15 border border-[#FF3B30]/55 text-[#FF3B30] hover:bg-[#FF3B30]/25 hover:text-[#FF3B30] font-mono-hud font-bold text-xs active:scale-95 cursor-pointer"
                    >
                      CLEAR
                    </button>
                    <button
                      type="button"
                      onClick={() => handleKeypadPress('0')}
                      className="hud-glass-button py-2.5 rounded-xl border border-[#FFB000]/30 text-[#F5F2EB] hover:text-[#FFD54F] font-mono-hud font-bold text-sm active:scale-95 cursor-pointer"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={() => handleKeypadPress('del')}
                      className="hud-glass-button py-2.5 rounded-xl border border-[#FFB000]/30 text-[#FFB000] hover:text-[#FFD54F] font-mono-hud font-bold text-xs active:scale-95 cursor-pointer flex items-center justify-center"
                      title="Delete last digit"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Creator Unlock CTA */}
                <button
                  type="submit"
                  disabled={isLoading || authStatus === 'granted' || lockoutState.isLocked}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 text-[#07080A] font-black text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-[0_0_22px_rgba(255,176,0,0.45)] transition-all cursor-pointer disabled:opacity-50 mt-1"
                >
                  {authStatus === 'authorizing' ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 shrink-0 text-[#07080A]" />
                  )}
                  <span>
                    {creatorConfigured
                      ? 'AUTHENTICATE & UNLOCK WORKSTATION'
                      : 'CLAIM PASSCODE & UNLOCK WORKSTATION'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  disabled={isLoading || authStatus === 'granted'}
                  onClick={executeGoogleSignIn}
                  className="hud-glass-button w-full py-2.5 px-4 rounded-xl text-[#F5F2EB] hover:text-[#FFD54F] font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  <span>SIGN IN WITH GOOGLE (VERIFIED CLEARANCE)</span>
                </button>
              </>
            )}
          </form>
        )}

        {/* TAB 2: OPERATIVE & OTHER USERS LOGIN (STANDARD ACCESS - NO DASHBOARD PRIVILEGE) */}
        {authMode === 'operative' && (
          <form onSubmit={handleOperativeSubmit} className="space-y-3 text-left">
            <div className="p-3 rounded-2xl hud-glass-subtle border border-[#8C5E1A]/45 text-[11px] text-[#F5F2EB]">
              <div className="font-bold text-[#FFD54F] flex items-center space-x-1.5 mb-0.5">
                <Shield className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>OPERATIVE ACCESS POLICY:</span>
              </div>
              <p className="text-[10px] text-[#9CA3AF] leading-relaxed">
                Operatives have full access to J.A.R.V.I.S. AI Chat, Live Voice, Sandbox, Tasks, Personas &amp; System Telemetry. <strong className="text-[#FFD54F]">Creator Dashboard is restricted</strong> to Master Architect Lavin.
              </p>
            </div>

            <div>
              <label className="text-[10px] text-[#FFB000] block mb-1 font-bold flex items-center space-x-1">
                <Mail className="w-3 h-3" />
                <span>GOOGLE ACCOUNT EMAIL:</span>
              </label>
              <input
                type="email"
                required
                placeholder="e.g. user@gmail.com or operative@stark.ai"
                value={operativeEmail}
                onChange={(e) => {
                  setOperativeEmail(e.target.value);
                  setErrorMessage('');
                }}
                className="hud-glass-input w-full px-3 py-2 text-xs rounded-xl text-[#F5F2EB] placeholder-[#9CA3AF]/50 font-mono-hud focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[10px] text-[#FFB000] block mb-1 font-bold flex items-center space-x-1">
                <User className="w-3 h-3" />
                <span>OPERATOR DISPLAY NAME:</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Alex, Agent Carter, Operative"
                value={operativeName}
                onChange={(e) => setOperativeName(e.target.value)}
                className="hud-glass-input w-full px-3 py-2 text-xs rounded-xl text-[#F5F2EB] placeholder-[#9CA3AF]/50 font-mono-hud focus:outline-none"
              />
            </div>

            {/* Quick 1-Click Preset Operative Identities */}
            <div>
              <div className="text-[10px] text-[#9CA3AF] mb-1 font-bold">QUICK OPERATIVE PROFILES:</div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    setOperativeEmail('guest.operative@stark.ai');
                    setOperativeName('Guest Operative');
                    audioManager.playHudChirp('click');
                  }}
                  className="hud-glass-button p-2 rounded-xl text-[#F5F2EB] hover:text-[#FFD54F] text-center cursor-pointer truncate"
                >
                  Guest Operative
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOperativeEmail('field.agent@stark.ai');
                    setOperativeName('Field Agent');
                    audioManager.playHudChirp('click');
                  }}
                  className="hud-glass-button p-2 rounded-xl text-[#F5F2EB] hover:text-[#FFD54F] text-center cursor-pointer truncate"
                >
                  Field Agent
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOperativeEmail('engineer@stark.ai');
                    setOperativeName('Stark Engineer');
                    audioManager.playHudChirp('click');
                  }}
                  className="hud-glass-button p-2 rounded-xl text-[#F5F2EB] hover:text-[#FFD54F] text-center cursor-pointer truncate"
                >
                  Stark Engineer
                </button>
              </div>
            </div>

            {/* Operative Login CTA */}
            <button
              type="submit"
              disabled={isLoading || authStatus === 'granted'}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 text-[#07080A] font-black text-xs sm:text-sm flex items-center justify-center space-x-2 transition-all shadow-[0_0_22px_rgba(255,176,0,0.45)] cursor-pointer disabled:opacity-50 mt-2"
            >
              {authStatus === 'authorizing' ? (
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Users className="w-4 h-4 shrink-0 text-[#07080A]" />
              )}
              <span>LOGIN AS OPERATIVE (STANDARD CLEARANCE)</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              disabled={isLoading || authStatus === 'granted'}
              onClick={executeGoogleSignIn}
              className="hud-glass-button w-full py-2.5 px-4 rounded-xl text-[#F5F2EB] hover:text-[#FFD54F] font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
            >
              <span>SIGN IN WITH GOOGLE (FIRESTORE CLOUD SYNC)</span>
            </button>
          </form>
        )}

        {/* Footer Note */}
        <div className="mt-3.5 pt-2.5 border-t border-[#8C5E1A]/40 text-[10px] text-[#9CA3AF] text-center flex items-center justify-between">
          <div className="flex items-center space-x-1">
            <Zap className="w-3 h-3 text-[#FFB000]" />
            <span>STARK NEURAL SECURITY PROTOCOL</span>
          </div>
          <span className="text-[#FFB000]/80">J.A.R.V.I.S. MK VII</span>
        </div>
      </div>
    </div>
  );
};

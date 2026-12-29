import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { UserProfile } from '../types/auth';
import { audioManager } from '../utils/audio';
import { safeFetchJson, setSessionAuthToken } from '../utils/safeFetch';
import { signInWithFirebaseGoogle } from '../utils/firestoreMemory';
import { ArcReactorCore } from './ArcReactorCore';

interface AuthLoginPageProps {
  onAuthenticated: (user: UserProfile) => void;
}

type AuthMode = 'login' | 'signup';

function getPasswordStrength(password: string) {
  const hasMinLength = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbolOrUpper = /[A-Z]/.test(password) && /[^a-zA-Z0-9]/.test(password);

  let score = 0;
  if (hasMinLength) score += 1;
  if (hasLetter) score += 1;
  if (hasNumber) score += 1;
  if (password.length >= 12 || hasSymbolOrUpper) score += 1;

  const label =
    password.length === 0
      ? ''
      : score <= 1
      ? 'Weak'
      : score === 2
      ? 'Fair'
      : score === 3
      ? 'Strong'
      : 'Very strong';

  const barColor =
    score <= 1
      ? 'bg-[#FF3B30]'
      : score === 2
      ? 'bg-[#FFB000]'
      : score === 3
      ? 'bg-[#FFD54F]'
      : 'bg-emerald-400';

  return {
    score,
    label,
    barColor,
    hasMinLength,
    hasLetter,
    hasNumber,
    isValid: hasMinLength && hasLetter && hasNumber,
  };
}

export const AuthLoginPage: React.FC<AuthLoginPageProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<AuthMode>('login');

  // Shared / Login state (never persisted in localStorage)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Signup-only state
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage('');
    setSuccessMessage('');
    setPassword('');
    setConfirmPassword('');
    audioManager.playHudChirp('click');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isGoogleLoading) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      audioManager.playHudChirp('alert');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const res = await safeFetchJson<{
        success?: boolean;
        sessionToken?: string;
        user?: UserProfile;
        error?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password,
          userAgent: navigator.userAgent,
        }),
      });

      if (!res.ok || !res.data?.user) {
        setErrorMessage(
          res.error || 'Invalid email or password. New here? Create an account first.'
        );
        audioManager.playHudChirp('alert');
        setIsSubmitting(false);
        return;
      }

      if (res.data.sessionToken) {
        setSessionAuthToken(res.data.sessionToken);
      }

      setPassword('');
      setSuccessMessage('Identity verified. Opening J.A.R.V.I.S. cockpit...');
      audioManager.playHudChirp('startup');

      setTimeout(() => {
        onAuthenticated(res.data!.user!);
      }, 350);
    } catch {
      setErrorMessage('Unable to reach authentication service. Please try again.');
      audioManager.playHudChirp('alert');
      setIsSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isGoogleLoading) return;

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      audioManager.playHudChirp('alert');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMessage('Please enter a valid email address.');
      audioManager.playHudChirp('alert');
      return;
    }
    if (!strength.isValid) {
      setErrorMessage('Password must be at least 8 characters and include letters and numbers.');
      audioManager.playHudChirp('alert');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please re-enter to confirm.');
      audioManager.playHudChirp('alert');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const res = await safeFetchJson<{
        success?: boolean;
        message?: string;
        error?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          password,
          confirmPassword,
        }),
      });

      if (!res.ok || !res.data?.success) {
        setErrorMessage(res.error || 'Could not create your account. Please try again.');
        audioManager.playHudChirp('alert');
        setIsSubmitting(false);
        return;
      }

      // Account setup complete -> transition user to Sign In with email pre-filled
      audioManager.playHudChirp('startup');
      setPassword('');
      setConfirmPassword('');
      setFullName('');
      setMode('login');
      setSuccessMessage('Account created securely! Please sign in with your password to continue.');
    } catch {
      setErrorMessage('Unable to complete account setup right now. Please try again.');
      audioManager.playHudChirp('alert');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isSubmitting || isGoogleLoading) return;
    setIsGoogleLoading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const fbUser = await signInWithFirebaseGoogle();
      const idToken = await fbUser.getIdToken();

      const res = await safeFetchJson<{
        success?: boolean;
        sessionToken?: string;
        user?: UserProfile;
        error?: string;
      }>('/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({
          name: fbUser.displayName || undefined,
          picture: fbUser.photoURL || undefined,
          sub: fbUser.uid,
          idToken,
          userAgent: navigator.userAgent,
        }),
      });

      if (!res.ok || !res.data?.user) {
        setErrorMessage(res.error || 'Google sign-in could not be verified.');
        audioManager.playHudChirp('alert');
        setIsGoogleLoading(false);
        return;
      }

      if (res.data.sessionToken) {
        setSessionAuthToken(res.data.sessionToken);
      }

      setSuccessMessage('Google account verified. Opening J.A.R.V.I.S. cockpit...');
      audioManager.playHudChirp('startup');

      setTimeout(() => {
        onAuthenticated(res.data!.user!);
      }, 300);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('popup-closed-by-user')) {
        setErrorMessage('Google sign-in window was closed before finishing.');
      } else {
        setErrorMessage('Google sign-in was cancelled or unavailable. Try email & password instead.');
      }
      audioManager.playHudChirp('alert');
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-y-auto bg-[#07080A] text-[#F5F2EB] flex items-center justify-center p-4 sm:p-6">
      {/* Ambient Obsidian-Amber Atmosphere */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(255,176,0,0.12)_0%,rgba(7,8,10,0.92)_55%,#07080A_100%)]" />
      <div className="pointer-events-none fixed inset-0 bg-[linear-gradient(rgba(140,94,26,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(140,94,26,0.06)_1px,transparent_1px)] bg-[size:36px_36px] opacity-60" />

      <div className="relative z-10 w-full max-w-md hud-glass-modal glass-sheen rounded-3xl border border-[#FFB000]/35 shadow-[0_30px_80px_rgba(0,0,0,0.85),0_0_36px_rgba(255,176,0,0.18)] p-6 sm:p-8 animate-in fade-in duration-300">
        {/* Header / Brand */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-3">
            <ArcReactorCore size="md" accentColor="#FFB000" interactive={false} />
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono-hud tracking-[0.2em] uppercase text-[#FFD54F] mb-1">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FFB000]" />
            <span>Protected Access Portal</span>
          </div>
          <h1 className="hud-heading hud-title-glow text-2xl sm:text-3xl font-extrabold tracking-widest">
            J.A.R.V.I.S.
          </h1>
          <p className="text-xs text-[#9CA3AF] mt-1.5 leading-relaxed max-w-xs">
            {mode === 'login'
              ? 'Sign in to launch your workstation. New here? Set up your account first.'
              : 'Create your encrypted operator account to get started.'}
          </p>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl hud-glass-subtle border border-[#8C5E1A]/40 mb-5">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold font-mono-hud flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              mode === 'login'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>SIGN IN</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold font-mono-hud flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              mode === 'signup'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>CREATE ACCOUNT</span>
          </button>
        </div>

        {/* Status Banners */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-[#FF3B30]/12 border border-[#FF3B30]/60 text-[#FF8A80] text-xs flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 text-[#FF3B30] shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mb-4 p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/50 text-emerald-200 text-xs flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{successMessage}</span>
          </div>
        )}

        {/* Form */}
        {mode === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-login-email"
                className="block text-[11px] font-mono-hud font-semibold text-[#FFD54F] mb-1.5"
              >
                EMAIL ADDRESS
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#FFB000]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="you@example.com"
                  className="hud-glass-input w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/50 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-login-password"
                className="block text-[11px] font-mono-hud font-semibold text-[#FFD54F] mb-1.5"
              >
                PASSWORD
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#FFB000]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="Enter your password"
                  className="hud-glass-input w-full pl-10 pr-10 py-2.5 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] p-1 cursor-pointer transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isGoogleLoading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 text-[#07080A] font-black text-xs sm:text-sm font-mono-hud tracking-wider flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(255,176,0,0.4)] transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              <span>{isSubmitting ? 'VERIFYING...' : 'SIGN IN SECURELY'}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>

            <p className="text-center text-xs text-[#9CA3AF]">
              Don&apos;t have an account yet?{' '}
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="text-[#FFD54F] hover:underline font-semibold cursor-pointer"
              >
                Create one now
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={handleSignupSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="auth-signup-name"
                className="block text-[11px] font-mono-hud font-semibold text-[#FFD54F] mb-1.5"
              >
                FULL NAME
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#FFB000]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="Your display name"
                  className="hud-glass-input w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/50 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-signup-email"
                className="block text-[11px] font-mono-hud font-semibold text-[#FFD54F] mb-1.5"
              >
                EMAIL ADDRESS
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#FFB000]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="you@example.com"
                  className="hud-glass-input w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/50 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-signup-password"
                className="block text-[11px] font-mono-hud font-semibold text-[#FFD54F] mb-1.5"
              >
                CREATE PASSWORD
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#FFB000]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="Min. 8 chars with letters & numbers"
                  className="hud-glass-input w-full pl-10 pr-10 py-2.5 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] p-1 cursor-pointer transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Password strength meter */}
              {password.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono-hud">
                    <span className="text-[#9CA3AF]">Password strength</span>
                    <span className="text-[#FFD54F] font-semibold">{strength.label}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 rounded-full transition-colors ${
                          strength.score >= step ? strength.barColor : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[#9CA3AF]">
                    <span className={strength.hasMinLength ? 'text-emerald-300' : ''}>
                      • 8+ characters
                    </span>
                    <span className={strength.hasLetter ? 'text-emerald-300' : ''}>
                      • Letters
                    </span>
                    <span className={strength.hasNumber ? 'text-emerald-300' : ''}>
                      • Numbers
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="auth-signup-confirm"
                className="block text-[11px] font-mono-hud font-semibold text-[#FFD54F] mb-1.5"
              >
                CONFIRM PASSWORD
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#FFB000]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="Re-enter your password"
                  className="hud-glass-input w-full pl-10 pr-10 py-2.5 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] p-1 cursor-pointer transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isGoogleLoading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 text-[#07080A] font-black text-xs sm:text-sm font-mono-hud tracking-wider flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(255,176,0,0.4)] transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              <span>{isSubmitting ? 'CREATING ACCOUNT...' : 'SET UP ACCOUNT'}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>

            <p className="text-center text-xs text-[#9CA3AF]">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-[#FFD54F] hover:underline font-semibold cursor-pointer"
              >
                Sign in instead
              </button>
            </p>
          </form>
        )}

        {/* Divider */}
        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#8C5E1A]/35" />
          <span className="text-[10px] font-mono-hud uppercase tracking-widest text-[#9CA3AF]">
            OR
          </span>
          <div className="h-px flex-1 bg-[#8C5E1A]/35" />
        </div>

        {/* Google Sign-In */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSubmitting || isGoogleLoading}
          className="hud-glass-button w-full py-2.5 px-4 rounded-xl text-[#F5F2EB] hover:text-[#FFD54F] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-50"
        >
          {isGoogleLoading ? (
            <RefreshCw className="w-4 h-4 animate-spin text-[#FFB000]" />
          ) : (
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
          )}
          <span>{isGoogleLoading ? 'CONNECTING...' : 'Continue with Google'}</span>
        </button>

        {/* Security Assurance Footer */}
        <div className="mt-5 pt-3 border-t border-[#8C5E1A]/30 flex items-center justify-center gap-1.5 text-[10px] text-[#9CA3AF]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#FFB000] shrink-0" />
          <span>Salted password hashing &amp; encrypted server sessions</span>
        </div>
      </div>
    </div>
  );
};

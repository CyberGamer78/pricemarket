import { ArrowLeft, Eye, EyeOff, KeyRound, Mail } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ApiError,
  confirmPasswordReset,
  loginWithEmail,
  requestPasswordReset,
  signupWithEmail,
} from '../lib/api';
import type { AuthStatusResponse, AuthSuccessResponse } from '../types/chart';
import { BrandLogo } from './BrandLogo';
import type { AuthMode } from './LandingPage';

interface AuthViewProps {
  initialMode: AuthMode;
  authStatus: AuthStatusResponse | null;
  onBack: () => void;
  onSuccess: (auth: AuthSuccessResponse) => void;
}

export function AuthView({ initialMode, authStatus, onBack, onSuccess }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [resendCooldown, setResendCooldown] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setPassword('');
    setConfirmPassword('');
    setOtp('');
    if (nextMode === 'forgot') {
      setForgotStep('request');
    }
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginWithEmail(email.trim(), password, rememberMe);
      onSuccess(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignupSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await signupWithEmail(email.trim(), password);
      onSuccess(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account right now.');
    } finally {
      setSubmitting(false);
    }
  }

  async function sendOtpRequest() {
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError('Enter your account email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordReset(email.trim());
      setNotice(res.message);
      setResendCooldown(res.cooldownSeconds || 60);
      setForgotStep('verify');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.retryAfterSeconds) {
          setResendCooldown(err.retryAfterSeconds);
        }
        setError(err.message);
      } else {
        setError('Unable to send verification code.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotRequestSubmit(e: FormEvent) {
    e.preventDefault();
    await sendOtpRequest();
  }

  async function handleResetConfirmSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit numeric verification code.');
      return;
    }
    if (password.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await confirmPasswordReset(email.trim(), cleanOtp, password);
      setMode('login');
      setPassword('');
      setConfirmPassword('');
      setOtp('');
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 dark:bg-[#000000] text-slate-900 dark:text-neutral-100 px-4 py-8">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-100 mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to home</span>
        </button>

        <div className="border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] rounded-xl p-6 sm:p-8">
          <div className="mb-6">
            <BrandLogo size="md" />
          </div>

          {/* Mode Tabs for Login / Sign up */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1 p-1 mb-6 rounded-lg bg-slate-100 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`h-9 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#171717] text-slate-900 dark:text-neutral-100 shadow-xs'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`h-9 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-[#171717] text-slate-900 dark:text-neutral-100 shadow-xs'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                Sign up
              </button>
            </div>
          )}

          {mode === 'forgot' && (
            <div className="mb-5">
              <h1 className="text-lg font-semibold text-slate-900 dark:text-neutral-100">
                Reset password
              </h1>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
                {forgotStep === 'request'
                  ? 'Enter your email to receive a 6-digit verification code.'
                  : 'Enter the 6-digit code sent to your email and choose a new password.'}
              </p>
            </div>
          )}

          {mode === 'forgot' && authStatus && !authStatus.emailDeliveryConfigured && (
            <div className="mb-4 text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2.5">
              Email delivery requires RESEND_API_KEY and EMAIL_FROM to be configured in environment variables.
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-4 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2.5"
            >
              {notice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2.5"
            >
              {error}
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    autoFocus
                    placeholder="you@example.com"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700 dark:text-neutral-300"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="login-remember-me"
                  className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-300 cursor-pointer select-none"
                >
                  <input
                    id="login-remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-[#000000] accent-sky-500 cursor-pointer"
                  />
                  <span>Remember me</span>
                </label>
                <span className="text-[11px] text-slate-400 dark:text-neutral-500">
                  Keep signed in 30 days
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Signing in...' : 'Login'}
              </button>
            </form>
          )}

          {/* SIGNUP FORM */}
          {mode === 'signup' && (
            <form onSubmit={handleSignupSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="signup-email"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="signup-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    autoFocus
                    placeholder="you@example.com"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-password"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-confirm"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  Confirm password
                </label>
                <input
                  id="signup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Creating account...' : 'Create account'}
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD STEP 1: REQUEST OTP */}
          {mode === 'forgot' && forgotStep === 'request' && (
            <form onSubmit={handleForgotRequestSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="forgot-email"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  Account email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    autoFocus
                    placeholder="you@example.com"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || resendCooldown > 0}
                className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {submitting
                  ? 'Sending code...'
                  : resendCooldown > 0
                    ? `Wait ${resendCooldown}s`
                    : 'Send 6-digit code'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200 cursor-pointer pt-1"
              >
                Back to login
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD STEP 2: VERIFY OTP & RESET */}
          {mode === 'forgot' && forgotStep === 'verify' && (
            <form onSubmit={handleResetConfirmSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="otp-code"
                    className="block text-xs font-medium text-slate-700 dark:text-neutral-300"
                  >
                    6-digit code ({email})
                  </label>
                  <button
                    type="button"
                    disabled={submitting || resendCooldown > 0}
                    onClick={() => void sendOtpRequest()}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 disabled:text-slate-400 hover:underline cursor-pointer"
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    autoFocus
                    placeholder="000000"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm font-mono-tabular tracking-[0.25em] text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
                  Expires in 10 minutes · single use · max 5 attempts
                </p>
              </div>

              <div>
                <label
                  htmlFor="reset-password"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  New password
                </label>
                <div className="relative">
                  <input
                    id="reset-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm"
                  className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
                >
                  Confirm new password
                </label>
                <input
                  id="reset-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Updating password...' : 'Reset password'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200 cursor-pointer pt-1"
              >
                Back to login
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

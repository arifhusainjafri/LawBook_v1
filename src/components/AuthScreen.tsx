import React, { useState } from 'react';
import { ArrowRight, BookOpen, Eye, EyeOff, Lock, Scale, ShieldCheck } from 'lucide-react';
import { apiFetch, setMemoryToken } from '../lib/api.ts';
import type { UserProfile, UserSettings } from '../types.ts';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile, settings: UserSettings) => void;
}

type AuthMode = 'login' | 'register' | 'reset';

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleLabel, setRoleLabel] = useState<'lawyer' | 'student' | 'researcher'>('student');
  const [showPassword, setShowPassword] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [previewResetCode, setPreviewResetCode] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>(
          '/api/auth/login',
          { method: 'POST', body: JSON.stringify({ email, password }) }
        );
        setMemoryToken(res.token);
        onAuthenticated(res.user, res.settings);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>(
          '/api/auth/register',
          { method: 'POST', body: JSON.stringify({ email, password, fullName, roleLabel }) }
        );
        setMemoryToken(res.token);
        onAuthenticated(res.user, res.settings);
      } else if (!resetSent) {
        const res = await apiFetch<{ message: string; previewResetCode?: string }>(
          '/api/auth/reset-request',
          { method: 'POST', body: JSON.stringify({ email }) }
        );
        setResetSent(true);
        setInfoMessage(res.message);
        if (res.previewResetCode) {
          setPreviewResetCode(res.previewResetCode);
          setResetToken(res.previewResetCode);
        }
      } else {
        const res = await apiFetch<{ message: string }>('/api/auth/reset-confirm', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword }),
        });
        setInfoMessage(res.message);
        setMode('login');
        setResetSent(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoStart = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>(
        '/api/auth/demo',
        { method: 'POST' }
      );
      setMemoryToken(res.token);
      onAuthenticated(res.user, res.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo workspace.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#222222] grid grid-cols-1 lg:grid-cols-12 items-stretch">
      {/* Left editorial photography panel */}
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-6 relative overflow-hidden bg-[#F7F7F7]">
        {!imgFailed ? (
          <img
            src="/src/assets/images/lawbook_auth_library_1798291969702.jpg"
            alt="Sunlit modern legal chambers library in New Delhi"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#F7F7F7] via-[#EFECE7] to-[#E5E0D8] flex items-center justify-center p-12">
            <Scale className="w-20 h-20 text-[#222222]/20" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/10" />
        <div className="absolute bottom-0 left-0 right-0 p-10 text-white">
          <p className="text-xs font-medium tracking-wide text-white/80 mb-2">
            Built for Indian lawyers &amp; law students
          </p>
          <h1 className="text-3xl xl:text-4xl font-semibold leading-tight tracking-tight max-w-lg mb-4">
            Legal research where every line links back to the original page.
          </h1>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/85">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" /> Case-isolated records
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 shrink-0" /> Careful scan reading
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-4 h-4 shrink-0" /> Private expiring links
            </span>
          </div>
        </div>
      </div>

      {/* Right clean Airbnb-styled form panel */}
      <div className="lg:col-span-7 xl:col-span-6 flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#FF385C] text-white flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-[#222222]">
              LawBook AI
            </span>
          </div>
          <button
            type="button"
            onClick={handleDemoStart}
            disabled={loading}
            className="text-sm font-medium text-[#222222] underline underline-offset-4 hover:text-[#FF385C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Try sample case
          </button>
        </div>

        <div className="w-full max-w-md mx-auto py-10">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#222222] mb-2">
            {mode === 'login' && 'Welcome back'}
            {mode === 'register' && 'Create your research desk'}
            {mode === 'reset' && 'Reset your password'}
          </h2>
          <p className="text-sm text-[#717171] mb-7 leading-relaxed">
            {mode === 'login' && 'Sign in to access your private matters, scanned evidence, and verified citations.'}
            {mode === 'register' && 'Each account starts with a fictional Indian commercial arbitration case to test contradictions right away.'}
            {mode === 'reset' && 'Request a password reset link or use a preview reset code when running locally.'}
          </p>

          {/* Segmented mode switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F7F7F7] rounded-xl mb-6 border border-[#EBEBEB]">
            {([
              ['login', 'Sign in'],
              ['register', 'Register'],
              ['reset', 'Reset'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMode(key);
                  setError(null);
                  setInfoMessage(null);
                  setResetSent(false);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  mode === key
                    ? 'bg-white text-[#222222] shadow-sm'
                    : 'text-[#717171] hover:text-[#222222]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl border border-[#C13515]/25 bg-[#FEF2F2] text-sm text-[#991B1B]" role="alert">
              {error}
            </div>
          )}
          {infoMessage && (
            <div className="mb-4 p-3.5 rounded-xl border border-[#0F766E]/25 bg-[#F0FDFA] text-sm text-[#0F766E]">
              {infoMessage}
              {previewResetCode && (
                <p className="mt-2 font-mono text-xs break-all text-[#222222]">
                  Preview code: {previewResetCode}
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="full-name" className="block text-xs font-semibold text-[#222222] mb-1.5">
                    Full name
                  </label>
                  <input
                    id="full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Adv. Ananya Rao"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm text-[#222222] placeholder:text-[#9CA3AF] focus:border-[#222222] focus:outline-none transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="role-select" className="block text-xs font-semibold text-[#222222] mb-1.5">
                    I am primarily a
                  </label>
                  <select
                    id="role-select"
                    value={roleLabel}
                    onChange={(e) => setRoleLabel(e.target.value as 'lawyer' | 'student' | 'researcher')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm text-[#222222] bg-white focus:border-[#222222] focus:outline-none"
                  >
                    <option value="lawyer">Practicing Lawyer / Advocate</option>
                    <option value="student">Law Student (LL.B. / LL.M.)</option>
                    <option value="researcher">Legal Researcher</option>
                  </select>
                </div>
              </>
            )}

            {!(mode === 'reset' && resetSent) && (
              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-[#222222] mb-1.5">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@chambers.in"
                  autoComplete="email"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm text-[#222222] placeholder:text-[#9CA3AF] focus:border-[#222222] focus:outline-none transition-colors"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'register') && (
              <div>
                <label htmlFor="auth-password" className="block text-xs font-semibold text-[#222222] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#DDDDDD] text-sm text-[#222222] placeholder:text-[#9CA3AF] focus:border-[#222222] focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#717171] hover:text-[#222222] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'reset' && resetSent && (
              <>
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-semibold text-[#222222] mb-1.5">
                    Reset code
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] font-mono text-xs text-[#222222]"
                  />
                </div>
                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-semibold text-[#222222] mb-1.5">
                    New password
                  </label>
                  <input
                    id="reset-new-password"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm text-[#222222]"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : resetSent ? 'Update password' : 'Send reset instructions'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="relative my-6">
            <div className="border-t border-[#EBEBEB]" />
            <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white px-3 text-xs text-[#717171]">
              or
            </span>
          </div>

          <button
            type="button"
            onClick={handleDemoStart}
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl border border-[#222222] text-[#222222] hover:bg-[#F7F7F7] text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            Explore with fictional sample case
          </button>
          <p className="mt-3 text-center text-xs text-[#717171]">
            Opens an isolated demo workspace pre-loaded with Kaveri Logistics v. Deccan Cold Chain.
          </p>
        </div>

        <p className="text-xs text-[#717171] flex flex-wrap items-center justify-between gap-2 border-t border-[#EBEBEB] pt-4">
          <span>LawBook AI provides research assistance, not formal legal advice.</span>
          <span>Jurisdiction focus: India</span>
        </p>
      </div>
    </div>
  );
}

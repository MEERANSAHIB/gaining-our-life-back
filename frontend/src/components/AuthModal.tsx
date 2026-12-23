import React, { useState } from 'react';
import { ApiError } from '../api/client';
import { isNativeApp, startNativeGoogleSignIn } from '../lib/nativeAuth';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (email: string, password: string, displayName: string) => Promise<void>;
}

export function AuthModal({
  open,
  onClose,
  onLogin,
  onRegister,
}: AuthModalProps): React.ReactElement | null {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await onLogin(email, password);
      } else {
        await onRegister(email, password, displayName || email.split('@')[0] || 'User');
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="authModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet max-w-md">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <div>
            <h3 id="authModalTitle" className="title !text-[1.7rem]">
              {mode === 'login' ? 'Sign in to LifeBack' : 'Create free account'}
            </h3>
            <p className="text-mute text-sm mt-1">
              Sync streaks, journal reflections, and AI pattern insights across devices.
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Close">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-5">
          <a
            href="/api/v1/auth/google"
            onClick={(e) => {
              // Google blocks sign-in inside app WebViews: use a Chrome Custom Tab instead.
              if (!isNativeApp()) return;
              e.preventDefault();
              void startNativeGoogleSignIn()
                .then(onClose)
                .catch(() => setErrorMsg('Could not open Google sign-in. Please try again.'));
            }}
            className="btn btn-quiet w-full"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z" />
              <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z" />
              <path fill="#FBBC05" d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.5s.2-1.7.4-2.5L1.6 7C.6 9 0 11.2 0 13.5s.6 4.5 1.6 6.5l3.7-2.9z" />
              <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5L1.6 17c1.9 3.9 5.8 7 10.4 7z" />
            </svg>
            <span>Continue with Google</span>
          </a>

          <div className="flex items-center gap-3 text-xs text-faint">
            <div className="h-px flex-1 bg-line" />
            <span>or use email</span>
            <div className="h-px flex-1 bg-line" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="authDisplayName" className="field-label !text-sm mb-1.5">
                  Name
                </label>
                <input
                  id="authDisplayName"
                  type="text"
                  required
                  maxLength={120}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Meeran"
                  className="field"
                />
              </div>
            )}

            <div>
              <label htmlFor="authEmail" className="field-label !text-sm mb-1.5">
                Email
              </label>
              <input
                id="authEmail"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="field"
              />
            </div>

            <div>
              <label htmlFor="authPassword" className="field-label !text-sm mb-1.5">
                Password {mode === 'register' && <span className="field-hint font-normal">(min 8 chars)</span>}
              </label>
              <input
                id="authPassword"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="field"
              />
            </div>

            {errorMsg && (
              <p className="text-ember-text text-sm font-medium" role="alert">
                {errorMsg}
              </p>
            )}

            <button type="submit" disabled={submitting} className="btn btn-lamp w-full">
              {submitting
                ? 'Working...'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
          </form>

          <div className="text-center text-sm text-mute pt-2 border-t border-line">
            {mode === 'login' ? (
              <button type="button" onClick={() => { setMode('register'); setErrorMsg(null); }} className="link-btn">
                New here? Create a free account
              </button>
            ) : (
              <button type="button" onClick={() => { setMode('login'); setErrorMsg(null); }} className="link-btn">
                Already have an account? Sign in
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

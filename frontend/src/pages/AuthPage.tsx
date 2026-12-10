import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiUrl } from '../api';

interface AuthPageProps {
  onLoginSuccess: () => void;
  onReturnToPractice: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onLoginSuccess, onReturnToPractice }) => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const { login } = useAuth();

  useEffect(() => {
    heading.current?.focus();
  }, [isLogin]);

  useEffect(() => {
    if (signedIn) continueButton.current?.focus();
    else if (error || success) feedback.current?.focus();
  }, [error, success, signedIn]);

  useEffect(() => () => request.current?.abort(), []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      const response = await fetch(apiUrl(`/api/auth/${isLogin ? 'login' : 'register'}`), {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': isLogin ? 'application/x-www-form-urlencoded' : 'application/json' },
        body: isLogin
          ? new URLSearchParams({ username: email.trim(), password })
          : JSON.stringify({ email: email.trim(), password }),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(isLogin && response.status === 401
          ? 'Email or password not recognized. Check your details and try again.'
          : !isLogin && response.status === 400
            ? 'This email is already registered. Sign in instead, or use another email.'
            : 'Account service unavailable. Please try again, or continue practicing as a guest.');
        return;
      }
      const data: unknown = await response.json();
      if (controller.signal.aborted) return;
      if (!data || typeof data !== 'object' || !('access_token' in data)
        || typeof data.access_token !== 'string' || !data.access_token.trim()) {
        throw new Error('Invalid account response');
      }
      if (isLogin) {
        login(data.access_token);
        setSignedIn(true);
        setSuccess('Signed in. Future Practice Interviews can be saved to your account.');
      } else {
        setIsLogin(true);
        setSuccess('Account created. Sign in to save future Practice Interviews.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setError('Unable to complete your request. Please try again, or continue practicing as a guest.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setPassword('');
        setLoading(false);
        request.current = null;
      }
    }
  };

  const switchForm = () => {
    setIsLogin(!isLogin);
    setPassword('');
    setError('');
    setSuccess('');
  };

  return (
    <section className="mx-auto w-full max-w-md px-4 py-8 sm:py-12" aria-labelledby="account-heading">
      <div className="surface-elevated rounded-xl p-6 sm:p-8">
        <h1 id="account-heading" ref={heading} tabIndex={-1} className="text-2xl font-semibold">
          {signedIn ? 'You’re signed in' : isLogin ? 'Sign in' : 'Create account'}
        </h1>
        <p className="mt-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Accounts save future practice history. Guest Practice Interviews are not added to an account later.
          You can practice without an account.
        </p>

        <div role="status" aria-atomic="true" aria-hidden={!loading} className="mt-4 text-sm">
          {loading && (isLogin ? 'Signing in…' : 'Creating account…')}
        </div>
        {(error || success) && (
          <div ref={feedback} tabIndex={-1} role={error ? 'alert' : 'status'}
            className="my-4 rounded-lg p-3 text-sm"
            style={{ backgroundColor: error ? 'var(--danger-surface)' : 'var(--success-surface)',
              color: error ? 'var(--danger)' : 'var(--success)' }}>
            {error || success}
          </div>
        )}

        {signedIn ? (
          <button ref={continueButton} className="btn-primary mt-4 w-full" onClick={onLoginSuccess}>
            Continue to Practice
          </button>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" aria-label={isLogin ? 'Sign in' : 'Create account'} aria-busy={loading}>
            <div>
              <label htmlFor="auth-email" className="block mb-2 text-sm font-semibold">Email</label>
              <input id="auth-email" name="email" type="email" autoComplete="username" required
                value={email} onChange={event => setEmail(event.target.value)} readOnly={loading}
                className="w-full rounded-lg px-3 py-3"
                style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }} />
            </div>
            <div>
              <label htmlFor="auth-password" className="block mb-2 text-sm font-semibold">Password</label>
              <input id="auth-password" name="password" type="password" required
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                value={password} onChange={event => setPassword(event.target.value)} readOnly={loading}
                className="w-full rounded-lg px-3 py-3"
                style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }} />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? (isLogin ? 'Signing in…' : 'Creating account…') : (isLogin ? 'Sign in' : 'Create account')}
            </button>
            <button type="button" disabled={loading} onClick={switchForm} className="btn-secondary w-full">
              {isLogin ? 'No account? Sign up' : 'Have an account? Sign in'}
            </button>
          </form>
        )}
        {!signedIn && <button type="button" onClick={onReturnToPractice} className="btn-secondary mt-4 w-full">
          Continue as guest
        </button>}
      </div>
    </section>
  );
};

export default AuthPage;

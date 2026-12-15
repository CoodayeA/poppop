import { useId, useState, type FormEvent } from 'react';
import { loginAccount, registerAccount, type AuthSessionResponse } from '../lib/api';
import { Modal } from './Modals';

export function AuthModal({
  onClose,
  onAuthenticated,
  initialMode = 'login',
  inviterName,
}: {
  onClose: () => void;
  onAuthenticated: (session: AuthSessionResponse) => void;
  initialMode?: 'login' | 'register';
  /** Set when the sheet opens from someone's invite link. */
  inviterName?: string;
}) {
  const titleId = useId();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const session =
        mode === 'login'
          ? await loginAccount({ identifier: identifier.trim(), password })
          : await registerAccount({
              username: username.trim(),
              email: email.trim(),
              displayName: displayName.trim() || undefined,
              password,
            });
      onAuthenticated(session);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal sheet onClose={onClose} labelledBy={titleId}>
      <h2 id={titleId} className="modal-title">
        {mode === 'login' ? 'Welcome back' : inviterName ? `Join ${inviterName} on PopPop` : 'Create your account'}
      </h2>
      <p className="modal-copy">
        {mode === 'login'
          ? 'Sign in to check on your PopPop and your friends.'
          : 'Hatch a PopPop of your own and visit your friends’ PopPops. Free to start.'}
      </p>
      <div className="segmented auth-segmented" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={mode === 'login' ? 'active' : ''}
          onClick={() => {
            setMode('login');
            setError(null);
          }}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={mode === 'register' ? 'active' : ''}
          onClick={() => {
            setMode('register');
            setError(null);
          }}
        >
          Create account
        </button>
      </div>
      <form className="composer" onSubmit={submit}>
        {mode === 'login' ? (
          <label className="field">
            <span className="field-label">Username or email</span>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Your username or email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              required
            />
          </label>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Username</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. sam_rivera"
                pattern={'[a-zA-Z0-9_\\-]{3,24}'}
                title="3 to 24 letters, numbers, - or _"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                required
              />
              <span className="field-hint">Friends add you with this. Letters, numbers, - and _.</span>
            </label>
            <label className="field">
              <span className="field-label">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">
                Your name <span className="optional">optional</span>
              </span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value.slice(0, 32))}
                placeholder="What friends see, like Sam Rivera"
                autoComplete="name"
              />
            </label>
          </>
        )}
        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
          {submitting
            ? mode === 'login'
              ? 'Signing in…'
              : 'Creating your account…'
            : mode === 'login'
              ? 'Sign in'
              : 'Create account'}
        </button>
      </form>
    </Modal>
  );
}

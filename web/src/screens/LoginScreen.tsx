import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle } from 'lucide-react';
import { signIn } from '../api';
import { AppMark } from '../components/AppMark';

type LoginPhase = 'idle' | 'submitting' | 'refused' | 'unavailable' | 'empty';

/**
 * S-005, the only screen without the main navigation.
 *
 * The page has a real `main` landmark so assistive technology always finds the
 * primary content, even before the panel exists. The password lives in this
 * form's state only. The screen never focuses itself; the first Tab reaches the
 * field and the second the button. A refusal returns focus to the field with its
 * content selected, so typing replaces it. An unreachable server is reported
 * under the button and never as a wrong password, and the same button retries
 * with the password still in the field.
 */
export function LoginScreen({
  onSignedIn,
  startUnavailable = false,
}: {
  onSignedIn: () => void;
  /** The session check itself could not reach the server. */
  startUnavailable?: boolean;
}) {
  const [password, setPassword] = useState('');
  const [phase, setPhase] = useState<LoginPhase>(startUnavailable ? 'unavailable' : 'idle');
  const field = useRef<HTMLInputElement>(null);

  const busy = phase === 'submitting';
  const fieldError =
    phase === 'empty'
      ? 'Wpisz hasło.'
      : phase === 'refused'
        ? 'Nieprawidłowe hasło. Spróbuj ponownie.'
        : undefined;

  useEffect(() => {
    if (phase === 'refused') {
      field.current?.focus();
      field.current?.select();
    }
  }, [phase]);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (password.length === 0) {
      setPhase('empty');
      field.current?.focus();
      return;
    }

    setPhase('submitting');
    void (async () => {
      try {
        const outcome = await signIn(password);
        if (outcome === 'ok') {
          onSignedIn();
          return;
        }
        setPhase('refused');
      } catch {
        // A transport failure or a server error is unavailability, never a
        // refused password.
        setPhase('unavailable');
      }
    })();
  };

  return (
    <div className="pm-root">
      <main className="pm-login-page">
        <form
          className="pm-card pm-login-card"
          onSubmit={submit}
          noValidate
          aria-labelledby="login-h"
          aria-busy={busy}
        >
          <div className="pm-login-card__head">
            <AppMark size={48} />
            <h1 id="login-h" className="pm-login-title">
              Project Manager
            </h1>
          </div>

          <div className="pm-field">
            <label htmlFor="password">Hasło</label>
            <input
              ref={field}
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              readOnly={busy}
              aria-invalid={fieldError !== undefined}
              aria-describedby={fieldError === undefined ? undefined : 'password-error'}
              className="pm-input"
              onChange={(event) => {
                setPassword(event.target.value);
                if (phase !== 'idle' && phase !== 'submitting') {
                  setPhase('idle');
                }
              }}
            />
            {fieldError !== undefined && (
              <p id="password-error" role="alert" className="pm-field__error">
                {fieldError}
              </p>
            )}
          </div>

          <button
            type="submit"
            className="pm-btn pm-btn--primary pm-focus pm-press"
            aria-disabled={busy}
          >
            {busy ? 'Logowanie…' : 'Zaloguj się'}
          </button>

          {phase === 'unavailable' && (
            <div role="alert" className="pm-login-unavailable">
              <span className="pm-login-unavailable__icon">
                <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <div className="pm-login-unavailable__body">
                <p className="pm-login-unavailable__title">Aplikacja jest niedostępna</p>
                <p className="pm-login-unavailable__text">
                  {'Sprawdź, czy Project Manager działa, i\u00a0spróbuj ponownie.'}
                </p>
              </div>
            </div>
          )}
        </form>
      </main>
    </div>
  );
}

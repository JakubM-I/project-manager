import { useEffect, useRef, useState, type FormEvent } from 'react';
import { StatePicker, ThemeToggle, IconAlert } from './kit';
import './Login.css';

type View = 'initial' | 'focus-field' | 'focus-button' | 'loading' | 'wrong' | 'unavailable';
const VIEWS: { id: View; label: string }[] = [
  { id: 'initial', label: 'Początkowy' },
  { id: 'focus-field', label: 'Fokus: pole' },
  { id: 'focus-button', label: 'Fokus: przycisk' },
  { id: 'loading', label: 'Logowanie w toku' },
  { id: 'wrong', label: 'Błędne hasło' },
  { id: 'unavailable', label: 'Aplikacja niedostępna' },
];
const SAMPLE = 'haslo-pokazowe';
const filled = (v: View) => v !== 'initial' && v !== 'focus-field';

/* Tylko do przeglądu: adres z #stan=wrong&motyw=dark otwiera wybrany stan i motyw. */
const hash = () => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.slice(1));
const startView = (): View => VIEWS.find(v => v.id === hash().get('stan'))?.id ?? 'initial';

/** Zatwierdzony znak aplikacji, A-001 (docs/project/assets/app-mark.svg). */
const AppMark = () => (
  <svg width="48" height="48" viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="16" fill="#3b5bd6" />
    <g transform="translate(16.25 13.25) scale(1.5)" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" />
    </g>
  </svg>
);

export const Login = () => {
  const [view, setView] = useState<View>(startView);
  const [password, setPassword] = useState(() => (filled(startView()) ? SAMPLE : ''));
  const [empty, setEmpty] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [themed, setThemed] = useState(false);

  /* Szablon MagicPath ustawia motyw przy starcie, więc motyw z adresu wchodzi zaraz po nim. */
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (hash().get('motyw') === 'dark') document.documentElement.classList.add('dark');
      setThemed(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (view === 'focus-field') field.current?.focus();
    if (view === 'focus-button') button.current?.focus();
    if (view === 'wrong') { field.current?.focus(); field.current?.select(); }
  }, [view]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = (v: View) => {
    window.clearTimeout(timer.current);
    setEmpty(false);
    setPassword(filled(v) ? SAMPLE : '');
    setView(v);
  };

  const loading = view === 'loading';
  const fieldError = empty ? 'Wpisz hasło.' : view === 'wrong' ? 'Nieprawidłowe hasło. Spróbuj ponownie.' : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!password) { setView('initial'); setEmpty(true); field.current?.focus(); return; }
    const result: View = view === 'unavailable' ? 'unavailable' : 'wrong';
    setView('loading');
    timer.current = window.setTimeout(() => setView(result), 1200);
  };

  return (
    <div className="pm-root">
      <div className="flex items-start justify-between gap-2 px-4 pt-4 md:px-10 md:pt-6">
        <StatePicker value={view} options={VIEWS} onChange={show} />
        <ThemeToggle key={String(themed)} />
      </div>
      <main className="login-page px-4 pb-12">
        <form className="pm-card mx-auto grid w-full max-w-[380px] gap-5 p-6 md:p-8" onSubmit={submit} noValidate aria-labelledby="login-h" aria-busy={loading}>
          <div className="mb-1 grid gap-4">
            <AppMark />
            <h1 id="login-h" className="text-2xl font-semibold tracking-tight">Project Manager</h1>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="password" className="text-sm font-medium">Hasło</label>
            <input ref={field} id="password" name="password" type="password" autoComplete="current-password" value={password} readOnly={loading}
              onChange={e => { setPassword(e.target.value); setEmpty(false); if (view !== 'initial') setView('initial'); }}
              aria-invalid={!!fieldError} aria-describedby={fieldError ? 'password-error' : undefined}
              className={`pm-input h-11 w-full px-3 text-base md:h-10 md:text-sm ${view === 'focus-field' || view === 'wrong' ? 'login-field-focus' : ''}`} />
            {fieldError && <p id="password-error" role="alert" className="text-[13px]" style={{ color: 'var(--pm-danger)' }}>{fieldError}</p>}
          </div>
          <button ref={button} type="submit" aria-disabled={loading}
            className={`login-primary pm-press pm-focus h-11 w-full rounded-[10px] px-3 text-sm font-medium md:h-10 ${view === 'focus-button' ? 'login-focus' : ''}`}>
            {loading ? 'Logowanie…' : 'Zaloguj się'}
          </button>
          {view === 'unavailable' && (
            <div role="alert" className="flex gap-2.5 rounded-[10px] p-3" style={{ background: 'var(--pm-danger-soft)' }}>
              <span className="mt-0.5 shrink-0" style={{ color: 'var(--pm-danger)' }}><IconAlert size={16} /></span>
              <div className="grid gap-0.5 text-[13px]">
                <p className="font-semibold">Aplikacja jest niedostępna</p>
                <p style={{ color: 'var(--pm-text-2)' }}>{'Sprawdź, czy Project Manager działa, i\u00a0spróbuj ponownie.'}</p>
              </div>
            </div>
          )}
        </form>
      </main>
    </div>
  );
};

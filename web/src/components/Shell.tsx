import { List, LogOut, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { AppMark } from './AppMark';
import { toggleTheme, useTheme } from '../theme';

interface ShellProps {
  children: ReactNode;
  /** Runs the server logout; the panel unlocks only after the server confirms. */
  onSignOut: () => void;
  /** A logout is in flight; a second one is not sent. */
  signingOut: boolean;
  /** The last logout attempt failed and the session is still open. */
  signOutFailed: boolean;
}

/** A-001 at the size the sidebar and the phone top bar use. */
function BrandMark() {
  return (
    <span className="pm-brand__mark" aria-hidden="true">
      <AppMark size={16} />
    </span>
  );
}

function ThemeButton() {
  const theme = useTheme();
  const label = theme === 'dark' ? 'Włącz jasny motyw' : 'Włącz ciemny motyw';
  return (
    <button
      type="button"
      className="pm-btn pm-btn--ghost pm-focus pm-press"
      aria-label={label}
      title={label}
      onClick={toggleTheme}
    >
      {theme === 'dark' ? (
        <Sun size={18} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <Moon size={18} strokeWidth={1.5} aria-hidden="true" />
      )}
    </button>
  );
}

function SignOutButton({ onSignOut, signingOut }: { onSignOut: () => void; signingOut: boolean }) {
  return (
    <button
      type="button"
      className="pm-btn pm-btn--ghost pm-focus pm-press"
      aria-label={signingOut ? 'Wylogowywanie…' : 'Wyloguj się'}
      title="Wyloguj się"
      aria-disabled={signingOut}
      onClick={onSignOut}
    >
      <LogOut size={18} strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
}

const navItemClass = ({ isActive }: { isActive: boolean }): string =>
  `pm-nav__item pm-focus${isActive ? ' pm-nav__item--current' : ''}`;

const tabClass = ({ isActive }: { isActive: boolean }): string =>
  `pm-bottom-nav__item pm-focus${isActive ? ' pm-bottom-nav__item--current' : ''}`;

/**
 * The panel frame: a sidebar with the mark, the available list entry, the theme
 * switch and logout on desktop; a top bar and one bottom tab on the phone.
 *
 * Dashboard joins the navigation in M-003; until then the list is the only
 * destination. The router marks it as the current page, and a card opened from
 * the list keeps that entry marked.
 */
export function Shell({ children, onSignOut, signingOut, signOutFailed }: ShellProps) {
  return (
    <div className="pm-root pm-shell">
      <aside className="pm-sidebar" aria-label="Nawigacja i konto">
        <div className="pm-brand">
          <BrandMark />
          <span>Project Manager</span>
        </div>
        <nav className="pm-nav" aria-label="Nawigacja panelu">
          <NavLink to="/projects" className={navItemClass}>
            <List size={18} strokeWidth={1.5} aria-hidden="true" />
            Wszystkie projekty
          </NavLink>
        </nav>
        <div className="pm-sidebar__footer">
          <ThemeButton />
          <SignOutButton onSignOut={onSignOut} signingOut={signingOut} />
        </div>
      </aside>

      <div className="pm-main-column">
        <header className="pm-topbar">
          <div className="pm-brand">
            <BrandMark />
            <span>Project Manager</span>
          </div>
          <div className="pm-topbar__actions">
            <ThemeButton />
            <SignOutButton onSignOut={onSignOut} signingOut={signingOut} />
          </div>
        </header>

        <main className="pm-content">
          <div className="pm-content__inner">
            {signOutFailed && (
              <div role="alert" className="pm-shell-alert">
                <span>Nie udało się wylogować. Usługa nie potwierdziła zakończenia sesji.</span>
                <button
                  type="button"
                  className="pm-btn pm-btn--secondary pm-focus pm-press"
                  aria-disabled={signingOut}
                  onClick={onSignOut}
                >
                  Spróbuj ponownie
                </button>
              </div>
            )}
            {children}
          </div>
        </main>

        <nav className="pm-bottom-nav" aria-label="Nawigacja panelu (telefon)">
          <NavLink to="/projects" className={tabClass}>
            <List size={20} strokeWidth={1.5} aria-hidden="true" />
            Projekty
          </NavLink>
        </nav>
      </div>
    </div>
  );
}

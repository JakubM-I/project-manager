import { House, List, LogOut, Moon, SquareKanban, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AppMark } from './AppMark';
import { useCardSource, type CardSource } from '../navigation';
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

/** One destination of the main navigation: an address, a label and its icon. */
interface NavItem {
  readonly id: CardSource;
  readonly to: string;
  readonly label: string;
  /** The phone tab, which keeps the short form of the same label. */
  readonly tabLabel: string;
  readonly icon: typeof House;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', to: '/', label: 'Dashboard', tabLabel: 'Dashboard', icon: House },
  { id: 'list', to: '/projects', label: 'Wszystkie projekty', tabLabel: 'Projekty', icon: List },
  { id: 'tasks', to: '/tasks', label: 'Zadania', tabLabel: 'Zadania', icon: SquareKanban },
];

/**
 * Which destination the current address belongs to.
 *
 * A card belongs to the view it was opened from and marks that entry, which is the
 * same source its return link names; a card opened directly, with no recorded
 * source, marks the list, exactly as its return link leads there.
 */
function useCurrentDestination(): NavItem['id'] {
  const location = useLocation();
  const cardSource = useCardSource();
  if (location.pathname === '/') {
    return 'dashboard';
  }
  if (location.pathname === '/projects') {
    return 'list';
  }
  if (location.pathname === '/tasks') {
    return 'tasks';
  }
  return cardSource ?? 'list';
}

const navItemClass = (current: boolean): string =>
  `pm-nav__item pm-focus${current ? ' pm-nav__item--current' : ''}`;

const tabClass = (current: boolean): string =>
  `pm-bottom-nav__item pm-focus${current ? ' pm-bottom-nav__item--current' : ''}`;

/**
 * The panel frame: a sidebar with the mark, the three destinations, the theme switch
 * and logout on desktop; a top bar and the three bottom tabs on the phone.
 *
 * The destinations are the ones S-001, S-002 and S-006 describe. The router does not mark
 * them by itself, because a card's own address matches none of them: the destination is
 * derived from the card's recorded source instead, so the entry that stays marked
 * is the one the card was opened from.
 */
export function Shell({ children, onSignOut, signingOut, signOutFailed }: ShellProps) {
  const current = useCurrentDestination();

  return (
    <div className="pm-root pm-shell">
      <aside className="pm-sidebar" aria-label="Nawigacja i konto">
        <div className="pm-brand">
          <BrandMark />
          <span>Project Manager</span>
        </div>
        <nav className="pm-nav" aria-label="Nawigacja panelu">
          {NAV_ITEMS.map((item) => {
            const active = item.id === current;
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                to={item.to}
                className={navItemClass(active)}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={18} strokeWidth={active ? 2 : 1.5} aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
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
          {NAV_ITEMS.map((item) => {
            const active = item.id === current;
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                to={item.to}
                className={tabClass(active)}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={20} strokeWidth={active ? 2 : 1.5} aria-hidden="true" />
                {item.tabLabel}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

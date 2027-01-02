import { createContext, useContext } from 'react';
import { useLocation } from 'react-router-dom';

/** The address the router currently shows, as one string for a return target. */
export function useCurrentPath(): string {
  const location = useLocation();
  return `${location.pathname}${location.search}${location.hash}`;
}

export interface SessionControls {
  /**
   * A protected call answered `401`: lock the panel and remember the address,
   * so the same card opens after the next successful login.
   */
  requireLogin(returnTo: string): void;
  /** The server confirmed the logout: drop the panel data and show the login. */
  signedOut(): void;
}

export const SessionContext = createContext<SessionControls | null>(null);

export function useSession(): SessionControls {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error('The session context is missing.');
  }
  return value;
}

/**
 * Only panel addresses are worth returning to after a login.
 *
 * The dashboard (`/`), the list, the tasks and any card address are the panel's own views; a
 * refresh or a direct entry into any of them therefore lands on the same view once
 * the owner signs in again.
 */
export function protectedAddress(path: string): string | null {
  const [pathname] = path.split(/[?#]/);
  if (pathname === '/' || pathname === '') {
    return '/';
  }
  return pathname === '/tasks' || pathname === '/projects' || (pathname ?? '').startsWith('/projects/') ? path : null;
}

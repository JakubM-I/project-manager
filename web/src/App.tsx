import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { checkSession, signOut } from './api';
import { Shell } from './components/Shell';
import { DashboardScreen } from './screens/DashboardScreen';
import { ListScreen } from './screens/ListScreen';
import { LoginScreen } from './screens/LoginScreen';
import { ProjectScreen } from './screens/ProjectScreen';
import { TasksScreen } from './screens/TasksScreen';
import { SessionContext, protectedAddress, type SessionControls } from './session';

/** The panel's entry point: the dashboard after login and for any unknown address. */
export const PANEL_ENTRY = '/';

type Gate =
  | { readonly kind: 'checking' }
  | {
      readonly kind: 'anonymous';
      /** The card or list to open after a successful login. */
      readonly returnTo: string | null;
      /** The session check itself could not reach the server. */
      readonly unavailable: boolean;
    }
  | { readonly kind: 'authenticated' };

/**
 * Recognizes the session before any panel data is read and owns the transitions
 * between S-005 and the panel.
 *
 * A protected `401` locks the panel again and remembers the address, so the same
 * card opens after the next login. Logout asks the server first; only a
 * confirmed logout clears the panel, so the login screen never appears while the
 * cookie is still valid. A server that cannot answer the session check shows the
 * approved unavailability state of S-005, never a wrong-password answer.
 */
export function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [gate, setGate] = useState<Gate>({ kind: 'checking' });
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const currentPath = `${location.pathname}${location.search}${location.hash}`;

  const check = useCallback((): void => {
    setGate({ kind: 'checking' });
    void (async () => {
      try {
        const authenticated = await checkSession();
        setGate(
          authenticated
            ? { kind: 'authenticated' }
            : { kind: 'anonymous', returnTo: null, unavailable: false },
        );
      } catch {
        setGate({ kind: 'anonymous', returnTo: null, unavailable: true });
      }
    })();
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  const requireLogin = useCallback((returnTo: string): void => {
    setGate({ kind: 'anonymous', returnTo: protectedAddress(returnTo), unavailable: false });
  }, []);

  const signedOut = useCallback((): void => {
    setGate({ kind: 'anonymous', returnTo: null, unavailable: false });
    navigate(PANEL_ENTRY, { replace: true });
  }, [navigate]);

  const controls = useMemo<SessionControls>(() => ({ requireLogin, signedOut }), [
    requireLogin,
    signedOut,
  ]);

  const handleSignedIn = (): void => {
    const remembered = gate.kind === 'anonymous' ? gate.returnTo : null;
    const target = remembered ?? protectedAddress(currentPath) ?? PANEL_ENTRY;
    setGate({ kind: 'authenticated' });
    if (target !== currentPath) {
      navigate(target, { replace: true });
    }
  };

  const handleSignOut = (): void => {
    if (signingOut) {
      return;
    }
    setSigningOut(true);
    setSignOutFailed(false);
    void (async () => {
      try {
        await signOut();
        setSigningOut(false);
        signedOut();
      } catch {
        // The server did not confirm the logout. Clearing the panel while the
        // cookie is still valid would show a login screen that opens the panel
        // again on refresh, so the panel stays and offers a retry instead.
        setSigningOut(false);
        setSignOutFailed(true);
      }
    })();
  };

  if (gate.kind === 'checking') {
    return (
      <div className="pm-root pm-gate">
        <main className="pm-gate__main">
          <p className="pm-gate__text" role="status">
            Sprawdzanie sesji…
          </p>
        </main>
      </div>
    );
  }

  if (gate.kind === 'anonymous') {
    return <LoginScreen onSignedIn={handleSignedIn} startUnavailable={gate.unavailable} />;
  }

  return (
    <SessionContext.Provider value={controls}>
      <Shell
        onSignOut={handleSignOut}
        signingOut={signingOut}
        signOutFailed={signOutFailed}
      >
        <Routes>
          <Route path="/" element={<DashboardScreen />} />
          <Route path="/projects" element={<ListScreen />} />
          <Route path="/projects/:projectId" element={<ProjectScreen />} />
          <Route path="/tasks" element={<TasksScreen />} />
          <Route path="*" element={<Navigate to={PANEL_ENTRY} replace />} />
        </Routes>
      </Shell>
    </SessionContext.Provider>
  );
}

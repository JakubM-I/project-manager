import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { isUnauthorized, listProjects, type ProjectView } from '../api';
import { AddProjectForm } from '../components/AddProjectForm';
import { Notice } from '../components/Notice';
import { OwnerTag } from '../components/OwnerTag';
import { StatusBadge } from '../components/StatusBadge';
import { formatCreatedAt } from '../format';
import { useCurrentPath, useSession } from '../session';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly projects: readonly ProjectView[] }
  | { readonly kind: 'error' };

function ListSkeleton() {
  return (
    <div className="pm-card pm-list" aria-hidden="true">
      {[0, 1, 2].map((row) => (
        <div key={row} className="pm-list__skeleton">
          <span className="pm-skeleton" style={{ width: '45%', height: 14 }} />
          <span className="pm-skeleton" style={{ width: '70%', height: 11 }} />
        </div>
      ))}
    </div>
  );
}

/**
 * S-002 as the panel entry point: every project the API returns with its status
 * and the information this milestone actually stores, plus the add form above
 * the list.
 *
 * Search, the status filter and the dashboard arrive in M-003. Steps and later
 * changes have no records yet, so those columns show the approved empty wording
 * ("Brak kroku", "Brak kroków"); the last change of a project that was only
 * created is its creation, which is what the last column shows. A missing date
 * or author stays missing instead of being invented.
 */
export function ListScreen() {
  const navigate = useNavigate();
  const session = useSession();
  const returnTo = useCurrentPath();
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [adding, setAdding] = useState(false);

  const load = useCallback((): void => {
    setState({ kind: 'loading' });
    void (async () => {
      try {
        const projects = await listProjects();
        setState({ kind: 'ready', projects });
      } catch (error) {
        if (isUnauthorized(error)) {
          session.requireLogin(returnTo);
          return;
        }
        setState({ kind: 'error' });
      }
    })();
  }, [returnTo, session]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="pm-page-header">
        <div>
          <h1 className="pm-page-title">Wszystkie projekty</h1>
          <p className="pm-page-subtitle">Wszystkie projekty w jednym miejscu</p>
        </div>
        {!adding && (
          <button
            type="button"
            className="pm-btn pm-btn--primary pm-focus pm-press"
            aria-label="Dodaj projekt"
            onClick={() => setAdding(true)}
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            <span className="pm-add-label">Dodaj projekt</span>
          </button>
        )}
      </div>

      {adding && (
        <AddProjectForm
          onCancel={() => setAdding(false)}
          onCreated={(project) => navigate(`/projects/${encodeURIComponent(project.id)}`)}
        />
      )}

      {state.kind === 'loading' && (
        <>
          <p className="pm-sr-only" role="status">
            Wczytywanie projektów…
          </p>
          <ListSkeleton />
        </>
      )}

      {state.kind === 'error' && (
        <Notice
          tone="error"
          title="Nie udało się wczytać listy projektów"
          action={
            <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={load}>
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Spróbuj ponownie
            </button>
          }
        >
          Brak połączenia z usługą. To nie znaczy, że rejestr jest pusty.
        </Notice>
      )}

      {state.kind === 'ready' && state.projects.length === 0 && (
        <Notice
          tone="empty"
          title="Nie masz jeszcze projektów"
          action={
            <button
              type="button"
              className="pm-btn pm-btn--primary pm-focus pm-press"
              onClick={() => setAdding(true)}
            >
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
              Dodaj projekt
            </button>
          }
        >
          Zacznij od nazwy pomysłu albo poproś agenta o dodanie prowadzonego projektu.
        </Notice>
      )}

      {state.kind === 'ready' && state.projects.length > 0 && (
        <div className="pm-card pm-list">
          <div className="pm-list__head" aria-hidden="true">
            <span>Projekt</span>
            <span>Status</span>
            <span className="pm-list__next-cell">Następny krok</span>
            <span className="pm-list__steps-cell">Kroki</span>
            <span>Ostatnia zmiana</span>
          </div>
          <ul>
            {state.projects.map((project) => (
              <li key={project.id} className="pm-list__row">
                <Link
                  to={`/projects/${encodeURIComponent(project.id)}`}
                  className="pm-list__link pm-focus"
                >
                  <span style={{ minWidth: 0 }}>
                    <span className="pm-list__title-row">
                      <span className="pm-list__name">{project.name}</span>
                      <span className="pm-status-mobile">
                        <StatusBadge status={project.status} size="sm" />
                      </span>
                    </span>
                    <span
                      className={
                        project.currentState === null
                          ? 'pm-list__snippet pm-list__snippet--empty'
                          : 'pm-list__snippet'
                      }
                    >
                      {project.currentState ?? 'Bez opisu stanu'}
                    </span>
                  </span>
                  <span className="pm-list__status-cell">
                    <StatusBadge status={project.status} size="sm" />
                  </span>
                  <span className="pm-list__next-cell pm-list__cell--muted">
                    <span className="pm-list__cell-label">Następny krok: </span>Brak kroku
                  </span>
                  <span className="pm-list__steps-cell pm-list__cell--muted">
                    <span className="pm-list__cell-label">Kroki: </span>Brak kroków
                  </span>
                  <span className="pm-list__date">
                    {project.createdBy !== null && <OwnerTag compact authorId={project.createdBy} />}
                    <span className="pm-num">
                      {formatCreatedAt(project.createdAt) ?? 'Brak daty utworzenia'}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

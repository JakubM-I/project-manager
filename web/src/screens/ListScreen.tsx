import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isUnauthorized, listProjects, type ProjectSummaryView } from '../api';
import { AddProjectForm } from '../components/AddProjectForm';
import { ChangeAuthorTag } from '../components/ChangeAuthorTag';
import { ListToolbar } from '../components/ListToolbar';
import { Notice } from '../components/Notice';
import { StatusBadge } from '../components/StatusBadge';
import {
  countByStatusFilter,
  statusFilterLabel,
  type StatusFilterValue,
} from '../components/StatusFilter';
import { formatChangeTime, formatRelativeTime } from '../format';
import { nextStepText, progressText } from '../components/stepEditing';
import { cardLinkState, cardPath } from '../navigation';
import { useCurrentPath, useSession } from '../session';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly projects: readonly ProjectSummaryView[] }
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
 * Case-folds both the stored name and the typed fragment with Polish casing, so
 * `Ł`, `Ż` and `Ó` match their own lower-case forms instead of looking like a
 * different letter.
 */
function foldForSearch(value: string): string {
  return value.toLocaleLowerCase('pl');
}

/**
 * The message under "Brak pasujących projektów": it names exactly the criteria
 * in use, so the owner can see which one to relax.
 *
 * The empty-registry notice owns the case with no projects at all, and neutral
 * criteria always keep every row, so at least one criterion is in play here. The
 * last branch is only a safe fallback, phrased without naming a criterion.
 */
function noResultsText(query: string, filter: StatusFilterValue): string {
  const status = filter === 'all' ? null : statusFilterLabel(filter);
  if (query.length === 0) {
    return status === null
      ? 'Żaden projekt nie pasuje do wybranych kryteriów.'
      : `Żaden projekt nie ma wybranego statusu (${status}).`;
  }
  const suffix = status === null ? '' : ` ze statusem ${status}`;
  return `Żaden projekt nie pasuje do „${query}”${suffix}.`;
}

/**
 * The loaded registry with S-002's search and status filter.
 *
 * Both criteria narrow the same in-memory list, so the row order is the order the
 * API returned and no keystroke or status change sends another read. The counts
 * describe the whole registry and therefore never move with the criteria.
 *
 * The last column reads the same projection the dashboard uses: the newest
 * confirmed change with the identity and the time its own record keeps, or an
 * explicit "no change" when the project has none.
 */
function ProjectRegistry({ projects }: { projects: readonly ProjectSummaryView[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilterValue>('all');
  /** Bumped on every clear, so the filter row reveals "Wszystkie" again. */
  const [revealToken, setRevealToken] = useState(0);
  const searchField = useRef<HTMLInputElement>(null);
  const nowMs = Date.now();

  const counts = useMemo(() => countByStatusFilter(projects), [projects]);

  const needle = foldForSearch(query);
  const visible = useMemo(
    () =>
      projects.filter(
        (project) =>
          (filter === 'all' || project.status === filter) &&
          (needle.length === 0 || foldForSearch(project.name).includes(needle)),
      ),
    [projects, filter, needle],
  );

  /**
   * Resets both criteria and puts the owner back in the field that stays on the
   * screen. The token covers the case where "Wszystkie" was already selected but
   * the row had been scrolled by hand: the selected option must be visible even
   * though its value did not change.
   */
  const clearCriteria = (): void => {
    setQuery('');
    setFilter('all');
    setRevealToken((token) => token + 1);
    searchField.current?.focus();
  };

  return (
    <>
      <ListToolbar
        query={query}
        filter={filter}
        counts={counts}
        resultCount={visible.length}
        onQueryChange={setQuery}
        onFilterChange={setFilter}
        revealToken={revealToken}
        inputRef={searchField}
      />

      {visible.length === 0 ? (
        <Notice
          tone="empty"
          title="Brak pasujących projektów"
          action={
            <button
              type="button"
              className="pm-btn pm-btn--secondary pm-focus pm-press"
              onClick={clearCriteria}
            >
              Wyczyść wyszukiwanie i filtr
            </button>
          }
        >
          {noResultsText(query, filter)}
        </Notice>
      ) : (
        <div className="pm-card pm-list">
          <div className="pm-list__head" aria-hidden="true">
            <span>Projekt</span>
            <span>Status</span>
            <span className="pm-list__next-cell">Następny krok</span>
            <span className="pm-list__steps-cell">Kroki</span>
            <span>Ostatnia zmiana</span>
          </div>
          <ul>
            {visible.map((project) => (
              <li key={project.id} className="pm-list__row">
                <Link
                  to={cardPath(project.id)}
                  state={cardLinkState('list')}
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
                  <span
                    className={
                      project.steps.nextStep === null
                        ? 'pm-list__next-cell pm-list__cell--muted'
                        : 'pm-list__next-cell'
                    }
                  >
                    <span className="pm-list__cell-label">Następny krok: </span>
                    {nextStepText(project.steps.nextStep, project.steps.total)}
                  </span>
                  <span
                    className={
                      project.steps.total === 0
                        ? 'pm-list__steps-cell pm-list__cell--muted'
                        : 'pm-list__steps-cell'
                    }
                  >
                    <span className="pm-list__cell-label">Kroki: </span>
                    <span className="pm-num">
                      {progressText(project.steps.total, project.steps.done)}
                    </span>
                    {project.steps.total > 0 && (
                      <span className="pm-list__progress" aria-hidden="true">
                        <span
                          className="pm-list__progress-fill"
                          style={{ width: `${(project.steps.done / project.steps.total) * 100}%` }}
                        />
                      </span>
                    )}
                  </span>
                  <span className="pm-list__date">
                    {project.lastChange === null ? (
                      <span>Brak zmiany</span>
                    ) : (
                      <>
                        <ChangeAuthorTag author={project.lastChange.author} compact />
                        <time
                          className="pm-num"
                          dateTime={project.lastChange.at}
                          title={formatChangeTime(project.lastChange.at) ?? undefined}
                        >
                          {formatRelativeTime(project.lastChange.at, nowMs) ?? 'Brak daty zmiany'}
                        </time>
                      </>
                    )}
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

/**
 * S-002: every project the API returns with its status, the next step, the
 * progress and the newest confirmed change, plus the add form above the list.
 *
 * Search and the status filter work on that same loaded registry. The dashboard is
 * S-001 and is the panel's entry point; this list stays a separate view reached by
 * the navigation, the dashboard links and the direct address. The next-step and
 * progress columns use the step summary the list response carries, which the server
 * derives with the same rule the card uses, so a row and the card it opens never
 * disagree; a project with no steps shows the approved "Brak kroku" / "Brak kroków"
 * wording. The last column reads the same projection the dashboard shows, so a row
 * and its activity entry name the same author and time; a project whose stored
 * records carry no date answers "Brak zmiany" instead of an invented time.
 *
 * The dashboard's "Dodaj projekt" and "Dodaj pierwszy projekt" ask for this screen
 * with `openAdd` in the navigation state, which opens the same form here once and
 * then clears the state, so a refresh never reopens a form the owner dismissed.
 */
export function ListScreen() {
  const navigate = useNavigate();
  const session = useSession();
  const returnTo = useCurrentPath();
  const location = useLocation();
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [adding, setAdding] = useState(false);

  // A request from the dashboard opens the approved form here, once.
  useEffect(() => {
    const request: unknown = location.state;
    if (typeof request === 'object' && request !== null && 'openAdd' in request) {
      setAdding(true);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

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
          <p className="pm-page-subtitle">Wyszukaj projekt po nazwie lub statusie</p>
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
          onCreated={(project) =>
            navigate(cardPath(project.id), { state: cardLinkState('list') })
          }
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
        <ProjectRegistry projects={state.projects} />
      )}
    </>
  );
}

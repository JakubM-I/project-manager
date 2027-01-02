import { useCallback, useEffect, useId, useState } from 'react';
import { Check, Plus, RefreshCw } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { getDashboard, isUnauthorized, type ProjectDashboardView, type ProjectSummaryView } from '../api';
import { ChangeAuthorTag } from '../components/ChangeAuthorTag';
import { ChangeMeta, changeTitle } from '../components/ChangeMeta';
import { changeText } from '../components/changeText';
import { EmptyRegistry } from '../components/EmptyRegistry';
import { Notice } from '../components/Notice';
import { StatusBadge } from '../components/StatusBadge';
import { nextStepText, progressText } from '../components/stepEditing';
import { stateSummary } from '../components/text';
import { formatChangeTime, formatRelativeTime } from '../format';
import { cardLinkState, cardPath } from '../navigation';
import { useCurrentPath, useSession } from '../session';

type DashboardState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly dashboard: ProjectDashboardView }
  | { readonly kind: 'error' };

function DashboardSkeleton() {
  return (
    <div className="pm-dashboard" aria-hidden="true">
      <div>
        <span className="pm-skeleton" style={{ display: 'block', width: 160, height: 12, marginBottom: 12 }} />
        <div className="pm-dash-cards">
          {[0, 1].map((card) => (
            <div key={card} className="pm-card pm-dash-project">
              <span className="pm-skeleton" style={{ display: 'block', width: '60%', height: 16 }} />
              <span style={{ display: 'grid', gap: 8 }}>
                <span className="pm-skeleton" style={{ width: '90%', height: 12 }} />
                <span className="pm-skeleton" style={{ width: '75%', height: 12 }} />
              </span>
              <span className="pm-skeleton" style={{ display: 'block', width: '100%', height: 58 }} />
              <span className="pm-skeleton" style={{ display: 'block', width: '100%', height: 12 }} />
            </div>
          ))}
        </div>
      </div>
      <div>
        <span className="pm-skeleton" style={{ display: 'block', width: 140, height: 12, marginBottom: 12 }} />
        <div className="pm-card">
          {[0, 1, 2].map((row) => (
            <div key={row} className="pm-activity__skeleton">
              <span className="pm-skeleton" style={{ width: 20, height: 20, borderRadius: 999 }} />
              <span style={{ display: 'grid', gap: 6, flex: 1 }}>
                <span className="pm-skeleton" style={{ width: '45%', height: 12 }} />
                <span className="pm-skeleton" style={{ width: '80%', height: 11 }} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One card of "W realizacji": the project name is the link and covers the card. */
function ActiveProjectCard({ project, nowMs }: { project: ProjectSummaryView; nowMs: number }) {
  const id = useId();
  const { steps } = project;
  const state = stateSummary(project.currentState);
  const next = nextStepText(steps.nextStep, steps.total);
  return (
    <div
      className="pm-card pm-card--interactive pm-dash-project"
      title={changeTitle(project.lastChange)}
    >
      <h3 className="pm-dash-project__name">
        <Link
          to={cardPath(project.id)}
          state={cardLinkState('dashboard')}
          className="pm-cover-link"
          aria-describedby={`${id}-next ${id}-steps ${id}-change`}
        >
          {project.name}
        </Link>
      </h3>
      <p
        className={
          state === null
            ? 'pm-dash-project__state pm-dash-project__state--empty'
            : 'pm-dash-project__state'
        }
      >
        {state ?? 'Bez opisu bieżącego stanu'}
      </p>
      {steps.nextStep !== null ? (
        <div id={`${id}-next`} className="pm-next-step">
          <p className="pm-next-step__label">Następny krok</p>
          <p className="pm-next-step__text">{next}</p>
        </div>
      ) : (
        <p
          id={`${id}-next`}
          className={steps.total > 0 ? 'pm-next-step pm-next-step--done' : 'pm-next-step pm-next-step--none'}
        >
          {steps.total > 0 && <Check size={16} strokeWidth={2} aria-hidden="true" />}
          {next}
        </p>
      )}
      <div className="pm-dash-project__footer">
        <span id={`${id}-steps`} className="pm-progress">
          {steps.total === 0 ? (
            progressText(steps.total, steps.done)
          ) : (
            <>
              <span className="pm-progress__track" aria-hidden="true">
                <span
                  className="pm-progress__fill"
                  style={{ width: `${(steps.done / steps.total) * 100}%` }}
                />
              </span>
              <span className="pm-num">
                <span className="pm-sr-only">Kroki: </span>
                {progressText(steps.total, steps.done)}
              </span>
            </>
          )}
        </span>
        <ChangeMeta id={`${id}-change`} change={project.lastChange} nowMs={nowMs} showName />
      </div>
    </div>
  );
}

/** The activity list: the newest confirmed change of up to five projects. */
function ActivityList({ dashboard, nowMs }: { dashboard: ProjectDashboardView; nowMs: number }) {
  if (dashboard.activity.length === 0) {
    return <Notice tone="empty" title="Brak aktywności" />;
  }
  return (
    <ol className="pm-card pm-activity">
      {dashboard.activity.map((item) => {
        const time = formatRelativeTime(item.change.at, nowMs);
        return (
          <li key={item.projectId} className="pm-activity__item">
            <Link
              to={cardPath(item.projectId)}
              state={cardLinkState('dashboard')}
              className="pm-activity__link pm-focus"
            >
              <span className="pm-activity__author">
                <ChangeAuthorTag author={item.change.author} compact />
              </span>
              <span className="pm-activity__body">
                <span className="pm-activity__top">
                  <span className="pm-activity__name">{item.projectName}</span>
                  {time !== null && (
                    <time
                      className="pm-activity__time pm-num"
                      dateTime={item.change.at}
                      title={formatChangeTime(item.change.at) ?? undefined}
                    >
                      {time}
                    </time>
                  )}
                </span>
                <span className="pm-activity__what">{changeText(item.change)}</span>
                {item.projectStatus !== 'active' && (
                  <span className="pm-activity__status">
                    <StatusBadge status={item.projectStatus} size="sm" />
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * S-001, the panel's entry point.
 *
 * The dashboard reads one protected projection: the registry size, the active
 * projects with the author and time of their newest confirmed change, and the
 * activity list. Cards open their project, the active section leads to the list, and
 * "Dodaj projekt" opens the existing form on S-002 rather than a second copy of it.
 * Every state the screen distinguishes — loading, read failure with retry, empty
 * registry, nothing active, no activity — has its own answer, so an empty section
 * never looks like a failure and a failure never looks empty.
 */
export function DashboardScreen() {
  const navigate = useNavigate();
  const session = useSession();
  const returnTo = useCurrentPath();
  const [state, setState] = useState<DashboardState>({ kind: 'loading' });

  const load = useCallback((): void => {
    setState({ kind: 'loading' });
    void (async () => {
      try {
        const dashboard = await getDashboard();
        setState({ kind: 'ready', dashboard });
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

  // The approved form lives on S-002, so the dashboard asks for it there instead
  // of carrying a second copy of the same fields and the same command handling.
  const openAddForm = (): void => {
    navigate('/projects', { state: { openAdd: true } });
  };

  const nowMs = Date.now();
  const registryEmpty = state.kind === 'ready' && state.dashboard.registryCount === 0;

  return (
    <>
      <div className="pm-page-header">
        <div>
          <h1 className="pm-page-title">Dashboard</h1>
          <p className="pm-page-subtitle">Projekty w toku i ostatnie zmiany</p>
        </div>
        {!registryEmpty && (
          <button
            type="button"
            className="pm-btn pm-btn--primary pm-focus pm-press"
            aria-label="Dodaj projekt"
            onClick={openAddForm}
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            <span className="pm-add-label">Dodaj projekt</span>
          </button>
        )}
      </div>

      {state.kind === 'loading' && (
        <>
          <p className="pm-sr-only" role="status">
            Wczytywanie dashboardu…
          </p>
          <DashboardSkeleton />
        </>
      )}

      {state.kind === 'error' && (
        <Notice
          tone="error"
          title="Nie udało się wczytać projektów"
          action={
            <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={load}>
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Spróbuj ponownie
            </button>
          }
        >
          Usługa nie odpowiada. Twoje projekty nie zostały usunięte – spróbuj ponownie za chwilę.
        </Notice>
      )}

      {registryEmpty && <EmptyRegistry onAdd={openAddForm} />}

      {state.kind === 'ready' && state.dashboard.registryCount > 0 && (
        <div className="pm-dashboard">
          <section aria-labelledby="active-h">
            <div className="pm-section-head">
              <h2 id="active-h" className="pm-section-head__title">
                W realizacji{' '}
                <span className="pm-section-head__count pm-num">{state.dashboard.active.length}</span>
              </h2>
              <Link to="/projects" className="pm-section-head__link pm-focus">
                Wszystkie projekty
              </Link>
            </div>
            {state.dashboard.active.length === 0 ? (
              <Notice tone="empty" title="Żaden projekt nie jest w realizacji">
                Wstrzymane i planowane projekty znajdziesz na liście wszystkich projektów.
              </Notice>
            ) : (
              <div className="pm-dash-cards">
                {state.dashboard.active.map((project) => (
                  <ActiveProjectCard key={project.id} project={project} nowMs={nowMs} />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="activity-h">
            <div className="pm-section-head">
              <h2 id="activity-h" className="pm-section-head__title">
                Ostatnia aktywność
              </h2>
            </div>
            <ActivityList dashboard={state.dashboard} nowMs={nowMs} />
          </section>
        </div>
      )}
    </>
  );
}

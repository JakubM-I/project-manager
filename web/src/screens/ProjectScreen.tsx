import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, Check, ChevronLeft, Copy, GitBranch, RefreshCw } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getProjectCard, initialCurrentStateMeta, initialDetailsMeta, isUnauthorized, type ProjectCardView } from '../api';
import { DetailsPanel, PlanSection, ProjectTitle, StatePanel, StatusMenu } from '../components/CardField';
import { DescriptionPanel } from '../components/DescriptionPanel';
import { HistoryFailureBanner, HistorySection } from '../components/HistorySection';
import { Notice } from '../components/Notice';
import { StoredAuthorTag } from '../components/StoredAuthorTag';
import { StepList } from '../components/StepList';
import { isCardOpeningCurrent } from '../components/cardOpening';
import { useCardEditing } from '../components/useCardEditing';
import { useHistoryEditing } from '../components/useHistoryEditing';
import { useStepEditing } from '../components/useStepEditing';
import { formatCardDate, formatUpdatedAt } from '../format';
import { cardLinkState, cardPath, returnTarget, useCardSource } from '../navigation';
import { useCurrentPath, useSession } from '../session';

type CardState =
  | { readonly kind: 'loading'; readonly projectId: string | undefined }
  | { readonly kind: 'ready'; readonly projectId: string; readonly card: ProjectCardView }
  | { readonly kind: 'missing'; readonly projectId: string | undefined }
  | { readonly kind: 'error'; readonly projectId: string };

function SkeletonPanel({ lines }: { lines: number }) {
  return (
    <div className="pm-card pm-panel">
      <span className="pm-skeleton" style={{ display: 'block', width: '30%', height: 11 }} />
      {Array.from({ length: lines }, (_, index) => (
        <span
          key={index}
          className="pm-skeleton"
          style={{ display: 'block', width: index % 2 === 0 ? '92%' : '70%', height: 12, marginTop: 12 }}
        />
      ))}
    </div>
  );
}

/** The approved layout in outline, so the loaded card does not move the page. */
function CardSkeleton() {
  return (
    <div aria-hidden="true">
      <div style={{ display: 'grid', gap: 10, marginBottom: 24 }}>
        <span className="pm-skeleton" style={{ width: '40%', height: 26 }} />
        <span className="pm-skeleton" style={{ width: '25%', height: 12 }} />
      </div>
      <div className="pm-band">
        <SkeletonPanel lines={5} />
        <SkeletonPanel lines={5} />
      </div>
      <div className="pm-tech">
        <SkeletonPanel lines={2} />
      </div>
      <div className="pm-work">
        <SkeletonPanel lines={4} />
        <SkeletonPanel lines={6} />
      </div>
    </div>
  );
}

/**
 * Copies the project id, with the browser clipboard as the only target.
 *
 * The accessible name is built from the visible label, so it always contains the
 * `ID <value>` text the owner sees; the action is spelled out by a hidden span
 * inside the same button. The confirmation is a separate live region, so it
 * never changes the button's own name. A denied permission is not reported as a
 * copy: the owner can still select the id from the text.
 */
function CopyIdButton({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = (): void => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(id);
        setCopied(true);
      } catch {
        setCopied(false);
      }
    })();
  };

  return (
    <span className="pm-id-cluster">
      <button type="button" className="pm-id-button pm-focus" onClick={copy}>
        <span className="pm-id-button__value">ID {id}</span>
        <span className="pm-sr-only">Kopiuj identyfikator projektu</span>
        <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <span className="pm-id-button__confirm" role="status">
        {copied ? (
          <>
            <Check size={13} strokeWidth={2} aria-hidden="true" />
            Skopiowano
          </>
        ) : (
          ''
        )}
      </span>
    </span>
  );
}

/**
 * S-003 in the states this milestone uses: a new project with only a name, a
 * loading card, a read error and an unknown id.
 *
 * The card reads the fields together with their versions, so every editor opens
 * on the version it was shown, and it reads the steps and the history in the same
 * answer, so both sections open without a second call.
 */
export function ProjectScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const session = useSession();
  const returnTo = useCurrentPath();
  const cardSource = useCardSource();
  const back = returnTarget(cardSource);
  const [state, setState] = useState<CardState>({ kind: 'loading', projectId });
  const routeProjectIdRef = useRef(projectId);
  const loadAttemptRef = useRef(0);
  const openingRef = useRef({ projectId, generation: 1 });
  const mountedRef = useRef(true);
  routeProjectIdRef.current = projectId;
  if (openingRef.current.projectId !== projectId) {
    openingRef.current = {
      projectId,
      generation: openingRef.current.generation + 1,
    };
  }
  const openingGeneration = openingRef.current.generation;

  const stillThisLoad = useCallback(
    (attempt: number, requestedId: string, generation: number, initiatingPathname: string): boolean =>
      isCardOpeningCurrent({
        openingActive:
          mountedRef.current &&
          routeProjectIdRef.current === requestedId &&
          openingRef.current.generation === generation &&
          openingRef.current.projectId === requestedId,
        attemptCurrent: loadAttemptRef.current === attempt,
        initiatingPathname,
      }),
    [],
  );

  const load = useCallback((): void => {
    const requestedId = projectId;
    const generation = openingRef.current.generation;
    const initiatingPathname = location.pathname;
    const attempt = loadAttemptRef.current + 1;
    loadAttemptRef.current = attempt;
    if (requestedId === undefined) {
      setState({ kind: 'missing', projectId: undefined });
      return;
    }
    setState({ kind: 'loading', projectId: requestedId });
    void (async () => {
      try {
        const card = await getProjectCard(requestedId);
        if (!stillThisLoad(attempt, requestedId, generation, initiatingPathname)) {
          return;
        }
        if (card === null) {
          setState({ kind: 'missing', projectId: requestedId });
          return;
        }
        if (card.id !== requestedId) {
          setState({ kind: 'error', projectId: requestedId });
          return;
        }
        setState({ kind: 'ready', projectId: requestedId, card });
      } catch (error) {
        if (!stillThisLoad(attempt, requestedId, generation, initiatingPathname)) {
          return;
        }
        if (isUnauthorized(error)) {
          session.requireLogin(returnTo);
          return;
        }
        setState({ kind: 'error', projectId: requestedId });
      }
    })();
  }, [location.pathname, projectId, returnTo, session, stillThisLoad]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadAttemptRef.current += 1;
      openingRef.current = {
        projectId: openingRef.current.projectId,
        generation: openingRef.current.generation + 1,
      };
    };
  }, []);

  useEffect(() => {
    load();
    return () => {
      loadAttemptRef.current += 1;
    };
  }, [load]);

  // The route id is the open card. A previous project's ready, missing or error
  // state must not remain visible under the new address while the next read runs.
  const view: CardState =
    projectId === undefined
      ? { kind: 'missing', projectId: undefined }
      : state.projectId !== projectId || (state.kind === 'ready' && state.card.id !== projectId)
        ? { kind: 'loading', projectId }
        : state;

  return (
    <>
      <Link to={back.to} className="pm-back-link pm-focus">
        <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        {back.label}
      </Link>

      {view.kind === 'loading' && (
        <>
          <p className="pm-sr-only" role="status">
            Wczytywanie karty projektu…
          </p>
          <CardSkeleton />
        </>
      )}

      {view.kind === 'error' && (
        <Notice
          tone="error"
          title="Nie udało się wczytać karty projektu"
          action={
            <button type="button" className="pm-btn pm-btn--secondary pm-focus pm-press" onClick={load}>
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Spróbuj ponownie
            </button>
          }
        >
          Karta nie została usunięta. Spróbuj ponownie za chwilę.
        </Notice>
      )}

      {view.kind === 'missing' && (
        <Notice
          tone="empty"
          title="Nie znaleziono projektu"
          action={
            <Link to="/projects" className="pm-btn pm-btn--secondary pm-focus pm-press">
              Wróć do listy
            </Link>
          }
        >
          Ten projekt nie istnieje albo jego ID jest nieprawidłowe.
        </Notice>
      )}

      {view.kind === 'ready' && (
        <ProjectCard
          key={`${projectId}:${openingGeneration}`}
          card={view.card}
          projectId={projectId}
          updateCard={(updater) => {
            const openingProjectId = projectId;
            const initiatingPathname = location.pathname;
            setState((current) => {
              if (
                !isCardOpeningCurrent({
                  openingActive:
                    mountedRef.current &&
                    openingGeneration === openingRef.current.generation &&
                    openingProjectId === openingRef.current.projectId,
                  attemptCurrent: true,
                  initiatingPathname,
                }) ||
                current.kind !== 'ready' ||
                current.projectId !== openingProjectId ||
                current.card.id !== openingProjectId
              ) {
                return current;
              }
              const next = updater(current.card);
              if (openingProjectId === undefined || next.id !== openingProjectId) {
                return current;
              }
              return { kind: 'ready', projectId: openingProjectId, card: next };
            });
          }}
        />
      )}
    </>
  );
}

function ProjectCard({
  card,
  projectId,
  updateCard,
}: {
  card: ProjectCardView;
  projectId: string | undefined;
  updateCard: (updater: (current: ProjectCardView) => ProjectCardView) => void;
}) {
  const editing = useCardEditing(card, updateCard, projectId);
  const steps = useStepEditing(card, updateCard, projectId);
  const history = useHistoryEditing(updateCard, projectId);
  const cardSource = useCardSource();
  const createdAt = formatCardDate(card.createdAt);
  const nameChangedAt = formatUpdatedAt(card.versions.name.updatedAt);
  const initialStateMeta = initialCurrentStateMeta(card);
  const currentStateAuthor = initialStateMeta?.updatedBy ?? card.versions.currentState.updatedBy;
  const currentStateAuthorType =
    initialStateMeta?.updatedByType ?? card.versions.currentState.updatedByType;
  const currentStateAuthorName =
    initialStateMeta?.updatedByName ?? card.versions.currentState.updatedByName;
  const currentStateUpdatedAt = initialStateMeta?.updatedAt ?? card.versions.currentState.updatedAt;
  // The same rule for the "Technologie i szczegóły" section: links or technologies an
  // agent supplied at creation are described by the stored creation author and time while the
  // section still sits at version 0.
  const initialLinksMeta = initialDetailsMeta(card);
  const detailsAuthor = initialLinksMeta?.updatedBy ?? card.versions.details.updatedBy;
  const detailsAuthorType = initialLinksMeta?.updatedByType ?? card.versions.details.updatedByType;
  const detailsAuthorName = initialLinksMeta?.updatedByName ?? card.versions.details.updatedByName;
  const detailsUpdatedAt = initialLinksMeta?.updatedAt ?? card.versions.details.updatedAt;

  // A card with neither text has nothing to line up, so its first row stays low.
  const bandEmpty = (card.currentState ?? '') === '' && (card.description ?? '') === '';

  return (
    <>
      <header className="pm-detail-header">
        <div className="pm-detail-title-row">
          <ProjectTitle controller={editing.fields.name} name={card.name} />
          <StatusMenu card={card} status={editing.status} />
        </div>
        <div className="pm-detail-meta">
          <CopyIdButton id={card.id} />
          {card.source !== undefined && card.source !== null && (
            <Link
              to={cardPath(card.source.id)}
              state={cardSource === null ? undefined : cardLinkState(cardSource)}
              className="pm-source-link pm-focus"
            >
              <GitBranch size={13} strokeWidth={1.5} aria-hidden="true" />
              Na podstawie: {card.source.name}
            </Link>
          )}
          {createdAt !== null && (
            <span className="pm-detail-created">
              Utworzony <time dateTime={card.createdAt ?? undefined}>{createdAt}</time>
            </span>
          )}
          {card.createdBy !== null && (
            <span className="pm-detail-created">
              <StoredAuthorTag
                id={card.createdBy}
                type={card.createdByType}
                name={card.createdByName}
              />
            </span>
          )}
          {nameChangedAt !== null && (
            <span className="pm-detail-created">
              Nazwa zmieniona{' '}
              <time dateTime={card.versions.name.updatedAt ?? undefined}>{nameChangedAt}</time>
              {card.versions.name.updatedBy !== null && (
                <StoredAuthorTag
                  compact
                  id={card.versions.name.updatedBy}
                  type={card.versions.name.updatedByType}
                  name={card.versions.name.updatedByName}
                />
              )}
            </span>
          )}
        </div>
      </header>

      {/* Every save, rejection and conflict is announced from one live region. A
          step or history command announces from its own region, so both messages
          are read without either one being repeated when the other changes. */}
      <p className="pm-sr-only" role="status" aria-live="polite">
        {editing.announcement}
      </p>
      <p className="pm-sr-only" role="status" aria-live="polite">
        {steps.announcement}
      </p>
      <p className="pm-sr-only" role="status" aria-live="polite">
        {history.announcement}
      </p>

      {editing.saveFailure !== null && (
        <div role="alert" className="pm-save-banner">
          <span className="pm-save-banner__icon">
            <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="pm-save-banner__text">
            <strong>Nie potwierdzono zapisu.</strong> Zmiana czeka na ponowienie — nic nie zostało
            nadpisane, a wpisana treść jest zachowana.
          </span>
          {editing.saveFailure.retryable && (
            <button
              type="button"
              className="pm-btn pm-btn--primary pm-focus pm-press"
              onClick={editing.retrySaveFailure}
            >
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Ponów
            </button>
          )}
          <button
            type="button"
            className="pm-btn pm-btn--ghost pm-focus pm-press"
            onClick={editing.dismissSaveFailure}
          >
            Ukryj
          </button>
        </div>
      )}

      {steps.failure !== null && (
        <div role="alert" className="pm-save-banner">
          <span className="pm-save-banner__icon">
            <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="pm-save-banner__text">
            <strong>{steps.failure.message}</strong> Zmiana czeka na ponowienie — nic nie zostało
            nadpisane.
          </span>
          <button
            type="button"
            className="pm-btn pm-btn--primary pm-focus pm-press"
            onClick={steps.retryFailure}
          >
            <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
            Ponów
          </button>
          <button
            type="button"
            className="pm-btn pm-btn--ghost pm-focus pm-press"
            onClick={steps.dismissFailure}
          >
            Ukryj
          </button>
        </div>
      )}

      <HistoryFailureBanner editing={history} />

      {card.steps.nextStep !== null && (
        <a
          className="pm-jump pm-focus"
          href="#steps-h"
          onClick={(event) => {
            const checkbox = document.querySelector<HTMLElement>('.pm-step--next [role="checkbox"]');
            if (checkbox !== null) {
              event.preventDefault();
              checkbox.scrollIntoView({ block: 'center' });
              checkbox.focus({ preventScroll: true });
            }
          }}
        >
          <span>Następny:</span>
          <span className="pm-jump__text">{card.steps.nextStep.text}</span>
          <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" />
        </a>
      )}

      <div className={bandEmpty ? 'pm-band pm-band--empty' : 'pm-band'}>
        <StatePanel
          controller={editing.fields.currentState}
          savedValue={card.currentState ?? ''}
          author={currentStateAuthor}
          authorType={currentStateAuthorType}
          authorName={currentStateAuthorName}
          updatedAt={currentStateUpdatedAt}
        />
        <DescriptionPanel
          controller={editing.fields.description}
          savedValue={card.description ?? ''}
          meta={{
            author: card.versions.description.updatedBy,
            authorType: card.versions.description.updatedByType,
            authorName: card.versions.description.updatedByName,
            updatedAt: card.versions.description.updatedAt,
          }}
          announcement={editing.announcement}
        />
      </div>

      <DetailsPanel
        controller={editing.fields.details}
        savedValue={card.details}
        author={detailsAuthor}
        authorType={detailsAuthorType}
        authorName={detailsAuthorName}
        updatedAt={detailsUpdatedAt}
      />

      <div className="pm-work">
        <section aria-labelledby="steps-h">
          <StepList card={card} editing={steps} />
        </section>

        <PlanSection
          controller={editing.fields.plan}
          savedValue={card.plan ?? ''}
          author={card.versions.plan.updatedBy}
          authorType={card.versions.plan.updatedByType}
          authorName={card.versions.plan.updatedByName}
          updatedAt={card.versions.plan.updatedAt}
        />

        <section className="pm-work__history" aria-labelledby="hist-h">
          <HistorySection card={card} editing={history} />
        </section>
      </div>
    </>
  );
}

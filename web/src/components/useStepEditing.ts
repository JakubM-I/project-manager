import { useCallback, useRef, useState } from 'react';
import { useCardOpening } from './cardOpening';
import {
  addStep,
  getProjectCard,
  isUnauthorized,
  saveStepOrder,
  saveStepState,
  saveStepText,
  type ProjectCardView,
  type ProjectStepCommandEffect,
  type ProjectStepView,
  type StepState,
} from '../api';
import { newIdempotencyKey } from '../idempotency';
import { useCurrentPath, useSession } from '../session';
import { mergeCard } from './cardEditing';
import {
  addStepFingerprint,
  applyStepEffect,
  canMove,
  moveStepIds,
  nextStepAnnouncement,
  nextStepChanged,
  normalizeStepText,
  stepTextError,
  stepTextFingerprint,
  type StepCommandKey,
} from './stepEditing';

/**
 * The step interaction model of the card.
 *
 * Every command keeps the key it was sent with while its content and base version
 * stay the same, so a retry after a lost answer repeats the same request instead
 * of appending a second step or toggling twice. A technical failure keeps the
 * pending command for "Ponów"; a stale version is a conflict, which refreshes the
 * steps, names the row or the list, and leaves the next attempt to a deliberate
 * action by the owner.
 */

const ADD_FAILED_MESSAGE = 'Nie dodano kroku. Usługa nie potwierdziła zapisu.';
const ADD_REJECTED_MESSAGE = 'Treść kroku została odrzucona — popraw ją i dodaj ponownie.';
const ADD_KEY_CONFLICT_MESSAGE =
  'To dodanie kroku zostało już użyte z inną treścią. Zmień treść i spróbuj ponownie.';

const TEXT_FAILED_MESSAGE = 'Nie zapisano treści kroku. Usługa nie potwierdziła zapisu.';
const TEXT_REJECTED_MESSAGE = 'Treść kroku została odrzucona — popraw ją i zapisz ponownie.';
const TEXT_KEY_CONFLICT_MESSAGE =
  'To polecenie zostało już użyte z inną treścią. Zmień treść i zapisz ponownie.';

const STATE_FAILED_MESSAGE = 'Nie zmieniono kroku. Usługa nie potwierdziła zapisu.';
const STATE_REJECTED_MESSAGE = 'Nie zmieniono kroku — dane polecenia zostały odrzucone.';
const STATE_KEY_CONFLICT_MESSAGE =
  'To polecenie zostało już użyte dla innego stanu kroku. Odśwież i spróbuj ponownie.';
const STATE_DONE_CONFLICT_MESSAGE =
  'Nie oznaczono kroku: w międzyczasie ktoś go ponownie otworzył lub zmienił. Pokazujemy aktualny stan.';
const STATE_OPEN_CONFLICT_MESSAGE =
  'Nie otwarto kroku: w międzyczasie ktoś go oznaczył jako wykonany lub zmienił. Pokazujemy aktualny stan.';

const ORDER_FAILED_MESSAGE = 'Nie zmieniono kolejności kroków. Usługa nie potwierdziła zapisu.';
const ORDER_KEY_CONFLICT_MESSAGE =
  'To polecenie kolejności zostało już użyte z inną kolejnością. Spróbuj ponownie.';
const ORDER_CONFLICT_MESSAGE =
  'Nie zmieniono kolejności: w międzyczasie kolejność kroków się zmieniła. Pokazujemy aktualną kolejność.';
const ORDER_INVALID_MESSAGE =
  'Kolejność nie została zapisana, bo lista kroków zmieniła się w międzyczasie. Pokazujemy aktualną kolejność.';
const MISSING_MESSAGE = 'Ten projekt lub krok nie istnieje już w rejestrze.';

/** The phase of one open row editor. */
export type StepEditPhase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'failed'; readonly message: string; readonly retryable: boolean }
  | {
      readonly kind: 'conflict';
      readonly server: { readonly text: string; readonly version: number };
    };

/** One row editor: the text, the version it was read from and the key it sent. */
export interface StepEdit {
  readonly stepId: string;
  readonly text: string;
  /** The version the next command presents. */
  readonly baseVersion: number;
  readonly error: string | null;
  readonly phase: StepEditPhase;
  readonly command: StepCommandKey | null;
  /** The previous draft, kept as a reference after "Edytuj na bazie nowszej". */
  readonly reference: string | null;
}

/** A notice shown at one row or above the list. */
export interface StepNotice {
  readonly kind: 'conflict' | 'error';
  readonly message: string;
}

/** One command waiting for a retry, with the key it was sent with. */
type PendingCommand =
  | { readonly kind: 'add'; readonly key: string; readonly text: string }
  | {
      readonly kind: 'text';
      readonly key: string;
      readonly stepId: string;
      readonly text: string;
      readonly baseVersion: number;
    }
  | {
      readonly kind: 'state';
      readonly key: string;
      readonly stepId: string;
      readonly state: StepState;
      readonly baseVersion: number;
    }
  | {
      readonly kind: 'order';
      readonly key: string;
      readonly stepIds: readonly string[];
      readonly baseVersion: number;
    };

/** A command the service did not confirm, with the retry that repeats it. */
export interface StepFailure {
  readonly message: string;
  readonly pending: PendingCommand;
}

export interface StepEditing {
  /** The text of the add field. */
  readonly addText: string;
  readonly addError: string | null;
  readonly adding: boolean;
  addChange(text: string): void;
  addSubmit(): void;

  /** The one open row editor, if any. */
  readonly edit: StepEdit | null;
  beginEdit(step: ProjectStepView): void;
  editChange(text: string): void;
  editCancel(): void;
  editSubmit(): void;
  /** Keeps the server's newer text and closes the comparison. */
  keepServer(): void;
  /** Sends the draft again on the server's newer version with a new key. */
  saveMine(): void;
  /** Continues the editor from the newer text, keeping the draft as reference. */
  editOnNewer(): void;

  /** Whether one step's state command is in flight. */
  isSaving(stepId: string): boolean;
  toggleState(step: ProjectStepView): void;
  /** Completes exactly this step with an explicit `done`, whatever its state. */
  completeStep(step: ProjectStepView): void;

  /** Whether one step may move in one direction; the ends of the list cannot. */
  canMoveStep(stepId: string, delta: -1 | 1): boolean;
  moveStep(stepId: string, delta: -1 | 1): void;
  /** Writes the order produced by dropping one step at a target index. */
  dropStep(stepId: string, targetIndex: number): void;
  /** The order to display: the in-flight request's, or `null` for the card's. */
  readonly displayOrder: readonly string[] | null;

  readonly rowNotices: Readonly<Record<string, StepNotice>>;
  readonly orderNotice: StepNotice | null;
  dismissOrderNotice(): void;

  readonly failure: StepFailure | null;
  retryFailure(): void;
  dismissFailure(): void;

  readonly announcement: string;
}

/**
 * The step state of one card.
 *
 * `updateCard` replaces the loaded card, so a confirmed command refreshes both
 * the steps and the summary the list columns and the resume panel read.
 */
export function useStepEditing(
  card: ProjectCardView,
  updateCard: (updater: (current: ProjectCardView) => ProjectCardView) => void,
  projectId: string | undefined,
): StepEditing {
  const session = useSession();
  const returnTo = useCurrentPath();
  const [addText, setAddText] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addCommand, setAddCommand] = useState<StepCommandKey | null>(null);
  const [edit, setEdit] = useState<StepEdit | null>(null);
  const [savingSteps, setSavingSteps] = useState<readonly string[]>([]);
  const [rowNotices, setRowNotices] = useState<Record<string, StepNotice>>({});
  const [orderNotice, setOrderNotice] = useState<StepNotice | null>(null);
  const [failure, setFailure] = useState<StepFailure | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [displayOrder, setDisplayOrder] = useState<readonly string[] | null>(null);

  /** The newest attempt per target, so a late answer never overwrites a newer one. */
  const attempts = useRef(new Map<string, number>());
  const { stillOpen } = useCardOpening(projectId);

  const announce = useCallback((message: string): void => {
    setAnnouncement(message);
  }, []);

  const lock = useCallback((target: string): number => {
    const next = (attempts.current.get(target) ?? 0) + 1;
    attempts.current.set(target, next);
    return next;
  }, []);

  const stillCurrent = useCallback(
    (target: string, attempt: number): boolean => {
      return stillOpen() && attempts.current.get(target) === attempt;
    },
    [stillOpen],
  );

  const setRowNotice = useCallback((stepId: string, notice: StepNotice | null): void => {
    setRowNotices((current) => {
      const copy = { ...current };
      if (notice === null) {
        delete copy[stepId];
      } else {
        copy[stepId] = notice;
      }
      return copy;
    });
  }, []);

  const markSaving = useCallback((stepId: string, saving: boolean): void => {
    setSavingSteps((current) => {
      if (saving) {
        return current.includes(stepId) ? current : [...current, stepId];
      }
      return current.filter((id) => id !== stepId);
    });
  }, []);

  /**
   * Folds one saved answer in: the command's recorded effect, then the current
   * card the same answer carried.
   *
   * The current card is a fresh read, so it already includes this change and any
   * newer one; the effect is applied afterwards only where it is not older, which
   * keeps a replayed answer from rolling a newer step or order back. No second
   * read is issued: the answer's card is the current projection, and a further
   * read could only arrive out of order.
   */
  const applyAnswer = useCallback(
    (effect: ProjectStepCommandEffect, currentCard: ProjectCardView): void => {
      if (!stillOpen() || (projectId !== undefined && currentCard.id !== projectId)) {
        return;
      }
      updateCard((cardNow) => {
        const withCurrent = mergeCard(cardNow, currentCard);
        return applyStepEffect(withCurrent, effect);
      });
    },
    [projectId, stillOpen, updateCard],
  );

  /** Re-reads the card alone, for a conflict or a rejected order. */
  const refresh = useCallback((): void => {
    if (projectId === undefined) {
      return;
    }
    void (async () => {
      try {
        const fresh = await getProjectCard(projectId);
        if (stillOpen() && fresh !== null) {
          updateCard((cardNow) => mergeCard(cardNow, fresh));
        }
      } catch {
        // The next read or the next action refreshes again.
      }
    })();
  }, [projectId, stillOpen, updateCard]);

  const run = useCallback(
    (pending: PendingCommand, before: ProjectCardView): void => {
      if (projectId === undefined) {
        return;
      }
      const target = attemptTarget(pending);
      const attempt = lock(target);

      switch (pending.kind) {
        case 'add':
          setAdding(true);
          break;
        case 'text':
        case 'state':
          // A new attempt is a deliberate action by the owner: the previous
          // conflict notice no longer describes what is about to happen.
          setRowNotice(pending.stepId, null);
          markSaving(pending.stepId, true);
          break;
        case 'order':
          break;
      }
      if (pending.kind === 'text') {
        setEdit((current) =>
          current !== null && current.stepId === pending.stepId
            ? { ...current, phase: { kind: 'saving' } }
            : current,
        );
      }

      void (async () => {
        try {
          const outcome = await (async () => {
            switch (pending.kind) {
              case 'add':
                return addStep(projectId, pending.text, pending.key);
              case 'text':
                return saveStepText(
                  projectId,
                  pending.stepId,
                  pending.text,
                  pending.baseVersion,
                  pending.key,
                );
              case 'state':
                return saveStepState(
                  projectId,
                  pending.stepId,
                  pending.state,
                  pending.baseVersion,
                  pending.key,
                );
              case 'order':
                return saveStepOrder(projectId, pending.stepIds, pending.baseVersion, pending.key);
            }
          })();

          if (!stillCurrent(target, attempt)) {
            return;
          }
          setAdding(false);
          if (pending.kind === 'text' || pending.kind === 'state') {
            markSaving(pending.stepId, false);
          }

          switch (outcome.result) {
            case 'saved': {
              const nextCard = mergeCard(before, outcome.currentCard);
              applyAnswer(outcome.effect, outcome.currentCard);
              setFailure(null);
              if (pending.kind === 'text' || pending.kind === 'state') {
                setRowNotice(pending.stepId, null);
              }
              if (pending.kind === 'order') {
                setDisplayOrder(null);
                setOrderNotice(null);
                announce(
                  nextStepChanged(before, nextCard)
                    ? `Zapisano kolejność kroków. ${nextStepAnnouncement(nextCard)}`
                    : 'Zapisano kolejność kroków.',
                );
                return;
              }
              if (pending.kind === 'add') {
                setAddText('');
                setAddCommand(null);
                setAddError(null);
                announce(`Dodano krok. ${nextStepAnnouncement(nextCard)}`);
                return;
              }
              setEdit(null);
              if (nextStepChanged(before, nextCard)) {
                announce(`Zapisano. ${nextStepAnnouncement(nextCard)}`);
              } else {
                announce(pending.kind === 'text' ? 'Zapisano treść kroku.' : 'Zapisano stan kroku.');
              }
              return;
            }
            case 'conflict': {
              // A newer state wins over the command; the panel shows it and the
              // next attempt is a new decision by the owner.
              refresh();
              if (outcome.target === 'order') {
                setDisplayOrder(null);
                setOrderNotice({ kind: 'conflict', message: ORDER_CONFLICT_MESSAGE });
                announce('Konflikt kolejności kroków. Pokazujemy aktualną kolejność.');
                return;
              }
              if (pending.kind === 'state') {
                setRowNotice(pending.stepId, {
                  kind: 'conflict',
                  message:
                    pending.state === 'done' ? STATE_DONE_CONFLICT_MESSAGE : STATE_OPEN_CONFLICT_MESSAGE,
                });
                announce('Nie zmieniono stanu kroku. Pokazujemy aktualny stan.');
                return;
              }
              if (pending.kind === 'text' && outcome.current !== null) {
                const server = outcome.current;
                setEdit((current) =>
                  current !== null && current.stepId === pending.stepId
                    ? {
                        ...current,
                        command: null,
                        phase: {
                          kind: 'conflict',
                          server: { text: server.text, version: server.version },
                        },
                      }
                    : current,
                );
                announce('Konflikt zapisu treści kroku. Wybierz, którą wersję zachować.');
              }
              return;
            }
            case 'idempotency-conflict': {
              if (pending.kind === 'add') {
                setAddError(ADD_KEY_CONFLICT_MESSAGE);
                setAddCommand(null);
              } else if (pending.kind === 'text') {
                setEdit((current) =>
                  current !== null
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: TEXT_KEY_CONFLICT_MESSAGE, retryable: false },
                      }
                    : current,
                );
              } else if (pending.kind === 'state') {
                setRowNotice(pending.stepId, { kind: 'error', message: STATE_KEY_CONFLICT_MESSAGE });
              } else {
                setDisplayOrder(null);
                setOrderNotice({ kind: 'error', message: ORDER_KEY_CONFLICT_MESSAGE });
              }
              announce('Nie zapisano zmiany kroku.');
              return;
            }
            case 'invalid-order': {
              refresh();
              setDisplayOrder(null);
              setOrderNotice({ kind: 'conflict', message: ORDER_INVALID_MESSAGE });
              announce('Nie zapisano kolejności kroków.');
              return;
            }
            case 'rejected': {
              if (pending.kind === 'add') {
                setAddError(ADD_REJECTED_MESSAGE);
                setAddCommand(null);
              } else if (pending.kind === 'text') {
                setEdit((current) =>
                  current !== null
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: TEXT_REJECTED_MESSAGE, retryable: false },
                      }
                    : current,
                );
              } else if (pending.kind === 'state') {
                setRowNotice(pending.stepId, { kind: 'error', message: STATE_REJECTED_MESSAGE });
              } else {
                setDisplayOrder(null);
                setOrderNotice({ kind: 'error', message: ORDER_INVALID_MESSAGE });
              }
              announce('Nie zapisano zmiany kroku.');
              return;
            }
            case 'missing': {
              if (pending.kind === 'add') {
                setAddError(MISSING_MESSAGE);
              } else if (pending.kind === 'text') {
                // The draft stays open with the failure, so the text the owner
                // typed is not thrown away by a missing answer.
                setEdit((current) =>
                  current !== null
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: MISSING_MESSAGE, retryable: false },
                      }
                    : current,
                );
              } else if (pending.kind === 'state') {
                setRowNotice(pending.stepId, { kind: 'error', message: MISSING_MESSAGE });
              } else {
                setDisplayOrder(null);
                setOrderNotice({ kind: 'error', message: MISSING_MESSAGE });
              }
              announce('Nie znaleziono projektu lub kroku.');
              return;
            }
            case 'failed':
            default: {
              failWrite(pending, messageFor(pending));
              announce('Nie potwierdzono zapisu zmiany kroku.');
            }
          }
        } catch (error) {
          if (!stillCurrent(target, attempt)) {
            return;
          }
          if (isUnauthorized(error)) {
            session.requireLogin(returnTo);
            return;
          }
          setAdding(false);
          if (pending.kind === 'text' || pending.kind === 'state') {
            markSaving(pending.stepId, false);
          }
          if (pending.kind === 'order') {
            setDisplayOrder(null);
          }
          failWrite(pending, messageFor(pending));
          announce('Nie potwierdzono zapisu zmiany kroku.');
        }
      })();

      /**
       * Records one unconfirmed write in the place the owner is looking and in the
       * banner, keeping the command exactly as it was sent so "Ponów" repeats the
       * same key instead of creating a second effect.
       */
      function failWrite(command: PendingCommand, message: string): void {
        if (command.kind === 'add') {
          setAddError(message);
        } else if (command.kind === 'text') {
          setEdit((current) =>
            current !== null
              ? { ...current, phase: { kind: 'failed', message, retryable: true } }
              : current,
          );
        } else if (command.kind === 'state') {
          setRowNotice(command.stepId, { kind: 'error', message });
        } else {
          setOrderNotice({ kind: 'error', message });
        }
        setFailure({ message, pending: command });
      }
    },
    [
      announce,
      applyAnswer,
      lock,
      markSaving,
      projectId,
      refresh,
      returnTo,
      session,
      setRowNotice,
      stillCurrent,
    ],
  );

  const addChange = useCallback((text: string): void => {
    setAddText(text);
    setAddError(null);
    setAddCommand((current) =>
      current !== null && current.fingerprint === addStepFingerprint(text) ? current : null,
    );
  }, []);

  const addSubmit = useCallback((): void => {
    if (projectId === undefined || adding) {
      return;
    }
    const error = stepTextError(addText);
    if (error !== null) {
      setAddError(error);
      return;
    }
    const fingerprint = addStepFingerprint(addText);
    const command =
      addCommand !== null && addCommand.fingerprint === fingerprint
        ? addCommand
        : { key: newIdempotencyKey(), fingerprint };
    setAddCommand(command);
    setAddError(null);
    run({ kind: 'add', key: command.key, text: normalizeStepText(addText) }, card);
  }, [addCommand, addText, adding, card, projectId, run]);

  const beginEdit = useCallback(
    (step: ProjectStepView): void => {
      setEdit({
        stepId: step.id,
        text: step.text,
        // The version the draft is based on is captured when the editor opens, so
        // a card refresh from another session cannot silently raise it and let the
        // draft overwrite a newer value without a conflict.
        baseVersion: step.version,
        error: null,
        phase: { kind: 'editing' },
        command: null,
        reference: null,
      });
      setRowNotice(step.id, null);
    },
    [setRowNotice],
  );

  const editChange = useCallback((text: string): void => {
    setEdit((current) => {
      if (current === null || current.phase.kind === 'saving') {
        return current;
      }
      return { ...current, text, error: null, command: null };
    });
  }, []);

  const editCancel = useCallback((): void => {
    setEdit((current) => (current === null || current.phase.kind === 'saving' ? current : null));
  }, []);

  const editSubmit = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind === 'saving' || projectId === undefined) {
      return;
    }
    const error = stepTextError(current.text);
    if (error !== null) {
      setEdit({ ...current, error });
      return;
    }
    const baseVersion =
      current.phase.kind === 'conflict' ? current.phase.server.version : current.baseVersion;
    const fingerprint = stepTextFingerprint(current.stepId, current.text, baseVersion);
    const command =
      current.command !== null && current.command.fingerprint === fingerprint
        ? current.command
        : { key: newIdempotencyKey(), fingerprint };
    setEdit({ ...current, error: null, command, phase: { kind: 'saving' } });
    run(
      {
        kind: 'text',
        key: command.key,
        stepId: current.stepId,
        text: normalizeStepText(current.text),
        baseVersion,
      },
      card,
    );
  }, [card, edit, projectId, run]);

  const keepServer = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind !== 'conflict') {
      return;
    }
    lock(`step-text:${current.stepId}`);
    setEdit(null);
    announce('Zachowano nowszą wersję treści kroku.');
    // The conflict answer already refreshed the row; the read confirms it.
    refresh();
  }, [announce, edit, lock, refresh]);

  const saveMine = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind !== 'conflict' || projectId === undefined) {
      return;
    }
    const baseVersion = current.phase.server.version;
    const fingerprint = stepTextFingerprint(current.stepId, current.text, baseVersion);
    const command = { key: newIdempotencyKey(), fingerprint };
    setEdit({ ...current, baseVersion, command, error: null, phase: { kind: 'saving' } });
    run(
      {
        kind: 'text',
        key: command.key,
        stepId: current.stepId,
        text: normalizeStepText(current.text),
        baseVersion,
      },
      card,
    );
  }, [card, edit, projectId, run]);

  const editOnNewer = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind !== 'conflict') {
      return;
    }
    setEdit({
      ...current,
      text: current.phase.server.text,
      // The editor continues from the newer version, so the next save presents it.
      baseVersion: current.phase.server.version,
      reference: current.text,
      command: null,
      error: null,
      phase: { kind: 'editing' },
    });
    setRowNotice(current.stepId, null);
  }, [edit, setRowNotice]);

  const isSaving = useCallback(
    (stepId: string): boolean => savingSteps.includes(stepId),
    [savingSteps],
  );

  const runState = useCallback(
    (step: ProjectStepView, state: StepState): void => {
      if (projectId === undefined || savingSteps.includes(step.id)) {
        return;
      }
      run(
        {
          kind: 'state',
          key: newIdempotencyKey(),
          stepId: step.id,
          state,
          baseVersion: step.version,
        },
        card,
      );
    },
    [card, projectId, run, savingSteps],
  );

  const toggleState = useCallback(
    (step: ProjectStepView): void => {
      runState(step, step.state === 'done' ? 'open' : 'done');
    },
    [runState],
  );

  const completeStep = useCallback(
    (step: ProjectStepView): void => {
      runState(step, 'done');
    },
    [runState],
  );

  const canMoveStep = useCallback(
    (stepId: string, delta: -1 | 1): boolean =>
      canMove(
        card.stepList.map((step) => step.id),
        stepId,
        delta,
      ),
    [card.stepList],
  );

  const commitOrder = useCallback(
    (stepIds: readonly string[]): void => {
      // One order write at a time: a second move while the first is in flight
      // would present a stale order version and turn a legitimate move into a
      // conflict the owner did not cause.
      if (projectId === undefined || displayOrder !== null) {
        return;
      }
      setDisplayOrder(stepIds);
      run(
        { kind: 'order', key: newIdempotencyKey(), stepIds, baseVersion: card.stepOrder.version },
        card,
      );
    },
    [card, displayOrder, projectId, run],
  );

  const moveStep = useCallback(
    (stepId: string, delta: -1 | 1): void => {
      const ids = card.stepList.map((step) => step.id);
      const from = ids.indexOf(stepId);
      if (from < 0) {
        return;
      }
      const next = moveStepIds(ids, stepId, from + delta);
      if (next === ids) {
        return;
      }
      commitOrder(next);
    },
    [card.stepList, commitOrder],
  );

  const dropStep = useCallback(
    (stepId: string, targetIndex: number): void => {
      const ids = card.stepList.map((step) => step.id);
      const next = moveStepIds(ids, stepId, targetIndex);
      if (next === ids) {
        return;
      }
      commitOrder(next);
    },
    [card.stepList, commitOrder],
  );

  const retryFailure = useCallback((): void => {
    const pending = failure?.pending;
    if (pending === undefined) {
      return;
    }
    setFailure(null);
    run(pending, card);
  }, [card, failure, run]);

  return {
    addText,
    addError,
    adding,
    addChange,
    addSubmit,
    edit,
    beginEdit,
    editChange,
    editCancel,
    editSubmit,
    keepServer,
    saveMine,
    editOnNewer,
    isSaving,
    toggleState,
    completeStep,
    canMoveStep,
    moveStep,
    dropStep,
    displayOrder,
    rowNotices,
    orderNotice,
    dismissOrderNotice: () => setOrderNotice(null),
    failure,
    retryFailure,
    dismissFailure: () => setFailure(null),
    announcement,
  };
}

/** The attempt key one command competes on; each step kind is its own target. */
function attemptTarget(pending: PendingCommand): string {
  switch (pending.kind) {
    case 'add':
      return 'add';
    case 'order':
      return 'order';
    case 'text':
      return `step-text:${pending.stepId}`;
    case 'state':
      return `step-state:${pending.stepId}`;
  }
}

/** The failure sentence for one command's technical failure. */
function messageFor(pending: PendingCommand): string {
  switch (pending.kind) {
    case 'add':
      return ADD_FAILED_MESSAGE;
    case 'text':
      return TEXT_FAILED_MESSAGE;
    case 'state':
      return STATE_FAILED_MESSAGE;
    case 'order':
      return ORDER_FAILED_MESSAGE;
  }
}

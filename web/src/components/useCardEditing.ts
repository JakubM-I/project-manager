import { useCallback, useRef, useState } from 'react';
import { useCardOpening } from './cardOpening';
import {
  getProjectCard,
  isUnauthorized,
  saveField,
  type ProjectCardView,
  type ProjectStatus,
} from '../api';
import { newIdempotencyKey } from '../idempotency';
import { useCurrentPath, useSession } from '../session';
import { FIELD_LABELS } from './CardValue';
import {
  apiValueOf,
  applyServerValue,
  commandKeyFor,
  detailsError,
  draftValueFromCard,
  draftValueFromServer,
  mergeCard,
  textFieldError,
  type CommandKey,
  type DetailsDraft,
  type DraftValue,
  type EditableField,
  type FieldDraft,
  type ServerFieldState,
} from './cardEditing';

/** The messages one failed write shows, worded as S-003's error state. */
const FIELD_FAILED_MESSAGE = 'Usługa nie potwierdziła zapisu.';
const FIELD_REJECTED_MESSAGE = 'Dane w polu zostały odrzucone — popraw je i zapisz ponownie.';
const KEY_CONFLICT_MESSAGE =
  'To polecenie zostało już użyte z innymi danymi. Zmień treść i zapisz ponownie.';
const MISSING_MESSAGE = 'Ten projekt nie istnieje już w rejestrze.';

const STATUS_FAILED_MESSAGE = 'Nie zapisano statusu. Usługa nie potwierdziła zapisu.';
const STATUS_KEY_CONFLICT_MESSAGE =
  'Nie zapisano statusu. To polecenie zostało już użyte z innymi danymi. Wybierz status ponownie.';

type Drafts = Partial<Record<EditableField, FieldDraft>>;

/** A status change that is waiting for a retry or was refused as stale. */
interface StatusState {
  readonly phase: 'idle' | 'saving' | 'failed';
  /** The target the failed command was for, so "Ponów" repeats exactly it. */
  readonly pending: {
    readonly status: ProjectStatus;
    readonly baseVersion: number;
    readonly key: string;
  } | null;
  /** The server's newer status after a stale change, shown next to the badge. */
  readonly conflict: ServerFieldState | null;
  /** The message of the last failure; a conflict has its own approved wording. */
  readonly failure: string | null;
}

/** A failed write, with the retry that repeats exactly the same command. */
export interface SaveFailure {
  readonly message: string;
  /** The field whose draft the failure belongs to. */
  readonly field: EditableField | null;
  /** Whether repeating the same command could succeed. */
  readonly retryable: boolean;
}

export interface FieldController {
  readonly field: EditableField;
  readonly draft: FieldDraft | null;
  readonly error: string | null;
  open(): void;
  cancel(): void;
  change(value: DraftValue): void;
  submit(): void;
  retry(): void;
  keepServer(): void;
  saveMine(): void;
  editOnNewer(): void;
}

export interface StatusController {
  readonly saving: boolean;
  readonly pendingStatus: ProjectStatus | null;
  readonly conflict: ServerFieldState | null;
  readonly failure: string | null;
  choose(status: ProjectStatus): void;
  retry(): void;
}

export interface CardEditing {
  readonly fields: Record<EditableField, FieldController>;
  readonly status: StatusController;
  readonly announcement: string;
  /**
   * The last field write the service did not confirm.
   *
   * S-003 puts this above the resume band as a banner with "Ponów", because the
   * editor may already be scrolled away from; the draft itself is kept, so the
   * banner can always say the change is still there.
   */
  readonly saveFailure: SaveFailure | null;
  /** Repeats the failed command with the key it was sent with. */
  retrySaveFailure(): void;
  /** Clears the banner; the draft stays open for a deliberate retry later. */
  dismissSaveFailure(): void;
}

function fingerprintOf(field: EditableField, value: DraftValue, baseVersion: number): string {
  return JSON.stringify([field, apiValueOf(field, value), baseVersion]);
}

/**
 * The editing state of one card.
 *
 * Drafts live beside the loaded card, so a confirmed save can refresh the card —
 * including a value another session wrote — without touching a different field's
 * unsaved draft. Each field keeps the key of the command it last sent: a retry of
 * the same content on the same base version repeats that key, while a changed
 * value, a newer base version or a key refused as reused starts a new command.
 */
export function useCardEditing(
  card: ProjectCardView,
  updateCard: (updater: (current: ProjectCardView) => ProjectCardView) => void,
  projectId: string | undefined,
): CardEditing {
  const session = useSession();
  const returnTo = useCurrentPath();
  const [drafts, setDrafts] = useState<Drafts>({});
  const [errors, setErrors] = useState<Partial<Record<EditableField, string>>>({});
  const [announcement, setAnnouncement] = useState('');
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null);
  const [status, setStatus] = useState<StatusState>({
    phase: 'idle',
    pending: null,
    conflict: null,
    failure: null,
  });
  /** The last value each field was sent with, so a late answer is matched. */
  const attempts = useRef(new Map<EditableField, number>());
  const statusAttempt = useRef(0);
  const { stillOpen } = useCardOpening(projectId);

  const announce = useCallback((message: string): void => {
    setAnnouncement(message);
  }, []);

  const lock = useCallback((field: EditableField): number => {
    const next = (attempts.current.get(field) ?? 0) + 1;
    attempts.current.set(field, next);
    return next;
  }, []);

  const stillCurrent = useCallback(
    (field: EditableField, attempt: number): boolean => {
      return stillOpen() && attempts.current.get(field) === attempt;
    },
    [stillOpen],
  );

  const stillCurrentStatus = useCallback(
    (attempt: number): boolean => stillOpen() && statusAttempt.current === attempt,
    [stillOpen],
  );

  const updateDraft = useCallback(
    (field: EditableField, change: (draft: FieldDraft) => FieldDraft | null): void => {
      setDrafts((current) => {
        const draft = current[field];
        if (draft === undefined) {
          return current;
        }
        const next = change(draft);
        const copy = { ...current };
        if (next === null) {
          delete copy[field];
        } else {
          copy[field] = next;
        }
        return copy;
      });
    },
    [],
  );

  const setFieldError = useCallback((field: EditableField, error: string | null): void => {
    setErrors((current) => {
      const copy = { ...current };
      if (error === null) {
        delete copy[field];
      } else {
        copy[field] = error;
      }
      return copy;
    });
  }, []);

  /**
   * Records one failed write in both places it is shown: inside the editor and,
   * for a failure the service may still accept, in the banner above the resume
   * band. A command the server refused because of its content drops its key, so
   * the next save is a new command instead of a replay.
   */
  const failWrite = useCallback(
    (field: EditableField, message: string, retryable: boolean): void => {
      updateDraft(field, (current) => ({
        ...current,
        command: retryable ? current.command : null,
        phase: { kind: 'failed', message, retryable },
      }));
      setSaveFailure(retryable ? { message, field, retryable } : null);
      announce(`Nie zapisano: ${FIELD_LABELS[field]}.`);
    },
    [announce, updateDraft],
  );

  /**
   * Sends one field command and folds its answer back into the editor.
   *
   * Success replaces the loaded card with the server's fresh read and closes the
   * editor; a stale draft keeps the text and stores the server's newer value for
   * the comparison; a failure keeps the draft and the banner, so "Ponów" repeats
   * the same command under the same key.
   */
  const send = useCallback(
    (field: EditableField, draft: FieldDraft, key: CommandKey): void => {
      if (projectId === undefined) {
        return;
      }
      const attempt = lock(field);
      updateDraft(field, (current) => ({ ...current, phase: { kind: 'saving' }, command: key }));

      void (async () => {
        try {
          const outcome = await saveField(
            projectId,
            field,
            apiValueOf(field, draft.value),
            draft.baseVersion,
            key.key,
          );
          if (!stillCurrent(field, attempt)) {
            return;
          }
          switch (outcome.result) {
            case 'saved':
              // The answer's card is the server's own read; merging by version
              // keeps a newer value already on screen instead of stepping back.
              updateCard((cardNow) => mergeCard(cardNow, outcome.card));
              updateDraft(field, () => null);
              setFieldError(field, null);
              setSaveFailure(null);
              announce(`Zapisano: ${FIELD_LABELS[field]}.`);
              // A confirmed save re-reads the card so a change this session did
              // not make is shown too. The merge keeps every newer version, and
              // drafts live outside the card, so no other draft is cleared.
              void (async () => {
                try {
                  const fresh = await getProjectCard(projectId);
                  if (stillCurrent(field, attempt) && fresh !== null) {
                    updateCard((cardNow) => mergeCard(cardNow, fresh));
                  }
                } catch {
                  // The confirmed value is already on screen; a failed refresh is
                  // not a reason to report the save as lost.
                }
              })();
              return;
            case 'conflict':
              // The card keeps the server's value and version for that field, so
              // cancelling the comparison never leaves an outdated value on screen.
              updateCard((cardNow) =>
                applyServerValue(cardNow, field, outcome.current.value, outcome.current.version),
              );
              updateDraft(field, (current) => ({
                ...current,
                phase: { kind: 'conflict', server: outcome.current },
              }));
              setSaveFailure(null);
              announce(`Konflikt zapisu: ${FIELD_LABELS[field]}. Wybierz, którą wersję zachować.`);
              return;
            case 'idempotency-conflict':
              failWrite(field, KEY_CONFLICT_MESSAGE, false);
              return;
            case 'rejected':
              failWrite(field, FIELD_REJECTED_MESSAGE, false);
              return;
            case 'missing':
              failWrite(field, MISSING_MESSAGE, false);
              return;
            default:
              failWrite(field, FIELD_FAILED_MESSAGE, true);
          }
        } catch (error) {
          if (!stillCurrent(field, attempt)) {
            return;
          }
          if (isUnauthorized(error)) {
            session.requireLogin(returnTo);
            return;
          }
          failWrite(field, FIELD_FAILED_MESSAGE, true);
        }
      })();
    },
    [
      announce,
      failWrite,
      lock,
      projectId,
      returnTo,
      session,
      setFieldError,
      stillCurrent,
      updateCard,
      updateDraft,
    ],
  );

  const controllerFor = useCallback(
    (field: EditableField): FieldController => {
      const draft = drafts[field] ?? null;

      const open = (): void => {
        const next: FieldDraft = {
          value: draftValueFromCard(field, card),
          baseVersion: card.versions[field].version,
          command: null,
          phase: { kind: 'editing' },
          reference: null,
        };
        setDrafts((current) => ({ ...current, [field]: next }));
        setFieldError(field, null);
      };

      const cancel = (): void => {
        const current = drafts[field];
        if (current === undefined || current.phase.kind === 'saving') {
          return;
        }
        lock(field);
        updateDraft(field, () => null);
        setFieldError(field, null);
        setSaveFailure((failure) => (failure?.field === field ? null : failure));
      };

      const change = (value: DraftValue): void => {
        updateDraft(field, (current) => {
          if (current.phase.kind === 'saving') {
            return current;
          }
          // Editing a different value after a conflict starts a new command on
          // the same base the comparison showed, so the key is not reused.
          return { ...current, value, command: null };
        });
        setFieldError(field, null);
        // A changed draft is a different command, so the old banner no longer
        // describes what a retry would send.
        setSaveFailure((failure) => (failure?.field === field ? null : failure));
      };

      const submit = (): void => {
        const current = drafts[field];
        if (current === undefined || current.phase.kind === 'saving') {
          return;
        }
        const error =
          field === 'details'
            ? detailsError(current.value as DetailsDraft)
            : textFieldError(field, current.value as string);
        if (error !== null) {
          setFieldError(field, error);
          return;
        }
        const fingerprint = fingerprintOf(field, current.value, current.baseVersion);
        const key = commandKeyFor(current.command, fingerprint, newIdempotencyKey);
        send(field, current, key);
      };

      const retry = (): void => {
        const current = drafts[field];
        if (current === undefined || current.phase.kind !== 'failed') {
          return;
        }
        const fingerprint = fingerprintOf(field, current.value, current.baseVersion);
        const key = commandKeyFor(current.command, fingerprint, newIdempotencyKey);
        setSaveFailure(null);
        send(field, current, key);
      };

      const keepServer = (): void => {
        const current = drafts[field];
        if (current === undefined || current.phase.kind !== 'conflict') {
          return;
        }
        const server = current.phase.server;
        updateCard((cardNow) => applyServerValue(cardNow, field, server.value, server.version));
        lock(field);
        updateDraft(field, () => null);
        setFieldError(field, null);
        announce(`Zachowano nowszą wersję: ${FIELD_LABELS[field]}.`);
        // The accepted value is already shown from the conflict answer; the read
        // confirms it against a possible third change and refreshes the other
        // versions the card holds, without touching any other open draft.
        void (async () => {
          if (projectId === undefined) {
            return;
          }
          try {
            const fresh = await getProjectCard(projectId);
            if (stillOpen() && fresh !== null) {
              updateCard((cardNow) => mergeCard(cardNow, fresh));
            }
          } catch {
            // The accepted value stays on screen; a failed refresh is not a
            // reason to report the accepted answer as lost.
          }
        })();
      };

      const saveMine = (): void => {
        const current = drafts[field];
        if (current === undefined || current.phase.kind !== 'conflict') {
          return;
        }
        const server = current.phase.server;
        // A new command on the version the comparison showed, with a new key.
        const next: FieldDraft = {
          value: current.value,
          baseVersion: server.version.version,
          command: null,
          phase: { kind: 'editing' },
          reference: null,
        };
        const fingerprint = fingerprintOf(field, next.value, next.baseVersion);
        const key = commandKeyFor(null, fingerprint, newIdempotencyKey);
        updateDraft(field, () => ({ ...next, phase: { kind: 'saving' }, command: key }));
        send(field, next, key);
      };

      const editOnNewer = (): void => {
        const current = drafts[field];
        if (current === undefined || current.phase.kind !== 'conflict') {
          return;
        }
        const server = current.phase.server;
        // The editor continues from the newer text, with the previous draft kept
        // beside it as a reference the owner can retype from.
        const next: FieldDraft = {
          value: draftValueFromServer(field, server.value),
          baseVersion: server.version.version,
          command: null,
          phase: { kind: 'editing' },
          reference: current.value,
        };
        setDrafts((copy) => ({ ...copy, ...{ [field]: next } }));
        setFieldError(field, null);
      };

      return {
        field,
        draft,
        error: errors[field] ?? null,
        open,
        cancel,
        change,
        submit,
        retry,
        keepServer,
        saveMine,
        editOnNewer,
      };
    },
    [
      announce,
      card,
      drafts,
      errors,
      lock,
      projectId,
      send,
      setFieldError,
      stillOpen,
      updateCard,
      updateDraft,
    ],
  );

  const fields = {
    name: controllerFor('name'),
    description: controllerFor('description'),
    currentState: controllerFor('currentState'),
    plan: controllerFor('plan'),
    details: controllerFor('details'),
  } satisfies Record<EditableField, FieldController>;

  const runStatus = (target: ProjectStatus, baseVersion: number, key: string): void => {
    if (projectId === undefined) {
      return;
    }
    const attempt = statusAttempt.current + 1;
    statusAttempt.current = attempt;
    setStatus({
      phase: 'saving',
      pending: { status: target, baseVersion, key },
      conflict: null,
      failure: null,
    });
    void (async () => {
      try {
        const outcome = await saveField(projectId, 'status', target, baseVersion, key);
        if (!stillCurrentStatus(attempt)) {
          return;
        }
        switch (outcome.result) {
          case 'saved':
            updateCard((cardNow) => mergeCard(cardNow, outcome.card));
            setStatus({ phase: 'idle', pending: null, conflict: null, failure: null });
            announce('Zapisano status projektu.');
            // The badge is already the confirmed value; the read brings any other
            // version this session has not seen, and the merge never steps back.
            void (async () => {
              try {
                const fresh = await getProjectCard(projectId);
                if (stillCurrentStatus(attempt) && fresh !== null) {
                  updateCard((cardNow) => mergeCard(cardNow, fresh));
                }
              } catch {
                // The confirmed status stays on screen.
              }
            })();
            return;
          case 'conflict':
            // The badge refreshes to the server's status and the note says so;
            // the owner chooses again instead of the panel repeating the change.
            updateCard((cardNow) =>
              applyServerValue(
                cardNow,
                'status',
                outcome.current.value as ProjectStatus,
                outcome.current.version,
              ),
            );
            setStatus({ phase: 'idle', pending: null, conflict: outcome.current, failure: null });
            announce('Nie zmieniono statusu. Pokazujemy aktualny status.');
            return;
          case 'idempotency-conflict':
            setStatus({
              phase: 'failed',
              pending: null,
              conflict: null,
              failure: STATUS_KEY_CONFLICT_MESSAGE,
            });
            announce('Nie zmieniono statusu.');
            return;
          case 'rejected':
          case 'missing':
          case 'failed':
          default:
            setStatus({
              phase: 'failed',
              pending: { status: target, baseVersion, key },
              conflict: null,
              failure: STATUS_FAILED_MESSAGE,
            });
            announce('Nie zmieniono statusu.');
        }
      } catch (error) {
        if (!stillCurrentStatus(attempt)) {
          return;
        }
        if (isUnauthorized(error)) {
          session.requireLogin(returnTo);
          return;
        }
        setStatus({
          phase: 'failed',
          pending: { status: target, baseVersion, key },
          conflict: null,
          failure: STATUS_FAILED_MESSAGE,
        });
        announce('Nie zmieniono statusu.');
      }
    })();
  };

  const chooseStatus = (target: ProjectStatus): void => {
    if (projectId === undefined || status.phase === 'saving' || target === card.status) {
      return;
    }
    runStatus(target, card.versions.status.version, newIdempotencyKey());
  };

  const statusController: StatusController = {
    saving: status.phase === 'saving',
    pendingStatus: status.pending?.status ?? null,
    conflict: status.conflict,
    failure: status.failure,
    choose: chooseStatus,
    retry: () => {
      const pending = status.pending;
      if (pending === null) {
        return;
      }
      runStatus(pending.status, pending.baseVersion, pending.key);
    },
  };

  const retrySaveFailure = (): void => {
    if (saveFailure === null || saveFailure.field === null) {
      return;
    }
    fields[saveFailure.field].retry();
    setSaveFailure(null);
  };
  return {
    fields,
    status: statusController,
    announcement,
    saveFailure,
    retrySaveFailure,
    dismissSaveFailure: () => setSaveFailure(null),
  };
}

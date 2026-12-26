import { useCallback, useRef, useState } from 'react';
import {
  addHistoryEntry,
  correctHistoryEntry,
  deleteHistoryEntry,
  getProjectCard,
  isUnauthorized,
  type ProjectCardView,
  type ProjectHistoryEntryView,
} from '../api';
import { newIdempotencyKey } from '../idempotency';
import { useCurrentPath, useSession } from '../session';
import { useCardOpening } from './cardOpening';
import { mergeCard } from './cardEditing';
import {
  addHistoryFingerprint,
  applyHistoryEffect,
  historyCorrectionFingerprint,
  historyDeletionFingerprint,
  historyEntryTime,
  historyTextError,
  normalizeHistoryText,
  type HistoryCommandKey,
} from './historyEditing';

/**
 * The history interaction model of the card.
 *
 * Every command keeps the key it was sent with while its content and base version
 * stay the same, so a retry after a lost answer repeats the same request instead
 * of appending a second entry or correcting twice. A technical failure keeps the
 * pending command for "Ponów"; a stale correction is a conflict, which shows the
 * server's entry beside the kept draft and leaves the next attempt to a deliberate
 * action by the owner.
 */

const ADD_FAILED_MESSAGE = 'Nie dodano wpisu. Usługa nie potwierdziła zapisu.';
const ADD_REJECTED_MESSAGE = 'Treść wpisu została odrzucona — popraw ją i dodaj ponownie.';
const ADD_KEY_CONFLICT_MESSAGE =
  'To dodanie wpisu zostało już użyte z inną treścią. Zmień treść i spróbuj ponownie.';

const CORRECT_FAILED_MESSAGE = 'Nie zapisano korekty. Usługa nie potwierdziła zapisu.';
const CORRECT_REJECTED_MESSAGE = 'Treść korekty została odrzucona — popraw ją i zapisz ponownie.';
const CORRECT_KEY_CONFLICT_MESSAGE =
  'To polecenie zostało już użyte z inną treścią. Zmień treść i zapisz ponownie.';
const ENTRY_MISSING_MESSAGE = 'Ten wpis nie istnieje już w historii projektu.';
const MISSING_MESSAGE = 'Ten projekt nie istnieje już w rejestrze.';

const DELETE_FAILED_MESSAGE = 'Nie usunięto wpisu. Usługa nie potwierdziła zapisu.';
const DELETE_REJECTED_MESSAGE = 'Usunięcie wpisu zostało odrzucone. Potwierdź je ponownie.';
const DELETE_KEY_CONFLICT_MESSAGE =
  'To polecenie usunięcia zostało już użyte z inną wersją. Potwierdź usunięcie ponownie.';
const DELETE_CONFLICT_MESSAGE = 'Wpis zmienił się. Usunięcie nie zostało zapisane.';
const DELETE_MISSING_MESSAGE = 'Wpis jest już niedostępny';

/** The phase of one open correction editor. */
export type HistoryEditPhase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'failed'; readonly message: string; readonly retryable: boolean }
  | { readonly kind: 'conflict'; readonly server: ProjectHistoryEntryView };

/** One correction editor: the text, the version it was read from and the key it sent. */
export interface HistoryEdit {
  readonly entryId: string;
  readonly text: string;
  /** The version the next command presents. */
  readonly baseVersion: number;
  readonly error: string | null;
  readonly phase: HistoryEditPhase;
  readonly command: HistoryCommandKey | null;
  /** The previous draft, kept as a reference after "Edytuj na bazie nowszej". */
  readonly reference: string | null;
}

/** The phase of one open deletion confirmation. */
export type HistoryDeletePhase =
  | { readonly kind: 'confirming' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'failed'; readonly message: string; readonly retryable: boolean };

/** One deletion confirmation: the shown entry, its version and the key it sent. */
export interface HistoryDelete {
  readonly entryId: string;
  readonly text: string;
  readonly author: ProjectHistoryEntryView['author'];
  /** The instant the row is dated by: the event, else the recording. */
  readonly shownAt: string;
  readonly lastCorrection: ProjectHistoryEntryView['lastCorrection'];
  readonly baseVersion: number;
  readonly phase: HistoryDeletePhase;
  readonly command: HistoryCommandKey | null;
}

/** A notice left after a deletion conflict or a vanished entry. */
export interface HistoryDeleteNotice {
  readonly kind: 'conflict' | 'missing';
  readonly message: string;
  readonly entryId: string | null;
  readonly current: ProjectHistoryEntryView | null;
}

/** Where focus should go after a deletion attempt ends. */
export type HistoryDeleteFocus =
  | { readonly kind: 'trash'; readonly entryId: string }
  | { readonly kind: 'next'; readonly deletedId: string; readonly remainingIds: readonly string[] }
  | { readonly kind: 'add' }
  | { readonly kind: 'available'; readonly remainingIds: readonly string[] };

/** A command waiting for a retry, with the key it was sent with. */
type PendingCommand =
  | { readonly kind: 'add'; readonly key: string; readonly text: string }
  | {
      readonly kind: 'correct';
      readonly key: string;
      readonly entryId: string;
      readonly text: string;
      readonly baseVersion: number;
    }
  | {
      readonly kind: 'delete';
      readonly key: string;
      readonly entryId: string;
      readonly baseVersion: number;
    };

/** A command the service did not confirm, with the retry that repeats it. */
export interface HistoryFailure {
  readonly message: string;
  readonly pending: PendingCommand;
}

export interface HistoryEditing {
  /** The text of the add field. */
  readonly addText: string;
  readonly addError: string | null;
  readonly adding: boolean;
  addChange(text: string): void;
  addSubmit(): void;

  /** The one open correction editor, if any. */
  readonly edit: HistoryEdit | null;
  beginEdit(entry: ProjectHistoryEntryView): void;
  editChange(text: string): void;
  editCancel(): void;
  editSubmit(): void;
  /** Keeps the server's newer text and closes the comparison. */
  keepServer(): void;
  /** Sends the draft again on the server's newer version with a new key. */
  saveMine(): void;
  /** Continues the editor from the newer text, keeping the draft as reference. */
  editOnNewer(): void;

  /** The one open deletion confirmation, if any. */
  readonly deletion: HistoryDelete | null;
  beginDelete(entry: ProjectHistoryEntryView): void;
  deleteCancel(): void;
  deleteSubmit(): void;
  retryDelete(): void;
  readonly deleteNotice: HistoryDeleteNotice | null;
  dismissDeleteNotice(): void;
  readonly deleteFocus: HistoryDeleteFocus | null;
  consumeDeleteFocus(): void;

  /** The entries whose original content is expanded, for the "Skorygowano" toggle. */
  readonly expanded: ReadonlySet<string>;
  toggleOriginal(entryId: string): void;

  readonly failure: HistoryFailure | null;
  retryFailure(): void;
  dismissFailure(): void;

  readonly announcement: string;
}

/**
 * The history state of one card.
 *
 * `updateCard` replaces the loaded card, so a confirmed command refreshes both the
 * history and everything else the card reads, while each draft lives outside the
 * card and is therefore never touched by a refresh.
 */
export function useHistoryEditing(
  updateCard: (updater: (current: ProjectCardView) => ProjectCardView) => void,
  projectId: string | undefined,
): HistoryEditing {
  const session = useSession();
  const returnTo = useCurrentPath();
  const [addText, setAddText] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addCommand, setAddCommand] = useState<HistoryCommandKey | null>(null);
  const [edit, setEdit] = useState<HistoryEdit | null>(null);
  const [deletion, setDeletion] = useState<HistoryDelete | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<HistoryDeleteNotice | null>(null);
  const [deleteFocus, setDeleteFocus] = useState<HistoryDeleteFocus | null>(null);
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  const [failure, setFailure] = useState<HistoryFailure | null>(null);
  const [announcement, setAnnouncement] = useState('');

  /** The newest attempt per target, so a late answer never overwrites a newer one. */
  const attempts = useRef(new Map<string, number>());
  /**
   * Uncertain deletion keys kept for the life of this card, so a later
   * confirmation of the same entry and version reuses the first command.
   */
  const uncertainDeletes = useRef(new Map<string, HistoryCommandKey>());
  const { stillOpen } = useCardOpening(projectId);

  const announce = useCallback((message: string): void => {
    setAnnouncement(message);
  }, []);

  const lock = useCallback((target: string): number => {
    const next = (attempts.current.get(target) ?? 0) + 1;
    attempts.current.set(target, next);
    return next;
  }, []);

  const stillCurrent = useCallback((target: string, attempt: number): boolean => {
    return stillOpen() && attempts.current.get(target) === attempt;
  }, [stillOpen]);

  /**
   * Folds one saved answer in: the entry the command recorded, then the current
   * card the same answer carried.
   *
   * The current card is a fresh read, so it already includes this change and any
   * newer one; the recorded entry is applied only where it is not older, which
   * keeps a replayed answer from rolling a newer correction back.
   */
  const applyAnswer = useCallback(
    (effect: ProjectHistoryEntryView, currentCard: ProjectCardView): void => {
      if (!stillOpen() || (projectId !== undefined && currentCard.id !== projectId)) {
        return;
      }
      updateCard((cardNow) => applyHistoryEffect(mergeCard(cardNow, currentCard), effect));
    },
    [projectId, stillOpen, updateCard],
  );

  const applyDeletion = useCallback(
    (currentCard: ProjectCardView): void => {
      if (!stillOpen() || (projectId !== undefined && currentCard.id !== projectId)) {
        return;
      }
      updateCard((cardNow) => mergeCard(cardNow, currentCard));
    },
    [projectId, stillOpen, updateCard],
  );

  /** Re-reads the card alone, for a conflict or a rejected content. */
  const refresh = useCallback(async (): Promise<ProjectCardView | null> => {
    if (projectId === undefined) {
      return null;
    }
    try {
      const fresh = await getProjectCard(projectId);
      if (!stillOpen()) {
        return null;
      }
      if (fresh !== null && fresh.id === projectId) {
        updateCard((cardNow) => mergeCard(cardNow, fresh));
        return fresh;
      }
      return null;
    } catch {
      // The next read or the next action refreshes again.
      return null;
    }
  }, [projectId, stillOpen, updateCard]);

  const run = useCallback(
    (pending: PendingCommand): void => {
      if (projectId === undefined) {
        return;
      }
      const target = attemptTarget(pending);
      const attempt = lock(target);

      if (pending.kind === 'add') {
        setAdding(true);
      } else if (pending.kind === 'correct') {
        setEdit((current) =>
          current !== null && current.entryId === pending.entryId
            ? { ...current, phase: { kind: 'saving' } }
            : current,
        );
      } else {
        setDeletion((current) =>
          current !== null && current.entryId === pending.entryId
            ? { ...current, phase: { kind: 'saving' } }
            : current,
        );
      }

      void (async () => {
        try {
          if (pending.kind === 'delete') {
            const outcome = await deleteHistoryEntry(
              projectId,
              pending.entryId,
              pending.baseVersion,
              pending.key,
            );
            if (!stillCurrent(target, attempt)) {
              return;
            }
            switch (outcome.result) {
              case 'saved': {
                applyDeletion(outcome.currentCard);
                uncertainDeletes.current.delete(pending.entryId);
                setFailure(null);
                setDeletion(null);
                setDeleteNotice(null);
                setExpanded((current) => current.filter((id) => id !== pending.entryId));
                setDeleteFocus({
                  kind: 'next',
                  deletedId: pending.entryId,
                  remainingIds: outcome.currentCard.history.map((entry) => entry.id),
                });
                announce('Usunięto wpis');
                return;
              }
              case 'conflict': {
                uncertainDeletes.current.delete(pending.entryId);
                setFailure(null);
                setDeletion(null);
                if (stillOpen()) {
                  updateCard((cardNow) => applyHistoryEffect(cardNow, outcome.current));
                }
                refresh();
                setDeleteNotice({
                  kind: 'conflict',
                  message: DELETE_CONFLICT_MESSAGE,
                  entryId: pending.entryId,
                  current: outcome.current,
                });
                announce(DELETE_CONFLICT_MESSAGE);
                return;
              }
              case 'idempotency-conflict': {
                uncertainDeletes.current.delete(pending.entryId);
                setDeletion((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: {
                          kind: 'failed',
                          message: DELETE_KEY_CONFLICT_MESSAGE,
                          retryable: false,
                        },
                      }
                    : current,
                );
                announce('Nie usunięto wpisu historii.');
                return;
              }
              case 'rejected': {
                uncertainDeletes.current.delete(pending.entryId);
                setDeletion((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: {
                          kind: 'failed',
                          message: DELETE_REJECTED_MESSAGE,
                          retryable: false,
                        },
                      }
                    : current,
                );
                announce('Nie usunięto wpisu historii.');
                return;
              }
              case 'entry-missing': {
                uncertainDeletes.current.delete(pending.entryId);
                setFailure(null);
                setDeletion(null);
                const fresh = await refresh();
                if (!stillCurrent(target, attempt)) {
                  return;
                }
                setDeleteNotice({
                  kind: 'missing',
                  message: DELETE_MISSING_MESSAGE,
                  entryId: pending.entryId,
                  current: null,
                });
                setDeleteFocus({
                  kind: 'available',
                  remainingIds: fresh?.history.map((entry) => entry.id) ?? [],
                });
                announce(DELETE_MISSING_MESSAGE);
                return;
              }
              case 'missing': {
                setDeletion((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: MISSING_MESSAGE, retryable: false },
                      }
                    : current,
                );
                announce('Nie znaleziono projektu.');
                return;
              }
              case 'failed':
              default: {
                failWrite(pending, DELETE_FAILED_MESSAGE);
                announce('Nie potwierdzono usunięcia wpisu historii.');
              }
            }
            return;
          }

          const outcome = await (async () => {
            switch (pending.kind) {
              case 'add':
                return addHistoryEntry(projectId, pending.text, pending.key);
              case 'correct':
                return correctHistoryEntry(
                  projectId,
                  pending.entryId,
                  pending.text,
                  pending.baseVersion,
                  pending.key,
                );
            }
          })();

          if (!stillCurrent(target, attempt)) {
            return;
          }
          setAdding(false);

          switch (outcome.result) {
            case 'saved': {
              const entryCount = outcome.currentCard.history.length;
              applyAnswer(outcome.effect, outcome.currentCard);
              setFailure(null);
              if (pending.kind === 'add') {
                setAddText('');
                setAddCommand(null);
                setAddError(null);
                announce(`Dodano wpis do historii. ${historyStatus(entryCount)}`);
                return;
              }
              // Only the draft this answer belongs to closes, so a late answer
              // never closes an editor the owner has since opened on another entry.
              setEdit((current) =>
                current !== null && current.entryId === pending.entryId ? null : current,
              );
              announce('Zapisano korektę wpisu. Wpis oznaczono jako skorygowany.');
              return;
            }
            case 'conflict': {
              // A newer state wins over the command; the panel shows it beside the
              // kept draft and the next attempt is a new decision by the owner.
              // The pending retry no longer describes anything the owner can send.
              setFailure(null);
              refresh();
              if (pending.kind === 'correct') {
                setEdit((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'conflict', server: outcome.current },
                      }
                    : current,
                );
                announce('Konflikt korekty wpisu. Wybierz, którą wersję zachować.');
              }
              return;
            }
            case 'idempotency-conflict': {
              if (pending.kind === 'add') {
                setAddError(ADD_KEY_CONFLICT_MESSAGE);
                setAddCommand(null);
              } else {
                setEdit((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: CORRECT_KEY_CONFLICT_MESSAGE, retryable: false },
                      }
                    : current,
                );
              }
              announce('Nie zapisano wpisu historii.');
              return;
            }
            case 'rejected': {
              if (pending.kind === 'add') {
                setAddError(ADD_REJECTED_MESSAGE);
                setAddCommand(null);
              } else {
                setEdit((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: CORRECT_REJECTED_MESSAGE, retryable: false },
                      }
                    : current,
                );
              }
              announce('Nie zapisano wpisu historii.');
              return;
            }
            case 'entry-missing': {
              const fresh = await refresh();
              if (!stillCurrent(target, attempt)) {
                return;
              }
              if (pending.kind === 'correct') {
                // A deleted or vanished entry can no longer be written. The
                // editor closes after the fresh read, and the owner is told.
                setEdit((current) =>
                  current !== null && current.entryId === pending.entryId ? null : current,
                );
                setDeleteNotice({
                  kind: 'missing',
                  message: DELETE_MISSING_MESSAGE,
                  entryId: pending.entryId,
                  current: null,
                });
                setDeleteFocus({
                  kind: 'available',
                  remainingIds: fresh?.history.map((entry) => entry.id) ?? [],
                });
              } else {
                setAddError(ENTRY_MISSING_MESSAGE);
              }
              announce(DELETE_MISSING_MESSAGE);
              return;
            }
            case 'missing': {
              if (pending.kind === 'add') {
                setAddError(MISSING_MESSAGE);
              } else {
                setEdit((current) =>
                  current !== null && current.entryId === pending.entryId
                    ? {
                        ...current,
                        command: null,
                        phase: { kind: 'failed', message: MISSING_MESSAGE, retryable: false },
                      }
                    : current,
                );
              }
              announce('Nie znaleziono projektu.');
              return;
            }
            case 'failed':
            default: {
              failWrite(pending, messageFor(pending));
              announce('Nie potwierdzono zapisu wpisu historii.');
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
          failWrite(pending, pending.kind === 'delete' ? DELETE_FAILED_MESSAGE : messageFor(pending));
          announce(
            pending.kind === 'delete'
              ? 'Nie potwierdzono usunięcia wpisu historii.'
              : 'Nie potwierdzono zapisu wpisu historii.',
          );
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
        } else if (command.kind === 'correct') {
          setEdit((current) =>
            current !== null && current.entryId === command.entryId
              ? { ...current, phase: { kind: 'failed', message, retryable: true } }
              : current,
          );
        } else {
          const key: HistoryCommandKey = {
            key: command.key,
            fingerprint: historyDeletionFingerprint(command.entryId, command.baseVersion),
          };
          uncertainDeletes.current.set(command.entryId, key);
          setDeletion((current) =>
            current !== null && current.entryId === command.entryId
              ? { ...current, command: key, phase: { kind: 'failed', message, retryable: true } }
              : current,
          );
        }
        if (command.kind !== 'delete') {
          setFailure({ message, pending: command });
        }
      }
    },
    [
      announce,
      applyAnswer,
      applyDeletion,
      lock,
      projectId,
      refresh,
      returnTo,
      session,
      stillCurrent,
      stillOpen,
      updateCard,
    ],
  );

  const addChange = useCallback((text: string): void => {
    setAddText(text);
    setAddError(null);
    setAddCommand((current) =>
      current !== null && current.fingerprint === addHistoryFingerprint(text) ? current : null,
    );
    // A changed draft is a different command, so the old banner no longer
    // describes what a retry would send.
    setFailure((current) => (current?.pending.kind === 'add' ? null : current));
  }, []);

  const addSubmit = useCallback((): void => {
    if (projectId === undefined || adding) {
      return;
    }
    const error = historyTextError(addText);
    if (error !== null) {
      setAddError(error);
      return;
    }
    const fingerprint = addHistoryFingerprint(addText);
    const command =
      addCommand !== null && addCommand.fingerprint === fingerprint
        ? addCommand
        : { key: newIdempotencyKey(), fingerprint };
    setAddCommand(command);
    setAddError(null);
    run({ kind: 'add', key: command.key, text: normalizeHistoryText(addText) });
  }, [addCommand, addText, adding, projectId, run]);

  const beginEdit = useCallback(
    (entry: ProjectHistoryEntryView): void => {
      if (deletion !== null && deletion.entryId === entry.id) {
        return;
      }
      setEdit({
        entryId: entry.id,
        text: entry.text,
        // The version the draft is based on is captured when the editor opens, so a
        // card refresh from another session cannot silently raise it and let the
        // draft overwrite a newer correction without a conflict.
        baseVersion: entry.version,
        error: null,
        phase: { kind: 'editing' },
        command: null,
        reference: null,
      });
    },
    [deletion],
  );

  const editChange = useCallback((text: string): void => {
    setEdit((current) => {
      if (current === null || current.phase.kind === 'saving') {
        return current;
      }
      return { ...current, text, error: null, command: null };
    });
    // A changed correction is a different command, so the old banner no longer
    // describes what a retry would send.
    setFailure((current) => (current?.pending.kind === 'correct' ? null : current));
  }, []);

  const editCancel = useCallback((): void => {
    setEdit((current) => (current === null || current.phase.kind === 'saving' ? current : null));
    // Closing the editor leaves nothing to retry from it.
    setFailure((current) => (current?.pending.kind === 'correct' ? null : current));
  }, []);

  const editSubmit = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind === 'saving' || projectId === undefined) {
      return;
    }
    if (deletion !== null && deletion.entryId === current.entryId && deletion.phase.kind === 'saving') {
      return;
    }
    const error = historyTextError(current.text);
    if (error !== null) {
      setEdit({ ...current, error });
      return;
    }
    const baseVersion =
      current.phase.kind === 'conflict' ? current.phase.server.version : current.baseVersion;
    const fingerprint = historyCorrectionFingerprint(current.entryId, current.text, baseVersion);
    const command =
      current.command !== null && current.command.fingerprint === fingerprint
        ? current.command
        : { key: newIdempotencyKey(), fingerprint };
    setEdit({ ...current, error: null, command, phase: { kind: 'saving' } });
    run({
      kind: 'correct',
      key: command.key,
      entryId: current.entryId,
      text: normalizeHistoryText(current.text),
      baseVersion,
    });
  }, [deletion, edit, projectId, run]);

  const keepServer = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind !== 'conflict') {
      return;
    }
    lock(`history:${current.entryId}`);
    setEdit(null);
    setFailure(null);
    announce('Zachowano nowszą wersję wpisu.');
    // The conflict answer already refreshed the row; the read confirms it.
    refresh();
  }, [announce, edit, lock, refresh]);

  const saveMine = useCallback((): void => {
    const current = edit;
    if (current === null || current.phase.kind !== 'conflict' || projectId === undefined) {
      return;
    }
    const baseVersion = current.phase.server.version;
    const fingerprint = historyCorrectionFingerprint(current.entryId, current.text, baseVersion);
    const command = { key: newIdempotencyKey(), fingerprint };
    setEdit({ ...current, baseVersion, command, error: null, phase: { kind: 'saving' } });
    run({
      kind: 'correct',
      key: command.key,
      entryId: current.entryId,
      text: normalizeHistoryText(current.text),
      baseVersion,
    });
  }, [edit, projectId, run]);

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
    // A deliberate new base version is a new command, so the old banner no longer
    // describes what a retry would send.
    setFailure((pendingFailure) =>
      pendingFailure?.pending.kind === 'correct' ? null : pendingFailure,
    );
  }, [edit]);

  const beginDelete = useCallback(
    (entry: ProjectHistoryEntryView): void => {
      if (edit !== null && edit.entryId === entry.id) {
        return;
      }
      if (deletion !== null && deletion.phase.kind === 'saving') {
        return;
      }
      const fingerprint = historyDeletionFingerprint(entry.id, entry.version);
      const uncertain = uncertainDeletes.current.get(entry.id);
      const command =
        uncertain !== undefined && uncertain.fingerprint === fingerprint ? uncertain : null;
      setDeleteNotice(null);
      setDeletion({
        entryId: entry.id,
        text: entry.text,
        author: entry.author,
        // The confirmation shows the same date the row shows, so the owner
        // recognises the entry by the moment it describes.
        shownAt: historyEntryTime(entry),
        lastCorrection: entry.lastCorrection,
        baseVersion: entry.version,
        phase: { kind: 'confirming' },
        command,
      });
    },
    [deletion, edit],
  );

  const deleteCancel = useCallback((): void => {
    setDeletion((current) => {
      if (current === null || current.phase.kind === 'saving') {
        return current;
      }
      setDeleteFocus({ kind: 'trash', entryId: current.entryId });
      return null;
    });
  }, []);

  const deleteSubmit = useCallback((): void => {
    const current = deletion;
    if (current === null || current.phase.kind === 'saving' || projectId === undefined) {
      return;
    }
    if (edit !== null && edit.entryId === current.entryId) {
      return;
    }
    const fingerprint = historyDeletionFingerprint(current.entryId, current.baseVersion);
    const uncertain = uncertainDeletes.current.get(current.entryId);
    const command =
      current.command !== null && current.command.fingerprint === fingerprint
        ? current.command
        : uncertain !== undefined && uncertain.fingerprint === fingerprint
          ? uncertain
          : { key: newIdempotencyKey(), fingerprint };
    setDeletion({ ...current, command, phase: { kind: 'saving' } });
    run({
      kind: 'delete',
      key: command.key,
      entryId: current.entryId,
      baseVersion: current.baseVersion,
    });
  }, [deletion, edit, projectId, run]);

  const retryDelete = useCallback((): void => {
    const current = deletion;
    if (current === null || current.phase.kind !== 'failed' || !current.phase.retryable) {
      return;
    }
    if (current.command === null) {
      return;
    }
    run({
      kind: 'delete',
      key: current.command.key,
      entryId: current.entryId,
      baseVersion: current.baseVersion,
    });
  }, [deletion, run]);

  const toggleOriginal = useCallback((entryId: string): void => {
    setExpanded((current) =>
      current.includes(entryId) ? current.filter((id) => id !== entryId) : [...current, entryId],
    );
  }, []);

  const retryFailure = useCallback((): void => {
    const pending = failure?.pending;
    if (pending === undefined) {
      return;
    }
    setFailure(null);
    run(pending);
  }, [failure, run]);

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
    deletion,
    beginDelete,
    deleteCancel,
    deleteSubmit,
    retryDelete,
    deleteNotice,
    dismissDeleteNotice: () => setDeleteNotice(null),
    deleteFocus,
    consumeDeleteFocus: () => setDeleteFocus(null),
    expanded: new Set(expanded),
    toggleOriginal,
    failure,
    retryFailure,
    dismissFailure: () => setFailure(null),
    announcement,
  };
}

/** The attempt key one command competes on; each entry is its own target. */
function attemptTarget(pending: PendingCommand): string {
  return pending.kind === 'add' ? 'add' : `history:${pending.entryId}`;
}

/** The failure sentence for one command's technical failure. */
function messageFor(pending: PendingCommand): string {
  if (pending.kind === 'add') {
    return ADD_FAILED_MESSAGE;
  }
  if (pending.kind === 'delete') {
    return DELETE_FAILED_MESSAGE;
  }
  return CORRECT_FAILED_MESSAGE;
}

/** The count sentence a confirmed append announces, in S-003's wording. */
function historyStatus(total: number): string {
  if (total === 1) {
    return 'W historii jest 1 wpis.';
  }
  // Polish plural: 2–4 (and 22–24, 32–34…) take "wpisy", everything else "wpisów".
  const lastDigit = total % 10;
  const lastTwo = total % 100;
  const few = lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14);
  return few ? `W historii są ${total} wpisy.` : `W historii jest ${total} wpisów.`;
}

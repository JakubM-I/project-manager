import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getTasks,
  isUnauthorized,
  saveStepState,
  type ProjectStepView,
  type ProjectTasksView,
  type StepCommandOutcome,
  type TaskState,
  type TaskView,
} from '../api';
import { newIdempotencyKey } from '../idempotency';
import { useCurrentPath, useSession } from '../session';
import { applyCard, applyStep, taskColumnLabel } from './taskBoard';

/** One state write exactly as it was sent, so a retry repeats the same command. */
export interface TaskMove {
  readonly key: string;
  readonly taskId: string;
  readonly projectId: string;
  readonly from: TaskState;
  readonly to: TaskState;
  readonly version: number;
  readonly undo: boolean;
}

/** What went wrong with the last write of one task. */
export type TaskNote =
  | { readonly kind: 'conflict'; readonly step: ProjectStepView }
  | { readonly kind: 'error'; readonly retry: TaskMove };

export interface TaskToast {
  /** New for every message, so the same text restarts its time on screen. */
  readonly key: string;
  readonly text: string;
  readonly undo: TaskMove | null;
}

/** Where the focus goes once the answer is on screen. */
export type TaskFocus = { readonly target: 'undo' } | { readonly target: 'task'; readonly taskId: string };

export type TasksState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly view: ProjectTasksView };

/** Whether the owner is still on the task or its message, so the focus may follow it. */
function isFocusOn(taskId: string): boolean {
  const active = document.activeElement;
  return (
    active === null ||
    active === document.body ||
    active.closest('[data-task-id]')?.getAttribute('data-task-id') === taskId ||
    active.closest('.pm-toast') !== null
  );
}

/**
 * The loaded board and its writes.
 *
 * A task changes its column only when the server has confirmed the write. Several
 * tasks can be saved at once, but one task takes one command at a time. A lost
 * answer keeps the command with its key, so "Ponów" can never move a task twice.
 */
export function useTaskBoard(onConflict: (state: TaskState) => void) {
  const session = useSession();
  const returnTo = useCurrentPath();
  const [state, setState] = useState<TasksState>({ kind: 'loading' });
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [notes, setNotes] = useState<ReadonlyMap<string, TaskNote>>(new Map());
  const [toast, setToast] = useState<TaskToast | null>(null);
  const [focus, setFocus] = useState<TaskFocus | null>(null);
  const inFlight = useRef(new Set<string>());
  const mounted = useRef(true);
  const attempt = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback((): void => {
    attempt.current += 1;
    const current = attempt.current;
    setState({ kind: 'loading' });
    setNotes(new Map());
    void (async () => {
      try {
        const view = await getTasks();
        if (mounted.current && current === attempt.current) {
          setState({ kind: 'ready', view });
        }
      } catch (error) {
        if (!mounted.current || current !== attempt.current) {
          return;
        }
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

  const updateView = (change: (view: ProjectTasksView) => ProjectTasksView): void => {
    setState((held) => (held.kind === 'ready' ? { kind: 'ready', view: change(held.view) } : held));
  };

  const setNote = (taskId: string, note: TaskNote | null): void => {
    setNotes((held) => {
      const next = new Map(held);
      if (note === null) {
        next.delete(taskId);
      } else {
        next.set(taskId, note);
      }
      return next;
    });
  };

  const send = async (move: TaskMove): Promise<void> => {
    if (inFlight.current.has(move.taskId)) {
      return;
    }
    inFlight.current.add(move.taskId);
    setSaving(new Set(inFlight.current));

    let outcome: StepCommandOutcome;
    try {
      const target = move.to === 'planned' ? 'open' : move.to;
      outcome = await saveStepState(move.projectId, move.taskId, target, move.version, move.key);
    } catch (error) {
      if (mounted.current && isUnauthorized(error)) {
        session.requireLogin(returnTo);
        return;
      }
      outcome = { result: 'failed' };
    }
    inFlight.current.delete(move.taskId);
    if (!mounted.current) {
      return;
    }
    setSaving(new Set(inFlight.current));
    const focused = isFocusOn(move.taskId);

    if (outcome.result === 'saved' && outcome.effect.kind === 'step') {
      const { effect, currentCard } = outcome;
      updateView((view) => applyCard(view, currentCard));
      setNote(move.taskId, null);
      const label = taskColumnLabel(move.to);
      setToast({
        key: newIdempotencyKey(),
        text: move.undo ? `Cofnięto. Zadanie wróciło do „${label}”` : `Przeniesiono do „${label}”`,
        // The version this write produced: a change made since then is a conflict.
        undo: move.undo
          ? null
          : {
              ...move,
              key: newIdempotencyKey(),
              from: move.to,
              to: move.from,
              version: effect.step.version,
              undo: true,
            },
      });
      if (focused) {
        setFocus(move.undo ? { target: 'task', taskId: move.taskId } : { target: 'undo' });
      }
      return;
    }

    // A failed undo is explained on the task itself, so its message goes away.
    setToast((held) => (held?.undo?.taskId === move.taskId ? null : held));
    if (outcome.result === 'missing') {
      load();
      return;
    }
    if (outcome.result === 'conflict' && outcome.current !== null) {
      const step = outcome.current;
      updateView((view) => applyStep(view, move.projectId, step));
      setNote(move.taskId, { kind: 'conflict', step });
      onConflict(step.state === 'done' ? 'done' : (step.startedAt ?? null) === null ? 'planned' : 'in_progress');
    } else {
      // Only an unanswered command may already be stored, so only it keeps its key.
      const retry = outcome.result === 'failed' ? move : { ...move, key: newIdempotencyKey() };
      setNote(move.taskId, { kind: 'error', retry });
    }
    if (focused) {
      setFocus({ target: 'task', taskId: move.taskId });
    }
  };

  const move = (task: TaskView, to: TaskState): void => {
    if (task.state === to || inFlight.current.has(task.id)) {
      return;
    }
    setNote(task.id, null);
    void send({
      key: newIdempotencyKey(),
      taskId: task.id,
      projectId: task.projectId,
      from: task.state,
      to,
      version: task.version,
      undo: false,
    });
  };

  return {
    state,
    saving,
    notes,
    toast,
    focus,
    load,
    move,
    retry: (command: TaskMove): void => void send(command),
    hideToast: (): void => setToast(null),
    /** A read conflict needs no answer; a failed write stays until it is retried. */
    dismissConflicts: (): void =>
      setNotes((held) => new Map([...held].filter(([, note]) => note.kind === 'error'))),
    clearFocus: (): void => setFocus(null),
  };
}

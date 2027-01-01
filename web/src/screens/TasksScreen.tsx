import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ProjectTasksView, TaskState } from '../api';
import { Notice } from '../components/Notice';
import { TaskCard } from '../components/TaskCard';
import {
  DONE_LIMIT,
  TASK_COLUMNS,
  columnTasks,
  selectTasks,
  type BoardTask,
  type TaskScope,
} from '../components/taskBoard';
import { useTaskBoard, type TaskMove, type TaskToast } from '../components/useTaskBoard';

/** From this width the three columns stand side by side and a task can be dragged. */
const WIDE_QUERY = '(min-width: 1024px)';

function useIsWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE_QUERY);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
  );
}

const OPEN_SCOPE: TaskScope = { kind: 'open' };
const PROJECT_PREFIX = 'project:';

function scopeValue(scope: TaskScope): string {
  return scope.kind === 'project' ? `${PROJECT_PREFIX}${scope.projectId}` : scope.kind;
}

function readScope(value: string): TaskScope {
  if (value.startsWith(PROJECT_PREFIX)) {
    return { kind: 'project', projectId: value.slice(PROJECT_PREFIX.length) };
  }
  return value === 'all' ? { kind: 'all' } : OPEN_SCOPE;
}

const EMPTY_COLUMN: Record<TaskState, string> = {
  planned: 'Brak planowanych zadań. Zaplanuj kroki na karcie projektu.',
  in_progress: 'Nic nie jest w realizacji. Wybierz „Rozpocznij” przy zadaniu, które zaczynasz.',
  done: 'Tu pojawią się zakończone zadania.',
};

const TOAST_MS = 10_000;

/** The confirmation of a move. It leaves on its own unless the owner is on it. */
function MoveToast({
  toast,
  saving,
  focusUndo,
  onFocused,
  onUndo,
  onHide,
}: {
  toast: TaskToast | null;
  saving: ReadonlySet<string>;
  focusUndo: boolean;
  onFocused: () => void;
  onUndo: (move: TaskMove) => void;
  onHide: () => void;
}) {
  const [held, setHeld] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const key = toast?.key;

  useLayoutEffect(() => {
    if (focusUndo) {
      button.current?.focus();
      onFocused();
    }
  });

  useEffect(() => {
    if (key === undefined || held) {
      return;
    }
    const timer = window.setTimeout(onHide, TOAST_MS);
    return () => window.clearTimeout(timer);
    // `onHide` only clears the message, so a new function does not restart the time.
  }, [key, held]);

  // A message that replaced a focused button gets no blur, so the hold ends here.
  useEffect(() => {
    if (toast?.undo === null) {
      setHeld(false);
    }
  }, [toast]);

  const undo = toast?.undo ?? null;
  return (
    <div
      className="pm-toast"
      role="status"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(button.current !== null && button.current === document.activeElement)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {toast !== null && <span className="pm-toast__text">{toast.text}</span>}
      {undo !== null && (
        <button
          ref={button}
          type="button"
          className="pm-btn pm-focus"
          aria-disabled={saving.has(undo.taskId)}
          onClick={() => onUndo(undo)}
        >
          Cofnij
        </button>
      )}
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div className="pm-board" aria-hidden="true">
      {TASK_COLUMNS.map(({ state, label }, index) => (
        <div key={state} className={index === 0 ? 'pm-board__col' : 'pm-board__col pm-board__col--wide-only'}>
          <p className="pm-board__head">
            <span className={`pm-board__dot pm-board__dot--${state}`} />
            {label}
          </p>
          <div className="pm-board__list">
            {[0, 1, 2].slice(0, state === 'in_progress' ? 2 : 3).map((card) => (
              <div key={card} className="pm-task pm-task--skeleton">
                <span className="pm-skeleton" style={{ width: '40%', height: 10 }} />
                <span className="pm-skeleton" style={{ width: '90%', height: 12 }} />
                <span className="pm-skeleton" style={{ width: '60%', height: 12 }} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The column a phone or tablet opens on: the work in progress, or what to start. */
function initialTab(view: ProjectTasksView): TaskState {
  return selectTasks(view, OPEN_SCOPE, '').some(({ task }) => task.state === 'in_progress')
    ? 'in_progress'
    : 'planned';
}

/**
 * S-006: the steps of every project as tasks in three columns.
 *
 * A task is the same record as the step on the card, so there is nothing to keep in
 * step between the two. The order of the steps is set on the card; the board only
 * changes a task's state.
 */
export function TasksScreen() {
  const wide = useIsWide();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<TaskScope>(OPEN_SCOPE);
  const [tab, setTab] = useState<TaskState | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const [dragged, setDragged] = useState<BoardTask | null>(null);
  const [over, setOver] = useState<TaskState | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const board = useTaskBoard(setTab);
  const { state, notes, focus, clearFocus } = board;
  const nowMs = Date.now();

  // Chosen once per read, so moving the only started task never switches the tab.
  const ready = state.kind === 'ready';
  useLayoutEffect(() => {
    if (state.kind === 'ready') {
      setTab((held) => held ?? initialTab(state.view));
    }
  }, [ready]);

  useLayoutEffect(() => {
    if (focus?.target !== 'task') {
      return;
    }
    const card = [...(root.current?.querySelectorAll('[data-task-id]') ?? [])].find(
      (element) => element.getAttribute('data-task-id') === focus.taskId,
    );
    const target = card?.querySelector<HTMLElement>('.pm-task__menu-trigger');
    // The task may be behind another tab or a filter; the focus then stays on the board.
    if (target !== undefined && target !== null && target.offsetParent !== null) {
      target.focus();
    } else {
      (root.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? search.current)?.focus();
    }
    clearFocus();
  }, [focus, clearFocus]);

  const clearCriteria = (): void => {
    setQuery('');
    setScope(OPEN_SCOPE);
    search.current?.focus();
  };

  const header = (
    <div className="pm-page-header">
      <div>
        <h1 className="pm-page-title">Zadania</h1>
        <p className="pm-page-subtitle">Kroki ze wszystkich projektów w jednym miejscu</p>
      </div>
    </div>
  );

  if (state.kind === 'loading') {
    return (
      <>
        {header}
        <p className="pm-sr-only" role="status">
          Wczytywanie zadań…
        </p>
        <BoardSkeleton />
      </>
    );
  }

  if (state.kind === 'error') {
    return (
      <>
        {header}
        <Notice
          tone="error"
          title="Nie udało się wczytać zadań"
          action={
            <button
              type="button"
              className="pm-btn pm-btn--secondary pm-focus pm-press"
              onClick={board.load}
            >
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
              Spróbuj ponownie
            </button>
          }
        >
          To błąd odczytu. Twoje zadania nie zostały usunięte.
        </Notice>
      </>
    );
  }

  const { view } = state;
  if (view.tasks.length === 0) {
    return (
      <>
        {header}
        <Notice
          tone="empty"
          title="Nie masz jeszcze zadań"
          action={
            <Link to="/projects" className="pm-btn pm-btn--primary pm-focus pm-press">
              Przejdź do projektów
            </Link>
          }
        >
          Zadania powstają z kroków projektów. Dodaj pierwszy krok na karcie projektu.
        </Notice>
      </>
    );
  }

  const visible = selectTasks(view, scope, query, new Set(notes.keys()));
  const selectedTab = tab ?? 'planned';
  const trimmed = query.trim();
  const neutral = trimmed.length === 0 && scope.kind === 'open';

  const card = (item: BoardTask, showNext: boolean) => (
    <TaskCard
      key={item.task.id}
      item={item}
      nowMs={nowMs}
      showNext={showNext}
      saving={board.saving.has(item.task.id)}
      note={notes.get(item.task.id)}
      draggable={wide}
      dragging={dragged?.task.id === item.task.id}
      onDragStart={() => setDragged(item)}
      onDragEnd={() => {
        setDragged(null);
        setOver(null);
      }}
      onMove={(to) => board.move(item.task, to)}
      onRetry={board.retry}
    />
  );

  const list = (items: readonly BoardTask[], showNext = false) => (
    <ul className="pm-board__list">{items.map((item) => card(item, showNext))}</ul>
  );

  const columnBody = (column: TaskState, items: readonly BoardTask[]) => {
    if (items.length === 0) {
      return <p className="pm-board__empty">{EMPTY_COLUMN[column]}</p>;
    }
    if (column === 'planned') {
      const next = items.filter((item) => item.isNext);
      const later = items.filter((item) => !item.isNext);
      if (scope.kind === 'project' || next.length === 0 || later.length === 0) {
        return list(items, true);
      }
      return (
        <>
          <h3 className="pm-board__group">Następne w projektach</h3>
          {list(next)}
          <h3 className="pm-board__group">Dalsze</h3>
          {list(later)}
        </>
      );
    }
    if (column === 'done' && !showOlder) {
      const shown = items.filter((item, index) => index < DONE_LIMIT || notes.has(item.task.id));
      return (
        <>
          {list(shown)}
          {shown.length < items.length && (
            <button
              type="button"
              className="pm-btn pm-btn--ghost pm-focus pm-press pm-board__more"
              onClick={() => setShowOlder(true)}
            >
              Pokaż starsze ({items.length - shown.length})
            </button>
          )}
        </>
      );
    }
    return list(items);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = TASK_COLUMNS.length - 1;
    const targets: Partial<Record<string, number>> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const target = TASK_COLUMNS[targets[event.key] ?? -1];
    if (target !== undefined) {
      event.preventDefault();
      setTab(target.state);
      document.getElementById(`task-tab-${target.state}`)?.focus();
    }
  };

  return (
    <div ref={root}>
      {header}

      <div className="pm-tasks-toolbar">
        <div className="pm-search">
          <label htmlFor="task-search" className="pm-sr-only">
            Szukaj w zadaniach
          </label>
          <span className="pm-search__icon" aria-hidden="true">
            <Search size={16} strokeWidth={1.5} />
          </span>
          <input
            ref={search}
            id="task-search"
            type="text"
            value={query}
            placeholder="Szukaj w zadaniach"
            autoComplete="off"
            spellCheck={false}
            className="pm-input pm-search__input"
            onChange={(event) => {
              setQuery(event.target.value);
              board.dismissConflicts();
            }}
          />
        </div>
        <div>
          <label htmlFor="task-scope" className="pm-sr-only">
            Projekty
          </label>
          <select
            id="task-scope"
            className="pm-input"
            value={scopeValue(scope)}
            onChange={(event) => {
              setScope(readScope(event.target.value));
              board.dismissConflicts();
            }}
          >
            <option value="open">Planowane i prowadzone projekty</option>
            <option value="all">Wszystkie projekty</option>
            <optgroup label="Jeden projekt">
              {view.projects.map((project) => (
                <option key={project.id} value={`${PROJECT_PREFIX}${project.id}`}>
                  {project.name}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <p className="pm-sr-only" role="status">
          {visible.length === 0 ? 'Brak pasujących zadań' : `Zadania: ${visible.length}`}
        </p>
      </div>

      {visible.length === 0 ? (
        <Notice
          tone="empty"
          title="Brak pasujących zadań"
          action={
            <button
              type="button"
              className="pm-btn pm-btn--secondary pm-focus pm-press"
              onClick={neutral ? () => setScope({ kind: 'all' }) : clearCriteria}
            >
              {neutral ? 'Pokaż wszystkie projekty' : 'Wyczyść wyszukiwanie i filtr'}
            </button>
          }
        >
          {trimmed.length > 0
            ? `Nic nie pasuje do „${trimmed}” w wybranych projektach.`
            : scope.kind === 'project'
              ? 'Wybrany projekt nie ma jeszcze zadań.'
              : 'Planowane i prowadzone projekty nie mają jeszcze zadań.'}
        </Notice>
      ) : (
        <>
          {!wide && (
            <div className="pm-tabs" role="tablist" aria-label="Kolumna tablicy">
              {TASK_COLUMNS.map(({ state: column, label }, index) => (
                <button
                  key={column}
                  id={`task-tab-${column}`}
                  type="button"
                  role="tab"
                  className="pm-tabs__tab pm-focus"
                  aria-selected={column === selectedTab}
                  aria-controls={`task-column-${column}`}
                  tabIndex={column === selectedTab ? 0 : -1}
                  onClick={() => setTab(column)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
                >
                  {label}{' '}
                  <span className="pm-num">{visible.filter(({ task }) => task.state === column).length}</span>
                </button>
              ))}
            </div>
          )}
          <div className="pm-board">
            {TASK_COLUMNS.map(({ state: column, label }) => {
              const items = columnTasks(visible, column);
              const accepts = dragged !== null && dragged.task.state !== column;
              return (
                <section
                  key={column}
                  id={`task-column-${column}`}
                  className={over === column && accepts ? 'pm-board__col pm-board__col--over' : 'pm-board__col'}
                  role={wide ? undefined : 'tabpanel'}
                  aria-labelledby={wide ? `task-heading-${column}` : `task-tab-${column}`}
                  hidden={!wide && column !== selectedTab}
                  onDragOver={(event) => {
                    if (accepts) {
                      event.preventDefault();
                      setOver(column);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
                      setOver((held) => (held === column ? null : held));
                    }
                  }}
                  onDrop={(event) => {
                    if (accepts) {
                      event.preventDefault();
                      board.move(dragged.task, column);
                    }
                    setDragged(null);
                    setOver(null);
                  }}
                >
                  <h2 id={`task-heading-${column}`} className="pm-board__head">
                    <span className={`pm-board__dot pm-board__dot--${column}`} aria-hidden="true" />
                    {label} <span className="pm-board__count pm-num">{items.length}</span>
                  </h2>
                  {columnBody(column, items)}
                </section>
              );
            })}
          </div>
        </>
      )}

      <MoveToast
        toast={board.toast}
        saving={board.saving}
        focusUndo={focus?.target === 'undo'}
        onFocused={clearFocus}
        onUndo={board.retry}
        onHide={board.hideToast}
      />
    </div>
  );
}

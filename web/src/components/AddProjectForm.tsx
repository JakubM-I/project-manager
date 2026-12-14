import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle } from 'lucide-react';
import { createProject, isUnauthorized, type CreateProjectInput, type ProjectStatus, type ProjectView } from '../api';
import { PROJECT_STATUSES } from '../api';
import { STATUS_LABELS, normalizeOptionalText } from '../format';
import { useCurrentPath, useSession } from '../session';

/**
 * A fresh idempotency key for one create command.
 *
 * The contract admits `[A-Za-z0-9_-]` up to 128 characters; a UUID or a hex
 * string both fit. The key is generated in the browser so a retry after a lost
 * answer presents the same command.
 */
function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

type SaveState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'error'; readonly message: string };

const REJECTED_MESSAGE = 'Nie zapisano projektu. Sprawdź dane i spróbuj ponownie.';
const CONFLICT_MESSAGE =
  'Nie zapisano projektu. To polecenie zostało już użyte z innymi danymi – zmień treść i zapisz ponownie.';
const FAILED_MESSAGE =
  'Nie udało się zapisać projektu. Usługa nie potwierdziła zapisu, a formularz zachował wpisane dane. Spróbuj ponownie.';

interface AddProjectFormProps {
  onCancel: () => void;
  onCreated: (project: ProjectView) => void;
}

/**
 * The S-002 add form: the same four fields as the approved screen. A name alone
 * saves a `planned` project.
 *
 * The command keeps its `Idempotency-Key` while the normalized content stays the
 * same, so a retry after a lost answer opens the project that already exists. A
 * deliberate edit of any field mints a new key for a new command. Every failed
 * save keeps the entered values so the owner can correct or repeat them.
 */
export function AddProjectForm({ onCancel, onCreated }: AddProjectFormProps) {
  const session = useSession();
  const returnTo = useCurrentPath();
  const [name, setName] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('planned');
  const [description, setDescription] = useState('');
  const [currentState, setCurrentState] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const command = useRef<{ key: string; fingerprint: string } | null>(null);
  const nameField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameField.current?.focus();
  }, []);

  const busy = save.kind === 'saving';
  const nameError = submitted && name.trim().length === 0;

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy) {
      return;
    }
    setSubmitted(true);
    if (name.trim().length === 0) {
      nameField.current?.focus();
      return;
    }
    const input: CreateProjectInput = {
      name: name.trim(),
      status,
      description: normalizeOptionalText(description),
      currentState: normalizeOptionalText(currentState),
    };
    const fingerprint = JSON.stringify(input);

    // Reuse the key only for exactly the content it was minted for.
    if (command.current === null || command.current.fingerprint !== fingerprint) {
      command.current = { key: newIdempotencyKey(), fingerprint };
    }
    const { key } = command.current;

    setSave({ kind: 'saving' });
    void (async () => {
      try {
        const outcome = await createProject(input, key);
        switch (outcome.result) {
          case 'created':
            command.current = null;
            onCreated(outcome.project);
            return;
          case 'rejected':
            setSave({ kind: 'error', message: REJECTED_MESSAGE });
            return;
          case 'conflict':
            setSave({ kind: 'error', message: CONFLICT_MESSAGE });
            return;
          default:
            setSave({ kind: 'error', message: FAILED_MESSAGE });
        }
      } catch (error) {
        if (isUnauthorized(error)) {
          // The session expired during the form: lock the panel and come back
          // to this list after the next login.
          session.requireLogin(returnTo);
          return;
        }
        setSave({ kind: 'error', message: FAILED_MESSAGE });
      }
    })();
  };

  return (
    <form className="pm-card pm-add-form" onSubmit={submit} noValidate aria-labelledby="add-h">
      <div className="pm-add-form__head">
        <h2 id="add-h" className="pm-add-form__title">
          Nowy projekt
        </h2>
      </div>

      <div className="pm-add-form__row">
        <div className="pm-field">
          <label htmlFor="project-name">Nazwa</label>
          <input
            ref={nameField}
            id="project-name"
            name="name"
            value={name}
            placeholder="np. Aplikacja do nauki hiszpańskiego"
            aria-invalid={nameError}
            aria-describedby={nameError ? 'project-name-error' : undefined}
            className="pm-input"
            onChange={(event) => setName(event.target.value)}
          />
          {nameError && (
            <p id="project-name-error" className="pm-field__error">
              Podaj nazwę projektu, żeby go zapisać.
            </p>
          )}
        </div>

        <div className="pm-field">
          <label htmlFor="project-status">Status</label>
          <select
            id="project-status"
            name="status"
            value={status}
            className="pm-input"
            onChange={(event) => setStatus(event.target.value as ProjectStatus)}
          >
            {PROJECT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="pm-field">
        <label htmlFor="project-description">
          Opis <span className="pm-field__hint">Opcjonalnie – czego dotyczy projekt?</span>
        </label>
        <textarea
          id="project-description"
          name="description"
          rows={2}
          value={description}
          placeholder="np. Aplikacja webowa do codziennych powtórek słówek"
          className="pm-input"
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div className="pm-field">
        <label htmlFor="project-state">
          Bieżący stan <span className="pm-field__hint">Opcjonalnie – gdzie jesteś teraz?</span>
        </label>
        <textarea
          id="project-state"
          name="currentState"
          rows={2}
          value={currentState}
          placeholder="np. Mam działający prototyp, brakuje logowania"
          className="pm-input"
          onChange={(event) => setCurrentState(event.target.value)}
        />
      </div>

      {save.kind === 'error' && (
        <div role="alert" className="pm-form-error">
          <span className="pm-form-error__icon">
            <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span>{save.message}</span>
        </div>
      )}

      <div className="pm-add-form__actions">
        <button
          type="button"
          className="pm-btn pm-btn--secondary pm-focus pm-press"
          aria-disabled={busy}
          onClick={busy ? undefined : onCancel}
        >
          Anuluj
        </button>
        <button
          type="submit"
          className="pm-btn pm-btn--primary pm-focus pm-press"
          aria-disabled={busy}
        >
          {busy ? 'Zapisywanie…' : 'Dodaj i otwórz kartę'}
        </button>
      </div>
    </form>
  );
}

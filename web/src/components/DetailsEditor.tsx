import { useRef, useState, type ReactElement } from 'react';
import { Link2, Plus, Trash2 } from 'lucide-react';
import { Counter } from './Counter';
import { TechnologyChips } from './Technologies';
import { TEXT_MAX_CHARACTERS, type DetailsDraft, type LinkDraft } from './cardEditing';
import { hasTechnology, technologiesError } from './technologyList';
import { KNOWN_TECHNOLOGIES } from './technologyLogos';

/**
 * The one editor of the "Technologie i szczegóły" section.
 *
 * The three parts share a version, so they are saved together. A technology that
 * was typed but not added yet is part of the draft and is saved with the rest.
 */
export function DetailsEditor({
  value,
  disabled,
  onChange,
  invalid,
  errorId,
}: {
  value: DetailsDraft;
  disabled: boolean;
  onChange: (value: DetailsDraft) => void;
  invalid: boolean;
  errorId: string | undefined;
}): ReactElement {
  const setLink = (index: number, change: LinkDraft): void => {
    onChange({
      ...value,
      links: value.links.map((link, position) => (position === index ? change : link)),
    });
  };

  const technologyRef = useRef<HTMLInputElement | null>(null);
  /** What the last add or remove did; a refused duplicate is also shown. */
  const [note, setNote] = useState<{ readonly text: string; readonly visible: boolean } | null>(null);

  const addTechnology = (): void => {
    const name = value.pendingTechnology.trim();
    technologyRef.current?.focus();
    if (disabled || name.length === 0) {
      return;
    }
    if (hasTechnology(value.technologies, name)) {
      setNote({ text: `${name} jest już na liście.`, visible: true });
      technologyRef.current?.select();
      return;
    }
    const technologies = [...value.technologies, name];
    const error = technologiesError(technologies);
    if (error !== null) {
      setNote({ text: error, visible: true });
      return;
    }
    onChange({ ...value, technologies, pendingTechnology: '' });
    setNote({ text: `Dodano: ${name}.`, visible: false });
  };

  const removeTechnology = (name: string): void => {
    onChange({ ...value, technologies: value.technologies.filter((entry) => entry !== name) });
    setNote({ text: `Usunięto: ${name}.`, visible: false });
    // The removed button is gone, so the field next to the list takes focus.
    technologyRef.current?.focus();
  };

  return (
    <div className="pm-details-editor">
      {value.technologies.length > 0 && (
        <TechnologyChips names={value.technologies} disabled={disabled} onRemove={removeTechnology} />
      )}
      <div>
        <div className="pm-tech-add">
          <div className="pm-field">
            <label htmlFor="card-technology">Dodaj technologię</label>
            <input
              ref={technologyRef}
              id="card-technology"
              className="pm-input"
              list="card-technology-known"
              autoComplete="off"
              placeholder="np. PostgreSQL"
              value={value.pendingTechnology}
              readOnly={disabled}
              aria-describedby={note?.visible === true ? 'card-technology-note' : undefined}
              onChange={(event) => {
                onChange({ ...value, pendingTechnology: event.target.value });
                setNote(null);
              }}
              onKeyDown={(event) => {
                // ⌘/Ctrl+Enter still saves the whole section.
                if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  addTechnology();
                }
              }}
            />
            <datalist id="card-technology-known">
              {KNOWN_TECHNOLOGIES.filter((name) => !hasTechnology(value.technologies, name)).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <button
            type="button"
            className="pm-btn pm-btn--secondary pm-focus pm-press"
            aria-disabled={disabled}
            onClick={addTechnology}
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            Dodaj
          </button>
        </div>
        <p
          id="card-technology-note"
          role="status"
          className={note?.visible === true ? 'pm-field__hint pm-tech-add__note' : 'pm-sr-only'}
        >
          {note?.text ?? ''}
        </p>
      </div>
      <div className="pm-field">
        <label htmlFor="card-field-details">
            Szczegóły <span className="pm-field__hint">opcjonalnie</span>
          </label>
        <textarea
          id="card-field-details"
          className="pm-input pm-editor__textarea"
          rows={4}
          placeholder="np. gałąź robocza, środowisko, ważne uwagi"
          value={value.text}
          readOnly={disabled}
          onChange={(event) => onChange({ ...value, text: event.target.value })}
          aria-invalid={invalid}
          aria-describedby={errorId ?? 'card-field-details-hint'}
        />
        <div className="pm-editor__hint">
          <span className="pm-field__hint" id="card-field-details-hint">
            Wyczyszczenie usuwa ten tekst.
          </span>
          <Counter value={value.text} max={TEXT_MAX_CHARACTERS} />
        </div>
      </div>

      <fieldset className="pm-link-editor">
        <legend className="pm-link-editor__legend">Linki</legend>
        {value.links.length === 0 && (
          <p className="pm-field__hint">Brak linków. Dodaj link z etykietą i pełnym adresem.</p>
        )}
        {value.links.map((link, index) => (
          <div className="pm-link-editor__row" key={index}>
            <span className="pm-link-editor__icon" aria-hidden="true">
              <Link2 size={15} strokeWidth={1.5} />
            </span>
            <div className="pm-field">
              <label htmlFor={`card-link-label-${index}`}>
                Etykieta <span className="pm-field__hint">np. Repozytorium</span>
              </label>
              <input
                id={`card-link-label-${index}`}
                className="pm-input"
                value={link.label}
                readOnly={disabled}
                onChange={(event) => setLink(index, { ...link, label: event.target.value })}
              />
            </div>
            <div className="pm-field">
              <label htmlFor={`card-link-url-${index}`}>
                Adres <span className="pm-field__hint">http:// lub https://</span>
              </label>
              <input
                id={`card-link-url-${index}`}
                className="pm-input"
                inputMode="url"
                value={link.url}
                readOnly={disabled}
                onChange={(event) => setLink(index, { ...link, url: event.target.value })}
              />
            </div>
            <button
              type="button"
              className="pm-icon-btn pm-focus pm-press pm-link-editor__remove"
              aria-label={`Usuń link: ${link.label.trim().length > 0 ? link.label.trim() : 'bez etykiety'}`}
              aria-disabled={disabled}
              onClick={
                disabled
                  ? undefined
                  : () => onChange({ ...value, links: value.links.filter((_, position) => position !== index) })
              }
            >
              <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="pm-btn pm-btn--secondary pm-focus pm-press"
            aria-disabled={disabled}
            onClick={
              disabled
                ? undefined
                : () => onChange({ ...value, links: [...value.links, { label: '', url: '' }] })
            }
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            Dodaj link
          </button>
        </div>
      </fieldset>
    </div>
  );
}

import type { ReactNode } from 'react';
import type { ProjectDetails, ProjectFieldValue } from '../api';
import { isLinkAddress, linkHost } from '../format';
import type { DraftValue, EditableField } from './cardEditing';

/** The card field labels, in the order S-003 presents their sections. */
export const FIELD_LABELS: Record<EditableField, string> = {
  name: 'Nazwa',
  description: 'Opis',
  currentState: 'Bieżący stan',
  plan: 'Plan',
  details: 'Szczegóły i linki',
};

/** The text a field shows when it holds nothing, in the S-003 wording. */
const EMPTY_TEXT: Record<EditableField, string> = {
  name: 'Brak nazwy.',
  description: 'Brak opisu.',
  currentState: 'Nie opisano jeszcze, gdzie jest projekt.',
  plan: 'Plan jest opcjonalny. Możesz prowadzić same kroki.',
  details: 'Brak szczegółów i linków.',
};

function isDetails(value: DraftValue | ProjectFieldValue | null): value is ProjectDetails {
  return typeof value === 'object' && value !== null;
}

/**
 * Renders one field's value as text.
 *
 * Stored text is always shown as text, never as markup; a link row shows only
 * its label and the domain of its validated address. The same renderer serves
 * the saved value and both versions in a conflict, so the comparison shows
 * exactly what is stored.
 */
export function CardValue({
  field,
  value,
  emptyText = false,
}: {
  field: EditableField;
  value: DraftValue | ProjectFieldValue;
  /** Whether to fall back to the section's approved empty sentence. */
  emptyText?: boolean;
}): ReactNode {
  if (field === 'details') {
    const details = isDetails(value) ? value : { text: null, links: [] };
    const text = details.text;
    const links = details.links;
    if ((text === null || text.length === 0) && links.length === 0) {
      return emptyText ? <p className="pm-section__empty">{EMPTY_TEXT.details}</p> : null;
    }
    return (
      <>
        {text !== null && text.length > 0 && <p className="pm-section__body">{text}</p>}
        {links.length > 0 && (
          <ul className="pm-link-list">
            {links.map((link, index) => (
              <li key={`${link.url}-${index}`}>
                {isLinkAddress(link.url) ? (
                  <a
                    className="pm-link-row pm-focus"
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    <span className="pm-link-row__label">{link.label}</span>
                    <span className="pm-link-row__host">{linkHost(link.url)}</span>
                  </a>
                ) : (
                  // A stored address the rules no longer accept is shown as text:
                  // it is never handed to the browser as a link target.
                  <span className="pm-link-row">
                    <span className="pm-link-row__label">{link.label}</span>
                    <span className="pm-link-row__host">adres nieprawidłowy</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  const text = typeof value === 'string' ? value : '';
  if (text.length === 0) {
    return emptyText ? <p className="pm-section__empty">{EMPTY_TEXT[field]}</p> : null;
  }
  return <p className="pm-section__body">{text}</p>;
}

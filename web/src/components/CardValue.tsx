import type { ReactNode } from 'react';
import { Link2 } from 'lucide-react';
import type { ProjectDetails, ProjectFieldValue } from '../api';
import { isLinkAddress, linkHost } from '../format';
import type { DetailsDraft, DraftValue, EditableField } from './cardEditing';
import { LogoIcon, TechnologyChips } from './Technologies';
import { withPendingTechnology } from './technologyList';
import { GITHUB_LOGO_PATH } from './technologyLogos';

/** The card field labels, in the order S-003 presents their sections. */
export const FIELD_LABELS: Record<EditableField, string> = {
  name: 'Nazwa',
  description: 'Opis',
  currentState: 'Bieżący stan',
  plan: 'Plan',
  details: 'Technologie i szczegóły',
};

/** The text a field shows when it holds nothing, in the S-003 wording. */
const EMPTY_TEXT: Record<EditableField, string> = {
  name: 'Brak nazwy.',
  description: 'Brak opisu.',
  currentState: 'Nie opisano jeszcze, gdzie jest projekt.',
  plan: 'Plan jest opcjonalny. Możesz prowadzić same kroki.',
  details: 'Brak technologii, szczegółów i linków.',
};

function isDetails(value: DraftValue | ProjectFieldValue | null): value is ProjectDetails | DetailsDraft {
  return typeof value === 'object' && value !== null;
}

/** The icon before a link: the GitHub logo for a repository there, a link otherwise. */
function LinkIcon({ url }: { url: string }): ReactNode {
  const host = linkHost(url);
  return (
    <span className="pm-link-row__icon" aria-hidden="true">
      {host === 'github.com' || host === 'www.github.com' ? (
        <LogoIcon path={GITHUB_LOGO_PATH} size={16} />
      ) : (
        <Link2 size={16} strokeWidth={1.5} />
      )}
    </span>
  );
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
    const details = isDetails(value) ? value : { text: null, links: [], technologies: [] };
    const text = details.text;
    const links = details.links;
    // A draft may hold a name that was typed but not added; a save includes it.
    const pending = 'pendingTechnology' in details ? (details as DetailsDraft).pendingTechnology : '';
    const technologies = withPendingTechnology(details.technologies, pending);
    const hasText = text !== null && text.length > 0;
    const hasMain = hasText || technologies.length > 0;
    if (!hasMain && links.length === 0) {
      return emptyText ? <p className="pm-section__empty">{EMPTY_TEXT.details}</p> : null;
    }
    return (
      <div className={hasMain && links.length > 0 ? 'pm-details pm-details--split' : 'pm-details'}>
        {hasMain && (
          <div className="pm-details__main">
            {technologies.length > 0 && <TechnologyChips names={technologies} />}
            {hasText && <p className="pm-section__body">{text}</p>}
          </div>
        )}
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
                    <LinkIcon url={link.url} />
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
      </div>
    );
  }

  const text = typeof value === 'string' ? value : '';
  if (text.length === 0) {
    return emptyText ? <p className="pm-section__empty">{EMPTY_TEXT[field]}</p> : null;
  }
  return <p className="pm-section__body">{text}</p>;
}

import { PROJECT_STATUSES, type ProjectChange, type ProjectField, type ProjectStatus } from '../api';
import { STATUS_LABELS } from '../format';

/**
 * The one place the panel turns a stored change into the sentence it shows.
 *
 * The dashboard card footer, the "Ostatnia aktywność" row and the list's last
 * change column all read the same projection, so they use the same wording and can
 * never describe the same operation differently. Every sentence names only what
 * the stored record evidences; where a record keeps no description (a rename, a
 * plan write), the sentence names the confirmed operation itself.
 */

const FIELD_LABELS: Record<ProjectField, string> = {
  name: 'nazwę',
  description: 'opis',
  currentState: 'bieżący stan',
  plan: 'plan',
  details: 'technologie i szczegóły',
  status: 'status',
};

/** The field name as a sentence uses it: "Zmieniono bieżący stan". */
export function changeFieldLabel(field: ProjectField): string {
  return FIELD_LABELS[field];
}

/**
 * Shortens stored text for a one-or-two-line sentence.
 *
 * The stored text is never rewritten in place; this only cuts the displayed copy
 * and leaves the full record in the row's title, so a long entry never pushes the
 * layout and never loses information silently.
 */
function shorten(value: string, limit: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= limit) {
    return collapsed;
  }
  return `${collapsed.slice(0, limit - 1).trimEnd()}…`;
}

const STATUS_SET: ReadonlySet<string> = new Set(PROJECT_STATUSES);

/** The stored status a field write recorded, when it still is one of the four. */
function storedStatus(value: string | null): string | null {
  return value !== null && STATUS_SET.has(value) ? STATUS_LABELS[value as ProjectStatus] : null;
}

/**
 * The change as one sentence, without the author and the time.
 *
 * A status write names the value its recorded result still carries, which is what
 * the approved mock-up shows ("Zmieniono status na Wstrzymany"). A write whose
 * stored result the register does not keep as plain text answers the operation
 * alone rather than guessing a value.
 */
export function changeText(change: ProjectChange): string {
  switch (change.kind) {
    case 'created':
      return 'Utworzono projekt';
    case 'field': {
      if (change.field === null) {
        return 'Zmieniono projekt';
      }
      if (change.field === 'status') {
        const status = storedStatus(change.fieldValue);
        return status === null ? 'Zmieniono status projektu' : `Zmieniono status na ${status}`;
      }
      if (change.field === 'name' && change.fieldValue !== null) {
        return `Zmieniono nazwę na „${shorten(change.fieldValue, 80)}”`;
      }
      return `Zmieniono ${changeFieldLabel(change.field)}`;
    }
    case 'stepAdded':
      return change.stepText === null
        ? 'Dodano krok'
        : `Dodano krok „${shorten(change.stepText, 80)}”`;
    case 'stepUpdated':
      return change.stepText === null
        ? 'Zmieniono treść kroku'
        : `Zmieniono krok „${shorten(change.stepText, 80)}”`;
    case 'stepStarted':
      return change.stepText === null
        ? 'Rozpoczęto krok'
        : `Rozpoczęto krok „${shorten(change.stepText, 80)}”`;
    case 'stepDone':
      return change.stepText === null
        ? 'Oznaczono krok jako wykonany'
        : `Oznaczono krok „${shorten(change.stepText, 80)}” jako wykonany`;
    case 'stepOrder':
      return 'Zmieniono kolejność kroków';
    case 'historyEntry':
      return change.text === null
        ? 'Dodano wpis do historii'
        : `Wpis: ${shorten(change.text, 120)}`;
    case 'historyCorrection':
      return change.text === null
        ? 'Skorygowano wpis w historii'
        : `Skorygowano wpis: ${shorten(change.text, 120)}`;
  }
}

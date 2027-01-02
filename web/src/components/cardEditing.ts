import type {
  ProjectCardView,
  ProjectDetails,
  ProjectFieldValue,
  ProjectFieldVersion,
  ProjectStatus,
} from '../api';
import { isLinkAddress } from '../format';
import { technologiesError, withPendingTechnology } from './technologyList';
import { countCharacters } from './text';
import { mergeHistory } from './historyEditing';
import { mergeCardSteps } from './stepEditing';

/**
 * The editing model of the card.
 *
 * A draft is the owner's unsaved text plus the version it was read from, so the
 * command can present exactly that version. A conflict keeps the server's value
 * and version of the same field next to the draft, and a failed save keeps the
 * draft and the key it was sent with, so the retry repeats the same command.
 */

/** The fields an editor writes; the status has its own menu and command. */
export type EditableField = Exclude<import('../api').ProjectField, 'status'>;

/** Upper bounds, matching the server contract. */
export const NAME_MAX_CHARACTERS = 200;
export const TEXT_MAX_CHARACTERS = 4000;
export const LINK_LABEL_MAX_CHARACTERS = 200;
export const LINK_URL_MAX_CHARACTERS = 4000;

/** One idempotency key and the command it was minted for. */
export interface CommandKey {
  readonly key: string;
  readonly fingerprint: string;
}

/** The server's current value and version of one field. */
export interface ServerFieldState {
  readonly value: ProjectFieldValue;
  readonly version: ProjectFieldVersion;
}

/** One link as the editor holds it, before trimming. */
export interface LinkDraft {
  label: string;
  url: string;
}

/** The details section in editor form. */
export interface DetailsDraft {
  text: string;
  links: LinkDraft[];
  technologies: readonly string[];
  /** A typed name the owner has not added yet; saving adds it. */
  pendingTechnology: string;
}

export type DraftValue = string | DetailsDraft;

/**
 * What the editor is doing.
 *
 * `failed` keeps the draft and is the only phase that offers "Ponów"; `conflict`
 * keeps the server's newer value so the owner can compare before deciding.
 * `retryable` is false for a command the server refused because of its content,
 * so repeating it unchanged cannot succeed.
 */
export type DraftPhase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'failed'; readonly message: string; readonly retryable: boolean }
  | { readonly kind: 'conflict'; readonly server: ServerFieldState };

export interface FieldDraft {
  readonly value: DraftValue;
  /** The version the next command presents. */
  readonly baseVersion: number;
  readonly command: CommandKey | null;
  readonly phase: DraftPhase;
  /** The draft kept as a reference after "Edytuj na bazie nowszej". */
  readonly reference: DraftValue | null;
}

/** Trims one optional text exactly as the server normalizes it. */
export function trimOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** The editor model of one card field, as the card currently stores it. */
export function draftValueFromCard(field: EditableField, card: ProjectCardView): DraftValue {
  switch (field) {
    case 'name':
      return card.name;
    case 'description':
      return card.description ?? '';
    case 'currentState':
      return card.currentState ?? '';
    case 'plan':
      return card.plan ?? '';
    case 'details':
      return detailsDraftOf(card.details);
  }
}

/** The editor model of a value the server sent with a conflict. */
export function draftValueFromServer(field: EditableField, value: ProjectFieldValue): DraftValue {
  if (field === 'details') {
    return detailsDraftOf(value as ProjectDetails);
  }
  return typeof value === 'string' ? value : '';
}

function detailsDraftOf(details: ProjectDetails): DetailsDraft {
  return {
    text: details.text ?? '',
    links: details.links.map((link) => ({ label: link.label, url: link.url })),
    technologies: details.technologies,
    pendingTechnology: '',
  };
}

/**
 * The link rows that carry anything.
 *
 * A row the owner added and left completely blank is dropped instead of being
 * refused: it was never a link, so an empty new row must not block saving the
 * rest of the section. A row with only a label or only an address still fails its
 * own rule, because the owner clearly meant to add that one.
 */
function filledLinks(details: DetailsDraft): readonly LinkDraft[] {
  return details.links.filter(
    (link) => link.label.trim().length > 0 || link.url.trim().length > 0,
  );
}

/**
 * The JSON value one draft sends.
 *
 * The name is trimmed and required; the other texts are trimmed and an empty
 * one becomes `null`; the details section sends its text, links and technologies in
 * the editor's order, so the server can keep that order as written.
 */
export function apiValueOf(field: EditableField, value: DraftValue): unknown {
  if (field === 'details') {
    const details = value as DetailsDraft;
    return {
      text: trimOrNull(details.text),
      links: filledLinks(details).map((link) => ({ label: link.label.trim(), url: link.url.trim() })),
      technologies: withPendingTechnology(details.technologies, details.pendingTechnology),
    };
  }
  const text = value as string;
  return field === 'name' ? text.trim() : trimOrNull(text);
}

/** Why one text field may not be saved, or `null` when it may. */
export function textFieldError(field: EditableField, value: string): string | null {
  if (field === 'name') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return 'Podaj nazwę projektu, żeby ją zapisać.';
    }
    if (countCharacters(trimmed) > NAME_MAX_CHARACTERS) {
      return `Nazwa może mieć najwyżej ${NAME_MAX_CHARACTERS} znaków.`;
    }
    return null;
  }
  if (countCharacters(value.trim()) > TEXT_MAX_CHARACTERS) {
    return `Tekst może mieć najwyżej ${TEXT_MAX_CHARACTERS} znaków.`;
  }
  return null;
}

/** Why one link row may not be saved, or `null` when it may. */
export function linkError(link: LinkDraft): string | null {
  const label = link.label.trim();
  if (label.length === 0) {
    return 'Podaj etykietę linku.';
  }
  if (countCharacters(label) > LINK_LABEL_MAX_CHARACTERS) {
    return `Etykieta może mieć najwyżej ${LINK_LABEL_MAX_CHARACTERS} znaków.`;
  }
  const url = link.url.trim();
  if (url.length === 0) {
    return 'Podaj pełny adres linku.';
  }
  if (countCharacters(url) > LINK_URL_MAX_CHARACTERS) {
    return `Adres może mieć najwyżej ${LINK_URL_MAX_CHARACTERS} znaków.`;
  }
  if (!isLinkAddress(url)) {
    return 'Adres musi zaczynać się od http:// lub https://.';
  }
  return null;
}

/** Why the details section may not be saved, or `null` when it may. */
export function detailsError(value: DetailsDraft): string | null {
  const listError = technologiesError(
    withPendingTechnology(value.technologies, value.pendingTechnology),
  );
  if (listError !== null) {
    return listError;
  }
  if (countCharacters(value.text.trim()) > TEXT_MAX_CHARACTERS) {
    return `Tekst może mieć najwyżej ${TEXT_MAX_CHARACTERS} znaków.`;
  }
  for (const link of filledLinks(value)) {
    const error = linkError(link);
    if (error !== null) {
      return error;
    }
  }
  return null;
}

/**
 * The card with one field replaced by the server's value and version.
 *
 * Used for the answer that comes with a conflict: the panel shows exactly the
 * value and version the server reported for that one field, without pretending
 * to know the state of any other field.
 */
export function applyServerValue(
  card: ProjectCardView,
  field: import('../api').ProjectField,
  value: ProjectFieldValue,
  version: ProjectFieldVersion,
): ProjectCardView {
  const versions = { ...card.versions, [field]: version };
  switch (field) {
    case 'name':
      return { ...card, name: value as string, versions };
    case 'status':
      return { ...card, status: value as ProjectStatus, versions };
    case 'description':
      return { ...card, description: value as string | null, versions };
    case 'currentState':
      return { ...card, currentState: value as string | null, versions };
    case 'plan':
      return { ...card, plan: value as string | null, versions };
    case 'details':
      return { ...card, details: value as ProjectDetails, versions };
  }
}

/**
 * Folds a fresh read of the card into the one on screen.
 *
 * Each field is taken from the answer only when its version is at least the one
 * already shown, so a confirmed save refreshes the card without ever stepping
 * back a newer value another response already delivered. Unsaved drafts live
 * outside the card, so no draft is touched here.
 *
 * The steps follow their own versions: `mergeCardSteps` keeps the newer order and
 * every newer step, and the history follows each entry's version through
 * `mergeHistory`, so a field answer can never roll either back.
 */
export function mergeCard(current: ProjectCardView, incoming: ProjectCardView): ProjectCardView {
  // A late answer from another project must never rewrite this card's identity
  // or fold that project's fields, steps or history into the open view.
  if (current.id !== incoming.id) {
    return current;
  }
  let merged: ProjectCardView = { ...current, id: incoming.id };
  const fields = ['name', 'description', 'currentState', 'plan', 'details', 'status'] as const;
  for (const field of fields) {
    if (incoming.versions[field].version < current.versions[field].version) {
      continue;
    }
    merged = applyServerValue(
      merged,
      field,
      fieldValueOfCard(incoming, field),
      incoming.versions[field],
    );
  }
  const withMetadata: ProjectCardView = {
    ...merged,
    createdAt: incoming.createdAt ?? current.createdAt,
    createdBy: incoming.createdBy ?? current.createdBy,
    createdByType: incoming.createdByType ?? current.createdByType,
    createdByName: incoming.createdByName ?? current.createdByName,
    source: incoming.source ?? current.source,
  };
  return mergeHistory(mergeCardSteps(withMetadata, incoming), incoming);
}

function fieldValueOfCard(card: ProjectCardView, field: import('../api').ProjectField): ProjectFieldValue {
  switch (field) {
    case 'name':
      return card.name;
    case 'status':
      return card.status;
    case 'description':
      return card.description;
    case 'currentState':
      return card.currentState;
    case 'plan':
      return card.plan;
    case 'details':
      return card.details;
  }
}

/**
 * The command key for one submission.
 *
 * The same content on the same base version keeps the previous key, so a retry
 * after a lost answer repeats the same command. A changed value or a newer base
 * version is a new command and gets a new key.
 */
export function commandKeyFor(
  previous: CommandKey | null,
  fingerprint: string,
  mint: () => string,
): CommandKey {
  if (previous !== null && previous.fingerprint === fingerprint) {
    return previous;
  }
  return { key: mint(), fingerprint };
}

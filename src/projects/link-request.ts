import { createHash } from 'node:crypto';
import type { ProjectLink } from './project.js';

/**
 * The normal form of one link command.
 *
 * The panel edits the whole "Szczegóły i linki" section at once, but an agent
 * changes one link of an existing list. The rules that decide which link is
 * meant, and what the list becomes, live here so the MCP adapter, the
 * fingerprint and the stored result all agree on one command.
 *
 * A command always names what it does: `add` appends one link, `update`
 * replaces the element at one position and `remove` deletes it. Nothing else in
 * the list — neither another link nor the section text — is part of the command,
 * so the caller cannot rewrite the section through this operation.
 */

/** The three explicit actions one link command can name. */
export const LINK_ACTIONS = ['add', 'update', 'remove'] as const;

export type LinkAction = (typeof LINK_ACTIONS)[number];

export function isLinkAction(value: unknown): value is LinkAction {
  return typeof value === 'string' && (LINK_ACTIONS as readonly string[]).includes(value);
}

/**
 * One exact element of the stored list: its position and the pair it holds.
 *
 * The position alone stops being enough as soon as the list changes, and the
 * pair alone is ambiguous when the same address is stored twice — which the
 * panel allows. Naming both is what makes a change target exactly one element.
 */
export interface LinkTarget {
  readonly position: number;
  readonly label: string;
  readonly url: string;
}

/**
 * One normalized link command.
 *
 * `link` is the new element of `add` and `update`; `target` is the element of
 * `update` and `remove`. The reader refuses a command that carries a field its
 * action does not use, so a combination the stored list could not answer is
 * never even attempted.
 */
export interface LinkCommand {
  readonly action: LinkAction;
  readonly expectedVersion: number;
  readonly link: ProjectLink | null;
  readonly target: LinkTarget | null;
}

/**
 * What one command produced from the current list.
 *
 * `already_present`, `url_conflict` and `target_mismatch` are answers, not
 * failures of the request: the first says the list already holds exactly this
 * link, the second that the same address is already stored under another label,
 * the third that no element at that position holds exactly that pair. None of
 * them changes the list, and each one tells the caller what to do next.
 */
export type LinkCommandResult =
  | { readonly result: 'applied'; readonly links: readonly ProjectLink[] }
  | { readonly result: 'already_present' }
  | {
      readonly result: 'url_conflict';
      /**
       * Every stored element that already holds the same address.
       *
       * The list may hold several, because the panel lets the owner store one
       * address more than once; all of them are named so the owner can point at
       * the exact element to change.
       */
      readonly conflicts: readonly LinkTarget[];
    }
  | { readonly result: 'target_mismatch' };

function sameLink(left: ProjectLink, right: ProjectLink): boolean {
  return left.label === right.label && left.url === right.url;
}

/** Every stored element that holds one address, with its position. */
function elementsWithUrl(links: readonly ProjectLink[], url: string): LinkTarget[] {
  const found: LinkTarget[] = [];
  links.forEach((link, position) => {
    if (link.url === url) {
      found.push({ position, label: link.label, url: link.url });
    }
  });
  return found;
}

/** The stored element a target names, or `undefined` when it names none. */
function targetOf(links: readonly ProjectLink[], target: LinkTarget): ProjectLink | undefined {
  if (target.position >= links.length) {
    return undefined;
  }
  const stored = links[target.position];
  if (stored === undefined || stored.label !== target.label || stored.url !== target.url) {
    return undefined;
  }
  return stored;
}

/**
 * Computes the list one command produces, without writing anything.
 *
 * The list keeps its order: `add` appends, `update` replaces in place and
 * `remove` deletes one element and leaves the others where they were.
 *
 * An addition answers in three distinguishable ways. The exact pair the list
 * already holds is `already_present`, a no-op. The same normalized address under
 * another label is `url_conflict`, which names the stored elements so the owner
 * can decide whether one of them should be changed instead: the agent must not
 * relabel an existing link on its own, and the list must not gain a second entry
 * for one location. Only an address the list does not hold at all is appended.
 *
 * A change or a removal names exactly one stored element, so it never has to
 * guess between two equal addresses. A change that names the element's own pair
 * again is the no-op it is, and so is a pair the list already holds at another
 * position. Relabelling that exact element while keeping its own address is an
 * ordinary change of that element: it introduces no new entry for the location,
 * so a second element that already holds the same address does not block it.
 * Moving an element onto another element's address is the conflict an addition
 * would meet.
 */
export function computeLinkChange(
  current: readonly ProjectLink[],
  command: LinkCommand,
): LinkCommandResult {
  switch (command.action) {
    case 'add': {
      const link = command.link;
      if (link === null) {
        return { result: 'target_mismatch' };
      }
      if (current.some((entry) => sameLink(entry, link))) {
        return { result: 'already_present' };
      }
      const conflicts = elementsWithUrl(current, link.url);
      if (conflicts.length > 0) {
        return { result: 'url_conflict', conflicts };
      }
      return { result: 'applied', links: [...current, link] };
    }
    case 'update': {
      const link = command.link;
      const target = command.target;
      const stored = target === null ? undefined : targetOf(current, target);
      if (link === null || target === null || stored === undefined) {
        return { result: 'target_mismatch' };
      }
      // The exact pair already sits at the named position: there is nothing to
      // change, so the command is the no-op it is and never opens a form or
      // bumps the section version.
      if (sameLink(stored, link)) {
        return { result: 'already_present' };
      }
      // A pair the list already holds elsewhere is the same no-op. The element's
      // own current pair is not "elsewhere": relabelling it is the change asked
      // for, so the stored element itself is excluded from that comparison.
      const alreadyStored = current.some(
        (entry, position) => position !== target.position && sameLink(entry, link),
      );
      if (alreadyStored) {
        return { result: 'already_present' };
      }
      // Keeping the element's own address never adds a second entry for that
      // location, even when another element holds it too: that is exactly the
      // relabelling of one occurrence of a repeated address. Only an address
      // taken from elsewhere is the ambiguity an addition would meet.
      if (link.url !== stored.url) {
        const conflicts = elementsWithUrl(current, link.url).filter(
          (entry) => entry.position !== target.position,
        );
        if (conflicts.length > 0) {
          return { result: 'url_conflict', conflicts };
        }
      }
      return {
        result: 'applied',
        links: current.map((entry, position) => (position === target.position ? link : entry)),
      };
    }
    case 'remove': {
      const target = command.target;
      if (target === null || targetOf(current, target) === undefined) {
        return { result: 'target_mismatch' };
      }
      return {
        result: 'applied',
        links: current.filter((_entry, position) => position !== target.position),
      };
    }
  }
}

/**
 * Stable digest of one normalized link command.
 *
 * It names the project, the operation, the action, the version the list was
 * read at, the exact target and the exact new link. It never depends on the
 * list as it stands later, so a retry after a lost answer recognises its own
 * command, while another action, target or link under the same key is refused.
 */
export function fingerprintLinkCommand(projectId: string, command: LinkCommand): string {
  const canonical = JSON.stringify([
    projectId,
    'change_project_link',
    command.action,
    command.expectedVersion,
    command.target === null
      ? null
      : [command.target.position, command.target.label, command.target.url],
    command.link === null ? null : [command.link.label, command.link.url],
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

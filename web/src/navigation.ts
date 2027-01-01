import { useLocation } from 'react-router-dom';

/** The source view a card was opened from, when it was opened from the panel. */
export type CardSource = 'dashboard' | 'list' | 'tasks';

/** The router state carried by a card link, so the card knows where to return. */
export interface CardLinkState {
  readonly cardFrom: CardSource;
}

/**
 * The state a card link carries.
 *
 * The source travels with the navigation instead of the address, so a card has
 * exactly one address whatever view opened it, while the card can still name the
 * view it came from. A direct entry or a refresh carries no state and falls back
 * to the list, which is the documented return target when no source is known.
 */
export function cardLinkState(from: CardSource): CardLinkState {
  return { cardFrom: from };
}

/** The single address of one card, identical from every view. */
export function cardPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

/** Reads the source view of the card currently shown, or `null` when unknown. */
export function useCardSource(): CardSource | null {
  const location = useLocation();
  const state: unknown = location.state;
  if (typeof state !== 'object' || state === null) {
    return null;
  }
  const source = (state as Record<string, unknown>)['cardFrom'];
  return source === 'dashboard' || source === 'list' || source === 'tasks' ? source : null;
}

/** The view a return link leads to, and the navigation item it marks as current. */
export function returnTarget(source: CardSource | null): { to: string; label: string } {
  switch (source) {
    case 'dashboard':
      return { to: '/', label: 'Dashboard' };
    case 'tasks':
      return { to: '/tasks', label: 'Zadania' };
    default:
      return { to: '/projects', label: 'Wszystkie projekty' };
  }
}

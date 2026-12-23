import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Decodes one pathname so an encoded project id compares with the same route.
 *
 * The browser address bar keeps percent-encoding; the router pathname is usually
 * already decoded. Invalid sequences stay unchanged.
 */
export function normalizePathname(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/** Reads the address the browser shows now, before React has rendered it. */
export function currentBrowserPathname(): string {
  return typeof window === 'undefined' ? '' : window.location.pathname;
}

/**
 * One condition for every card answer: the opening is still active, the attempt
 * is still the latest one, and the browser is still on the initiating route.
 *
 * Mount flags and refs updated on render miss the interval after the address has
 * already changed. The initiating pathname is captured when the opening or the
 * request starts; the browser pathname is read at the moment of the check.
 */
export function isCardOpeningCurrent(options: {
  readonly openingActive: boolean;
  readonly attemptCurrent: boolean;
  readonly initiatingPathname: string;
  readonly browserPathname?: string;
}): boolean {
  const browserPathname = options.browserPathname ?? currentBrowserPathname();
  return (
    options.openingActive &&
    options.attemptCurrent &&
    normalizePathname(browserPathname) === normalizePathname(options.initiatingPathname)
  );
}

/**
 * Marks one mounted opening of a project card.
 *
 * Leaving the card, or opening another project, ends this opening. A late answer
 * from the previous opening must not change the session or the card now on screen,
 * including the moment the address has changed and React has not rendered yet.
 */
export function useCardOpening(projectId: string | undefined): {
  readonly stillOpen: () => boolean;
} {
  const location = useLocation();
  const initiatingPathRef = useRef(location.pathname);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, [projectId]);

  const stillOpen = useCallback((): boolean => {
    return isCardOpeningCurrent({
      openingActive: aliveRef.current && projectId !== undefined,
      attemptCurrent: true,
      initiatingPathname: initiatingPathRef.current,
    });
  }, [projectId]);

  return { stillOpen };
}

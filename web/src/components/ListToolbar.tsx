import { Search } from 'lucide-react';
import type { RefObject } from 'react';
import {
  StatusFilter,
  formatProjectCount,
  type StatusFilterValue,
} from './StatusFilter';

interface ListToolbarProps {
  readonly query: string;
  readonly filter: StatusFilterValue;
  readonly counts: Record<StatusFilterValue, number>;
  /** Rows the combined criteria leave from the loaded registry. */
  readonly resultCount: number;
  readonly onQueryChange: (query: string) => void;
  readonly onFilterChange: (filter: StatusFilterValue) => void;
  /** Changes on every clear, so the filter row reveals its selection again. */
  readonly revealToken: number;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}

/**
 * S-002 above the list: the name search, the status filter with its registry
 * counts and one polite announcement of the result count.
 *
 * The announcement is a separate live region, so typing changes the number the
 * assistive technology reads without taking focus from the field. Everything
 * here works on the registry already in memory; no change sends a request.
 */
export function ListToolbar({
  query,
  filter,
  counts,
  resultCount,
  onQueryChange,
  onFilterChange,
  revealToken,
  inputRef,
}: ListToolbarProps) {
  return (
    <div className="pm-toolbar">
      <div className="pm-toolbar__search pm-search">
        <label htmlFor="project-search" className="pm-sr-only">
          Szukaj po nazwie
        </label>
        <span className="pm-search__icon" aria-hidden="true">
          <Search size={16} strokeWidth={1.5} />
        </span>
        <input
          ref={inputRef}
          id="project-search"
          name="search"
          type="text"
          value={query}
          placeholder="Szukaj po nazwie"
          autoComplete="off"
          spellCheck={false}
          className="pm-input pm-search__input"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </div>

      <StatusFilter
        value={filter}
        counts={counts}
        onChange={onFilterChange}
        revealToken={revealToken}
      />

      <p className="pm-sr-only" role="status">
        {resultCount === 0 ? 'Brak pasujących projektów' : formatProjectCount(resultCount)}
      </p>
    </div>
  );
}

import type { ReactElement } from 'react';
import { countCharacters } from './text';

export function Counter({ value, max }: { value: string; max: number }): ReactElement {
  const used = countCharacters(value.trim());
  return (
    <span className={used > max ? 'pm-counter pm-counter--over' : 'pm-counter'} aria-hidden="true">
      {used}/{max}
    </span>
  );
}

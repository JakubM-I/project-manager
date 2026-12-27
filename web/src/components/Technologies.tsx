import type { CSSProperties, ReactElement } from 'react';
import { X } from 'lucide-react';
import { technologyLogo } from './technologyLogos';

/** One 24-unit logo path in the colour of its surroundings. */
export function LogoIcon({ path, size }: { path: string; size: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function logoColors(light: string | null, dark: string | null): CSSProperties | undefined {
  if (light === null || dark === null) {
    return undefined;
  }
  return { '--pm-logo-light': light, '--pm-logo-dark': dark } as CSSProperties;
}

/** The technologies as named chips, with a remove button each while editing. */
export function TechnologyChips({
  names,
  disabled = false,
  onRemove,
}: {
  names: readonly string[];
  disabled?: boolean;
  onRemove?: (name: string) => void;
}): ReactElement {
  return (
    <ul className="pm-chips" aria-label="Technologie">
      {names.map((name) => {
        const logo = technologyLogo(name);
        return (
          <li
            key={name}
            className={onRemove === undefined ? 'pm-chip' : 'pm-chip pm-chip--edit'}
            style={logo === null ? undefined : logoColors(logo.light, logo.dark)}
          >
            {logo === null ? (
              <span className="pm-chip__letter" aria-hidden="true">
                {[...name][0]?.toUpperCase()}
              </span>
            ) : (
              <LogoIcon path={logo.path} size={18} />
            )}
            <span className="pm-chip__name">{name}</span>
            {onRemove !== undefined && (
              <button
                type="button"
                className="pm-chip__remove pm-focus"
                aria-label={`Usuń technologię: ${name}`}
                aria-disabled={disabled}
                onClick={disabled ? undefined : () => onRemove(name)}
              >
                <X size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

import logos from './techLogos.json';

/**
 * The logos shown next to technology names (asset A-006).
 *
 * A logo without its own colour follows the text colour, so a black mark stays
 * visible in the dark theme. The name is always shown, so a logo is decorative.
 */
export interface TechnologyLogo {
  readonly path: string;
  readonly light: string | null;
  readonly dark: string | null;
}

/** Other common spellings of the known names, in lower case. */
const ALIASES: Readonly<Record<string, string>> = {
  node: 'node.js',
  nodejs: 'node.js',
  'react.js': 'react',
  reactjs: 'react',
  'express.js': 'express',
  expressjs: 'express',
  'vite.js': 'vite',
  sqlite3: 'sqlite',
  'model context protocol': 'mcp',
};

const LOGOS = new Map<string, TechnologyLogo>(
  logos.technologies.map((logo) => [logo.name.toLowerCase(), logo]),
);

/** The names the editor suggests. */
export const KNOWN_TECHNOLOGIES: readonly string[] = logos.technologies.map((logo) => logo.name);

export function technologyLogo(name: string): TechnologyLogo | null {
  const key = name.trim().toLowerCase();
  return LOGOS.get(Object.hasOwn(ALIASES, key) ? (ALIASES[key] ?? key) : key) ?? null;
}

export const GITHUB_LOGO_PATH: string = logos.links.find((logo) => logo.name === 'GitHub')?.path ?? '';

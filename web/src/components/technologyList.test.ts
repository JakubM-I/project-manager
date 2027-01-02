import { describe, expect, it } from 'vitest';
import { apiValueOf, detailsError, type DetailsDraft } from './cardEditing';
import { hasTechnology, technologiesError, withPendingTechnology } from './technologyList';
import { technologyLogo } from './technologyLogos';

describe('technology list (T2-2)', () => {
  it('compares names without letter case and keeps the typed spelling', () => {
    expect(hasTechnology(['React'], ' react ')).toBe(true);
    expect(withPendingTechnology(['React'], 'react')).toEqual(['React']);
    expect(withPendingTechnology(['React'], ' SQLite ')).toEqual(['React', 'SQLite']);
    expect(withPendingTechnology(['React'], '  ')).toEqual(['React']);
  });

  it('refuses what the server refuses', () => {
    expect(technologiesError(['x'.repeat(40)])).toBeNull();
    expect(technologiesError(['x'.repeat(41)])).toContain('40 znaków');
    expect(technologiesError(['a\tb'])).not.toBeNull();
    expect(technologiesError(Array.from({ length: 41 }, (_, index) => `T${index}`))).toContain('40 technologii');
  });

  it('saves a typed name together with the rest of the section', () => {
    const draft: DetailsDraft = { text: ' ', links: [], technologies: ['React'], pendingTechnology: 'Vite' };
    expect(apiValueOf('details', draft)).toEqual({ text: null, links: [], technologies: ['React', 'Vite'] });
    expect(detailsError(draft)).toBeNull();
    expect(detailsError({ ...draft, pendingTechnology: 'x'.repeat(41) })).not.toBeNull();
  });
});

describe('technology logos', () => {
  it('recognizes the Apple project stack and its build and test tools', () => {
    const names = [
      'Swift', 'SwiftUI', 'PDFKit', 'Vision', 'AppKit', 'macOS', 'Xcode', 'XcodeGen',
      'Swift Package Manager', 'Make', 'Swift Testing', 'XCTest', 'GitHub Actions',
    ];
    for (const name of names) {
      expect(technologyLogo(name)?.path, name).toMatch(/^M/);
    }
  });

  it('finds a logo by name and by its other spellings', () => {
    for (const name of ['Node.js', 'node', 'NodeJS']) {
      expect(technologyLogo(name)).toBe(technologyLogo('Node.js'));
    }
    expect(technologyLogo('Node.js')).not.toBeNull();
    expect(technologyLogo('React.js')).toBe(technologyLogo('REACT'));
    expect(technologyLogo('Express.js')).toMatchObject({ light: null, dark: null });
    expect(technologyLogo('constructor')).toBeNull();
    expect(technologyLogo('ZimaOS')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { fingerprintLinkCommand, computeLinkChange, type LinkCommand } from './link-request.js';
import { readLinkCommand } from '../mcp/write.js';

const STORED = [
  { label: 'Repozytorium', url: 'https://github.com/a/b' },
  { label: 'Dokumentacja', url: 'https://example.com/docs' },
  { label: 'Repozytorium', url: 'https://github.com/a/b' },
];

function command(overrides: Partial<LinkCommand> = {}): LinkCommand {
  return {
    action: 'add',
    expectedVersion: 0,
    link: { label: 'Nowy', url: 'https://example.com/new' },
    target: null,
    ...overrides,
  };
}

describe('link command validation', () => {
  it('reads add, update and remove with only the fields each action uses', () => {
    expect(
      readLinkCommand({
        action: 'add',
        expectedVersion: 3,
        link: { label: ' Repozytorium ', url: ' https://github.com/a/b ' },
      }),
    ).toEqual({
      action: 'add',
      expectedVersion: 3,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      target: null,
    });

    expect(
      readLinkCommand({
        action: 'update',
        expectedVersion: 1,
        target: { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
        link: { label: 'Nowe', url: 'https://example.com/new' },
      }),
    ).toEqual({
      action: 'update',
      expectedVersion: 1,
      target: { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
      link: { label: 'Nowe', url: 'https://example.com/new' },
    });

    expect(
      readLinkCommand({
        action: 'remove',
        expectedVersion: 0,
        target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
      }),
    ).toEqual({
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
  });

  it('refuses a field the action does not use and a missing one it does', () => {
    const target = { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' };
    const link = { label: 'Nowe', url: 'https://example.com/new' };

    // add names no target; update and remove need it; remove names no link.
    expect(readLinkCommand({ action: 'add', expectedVersion: 0, link, target })).toBe('invalid');
    expect(readLinkCommand({ action: 'update', expectedVersion: 0, link })).toBe('invalid');
    expect(readLinkCommand({ action: 'remove', expectedVersion: 0, link, target })).toBe('invalid');
    expect(readLinkCommand({ action: 'remove', expectedVersion: 0 })).toBe('invalid');
    expect(readLinkCommand({ action: 'add', expectedVersion: 0 })).toBe('invalid');
    expect(readLinkCommand({ action: 'replace', expectedVersion: 0, link })).toBe('invalid');
  });

  it('refuses a link that breaks the shared label and address rule', () => {
    const bad = [
      { label: '', url: 'https://example.com' },
      { label: '   ', url: 'https://example.com' },
      { label: 'Skrypt', url: 'javascript:alert(1)' },
      { label: 'Plik', url: 'file:///etc/passwd' },
      { label: 'Względny', url: '/projects' },
      { label: 'Bez adresu', url: '' },
      { label: 'a'.repeat(201), url: 'https://example.com' },
      { label: 'X', url: 'https://example.com', extra: 1 },
    ];
    for (const link of bad) {
      expect(readLinkCommand({ action: 'add', expectedVersion: 0, link })).toBe('invalid');
    }
    // The address is normalized exactly as the panel's section editor stores it.
    expect(
      readLinkCommand({
        action: 'add',
        expectedVersion: 0,
        link: { label: 'X', url: 'HTTPS://Example.com/A/../B' },
      }),
    ).toMatchObject({ link: { url: 'https://example.com/B' } });
  });

  it('refuses an unknown argument, a fractional version and a negative position', () => {
    const link = { label: 'Nowe', url: 'https://example.com/new' };
    expect(readLinkCommand({ action: 'add', expectedVersion: 0, link, extra: true })).toBe('invalid');
    expect(readLinkCommand({ action: 'add', expectedVersion: 1.5, link })).toBe('invalid');
    expect(readLinkCommand({ action: 'add', expectedVersion: -1, link })).toBe('invalid');
    expect(
      readLinkCommand({
        action: 'remove',
        expectedVersion: 0,
        target: { position: -1, label: 'X', url: 'https://example.com' },
      }),
    ).toBe('invalid');
    expect(
      readLinkCommand({
        action: 'remove',
        expectedVersion: 0,
        target: { position: 0, label: 'X', url: 'https://example.com', extra: 1 },
      }),
    ).toBe('invalid');
  });
});

describe('link command effect on the list', () => {
  it('appends an addition at the end and keeps the existing order', () => {
    expect(computeLinkChange(STORED, command())).toEqual({
      result: 'applied',
      links: [...STORED, { label: 'Nowy', url: 'https://example.com/new' }],
    });
  });

  it('replaces exactly the named position and leaves the duplicate address readable', () => {
    const outcome = computeLinkChange(
      STORED,
      command({
        action: 'update',
        target: { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
        link: { label: 'Nowy', url: 'https://example.com/new' },
      }),
    );
    expect(outcome).toEqual({
      result: 'applied',
      links: [
        STORED[0],
        STORED[1],
        { label: 'Nowy', url: 'https://example.com/new' },
      ],
    });
  });

  it('removes only the named position and keeps the remaining order', () => {
    expect(
      computeLinkChange(STORED, command({
        action: 'remove',
        link: null,
        target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
      })),
    ).toEqual({ result: 'applied', links: [STORED[1], STORED[2]] });
  });

  it('answers a pair the list already holds as already_present', () => {
    const same = command({ link: { label: 'Dokumentacja', url: 'https://example.com/docs' } });
    expect(computeLinkChange(STORED, same)).toEqual({ result: 'already_present' });
  });

  it('answers the same address under another label as url_conflict, naming every stored element', () => {
    // The list stores the repository address twice, so both elements are named:
    // the owner has to point at the exact one to change, and the agent must not
    // relabel either of them on its own.
    const relabelled = command({ link: { label: 'Docs', url: 'https://example.com/docs' } });
    expect(computeLinkChange(STORED, relabelled)).toEqual({
      result: 'url_conflict',
      conflicts: [{ position: 1, label: 'Dokumentacja', url: 'https://example.com/docs' }],
    });

    const duplicated = command({ link: { label: 'GitHub', url: 'https://github.com/a/b' } });
    expect(computeLinkChange(STORED, duplicated)).toEqual({
      result: 'url_conflict',
      conflicts: [
        { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
        { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
      ],
    });
  });

  it('compares the normalized address, not its spelling', () => {
    // The shared reader stores the parsed address, so an equivalent spelling of
    // the same location is the same address and meets the same conflict.
    const equivalent = readLinkCommand({
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Docs', url: 'HTTPS://Example.com/docs/../docs' },
    });
    if (equivalent === 'invalid') {
      throw new Error('the equivalent address was rejected');
    }
    expect(computeLinkChange(STORED, equivalent)).toMatchObject({ result: 'url_conflict' });
    // Another path on the same domain is a different address and is appended.
    const otherPath = command({ link: { label: 'Docs 2', url: 'https://example.com/other' } });
    expect(computeLinkChange(STORED, otherPath)).toMatchObject({ result: 'applied' });
  });

  it('refuses a target that no longer holds that exact pair', () => {
    // A changed label at the same position, an address that moved and a position
    // past the end are all the same answer: nothing is written.
    for (const target of [
      { position: 0, label: 'Inna', url: 'https://github.com/a/b' },
      { position: 0, label: 'Repozytorium', url: 'https://github.com/a/other' },
      { position: 5, label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]) {
      expect(
        computeLinkChange(STORED, command({ action: 'remove', link: null, target })),
      ).toEqual({ result: 'target_mismatch' });
    }
  });

  it('answers an update to a pair the list already holds as already_present', () => {
    expect(
      computeLinkChange(
        STORED,
        command({
          action: 'update',
          target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
          link: { label: 'Dokumentacja', url: 'https://example.com/docs' },
        }),
      ),
    ).toEqual({ result: 'already_present' });
  });
});

describe('relabelling one occurrence of a repeated address', () => {
  /** Two elements the owner stored by hand, both holding the same address. */
  const REPEATED = [
    { label: 'Primary', url: 'https://example.com/repo' },
    { label: 'Secondary', url: 'https://example.com/repo' },
  ];

  it('applies a label change of the named occurrence while it keeps its address', () => {
    const outcome = computeLinkChange(
      REPEATED,
      command({
        action: 'update',
        target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
        link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
      }),
    );
    expect(outcome).toEqual({
      result: 'applied',
      links: [
        { label: 'Primary', url: 'https://example.com/repo' },
        { label: 'Renamed secondary', url: 'https://example.com/repo' },
      ],
    });
  });

  it('applies the same change for the first occurrence and for a longer old list', () => {
    const longer = [
      { label: 'A', url: 'https://example.com/repo' },
      { label: 'B', url: 'https://example.com/other' },
      { label: 'C', url: 'https://example.com/repo' },
      { label: 'D', url: 'https://example.com/repo' },
    ];
    const outcome = computeLinkChange(
      longer,
      command({
        action: 'update',
        target: { position: 2, label: 'C', url: 'https://example.com/repo' },
        link: { label: 'C renamed', url: 'https://example.com/repo' },
      }),
    );
    expect(outcome).toEqual({
      result: 'applied',
      links: [
        { label: 'A', url: 'https://example.com/repo' },
        { label: 'B', url: 'https://example.com/other' },
        { label: 'C renamed', url: 'https://example.com/repo' },
        { label: 'D', url: 'https://example.com/repo' },
      ],
    });
  });

  it('still refuses to move an element onto another element\'s address', () => {
    // The new address belongs to the first element, so the change would create a
    // second entry for a location the list already holds.
    expect(
      computeLinkChange(
        REPEATED,
        command({
          action: 'update',
          target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
          link: { label: 'Moved', url: 'https://example.com/docs' },
        }),
      ),
    ).toEqual({ result: 'applied', links: [REPEATED[0], { label: 'Moved', url: 'https://example.com/docs' }] });

    const withDocs = [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Docs', url: 'https://example.com/docs' },
    ];
    expect(
      computeLinkChange(
        withDocs,
        command({
          action: 'update',
          target: { position: 0, label: 'Primary', url: 'https://example.com/repo' },
          link: { label: 'Docs copy', url: 'https://example.com/docs' },
        }),
      ),
    ).toEqual({
      result: 'url_conflict',
      conflicts: [{ position: 1, label: 'Docs', url: 'https://example.com/docs' }],
    });
  });

  it('answers a pair already stored at another position as already_present', () => {
    const withDocs = [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Docs', url: 'https://example.com/docs' },
    ];
    expect(
      computeLinkChange(
        withDocs,
        command({
          action: 'update',
          target: { position: 0, label: 'Primary', url: 'https://example.com/repo' },
          link: { label: 'Docs', url: 'https://example.com/docs' },
        }),
      ),
    ).toEqual({ result: 'already_present' });
  });

  it('still answers an addition of the same address under another label as url_conflict', () => {
    expect(
      computeLinkChange(REPEATED, command({ link: { label: 'Third', url: 'https://example.com/repo' } })),
    ).toEqual({
      result: 'url_conflict',
      conflicts: [
        { position: 0, label: 'Primary', url: 'https://example.com/repo' },
        { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      ],
    });
  });

  it('removes only the named occurrence and keeps the other one', () => {
    expect(
      computeLinkChange(
        REPEATED,
        command({
          action: 'remove',
          link: null,
          target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
        }),
      ),
    ).toEqual({ result: 'applied', links: [REPEATED[0]] });
  });

  it('refuses a target that no longer holds that exact pair', () => {
    expect(
      computeLinkChange(
        REPEATED,
        command({
          action: 'update',
          target: { position: 1, label: 'Inna', url: 'https://example.com/repo' },
          link: { label: 'Renamed', url: 'https://example.com/repo' },
        }),
      ),
    ).toEqual({ result: 'target_mismatch' });
  });
});

describe('unchanged pair at the named position', () => {
  const SINGLE = [{ label: 'Repository', url: 'https://example.com/repo' }];

  it('answers an update that names the element own pair again as already_present', () => {
    expect(
      computeLinkChange(
        SINGLE,
        command({
          action: 'update',
          target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
          link: { label: 'Repository', url: 'https://example.com/repo' },
        }),
      ),
    ).toEqual({ result: 'already_present' });
  });

  it('answers the same no-op for any occurrence of a repeated address', () => {
    const repeated = [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Secondary', url: 'https://example.com/repo' },
    ];
    for (const position of [0, 1] as const) {
      const entry = repeated[position] as { label: string; url: string };
      expect(
        computeLinkChange(
          repeated,
          command({
            action: 'update',
            target: { position, label: entry.label, url: entry.url },
            link: { label: entry.label, url: entry.url },
          }),
        ),
      ).toEqual({ result: 'already_present' });
    }
  });

  it('compares the normalized pair, so an equivalent spelling is still unchanged', () => {
    // The reader normalizes before the command is built, so an equivalent
    // spelling of the element's own pair reaches the same no-op.
    const parsed = readLinkCommand({
      action: 'update',
      expectedVersion: 0,
      target: { position: 0, label: ' Repository ', url: 'HTTPS://Example.com/repo/../repo' },
      link: { label: 'Repository', url: 'https://example.com/repo' },
    });
    if (parsed === 'invalid') {
      throw new Error('the command was rejected');
    }
    expect(computeLinkChange(SINGLE, parsed)).toEqual({ result: 'already_present' });
  });

  it('keeps a real label change applied, even on a repeated address', () => {
    const repeated = [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Secondary', url: 'https://example.com/repo' },
    ];
    expect(
      computeLinkChange(
        repeated,
        command({
          action: 'update',
          target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
          link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
        }),
      ),
    ).toEqual({
      result: 'applied',
      links: [
        { label: 'Primary', url: 'https://example.com/repo' },
        { label: 'Renamed secondary', url: 'https://example.com/repo' },
      ],
    });
  });
});

describe('link command fingerprint', () => {
  it('names the project, action, version, target and link', () => {
    const base = command();
    const digest = fingerprintLinkCommand('p1', base);
    expect(digest).toHaveLength(64);
    expect(fingerprintLinkCommand('p2', base)).not.toBe(digest);
    expect(
      fingerprintLinkCommand('p1', {
        ...base,
        action: 'remove',
        link: null,
        target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
      }),
    ).not.toBe(digest);    expect(fingerprintLinkCommand('p1', { ...base, expectedVersion: 1 })).not.toBe(digest);
    expect(
      fingerprintLinkCommand('p1', { ...base, link: { label: 'Inny', url: 'https://example.com/new' } }),
    ).not.toBe(digest);
  });

  it('does not depend on the list as it stands later', () => {
    const base = command();
    const digest = fingerprintLinkCommand('p1', base);
    // The same command names the same content whatever the stored list holds.
    expect(fingerprintLinkCommand('p1', { ...base })).toBe(digest);
  });
});

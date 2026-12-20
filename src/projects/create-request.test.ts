import { describe, expect, it } from 'vitest';
import {
  fingerprintCreateProjectInput,
  fingerprintMcpCreateProjectInput,
  readCreateProjectInput,
  readMcpCreateProjectInput,
} from './create-request.js';

describe('MCP create input', () => {
  it('defaults an idea without a status to planned and keeps the owner fingerprint unchanged', () => {
    const owner = readCreateProjectInput({ name: 'Pomysł' });
    expect(owner).toEqual({
      name: 'Pomysł',
      status: 'planned',
      description: null,
      currentState: null,
    });
    expect(fingerprintCreateProjectInput(owner!)).toHaveLength(64);

    const idea = readMcpCreateProjectInput({
      name: 'Pomysł',
      kind: 'idea',
      idempotencyKey: 'create-1',
    });
    expect(idea).toEqual({
      ok: true,
      input: {
        name: 'Pomysł',
        kind: 'idea',
        status: 'planned',
        description: null,
        currentState: null,
        sourceProjectId: null,
        consideredCandidateIds: null,
        links: [],
      },
    });
  });

  it('requires an explicit status and a non-empty current state for an ongoing project', () => {
    expect(readMcpCreateProjectInput({ name: 'Trwa', kind: 'ongoing' })).toMatchObject({
      ok: false,
      gap: 'missing_status',
    });
    expect(
      readMcpCreateProjectInput({ name: 'Trwa', kind: 'ongoing', status: 'active' }),
    ).toMatchObject({
      ok: false,
      gap: 'missing_current_state',
    });
    expect(
      readMcpCreateProjectInput({
        name: 'Trwa',
        kind: 'ongoing',
        status: 'active',
        currentState: '  ',
      }),
    ).toMatchObject({
      ok: false,
      gap: 'missing_current_state',
    });
  });

  it('keeps an exact source id and includes kind, source and candidates in the MCP fingerprint', () => {
    const parsed = readMcpCreateProjectInput({
      name: 'Kopia',
      kind: 'idea',
      sourceProjectId: 'source-id',
      consideredCandidateIds: ['b', 'a'],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.input.sourceProjectId).toBe('source-id');
    const first = fingerprintMcpCreateProjectInput(parsed.input);
    const second = fingerprintMcpCreateProjectInput({
      ...parsed.input,
      consideredCandidateIds: ['a', 'b'],
    });
    expect(first).toBe(second);
    expect(first).not.toBe(
      fingerprintCreateProjectInput({
        name: 'Kopia',
        status: 'planned',
        description: null,
        currentState: null,
      }),
    );
  });
});

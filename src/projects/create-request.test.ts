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
        history: [],
        historyUnavailableReason: null,
        planUnavailableReason: null,
        name: 'Pomysł',
        kind: 'idea',
        status: 'planned',
        description: null,
        currentState: null,
        sourceProjectId: null,
        consideredCandidateIds: null,
        links: [],
        technologies: null,
        plan: null,
        steps: [],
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

  it('keeps a plan and the ordered milestones, and treats an absent or blank plan and an empty list the same', () => {
    const withPlan = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'ongoing',
      status: 'active',
      currentState: 'Etap: 2 z 8 modułów.',
      plan: '  1. Moduły\n2. Platforma  ',
      steps: [
        { text: '  Moduły 1–2  ', state: 'done' },
        { text: 'Platforma czytelnika', state: 'open' },
      ],
    });
    expect(withPlan).toEqual({
      ok: true,
      input: {
        history: [],
        historyUnavailableReason: null,
        planUnavailableReason: null,
        name: 'Kurs',
        kind: 'ongoing',
        status: 'active',
        description: null,
        currentState: 'Etap: 2 z 8 modułów.',
        sourceProjectId: null,
        consideredCandidateIds: null,
        links: [],
        technologies: null,
        plan: '1. Moduły\n2. Platforma',
        steps: [
          { text: 'Moduły 1–2', state: 'done' },
          { text: 'Platforma czytelnika', state: 'open' },
        ],
      },
    });

    const blank = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'idea',
      plan: '   ',
      steps: [],
    });
    const absent = readMcpCreateProjectInput({ name: 'Kurs', kind: 'idea' });
    expect(blank).toMatchObject({ ok: true, input: { plan: null, steps: [] } });
    expect(absent).toMatchObject({ ok: true, input: { plan: null, steps: [] } });
    if (!blank.ok || !absent.ok) {
      return;
    }
    // A card with no plan and no steps keeps the digest it had before those
    // fields existed, so an older request stored under a key still replays.
    expect(fingerprintMcpCreateProjectInput(blank.input)).toBe(
      fingerprintMcpCreateProjectInput(absent.input),
    );
  });

  it('normalizes an explicit null plan exactly like an absent or blank one, also with links and steps', () => {
    const shared = {
      name: 'Kurs',
      kind: 'ongoing' as const,
      status: 'active' as const,
      currentState: 'Etap: 2 z 8 modułów.',
      description: 'Materiały kursu.\n\nPlatforma czytelnika.',
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }],
      steps: [
        { text: 'Moduły 1–2', state: 'done' as const },
        { text: 'Moduły 3–8', state: 'open' as const },
      ],
    };
    // The declared schema types `plan` as `string | null`, so a client that
    // sends a correct null must reach the same proposal as one that omits it.
    const omitted = readMcpCreateProjectInput({ ...shared });
    const explicitNull = readMcpCreateProjectInput({ ...shared, plan: null });
    const blank = readMcpCreateProjectInput({ ...shared, plan: '   ' });

    for (const parsed of [omitted, explicitNull, blank]) {
      expect(parsed).toMatchObject({ ok: true, input: { plan: null } });
    }
    if (!omitted.ok || !explicitNull.ok || !blank.ok) {
      return;
    }
    // The normalized values, the fingerprint and the decision payload are the
    // same three ways of describing one card.
    expect(explicitNull.input).toEqual(omitted.input);
    expect(blank.input).toEqual(omitted.input);
    expect(fingerprintMcpCreateProjectInput(explicitNull.input)).toBe(
      fingerprintMcpCreateProjectInput(omitted.input),
    );
    expect(fingerprintMcpCreateProjectInput(blank.input)).toBe(
      fingerprintMcpCreateProjectInput(omitted.input),
    );
    // The links and the milestones survive the null plan untouched.
    expect(explicitNull.input.links).toEqual(shared.links);
    expect(explicitNull.input.steps).toEqual(shared.steps);

    // The same equivalence holds for a card with no links and no steps.
    const bare = { name: 'Pomysł', kind: 'idea' as const };
    const bareOmitted = readMcpCreateProjectInput({ ...bare });
    const bareNull = readMcpCreateProjectInput({ ...bare, plan: null });
    if (!bareOmitted.ok || !bareNull.ok) {
      throw new Error('the bare proposal was rejected');
    }
    expect(bareNull.input).toEqual(bareOmitted.input);
    expect(fingerprintMcpCreateProjectInput(bareNull.input)).toBe(
      fingerprintMcpCreateProjectInput(bareOmitted.input),
    );
    // That digest is the one a create without a plan and without links stored
    // before these fields existed, so an older request still replays.
    expect(fingerprintMcpCreateProjectInput(bareNull.input)).toBe(
      fingerprintMcpCreateProjectInput({
        ...bareOmitted.input,
        links: [],
        technologies: null,
        plan: null,
        steps: [],
      }),
    );

    // A real plan is a different proposal, not an equivalent form.
    const withPlan = readMcpCreateProjectInput({ ...shared, plan: 'Etap 1' });
    if (!withPlan.ok) {
      throw new Error('the planned proposal was rejected');
    }
    expect(fingerprintMcpCreateProjectInput(withPlan.input)).not.toBe(
      fingerprintMcpCreateProjectInput(omitted.input),
    );
  });

  it('refuses a malformed milestone and a plan over the shared limit instead of dropping them', () => {
    const base = { name: 'Kurs', kind: 'idea' as const };
    const refused = [
      { steps: [{ text: 'Krok' }] },
      { steps: [{ text: 'Krok', state: 'w trakcie' }] },
      { steps: [{ text: '   ', state: 'open' }] },
      { steps: [{ text: 'Krok', state: 'open', position: 1 }] },
      { steps: ['Krok'] },
      { steps: [{ text: 'x'.repeat(4001), state: 'open' }] },
      { steps: [{ text: '\uD800', state: 'open' }] },
      { steps: [{ text: 'Krok', state: 'open' }, { text: '', state: 'open' }] },
      { plan: 5 },
      { plan: 'x'.repeat(4001) },
      { plan: '\uD800' },
      { plan: 'Plan', steps: null },
    ];
    for (const extra of refused) {
      expect(readMcpCreateProjectInput({ ...base, ...extra })).toMatchObject({
        ok: false,
        gap: 'invalid_input',
      });
    }

    // The null normalization belongs to the new plan field alone: the older
    // optional texts keep the rule they always had, where null is not text.
    expect(readMcpCreateProjectInput({ ...base, description: null })).toMatchObject({
      ok: false,
      gap: 'invalid_input',
    });
    expect(readMcpCreateProjectInput({ ...base, currentState: null })).toMatchObject({
      ok: false,
      gap: 'invalid_input',
    });
  });

  it('names the plan and every milestone in order in the MCP fingerprint', () => {
    const base = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'idea',
      plan: 'Etap 1\nEtap 2',
      steps: [
        { text: 'Pierwszy', state: 'done' },
        { text: 'Drugi', state: 'open' },
      ],
    });
    if (!base.ok) {
      throw new Error('the proposal was rejected');
    }
    const digest = fingerprintMcpCreateProjectInput(base.input);
    expect(digest).toHaveLength(64);

    const sameSteps = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'idea',
      plan: 'Etap 1\nEtap 2',
      steps: [
        { text: 'Pierwszy', state: 'done' },
        { text: 'Drugi', state: 'open' },
      ],
    });
    if (!sameSteps.ok) {
      throw new Error('the same proposal was rejected');
    }
    expect(fingerprintMcpCreateProjectInput(sameSteps.input)).toBe(digest);

    // Any change of the plan, a step's state or the order is another command.
    const changedPlan = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'idea',
      plan: 'Etap 1',
      steps: [
        { text: 'Pierwszy', state: 'done' },
        { text: 'Drugi', state: 'open' },
      ],
    });
    const changedState = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'idea',
      plan: 'Etap 1\nEtap 2',
      steps: [
        { text: 'Pierwszy', state: 'open' },
        { text: 'Drugi', state: 'open' },
      ],
    });
    const changedOrder = readMcpCreateProjectInput({
      name: 'Kurs',
      kind: 'idea',
      plan: 'Etap 1\nEtap 2',
      steps: [
        { text: 'Drugi', state: 'open' },
        { text: 'Pierwszy', state: 'done' },
      ],
    });
    for (const proposal of [changedPlan, changedState, changedOrder]) {
      if (!proposal.ok) {
        throw new Error('the changed proposal was rejected');
      }
      expect(fingerprintMcpCreateProjectInput(proposal.input)).not.toBe(digest);
    }
  });
});

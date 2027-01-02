/**
 * The spelling of one milestone name that both fields are compared by.
 *
 * Only decoration is removed: surrounding and repeated spaces, a heading or list
 * marker, a leading number, bold around the whole name and a closing colon. They
 * can be nested, as in `**1. Name:**`, so the rules repeat until nothing changes.
 * Letter case stays significant, and the stored text is never rewritten.
 */
function comparableName(value: string): string {
  let name = value.replace(/\s+/g, ' ').trim();
  for (;;) {
    const next = name
      .replace(/^(?:#{1,6}|[-•*]|\d+[.)]) /, '')
      .replace(/^(\*\*|__)(.+)\1$/, '$2')
      .replace(/:$/, '')
      .trim();
    if (next === name) {
      return name;
    }
    name = next;
  }
}

/** The milestone names of a plan: the first line of every block between empty lines. */
function planMilestones(plan: string): string[] {
  const names: string[] = [];
  let insideBlock = false;
  for (const line of plan.split(/\r\n|\r|\n/)) {
    const blank = line.trim().length === 0;
    if (!blank && !insideBlock) {
      names.push(line.trim());
    }
    insideBlock = !blank;
  }
  return names;
}

/**
 * The first difference between a plan's milestones and the steps, or `undefined`.
 *
 * Both lists must be equal in length, names and order. Description lines take no
 * part, so a step can never match a sentence below a milestone's name.
 */
export function planStepsDifference(plan: string, steps: readonly string[]): string | undefined {
  const milestones = planMilestones(plan);
  const planNames = milestones.map(comparableName);
  const stepNames = steps.map(comparableName);

  for (let index = 0; index < Math.max(planNames.length, stepNames.length); index += 1) {
    const planName = planNames[index];
    const stepName = stepNames[index];
    if (planName === stepName) {
      continue;
    }
    const position = index + 1;
    if (stepName !== undefined && !planNames.includes(stepName)) {
      const expected = planName === undefined ? '' : `; the plan has "${milestones[index]}" at this position`;
      return `step ${position} "${steps[index]}" is not a milestone of the plan${expected}`;
    }
    if (planName !== undefined && !stepNames.includes(planName)) {
      return `milestone ${position} "${milestones[index]}" of the plan has no step`;
    }
    if (planName === undefined || stepName === undefined) {
      return `the plan names ${planNames.length} milestones and there are ${stepNames.length} steps; a name is repeated in only one of them`;
    }
    return `the order differs at position ${position}: the plan has "${milestones[index]}" and the step is "${steps[index]}"`;
  }
  return undefined;
}

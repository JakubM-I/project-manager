/**
 * How the card reads a stored plan as a numbered list.
 *
 * The stored text stays plain text: blocks between empty lines, each with the
 * milestone's name in its first line and its description below. The number comes
 * from the position, so a number, a bullet or Markdown decoration written into a
 * name is left out of the view and never doubled.
 */

export interface PlanItem {
  readonly name: string;
  /** The lines below the name, or an empty string. */
  readonly description: string;
}

const NAME_MAX_CHARACTERS = 200;

/** A later line that starts its own entry, so the block is a list, not one item. */
const LIST_LINE = /^(?:[-–•*]|\d+[.)])\s/;

/** The name without decoration; the same rules compare names at registration. */
function displayName(value: string): string {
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

/**
 * The items of one plan, or `null` when it has to stay ordinary text.
 *
 * An older plan written as prose, or as one list without empty lines, does not
 * follow the format. Numbering its paragraphs would invent milestones, so any
 * block that breaks a rule keeps the whole plan as it was written.
 */
export function readPlanItems(plan: string): readonly PlanItem[] | null {
  const blocks: string[][] = [];
  let block: string[] | null = null;
  for (const line of plan.split(/\r\n|\r|\n/)) {
    if (line.trim().length === 0) {
      block = null;
    } else if (block === null) {
      block = [line.trim()];
      blocks.push(block);
    } else {
      block.push(line.trim());
    }
  }

  const items: PlanItem[] = [];
  for (const [first = '', ...rest] of blocks) {
    const name = displayName(first);
    if (
      name.length === 0 ||
      [...name].length > NAME_MAX_CHARACTERS ||
      name.endsWith('.') ||
      rest.some((line) => LIST_LINE.test(line))
    ) {
      return null;
    }
    items.push({ name, description: rest.join('\n') });
  }
  const recognisable = items.length > 1 || (items.length === 1 && items[0]?.description !== '');
  return recognisable ? items : null;
}

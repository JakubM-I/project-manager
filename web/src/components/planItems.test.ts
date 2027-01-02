import { describe, expect, it } from 'vitest';
import { readPlanItems } from './planItems';

const names = (plan: string) => readPlanItems(plan)?.map((item) => item.name);

describe('plan items (T2-12)', () => {
  it('reads eight blocks as eight items with their descriptions', () => {
    const plan = Array.from({ length: 8 }, (_, index) => `Etap ${index + 1}\nEfekt.\nDruga linia.`).join('\n\n');
    const items = readPlanItems(plan);
    expect(items).toHaveLength(8);
    expect(items?.[7]).toEqual({ name: 'Etap 8', description: 'Efekt.\nDruga linia.' });
  });

  it('leaves out stored numbers, bullets, Markdown and a closing colon', () => {
    expect(names('1. Fundament\r\nOpis.\r\n \r\n**2) Panel:**\nOpis.\n\n## Odbiór\n\n- Wdrożenie')).toEqual([
      'Fundament',
      'Panel',
      'Odbiór',
      'Wdrożenie',
    ]);
  });

  it('keeps prose, a list without empty lines and a single line as text', () => {
    expect(readPlanItems('Najpierw zrobię bazę.\n\nPotem panel.')).toBeNull();
    expect(readPlanItems('1. Baza\n2. Panel\n3. Odbiór')).toBeNull();
    expect(readPlanItems('Etapy\n- baza\n- panel\n\nOdbiór')).toBeNull();
    expect(readPlanItems(`${'x'.repeat(201)}\n\nPanel`)).toBeNull();
    expect(readPlanItems('Jeden skrót planu')).toBeNull();
    expect(readPlanItems(' \n ')).toBeNull();
  });

  it('accepts one block only when it has a description', () => {
    expect(names('Baza\nSchemat i migracje.')).toEqual(['Baza']);
  });
});

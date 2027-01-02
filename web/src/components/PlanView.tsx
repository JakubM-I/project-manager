import type { ReactElement } from 'react';
import { CardValue } from './CardValue';
import { readPlanItems } from './planItems';

/** The saved plan: numbered items when the text has them, the text itself otherwise. */
export function PlanView({ plan }: { plan: string }): ReactElement {
  const items = readPlanItems(plan);
  if (items === null) {
    return (
      <div className="pm-plan__text">
        <CardValue field="plan" value={plan} emptyText />
      </div>
    );
  }
  // The list shows no marker of its own, so the number is read once. The role
  // keeps it a list where a browser drops the semantics together with the marker.
  return (
    <ol role="list">
      {items.map((item, index) => (
        <li key={index} className="pm-plan__item">
          <span className="pm-plan__number pm-num">{index + 1}.</span>
          <div>
            <p className="pm-plan__name">{item.name}</p>
            {item.description.length > 0 && <p className="pm-plan__description">{item.description}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

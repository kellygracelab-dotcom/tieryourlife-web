import type { FocusEvent, MouseEvent } from "react";

type Field = HTMLInputElement;

/**
 * For a field with an address to be copied by hand: a press, a tap or Tab
 * selects all of it. Safari puts the cursor at the end as the press is let
 * go, after the click even, unless the mouse's part is taken away.
 */
export const wholeText = {
  readOnly: true,
  onFocus: (event: FocusEvent<Field>) => event.currentTarget.select(),
  onClick: (event: MouseEvent<Field>) => event.currentTarget.select(),
  onMouseUp: (event: MouseEvent<Field>) => event.preventDefault(),
} as const;

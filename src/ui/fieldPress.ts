import type { MouseEvent } from "react";

/**
 * A press anywhere in a field's box puts the cursor in it. The line one types
 * in is lower than the box drawn around it, and a press at the box's edge was
 * lost (QA Q13, 27.12.2026). What is pressed for itself, a button in the box,
 * keeps its press.
 */
export function pressToType(event: MouseEvent<HTMLElement>): void {
  if (event.button !== 0 || !(event.target instanceof Element)) return;
  if (event.target.closest("input, button, a") !== null) return;
  // The press itself would take the focus back.
  event.preventDefault();
  event.currentTarget.querySelector("input")?.focus();
}

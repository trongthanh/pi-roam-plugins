import { ALT, CTRL, META, SHIFT } from "./protocol.ts";

/** The editing commands macOS gives these keys: Chrome's protocol sends the key alone. */
const MAC_COMMANDS: Readonly<Record<string, string>> = {
  Backspace: "deleteBackward",
  Delete: "deleteForward",
  ArrowLeft: "moveLeft",
  ArrowRight: "moveRight",
  ArrowUp: "moveUp",
  ArrowDown: "moveDown",
  [`${SHIFT}ArrowLeft`]: "moveLeftAndModifySelection",
  [`${SHIFT}ArrowRight`]: "moveRightAndModifySelection",
  [`${SHIFT}ArrowUp`]: "moveUpAndModifySelection",
  [`${SHIFT}ArrowDown`]: "moveDownAndModifySelection",
  [`${ALT}Backspace`]: "deleteWordBackward",
  [`${ALT}Delete`]: "deleteWordForward",
  [`${ALT}ArrowLeft`]: "moveWordLeft",
  [`${ALT}ArrowRight`]: "moveWordRight",
  [`${ALT | SHIFT}ArrowLeft`]: "moveWordLeftAndModifySelection",
  [`${ALT | SHIFT}ArrowRight`]: "moveWordRightAndModifySelection",
  [`${META}Backspace`]: "deleteToBeginningOfLine",
  [`${META}ArrowLeft`]: "moveToLeftEndOfLine",
  [`${META}ArrowRight`]: "moveToRightEndOfLine",
  [`${META}ArrowUp`]: "moveToBeginningOfDocument",
  [`${META}ArrowDown`]: "moveToEndOfDocument",
  [`${META | SHIFT}ArrowLeft`]: "moveToLeftEndOfLineAndModifySelection",
  [`${META | SHIFT}ArrowRight`]: "moveToRightEndOfLineAndModifySelection",
  [`${META | SHIFT}ArrowUp`]: "moveToBeginningOfDocumentAndModifySelection",
  [`${META | SHIFT}ArrowDown`]: "moveToEndOfDocumentAndModifySelection",
  [`${META}a`]: "selectAll",
  [`${META}z`]: "undo",
  [`${META | SHIFT}z`]: "redo",
};

export function macCommand(key: string, modifiers: number): string | undefined {
  return MAC_COMMANDS[`${modifiers === 0 ? "" : modifiers}${key.length === 1 ? key.toLowerCase() : key}`];
}

/** `modifiers` with Command and Control exchanged, between a Mac and another system. */
export function swapped(modifiers: number): number {
  const rest = modifiers & ~(CTRL | META);
  return rest | (modifiers & CTRL ? META : 0) | (modifiers & META ? CTRL : 0);
}

/** What changed between two texts of the input field: characters deleted before the cursor, then text typed. */
export function typed(from: string, to: string): { readonly deleted: number; readonly inserted: string } {
  const before = Array.from(from);
  const after = Array.from(to);
  let same = 0;
  while (same < before.length && before[same] === after[same]) same++;
  return { deleted: before.length - same, inserted: after.slice(same).join("") };
}

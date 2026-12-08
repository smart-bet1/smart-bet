// Arrow keys leave a text filter at its edge for the next or previous filter, like cells in a
// spreadsheet. Selects always move; date inputs keep their arrows for day, month and year.

export type FilterKey = {
  key: string;
  /** Any of Alt, Ctrl, Meta or Shift held: selection and word moves stay with the input. */
  modified: boolean;
  /** "select" for a select element, otherwise the input type. */
  controlType: string;
  selectionStart: number | null;
  selectionEnd: number | null;
  valueLength: number;
};

/** -1 to move to the previous filter, 1 to the next, 0 to leave the key to the control. */
export function filterArrowStep(event: FilterKey): -1 | 0 | 1 {
  if (event.modified) return 0;
  const step = arrowStep(event.key);
  if (step === 0 || event.controlType === "date") return 0;
  if (event.controlType === "select") return step;
  const { selectionStart, selectionEnd } = event;
  // A selection, or an input type without a caret: arrows act inside the control.
  if (selectionStart === null || selectionStart !== selectionEnd) return 0;
  if (step === 1) return selectionEnd === event.valueLength ? 1 : 0;
  return selectionStart === 0 ? -1 : 0;
}

function arrowStep(key: string): -1 | 0 | 1 {
  if (key === "ArrowRight") return 1;
  if (key === "ArrowLeft") return -1;
  return 0;
}

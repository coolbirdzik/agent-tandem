interface CheckboxRangeItem { key: string; disabled?: boolean }

/** Keep the last ordinary click as an anchor across list renders. */
export class CheckboxRangeSelection {
  private anchor?: string;
  reset() { this.anchor = undefined; }
  bind(input: HTMLInputElement, label: HTMLLabelElement, key: string, rows: readonly CheckboxRangeItem[], selected: Set<string>, changed: () => void) {
    let shift = false;
    input.title = 'Shift-click to select or clear a range.';
    const update = (extend: boolean, checked: boolean) => {
      if (input.disabled) return;
      const target = rows.findIndex(row => row.key === key && !row.disabled);
      if (target < 0) return;
      const anchor = extend ? rows.findIndex(row => row.key === this.anchor && !row.disabled) : -1;
      const range = anchor < 0 ? [rows[target]!] : rows.slice(Math.min(anchor, target), Math.max(anchor, target) + 1);
      for (const row of range) if (!row.disabled) {
        if (checked) selected.add(row.key); else selected.delete(row.key);
      }
      if (anchor < 0) this.anchor = key;
      changed();
    };
    // Shift-clicking label text can start text selection and suppress checkbox activation.
    label.addEventListener('mousedown', event => {
      if (event.button === 0 && event.shiftKey && event.target !== input && !input.disabled) event.preventDefault();
    });
    label.addEventListener('click', event => {
      if (!event.shiftKey || event.target === input || input.disabled) return;
      event.preventDefault();
      update(true, !input.checked);
    });
    input.onclick = event => { shift = event.shiftKey; };
    input.onchange = () => {
      const extend = shift;
      shift = false;
      update(extend, input.checked);
    };
  }
}

/** A themed, keyboard-accessible picker for webview selects.
 * The select remains the form/value source; the browser's native menu is hidden.
 */
export class Dropdowns {
  private controls = new Map<HTMLSelectElement, Dropdown>();
  private active?: Dropdown;
  constructor(private root: HTMLElement) {
    window.addEventListener('click', event => {
      if (this.active && !this.active.contains(event.target as Node)) this.close();
    }, true);
    window.addEventListener('focusin', event => {
      if (this.active && !this.active.contains(event.target as Node)) this.close();
    });
    window.addEventListener('resize', () => this.active?.position());
    window.addEventListener('scroll', () => this.active?.position(), true);
  }
  sync() {
    for (const [select, control] of this.controls) {
      if (!this.root.contains(select)) { if (this.active === control) this.close(); control.dispose(); this.controls.delete(select); }
    }
    for (const select of this.root.querySelectorAll<HTMLSelectElement>('select:not([data-native-only])')) {
      let control = this.controls.get(select);
      if (!control) {
        control = new Dropdown(select, () => {
          if (this.active === control) { this.close(); return; }
          this.close(); this.active = control; control!.open();
        }, restore => this.close(restore ?? true));
        this.controls.set(select, control);
      }
      control.sync();
    }
    if (this.active && !this.active.isOpen) this.active = undefined;
  }
  close(restoreFocus = false) { const active = this.active; this.active = undefined; active?.close(restoreFocus); }
  closeWithin(root: HTMLElement) { if (this.active && root.contains(this.active.trigger)) this.close(); }
  focus(select: HTMLSelectElement) { this.controls.get(select)?.trigger.focus(); }
}

export function positionPicker(trigger: HTMLElement, panel: HTMLElement, minWidth = 200, maxHeight = 260) {
  const anchor = trigger.getBoundingClientRect(), gap = 5, edge = 8;
  const width = Math.min(Math.max(anchor.width, minWidth), window.innerWidth - edge * 2);
  panel.style.width = `${width}px`;
  const below = window.innerHeight - anchor.bottom - gap - edge, above = anchor.top - gap - edge;
  const down = below >= Math.min(maxHeight - 20, panel.scrollHeight) || below >= above;
  panel.style.maxHeight = `${Math.max(24, Math.min(maxHeight, down ? below : above))}px`;
  panel.style.left = `${Math.max(edge, Math.min(anchor.left, window.innerWidth - width - edge))}px`;
  panel.style.top = `${down ? anchor.bottom + gap : Math.max(edge, anchor.top - panel.getBoundingClientRect().height - gap)}px`;
}

let nextId = 0;
function optionIcon(option: HTMLOptionElement | undefined, className: string) {
  const icon = option?.dataset.icon, src = option?.dataset.iconSrc, glyph = option?.dataset.glyph;
  if (glyph) {
    const span = document.createElement('span');
    span.className = `${className} status-bar-glyph`; span.textContent = glyph; span.setAttribute('aria-hidden', 'true');
    if (icon) span.dataset.icon = icon;
    return span;
  }
  if (src) {
    const image = document.createElement('img');
    image.className = `${className} dropdown-image`; image.alt = ''; image.src = src;
    if (icon) image.dataset.icon = icon;
    return image;
  }
  if (icon) {
    const span = document.createElement('span');
    span.className = `${className} codicon codicon-${icon}`; span.setAttribute('aria-hidden', 'true');
    return span;
  }
}
class Dropdown {
  readonly trigger = document.createElement('button');
  private wrapper = document.createElement('span');
  private menu = document.createElement('div');
  private caption = document.createElement('span');
  private description?: HTMLElement;
  private leadingIcon?: HTMLElement;
  private iconSignature = '';
  private signature = '';
  private rows: HTMLElement[] = [];
  private groups: Array<{ header: HTMLElement; indices: number[] }> = [];
  private searchInput?: HTMLInputElement;
  private emptyNotice?: HTMLElement;
  private index = -1;
  private search = '';
  private searchedAt = 0;
  get isOpen() { return !this.menu.hidden; }
  constructor(private select: HTMLSelectElement, toggle: () => void, private dismiss: (restore?: boolean) => void) {
    const id = select.id || `tandem-picker-${++nextId}`;
    this.wrapper.className = 'tandem-dropdown'; this.wrapper.dataset.select = id;
    select.before(this.wrapper); this.wrapper.append(select, this.trigger, this.menu);
    select.hidden = true; select.tabIndex = -1;
    this.trigger.type = 'button'; this.trigger.className = 'dropdown-trigger'; this.trigger.id = `${id}-trigger`;
    if (select.dataset.shortcut) this.trigger.dataset.shortcut = select.dataset.shortcut;
    this.trigger.setAttribute('aria-haspopup', 'listbox'); this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.setAttribute('aria-controls', `${id}-options`);
    const describedBy = select.getAttribute('aria-describedby');
    if (describedBy) this.trigger.setAttribute('aria-describedby', describedBy);
    if (select.dataset.focusKey) this.trigger.dataset.focusKey = `${select.dataset.focusKey}:picker`;
    this.caption.className = 'dropdown-caption';
    const chevron = document.createElement('span'); chevron.className = 'codicon codicon-chevron-down'; chevron.setAttribute('aria-hidden', 'true');
    if (select.hasAttribute('data-show-description')) {
      const copy = document.createElement('span'); copy.className = 'dropdown-copy';
      this.description = document.createElement('span'); this.description.className = 'dropdown-description';
      copy.append(this.caption, this.description); this.trigger.append(copy);
    } else this.trigger.append(this.caption);
    this.trigger.append(chevron); this.trigger.onclick = toggle;
    this.menu.id = `${id}-options`; this.menu.className = 'dropdown-menu'; this.menu.hidden = true;
    this.menu.setAttribute('role', 'listbox'); this.menu.tabIndex = -1;
    this.trigger.onkeydown = event => {
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); if (this.menu.hidden) toggle();
        if (event.key === 'Home' || event.key === 'End') this.move(event.key === 'Home' ? 0 : this.select.options.length - 1, event.key === 'Home' ? 1 : -1);
      }
    };
    this.menu.onkeydown = event => {
      const typing = event.target === this.searchInput;
      if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', 'Escape'].includes(event.key) || (!typing && event.key === ' ')) {
        if (typing && (event.key === 'Home' || event.key === 'End')) return;
        event.preventDefault(); event.stopPropagation();
        if (event.key === 'Escape') this.dismiss();
        else if (event.key === 'Enter' || event.key === ' ') this.choose(this.index);
        else if (event.key === 'Home' || event.key === 'End') this.move(event.key === 'Home' ? 0 : this.select.options.length - 1, event.key === 'Home' ? 1 : -1);
        else this.move(this.index + (event.key === 'ArrowDown' ? 1 : -1), event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Tab') { this.trigger.focus(); this.dismiss(false); }
      else if (!typing && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault(); this.search = Date.now() - this.searchedAt > 600 ? event.key : this.search + event.key;
        this.searchedAt = Date.now();
        const found = [...this.select.options].findIndex((option, i) => !option.disabled && !this.rows[i]?.hidden && option.text.toLowerCase().startsWith(this.search.toLowerCase()));
        if (found >= 0) this.move(found, 1);
      }
    };
    select.addEventListener('change', () => this.sync());
    select.addEventListener('invalid', event => {
      event.preventDefault(); this.trigger.setAttribute('aria-invalid', 'true'); this.trigger.focus();
      if (this.menu.hidden) toggle();
    });
  }
  contains(target: Node) { return this.wrapper.contains(target); }
  sync() {
    this.trigger.disabled = this.select.disabled; this.trigger.title = this.select.title;
    if (this.select.validity.valid) this.trigger.removeAttribute('aria-invalid');
    const label = this.select.getAttribute('aria-label') ?? 'Choose';
    const selected = this.select.options[this.select.selectedIndex];
    this.trigger.setAttribute('aria-label', `${label}: ${selected?.text ?? 'Choose…'}`);
    this.menu.setAttribute('aria-label', label);
    this.caption.textContent = selected?.text ?? 'Choose…';
    if (this.description) { this.description.textContent = selected?.title ?? ''; this.description.hidden = !selected?.title; }
    const iconSignature = JSON.stringify([selected?.dataset.icon, selected?.dataset.iconSrc, selected?.dataset.glyph]);
    if (iconSignature !== this.iconSignature) {
      this.iconSignature = iconSignature; this.leadingIcon?.remove();
      this.leadingIcon = optionIcon(selected, 'dropdown-leading-icon');
      if (this.leadingIcon) this.trigger.prepend(this.leadingIcon);
    }
    const searchable = this.select.hasAttribute('data-searchable');
    const signature = JSON.stringify([searchable, [...this.select.options].map(o => [o.value, o.text, o.title, o.disabled, o.dataset.icon, o.dataset.iconSrc, o.dataset.glyph, o.parentElement?.tagName === 'OPTGROUP' ? (o.parentElement as HTMLOptGroupElement).label : ''])]);
    if (signature !== this.signature) {
      this.signature = signature; this.menu.replaceChildren();
      this.rows = []; this.groups = []; this.searchInput = undefined; this.emptyNotice = undefined;
      if (searchable) {
        const box = document.createElement('div'); box.className = 'dropdown-search';
        const icon = document.createElement('span'); icon.className = 'codicon codicon-search'; icon.setAttribute('aria-hidden', 'true');
        const input = document.createElement('input'); input.type = 'search'; input.className = 'dropdown-search-input';
        input.placeholder = this.select.dataset.searchPlaceholder || 'Filter…';
        input.setAttribute('aria-label', input.placeholder);
        input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-controls', this.menu.id); input.setAttribute('aria-expanded', 'true');
        input.oninput = () => this.applyFilter(input.value);
        box.append(icon, input); this.menu.append(box); this.searchInput = input;
      }
      let optionIndex = 0;
      const appendOption = (option: HTMLOptionElement, groupLabel?: string) => {
        const index = optionIndex++;
        const row = document.createElement('div'); row.className = 'dropdown-option'; row.id = `${this.menu.id}-${index}`;
        row.setAttribute('role', 'option'); row.setAttribute('aria-disabled', String(option.disabled)); row.dataset.value = option.value;
        row.dataset.search = `${option.text} ${option.title} ${groupLabel ?? ''}`.toLowerCase();
        const check = document.createElement('span'); check.className = 'dropdown-check codicon codicon-check'; check.setAttribute('aria-hidden', 'true');
        const copy = document.createElement('span'); copy.className = 'dropdown-copy';
        const name = document.createElement('span'); name.textContent = option.text; copy.append(name);
        if (option.title) { const description = document.createElement('span'); description.className = 'dropdown-description'; description.textContent = option.title; copy.append(description); }
        const icon = optionIcon(option, 'dropdown-option-icon');
        if (icon) row.append(icon);
        row.append(copy, check); row.onclick = () => this.choose(index);
        row.onpointermove = () => { if (!option.disabled) this.highlight(index); };
        // Keep focus in the listbox while the pointer chooses a row.
        row.onmousedown = event => event.preventDefault(); this.menu.append(row);
        this.rows[index] = row;
        return index;
      };
      for (const child of [...this.select.children]) {
        if (child.tagName === 'OPTGROUP') {
          const group = child as HTMLOptGroupElement;
          const header = document.createElement('div'); header.className = 'dropdown-group-label'; header.textContent = group.label; header.setAttribute('role', 'presentation');
          this.menu.append(header);
          const indices: number[] = [];
          for (const option of [...group.children]) if (option.tagName === 'OPTION') indices.push(appendOption(option as HTMLOptionElement, group.label));
          this.groups.push({ header, indices });
        } else if (child.tagName === 'OPTION') {
          appendOption(child as HTMLOptionElement);
        }
      }
      if (searchable) {
        const empty = document.createElement('div'); empty.className = 'dropdown-empty'; empty.textContent = this.select.dataset.emptyText || 'No matches'; empty.hidden = true;
        this.menu.append(empty); this.emptyNotice = empty;
      }
      if (!this.menu.hidden) this.move(Math.max(0, this.select.selectedIndex), 1);
    }
    this.rows.forEach((row, index) => row.setAttribute('aria-selected', String(index === this.select.selectedIndex)));
    if (this.select.disabled || this.select.closest('[hidden]:not(select)')) this.close();
    if (!this.menu.hidden) this.position();
  }
  private applyFilter(raw: string) {
    const query = raw.trim().toLowerCase();
    let visible = 0;
    this.rows.forEach(row => {
      const match = !query || (row.dataset.search ?? '').includes(query);
      row.hidden = !match;
      if (match) visible++;
    });
    for (const group of this.groups) {
      group.header.hidden = !group.indices.some(i => !this.rows[i]?.hidden);
    }
    if (this.emptyNotice) this.emptyNotice.hidden = visible > 0;
    if (this.index < 0 || this.rows[this.index]?.hidden) this.move(0, 1);
    if (!this.menu.hidden) this.position();
  }
  open() {
    if (this.select.disabled) return;
    this.menu.hidden = false; this.trigger.setAttribute('aria-expanded', 'true'); this.search = '';
    if (this.searchInput) { this.searchInput.value = ''; this.applyFilter(''); }
    this.position(); this.move(Math.max(0, this.select.selectedIndex), 1);
    (this.searchInput ?? this.menu).focus({ preventScroll: true });
  }
  close(restoreFocus = false) {
    const wasOpen = !this.menu.hidden; this.menu.hidden = true; this.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && wasOpen && this.trigger.isConnected && !this.trigger.disabled) this.trigger.focus({ preventScroll: true });
  }
  position() {
    positionPicker(this.trigger, this.menu, this.searchInput ? 250 : 200, this.searchInput ? 340 : 260);
  }
  private highlight(index: number) {
    this.index = index;
    this.rows.forEach((row, i) => row.dataset.active = String(i === index));
    const row = this.rows[index];
    if (row) {
      this.menu.setAttribute('aria-activedescendant', row.id);
      this.searchInput?.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView?.({ block: 'nearest' });
    }
  }
  private move(start: number, direction: number) {
    const options = [...this.select.options];
    for (let n = 0; n < options.length; n++) {
      const index = ((start + direction * n) % options.length + options.length) % options.length;
      if (!options[index]!.disabled && !this.rows[index]?.hidden) { this.highlight(index); return; }
    }
    this.index = -1; this.menu.removeAttribute('aria-activedescendant'); this.searchInput?.removeAttribute('aria-activedescendant');
  }
  private choose(index: number) {
    if (this.select.disabled || index < 0 || this.select.options[index]?.disabled || this.rows[index]?.hidden) return;
    const changed = this.select.selectedIndex !== index;
    this.select.selectedIndex = index; this.dismiss(); this.sync();
    if (changed) this.select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  dispose() { this.close(); this.wrapper.remove(); }
}

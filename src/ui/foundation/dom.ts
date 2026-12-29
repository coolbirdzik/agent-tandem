/** Create an element with optional text and class; text is always assigned as text, never as markup. */
export function createElement<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function createSvgElement<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** Leave matching nodes attached so focus, selection and hover survive refreshes. */
export function reconcileChildren(root: HTMLElement, children: HTMLElement[]) {
  const retained = new Set(children);
  for (const child of [...root.children]) if (!retained.has(child as HTMLElement)) child.remove();
  children.forEach((child, index) => {
    if (root.children[index] !== child) root.insertBefore(child, root.children[index] ?? null);
  });
}

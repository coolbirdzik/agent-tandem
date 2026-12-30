// Previous and next buttons that step through your messages.
import { element, shared } from './context';
import { dialogs } from './dialogs';

export const messageNav = element('message-nav');
export const messageAnchors = () => [...element('conversation').querySelectorAll<HTMLElement>('article.message.user')];
export let selectedMessage: { key: string; id: string; scrollTop: number } | undefined;
export function clearMessageSelection() {
  selectedMessage = undefined;
  for (const node of document.querySelectorAll('.message-focused')) node.classList.remove('message-focused');
}
/** The newest message at or above the viewport top is the one being read. */
function currentMessage(anchors: HTMLElement[]) {
  const scroller = document.querySelector<HTMLElement>('.scroll-body')!;
  if (selectedMessage) {
    const index = anchors.findIndex(anchor => anchor.dataset.messageId === selectedMessage!.id);
    if (selectedMessage.key === element('conversation').dataset.key && index >= 0 && Math.abs(scroller.scrollTop - selectedMessage.scrollTop) < 2) return index;
    clearMessageSelection();
  }
  // At the bottom, start from the latest request even if it cannot align to the top.
  if (scroller.clientHeight > 0 && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 2) return anchors.length - 1;
  const top = scroller.getBoundingClientRect().top + 12;
  let index = 0;
  anchors.forEach((anchor, position) => { if (anchor.getBoundingClientRect().top <= top) index = position; });
  return index;
}
export function updateMessageNav(anchors = messageAnchors()) {
  if (messageNav.hidden) return;
  const index = currentMessage(anchors), label = `${index + 1}/${anchors.length}`;
  if (element('message-position').textContent !== label) element('message-position').textContent = label;
  element<HTMLButtonElement>('message-previous').disabled = index === 0;
  element<HTMLButtonElement>('message-next').disabled = index === anchors.length - 1;
}
function jumpToMessage(direction: -1 | 1) {
  if (shared.activeSubagent) return;
  const anchors = messageAnchors();
  if (anchors.length < 2) return;
  const scroller = document.querySelector<HTMLElement>('.scroll-body')!;
  const target = Math.max(0, Math.min(anchors.length - 1, currentMessage(anchors) + direction));
  clearMessageSelection();
  const anchor = anchors[target]!;
  scroller.scrollTop += anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
  selectedMessage = { key: element('conversation').dataset.key!, id: anchor.dataset.messageId!, scrollTop: scroller.scrollTop };
  anchor.tabIndex = -1; anchor.focus({ preventScroll: true });
  anchor.classList.add('message-focused');
  updateMessageNav();
}
let navFrame = false;
export function bindMessageNavigation() {
  element('message-previous').onclick = () => jumpToMessage(-1);
  element('message-next').onclick = () => jumpToMessage(1);
  document.querySelector<HTMLElement>('.scroll-body')!.addEventListener('scroll', () => {
    if (navFrame) return;
    navFrame = true;
    requestAnimationFrame(() => { navFrame = false; updateMessageNav(); });
  });
  window.addEventListener('resize', () => { clearMessageSelection(); updateMessageNav(); });
  window.addEventListener('keydown', event => {
    if (messageNav.hidden || dialogs.some(dialog => dialog.open) || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault(); jumpToMessage(event.key === 'ArrowUp' ? -1 : 1);
  });
}

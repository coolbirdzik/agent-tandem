// Page and tab navigation, the sidebar and the pinned tab bar.
import { renderCLIs } from './clis';
import { api, datePickers, dropdowns, el, send, shared } from './context';
import { closeCleanChoices, storagePage } from './storage';

const savedViewState = api.getState();
let sidebarCollapsed = savedViewState?.sidebarCollapsed ?? window.innerWidth <= 600;
function syncSidebar() {
  document.body.dataset.sidebarCollapsed = String(sidebarCollapsed);
  const toggle = el<HTMLButtonElement>('sidebar-toggle'), label = sidebarCollapsed ? 'Show tab labels' : 'Hide tab labels';
  toggle.setAttribute('aria-expanded', String(!sidebarCollapsed)); toggle.setAttribute('aria-label', label); toggle.title = label;
  toggle.querySelector('.codicon')!.className = `codicon codicon-${sidebarCollapsed ? 'unfold' : 'fold'}`;
  document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => {
    if (sidebarCollapsed) button.title = button.getAttribute('aria-label')!;
    else button.removeAttribute('title');
  });
}
export let currentPage = 'dashboard';
const DASHBOARD_TABS = ['overview', 'quota', 'conversations', 'details'] as const;
type DashboardTab = typeof DASHBOARD_TABS[number];
function showTab(tab: DashboardTab, focus = false) {
  const tabs = document.querySelector<HTMLElement>('.dashboard-toolbar')!, styles = getComputedStyle(tabs);
  const stickyTop = Number.parseFloat(styles.top);
  const changed = tabs.querySelector('[aria-selected=true]')?.getAttribute('data-tab') !== tab;
  const pinned = window.scrollY > 0 && tabs.getBoundingClientRect().top <= stickyTop + 1;
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    const selected = button.dataset.tab === tab; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1;
  });
  for (const name of DASHBOARD_TABS) el(`panel-${name}`).hidden = name !== tab;
  if (tab !== 'quota') dropdowns.closeWithin(el('panel-quota'));
  // A pinned tab switch starts at the new panel, even after scrolling deep into the old one.
  if (changed && pinned) {
    const top = el(`panel-${tab}`).getBoundingClientRect().top + window.scrollY - stickyTop - tabs.offsetHeight - (Number.parseFloat(styles.marginBottom) || 0);
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }
  if (focus) {
    const button = el(`tab-${tab}`);
    button.focus({ preventScroll: true });
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }
  syncStickyTabs();
}
export function page(value: string) {
  if (value !== currentPage) dropdowns.close();
  if (value !== 'storage') closeCleanChoices();
  currentPage = value;
  if (value === 'storage') storagePage(shared.currentStoragePage);
  el('dashboard').hidden = value !== 'dashboard'; el('preferences').hidden = value !== 'preferences'; el('storage').hidden = value !== 'storage';
  el('managed-accounts').hidden = value !== 'accounts';
  el('clis').hidden = value !== 'clis';
  renderCLIs();
  datePickers.sync();
  document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.page === value)));
}
function syncStickyLayout() {
  syncStickyTabs();
}
export function syncStickyTabs() {
  for (const tabs of document.querySelectorAll<HTMLElement>('.settings-subnav')) {
    const pinned = !tabs.closest('[hidden]') && window.scrollY > 0 && tabs.getBoundingClientRect().top <= Number.parseFloat(getComputedStyle(tabs).top) + 1;
    tabs.toggleAttribute('data-stuck', pinned);
  }
}
let stickyFrame: number | undefined;

/** Attach this section's controls. The page calls it once at startup. */
export function bindNavigation() {
  syncSidebar();
  el('sidebar-toggle').onclick = () => {
    dropdowns.close(); sidebarCollapsed = !sidebarCollapsed; syncSidebar();
    api.setState({ ...savedViewState, sidebarCollapsed });
    syncStickyLayout();
  };
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    button.onclick = () => showTab(button.dataset.tab as DashboardTab);
    button.onkeydown = event => {
      const index = DASHBOARD_TABS.indexOf(button.dataset.tab as DashboardTab);
      const next = ({ ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: DASHBOARD_TABS.length - 1 } as Record<string, number>)[event.key];
      if (next === undefined) return;
      event.preventDefault(); showTab(DASHBOARD_TABS[(next + DASHBOARD_TABS.length) % DASHBOARD_TABS.length]!, true);
    };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => { button.onclick = () => { page(button.dataset.page!); if (button.dataset.page === 'clis') send('refreshCLIs'); if (button.dataset.page === 'storage') send('storage'); if (button.dataset.page === 'accounts') send('accountAction', { action: 'refresh' }); }; });
  syncStickyLayout();
  window.addEventListener('resize', syncStickyLayout);
  window.addEventListener('scroll', () => {
    stickyFrame ??= requestAnimationFrame(() => { stickyFrame = undefined; syncStickyTabs(); });
  }, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(syncStickyLayout);
    observer.observe(el('settings-sidebar')); observer.observe(el('account-picker'));
    for (const id of ['dashboard', 'managed-accounts', 'clis', 'preferences', 'storage']) observer.observe(el(id));
  }
}

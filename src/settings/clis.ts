// The CLI manager page.
import { accountProviderName } from '../core/account-providers';
import { createElement as node } from '../ui/foundation/dom';
import { CLIManagerView } from '../ui/organisms/cli-manager-view';
import { accountAppIcon } from './account-status';
import { dropdowns, el, send, shared } from './context';
import { currentPage, syncStickyTabs } from './navigation';

const cliManagerView = new CLIManagerView(el('cli-manager'), el('cli-manager-status'), request => send('cliAction', request), executable => send('copyCLIPath', executable), () => dropdowns.sync(), () => { dropdowns.close(); renderCLIs(); }, provider => accountAppIcon(provider));
export function renderCLIs() {
  const clis = shared.state?.clis;
  cliManagerView.render({ ...clis, visible: currentPage === 'clis' });
  el<HTMLButtonElement>('cli-refresh').disabled = !!clis?.cliManager?.busy;
  const probe = el<HTMLButtonElement>('probe');
  probe.disabled = !!clis?.checkingProviders || !!clis?.cliManager?.busy || clis?.cliManager?.trusted === false;
  probe.textContent = clis?.checkingProviders ? 'Checking…' : 'Check';
  el('providers').replaceChildren(...(clis?.providers ?? []).map(provider => {
    const item = node('article', undefined, 'provider-check-result');
    item.hidden = provider.provider !== cliManagerView.selectedProvider;
    item.append(node('h3', accountProviderName(provider.provider)), node('p', `${provider.available ? 'Available' : 'Unavailable'}${provider.version ? ` · ${provider.version}` : ''}`, 'muted'));
    if (provider.executable) item.append(node('p', provider.executable, 'provider-check-path'));
    item.append(node('p', provider.detail));
    return item;
  }));
  dropdowns.sync();
  syncStickyTabs();
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindClis() {
  el('cli-refresh').onclick = () => send('refreshCLIs');
  el('probe').onclick = () => send('probe', { provider: cliManagerView.selectedProvider });
}

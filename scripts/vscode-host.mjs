import path from 'node:path';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';

/**
 * VS Code for the host tests: VSCODE_EXECUTABLE_PATH, else the default installation.
 * Returns undefined when neither exists, which makes @vscode/test-electron download a copy.
 */
export function vscodeExecutable() {
  if (process.env.VSCODE_EXECUTABLE_PATH) return process.env.VSCODE_EXECUTABLE_PATH;
  const candidates = process.platform === 'win32'
    ? [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs/Microsoft VS Code/Code.exe')]
    : process.platform === 'darwin'
      ? ['Code', 'Electron'].map(name => `/Applications/Visual Studio Code.app/Contents/MacOS/${name}`)
      : [];
  return candidates.find(file => file && existsSync(file));
}

/** Drop variables inherited from a running VS Code or Electron app; they can point the test window at that instance. */
export function isolateHostEnvironment() {
  for (const name of Object.keys(process.env)) {
    if (/^(VSCODE_|ELECTRON_)/.test(name) && name !== 'VSCODE_EXECUTABLE_PATH') delete process.env[name];
  }
}

/** A free local port for --remote-debugging-port. */
export async function freePort() {
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address(); await new Promise(resolve => server.close(resolve));
  return port;
}

/**
 * Make the test window behave as focused until it closes. Without this, VS Code does not move focus between
 * editors while another application is in front, so navigation tests depend on nobody touching the computer.
 */
export async function emulateFocus(port) {
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) {
    const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json(), () => []);
    const page = pages.find(page => page.type === 'page' && page.url.includes('workbench'));
    if (!page) continue;
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', () => reject(new Error('Could not connect to the test window.')), { once: true }); });
    // The emulation lasts as long as this connection, which ends with the window.
    socket.send(JSON.stringify({ id: 1, method: 'Emulation.setFocusEmulationEnabled', params: { enabled: true } }));
    return;
  }
  throw new Error('Timed out connecting to the test window.');
}

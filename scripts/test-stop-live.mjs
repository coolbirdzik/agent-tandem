import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { runTests } from '@vscode/test-electron';
import { isolateHostEnvironment, vscodeExecutable } from './vscode-host.mjs';
import { providerTestHomes } from './provider-test-homes.mjs';
isolateHostEnvironment();
const root = process.cwd(), runtime = path.join(root, '.test-runtime', `stop-live-${Date.now()}`);
const workspace = path.join(runtime, 'workspace'), profile = path.join(runtime, 'profile');
await mkdir(workspace, { recursive: true }); await mkdir(path.join(profile, 'User'), { recursive: true });
await writeFile(path.join(workspace, 'stop-tool.mjs'), `import { writeFileSync } from 'node:fs';
writeFileSync('partial.txt', 'agent partial work\\n');
writeFileSync('started.txt', 'started');
let tick = 0;
writeFileSync('heartbeat.txt', String(tick));
const timer = setInterval(() => writeFileSync('heartbeat.txt', String(++tick)), 100);
setTimeout(() => { clearInterval(timer); writeFileSync('finished.txt', 'should not happen'); }, 60_000);
`);
await writeFile(path.join(profile, 'User/settings.json'), JSON.stringify({ 'window.restoreWindows': 'none', 'files.hotExit': 'off' }));
const providerHomes = await providerTestHomes(runtime);
await runTests({
  vscodeExecutablePath: vscodeExecutable(),
  extensionDevelopmentPath: root, extensionTestsPath: path.join(root, 'dist/stop-live-tests.js'),
  extensionTestsEnv: { ...providerHomes, AGENT_TANDEM_STOP_REPORT: path.join(root, 'artifacts/stop-live-test.json') },
  launchArgs: [workspace, '--user-data-dir', profile, '--extensions-dir', path.join(runtime, 'extensions'), '--new-window', '--disable-extensions', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust'],
});

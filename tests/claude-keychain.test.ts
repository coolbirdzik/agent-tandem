import { afterEach, expect, it, vi } from 'vitest';
import { macKeychain } from '../src/core/claude-keychain';

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: execute }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it.each([
  ['desktop-user', 'desktop-user'],
  ['invalid login name', 'claude-code-user'],
])('reads the same Keychain item as Claude Code with USER=%s', async (username, account) => {
  vi.stubEnv('USER', username);
  const content = JSON.stringify({ claudeAiOauth: { accessToken: 'fixture' } });
  execute.mockImplementation((_file, _args, _options, callback) => callback(null, content));

  await expect(macKeychain.read('fixture-service')).resolves.toEqual({ account, content });
  expect(execute).toHaveBeenCalledExactlyOnceWith('security',
    ['find-generic-password', '-a', account, '-s', 'fixture-service', '-w'], expect.any(Object), expect.any(Function));
});

it('allows the file fallback when the CLI Keychain item is missing without reading another username', async () => {
  vi.stubEnv('USER', 'desktop-user');
  execute.mockImplementation((_file, _args, _options, callback) => callback({ code: 44 }, ''));

  await expect(macKeychain.read('fixture-service')).resolves.toBeUndefined();
  expect(execute).toHaveBeenCalledExactlyOnceWith('security',
    ['find-generic-password', '-a', 'desktop-user', '-s', 'fixture-service', '-w'], expect.any(Object), expect.any(Function));
});

it('detects the alternate entry from metadata and protects it when Claude uses the fallback username', async () => {
  vi.stubEnv('USER', 'desktop-user');
  execute.mockImplementation((_file, _args, _options, callback) => callback(null, 'fixture attributes'));
  await expect(macKeychain.unusedEntry!('fixture-service')).resolves.toBe('claude-code-user');
  expect(execute).toHaveBeenCalledExactlyOnceWith('security',
    ['find-generic-password', '-a', 'claude-code-user', '-s', 'fixture-service'], expect.any(Object), expect.any(Function));

  execute.mockClear(); vi.stubEnv('USER', 'invalid login name');
  await expect(macKeychain.unusedEntry!('fixture-service')).resolves.toBeUndefined();
  expect(execute).not.toHaveBeenCalled();
});

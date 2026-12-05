import { describe, expect, it } from 'vitest';
import { SignInChanges } from '../src/core/sign-in-changes';

const codex = { signedIn: true, method: 'ChatGPT', email: 'one@example.test', id: 'one' };
const claude = { signedIn: true, method: 'Claude account', email: 'one@example.test', organization: 'personal' };

describe('Native sign-in change notifications', () => {
  it('baselines each provider without prompting and ignores display-only changes', () => {
    const changes = new SignInChanges();
    expect(changes.observe('Codex', codex)).toBe(false);
    expect(changes.observe('Claude', claude)).toBe(false);
    expect(changes.observe('Codex', { ...codex, plan: 'pro', email: 'renamed@example.test' })).toBe(false);
    expect(changes.observe('Claude', { ...claude, email: ' ONE@EXAMPLE.TEST ', plan: 'max' })).toBe(false);
    expect(changes.observe('Codex', undefined)).toBe(false);
    expect(changes.observe('Codex', codex)).toBe(false);
  });

  it('offers once per transition, including a return to a previous account', () => {
    const changes = new SignInChanges();
    changes.observe('Codex', codex);
    expect(changes.observe('Codex', { ...codex, id: 'two' })).toBe(true);
    expect(changes.offerRestart('Codex')).toBe(true);
    expect(changes.offerRestart('Codex')).toBe(false);
    expect(changes.observe('Codex', { ...codex, id: 'two', plan: 'pro' })).toBe(false);
    expect(changes.observe('Codex', codex)).toBe(true);
    expect(changes.offerRestart('Codex')).toBe(true);
  });

  it('detects sign-in, sign-out, authentication method and organization changes', () => {
    const changes = new SignInChanges();
    expect(changes.observe('Claude', { signedIn: false, method: 'Not signed in' })).toBe(false);
    expect(changes.observe('Claude', claude)).toBe(true);
    expect(changes.observe('Claude', { ...claude, organization: 'work' })).toBe(true);
    expect(changes.observe('Claude', { signedIn: true, method: 'API key' })).toBe(true);
    expect(changes.observe('Claude', { signedIn: true, method: 'bedrock' })).toBe(true);
    expect(changes.observe('Claude', { signedIn: false, method: 'Not signed in' })).toBe(true);
    expect(changes.observe('Claude', { signedIn: false, method: 'API key' })).toBe(false);
  });

  it('preserves managed switch prompts for same-account grants and failed refreshes', () => {
    const changes = new SignInChanges();
    changes.observe('Codex', codex);
    // Managed observations defer notification until the switch UI finishes.
    expect(changes.observe('Codex', { ...codex, id: 'two' })).toBe(true);
    expect(changes.offerRestart('Codex', true)).toBe(true);
    expect(changes.offerRestart('Codex')).toBe(false);
    expect(changes.offerRestart('Codex', true)).toBe(true);
    expect(changes.offerRestart('Claude', true)).toBe(true);
    expect(changes.observe('Claude', claude)).toBe(false);
    expect(changes.offerRestart('Claude')).toBe(false);
  });
});

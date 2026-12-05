import { describe, expect, it } from 'vitest';
import { accountDisplayProfile, accountHeading } from '../src/core/account-display';
import type { AccountIdentity } from '../src/providers/account-status';
import type { AccountProvider } from '../src/core/account-providers';

describe('Account heading metadata', () => {
  const identity: AccountIdentity = { signedIn: true, email: 'one@example.test', method: 'ChatGPT', plan: 'pro_lite', id: 'opaque-id' };
  it('puts the email and normalized plan in the title and keeps custom names in the description', () => {
    expect(accountHeading('Codex', identity, 'Work')).toEqual({ title: identity.email, plan: 'pro lite', description: 'Codex · Work · ChatGPT' });
  });
  it('omits duplicate email, plan, provider and generic sign-in descriptions', () => {
    expect(accountHeading('Codex', identity, ' ONE@example.test ').description).toBe('Codex · ChatGPT');
    expect(accountHeading('Codex', identity, 'pro lite').description).toBe('Codex · ChatGPT');
    expect(accountHeading('Codex', identity, 'Codex').description).toBe('Codex · ChatGPT');
    expect(accountHeading('Claude', { ...identity, method: 'Claude account', organization: 'Acme' }, 'Work').description).toBe('Claude Code · Work · Acme');
    expect(accountHeading('Claude', { ...identity, method: 'Claude account', organization: identity.email }, identity.email).description).toBe('Claude Code');
  });
  it.each(['Cursor', 'Antigravity'] as const)('does not repeat generic %s metadata or an email', provider => {
    expect(accountHeading(provider, { ...identity, method: `${provider} account` }, identity.email).description).toBe(provider);
  });
  it('uses readable fallbacks without exposing native IDs or empty separators', () => {
    expect(accountHeading('Codex', { signedIn: true, method: 'API key', id: 'secret-id' })).toEqual({ title: 'API key', plan: undefined, description: 'Codex' });
    expect(accountHeading('Cursor', { signedIn: true, method: 'Cursor account' }, 'Work').title).toBe('Work');
    expect(accountHeading('Claude', undefined, undefined, 'Account not loaded')).toEqual({ title: 'Account not loaded', plan: undefined, description: 'Claude Code' });
  });
  it('matches names only to the same provider and native identity, preferring an active saved copy', () => {
    const profile = (id: string, provider: AccountProvider, account: AccountIdentity, active = false) => ({ id, provider, label: id, createdAt: 1, identity: account, active });
    const profiles = [profile('wrong-provider', 'Claude', identity), profile('wrong-id', 'Codex', { ...identity, id: 'other-id' }), profile('saved', 'Codex', identity), profile('current', 'Codex', identity, true)];
    expect(accountDisplayProfile('Codex', identity, profiles)?.label).toBe('current');
    expect(accountDisplayProfile('Codex', { ...identity, email: 'other@example.test' }, profiles)).toBeUndefined();
    expect(accountDisplayProfile('Codex', undefined, profiles)).toBeUndefined();
    expect(accountDisplayProfile('Codex', identity, [{ id: 'status-only', provider: 'Codex', label: 'Work', createdAt: 1, status: { status: 'ready', account: identity } }])?.label).toBe('Work');
  });
});

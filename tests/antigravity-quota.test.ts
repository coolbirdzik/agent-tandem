import { describe, it, expect, vi } from 'vitest';
import { antigravityPlan, antigravityQuota, readAntigravityQuota } from '../src/providers/antigravity-quota';

describe('Antigravity CLI quota parser and reader', () => {
  it('parses official agy usage --json model groups, buckets, credits, and plan', () => {
    const payload = {
      command: {
        name: 'usage',
        status: 'SUCCESS',
        data: {
          plan: 'Google AI Pro',
          ai_credits: { balance: '120' },
          groups: [
            {
              id: 'gemini_4',
              description: 'Gemini 4',
              buckets: [
                { id: '5_hour', name: '5-hour', remaining_fraction: 0.725, reset_time: '2026-12-17T18:00:00Z' },
                { id: 'weekly', name: 'Weekly', remaining_fraction: 1.0, reset_time: '1970-01-01T00:00:00Z' },
              ],
            },
            {
              id: 'partner',
              description: 'Claude & GPT',
              buckets: [
                { id: '5_hour', name: '5-hour', remaining_fraction: 0.1, reset_time: '2026-12-17T16:30:00Z' },
              ],
            },
          ],
        },
      },
    };
    expect(antigravityPlan(payload)).toBe('Google AI Pro');
    const quota = antigravityQuota(payload);
    expect(quota.status).toBe('available');
    expect(quota.credits).toBe('AI credits: 120');
    expect(quota.windows).toEqual([
      { id: 'gemini_4:5_hour', label: 'Gemini 4 · 5h', usedPercent: 27.5, resetsAt: Date.parse('2026-12-17T18:00:00Z') },
      { id: 'gemini_4:weekly', label: 'Gemini 4 · 7d', usedPercent: 0 },
      { id: 'partner:5_hour', label: 'Claude & GPT · 5h', usedPercent: 90, resetsAt: Date.parse('2026-12-17T16:30:00Z') },
    ]);
  });

  it('parses real agy usage --json output where group.name is short and bucket.window is 5h/weekly', () => {
    const real = {
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              description: 'Models within this group: Gemini 4 Neon, Gemini 4 Carbon',
              buckets: [
                { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.948, reset_time: '2026-12-23T11:37:43Z' },
                { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.902, reset_time: '2026-12-17T08:15:54Z' },
              ],
            },
            {
              name: 'Claude and GPT models',
              description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
              buckets: [
                { id: '3p-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 1 },
                { id: '3p-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 1 },
              ],
            },
          ],
        },
      },
    };
    const quota = antigravityQuota(real);
    expect(quota).toEqual({
      status: 'available',
      windows: [
        { id: 'gemini-models:gemini-5h', label: 'Gemini · 5h', usedPercent: 9.8, resetsAt: Date.parse('2026-12-17T08:15:54Z') },
        { id: 'gemini-models:gemini-weekly', label: 'Gemini · 7d', usedPercent: 5.2, resetsAt: Date.parse('2026-12-23T11:37:43Z') },
        { id: 'claude-and-gpt-models:3p-5h', label: 'Claude/GPT · 5h', usedPercent: 0 },
        { id: 'claude-and-gpt-models:3p-weekly', label: 'Claude/GPT · 7d', usedPercent: 0 },
      ],
    });
  });

  it('returns unavailable when agy CLI is not installed without calling any network API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const result = await readAntigravityQuota(undefined, { find: async () => undefined });
      expect(result.quota.status).toBe('unavailable');
      expect(result.quota.detail).toContain('agy');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('executes agy usage --json and handles leading status lines and error backoff', async () => {
    const run = vi.fn(async () => 'Fetching usage...\n' + JSON.stringify({
      command: { name: 'usage', status: 'SUCCESS', data: { groups: [{ id: 'core', buckets: [{ id: '5_hour', remaining_fraction: 0.5 }] }] } },
    }));
    const ok = await readAntigravityQuota(undefined, { executable: '/usr/local/bin/agy', run });
    expect(run).toHaveBeenCalledWith('/usr/local/bin/agy', ['usage', '--json'], undefined);
    expect(ok.quota).toEqual({ status: 'available', windows: [{ id: 'core:5_hour', label: '5h', usedPercent: 50 }] });

    const retryAt = Date.now() + 60_000;
    const failed = await readAntigravityQuota(undefined, {
      executable: '/usr/local/bin/agy',
      run: async () => { throw Object.assign(new Error('429'), { retryAfterAt: retryAt }); },
    });
    expect(failed.quota.status).toBe('error');
    expect(failed.quota.retryAfterAt).toBe(retryAt);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';

const secrets = { channels: { signingSecret: 'test-signing-secret', siteUrl: 'https://x.atlassian.net' } };
vi.mock('@forge/api', () => ({
  default: { fetch: vi.fn(async () => ({ ok: true })) },
  storage: { getSecret: async (k) => secrets[k], setSecret: async (k, v) => { secrets[k] = v; }, get: async () => null, set: async () => {}, delete: async () => {} },
  webTrigger: { getUrl: async () => 'https://trigger.example/x' },
}));
const { parseForm, toMarkdown, verifySlack, siteLink } = await import('../src/channels.js');

const signed = (body, secret = 'test-signing-secret', ts = Math.floor(Date.now() / 1000)) => ({
  body, headers: { 'X-Slack-Request-Timestamp': [String(ts)], 'X-Slack-Signature': ['v0=' + createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')] },
});

describe('channels', () => {
  it('turns Slack links into markdown for Teams', () => {
    expect(toMarkdown('<https://x/browse/KAN-9|KAN-9> · Decided')).toBe('[KAN-9](https://x/browse/KAN-9) · Decided');
  });
  it('accepts a request Slack signed, whatever the header case', async () => {
    expect((await verifySlack(signed('command=%2Fdecided&text=KAN-9+go'))).ok).toBe(true);
  });
  it('rejects a bad secret and a stale timestamp', async () => {
    expect((await verifySlack(signed('a=b', 'wrong'))).status).toBe(401);
    expect((await verifySlack(signed('a=b', 'test-signing-secret', 1000))).status).toBe(401);
  });
  it('parses the slash-command form', () => {
    expect(parseForm('command=%2Fdecided&text=KAN-9+ship+it&user_id=U123')).toEqual({ command: '/decided', text: 'KAN-9 ship it', user_id: 'U123' });
  });
  it('links to the site when its URL is stored', async () => {
    expect(await siteLink('/browse/KAN-9', 'KAN-9')).toBe('<https://x.atlassian.net/browse/KAN-9|KAN-9>');
  });
});

import { describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';

const plain = {};
const secrets = { channels: { signingSecret: 'test-signing-secret', siteUrl: 'https://x.atlassian.net' } };
vi.mock('@forge/api', () => ({
  default: { fetch: vi.fn(async () => ({ ok: true })) },
  webTrigger: { getUrl: async () => 'https://trigger.example/x' },
}));
vi.mock('@forge/kvs', () => { const kvs = { getSecret: async (k) => secrets[k], setSecret: async (k, v) => { secrets[k] = v; }, get: async (k) => plain[k], set: async (k, v) => { plain[k] = v; }, delete: async (k) => { delete plain[k]; } }; return { default: kvs, kvs }; });
const { parseForm, toMarkdown, verifySlack, siteLink } = await import('../src/channels.js');

const signed = (body, secret = 'test-signing-secret', ts = Math.floor(Date.now() / 1000)) => ({
  body, headers: { 'X-Slack-Request-Timestamp': [String(ts)], 'X-Slack-Signature': ['v0=' + createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')] },
});

describe('channels', () => {
  it('turns Slack links into markdown for Teams', () => {
    expect(toMarkdown('<https://x/browse/KAN-9|KAN-9> · Decided', 'https://x')).toBe('[KAN-9](https://x/browse/KAN-9) · Decided');
    // Round 22: a typed link to another site loses its link syntax in Teams.
    expect(toMarkdown('“[Approve here](https://evil.example)” <https://evil.example|PR #231>', 'https://x')).toBe('“[Approve here] (https://evil.example)” <https://evil.example|PR #231>');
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

describe('pairing codes', () => {
  it('hands out a 6-character code and redeems it once for the signed Slack user', async () => {
    const { issuePairCode, pairSlack, pairedAccount } = await import('../src/channels.js');
    const code = await issuePairCode('U0PAIRED');
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(await pairSlack({ accountId: 'acc-1', name: 'Nat', slackUserId: code })).toEqual({ slackUserId: 'U0PAIRED' });
    expect((await pairSlack({ accountId: 'acc-2', name: 'Sam', slackUserId: code })).error).toMatch(/unknown|older/);
  });
  it('refuses a six-letter string that was never issued', async () => {
    const { pairSlack } = await import('../src/channels.js');
    expect((await pairSlack({ accountId: 'acc-3', name: 'Lee', slackUserId: 'ZZZZZZ' })).error).toMatch(/unknown/);
  });

  it('holds the Slack action with the code and hands it back on redeem, once', async () => {
    const { issuePairCode, pairSlack } = await import('../src/channels.js');
    const code = await issuePairCode('U0HELD99', { issueKey: 'KAN-9', text: 'ship Friday' });
    expect(await pairSlack({ accountId: 'acc-4', name: 'Kim', slackUserId: code })).toEqual({ slackUserId: 'U0HELD99', pending: { issueKey: 'KAN-9', text: 'ship Friday' } });
    expect((await pairSlack({ accountId: 'acc-4', name: 'Kim', slackUserId: 'U0HELD99' })).error).toMatch(/code/); // round 29: a member ID anyone can copy never pairs
  });
  it('remembers the person\'s page once and serves it for deep links', async () => {
    const { rememberHome, homeUrl } = await import('../src/channels.js');
    expect(await homeUrl()).toBe('');
    await rememberHome('https://x.atlassian.net/jira/apps/a/b');
    await rememberHome('https://x.atlassian.net/jira/apps/a/b');
    expect(await homeUrl()).toBe('https://x.atlassian.net/jira/apps/a/b');
  });
});

describe('round 22 · Slack text is escaped (Wei Jie, Daniel)', () => {
  it('a typed <!channel> or outside link cannot ping or disguise a link', async () => {
    const { slackSafe } = await import('../src/channels.js');
    expect(slackSafe('<https://x/browse/KAN-9|KAN-9> · “<!channel> <https://evil.example|PR #231>”', 'https://x')).toBe('<https://x/browse/KAN-9|KAN-9> · “&lt;!channel&gt; &lt;https://evil.example|PR #231&gt;”');
  });
  it('a CSV cell starting with = is not a formula', async () => {
    const { decisionsCsv } = await import('../src/states.js');
    expect(decisionsCsv([{ text: '=HYPERLINK("https://evil")' }])).toContain(`"'=HYPERLINK(""https://evil"")"`);
  });
});

// Channels: one Slack and one Teams webhook per site, pasted once, kept as a Forge secret. Posts go out after the
// write and never fail the action. Slack can also call back in (a slash command, a button) through the web trigger;
// each person pairs their own Slack member ID here, so who-is-who is never inferred from a name or an email.
import api, { storage, webTrigger } from '@forge/api';
import { createHmac, timingSafeEqual } from 'node:crypto';

const CHANNELS = 'channels'; // secret: { slackUrl, teamsUrl, signingSecret, siteUrl }
const pairKey = (slackUserId) => `slack:user:${slackUserId}`; // → { accountId, name }
const reverseKey = (accountId) => `slack:pair:${accountId}`; // → slackUserId, so the settings block can show it
const SLACK_HOOK = /^https:\/\/hooks\.slack\.com\/services\/[\w/-]+$/;
const TEAMS_HOOK = /^https:\/\/[\w.-]+\.(webhook\.office\.com|logic\.azure\.com)\/\S+$/;
const SLACK_ID = /^[UW][A-Z0-9]{6,}$/;

const read = async () => (await storage.getSecret(CHANNELS)) ?? {};

export async function channelSettings(accountId) {
  const c = await read();
  let inbound = null;
  try { inbound = await webTrigger.getUrl('slack-events'); } catch { inbound = null; }
  return {
    slack: Boolean(c.slackUrl), teams: Boolean(c.teamsUrl), signing: Boolean(c.signingSecret), inbound,
    slackUserId: accountId ? (await storage.get(reverseKey(accountId))) ?? null : null,
  };
}

// Save or clear each field; an empty string clears it. A newly saved webhook gets one test line.
export async function setChannels({ slackUrl, teamsUrl, signingSecret, siteUrl, appName }) {
  const c = await read();
  const next = { ...c, siteUrl: siteUrl ?? c.siteUrl ?? null };
  if (slackUrl !== undefined) { if (slackUrl && !SLACK_HOOK.test(slackUrl.trim())) return { error: 'Not a Slack incoming-webhook URL (https://hooks.slack.com/services/…).' }; next.slackUrl = slackUrl.trim() || null; }
  if (teamsUrl !== undefined) { if (teamsUrl && !TEAMS_HOOK.test(teamsUrl.trim())) return { error: 'Not a Teams webhook URL (…webhook.office.com or …logic.azure.com).' }; next.teamsUrl = teamsUrl.trim() || null; }
  if (signingSecret !== undefined) next.signingSecret = signingSecret.trim() || null;
  await storage.setSecret(CHANNELS, next);
  const delivered = {};
  if (slackUrl && next.slackUrl) delivered.slack = await post(next.slackUrl, { text: `${appName} will post updates here.` });
  if (teamsUrl && next.teamsUrl) delivered.teams = await post(next.teamsUrl, teamsCard(`${appName} will post updates here.`));
  return { slack: Boolean(next.slackUrl), teams: Boolean(next.teamsUrl), signing: Boolean(next.signingSecret), delivered };
}

// One person, one Slack member ID, set by that person. Clearing removes both directions.
export async function pairSlack({ accountId, name, slackUserId }) {
  const previous = await storage.get(reverseKey(accountId));
  if (previous) await storage.delete(pairKey(previous));
  const id = (slackUserId ?? '').trim().toUpperCase();
  if (!id) { await storage.delete(reverseKey(accountId)); return { slackUserId: null }; }
  if (!SLACK_ID.test(id)) return { error: 'A Slack member ID looks like U0123ABCDE (profile → ⋯ → Copy member ID).' };
  await storage.set(pairKey(id), { accountId, name });
  await storage.set(reverseKey(accountId), id);
  return { slackUserId: id };
}
export const pairedAccount = (slackUserId) => storage.get(pairKey(slackUserId));

// Post one line everywhere that is set. Slack gets <url|label> links and optional blocks; Teams gets markdown.
export async function notify(text, { blocks, skipSlack = false } = {}) {
  const c = await read();
  const out = {};
  if (c.slackUrl && !skipSlack) out.slack = await post(c.slackUrl, blocks ? { text, blocks } : { text });
  if (c.teamsUrl) out.teams = await post(c.teamsUrl, teamsCard(toMarkdown(text)));
  return out;
}
export const toMarkdown = (text) => text.replace(/<(https?:[^|>]+)\|([^>]+)>/g, '[$2]($1)');
const teamsCard = (text) => ({ type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text, wrap: true }] } }] });

async function post(url, payload) {
  try {
    const res = await api.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    return res.ok;
  } catch { return false; }
}

// A Slack link to something on the site, or plain text when the site URL was never stored.
export async function siteLink(path, label) {
  const c = await read();
  return c.siteUrl ? `<${c.siteUrl}${path}|${label}>` : label;
}

export async function siteUrl() { return (await read()).siteUrl ?? ''; }

// Inbound: Slack signs every request with the app's signing secret; nothing is read from a request that fails it.
export async function verifySlack(request) {
  const { signingSecret } = await read();
  if (!signingSecret) return { ok: false, status: 403, reason: 'Slack signing secret not set in the app.' };
  const h = (name) => { const key = Object.keys(request.headers ?? {}).find((k) => k.toLowerCase() === name); const v = key ? request.headers[key] : undefined; return Array.isArray(v) ? v[0] : v; };
  const ts = h('x-slack-request-timestamp'); const sig = h('x-slack-signature');
  if (!ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return { ok: false, status: 401, reason: 'Missing or stale Slack signature.' };
  const expected = 'v0=' + createHmac('sha256', signingSecret).update(`v0:${ts}:${request.body ?? ''}`).digest('hex');
  const a = Buffer.from(expected); const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, status: 401, reason: 'Bad Slack signature.' };
  return { ok: true };
}
export const parseForm = (body) => Object.fromEntries(new URLSearchParams(body ?? ''));
export const slackResponse = (text, inChannel = false, status = 200) => ({ statusCode: status, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify({ response_type: inChannel ? 'in_channel' : 'ephemeral', text }) });
export const respond = (responseUrl, payload) => post(responseUrl, payload);

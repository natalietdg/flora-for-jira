// Slack updates: one incoming webhook per site, pasted once by whoever sets it up, kept as a Forge secret.
// Nothing leaves the site when none is set; a failed post never fails the action it reports on.
import api, { storage } from '@forge/api';

const WEBHOOK = 'slack:webhook'; // { url, siteUrl }
const WEBHOOK_SHAPE = /^https:\/\/hooks\.slack\.com\/services\/[\w/-]+$/;

export async function slackSettings() {
  const s = await storage.getSecret(WEBHOOK);
  return { set: Boolean(s?.url) };
}

// Save or clear the webhook; a save posts one line to the channel so the person sees it landed.
export async function setSlack({ url, siteUrl, appName }) {
  if (!url?.trim()) { await storage.deleteSecret(WEBHOOK); return { set: false }; }
  if (!WEBHOOK_SHAPE.test(url.trim())) return { error: 'That is not a Slack incoming-webhook URL (https://hooks.slack.com/services/…).' };
  await storage.setSecret(WEBHOOK, { url: url.trim(), siteUrl: siteUrl ?? null });
  const delivered = await notifySlack(`${appName} will post updates here.`);
  return { set: true, delivered };
}

export async function notifySlack(text) {
  const s = await storage.getSecret(WEBHOOK);
  if (!s?.url) return false;
  try {
    const res = await api.fetch(s.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    return res.ok;
  } catch { return false; }
}

// A Slack link to something on the site, or plain text when the site URL was never stored.
export async function slackLink(path, label) {
  const s = await storage.getSecret(WEBHOOK);
  return s?.siteUrl ? `<${s.siteUrl}${path}|${label}>` : label;
}

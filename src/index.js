// The Forge side: reads an issue's comments, stores reviewer overlays, writes a state label into the caller's own comment,
// and serves the same states to the Rovo agent. The panel does the reading; this file only moves data.
import ResolverModule from '@forge/resolver';
// The package is CommonJS without an __esModule flag, so under "type": "module" the default import is the whole exports object.
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { route, storage } from '@forge/api';
import { adfToMarkdown, labelParagraph } from './adf.js';
import { statesOf } from './states.js';
import { commentBody, sampleComments, SAMPLE_DESCRIPTION, SAMPLE_SUMMARY } from './sample.js';
import { notifySlack, setSlack, slackLink, slackSettings } from './slack.js';

const resolver = new Resolver();

// One line per event for the Slack channel: the issue, the state word, the first line of the comment, who. Posted after the write.
const firstLine = (markdown) => markdown.replace(/\*\*/g, '').split('\n')[0].trim().slice(0, 200);
const slackIssue = (issueKey) => slackLink(`/browse/${issueKey}`, issueKey);
resolver.define('slackSettings', async () => slackSettings());
resolver.define('slackSet', async ({ payload }) => setSlack({ url: payload.url, siteUrl: payload.siteUrl, appName: 'Petal for Jira' }));

const PROPERTY = 'petal-overlay'; // issue property key: tags, settles, owners, touches, reviews, sources
async function writeOverlay(issueKey, overlay) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(overlay),
  });
  if (!res.ok) throw new Error(`Jira ${res.status} saving the panel’s picks on ${issueKey}`);
}

async function readComments(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=created&maxResults=200`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading comments of ${issueKey}`);
  const { comments = [] } = await res.json();
  return comments.map((c) => ({
    id: c.id,
    author: c.author?.displayName ?? 'Unknown',
    authorId: c.author?.accountId ?? null,
    created: c.created,
    markdown: adfToMarkdown(c.body),
  }));
}

async function readSummary(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,project`);
  if (!res.ok) return { summary: issueKey, project: '' };
  const { fields = {} } = await res.json();
  return { summary: fields.summary ?? issueKey, project: fields.project?.name ?? '' };
}

async function readOverlay(issueKey) {
  // The overlay is a Jira issue property, so it stays on the issue after the app is uninstalled, next to the comments.
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY}`);
  const stored = res.ok ? (await res.json()).value ?? {} : {};
  return { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, ...stored };
}

// Focus: one person's Today / Tomorrow / Later lanes across every issue, placed only by their own drag.
// Items carry the issue key and text so the box renders anywhere: an issue panel, the My focus page, Rovo.
const focusKey = (accountId) => `focus:${accountId}`;
const emptyFocus = () => ({ date: null, expanded: false, lanes: { today: [], tomorrow: [], later: [] } }); // collapsed until the person opens it: the issue's own context comes first
const readFocus = async (accountId) => ({ ...emptyFocus(), ...((await storage.get(focusKey(accountId))) ?? {}) });

async function currentUser() {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  const me = await res.json();
  return { accountId: me.accountId, displayName: me.displayName };
}

// Everything the panel needs in one call: comments as markdown, the overlay, and who is looking.
resolver.define('discussion', async ({ payload }) => {
  const { issueKey } = payload;
  const [comments, overlay, me, issue] = await Promise.all([readComments(issueKey), readOverlay(issueKey), currentUser(), readSummary(issueKey)]);
  const focus = await readFocus(me.accountId);
  return { comments, overlay, me, summary: issue.summary, project: issue.project, focus };
});

// The My focus page and the Rovo action read the same record; the panel writes it on every drop or choice.
resolver.define('myFocus', async () => { const me = await currentUser(); return { me, focus: await readFocus(me.accountId) }; });
resolver.define('focus', async ({ payload }) => {
  const me = await currentUser();
  const focus = { ...emptyFocus(), ...payload.focus };
  await storage.set(focusKey(me.accountId), focus);
  return { focus };
});

// Mark as…: writes the bold label into the caller's own comment, so the state lives in Jira and survives uninstall.
resolver.define('markOwn', async ({ payload }) => {
  const { issueKey, commentId, label, reason, notTaken } = payload;
  const me = await currentUser();
  const existing = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  const comment = await existing.json();
  if (comment.author?.accountId !== me.accountId) return { error: 'Only your own comments can be marked; tag someone else’s instead.' };
  const body = labelParagraph(label, comment.body);
  // A Decided can carry its why and what was ruled out, as a second paragraph in the same conventions the panel reads.
  const clause = (name, value) => (value?.trim() ? `${name}: ${value.trim().replace(/\.$/, '')}.` : '');
  const extra = [clause('Because', reason), clause('Not taken', notTaken)].filter(Boolean).join(' ');
  if (extra) body.content.push({ type: 'paragraph', content: [{ type: 'text', text: extra }] });
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) return { error: `Jira ${res.status} updating the comment` };
  await notifySlack(`${await slackIssue(issueKey)} · ${label}: ${firstLine(adfToMarkdown(body))} · by ${me.displayName}`);
  return { ok: true };
});

// Tag as…: a reviewer's overlay on someone else's comment, kept by the app with who tagged it and when.
resolver.define('tag', async ({ payload }) => {
  const { issueKey, commentId, label } = payload;
  const me = await currentUser();
  const overlay = await readOverlay(issueKey);
  if (label) overlay.tags[commentId] = { label, by: me.displayName, at: new Date().toISOString() };
  else delete overlay.tags[commentId];
  await writeOverlay(issueKey, overlay);
  return { overlay };
});

// Explicit pick: this Decided settles that Open question.
resolver.define('settle', async ({ payload }) => {
  const { issueKey, decidedId, openId } = payload;
  const overlay = await readOverlay(issueKey);
  if (openId) overlay.settles[decidedId] = openId;
  else delete overlay.settles[decidedId];
  await writeOverlay(issueKey, overlay);
  return { overlay };
});

// Affected work: the issues this one is linked to in Jira, plus the ones its comments name, each with status and owner.
// Link types come from Jira; nothing is inferred from timing or wording.
const issueFields = 'summary,status,assignee,updated';
const brief = (issue) => ({ key: issue.key, summary: issue.fields?.summary ?? '', status: issue.fields?.status?.name ?? '', category: issue.fields?.status?.statusCategory?.key ?? null, owner: issue.fields?.assignee?.displayName ?? null, ownerId: issue.fields?.assignee?.accountId ?? null, updated: issue.fields?.updated ?? null });

resolver.define('related', async ({ payload }) => {
  const { issueKey, keys = [] } = payload;
  const found = new Map();
  const self = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks`);
  if (self.ok) {
    const { fields = {} } = await self.json();
    for (const link of fields.issuelinks ?? []) {
      const other = link.outwardIssue ?? link.inwardIssue;
      const relation = link.outwardIssue ? link.type?.outward : link.type?.inward;
      if (other) found.set(other.key, { ...brief(other), owner: null, link: relation ?? link.type?.name ?? 'linked' });
    }
  }
  const missing = [...new Set(keys)].filter((k) => !found.has(k)).slice(0, 10);
  const named = await Promise.all(missing.map(async (key) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=${issueFields}`);
    return res.ok ? brief({ key, fields: (await res.json()).fields }) : null;
  }));
  for (const issue of named) if (issue) found.set(issue.key, { ...issue, link: null });
  // Linked issues come back without assignee or update time on the link itself; one more read fills them in.
  await Promise.all([...found.values()].filter((i) => i.link).map(async (issue) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issue.key}?fields=assignee,updated`);
    if (!res.ok) return;
    const { fields = {} } = await res.json();
    Object.assign(issue, { owner: fields.assignee?.displayName ?? null, ownerId: fields.assignee?.accountId ?? null, updated: fields.updated ?? null });
  }));
  // Pages linked from the issue (Confluence pages, runbooks): the remote link is the evidence; no page is read.
  const pages = [];
  const remote = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
  if (remote.ok) for (const r of await remote.json()) if (r.object?.url) pages.push({ title: r.object.title ?? r.object.url, url: r.object.url, app: r.application?.name ?? null, relationship: r.relationship ?? null });
  return { issues: [...found.values()], pages };
});

// Decision owner: who owns the decision, set explicitly, apart from who typed the comment that records it.
resolver.define('own', async ({ payload }) => {
  const { issueKey, commentId, ownerId, ownerName } = payload;
  const me = await currentUser();
  const overlay = await readOverlay(issueKey);
  if (ownerId) overlay.owners[commentId] = { accountId: ownerId, name: ownerName, by: me.displayName, at: new Date().toISOString() };
  else delete overlay.owners[commentId];
  await writeOverlay(issueKey, overlay);
  return { overlay };
});

// Touches: the decision's explicit pick of the affected issues it changes. Staleness is judged per decision from this pick.
resolver.define('touch', async ({ payload }) => {
  const { issueKey, decidedId, keys = [] } = payload;
  const me = await currentUser();
  const overlay = await readOverlay(issueKey);
  if (keys.length) overlay.touches[decidedId] = { keys: [...new Set(keys)], by: me.displayName, at: new Date().toISOString() };
  else delete overlay.touches[decidedId];
  await writeOverlay(issueKey, overlay);
  return { overlay };
});

// Source: where a decision was made when that was not this thread (a Slack link, a meeting note), as a URL someone pasted.
resolver.define('source', async ({ payload }) => {
  const { issueKey, commentId, url } = payload;
  const me = await currentUser();
  const overlay = await readOverlay(issueKey);
  if (url && !/^https?:\/\//i.test(url)) return { error: 'A source is a link, starting with http:// or https://.' };
  if (url) overlay.sources[commentId] = { url, by: me.displayName, at: new Date().toISOString() };
  else delete overlay.sources[commentId];
  await writeOverlay(issueKey, overlay);
  return { overlay };
});

// Confirmed unaffected: the reviewer's click, stored with who, when, which decision it answers, and their reason.
resolver.define('review', async ({ payload }) => {
  const { issueKey, dependentKey, sourceId, reason = '' } = payload;
  const me = await currentUser();
  const overlay = await readOverlay(issueKey);
  overlay.reviews[dependentKey] = { by: me.displayName, at: new Date().toISOString(), sourceId, reason: reason.trim() };
  await writeOverlay(issueKey, overlay);
  await notifySlack(`${await slackIssue(dependentKey)} · confirmed unaffected by the decision on ${issueKey} · by ${me.displayName}${reason.trim() ? ` · ${reason.trim()}` : ''}`);
  return { overlay };
});

// Check with the owner: a comment on the dependent issue, in the asker's words, naming the three roles and quoting the decision.
resolver.define('askOwner', async ({ payload }) => {
  const { issueKey, dependentKey, sourceId, ownerId, message } = payload;
  const [source, overlay] = await Promise.all([api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${sourceId}`), readOverlay(issueKey)]);
  if (!source.ok) return { error: `Jira ${source.status} reading the decision` };
  const comment = await source.json();
  const mention = (id) => ({ type: 'mention', attrs: { id } });
  const text = (t) => ({ type: 'text', text: t });
  // Three roles, named apart: who owns the decision, who recorded it, who owns the dependent issue.
  const decisionOwner = overlay.owners?.[sourceId];
  const lead = (message ?? '').trim() || `Needs review: a decision on ${issueKey} is newer than this issue’s last update. Please confirm this issue is unaffected, or update it.`;
  const roles = [];
  if (decisionOwner && decisionOwner.accountId !== comment.author.accountId) roles.push(mention(decisionOwner.accountId), text(' owns the decision; '), mention(comment.author.accountId), text(' recorded it'));
  else roles.push(mention(comment.author.accountId), text(decisionOwner ? ' owns the decision and recorded it' : ' recorded it (decision owner not set)'));
  if (ownerId) roles.push(text('; '), mention(ownerId), text(' owns this issue'));
  roles.push(text('.'));
  const quote = { type: 'blockquote', content: [{ type: 'paragraph', content: [text(adfToMarkdown(comment.body).replace(/\*\*/g, ''))] }] };
  const body = { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [text(lead)] }, { type: 'paragraph', content: roles }, quote] };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${dependentKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
  if (!res.ok) return { error: `Jira ${res.status} commenting on ${dependentKey}` };
  await notifySlack(`${await slackIssue(dependentKey)} · asked to confirm it is unaffected by the decision on ${issueKey} · by ${(await currentUser()).displayName}`);
  return { ok: true };
});

// One click from the panel's empty state: a sample issue with its forty-comment thread, a dependent issue that
// blocks it, and the picks already made (the decision settles the question, touches the dependent), so the first
// screen is the hero, a decision with its question, and a Needs review flag, not an empty "Mark as".
resolver.define('seedSample', async ({ payload }) => {
  const { projectKey } = payload;
  const me = await currentUser();
  // Routes are literal templates: Forge refuses a path assembled from a variable that contains a slash.
  const post = (url, body) => api.asUser().requestJira(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const issue = async (summary, description) => {
    const res = await post(route`/rest/api/3/issue`, { fields: { project: { key: projectKey }, summary, description, issuetype: { name: 'Task' } } });
    if (!res.ok) throw new Error(`Jira ${res.status} creating “${summary}”`);
    return (await res.json()).key;
  };
  try {
    // The dependent first, so its last update is older than the decision that touches it.
    const dependent = await issue('Webhook retries', { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Retry webhook deliveries with the same budget as payouts. Created by Petal for Jira as sample affected work.' }] }] });
    const key = await issue(SAMPLE_SUMMARY, SAMPLE_DESCRIPTION);
    // Jira reads a Blocks link as 'inward blocks outward': the dependent is inward, so the sample 'is blocked by' it.
    await post(route`/rest/api/3/issueLink`, { type: { name: 'Blocks' }, inwardIssue: { key: dependent }, outwardIssue: { key } });
    let openId = null, decidedId = null;
    for (const comment of sampleComments()) {
      const res = await post(route`/rest/api/3/issue/${key}/comment`, { body: commentBody(comment.text) });
      if (!res.ok) return { error: `Jira ${res.status} adding a comment to ${key}`, key };
      const { id } = await res.json();
      if (!openId && /^\*\*Open/.test(comment.text)) openId = id;
      if (!decidedId && /^\*\*Decided/.test(comment.text)) decidedId = id;
    }
    const at = new Date().toISOString();
    const overlay = { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} };
    if (decidedId && openId) overlay.settles[decidedId] = openId;
    if (decidedId) { overlay.touches[decidedId] = { keys: [dependent], by: me.displayName, at }; overlay.owners[decidedId] = { accountId: me.accountId, name: me.displayName, by: me.displayName, at }; }
    await writeOverlay(key, overlay);
    return { key, dependent };
  } catch (e) {
    return { error: e.message };
  }
});

export const handler = resolver.getDefinitions();

// The Rovo action that brings a Slack or meeting decision into the ticket: a Decided comment in the user's own words,
// posted as the user after Rovo's confirmation step, with the source link kept beside it. Nothing is rephrased.
export async function recordDecision(payload) {
  const input = payload?.inputs ?? payload ?? {};
  const { issueKey, decision, reason, notTaken, sourceUrl } = input;
  if (!issueKey || !decision?.trim()) return { error: 'issueKey and decision are required' };
  const clause = (name, value) => (value?.trim() ? ` ${name}: ${value.trim().replace(/\.$/, '')}.` : '');
  const text = `**Decided:** ${decision.trim()}${clause('Because', reason)}${clause('Not taken', notTaken)}`;
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: commentBody(text) }),
  });
  if (!res.ok) return { error: `Jira ${res.status} posting the decision on ${issueKey}` };
  const comment = await res.json();
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    const overlay = await readOverlay(issueKey);
    overlay.sources[comment.id] = { url: sourceUrl, by: comment.author?.displayName ?? 'Rovo', at: new Date().toISOString() };
    await writeOverlay(issueKey, overlay);
  }
  await notifySlack(`${await slackIssue(issueKey)} · Decided: ${decision.trim().slice(0, 200)} · recorded by ${comment.author?.displayName ?? 'Rovo'}${sourceUrl ? ` · <${sourceUrl}|source>` : ''}`);
  return { commentId: comment.id, message: `Recorded as a Decided comment on ${issueKey}. In the panel, pick the question it settles and the issues it touches.` };
}

// The Rovo action and MCP tool: "what is my focus today", as the person placed it. Empty lanes stay empty.
export async function getMyFocus() {
  const me = await currentUser();
  const focus = await readFocus(me.accountId);
  const lane = (items) => items.map((i) => `${i.issueKey}: ${i.kind} · ${i.text}`);
  return { setOn: focus.date, today: lane(focus.lanes.today), tomorrow: lane(focus.lanes.tomorrow), later: lane(focus.lanes.later) };
}

// The Rovo action: the same grouping the panel shows, as plain data.
export async function getIssueStates(payload) {
  const issueKey = payload?.issueKey ?? payload?.inputs?.issueKey;
  if (!issueKey) return { error: 'issueKey is required' };
  const [comments, overlay] = await Promise.all([readComments(issueKey), readOverlay(issueKey)]);
  return statesOf(comments, overlay);
}

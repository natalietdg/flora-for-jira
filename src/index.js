// The Forge side: reads an issue's comments, stores reviewer overlays, writes a state label into the caller's own comment,
// and serves the same states to the Rovo agent. The panel does the reading; this file only moves data.
import Resolver from '@forge/resolver';
import api, { route, storage } from '@forge/api';
import { adfToMarkdown, labelParagraph } from './adf.js';
import { statesOf } from './states.js';
import { commentBody, sampleComments, SAMPLE_DESCRIPTION, SAMPLE_SUMMARY } from './sample.js';

const resolver = new Resolver();

const overlayKey = (issueKey) => `overlay:${issueKey}`;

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
  return (await storage.get(overlayKey(issueKey))) ?? { tags: {}, settles: {} };
}

async function currentUser() {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  const me = await res.json();
  return { accountId: me.accountId, displayName: me.displayName };
}

// Everything the panel needs in one call: comments as markdown, the overlay, and who is looking.
resolver.define('discussion', async ({ payload }) => {
  const { issueKey } = payload;
  const [comments, overlay, me, issue] = await Promise.all([readComments(issueKey), readOverlay(issueKey), currentUser(), readSummary(issueKey)]);
  return { comments, overlay, me, summary: issue.summary, project: issue.project };
});

// Mark as…: writes the bold label into the caller's own comment, so the state lives in Jira and survives uninstall.
resolver.define('markOwn', async ({ payload }) => {
  const { issueKey, commentId, label } = payload;
  const me = await currentUser();
  const existing = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  const comment = await existing.json();
  if (comment.author?.accountId !== me.accountId) return { error: 'Only your own comments can be marked; tag someone else’s instead.' };
  const body = labelParagraph(label, comment.body);
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) return { error: `Jira ${res.status} updating the comment` };
  return { ok: true };
});

// Tag as…: a reviewer's overlay on someone else's comment, kept by the app with who tagged it and when.
resolver.define('tag', async ({ payload }) => {
  const { issueKey, commentId, label } = payload;
  const me = await currentUser();
  const overlay = await readOverlay(issueKey);
  if (label) overlay.tags[commentId] = { label, by: me.displayName, at: new Date().toISOString() };
  else delete overlay.tags[commentId];
  await storage.set(overlayKey(issueKey), overlay);
  return { overlay };
});

// Explicit pick: this Decided settles that Open question.
resolver.define('settle', async ({ payload }) => {
  const { issueKey, decidedId, openId } = payload;
  const overlay = await readOverlay(issueKey);
  if (openId) overlay.settles[decidedId] = openId;
  else delete overlay.settles[decidedId];
  await storage.set(overlayKey(issueKey), overlay);
  return { overlay };
});

// Related, brought here: summary and status of the issues a discussion names, so nobody opens them to find out.
resolver.define('related', async ({ payload }) => {
  const keys = (payload.keys ?? []).slice(0, 10);
  const found = await Promise.all(keys.map(async (key) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary,status`);
    if (!res.ok) return null;
    const { fields = {} } = await res.json();
    return { key, summary: fields.summary ?? '', status: fields.status?.name ?? '' };
  }));
  return found.filter(Boolean);
});

// One click from the panel's empty state: a sample issue with its forty-comment thread, in the current project.
resolver.define('seedSample', async ({ payload }) => {
  const { projectKey } = payload;
  const created = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { project: { key: projectKey }, summary: SAMPLE_SUMMARY, description: SAMPLE_DESCRIPTION, issuetype: { name: 'Task' } } }),
  });
  if (!created.ok) return { error: `Jira ${created.status} creating the sample issue` };
  const { key } = await created.json();
  for (const comment of sampleComments()) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: commentBody(comment.text) }),
    });
    if (!res.ok) return { error: `Jira ${res.status} adding a comment to ${key}`, key };
  }
  return { key };
});

export const handler = resolver.getDefinitions();

// The Rovo action: the same grouping the panel shows, as plain data.
export async function getIssueStates(payload) {
  const issueKey = payload?.issueKey ?? payload?.inputs?.issueKey;
  if (!issueKey) return { error: 'issueKey is required' };
  const [comments, overlay] = await Promise.all([readComments(issueKey), readOverlay(issueKey)]);
  return statesOf(comments, overlay);
}

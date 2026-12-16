// The Forge side: reads an issue's comments, stores reviewer overlays, writes a state label into the caller's own comment,
// and serves the same states to the Rovo agent. The panel does the reading; this file only moves data.
import ResolverModule from '@forge/resolver';
// The package is CommonJS without an __esModule flag, so under "type": "module" the default import is the whole exports object.
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { getAppContext, route } from '@forge/api';
import { randomUUID } from 'node:crypto';
import { kvs, WhereConditions } from '@forge/kvs'; // named: the default import is undefined once bundled
import { adfToMarkdown, labelParagraph, unlabelParagraph } from './adf.js';
import { ALERT_MARK, MENTION_QUOTE_CHARS, anchorVerb, capital, cutAtWord, decisionLine, decidedUsage, blockedSince, dayMonthYear, ownerInText, ownState, alertKey, anchorAlerts, anchorEvidence, anchorHits, answersOf, blockedKeys, blockerCleared, blockerText, clauseOf, decisionInstead, NO_DECISION_INSTEAD, replacesLead, digestSignature, digestText, glanceStatus, historyLine, holderOf, issueBlockers, likelyAnswers, pageChangeText, latestPageFlags, mirrorDiffers, myList, needsReview, ownerMentions, prReviewRows, projectAnchorHits, quietFollowup, recorderOf, reviewRow, rootBlockers, rootOf, slackPermalink, sortTeam, stateIndex, statesOf, statusSince, stepSentence, waitingOn, withPeople } from './states.js';
import { commentBody, sampleComments, sampleUnmarked, SAMPLE_ANCHOR_FOLLOWUP, SAMPLE_FOLLOWUP_TAGGED, SAMPLE_NEXT_OWNER, isSampleFollowup, SAMPLE_ANCHORS, SAMPLE_ANSWERS, SAMPLE_DESCRIPTION, SAMPLE_SUMMARY, UNMARKED_SUMMARY, PARTNER_SUMMARY, samplePartnerThread } from './sample.js';
import { appendLedger, ledgerState, readLedger, rewriteLedger, sha256 } from './ledger.js';
import { FORMER_USER, forgetPerson, placesOf, rememberPerson, replacePerson, reportPeople, savePerson } from './privacy.js';
import { designChange, FINGERPRINT_VERSION, figmaLinks, frameFingerprint } from './figma.js';
import { issueChanges, issueKeysOnPage, jqlQueriesOnPage, pageText, prdBaseline, prdLine, withScheduledSlips, withSpecSaid } from './prd.js';
import { channelSettings, forgetSharedPair, forgetSharedPairs, homeUrl, isAdminSurface, issuePairCode, notify, pairSlack, pairedAccount, parseForm, rememberHome, rememberWorkspace, respond, setChannels, siteLink, siteUrl, slackResponse, verifySlack } from './channels.js';

// Paid listing. Forge sends `license` only for paid production installs, so undefined (dev, staging, sharing-link
// installs) never refuses; only `active === false` does. Reads stay open so people still see their decisions.
export const LICENCE_ENDED = 'Flora\'s trial has ended on this site. Ask your Jira admin to subscribe on the Atlassian Marketplace.';
const licenceEnded = (...contexts) => contexts.some((c) => c?.license?.active === false);
const WRITE_RESOLVERS = new Set(['figmaTokenSet', 'channelSet', 'pairSlack', 'policyComplies', 'policyChanges', 'conclude', 'prdStillHolds', 'clearChanged', 'priceInterest',
  'stillHolds', 'anchors', 'supersede', 'replaceDecision', 'markOwn', 'tag', 'settle', 'notAnswer', 'own', 'touch', 'source', 'review', 'askOwner', 'seedSample']);

const resolver = new Resolver();
// A write that fails comes back to the panel as an error line, never a failed call the panel could miss.
// Flora's own messages already say what happened; anything else (Jira, storage) is prefixed so it reads as a save.
const saveError = (message) => (/\bsav|^Not /i.test(message) ? message : `Not saved · ${message}`);
const defineResolver = resolver.define.bind(resolver);
resolver.define = (name, fn) => defineResolver(name, async (req) => {
  if (WRITE_RESOLVERS.has(name) && licenceEnded(req.context)) return { error: LICENCE_ENDED, licenceEnded: true };
  try { return await fn(req); } catch (e) {
    if (e instanceof OverlayFull) return { error: e.message };
    if (!WRITE_RESOLVERS.has(name)) throw e;
    console.error(`${name} failed:`, e); // the Forge logs keep the cause
    return { error: saveError(String(e?.message ?? e)) };
  }
});

// One line per event for the Slack channel: the issue, the state word, the first line of the comment, who. Posted after the write.
const FIRST_LINE_MAX = 200;
const firstLine = (markdown) => cutAtWord(markdown.replace(/\*\*/g, '').split('\n')[0].trim(), FIRST_LINE_MAX);
const slackIssue = (issueKey) => siteLink(`/browse/${issueKey}`, issueKey);
const FIGMA_TOKEN = 'figma'; // secret: a Figma personal access token with file_content:read and file_versions:read
const FIGMA_LAST_CHECK = 'figma-last-check'; // { at, checked, files, error } from the last morning run
// This app's own id, read at runtime so the Marketplace copy (another app id) links to itself.
const runningAppId = () => { try { return getAppContext().appAri.appId; } catch { return null; } };
resolver.define('channelSettings', async ({ context }) => {
  const appId = runningAppId();
  if (appId && context?.siteUrl && context?.environmentId) await rememberHome(`${context.siteUrl}/jira/apps/${appId}/${context.environmentId}`);
  const priceInterest = isAdminSurface(context) ? await priceInterestTotals() : undefined; // admins only
  return { ...(await channelSettings((await currentUser()).accountId, 'Flora')), figma: Boolean(await kvs.getSecret(FIGMA_TOKEN)), figmaLast: await kvs.get(FIGMA_LAST_CHECK), priceInterest };
});
// The Figma token for Design changed: pasted once by a Jira admin, kept as a Forge secret, never sent back to the page.
resolver.define('figmaTokenSet', async ({ payload, context }) => {
  if (!isAdminSurface(context)) return { error: 'The Figma token is set by a Jira admin under Apps → Flora.' };
  const token = String(payload.token ?? '').trim();
  await kvs.setSecret(FIGMA_TOKEN, token);
  await kvs.delete(FIGMA_LAST_CHECK); // a new token starts with no verdict
  return { figma: Boolean(token) };
});
resolver.define('channelSet', async ({ payload, context }) => (isAdminSurface(context) ? setChannels({ ...payload, appName: 'Flora' }) : { error: 'Channels are set by a Jira admin under Apps → Flora.' }));
// Linking replays the /decided that Slack was holding, as the person who just linked, and tells the channel.
resolver.define('pairSlack', async ({ payload }) => {
  const me = await currentUser();
  await rememberPerson(me);
  const paired = await pairSlack({ accountId: me.accountId, name: me.displayName, slackUserId: payload.slackUserId, appName: 'Flora' });
  if (paired.error || !paired.pending) return paired;
  const done = await recordFromSlack({ accountId: me.accountId, name: me.displayName }, paired.pending);
  if (done.error) return { slackUserId: paired.slackUserId, replayed: done.error };
  if (paired.pending.responseUrl) await respond(paired.pending.responseUrl, { response_type: 'in_channel', replace_original: false, text: done.line });
  return { slackUserId: paired.slackUserId, replayed: `Linked, and your decision on ${paired.pending.issueKey} is recorded.` };
});

const PROPERTY = 'petal-overlay'; // issue property key: tags, settles, owners, touches, reviews, sources
// Jira caps an entity property at 32,768 bytes; a write past it is refused with a message, not a bare 400.
const PROPERTY_CAP = 32768;
class OverlayFull extends Error {}
const overlayBytes = (overlay) => new TextEncoder().encode(JSON.stringify(overlay)).length;
// Past the cap, the oldest mirrored edits drop first (the ledger keeps every one), so a pick still saves and a removal always does.
function trimHistoryToFit(overlay) {
  const history = overlay.history ?? {};
  while (overlayBytes(overlay) > PROPERTY_CAP) {
    const oldest = Object.keys(history).filter((id) => history[id]?.length)
      .sort((a, b) => String(history[a][0].at ?? '').localeCompare(String(history[b][0].at ?? '')))[0];
    if (!oldest) return;
    history[oldest].shift(); // the head of a list, so the mirror stays the ledger's tail
    if (!history[oldest].length) delete history[oldest];
  }
}
async function writeOverlay(issueKey, overlay, client = api.asUser()) {
  trimHistoryToFit(overlay);
  if (overlayBytes(overlay) > PROPERTY_CAP) throw new OverlayFull(`Not saved · ${issueKey} picks are full (32 KB)`);
  const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(overlay),
  });
  if (!res.ok) throw new Error(`Jira ${res.status} saving the panel’s picks on ${issueKey}`);
}

// Every comment, page by page, newest first: past the cap it is the oldest that drop, never the newest states.
const COMMENT_PAGE = 100, COMMENT_CAP = 2000;
async function readComments(issueKey, client = api.asUser(), retried = false) {
  const comments = [];
  let firstTotal = null;
  for (let startAt = 0; startAt < COMMENT_CAP; startAt += COMMENT_PAGE) {
    const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&startAt=${startAt}&maxResults=${COMMENT_PAGE}`);
    if (!res.ok) throw new Error(`Jira ${res.status} reading comments of ${issueKey}`);
    const page = await res.json();
    firstTotal ??= page.total ?? 0;
    // A comment deleted mid-read shifts the later pages and one would be skipped: read again from the start, once.
    if (!retried && (page.total ?? 0) < firstTotal) return readComments(issueKey, client, true);
    comments.push(...(page.comments ?? []));
    if (!page.comments?.length || comments.length >= (page.total ?? 0)) break;
  }
  const seen = new Set();
  comments.reverse(); // back to oldest first, the order every reader expects
  comments.splice(0, comments.length, ...comments.filter((c) => !seen.has(c.id) && seen.add(c.id))); // a comment posted mid-read shifts the pages: keep it once
  return comments.map((c) => ({
    id: c.id,
    author: c.author?.displayName ?? 'Unknown',
    authorId: c.author?.accountId ?? null,
    authorType: c.author?.accountType ?? 'atlassian', // 'app' for bots and apps: not a person breaking a silence
    created: c.created,
    markdown: adfToMarkdown(c.body),
    mentions: mentionIds(c.body),
    visibility: c.visibility ?? null, // set when only a role or group can see the comment
  }));
}
// What anyone who can browse the issue may see: comments restricted to a role or group never reach shared output.
const publicComments = (comments) => comments.filter((c) => !c.visibility);
// Sent with every comment write, so a restricted comment stays restricted.
const withVisibility = (visibility) => (visibility ? { visibility } : {});
const RESTRICTED_DECISION = 'a restricted decision'; // stands in for words that only a role or group may read
// States from the public comments only, while a restricted replacement or answer still counts as existing.
const publicStatesOf = (comments, overlay, issueKey) => statesOf(publicComments(comments), overlay, issueKey, new Set(comments.map((c) => String(c.id))));
// At most `limit` Jira calls in flight at once, so a busy site is not hit with fifty reads in the same instant.
function limiter(limit = 5) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= limit || !queue.length) return;
    active += 1;
    const { fn, resolve, reject } = queue.shift();
    fn().then(resolve, reject).finally(() => { active -= 1; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}
// One reader per call: each issue's comments are read once, five issues at a time.
function commentReader(limit = 5, client = api.asUser()) {
  const run = limiter(limit);
  const seen = new Map();
  return (key) => { if (!seen.has(key)) seen.set(key, run(() => readComments(key, client))); return seen.get(key); };
}
// A JQL search followed page by page with Jira's cursor, up to `cap` issues; `more` says the cap cut it short.
const SEARCH_CAP = 100;
async function searchAll(jql, fields, { properties = PROPERTY, expand = 'names', cap = SEARCH_CAP, client = api.asUser() } = {}) {
  const issues = [];
  let token = null;
  do {
    const size = Math.min(100, cap - issues.length);
    const res = token
      ? await client.requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=${size}&fields=${fields}&properties=${properties}&expand=${expand}&nextPageToken=${token}`)
      : await client.requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=${size}&fields=${fields}&properties=${properties}&expand=${expand}`);
    if (!res.ok) return { issues, error: `Jira ${res.status}`, status: res.status };
    const page = await res.json();
    issues.push(...(page.issues ?? []));
    token = page.nextPageToken ?? null;
  } while (token && issues.length < cap);
  return { issues, more: Boolean(token) };
}
const overlayOf = (issue) => ({ tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, anchors: {}, stillHolds: {}, supersededBy: {}, history: {}, ...(issue.properties?.[PROPERTY] ?? {}) });
// Every edit to a decision's fields: who, when, the old value and the new one. The full record goes to the ledger in app
// storage; the issue property mirrors the last twenty per comment so the history travels with the issue.
const MIRROR = 20;
function remember(overlay, pending, commentId, field, old, value, by, at) {
  const same = JSON.stringify(old ?? null) === JSON.stringify(value ?? null);
  if (same) return;
  const entry = { field, old: old ?? null, new: value ?? null, by, at };
  overlay.history ??= {};
  overlay.history[commentId] = [...(overlay.history[commentId] ?? []), entry].slice(-MIRROR);
  pending.push({ commentId, ...entry });
}
// The overlay first, since Jira can refuse it (32 KB); the ledger records only edits that were saved.
async function saveOverlay(issueKey, overlay, pending, client = api.asUser()) {
  await writeOverlay(issueKey, overlay, client);
  await appendLedger(issueKey, pending);
}
// Two picks saved at once each read the overlay, then the later write drops the other's pick. One lock per issue in app
// storage makes each edit read the overlay fresh after the one before it has saved.
const OVERLAY_LOCK_MS = 30000; // a lock older than this belongs to a call that died: Forge stops a call at 25 s
const LOCK_WAIT_MS = 100;
const LOCK_GIVE_UP_MS = 3000; // a live save frees the lock in ~1 s; waiting longer cannot free a dead one
class OverlayBusy extends Error {}
const TAKEOVER_TTL = { value: 60, unit: 'SECONDS' }; // a takeover whose caller was killed frees itself
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// One claim in app storage; its token when this caller holds it, else null. A dead claim (older than `deadMs`) is taken
// over by exactly one caller: the winner of a takeover key named after that dead claim, so two callers never both replace it.
async function claimKey(key, deadMs) {
  const mine = () => ({ at: Date.now(), token: randomUUID() });
  const claim = mine();
  try { await kvs.set(key, claim, { keyPolicy: 'FAIL_IF_EXISTS' }); return claim.token; } catch { /* held: is it dead? */ }
  const held = await kvs.get(key);
  if (held && Date.now() - held.at <= deadMs) return null;
  const takeover = `${key}:after:${held?.at ?? 'released'}`;
  try { await kvs.set(takeover, { at: Date.now() }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: TAKEOVER_TTL }); } catch {
    const stuck = await kvs.get(takeover);
    if (stuck && Date.now() - stuck.at > deadMs) await kvs.delete(takeover); // its winner died mid-takeover: free it for the next try
    return null;
  }
  try {
    const now = await kvs.get(key);
    const fresh = mine();
    if (!now) { await kvs.set(key, fresh, { keyPolicy: 'FAIL_IF_EXISTS' }); return fresh.token; } // released meanwhile: claim it like anyone
    if (now.at !== held?.at) return null; // someone else already took it over
    await kvs.set(key, fresh); // replaced in one write, never deleted first, so no third caller slips in
    return fresh.token;
  } catch { return null; } finally { await kvs.delete(takeover); }
}
// Frees a claim only while it is still this caller's: one taken over after this caller ran too long stays with its new holder.
async function releaseKey(key, token) {
  if ((await kvs.get(key))?.token === token) await kvs.delete(key);
}
// Waits up to `waitMs` of wall time, storage latency included. A claim made before the wait began and still held at its
// end belongs to a call that died; the person is told when its 30 s run out.
// `what` names the record in the busy message: an issue key, or "your cleared items".
async function withLock(key, what, fn, { waitMs = LOCK_GIVE_UP_MS } = {}) {
  const startedAt = Date.now();
  let token;
  while (!(token = await claimKey(key, OVERLAY_LOCK_MS))) {
    if (Date.now() - startedAt + LOCK_WAIT_MS >= waitMs) {
      const held = await kvs.get(key);
      if (held && held.at <= startedAt) {
        const seconds = Math.max(1, Math.ceil((held.at + OVERLAY_LOCK_MS - Date.now()) / 1000));
        throw new OverlayBusy(`An earlier save on ${what} didn’t finish · try again in ${seconds} s`);
      }
      throw new OverlayBusy(`Someone else is saving ${what} · try again`);
    }
    await sleep(LOCK_WAIT_MS);
  }
  try { return await fn(); } finally { await releaseKey(key, token); }
}
const withOverlayLock = (issueKey, fn, options) => withLock(`overlayLock:${issueKey}`, issueKey, fn, options);
// Read, change and save the overlay under the lock. `edit` changes the overlay in place and returns the ledger entries.
// `people`: everyone the edit names, kept on the personal data list with this issue so a closed account can be erased.
async function editOverlay(issueKey, edit, { client = api.asUser(), people = [] } = {}) {
  for (const person of people) await rememberPerson(person, { issueKey });
  return withOverlayLock(issueKey, () => editOverlayHeld(issueKey, edit, client));
}
// The same edit for a caller that already holds the issue's lock.
async function editOverlayHeld(issueKey, edit, client) {
  const overlay = await readOverlay(issueKey, client);
  const pending = (await edit(overlay)) ?? [];
  await saveOverlay(issueKey, overlay, pending, client);
  return overlay;
}
// The index says an issue has no states at all: its comments need not be read for lists built from states.
const nothingMarked = (issue) => { const i = issue.properties?.['flora-states']; return Boolean(i) && !i.decided && !i.open && !i.blocked && !i.next; };

// The account ids a comment @-mentions: a person named by the author, kept apart from the text the panel reads.
function mentionIds(node, found = new Set()) {
  if (!node || typeof node !== 'object') return [...found];
  if (node.type === 'mention' && node.attrs?.id) found.add(node.attrs.id);
  for (const child of node.content ?? []) mentionIds(child, found);
  return [...found];
}

// The issue's head: summary, project, status, its links and who set them when, so the first paint knows its blockers.
async function readSummary(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,project,status,issuelinks&expand=changelog`);
  if (!res.ok) return { summary: issueKey, project: '', status: null, links: [], linkLog: [] };
  const issue = await res.json();
  const fields = issue.fields ?? {};
  return { summary: fields.summary ?? issueKey, project: fields.project?.name ?? '', status: fields.status ? { name: fields.status.name, category: fields.status.statusCategory?.key ?? null } : null, links: linksOf(issue), linkLog: linkLogOf(issue) };
}

async function readOverlay(issueKey, client = api.asUser()) {
  // The overlay is a Jira issue property, so it stays on the issue after the app is uninstalled, next to the comments.
  const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY}`);
  const stored = res.ok ? (await res.json()).value ?? {} : {};
  return { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {}, anchors: {}, stillHolds: {}, supersededBy: {}, history: {}, ...stored };
}

// The day planner's record from before it was cut: only erasure still touches it.
const focusKey = (accountId) => `focus:${accountId}`;

async function currentUser() {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  const me = res.ok ? await res.json() : {};
  if (!me.accountId) throw new Error(`Jira ${res.status} reading who you are`); // never save under "undefined", a key every failed read would share
  return { accountId: me.accountId, displayName: me.displayName, timeZone: me.timeZone ?? null };
}

// Written by Policy review when a policy page that names this issue is merged: the issue hears about the change.
// A flag is 'scheduled' (approved, publishes on effectiveDate), 'published', or 'cancelled'; no state means published.
const POLICY_FLAGS = 'policy-review-flags';
async function readPolicyFlags(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${POLICY_FLAGS}`);
  return res.ok ? ((await res.json()).value?.flags ?? []) : [];
}
// One flag per proposal: the published flag replaces the scheduled one it fulfils, newest write wins. The stored
// list keeps every flag; only what the panel sees is folded, and each returned flag is the stored object itself.
function currentPolicyFlags(flags) {
  const byProposal = new Map();
  flags.forEach((f, i) => {
    const key = f.proposalId ?? `#${i}`;
    const prev = byProposal.get(key);
    if (!prev || (f.at ?? '') >= (prev.at ?? '')) byProposal.set(key, f);
  });
  return [...byProposal.values()];
}
const pageTitleOf = (flag) => flag.pageTitle ?? flag.title; // older flags carry the page title as `title`

// "Still complies": the person closes the loop a page merge opened. The flag keeps who confirmed and when, the issue
// gets a comment in their name, the page gets a footer comment, and the channels hear one line.
resolver.define('policyComplies', async ({ payload }) => {
  const { issueKey, pageId, version } = payload;
  const me = await currentUser();
  const at = new Date().toISOString();
  const flags = await readPolicyFlags(issueKey);
  const flag = currentPolicyFlags(flags).find((f) => f.pageId === pageId && f.version === version);
  if (!flag) return { error: 'That page change is no longer flagged on this issue.' };
  flag.confirmedBy = me.displayName; flag.confirmedAt = at;
  await rememberPerson(me, { issueKey });
  const saved = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${POLICY_FLAGS}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ flags }) });
  if (!saved.ok) return { error: `Jira ${saved.status} saving the confirmation on ${issueKey}` };
  const line = `Still holds after “${pageTitleOf(flag)}” changed to version ${version}${flag.effectiveDate ? `, effective ${dayMonthYear(flag.effectiveDate)}` : ''}.`;
  const posted = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: commentBody(line) }) });
  if (!posted.ok) return { error: `Jira ${posted.status} posting the confirmation on ${issueKey}`, flags: currentPolicyFlags(flags) }; // the flag is saved; only the comment failed
  try {
    const base = await siteUrl();
    const value = `<p><a href="${base}/browse/${issueKey}">${issueKey}</a> still holds after this page changed to version ${version}. Confirmed by ${escapeXml(me.displayName)}.</p>`;
    await api.asUser().requestConfluence(route`/wiki/api/v2/footer-comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pageId, body: { representation: 'storage', value } }) });
  } catch { /* the confirmation is on the issue; telling the page is best effort */ }
  await notify(`${await slackIssue(issueKey)} · ${me.displayName} says it still holds after “${pageTitleOf(flag)}” changed to v${version}`);
  return { flags: currentPolicyFlags(flags) };
});

// "Something changes": the other answer to a page flag. One line from the person becomes a Decided comment on the
// issue, in their name, with the page version as the reason; the flag remembers which way it went.
resolver.define('policyChanges', async ({ payload }) => {
  const { issueKey, pageId, version, text } = payload;
  if (!text?.trim()) return { error: 'Say what changes, in one line.' };
  const me = await currentUser();
  const at = new Date().toISOString();
  const flags = await readPolicyFlags(issueKey);
  const flag = currentPolicyFlags(flags).find((f) => f.pageId === pageId && f.version === version);
  if (!flag) return { error: 'That page change is no longer flagged on this issue.' };
  const line = `**Decided:** ${text.trim().replace(/\.$/, '')}. Because: “${pageTitleOf(flag)}” changed to version ${version}${flag.effectiveDate ? `, effective ${dayMonthYear(flag.effectiveDate)}` : ''}.`;
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: commentBody(line) }) });
  if (!res.ok) return { error: `Jira ${res.status} posting the decision on ${issueKey}` };
  flag.changedBy = me.displayName; flag.changedAt = at;
  await rememberPerson(me, { issueKey });
  const saved = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${POLICY_FLAGS}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ flags }) });
  if (!saved.ok) return { error: `Posted the decision, but Jira ${saved.status} refused saving the page flag on ${issueKey}` };
  if (await narrowAudience(null, issueKey)) return { flags: currentPolicyFlags(flags) }; // a secured issue's words stay off the page and out of Slack
  try {
    const base = await siteUrl();
    const value = `<p><a href="${base}/browse/${issueKey}">${issueKey}</a> changes because of version ${version}: “${escapeXml(text.trim())}”. Decided by ${escapeXml(me.displayName)}.</p>`;
    await api.asUser().requestConfluence(route`/wiki/api/v2/footer-comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pageId, body: { representation: 'storage', value } }) });
  } catch { /* the decision is on the issue; telling the page is best effort */ }
  await notify(`${await slackIssue(issueKey)} · Decided: ${text.trim().slice(0, 200)} · because “${pageTitleOf(flag)}” changed to v${version} · by ${me.displayName}`);
  return { flags: currentPolicyFlags(flags) };
});

// Everything the panel needs in one call: comments as markdown, the overlay, and who is looking.
// The searchable summary JQL reads (floraDecided > 0, via the jira:entityProperty module), refreshed when the panel reads the
// issue or a tag changes; written only when it differs, and best effort: a reader without edit rights still sees the panel.
const INDEX_PROPERTY = 'flora-states';
const isEmptyIndex = (index) => !index.decided && !index.open && !index.blocked && !index.next && !index.touches.length && !index.anchored;
// `fromTrigger`: the app's own write on a comment event, skipped while the issue has no states and no index yet.
async function refreshIndex(issueKey, comments, overlay, client = api.asUser(), { fromTrigger = false } = {}) {
  try {
    const states = publicStatesOf(comments, overlay, issueKey); // the index is readable by everyone who browses the issue
    const named = await briefsOf(blockedKeys(states.blocked, issueKey), client);
    if ([...named.values()].some((b) => b.hidden)) return; // this reader can't see a blocker's status: the index is shared, so leave it to a reader who can
    const next = stateIndex(states, overlay, { isDone: (k) => named.get(k)?.category === 'done', isKnown: (k) => !named.get(k)?.missing });
    const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/properties/${INDEX_PROPERTY}`);
    const current = res.ok ? (await res.json()).value : null;
    if (JSON.stringify(current) === JSON.stringify(next)) return;
    if (fromTrigger && !current && isEmptyIndex(next)) return; // a comment on an issue nobody uses Flora on writes nothing
    await client.requestJira(route`/rest/api/3/issue/${issueKey}/properties/${INDEX_PROPERTY}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
  } catch { /* the index catches up on the next read */ }
}
resolver.define('discussion', async ({ payload }) => {
  const { issueKey } = payload;
  // One wave: only the index refresh (needs the comments) waits on another read.
  const reading = Promise.all([readComments(issueKey), readOverlay(issueKey)]);
  const who = currentUser().catch(() => ({ accountId: null, displayName: '', timeZone: null })); // a failed /myself still shows the thread
  const head = readSummary(issueKey);
  // Every blocker at once, links and Blocked comments together, aged by the rule My focus uses (blockedSince).
  const blocking = Promise.all([reading, head]).then(async ([[c, o], h]) => {
    const s = statesOf(c, o, issueKey);
    const blockers = await blockersWithBriefs(issueKey, h.links, s.blocked, api.asUser());
    return { blockers, blockedSince: blockers.length ? blockedSince({ blockers, linkLog: h.linkLog, blocked: s.blocked, next: s.next }) : null };
  });
  const [[comments, overlay], me, issue, policyFlags, { records, chain }, { blockers, blockedSince: since }] = await Promise.all([
    reading, who, head, readPolicyFlags(issueKey), ledgerState(issueKey), blocking,
    reading.then(([c, o]) => refreshIndex(issueKey, c, o)),
  ]);
  const ledger = { records: records.map(({ prev, hash, ...r }) => r), chain, differs: mirrorDiffers(overlay.history, records) };
  return { comments, overlay, me, summary: issue.summary, project: issue.project, status: issue.status, links: issue.links, blockers, blockedSince: since, policyFlags: currentPolicyFlags(policyFlags), ledger };
});

// Index on write: a comment, a deleted comment or an issue edit refreshes flora-states as the app, so JQL, the register and every
// lane see it without anyone opening the issue. Writing the property only when it differs ends any echo at once.
export async function onIssueEvent(event, context) {
  const issueKey = event?.issue?.key;
  if (!issueKey || licenceEnded(context)) return; // product trigger contexts carry `license`
  const client = api.asApp();
  const [comments, overlay] = await Promise.all([readComments(issueKey, client), readOverlay(issueKey, client)]);
  await refreshIndex(issueKey, comments, overlay, client, { fromTrigger: true });
  if (event.eventType === 'avi:jira:deleted:comment') return; // the thread is re-read above; a deleted comment alerts nobody
  const added = event.comment?.id ? comments.find((c) => String(c.id) === String(event.comment.id)) : null;
  if (added) await alertAnchorOwners({ ...added, issueKey, issueId: event.issue?.id ?? null }, comments, overlay, client);
}

// Mention on detection: a new comment that names a decision's anchor, here or on another issue in the project, gets
// one comment on the decision's issue that @mentions its owner. The claim in app storage comes first, so two events
// for the same comment never post twice. Only the triggering comment is checked, so old history never floods in.
const watchedOn = (issueKey, comments, overlay) => publicStatesOf(comments, overlay, issueKey).decided
  .filter((d) => overlay.anchors?.[d.id]?.items?.length)
  .map((d) => ({ issueKey, decision: { ...d, issueKey }, anchors: overlay.anchors[d.id].items, stillHolds: overlay.stillHolds?.[d.id] ?? null, ownerId: overlay.owners?.[d.id]?.accountId ?? (d.authorType === 'app' ? null : d.authorId) ?? null, line: decisionLine(d.text) }));
// Only issues whose index says a live decision has anchors (floraAnchored), so quiet decisions are not crowded out by
// busy unanchored ones. Past the cap the check says how much it read, in the logs and on My focus.
const ANCHOR_CAP = 50;
async function projectWatched(issueKey, client) {
  const project = issueKey.split('-')[0];
  const jql = `project = "${project}" AND floraAnchored > 0 AND key != "${issueKey}" ORDER BY updated DESC`;
  const { issues, more } = await searchAll(jql, 'summary', { cap: ANCHOR_CAP, client });
  await recordScan(project, issues.length, more ? jql : null, client);
  const withAnchors = issues.filter((i) => Object.keys(overlayOf(i).anchors ?? {}).length);
  const lists = await Promise.all(withAnchors.map(async (i) => { try { return watchedOn(i.key, await readComments(i.key, client), overlayOf(i)); } catch { return []; } }));
  return lists.flat();
}
const scanKey = (project) => `anchorScan:${project}`;
async function recordScan(project, checked, cappedJql, client) {
  if (!cappedJql) { if (await kvs.get(scanKey(project))) await kvs.delete(scanKey(project)); return; }
  const res = await client.requestJira(route`/rest/api/3/search/approximate-count`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jql: cappedJql }) });
  const total = res.ok ? (await res.json()).count ?? null : null;
  console.warn(`anchor check on ${project} read ${checked} of ${total ?? 'more than ' + checked} anchored issues`);
  await kvs.set(scanKey(project), { checked, total, at: new Date().toISOString() });
}
// The mention email previews about 80 characters, so the owner and the action come first: "@Mei · recheck “…” · evidence".
const ALERT_PREVIEW = 80, MENTION_ROOM = 16;
// `hidden`: the owner may not browse the issue the change came from, so its key, commenter and PR stay out.
const alertBody = (a, line, hidden = false) => {
  const evidence = hidden ? `another issue ${anchorVerb(a)} ${a.anchors.join(', ')}` : `${a.from !== a.issueKey ? `${a.from} · ` : ''}${anchorEvidence(a)}`;
  const room = Math.max(MENTION_QUOTE_CHARS + 1, ALERT_PREVIEW - MENTION_ROOM - `${ALERT_MARK}” · ${evidence}.`.length);
  const chars = Array.from(line); // code points, so an emoji is never split in half
  const quote = chars.length > room ? `${chars.slice(0, room - 1).join('')}…` : line;
  return { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'mention', attrs: { id: a.ownerId } },
    { type: 'text', text: `${ALERT_MARK}${quote}” · ${evidence}.` },
    { type: 'text', text: ' This decision rests on it. Press Still holds in the Flora panel if it stands, or record what changes. Later hits collect in My focus, not here.' },
  ] }] };
};
// Whether this person may browse the issue (Jira's bulk permission check, as the app). Any failure answers no: checking
// another user can need Administer Jira, so an app without it gets 401/403 here.
// https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-permissions/#api-rest-api-3-permissions-check-post
async function canBrowse(accountId, issueId, client) {
  try {
    const res = await client.requestJira(route`/rest/api/3/permissions/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId, projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], issues: [Number(issueId)] }] }) });
    if (!res.ok) return false;
    const { projectPermissions = [] } = await res.json();
    return projectPermissions.some((p) => p.permission === 'BROWSE_PROJECTS' && (p.issues ?? []).map(Number).includes(Number(issueId)));
  } catch { return false; }
}
// The issue's id and whether an issue security level narrows who sees it, read as the app; null when it can't be read.
async function securityOf(issueKey, client) {
  try {
    const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}?fields=security`);
    if (!res.ok) return null;
    const issue = await res.json();
    return { id: issue.id ?? null, secured: Boolean(issue.fields?.security) };
  } catch { return null; }
}
// Why a decision's words must stay on its issue: 'comment' (role or group restriction), 'issue' (security level, or
// unreadable as the app, so treated as secured), or null when it can be quoted elsewhere.
async function narrowAudience(comment, issueKey) {
  if (comment?.visibility) return 'comment';
  const security = await securityOf(issueKey, api.asApp());
  return !security || security.secured ? 'issue' : null;
}
async function alertAnchorOwners(comment, comments, overlay, client) {
  if (comment.authorType === 'app' || comment.visibility) return; // a restricted comment is never quoted in a public alert
  const watchedHere = anchorsWatchedOn(overlay); // the same rule as My focus: this issue's own decision answers for it
  const watchedElsewhere = (await projectWatched(comment.issueKey, client)).filter((w) => !w.anchors.some((a) => watchedHere.has(a)));
  const watched = [...watchedOn(comment.issueKey, comments, overlay), ...watchedElsewhere];
  let from; // read once, only when another issue's owner is alerted
  const mayBrowse = new Map(); // ownerId → may browse the issue the comment is on
  // Other issues are only ever in the same project (projectWatched). The alert lands there too, so an owner who can read
  // it can browse the project; only a security level on the commented issue can hide it from them.
  const ownerSees = async (ownerId) => {
    if (!mayBrowse.has(ownerId)) {
      from ??= await securityOf(comment.issueKey, client);
      if (!from) mayBrowse.set(ownerId, false); // unreadable: stay unnamed
      else if (!from.secured) mayBrowse.set(ownerId, true);
      else mayBrowse.set(ownerId, await canBrowse(ownerId, comment.issueId ?? from.id, client));
    }
    return mayBrowse.get(ownerId);
  };
  for (const a of anchorAlerts(watched, comment)) {
    try { await kvs.set(alertKey(a), { at: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS' }); } catch (e) {
      if (await kvs.get(alertKey(a))) continue; // another event claimed it
      throw e; // a real storage failure: Forge retries the event
    }
    const line = watched.find((w) => w.issueKey === a.issueKey && w.decision.id === a.decidedId)?.line ?? '';
    const hidden = a.from !== a.issueKey && !(await ownerSees(a.ownerId)); // an issue under a security level stays unnamed
    const res = await client.requestJira(route`/rest/api/3/issue/${a.issueKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: alertBody(a, line, hidden) }) });
    if (!res.ok) console.warn(`anchor alert not posted on ${a.issueKey}: Jira ${res.status}`);
  }
}

// The issue glance's status: read as the app from the flora-states index and the issue's unfinished "is blocked by" links,
// one Jira call. Jira asks again when the glance closes, so it follows the panel.
export async function glanceStatusOf(payload) {
  const issueKey = payload?.extension?.issue?.key;
  if (!issueKey) return { status: glanceStatus({}) };
  const client = api.asApp();
  const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks&properties=${INDEX_PROPERTY}`);
  const issue = res.ok ? await res.json() : {};
  return { status: glanceStatus({ next: issue.properties?.[INDEX_PROPERTY]?.next ?? '', blockers: (await glanceBlockers({ key: issueKey, ...issue }, client)).map((b) => b.key) }) };
}
// The glance's blockers by the shared rule (issueBlockers): its links, and the keys its Blocked comments name as the
// index keeps them. An index written before it kept them is read from the comments. A named key costs one read.
async function glanceBlockers(issue, client) {
  const index = issue.properties?.[INDEX_PROPERTY] ?? {};
  let blocked = (index.blockedOn ?? []).map((key) => ({ text: key }));
  if (!index.blockedOn && index.blocked) blocked = publicStatesOf(await readComments(issue.key, client), await readOverlay(issue.key, client), issue.key).blocked; // read as the app: restricted comments stay out
  return blockersWithBriefs(issue.key, linksOf(issue), blocked, client);
}
// The shared rule (issueBlockers) with each comment-named key read once: a Done one drops, the rest get summary and status.
async function blockersWithBriefs(self, links, blocked, client) {
  const linked = new Set(links.filter((l) => /^is blocked by$/i.test(l.relation ?? '') && l.category !== 'done').map((l) => l.key)); // a Done link's key is still read, so a comment naming it drops
  const named = await briefsOf(blockedKeys(blocked, self).filter((k) => !linked.has(k)), client);
  return issueBlockers({ self, links, blocked, isDone: (k) => named.get(k)?.category === 'done', isKnown: (k) => !named.get(k)?.missing })
    .map((b) => (b.via === 'comment' && named.has(b.key) ? { ...b, summary: named.get(b.key).summary, status: named.get(b.key).status } : b));
}
// What the glance opens: the next step, what blocks it and the counts, from the same single read. The panel holds the rest.
resolver.define('glanceView', async ({ payload }) => {
  const { issueKey } = payload;
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks&properties=${INDEX_PROPERTY}`);
  if (!res.ok) return { error: `Jira ${res.status} reading ${issueKey}` };
  const issue = { key: issueKey, ...(await res.json()) };
  const index = issue.properties?.[INDEX_PROPERTY] ?? {};
  const blockers = await glanceBlockers(issue, api.asUser());
  return { next: stepSentence(index.next ?? ''), blockers: blockers.map((b) => ({ key: b.key, summary: b.summary, status: b.status })), open: (index.open ?? 0) - (index.likely ?? 0), decided: index.decided ?? 0 };
});

// Concluded: one comment in the person's own name saying what was done, the result and the impact, written the way
// markOwn writes a state: the bold label line, then Result and Impact as lines of their own.
resolver.define('conclude', async ({ payload }) => {
  const { issueKey, what, result, impact } = payload;
  if (!what?.trim()) return { error: 'Say what was done, in one line.' };
  const me = await currentUser();
  const body = commentBody(`**Concluded:** ${what.trim().replace(/\.$/, '')}.`);
  const line = (name, value) => (value?.trim() ? [{ type: 'paragraph', content: [{ type: 'text', text: `${name}: ${value.trim().replace(/\.$/, '')}.` }] }] : []);
  body.content.push(...line('Result', result), ...line('Impact', impact));
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
  if (!res.ok) return { error: `Jira ${res.status} posting the conclusion on ${issueKey}` };
  if (await narrowAudience(null, issueKey)) return { ok: true }; // a secured issue's words stay out of Slack
  await notify(`${await slackIssue(issueKey)} · Concluded: ${what.trim().slice(0, 200)} · by ${me.displayName}`);
  return { ok: true };
});

// Waiting on you: one JQL for the issues the person is on, with the overlay property in the same response, then each
// issue's comments. Done issues are left out by the query: a Done issue waits on nobody, and a blocker that is Done
// drops out of the set, so the rows that named it clear. Bounded to 50 issues, newest first.
const WAITING_JQL = '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND statusCategory != Done ORDER BY updated DESC';
const linksOf = (issue) => (issue.fields?.issuelinks ?? []).map((link) => {
  const other = link.outwardIssue ?? link.inwardIssue;
  return { key: other?.key, summary: other?.fields?.summary ?? '', relation: link.outwardIssue ? link.type?.outward : link.type?.inward, status: other?.fields?.status?.name ?? null, category: other?.fields?.status?.statusCategory?.key ?? null, type: other?.fields?.issuetype?.name ?? null };
}).filter((l) => l.key);
// Who made each link and when, from the changelog Jira returns with the search: the one date a link row can carry.
const linkLogOf = (issue) => (issue.changelog?.histories ?? []).flatMap((h) => (h.items ?? [])
  .filter((item) => item.field === 'Link' && item.toString)
  .map((item) => ({ key: /\b[A-Z][A-Z0-9_]{1,9}-\d{1,6}\b/.exec(item.toString)?.[0], by: h.author?.displayName ?? null, at: h.created }))
  .filter((l) => l.key));
// `me` may be a promise: the search uses currentUser() in JQL, so it starts before we know who is asking.
// With a `cap`, only the first `cap` issues have their comments read; link rows come from every issue.
async function waitingRows(me, read = commentReader(), cap = Infinity) {
  const { issues, error } = withNewestSampleOnly(await searchAll(WAITING_JQL, 'summary,status,assignee,issuelinks', { properties: `${PROPERTY},flora-states`, expand: 'changelog' }));
  if (error) return { rows: [], error: `${error} searching your issues` };
  const unread = [];
  const unreadKeys = issues.filter((issue, i) => i >= cap && !nothingMarked(issue)).map((issue) => issue.key); // watched issues count too: the page asks again for these
  const loaded = await Promise.all(issues.map(async (issue, i) => {
    try {
      return { ...brief(issue), links: linksOf(issue), linkLog: linkLogOf(issue), comments: nothingMarked(issue) || i >= cap ? [] : await read(issue.key), overlay: overlayOf(issue) };
    } catch { unread.push(issue.key); return null; }
  }));
  return { rows: waitingOn((await me).accountId, loaded.filter(Boolean)), unreadKeys, ...unreadError(unread) };
}
// Issues whose comments could not be read, as an error the page shows (and never caches) instead of missing rows.
const unreadError = (keys) => (keys.length ? { error: `Could not read ${[...keys].sort().join(', ')}` } : {});

// Concluded this week: the person's Done issues with a Concluded comment from the last seven days, one line each.
const CONCLUDED_JQL = '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND statusCategory = Done AND updated >= -7d ORDER BY updated DESC';
resolver.define('concludedWeek', async () => {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${CONCLUDED_JQL}&maxResults=20&fields=summary,status`);
  if (!res.ok) return { rows: [] };
  const { issues = [] } = await res.json();
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const read = commentReader();
  const rows = await Promise.all(issues.map(async (issue) => {
    try {
      const s = statesOf(await read(issue.key));
      const c = s.concluded[s.concluded.length - 1];
      if (!c || Date.parse(c.created) < weekAgo) return null;
      return { key: issue.key, summary: issue.fields?.summary ?? '', status: issue.fields?.status?.name ?? 'Done', line: firstLine(c.text), by: c.author, at: c.created };
    } catch { return null; }
  }));
  return { rows: rows.filter(Boolean).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) };
});

// Across your issues: every Next, Open and Blocked on the open issues you are assigned or reported, ranked by one rule:
// stuck first (a Blocked, or a Next whose issue is blocked by unfinished work), then Next, then open questions; oldest first.
// Each item is a state a person wrote; the rank is the rule, not a judgement.
const MINE_OPEN_JQL = '(assignee = currentUser() OR reporter = currentUser()) AND statusCategory != Done ORDER BY updated DESC';
const blockersOf = (issue) => linksOf(issue).filter((l) => /blocked by/i.test(l.relation ?? '') && l.category !== 'done');
const searchMine = () => searchAll(MINE_OPEN_JQL, 'summary,issuelinks,issuetype,updated', { properties: `${PROPERTY},flora-states,${POLICY_FLAGS}`, expand: 'changelog' }).then(withNewestSampleOnly);
// Each "Try a sample" press makes a new copy of the same thread; Your list, Team and the register keep only the newest copy per project.
const issueNumber = (key) => Number(key.split('-')[1]);
// Every issue one press makes counts as part of the sample: per project and per summary only the newest copy shows.
// `olderSampleKeys` names the hidden copies, found among the issues and the issues they link to, so no row points at one.
function withNewestSampleOnly(searched) {
  if (!searched?.issues) return searched;
  const familySummaryByKey = new Map();
  const note = (key, summary) => { if (SAMPLE_FAMILY_SUMMARIES.includes(summary)) familySummaryByKey.set(key, summary); };
  for (const issue of searched.issues) {
    note(issue.key, issue.fields?.summary);
    for (const link of linksOf(issue)) note(link.key, link.summary);
  }
  const copyOf = (key) => `${key.split('-')[0]}|${familySummaryByKey.get(key)}`; // project and summary
  const newestKeyByCopy = new Map();
  for (const key of familySummaryByKey.keys()) {
    const kept = newestKeyByCopy.get(copyOf(key));
    if (!kept || issueNumber(key) > issueNumber(kept)) newestKeyByCopy.set(copyOf(key), key);
  }
  const olderSampleKeys = new Set([...familySummaryByKey.keys()].filter((key) => newestKeyByCopy.get(copyOf(key)) !== key));
  return { ...searched, issues: searched.issues.filter((issue) => !olderSampleKeys.has(issue.key)), olderSampleKeys };
}
// `cap` reads the first issues only (the rows the page shows first); `unreadKeys` names the issues that wait for the second call.
// Each Blocked comment's keys are read as soon as its issue's comments are in, not after every issue's.
async function acrossMyIssues(read = commentReader(), loaded = null, commentsRead = () => {}, { searched = searchMine(), cap = Infinity, briefs = briefCache() } = {}) {
  const { issues: all, error, olderSampleKeys = new Set() } = await searched;
  if (error) { commentsRead(); return { rows: [], error: `${error} searching your issues` }; }
  const issues = all.slice(0, cap);
  const chains = new Map(all.map((issue) => [issue.key, blockersOf(issue).map((b) => b.key).filter((k) => !olderSampleKeys.has(k))]));
  const unread = [];
  const read1 = await Promise.all(issues.map(async (issue) => {
    try {
      const overlay = overlayOf(issue);
      const comments = nothingMarked(issue) && !Object.keys(overlay.tags).length ? [] : await read(issue.key);
      loaded?.push({ issue, overlay, comments });
      const s = statesOf(comments, overlay, issue.key);
      for (const key of blockedKeys(s.blocked, issue.key)) briefs(key).catch(() => null);
      return { issue, s };
    } catch { unread.push(issue.key); return null; } // a 429 must not read as "nothing here"
  }));
  commentsRead(); // `loaded` is whole: Changed under you can start
  const named = await briefsOf(read1.flatMap((r) => (r ? blockedKeys(r.s.blocked, r.issue.key) : [])), api.asUser(), briefs);
  const isDone = (k) => named.get(k)?.category === 'done';
  const isKnown = (k) => !named.get(k)?.missing;
  const perIssue = read1.filter(Boolean).map(({ issue, s }) => {
    try {
      // One blocker list (issueBlockers): with a Jira link, every blocker goes on the link's row, comment-named ones too.
      const blockers = issueBlockers({ self: issue.key, links: linksOf(issue), blocked: s.blocked, isDone, isKnown }).filter((b) => !olderSampleKeys.has(b.key)); // never a hidden sample copy
      const likely = likelyAnswers(s);
      const item = (id, kind, c, rank, waitingOn = null) => ({ ref: `${issue.key}|${id}`, issueKey: issue.key, summary: issue.fields?.summary ?? '', kind, text: firstLine(c.text), who: c.author, since: c.created, rank, waitingOn });
      // A Jira link heads the issue with the same words as Team ("blocked by KAN-8 · root PAY-398"), over its Next step
      // or, with none, its summary; dated from the link. A Blocked comment's own wording folds under it.
      const keys = blockers.map((b) => b.key);
      const linked = blockers.some((b) => b.via === 'link');
      const log = linkLogOf(issue).filter((l) => keys.includes(l.key)).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))[0];
      const held = s.next ?? { id: 'summary', text: issue.fields?.summary ?? issue.key, author: 'Jira link', created: null };
      const since = blockedSince({ blockers, linkLog: linkLogOf(issue), blocked: s.blocked, next: s.next }); // the panel's Waiting on reads the same
      const linkItem = linked ? { ...item(`${s.next ? 'next' : 'link'}:${held.id}`, 'Waiting', { ...held, author: log?.by ?? held.author, created: since }, 0, blockerText(keys, rootOf(issue.key, chains))), linked: true } : null;
      return [
        ...(linkItem ? [linkItem] : []),
        // `names` keeps only keys Jira knows: "PAY-398" that both reader and app get 404 for is text, not a blocker.
        ...s.blocked.map((b) => ({ ...item(`blocked:${b.id}`, 'Blocked', b, 0), names: namedKeys(b.text, issue.key).filter(isKnown) }))
          .filter((b) => !(linkItem && b.names.length && b.names.every((k) => keys.includes(k) || isDone(k)))), // said on the link's row
        ...(s.next && !linkItem ? [item(`next:${s.next.id}`, 'Next', s.next, 1)] : []),
        ...s.open.filter((o) => !likely[o.id]).map((o) => item(`open:${o.id}`, 'Open question', o, 2)), // the panel shows these as Likely answered
      ];
    } catch { return []; }
  });
  const items = perIssue.flat();
  const live = items.filter((i) => !i.names?.length || !i.names.every(isDone)).map(({ names, ...i }) => (names ? { ...i, blockedOn: names } : i));
  return { rows: live.sort((a, b) => a.rank - b.rank || Date.parse(a.since) - Date.parse(b.since)), unreadKeys: all.slice(cap).map((issue) => issue.key), ...unreadError(unread) };
}
// The issue keys a Blocked comment names, other than its own issue; and which of a set of keys are Done, one read each.
const namedKeys = (text, self) => [...new Set(text?.match(/\b[A-Z][A-Z0-9_]{1,9}-\d{1,6}\b/g) ?? [])].filter((k) => k !== self);
async function doneAmong(keys, client = api.asUser(), cache = briefCache(client)) {
  const found = await briefsOf(keys, client, cache);
  return new Set([...found.values()].filter((b) => b.category === 'done').map((b) => b.key));
}
// Summary and status of each key, one read each. A key the app also gets 404 for ("SHA-256") comes back `missing`;
// a 404 only the reader gets (a project they can't browse) comes back `hidden`, still a blocker of unknown status;
// one it could not read (busy) is left out, so it is never mistaken for a non-issue.
async function briefsOf(keys, client = api.asUser(), cache = briefCache(client)) {
  const found = await Promise.all([...new Set(keys)].map(cache));
  return new Map(found.filter(Boolean).map((b) => [b.key, b]));
}
// One read per key per call, five at a time; asking again returns the same promise.
function briefCache(client = api.asUser()) {
  const run = limiter();
  const seen = new Map();
  return (key) => {
    if (!seen.has(key)) seen.set(key, run(async () => {
      // Jira answers 404 for "no permission" too, so the app asks at the same time: no extra wave on a 404.
      const [r, asApp] = await Promise.all([client.requestJira(route`/rest/api/3/issue/${key}?fields=summary,status`), api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=status`).catch(() => null)]);
      if (r.ok) return brief({ key, ...(await r.json()) });
      if (r.status !== 404) return null;
      return asApp?.status === 404 ? { key, missing: true } : asApp?.ok ? { key, hidden: true, summary: '', status: '' } : null;
    }));
    return seen.get(key);
  };
}
// Team view: open issues in up to four projects whose next step is stuck: a Blocked comment, or an unfinished
// "is blocked by" link. One row per issue, oldest stuck first; only what people wrote and linked. A Blocked comment whose
// named issues are all Done drops out; a link row is dated from when the link was set.
// The projects a person picks with Show are kept per person; with none picked, their recent issues' projects stand in.
const teamKey = (accountId) => `teamProjects:${accountId}`;
const valid = (keys) => (keys ?? []).filter((k) => /^[A-Z][A-Z0-9_]{1,9}$/.test(k)).slice(0, 4); // MY_PROJ is a valid key
// The projects a view covers: the ones passed, else the person's saved picks, else their recent issues' projects.
async function projectsFor(me, passed) {
  let projects = valid(passed);
  if (!projects.length) projects = valid(await kvs.get(teamKey(me.accountId)));
  if (projects.length) return projects;
  const mine = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${'(assignee = currentUser() OR reporter = currentUser()) AND updated >= -60d ORDER BY updated DESC'}&maxResults=50&fields=project`);
  if (!mine.ok) throw new Error(`Jira didn't answer (${mine.status}) when finding your projects. Try again in a minute.`); // never "no projects"
  const { issues = [] } = await mine.json();
  return [...new Set(issues.map((i) => i.fields?.project?.key).filter(Boolean))].slice(0, 4);
}
// The picked projects the caller cannot browse: Jira answers 404 for a project hidden from them.
async function unbrowsable(projects) {
  // Only 403/404 mean hidden: a 429 or 5xx is Jira being busy, not the project being out of reach.
  const answers = await Promise.all(projects.map(async (key) => ({ key, status: (await api.asUser().requestJira(route`/rest/api/3/project/${key}`)).status })));
  return { hidden: answers.filter((a) => [403, 404].includes(a.status)).map((a) => a.key), unknown: answers.filter((a) => a.status >= 300 && ![403, 404].includes(a.status)).map((a) => a.key) };
}
const STUCK_JQL = 'statusCategory != Done AND (issueLinkType = "is blocked by" OR comment ~ "\\"Blocked:\\"") ORDER BY updated ASC';
resolver.define('teamBlocked', async ({ payload, context }) => {
  const me = await currentUser();
  const picked = valid(payload?.projects);
  if (payload?.save && licenceEnded(context)) return { projects: picked, rows: [], saved: valid(await kvs.get(teamKey(me.accountId))).length > 0, notSaved: true, error: LICENCE_ENDED };
  if (payload?.save) {
    // The digest reads saved projects as the app, so only projects the saver can browse are kept.
    // A typo ("PAY-12") is refused by name, so it never clears the saved set.
    // `notSaved` tells the panel the old set still stands, so it can put the old rows back.
    const refuse = async (error) => ({ projects: picked, rows: [], saved: valid(await kvs.get(teamKey(me.accountId))).length > 0, notSaved: true, error });
    const notKeys = (payload.projects ?? []).filter((k) => !valid([k]).length);
    if (notKeys.length) return refuse(`Not saved · ${notKeys.slice(0, 3).join(', ')} ${notKeys.length === 1 ? 'is not a project key' : 'are not project keys'}`);
    const { hidden, unknown } = await unbrowsable(picked);
    if (unknown.length) return refuse(`Not saved · Jira didn't answer for ${unknown.join(', ')}. Try again in a minute.`);
    if (hidden.length) return refuse(`Not saved · you can't browse ${hidden.join(', ')} in Jira`);
    if (picked.length) { await rememberPerson(me); await kvs.set(teamKey(me.accountId), picked); } else await kvs.delete(teamKey(me.accountId));
  }
  const saved = valid(await kvs.get(teamKey(me.accountId))).length > 0; // saved team projects put Team above Your list
  let projects;
  try { projects = await projectsFor(me, payload?.save ? picked : null); } catch (e) { return { projects: [], rows: [], saved, error: e.message }; }
  if (!projects.length) return { projects, rows: [], saved };
  const report = await stuckReport(projects, { meId: me.accountId });
  return report.error ? { projects, rows: [], saved, error: report.error } : { projects, ...report, saved };
});
// The stuck rows and their roots for a set of projects. `meId` names "you" as holder; the digest passes none.
// `publicOnly`: the digest goes to a channel, so restricted comments and issues under a security level are left out.
async function stuckReport(projects, { client = api.asUser(), meId = null, publicOnly = false } = {}) {
  const jql = `project in (${projects.join(',')}) AND ${STUCK_JQL}`;
  const { issues, error, more, olderSampleKeys } = withNewestSampleOnly(await searchAll(jql, 'summary,assignee,issuelinks,project,security', { expand: 'changelog', client }));
  if (error) return { rows: [], roots: [], error: `${error} searching ${projects.join(', ')}` };
  const isShownKey = (key) => !olderSampleKeys.has(key); // a blocker that is a hidden sample copy is dropped, never named
  const read = commentReader(5, client);
  const shown = publicOnly ? issues.filter((issue) => !issue.fields?.security) : issues;
  const found = (await Promise.all(shown.map(async (issue) => {
    try {
      const blockers = blockersOf(issue).filter((b) => isShownKey(b.key));
      const comments = await read(issue.key);
      const s = publicOnly ? publicStatesOf(comments, overlayOf(issue), issue.key) : statesOf(comments, overlayOf(issue), issue.key);
      if (!blockers.length && !s.blocked.length) return null;
      const linkedAt = linkLogOf(issue).filter((l) => blockers.some((b) => b.key === l.key)).map((l) => l.at).sort()[0] ?? null;
      return { project: issue.fields?.project?.key ?? '', key: issue.key, summary: issue.fields?.summary ?? '', assignee: issue.fields?.assignee?.displayName ?? 'unassigned',
        next: s.next ? firstLine(s.next.text) : null, nextAt: s.next?.created ?? null, linkedAt, linked: blockers.length > 0, issue, blocked: s.blocked };
    } catch { return null; }
  }))).filter(Boolean);
  const done = await doneAmong(found.flatMap((r) => blockedKeys(r.blocked, r.key)), client);
  const isDone = (k) => done.has(k);
  // Every Blocked comment counts, as on the panel: the newest one still waiting speaks for the row.
  const kept = found.map(({ issue, blocked, linkedAt, nextAt, ...r }) => {
    const blockedBy = issueBlockers({ self: r.key, links: linksOf(issue), blocked, isDone }).map((b) => b.key).filter(isShownKey);
    if (r.linked) return { ...r, blockedBy, since: linkedAt ?? blocked.at(-1)?.created ?? nextAt };
    const stuck = [...blocked].reverse().find((b) => !blockerCleared(b.text, isDone, r.key));
    return stuck ? { ...r, blockedBy: blockedBy.length ? blockedBy : namedKeys(stuck.text, r.key).filter(isShownKey), why: firstLine(stuck.text), since: stuck.created ?? null } : null;
  }).filter(Boolean);
  const chains = new Map(kept.map((r) => [r.key, r.blockedBy]));
  // A linked row says the same line as Your list: the direct blocker, and the root when the chain runs further.
  const rows = kept.map(({ linked, ...row }) => (linked ? { ...row, why: blockerText(row.blockedBy, rootOf(row.key, chains)) } : row));
  // The issue at the root of each chain: who must act on it (the reviewer while in review) and how long it has been in
  // its status, from the changelog. One read per root.
  const run = limiter();
  const fields = await reviewerFields(client);
  const roots = await Promise.all(rootBlockers(rows).map(async (root) => {
    const res = await run(() => client.requestJira(route`/rest/api/3/issue/${root.key}?fields=${['summary', 'status', 'assignee', 'created', 'security', ...fields.map((f) => f.id)].join(',')}&expand=changelog`));
    if (res.status === 404) return { ...root, missing: true, summary: '', status: '', owner: '', since: null }; // deleted, moved or never existed
    const issue = res.ok ? await res.json() : {};
    const f = issue.fields ?? {};
    if (publicOnly && (!res.ok || f.security)) return null; // a secured or unread root is never named in a channel
    const holder = holderOf({ status: f.status?.name, assignee: f.assignee, reviewers: reviewersOn(fields, f), meId });
    return { ...root, summary: f.summary ?? '', status: f.status?.name ?? '', owner: holder.name, role: holder.role, since: statusSince(issue.changelog?.histories, f.status?.name) ?? f.created ?? null };
  }));
  return { rows: sortTeam(rows), roots: roots.filter(Boolean), more };
}

// The morning digest (scheduled trigger, daily): each saved team project's stuck line and root row, posted to the
// paired Slack and Teams webhooks. Silent when nothing is stuck or nobody saved team projects; once per day.
async function savedTeamProjects() {
  const { results = [] } = await kvs.query().where('key', WhereConditions.beginsWith('teamProjects:')).limit(100).getMany();
  return [...new Set(results.flatMap((r) => valid(r.value)))].slice(0, 8);
}
// Only news is posted: the signature (projects, counts, roots, not ages) must differ from the last post, except one
// Monday recap. One post a day at most, claimed first.
const DIGEST_LAST = 'digest:last'; // → { hash, changedAt }
const dayName = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
// Backfill: issues indexed before floraAnchored existed are refreshed 50 a day, project by project in key order, from
// a cursor kept in app storage; a done-marker ends it. Key ranges are compared within one project, hence the walk.
const BACKFILL = 'backfill:floraAnchored'; // → { projects, at, afterKey } while running, { done: true } after
const BACKFILL_BATCH = 50;
// Every project, or a throw: a short list saved as the backfill's would end it early and mark it done for good.
async function projectKeys(client) {
  const keys = [];
  for (let startAt = 0; ; startAt += 50) {
    const res = await client.requestJira(route`/rest/api/3/project/search?startAt=${startAt}&maxResults=50`);
    if (!res.ok) throw new Error(`Jira ${res.status} listing projects`);
    const page = await res.json();
    keys.push(...(page.values ?? []).map((p) => p.key));
    if (page.isLast !== false || !page.values?.length) return keys;
  }
}
// Stops starting work after BACKFILL_BUDGET_MS and saves the cursor after every issue, so a cut-off run resumes there.
const BACKFILL_BUDGET_MS = 300000; // 5 min of the digest function's 900 s
export async function backfillAnchored(client = api.asApp(), { budgetMs = BACKFILL_BUDGET_MS, now = Date.now } = {}) {
  const started = now();
  const inTime = () => now() - started < budgetMs;
  const state = (await kvs.get(BACKFILL)) ?? {};
  if (state.done) return { refreshed: 0, done: true };
  let projects = state.projects;
  if (!projects) { try { projects = await projectKeys(client); } catch (e) { return { refreshed: 0, done: false, error: e.message }; } } // nothing saved: tomorrow asks again
  let at = state.at ?? 0, afterKey = state.afterKey ?? null, refreshed = 0, read = 0;
  const saveCursor = () => kvs.set(BACKFILL, { projects, at, afterKey });
  while (at < projects.length && read < BACKFILL_BATCH) {
    if (!inTime()) { await saveCursor(); return { refreshed, done: false, stopped: true }; }
    const project = projects[at];
    const jql = `project = "${project}" AND floraDecided > 0${afterKey ? ` AND key > "${afterKey}"` : ''} ORDER BY key ASC`;
    const cap = BACKFILL_BATCH - read;
    const { issues, error, status } = await searchAll(jql, 'summary', { properties: `${PROPERTY},${INDEX_PROPERTY}`, cap, client });
    if (status === 400 || status === 404) { at += 1; afterKey = null; await saveCursor(); continue; } // project deleted or hidden since the list was read: skip it
    if (error) return { refreshed, done: false, error };
    for (const issue of issues) {
      if (!inTime()) { await saveCursor(); return { refreshed, done: false, stopped: true }; }
      // Refreshed when the count is missing, or says 0 while the overlay holds anchors (an index written before them).
      const anchored = issue.properties?.[INDEX_PROPERTY]?.anchored;
      const hasAnchors = Object.values(overlayOf(issue).anchors ?? {}).some((a) => a?.items?.length);
      read += 1;
      afterKey = issue.key;
      if (anchored !== undefined && !(hasAnchors && !anchored)) continue;
      await refreshIndex(issue.key, await readComments(issue.key, client), overlayOf(issue), client);
      refreshed += 1;
      await saveCursor();
    }
    if (issues.length < cap) { at += 1; afterKey = null; await saveCursor(); } // fewer than asked for: this project is finished
  }
  const done = at >= projects.length;
  await kvs.set(BACKFILL, done ? { done: true, at: new Date().toISOString() } : { projects, at, afterKey });
  return { refreshed, done };
}
// Design changed: once a day, each Figma frame linked on an open issue is compared with the last look.
// The version list is the cheap call; the frame is read only when its file has a version not seen before.
const FIGMA_FILES_PER_RUN = 10; // a View seat's token gets few frame reads a month
const designKey = (issueKey, link) => `design:${issueKey}:${link.fileKey}:${link.nodeId}`;
const figmaGet = async (path, token) => {
  const res = await api.fetch(`https://api.figma.com${path}`, { headers: { 'X-Figma-Token': token } });
  if (!res.ok) throw new Error(`Figma ${res.status} on ${path.split('?')[0]}`);
  return res.json();
};
export async function checkDesigns(now = new Date().toISOString()) {
  const token = await kvs.getSecret(FIGMA_TOKEN);
  if (!token) return { checked: 0, reason: 'no Figma token' };
  const jql = '(description ~ "figma" OR comment ~ "figma") AND statusCategory != Done ORDER BY updated DESC';
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary,description,comment&maxResults=50`);
  const { issues = [] } = res.ok ? await res.json() : {};
  const byFile = new Map(); // fileKey → [{ issueKey, link }]
  for (const issue of issues) {
    for (const link of figmaLinks(JSON.stringify([issue.fields.description, publicComments(issue.fields.comment?.comments ?? [])]))) byFile.set(link.fileKey, [...(byFile.get(link.fileKey) ?? []), { issueKey: issue.key, link }]);
  }
  let checked = 0, error = null;
  for (const [fileKey, uses] of [...byFile].slice(0, FIGMA_FILES_PER_RUN)) {
    try {
      const { versions = [] } = await figmaGet(`/v1/files/${fileKey}/versions`, token);
      const newest = versions[0]?.id ?? null;
      const seen = await Promise.all(uses.map(({ issueKey, link }) => kvs.get(designKey(issueKey, link))));
      if (seen.every((rec) => rec && rec.versionId === newest)) { checked += 1; continue; } // no new version: read, nothing to compare
      const ids = [...new Set(uses.map((u) => u.link.nodeId))].join(',');
      const { nodes = {} } = await figmaGet(`/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(ids)}`, token);
      await Promise.all(uses.map(async ({ issueKey, link }, i) => {
        const doc = nodes[link.nodeId]?.document;
        if (!doc) return; // the frame was deleted or the id is wrong: nothing to compare
        const rec = seen[i];
        const fingerprint = frameFingerprint(doc);
        const seenFingerprint = rec?.fpv === FINGERPRINT_VERSION ? rec.fingerprint : null; // older rules: record again, flag nothing
        const change = designChange({ seen: seenFingerprint, now: fingerprint, versions, since: rec?.seenAt ?? now, name: doc.name });
        await kvs.set(designKey(issueKey, link), { fingerprint, fpv: FINGERPRINT_VERSION, versionId: newest, seenAt: now, name: doc.name, url: link.url, change: change ?? rec?.change ?? null });
      }));
      checked += 1;
    } catch (e) { error ??= e.message; console.warn(`design check ${fileKey}: ${e.message}`); } // one file failing never stops the others
  }
  const last = { at: now, checked, files: byFile.size, error };
  await kvs.set(FIGMA_LAST_CHECK, last); // the admin line shows a rejected token or a capped run
  return last;
}
// The Changed rows for design changes on these issues: one per changed frame, cleared like any other row.
export async function designItems(issueKeys) {
  const rows = await Promise.all(issueKeys.map(async (key) => (await kvs.query().where('key', WhereConditions.beginsWith(`design:${key}:`)).limit(50).getMany()).results ?? []));
  return rows.flat().filter(({ value }) => value.change).map(({ key, value }) => {
    const issueKey = key.split(':')[1];
    const { by, at, label } = value.change;
    return { id: `${key}:${at}`, kind: 'design', key: issueKey, text: value.change.frame, evidence: [by, label ? `“${label}”` : '', at ? dayMonthYear(at) : ''].filter(Boolean).join(' · '), url: value.url, at, clear: { action: 'stillMatches' } };
  });
}

// PRD line: a Confluence page, the Jira issues it names, and what changed in them since its approved version.
const PRD_ISSUES_MAX = 20; // issues read per page; a bigger PRD shows the first twenty it names
const PRD_QUERIES_MAX = 3; // Jira issue lists (JQL macros) run per page; more are named as not read
const prdHeldKey = (pageId) => `prd-held:${pageId}`;
const POLICY_RECEIPTS = 'policy-review-receipts'; // the page property Policy Approvals writes at each publish
async function policyReceipts(pageId, client) {
  const res = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}/properties?key=${POLICY_RECEIPTS}`);
  return res.ok ? ((await res.json()).results?.[0]?.value?.receipts ?? []) : [];
}
// Status id → its category ('new', 'indeterminate', 'done'), so only a move back counts as a slip. Keyed by id:
// two projects can each have a "Review" status in different categories.
async function statusCategories(client) {
  const res = await client.requestJira(route`/rest/api/3/status`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading statuses`); // guessing every status would invent and hide slips
  const map = new Map((await res.json()).map((st) => [String(st.id), st.statusCategory?.key]));
  return (id) => map.get(String(id)) ?? 'indeterminate';
}
const CHANGELOG_PAGES = 5, CHANGELOG_PAGE = 100; // Jira lists oldest first: past 500 changes, start late so the newest 500 are read
async function prdChangelog(key, client) {
  const read = async (startAt) => {
    const res = await client.requestJira(route`/rest/api/3/issue/${key}/changelog?startAt=${startAt}&maxResults=${CHANGELOG_PAGE}`);
    if (!res.ok) throw new Error(`Jira ${res.status} reading the history of ${key}`); // the issue counts as unread, not as unchanged
    return res.json();
  };
  const first = await read(0);
  const skip = Math.max(0, (first.total ?? 0) - CHANGELOG_PAGES * CHANGELOG_PAGE);
  const all = [];
  for (let startAt = skip, n = 0, page = skip ? null : first; n < CHANGELOG_PAGES; n += 1) {
    page ??= await read(startAt);
    all.push(...(page.values ?? []));
    if (page.isLast !== false || !page.values?.length) break;
    startAt += page.values.length;
    page = null;
  }
  return all;
}
async function prdIssue(key, client, categoryOf) {
  const res = await client.requestJira(route`/rest/api/3/issue/${key}?fields=summary,created,creator,duedate,status&properties=${POLICY_FLAGS}`);
  if (!res.ok) return null;
  const issue = await res.json();
  issue.changelog = { histories: await prdChangelog(key, client) };
  const [comments, overlay] = await Promise.all([readComments(key, client), readOverlay(key, client)]);
  return {
    key, summary: issue.fields.summary, created: issue.fields.created, createdBy: issue.fields.creator?.displayName ?? '',
    due: issue.fields.duedate ?? null, done: categoryOf(issue.fields.status?.id) === 'done',
    policyFlags: issue.properties?.[POLICY_FLAGS]?.flags ?? [],
    decisions: statesOf(comments, overlay, key).decided.map((d) => ({ text: capital(decisionLine(d.text)), spec: clauseOf(d.markdown, 'spec said'), at: d.created, by: d.author, commentId: d.id })), // Spec said is read from the whole comment, not only its first line
    changelog: (issue.changelog?.histories ?? []).map((h) => ({ created: h.created, author: h.author?.displayName ?? '', items: h.items ?? [] })),
  };
}
// The words of the approved version, for a scope-story row's "spec v6 said". The live page when that is the version.
async function approvedPageText(pageId, version, page, client) {
  if (version === page.version?.number) return pageText(page.body?.storage?.value);
  const res = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?version=${version}&body-format=storage`);
  return res.ok ? pageText((await res.json()).body?.storage?.value) : null;
}
// This site's host, so a /browse link to another site is not read as ours: the page's own base link, else the
// site set under Channels. Empty when neither is known, and then every link counts.
async function siteHostOf(page) {
  for (const url of [page?._links?.base, await siteUrl()]) { try { if (url) return new URL(url).host; } catch { /* not a URL */ } }
  return '';
}
export async function prdState(pageId, client = api.asUser()) {
  const res = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  if (!res.ok) return { error: `Confluence ${res.status} reading this page` };
  const page = await res.json();
  const storage = page.body?.storage?.value;
  const queries = jqlQueriesOnPage(storage);
  const fromQueries = await Promise.all(queries.slice(0, PRD_QUERIES_MAX).map(async (jql) => {
    const r = await client.requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=${PRD_ISSUES_MAX}`);
    return r.ok ? ((await r.json()).issues ?? []).map((i) => i.key) : [];
  }));
  const keys = [...new Set([...issueKeysOnPage(storage, await siteHostOf(page)), ...fromQueries.flat()])];
  if (!keys.length) return { keys: [], title: null, shown: [], more: 0 }; // the byline keeps its plain title
  const [receipts, stillHolds, categoryOf] = await Promise.all([policyReceipts(pageId, client), kvs.get(prdHeldKey(pageId)), statusCategories(client)]);
  const baseline = prdBaseline({ receipts, page: { version: page.version?.number ?? 0, versionAt: page.version?.createdAt ?? null }, stillHolds });
  const issues = await Promise.all(keys.slice(0, PRD_ISSUES_MAX).map((k) => prdIssue(k, client, categoryOf).catch(() => null)));
  const read = issues.filter(Boolean);
  // A newer version Policy Approvals has approved but not yet published: the line keeps counting from the one in force,
  // and open work due after its date is a slip against it.
  const next = read.flatMap((i) => i.policyFlags ?? []).filter((f) => f.pageId === String(pageId) && f.state === 'scheduled').sort((a, b) => b.version - a.version)[0];
  const approvedText = baseline.approved ? await approvedPageText(pageId, baseline.version, page, client) : null;
  const changes = withSpecSaid(withScheduledSlips(read.flatMap((i) => issueChanges(i, baseline.at, categoryOf, baseline.approvedAt ?? baseline.at)), read, next), { approvedText, approvedVersion: baseline.version, liveText: pageText(storage) });
  const held = stillHolds?.at ? { by: stillHolds.by, at: stillHolds.at, earlier: Math.max(0, (stillHolds.history?.length ?? 1) - 1) } : null;
  return { keys, read: read.length, baseline, ...prdLine(baseline, changes, { read: read.length, named: keys.length }), queriesSkipped: Math.max(0, queries.length - PRD_QUERIES_MAX), next: next ? { version: next.version, effectiveDate: next.effectiveDate } : null, held };
}
// The byline title is the line itself, read as the viewer, so it never counts work they cannot see and always
// agrees with the popup.
export async function prdTitle(payload) {
  const pageId = payload?.extension?.content?.id;
  if (!pageId) return {};
  try { const { title } = await prdState(pageId, api.asUser()); return title ? { title } : {}; } catch (e) { console.warn(`prd title ${pageId}: ${e.message}`); return {}; }
}
resolver.define('prdState', async ({ context }) => prdState(context?.extension?.content?.id));
// Still holds: the PRD still says what the work does; the line counts from now. Only someone who can edit the page may
// say so, and the line names them.
const PRD_UNDO_MS = 10 * 60 * 1000; // Undo takes back your own mark, soon after; later it is the page's record
resolver.define('prdStillHolds', async ({ payload, context }) => {
  const pageId = context?.extension?.content?.id;
  if (!pageId) return { error: 'Open this from a Confluence page.' };
  // Only someone who can edit the page may say it still holds: it moves the line for every reader.
  const ops = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/operations`);
  const canEdit = ops.ok && ((await ops.json()).operations ?? []).some((o) => o.operation === 'update');
  if (!canEdit) return { error: 'Only someone who can edit this page can confirm it still holds.' };
  const me = await currentUser();
  const held = (await kvs.get(prdHeldKey(pageId))) ?? {};
  if (payload?.undo) {
    if (held.byId !== me.accountId || Date.now() - Date.parse(held.at) > PRD_UNDO_MS) return { error: 'Only your own mark from the last 10 minutes can be undone.' };
    const [, before, ...older] = held.history ?? [];
    if (before) await kvs.set(prdHeldKey(pageId), { ...before, history: [before, ...older] });
    else await kvs.delete(prdHeldKey(pageId));
    return prdState(pageId);
  }
  const now = { at: new Date().toISOString(), by: me.displayName, byId: me.accountId };
  await rememberPerson(me, { pageId });
  // The newest confirmation sets the baseline; earlier ones stay as the page's record of who confirmed it when.
  await kvs.set(prdHeldKey(pageId), { ...now, history: [now, ...(held.history ?? (held.at ? [{ at: held.at, by: held.by }] : []))].slice(0, 50) });
  return prdState(pageId);
});

// Uninstall: Forge's preUninstall trigger, as the app. Removes the Slack pairing this app left on each person's Jira profile.
export async function preUninstall() {
  const result = await forgetSharedPairs('Flora');
  console.log(`uninstall cleanup: ${result.removed} shared pairings removed, ${result.kept} kept, ${result.failed} failed${result.cut ? ', cut short by time' : ''}`);
  return result;
}
// Personal data reporting, once a week: Atlassian says which stored accounts closed or changed (src/privacy.js).
export async function reportPersonalData() {
  const result = await reportPeople({ onClosed: erasePerson, onUpdated: refreshPerson });
  console.log(`personal data report: ${result.reported} reported, ${result.closed} closed, ${result.updated} updated${result.cut ? ', cut short by time' : ''}`);
  return result;
}

// A closed account: its own keys go, and its name becomes "Former user" wherever Flora wrote it.
// Kept on the list if any place failed, so next week's report (still "closed") tries again.
async function erasePerson(person) {
  const { accountId } = person;
  let failed = await rewritePersonWhereStored(person, { newName: FORMER_USER, dropAccountId: true });
  try {
    for (const key of [focusKey(accountId), clearedKey(accountId), teamKey(accountId), ...PRICE_ANSWERS.map((a) => priceAnswerKey(a, accountId))]) await kvs.delete(key);
    await pairSlack({ accountId, slackUserId: '' }); // empty unlinks: both pairing keys and the workspace
    if ((await forgetSharedPair(accountId, 'Flora')) === 'failed') failed += 1;
  } catch (e) { failed += 1; console.warn(`personal data: app storage not erased: ${e.message}`); }
  if (!failed) await forgetPerson(accountId);
}

// A changed profile: the stored name follows the person's new display name.
async function refreshPerson(person) {
  const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${person.accountId}`);
  if (!res.ok) return; // name kept; reported again next week
  const name = (await res.json()).displayName;
  const failed = name && name !== person.name ? await rewritePersonWhereStored(person, { newName: name, dropAccountId: false }) : 0;
  if (!failed) await savePerson({ ...person, name: name ?? person.name, updatedAt: new Date().toISOString() });
}

// Every place Flora writes a person: the issue overlay and its ledger, Policy's flags on the issue, the page's
// decisions property, the page's "still holds" record, and the line naming them on a Slack decision. Returns how many places failed.
async function rewritePersonWhereStored(person, change) {
  const swap = (value) => replacePerson(value, person, change);
  let failed = 0;
  const attempt = async (where, fn) => { try { await fn(); } catch (e) { failed += 1; console.warn(`personal data: ${where} not rewritten: ${e.message}`); } };
  const places = await placesOf(person);
  for (const place of places.slackComments) await attempt(`comment ${place}`, () => rewriteSlackRecorder(place, person.name, change.newName));
  for (const issueKey of places.issues) {
    await attempt(issueKey, () => withOverlayLock(issueKey, async () => {
      const overlay = await readOverlay(issueKey, api.asApp());
      const next = swap(overlay);
      if (next !== overlay) await writeOverlay(issueKey, next, api.asApp());
      await rewriteLedger(issueKey, swap);
    }));
    await attempt(`${issueKey} policy flags`, () => rewriteIssueProperty(issueKey, POLICY_FLAGS, swap));
  }
  for (const pageId of places.pages) {
    await attempt(`page ${pageId}`, () => rewritePageProperty(pageId, DECISIONS_PROPERTY, swap));
    await attempt(`page ${pageId} still holds`, async () => {
      const held = await kvs.get(prdHeldKey(pageId));
      const next = held ? swap(held) : held;
      if (next !== held) await kvs.set(prdHeldKey(pageId), next);
    });
  }
  return failed;
}
// "Recorded from Slack by <name>." on a comment the app posted for /decided, rewritten as the app.
async function rewriteSlackRecorder(place, name, newName) {
  const [issueKey, commentId] = place.split('/');
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  if (res.status === 404) return; // the comment was deleted
  if (!res.ok) throw new Error(`Jira ${res.status}`);
  const comment = await res.json();
  let found = false;
  const swapLine = (node) => {
    if (node?.type === 'text' && node.text === slackRecorderLine(name)) { found = true; return { ...node, text: slackRecorderLine(newName) }; }
    return node?.content ? { ...node, content: node.content.map(swapLine) } : node;
  };
  const body = swapLine(comment.body);
  if (!found) return;
  const saved = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body, ...withVisibility(comment.visibility) }) });
  if (!saved.ok) throw new Error(`Jira ${saved.status}`);
}
async function rewriteIssueProperty(issueKey, key, swap) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${key}`);
  if (!res.ok) return; // never written on this issue
  const value = (await res.json()).value;
  const next = swap(value);
  if (next === value) return;
  const saved = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${key}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
  if (!saved.ok) throw new Error(`Jira ${saved.status}`);
}
async function rewritePageProperty(pageId, key, swap) {
  const list = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}/properties?key=${key}`);
  const existing = list.ok ? ((await list.json()).results ?? [])[0] : null;
  if (!existing) return;
  const next = swap(existing.value);
  if (next === existing.value) return;
  const saved = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}/properties/${existing.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value: next, version: { number: (existing.version?.number ?? 0) + 1 } }) });
  if (!saved.ok) throw new Error(`Confluence ${saved.status}`);
}

// The digest posts first; the backfill runs after it on what time is left, so a long backfill never stops the post.
export async function morningDigest(event, context) {
  if (licenceEnded(context, event?.context)) return { posted: false, reason: 'licence inactive' }; // undocumented for scheduled triggers: checked if present
  try { await checkDesigns(); } catch (e) { console.warn(`design check: ${e.message}`); }
  try { return await postDigest(); } finally {
    try { await backfillAnchored(); } catch (e) { console.warn(`floraAnchored backfill: ${e.message}`); }
  }
}
async function postDigest() {
  const projects = await savedTeamProjects();
  if (!projects.length) return { posted: false, reason: 'no saved team projects' };
  const { rows, roots, error } = await stuckReport(projects, { client: api.asApp(), publicOnly: true });
  if (error) return { posted: false, reason: error };
  const now = new Date();
  const hash = sha256(digestSignature(rows, roots));
  const last = (await kvs.get(DIGEST_LAST)) ?? null;
  const changed = last?.hash !== hash;
  const remember = () => (changed ? kvs.set(DIGEST_LAST, { hash, changedAt: now.toISOString() }) : null);
  const monday = now.getUTCDay() === 1;
  const text = digestText({ rows, roots, header: changed ? 'Stuck this morning' : `Monday recap · nothing changed since ${dayName(last.changedAt)}` });
  if (!text) { await remember(); return { posted: false, reason: 'nothing stuck' }; } // nothing to say, but the next stuck set is news
  if (!changed && !monday) return { posted: false, reason: 'nothing changed' };
  try { await kvs.set(`digest:${now.toISOString().slice(0, 10)}`, { at: now.toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS' }); } catch { return { posted: false, reason: 'already posted today' }; }
  const home = await homeUrl();
  const out = await notify(home ? `${text}\n<${home}|Open My focus>` : text);
  if (!Object.values(out).some(Boolean)) return { posted: false, reason: 'webhook post failed · retried tomorrow' }; // the old signature stays
  await remember();
  return { posted: true };
}

// My focus: the Next, Open and Blocked items on issues you are assigned or reported, and what changed under them.
// Still nothing inferred: each item is a state a person wrote; the page only gathers them.
// Profiled at about ten waves of Jira calls, then five. Now the searches start at once (they use currentUser() in JQL),
// the decisions-elsewhere search starts as soon as your issues are known, and a Blocked comment's keys are read as soon
// as its issue is. `first` reads only the first FIRST_ROWS issues so the page paints, then the page asks for the rest.
const FOCUS_READS = 10; // comment reads in flight at once
const FIRST_ROWS = 8;
resolver.define('myFocus', async ({ payload, context }) => {
  const first = Boolean(payload?.first);
  const cap = first ? FIRST_ROWS : Infinity;
  const who = currentUser();
  const read = commentReader(FOCUS_READS);
  const briefs = briefCache();
  const loaded = [];
  let commentsRead;
  const loadedReady = new Promise((resolve) => { commentsRead = resolve; });
  const searched = searchMine();
  const sourcesP = searched.then(({ issues }) => touchSources(issues.slice(0, Math.min(cap, 40)).map((i) => i.key), read, first ? 5 : 20));
  const reviewsP = Promise.all([who, reviewerFields()]).then(([me, fields]) => reviewsFor(me, fields));
  const changedP = Promise.all([who, loadedReady]).then(([me]) => Promise.all([changedUnderYou(me, loaded, read, sourcesP), []])); // listing copy: no graph scopes, so no linked-PR rows
  for (const early of [reviewsP, changedP, sourcesP]) early.catch(() => {}); // still awaited below; this only stops an early failure counting as unhandled
  const [me, { rows: across, error: acrossError, unreadKeys = [] }, waiting] = await Promise.all([who, acrossMyIssues(read, loaded, commentsRead, { searched, cap, briefs }), waitingRows(who, read, cap)]);
  const [[changed, prs], reviews] = await Promise.all([changedP, reviewsP]);
  if (prs.length) reviews.rows = [...prs, ...reviews.rows].slice(0, 5);
  return { me, across, acrossError, waiting: waiting.rows, waitingError: waiting.error, changed, reviews, pending: new Set([...unreadKeys, ...(waiting.unreadKeys ?? [])]).size }; // an issue both yours and watched counts once
});

// Changed under you: what moved under the person's open issues since they last answered. Each item carries its
// evidence and the one action that clears it; a person decides every time. Plain rules, no inference:
// a decision elsewhere that touches your issue, an anchor named by a later comment, an unanswered page change,
// and an Incident or Bug whose Next has gone quiet for FOLLOWUP_DAYS.
const FOLLOWUP_DAYS = 14;
// The site's Reviewer and Approver user fields, read once per call; a site without them simply has none.
async function reviewerFields(client = api.asUser()) {
  const res = await client.requestJira(route`/rest/api/3/field`);
  return res.ok ? (await res.json()).filter((f) => /^(reviewers?|approvers?|code reviewers?)$/i.test(f.name ?? '') && /^(user|array)$/.test(f.schema?.type ?? '') && f.schema?.custom) : [];
}
const reviewersOn = (fields, issueFields) => fields.flatMap((field) => [].concat(issueFields?.[field.id] ?? [])).filter((u) => u?.accountId);
// Waiting on your review: open issues that name you in a Reviewer or Approver field. Only on a site with no such field
// does an assigned issue in review count, and never one you reported (reviewRow). Dated from the review, not `updated`.
async function reviewsFor(me, fields) {
  const named = fields.map((f) => `cf[${f.schema.customId}] = currentUser()`);
  const who = named.length ? named.join(' OR ') : 'assignee = currentUser() AND reporter != currentUser()';
  const jql = `(${who}) AND statusCategory != Done ORDER BY updated ASC`;
  const { issues, error } = await searchAll(jql, `summary,status,reporter,assignee,created,${fields.map((f) => f.id).join(',') || 'summary'}`, { cap: 50, expand: 'changelog' });
  if (error) return { rows: [], error: `${error} searching your reviews` };
  const rows = issues.map((issue) => reviewRow(issue, fields, me.accountId)).filter(Boolean).sort((a, b) => Date.parse(a.since ?? '') - Date.parse(b.since ?? ''));
  return { rows: rows.slice(0, 5), more: Math.max(0, rows.length - 5) };
}
const clearedKey = (accountId) => `changedCleared:${accountId}`;
// Today as YYYY-MM-DD in the person's Jira time zone, so a page dated today east of UTC reads as published, not upcoming.
const dayIn = (timeZone, at = new Date()) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at); } catch { return at.toISOString().slice(0, 10); } // an unknown zone falls back to UTC
};
async function changedUnderYou(me, loaded, read, sourcesP = Promise.resolve([])) {
  const items = [];
  const today = dayIn(me.timeZone);
  const mine = new Map(loaded.map((l) => [l.issue.key, l]));
  for (const { issue, overlay, comments } of loaded) {
    const s = statesOf(comments, overlay, issue.key);
    for (const d of s.decided) {
      for (const hit of anchorHits(d, overlay.anchors?.[d.id]?.items ?? [], comments, overlay.stillHolds?.[d.id])) {
        const mentioned = ownerMentions(decisionLine(d.text), comments);
        items.push({ id: `anchor:${issue.key}:${d.id}:${hit.commentId}`, kind: 'anchor', key: issue.key, decision: `${issue.key}:${d.id}`, text: decisionLine(d.text), evidence: anchorEvidence(hit), url: hit.pr?.url ?? null, at: hit.at, clear: { action: 'stillHolds', issueKey: issue.key, decidedId: d.id, upTo: hit.at }, ...(mentioned ? { mention: { who: overlay.owners?.[d.id]?.name ?? d.author, ...mentioned } } : {}) });
      }
    }
    for (const f of latestPageFlags(currentPolicyFlags(issue.properties?.[POLICY_FLAGS]?.flags ?? []))) {
      if (f.confirmedBy || f.changedBy) continue;
      items.push({ id: `page:${issue.key}:${f.pageId}:${f.version}`, kind: 'page', key: issue.key, text: pageChangeText(f, today), evidence: `${f.mergedBy ?? f.by ?? 'Policy Approvals'} · ${f.effectiveDate ? `effective ${dayMonthYear(f.effectiveDate)}` : 'published'}`, url: null, at: f.at, clear: { action: 'policyComplies', issueKey: issue.key, pageId: f.pageId, version: f.version } });
    }
    const type = issue.fields?.issuetype?.name ?? '';
    const incident = linksOf(issue).find((l) => /^incident$/i.test(l.type ?? ''));
    const quiet = quietFollowup({ type, linkedIncident: Boolean(incident), next: s.next, comments, days: FOLLOWUP_DAYS });
    if (quiet) {
      items.push({ id: `followup:${issue.key}:${s.next.id}`, kind: 'followup', key: issue.key, text: firstLine(s.next.text), evidence: `${incident ? `Follow-up from ${incident.key}` : type} · no word from a person for ${quiet.quietDays} days`, url: null, at: s.next.created, clear: { action: 'dismiss' } });
    }
  }
  // Decisions on other issues that name one of yours as affected: found through the flora-states index (touchSources).
  const anchorsElsewhere = projectAnchorItems(loaded, read); // runs beside the touches search, not after it
  anchorsElsewhere.catch(() => {}); // awaited below; stops a failure before then counting as unhandled
  for (const { source, overlay, s } of await sourcesP) {
    for (const d of s.decided) for (const key of overlay.touches?.[d.id]?.keys ?? []) {
      const dependent = mine.get(key);
      if (!dependent) continue;
      if (!needsReview(d, { answers: answersOf(dependent.comments, dependent.overlay) }, overlay.reviews?.[key], source.key)) continue;
      items.push({ id: `review:${source.key}:${d.id}:${key}`, kind: 'review', key, decision: `${source.key}:${d.id}`, text: `${source.key} decided: ${decisionLine(d.text)}`, evidence: `${d.author} · ${dayMonthYear(d.created)}`, url: null, at: d.created, clear: { action: 'review', issueKey: source.key, dependentKey: key, sourceId: d.id } });
    }
  }
  items.push(...(await anchorsElsewhere), ...(await designItems(loaded.map((l) => l.issue.key))));
  const cleared = (await kvs.get(clearedKey(me.accountId))) ?? {};
  const projects = [...new Set(loaded.map((l) => l.issue.key.split('-')[0]))].slice(0, 8);
  const scans = (await Promise.all(projects.map(async (project) => ({ project, ...((await kvs.get(scanKey(project))) ?? {}) })))).filter((s) => s.checked);
  return { items, cleared, scans };
}
// The issues whose decisions name one of `keys` as affected (floraTouches), each read once, with its states.
async function touchSources(keys, read, cap) {
  if (!keys.length) return [];
  const jql = `${keys.map((k) => `floraTouches = "${k}"`).join(' OR ')} ORDER BY updated DESC`;
  const { issues } = withNewestSampleOnly(await searchAll(jql, 'summary', { cap }));
  const found = await Promise.all(issues.slice(0, cap).map(async (source) => {
    try { const overlay = overlayOf(source); return { source, overlay, s: statesOf(await read(source.key), overlay, source.key) }; } catch { return null; } // a source we cannot read is skipped
  }));
  return found.filter(Boolean);
}
// Every anchor any decision on an issue watches. A comment on an issue that watches the same anchor itself is that
// issue's evidence only: one comment on one copy of a thread must not raise every other copy.
const anchorsWatchedOn = (overlay) => new Set(Object.values(overlay.anchors ?? {}).flatMap((a) => a?.items ?? []));
// Anchors watched across each project: one JQL per project finds issues whose comments may name an anchor, then the
// same whole-token rule decides. The JQL term is the anchor's longest plain token; Jira's text search only narrows.
const anchorTerm = (anchor) => anchor.split('*')[0].split(/[^A-Za-z0-9_]+/).sort((a, b) => b.length - a.length)[0] ?? '';
async function projectAnchorItems(loaded, read) {
  return (await projectAnchorFinds(loaded, read)).map(({ w, hit }) => {
    const mentioned = ownerMentions(decisionLine(w.d.text), w.comments); // the alert lands on the decision's own issue
    return { id: `anchor:${w.issue.key}:${w.d.id}:${hit.key}:${hit.commentId}`, kind: 'anchor', key: w.issue.key, decision: `${w.issue.key}:${w.d.id}`, text: decisionLine(w.d.text), evidence: `${hit.key} · ${anchorEvidence(hit)}`, url: hit.pr?.url ?? null, at: hit.at, clear: { action: 'stillHolds', issueKey: w.issue.key, decidedId: w.d.id, upTo: hit.at }, ...(mentioned ? { mention: { who: w.owner, ...mentioned } } : {}) };
  });
}
async function projectAnchorFinds(loaded, read) {
  const watched = loaded.flatMap(({ issue, overlay, comments }) => statesOf(comments, overlay, issue.key).decided
    .map((d) => ({ issue, comments, owner: overlay.owners?.[d.id]?.name ?? d.author, d: { ...d, issueKey: issue.key }, anchors: overlay.anchors?.[d.id]?.items ?? [], holds: overlay.stillHolds?.[d.id] }))
    .filter((w) => w.anchors.length));
  const byProject = new Map();
  for (const w of watched) { const p = w.issue.key.split('-')[0]; byProject.set(p, [...(byProject.get(p) ?? []), w]); }
  const finds = [];
  await Promise.all([...byProject.entries()].slice(0, 4).map(async ([project, list]) => {
    const terms = [...new Set(list.flatMap((w) => w.anchors.map(anchorTerm)).filter((t) => t.length >= 3))].slice(0, 10);
    if (!terms.length) return;
    const since = list.map((w) => w.d.created).sort()[0].slice(0, 10);
    const jql = `project = "${project}" AND updated >= "${since}" AND (${terms.map((t) => `comment ~ "${t}"`).join(' OR ')}) ORDER BY updated DESC`;
    const { issues } = await searchAll(jql, 'summary', { cap: 20, properties: PROPERTY });
    const others = (await Promise.all(issues.map(async (i) => { try { return { key: i.key, ownAnchors: anchorsWatchedOn(overlayOf(i)), comments: await read(i.key) }; } catch { return null; } }))).filter(Boolean);
    for (const w of list) {
      const othersWithoutOwnWatch = others.filter((o) => !w.anchors.some((a) => o.ownAnchors.has(a))); // that issue's own decision answers for it
      for (const hit of projectAnchorHits(w.d, w.anchors, othersWithoutOwnWatch, w.holds)) finds.push({ w, hit });
    }
  }));
  return finds;
}
// The panel's half of the same rule: this issue's decisions, each with the later hits on other issues, so the panel shows
// the hit My focus shows and its Still holds covers it.
resolver.define('anchorsElsewhere', async ({ payload }) => {
  const { issueKey } = payload;
  const [comments, overlay] = await Promise.all([readComments(issueKey), readOverlay(issueKey)]);
  const hits = {};
  for (const { w, hit } of await projectAnchorFinds([{ issue: { key: issueKey }, overlay, comments }], commentReader())) (hits[w.d.id] ??= []).push(hit);
  return { hits };
});
// One click from My focus: a follow-up dropped, or any item put away for this person only. A grouped row sends all its
// items in one call; the lock keeps two tabs' clears from overwriting each other.
const CLEARED_CAP = 500; // newest clears kept; an older one's row can show again if it still applies
const CLEARED_BYTES = 200 * 1024; // under app storage's 240 KiB value limit
function keepNewestClears(cleared) {
  const newestFirst = Object.entries(cleared).sort(([, a], [, b]) => String(b.at).localeCompare(String(a.at))).slice(0, CLEARED_CAP);
  while (newestFirst.length && new TextEncoder().encode(JSON.stringify(Object.fromEntries(newestFirst))).length > CLEARED_BYTES) newestFirst.pop();
  return Object.fromEntries(newestFirst);
}
resolver.define('clearChanged', async ({ payload }) => {
  const entries = (payload.entries ?? [payload]).map((e) => ({ id: String(e?.id ?? ''), reason: String(e?.reason ?? '').trim() }));
  if (!entries.length || entries.some((e) => !e.reason)) return { error: 'Say why, in one line' };
  if (entries.some((e) => !e.id)) return { error: 'Nothing to clear' };
  const me = await currentUser();
  await rememberPerson(me);
  const at = new Date().toISOString();
  try {
    return await withLock(`${clearedKey(me.accountId)}:lock`, 'your cleared items', async () => {
      const cleared = (await kvs.get(clearedKey(me.accountId))) ?? {};
      for (const e of entries) cleared[e.id] = { at, reason: e.reason.slice(0, 200) };
      const kept = keepNewestClears(cleared);
      await kvs.set(clearedKey(me.accountId), kept);
      return { cleared: kept };
    });
  } catch (e) {
    if (e instanceof OverlayBusy) return { error: e.message };
    throw e;
  }
});
// Price test for alerts across all projects: one answer per person per side, keyed by account id only, never sent out.
const PRICE_ANSWERS = ['yes', 'no'];
const priceAnswerKey = (answer, accountId) => `priceInterest:${answer}:${accountId}`;
async function countPriceAnswers(answer) {
  let count = 0, cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(`priceInterest:${answer}:`)).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    count += page.results?.length ?? 0;
    cursor = page.nextCursor;
  } while (cursor);
  return count;
}
// Counted from the per-person keys, so two first clicks at once can't lose one.
const priceInterestTotals = async () => {
  const [interested, notInterested] = await Promise.all(PRICE_ANSWERS.map(countPriceAnswers));
  return { interested, notInterested };
};
// Shown only on a site with more than one project this person can see; a failed check shows it anyway.
resolver.define('priceOffer', async () => {
  const me = await currentUser();
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=2`);
  const page = res.ok ? await res.json() : null;
  const show = !page || (page.total ?? page.values?.length ?? 0) > 1;
  const [yes, no] = await Promise.all(PRICE_ANSWERS.map((answer) => kvs.get(priceAnswerKey(answer, me.accountId))));
  return { show, answer: yes ? 'yes' : no ? 'no' : null };
});
resolver.define('priceInterest', async ({ payload }) => {
  const answer = payload?.answer;
  if (!PRICE_ANSWERS.includes(answer)) return { error: 'Answer is yes or no' };
  const me = await currentUser();
  await rememberPerson(me);
  try { await kvs.set(priceAnswerKey(answer, me.accountId), { at: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS' }); } catch { /* answered before: the first click stands */ }
  return { answer };
});

// Still holds: the owner looked at what touched an anchor and the decision stands; evidence up to this date clears.
resolver.define('stillHolds', async ({ payload }) => {
  const { issueKey, decidedId, upTo, reason = '', evidence = '', url = null } = payload;
  const me = await currentUser();
  // Each answer keeps the ones before it and what it answered, so the decision card can show its trail.
  const overlay = await editOverlay(issueKey, (o) => {
    const { history = [], ...before } = o.stillHolds[decidedId] ?? {};
    const earlier = before.at ? [...history, before].slice(-9) : history;
    o.stillHolds[decidedId] = { upTo, by: me.displayName, at: new Date().toISOString(), reason: reason.trim(), evidence: String(evidence).slice(0, 120), url: /^https:\/\//.test(url ?? '') ? url : null, history: earlier };
  }, { people: [me] });
  return { overlay };
});
// Anchors a person names on a Decided: paths, config keys, flags, endpoints. Plain text, matched exactly or by * glob.
resolver.define('anchors', async ({ payload }) => {
  const { issueKey, decidedId, items = [] } = payload;
  const me = await currentUser();
  const clean = [...new Set(items.map((a) => String(a).trim()).filter(Boolean))].slice(0, 10);
  const at = new Date().toISOString();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    remember(o, pending, decidedId, 'Anchors', o.anchors[decidedId]?.items ?? [], clean, me.displayName, at);
    if (clean.length) o.anchors[decidedId] = { items: clean, by: me.displayName, at };
    else delete o.anchors[decidedId];
    return pending;
  }, { people: [me] });
  await refreshIndex(issueKey, await readComments(issueKey), overlay); // floraAnchored: the anchor check finds it
  return { overlay };
});
// Superseded by: this Decided is replaced by another, on this issue or another one. The old one leaves every list.
resolver.define('supersede', async ({ payload }) => {
  const { issueKey, decidedId, byKey, byCommentId = null } = payload;
  if (byKey && !/^[A-Z][A-Z0-9_]{1,9}-\d{1,6}$/.test(byKey)) return { error: 'Use an issue key, like PAY-520' };
  const me = await currentUser();
  const at = new Date().toISOString();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    remember(o, pending, decidedId, 'Superseded', o.supersededBy[decidedId]?.key, byKey || null, me.displayName, at);
    if (byKey) o.supersededBy[decidedId] = { key: byKey, commentId: byCommentId, by: me.displayName, at };
    else delete o.supersededBy[decidedId];
    return pending;
  }, { people: [me] });
  await refreshIndex(issueKey, await readComments(issueKey), overlay);
  return { overlay };
});
// The replacing decision keeps the old one's anchors, owner and affects, so what just broke it stays watched.
function inheritWatch(o, pending, replacedId, newCommentId, by, at) {
  const anchors = o.anchors[replacedId], owner = o.owners[replacedId], touches = o.touches[replacedId];
  if (anchors?.items?.length) { remember(o, pending, newCommentId, 'Anchors', [], anchors.items, by, at); o.anchors[newCommentId] = { items: [...anchors.items], by, at }; }
  if (owner) { remember(o, pending, newCommentId, 'Owner', null, owner.name, by, at); o.owners[newCommentId] = { ...owner, by, at }; }
  if (touches) {
    const label = (t) => [...(t.keys ?? []), ...(t.pages ?? []).map((p) => p.title)];
    remember(o, pending, newCommentId, 'Affects', [], label(touches), by, at);
    o.touches[newCommentId] = { keys: [...(touches.keys ?? [])], pages: [...(touches.pages ?? [])], by, at };
  }
}
// "**Decided:** new", then "Replaces: old · after <change> <link>" as its own paragraph, so Jira readers see the link.
function replacingDecisionBody(decision, replacedLine, evidence, url) {
  const doc = commentBody(`**Decided:** ${decision}`);
  const replaces = [{ type: 'text', text: replacesLead(replacedLine, evidence, url) }];
  if (url) replaces.push({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] });
  doc.content.push({ type: 'paragraph', content: replaces });
  return doc;
}
// Doesn't hold: posts what was decided instead, then marks the old decision replaced by it. One call, so the two can't drift.
resolver.define('replaceDecision', async ({ payload }) => {
  const { issueKey, decidedId, text = '', evidence = '', url = null, upTo = null } = payload;
  const decision = decisionInstead(text);
  if (!decision) return { error: NO_DECISION_INSTEAD };
  const me = await currentUser();
  const changeUrl = /^https:\/\//.test(url ?? '') ? url : null;
  const changeEvidence = String(evidence).slice(0, 120);
  const read = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${decidedId}`);
  const replaced = read.ok ? await read.json() : null;
  const visibility = replaced?.visibility ?? null; // the new decision keeps the old one's audience
  const replacedLine = !replaced ? '' : visibility ? RESTRICTED_DECISION : decisionLine(ownState(adfToMarkdown(replaced.body)).text);
  const body = replacingDecisionBody(decision, replacedLine, changeEvidence, changeUrl);
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body, ...withVisibility(visibility) }) });
  if (!res.ok) return { error: `Jira ${res.status} posting the new decision · nothing changed` };
  const newCommentId = String((await res.json()).id);
  const at = new Date().toISOString();
  try {
    const overlay = await editOverlay(issueKey, (o) => {
      const pending = [];
      remember(o, pending, decidedId, 'Superseded', o.supersededBy[decidedId]?.key, issueKey, me.displayName, at);
      o.supersededBy[decidedId] = { key: issueKey, commentId: newCommentId, by: me.displayName, at, doesntHold: { evidence: changeEvidence, url: changeUrl, upTo } };
      inheritWatch(o, pending, decidedId, newCommentId, me.displayName, at);
      return pending;
    }, { people: [me] });
    await refreshIndex(issueKey, await readComments(issueKey), overlay);
    return { overlay };
  } catch {
    return { error: 'Posted the new decision, but couldn\'t mark the old one replaced · use Add → superseded by on it' };
  }
});

// Mark as…: writes the bold label into the caller's own comment, so the state lives in Jira and survives uninstall.
resolver.define('markOwn', async ({ payload }) => {
  const { issueKey, commentId, label, reason, notTaken } = payload;
  const me = await currentUser();
  const existing = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  if (!existing.ok) return { error: `Jira ${existing.status} reading the comment` };
  const comment = await existing.json();
  if (comment.author?.accountId !== me.accountId) return { error: 'Not your comment · use Tag as' };
  // A blank label removes the mark, leaving the comment as it was written.
  if (!label) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: unlabelParagraph(comment.body), ...withVisibility(comment.visibility) }) });
    return res.ok ? { ok: true } : { error: `Jira ${res.status} updating the comment` };
  }
  const body = labelParagraph(label, comment.body);
  // A Decided can carry its why and what was ruled out, as a second paragraph in the same conventions the panel reads.
  const clause = (name, value) => (value?.trim() ? `${name}: ${value.trim().replace(/\.$/, '')}.` : '');
  const extra = [clause('Because', reason), clause('Not taken', notTaken)].filter(Boolean).join(' ');
  if (extra) body.content.push({ type: 'paragraph', content: [{ type: 'text', text: extra }] });
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body, ...withVisibility(comment.visibility) }),
  });
  if (!res.ok) return { error: `Jira ${res.status} updating the comment` };
  const marked = firstLine(adfToMarkdown(body)); // starts "<label>: …", the label just written
  const words = label === 'Decided' ? decisionLine(marked) : marked.startsWith(`${label}:`) ? marked.slice(label.length + 1).trim() : marked;
  if (await narrowAudience(comment, issueKey)) return { ok: true }; // restricted comment or secured issue: its words stay out of Slack
  await notify(`${await slackIssue(issueKey)} · ${label}: ${words} · by ${me.displayName}`);
  return { ok: true };
});

// Tag as…: a reviewer's overlay on someone else's comment, kept by the app with who tagged it and when.
// Also Mark as on your own comment, by default: the state lives here and the comment text stays as written.
resolver.define('tag', async ({ payload }) => {
  const { issueKey, commentId, label, reason, notTaken } = payload;
  const me = await currentUser();
  const at = new Date().toISOString();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    remember(o, pending, commentId, 'Tag', o.tags[commentId]?.label, label || null, me.displayName, at);
    if (label) o.tags[commentId] = { label, by: me.displayName, at, ...(reason?.trim() ? { reason: reason.trim() } : {}), ...(notTaken?.trim() ? { notTaken: notTaken.trim() } : {}) };
    else delete o.tags[commentId];
    return pending;
  }, { people: [me] });
  await refreshIndex(issueKey, await readComments(issueKey), overlay);
  return { overlay };
});

// The decision register: every Decided on open or closed issues in the person's projects, newest issues first.
// Read from the index property and the typed label, so decisions marked before the index existed are found too.
resolver.define('decisionRegister', async ({ payload }) => {
  const me = await currentUser();
  let projects;
  try { projects = await projectsFor(me, payload?.projects); } catch (e) { return { projects: [], rows: [], error: e.message }; }
  if (!projects.length) return { projects, rows: [] };
  const jql = `project in (${projects.join(',')}) AND (floraDecided > 0 OR comment ~ "\\"Decided:\\"") ORDER BY updated DESC`;
  const { issues, error, more } = withNewestSampleOnly(await searchAll(jql, 'summary,project,issuetype', { cap: 200 }));
  if (error) return { projects, rows: [], error: `${error} searching ${projects.join(', ')}` };
  const read = commentReader();
  const run = limiter();
  const chains = [];
  const unread = []; // an issue whose comments or ledger didn't read is named, so the export never looks complete without it
  const perIssue = await Promise.all(issues.map(async (issue) => {
    try {
      const overlay = overlayOf(issue);
      // The full edit history comes from the ledger in app storage; the mirror on the issue fills in older edits.
      const { records, chain } = await run(() => ledgerState(issue.key));
      chains.push({ key: issue.key, ...chain });
      const historyOf = (id) => { const kept = records.filter((r) => r.commentId === id); return kept.length ? kept : overlay.history?.[id] ?? []; };
      return statesOf(await read(issue.key), overlay, issue.key).decided.map((d) => ({
        key: issue.key, issueType: issue.fields?.issuetype?.name ?? '', summary: issue.fields?.summary ?? '', project: issue.fields?.project?.key ?? '', text: decisionLine(d.text), who: recorderOf(d, overlay), recordedBy: d.taggedBy ?? recorderOf(d, overlay), at: d.created,
        history: historyOf(d.id).map(historyLine).join('; '), edits: records.filter((r) => r.commentId === d.id).length,
        because: clauseOf(d.text, 'because'), notTaken: clauseOf(d.text, 'not taken'), specSaid: clauseOf(d.text, 'spec said'), settles: d.settles ? firstLine(d.settles.text) : '', source: overlay.sources?.[d.id]?.url ?? '',
      }));
    } catch { unread.push(issue.key); return []; }
  }));
  const broken = chains.find((c) => !c.ok);
  const chain = { ok: !broken, records: chains.reduce((n, c) => n + c.records, 0), brokenAt: broken ? { key: broken.key, index: broken.brokenAt } : null };
  return { projects, rows: perIssue.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), more, chain, ...unreadError(unread) };
});

// Explicit pick: this Decided settles that Open question.
resolver.define('settle', async ({ payload }) => {
  const { issueKey, decidedId, openId } = payload;
  const me = await currentUser();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    remember(o, pending, decidedId, 'Answers', o.settles[decidedId], openId || null, me.displayName, new Date().toISOString());
    if (openId) o.settles[decidedId] = openId;
    else delete o.settles[decidedId];
    return pending;
  }, { people: [me] });
  await refreshIndex(issueKey, await readComments(issueKey), overlay); // the glance's open count follows the link
  return { overlay };
});
// Not this: the likely answer offered for an open question is not its answer, so the question counts as open again.
resolver.define('notAnswer', async ({ payload }) => {
  const { issueKey, openId, candidateId } = payload;
  const me = await currentUser();
  const at = new Date().toISOString();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    o.notAnswers ??= {};
    remember(o, pending, openId, 'Not the answer', o.notAnswers[openId]?.id, candidateId || null, me.displayName, at);
    if (candidateId) o.notAnswers[openId] = { id: candidateId, by: me.displayName, at };
    else delete o.notAnswers[openId];
    return pending;
  }, { people: [me] });
  await refreshIndex(issueKey, await readComments(issueKey), overlay);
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
  // Linked issues come back without assignee or update time on the link itself; one more read fills them in, with who
  // must act (the reviewer while in review, as the team view says) and since when it has been in its status.
  const [me, reviewFieldList] = await Promise.all([currentUser(), reviewerFields()]);
  await Promise.all([...found.values()].filter((i) => i.link).map(async (issue) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issue.key}?fields=${['assignee', 'updated', 'status', 'created', ...reviewFieldList.map((f) => f.id)].join(',')}&expand=changelog`);
    if (!res.ok) return;
    const { fields = {}, changelog } = await res.json();
    const holder = holderOf({ status: fields.status?.name ?? issue.status, assignee: fields.assignee, reviewers: reviewersOn(reviewFieldList, fields), meId: me.accountId });
    Object.assign(issue, { owner: fields.assignee?.displayName ?? null, ownerId: fields.assignee?.accountId ?? null, updated: fields.updated ?? null, holder: holder.name, holderRole: holder.role, statusSince: statusSince(changelog?.histories, fields.status?.name ?? issue.status) ?? fields.created ?? null });
  }));
  // Each touched issue's own Decided and Done, read five at a time: one that names a decision answers it.
  const overlay = await readOverlay(issueKey);
  const touched = new Set(Object.values(overlay.touches ?? {}).flatMap((t) => t.keys ?? []));
  const read = commentReader();
  await Promise.all([...found.values()].filter((i) => touched.has(i.key)).map(async (issue) => {
    try { issue.answers = answersOf(await read(issue.key), await readOverlay(issue.key)); } catch { issue.answers = []; }
  }));
  // Pages linked from the issue (Confluence pages, runbooks): the remote link is the evidence; no page is read.
  const pages = [];
  const remote = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
  if (remote.ok) for (const r of await remote.json()) if (r.object?.url) pages.push({ id: confluencePageId(r.object.url), title: r.object.title ?? r.object.url, url: r.object.url, app: r.application?.name ?? null, relationship: r.relationship ?? null });
  return { issues: [...found.values()], pages };
});

// Decision owner: who owns the decision, set explicitly, apart from who typed the comment that records it.
resolver.define('own', async ({ payload }) => {
  const { issueKey, commentId, ownerId, ownerName } = payload;
  const me = await currentUser();
  const at = new Date().toISOString();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    remember(o, pending, commentId, 'Owner', o.owners[commentId]?.name, ownerId ? ownerName : null, me.displayName, at);
    if (ownerId) o.owners[commentId] = { accountId: ownerId, name: ownerName, by: me.displayName, at };
    else delete o.owners[commentId];
    return pending;
  }, { people: [me, { accountId: ownerId, name: ownerName }] });
  return { overlay };
});

// Touches: the decision's explicit pick of the affected issues it changes. Staleness is judged per decision from this pick.
// A Confluence page id from a remote-link URL, when the link is a Confluence page on this site; null otherwise.
const confluencePageId = (url) => { const m = /\/pages\/(\d+)|[?&]pageId=(\d+)/.exec(url ?? ''); return m ? (m[1] ?? m[2]) : null; };

resolver.define('touch', async ({ payload }) => {
  const { issueKey, decidedId, keys = [], pages = [] } = payload;
  const me = await currentUser();
  const at = new Date().toISOString();
  const label = (t) => [...(t?.keys ?? []), ...(t?.pages ?? []).map((p) => p.title)];
  let before = new Set();
  const overlay = await editOverlay(issueKey, (o) => {
    before = new Set((o.touches[decidedId]?.pages ?? []).map((p) => p.id));
    const pending = [];
    remember(o, pending, decidedId, 'Affects', label(o.touches[decidedId]), label({ keys, pages }), me.displayName, at);
    if (keys.length || pages.length) o.touches[decidedId] = { keys: [...new Set(keys)], pages, by: me.displayName, at };
    else delete o.touches[decidedId];
    return pending;
  }, { people: [me] });
  // A newly picked Confluence page is told once: a footer comment naming the decision, and a page property the
  // Policy review board reads. Nothing on the page is changed.
  const told = [];
  for (const page of pages) if (page.id && !before.has(page.id)) told.push(await tellPage(page, issueKey, decidedId, me, at));
  return told.includes(RESTRICTED) ? { overlay, note: 'Saved · the page was not told, since only some people can see this decision' } : { overlay };
});

const DECISIONS_PROPERTY = 'petal-decisions';
const RESTRICTED = 'restricted';
// Returns RESTRICTED when the decision is in a restricted comment or on a secured issue: page readers may not see it.
async function tellPage(page, issueKey, decidedId, me, at) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${decidedId}`);
    if (!res.ok) return null;
    const comment = await res.json();
    if (await narrowAudience(comment, issueKey)) return RESTRICTED;
    const text = decisionLine(adfToMarkdown(comment.body)).slice(0, 300);
    const base = await siteUrl();
    const value = `<p><a href="${base}/browse/${issueKey}">${issueKey}</a> decided: “${escapeXml(text)}” · ${escapeXml(me.displayName)}. Does this page change?</p>`;
    await api.asUser().requestConfluence(route`/wiki/api/v2/footer-comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pageId: page.id, body: { representation: 'storage', value } }) });
    await rememberPerson(me, { pageId: page.id });
    await writePageProperty(page.id, DECISIONS_PROPERTY, (current) => ({ decisions: [...(current?.decisions ?? []), { issueKey, commentId: decidedId, text, by: me.displayName, at }] }));
  } catch { /* the pick is saved; telling the page is best effort */ }
  return null;
}
const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
async function writePageProperty(pageId, key, mutate) {
  const list = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/properties?key=${key}`);
  const existing = list.ok ? ((await list.json()).results ?? [])[0] : null;
  const body = { key, value: mutate(existing?.value) };
  return existing
    ? api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/properties/${existing.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, version: { number: (existing.version?.number ?? 0) + 1 } }) })
    : api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/properties`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

// Source: where a decision was made when that was not this thread (a Slack link, a meeting note), as a URL someone pasted.
resolver.define('source', async ({ payload }) => {
  const { issueKey, commentId, url } = payload;
  const me = await currentUser();
  if (url && !/^https?:\/\//i.test(url)) return { error: 'Paste a link (https://…)' };
  const at = new Date().toISOString();
  const overlay = await editOverlay(issueKey, (o) => {
    const pending = [];
    remember(o, pending, commentId, 'Source', o.sources[commentId]?.url, url || null, me.displayName, at);
    if (url) o.sources[commentId] = { url, by: me.displayName, at };
    else delete o.sources[commentId];
    return pending;
  }, { people: [me] });
  return { overlay };
});

// Confirmed unaffected: the reviewer's click, stored with who, when, which decision it answers, and their reason.
resolver.define('review', async ({ payload }) => {
  const { issueKey, dependentKey, sourceId, reason = '' } = payload;
  const me = await currentUser();
  const overlay = await editOverlay(issueKey, (o) => { o.reviews[dependentKey] = { by: me.displayName, at: new Date().toISOString(), sourceId, reason: reason.trim() }; }, { people: [me] });
  const said = reason.trim() && !(await narrowAudience(null, dependentKey)) ? ` · ${reason.trim()}` : ''; // a secured issue's reason stays on it
  await notify(`${await slackIssue(dependentKey)} · ${me.displayName} says it still holds after the decision on ${issueKey}${said}`);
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
  const lead = (message ?? '').trim() || `Does ${dependentKey} change after this decision on ${issueKey}?`;
  const roles = [];
  if (ownerId) roles.push(mention(ownerId), text(' · '));
  roles.push(text('decision by '), mention(decisionOwner?.accountId ?? comment.author.accountId));
  // A restricted decision is pointed to, never quoted: the dependent issue's readers may not be in its role or group.
  const narrow = await narrowAudience(comment, issueKey);
  const pointer = narrow === 'comment' ? `The decision is in a restricted comment on ${issueKey}.` : `The decision is on ${issueKey}, which only some people can see.`;
  const quote = narrow
    ? { type: 'paragraph', content: [text(pointer)] }
    : { type: 'blockquote', content: [{ type: 'paragraph', content: [text(adfToMarkdown(comment.body).replace(/\*\*/g, ''))] }] };
  const body = { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [text(lead)] }, { type: 'paragraph', content: roles }, quote] };
  const asker = await currentUser(); // read before posting: a failure after the post would invite a second, duplicate comment
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${dependentKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
  if (!res.ok) return { error: `Jira ${res.status} commenting on ${dependentKey}` };
  await notify(`${await slackIssue(dependentKey)} · ${asker.displayName} asked if it still holds after the decision on ${issueKey}`);
  return { ok: true };
});

// One click from the panel's empty state: a sample issue with its forty-comment thread, a dependent issue that
// blocks it, and the picks already made (the decision settles the question, touches the dependent, rests on an anchor),
// so the first screen is the hero, a decision with its question, and a Needs review flag, not an empty "Mark as".
// Built in steps: each call stops starting work after SEED_BUDGET_MS, well inside Forge's 25 s, and the panel calls again.
// Each step reads from Jira where the sample stands, so a step that timed out, or a seed cut off before steps existed,
// is finished rather than started again.
const SEED_BUDGET_MS = 12000;
const DEPENDENT_SUMMARY = 'Webhook retries';
const seedKey = (projectKey) => `seed:${projectKey}`; // → { dependent, key, unmarked } while a seed is unfinished
const finishedSampleKey = (projectKey) => `sample:${projectKey}`; // → { key, dependent, unmarked, page } once a seed is done
// The project's finished sample, while its main issue still exists; a deleted sample can be made again.
async function finishedSample(projectKey) {
  const made = await kvs.get(finishedSampleKey(projectKey));
  if (!made?.key) return null;
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${made.key}?fields=summary`);
  if (res.ok) return made;
  await kvs.delete(finishedSampleKey(projectKey));
  return null;
}
const KEYS_SUMMARY = 'Idempotency keys';
const SAMPLE_FAMILY_SUMMARIES = [SAMPLE_SUMMARY, DEPENDENT_SUMMARY, KEYS_SUMMARY, UNMARKED_SUMMARY, PARTNER_SUMMARY];
const SEED_TOTAL = 5 + 2 + samplePartnerThread().length + sampleComments().length + 2 + 1 + sampleUnmarked().length; // issues, link and spec page, partner issue, its link and thread, thread, picks and follow-up, unmarked issue and its thread
// The sample's spec page: it names the sample's issues, so its line counts the decisions the thread posts after it.
// The rollout section says what the thread later decides against (5 retries, own webhook budget, 1%).
const SPEC_TITLE = 'Payout retries spec';
function specPageStorage(key, dependent) {
  const row = (k, summary) => `<li><a href="/browse/${k}">${k}</a> · ${summary}</li>`;
  return '<p>A sample spec created by Flora. The line under the title counts what changed in the Jira work below since this version.</p>'
    + `<h2>Work</h2><ul>${row(key, SAMPLE_SUMMARY)}${row(dependent, DEPENDENT_SUMMARY)}</ul>`
    + '<h2>Rollout</h2><p>Failed payouts retry up to 5 times with backoff.</p><p>Webhook retries keep their own budget.</p><p>Production starts at 1%.</p>';
}
// Space: the one the caller names, else the spaces of pages this person recently changed, the first they can add a page to.
async function createSpecPage(spaceId, key, dependent) {
  const title = `${SPEC_TITLE} (sample ${new Date().toISOString().slice(0, 16).replace('T', ' ')})`; // the minute keeps a second sample's title unique
  const create = (id) => api.asUser().requestConfluence(route`/wiki/api/v2/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spaceId: id, status: 'current', title, body: { representation: 'storage', value: specPageStorage(key, dependent) } }) });
  try {
    let res = spaceId ? await create(spaceId) : null;
    if (!res?.ok) {
      const recent = await api.asUser().requestConfluence(route`/wiki/api/v2/pages?limit=25&sort=-modified-date`);
      const spaceIds = [...new Set((recent.ok ? (await recent.json()).results ?? [] : []).map((pg) => pg.spaceId).filter(Boolean))];
      for (const id of spaceIds) { res = await create(id); if (res.ok) break; }
    }
    if (!res?.ok) return { error: 'No Confluence space you can add pages to, so there is no spec page' };
    const page = await res.json();
    return { id: String(page.id), title, url: page._links?.webui ? `${page._links.base ?? ''}${page._links.webui}` : null };
  } catch (e) { console.warn(`sample spec page: ${e.message}`); return { error: 'Confluence did not answer, so there is no spec page' }; }
}
const plainDoc = (text) => ({ version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
// A sample an earlier seed left half made in the last two days: the newest one, when it has no picks saved or lacks the
// follow-up comment that ends the thread; and the dependent it links to (or, before the link, the issue created just before it).
async function partialSample(projectKey) {
  const { issues } = await searchAll(`project = "${projectKey}" AND summary ~ "\\"${SAMPLE_SUMMARY}\\"" AND created >= -2d ORDER BY created DESC`, 'summary,issuelinks', { cap: 5 });
  const partial = issues.find((i) => i.fields?.summary === SAMPLE_SUMMARY);
  if (!partial) return null;
  const posted = await readComments(partial.key);
  if (partial.properties?.[PROPERTY] && posted.some((c) => isSampleFollowup(c.markdown))) return null; // finished
  const number = Number(partial.key.split('-')[1]);
  const named = async (n, summary) => {
    const key = `${projectKey}-${n}`;
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary`);
    return res.ok && (await res.json()).fields?.summary === summary ? key : null;
  };
  const dependent = linksOf(partial).find((l) => /blocked by/i.test(l.relation ?? '') && l.summary === DEPENDENT_SUMMARY)?.key
    ?? (await named(number - 2, DEPENDENT_SUMMARY)) ?? (await named(number - 1, DEPENDENT_SUMMARY));
  // The key the posted half of the thread already names wins, so one thread never names two keys.
  const keys = posted.map((c) => c.markdown.match(/\*\*Blocked:\*\* on ([A-Z][A-Z0-9_]{1,9}-\d+)/)?.[1]).find(Boolean) ?? (await named(number - 1, KEYS_SUMMARY));
  return { key: partial.key, dependent, keys };
}
// Moves an issue through the workflow's first transition into a Done status; a workflow without one leaves it as it is.
async function moveToDone(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
  const toDone = res.ok ? ((await res.json()).transitions ?? []).find((t) => t.to?.statusCategory?.key === 'done') : null;
  if (toDone) await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transition: { id: toDone.id } }) });
}
// The project's Task type, else its first type that is not a subtask; a project with neither can't hold the sample.
async function sampleIssueType(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading the issue types of ${projectKey}`);
  const types = ((await res.json()).issueTypes ?? []).filter((t) => !t.subtask);
  const type = types.find((t) => /^task$/i.test(t.name ?? '')) ?? types[0];
  if (!type) throw new Error(`${projectKey} has no issue type a sample can use · add one, like Task, and try again`);
  return type;
}
async function seedStep(projectKey, spaceId = null) {
  const started = Date.now();
  const inTime = () => Date.now() - started < SEED_BUDGET_MS;
  const me = await currentUser();
  // Routes are literal templates: Forge refuses a path assembled from a variable that contains a slash.
  const post = async (url, body, what) => {
    const res = await api.asUser().requestJira(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Jira ${res.status} ${what}`);
    return res; // a link comes back 201 with an empty body, so only a create reads it
  };
  let issueType;
  const create = async (summary, description) => {
    issueType ??= await sampleIssueType(projectKey);
    return (await (await post(route`/rest/api/3/issue`, { fields: { project: { key: projectKey }, summary, description, issuetype: { id: issueType.id } } }, `creating “${summary}”`)).json()).key;
  };
  const made = await finishedSample(projectKey);
  if (made) return { ...made, reused: true }; // a second press points to the sample, never a duplicate
  const job = (await kvs.get(seedKey(projectKey))) ?? (await partialSample(projectKey)) ?? {};
  const save = () => kvs.set(seedKey(projectKey), job);
  let done = 0;
  const more = () => ({ more: true, key: job.key ?? null, progress: { done, total: SEED_TOTAL } });
  // The dependent first, so its last update is older than the decision that touches it.
  if (!job.dependent) { job.dependent = await create(DEPENDENT_SUMMARY, plainDoc('Retry webhook deliveries with the same budget as payouts. Created by Flora as sample affected work.')); await save(); }
  done += 1;
  // The thread's earlier blocker, already shipped: a real issue moved to Done, so nothing names a key the site lacks.
  if (!job.keys) { job.keys = await create(KEYS_SUMMARY, plainDoc('Idempotency keys for payout retries. Created by Flora as a sample blocker, already done.')); await moveToDone(job.keys); await save(); }
  done += 1;
  // "Webhook retries" waits on the partner issue, which holds its own decision and Next: a second stuck row whose blocker
  // shows, and a second issue in the register. Linked before the thread, so the dependent is still older than the decision.
  if (!job.partner) { job.partner = await create(PARTNER_SUMMARY, plainDoc('Get the partner to sign off on the retry schedule before retries ship. Created by Flora as a sample blocker.')); await save(); }
  done += 1;
  if (!job.partnerLinked) { await post(route`/rest/api/3/issueLink`, { type: { name: 'Blocks' }, inwardIssue: { key: job.partner }, outwardIssue: { key: job.dependent } }, `linking ${job.dependent} to ${job.partner}`); job.partnerLinked = true; await save(); }
  done += 1;
  const partnerThread = samplePartnerThread();
  const partnerPosted = (await readComments(job.partner)).length;
  done += Math.min(partnerPosted, partnerThread.length);
  for (let i = partnerPosted; i < partnerThread.length; i += 1) {
    if (!inTime()) return more();
    await post(route`/rest/api/3/issue/${job.partner}/comment`, { body: commentBody(partnerThread[i]) }, `adding a comment to ${job.partner}`);
    done += 1;
  }
  if (!job.key) { job.key = await create(SAMPLE_SUMMARY, SAMPLE_DESCRIPTION); await save(); }
  done += 1;
  const { key, dependent, keys } = job;
  const self = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=issuelinks`);
  // Jira reads a Blocks link as 'inward blocks outward': the dependent is inward, so the sample 'is blocked by' it.
  if (!linksOf(self.ok ? await self.json() : {}).some((l) => l.key === dependent)) await post(route`/rest/api/3/issueLink`, { type: { name: 'Blocks' }, inwardIssue: { key: dependent }, outwardIssue: { key } }, `linking ${key} to ${dependent}`);
  done += 1;
  // Before the thread, so the decisions it posts land after the page's first version and count on its line.
  if (!job.page) {
    if (!inTime()) return more();
    job.page = await createSpecPage(spaceId, key, dependent);
    await save();
  }
  done += 1;
  // The thread goes on from the comments already there, in order, so a cut-off seed never repeats one.
  const thread = sampleComments(dependent, keys);
  let comments = await readComments(key);
  done += Math.min(comments.length, thread.length);
  for (let i = comments.length; i < thread.length; i += 1) {
    if (!inTime()) return more();
    // "Mei owns it" becomes "@<installer> owns it": a real mention, so the action is theirs.
    const owns = thread[i].text.includes(`${SAMPLE_NEXT_OWNER} owns it`);
    const tag = owns ? { name: SAMPLE_NEXT_OWNER, accountId: me.accountId, displayName: me.displayName } : null;
    await post(route`/rest/api/3/issue/${key}/comment`, { body: commentBody(thread[i].text, tag) }, `adding a comment to ${key}`);
    done += 1;
  }
  if (!inTime()) return more();
  if (!Object.keys((await readOverlay(key)).anchors ?? {}).length) {
    comments = await readComments(key);
    const idOf = (start) => comments.find((c) => c.markdown.startsWith(start))?.id ?? null;
    const decidedId = comments.find((c) => ownState(c.markdown).state === 'decided')?.id ?? null;
    const at = new Date().toISOString();
    const overlay = { tags: {}, settles: {}, reviews: {}, owners: {}, touches: {}, sources: {} };
    for (const [decided, open] of SAMPLE_ANSWERS) { const d = idOf(decided), o = idOf(open); if (d && o) overlay.settles[d] = o; }
    // The Next @mentions the installer as its owner, so it lands on their My focus in Your list.
    const next = statesOf(comments, overlay).next;
    if (next) overlay.owners[next.id] = { accountId: me.accountId, name: me.displayName, by: me.displayName, at };
    if (decidedId) { overlay.touches[decidedId] = { keys: [dependent], by: me.displayName, at }; overlay.owners[decidedId] = { accountId: me.accountId, name: me.displayName, by: me.displayName, at }; overlay.anchors = { [decidedId]: { items: SAMPLE_ANCHORS, by: me.displayName, at } }; }
    await rememberPerson(me, { issueKey: key });
    await writeOverlay(key, overlay);
    await refreshIndex(key, comments, overlay); // floraTouches finds the decision before anyone opens it
  }
  done += 1;
  // Posted after the anchor is saved, so the comment trigger reads the anchored overlay and the panel shows Anchor changed.
  if (!comments.some((c) => isSampleFollowup(c.markdown))) {
    if (!inTime()) return more();
    // Asks the decision's owner (the installer) by @mention, the way a teammate would.
    await post(route`/rest/api/3/issue/${key}/comment`, { body: commentBody(SAMPLE_FOLLOWUP_TAGGED, { name: '{owner}', accountId: me.accountId, displayName: me.displayName }) }, `adding a comment to ${key}`);
  }
  done += 1;
  // The unmarked thread: plain comments, no labels, no overlay.
  if (!job.unmarked) {
    if (!inTime()) return more();
    job.unmarked = await create(UNMARKED_SUMMARY, plainDoc('A sample thread nobody has marked yet. Created by Flora.'));
    await save();
  }
  done += 1;
  const plainThread = sampleUnmarked();
  const already = (await readComments(job.unmarked)).length;
  done += Math.min(already, plainThread.length);
  for (let i = already; i < plainThread.length; i += 1) {
    if (!inTime()) return more();
    await post(route`/rest/api/3/issue/${job.unmarked}/comment`, { body: commentBody(plainThread[i]) }, `adding a comment to ${job.unmarked}`);
    done += 1;
  }
  const finished = { key, dependent, partner: job.partner, unmarked: job.unmarked, page: job.page ?? null };
  await kvs.set(finishedSampleKey(projectKey), finished);
  await kvs.delete(seedKey(projectKey));
  return { ...finished, progress: { done, total: SEED_TOTAL } };
}
// One seed step per project at a time: a second press while one runs waits for it, then gets its sample.
const seedClaimKey = (projectKey) => `seedClaim:${projectKey}`;
const SEED_CLAIM_MS = 30000; // a claim older than this belongs to a step that died past Forge's 25 s
const SEED_WAIT_MS = 12000;
const claimSeed = (projectKey) => claimKey(seedClaimKey(projectKey), SEED_CLAIM_MS);
async function waitForSeed(projectKey) {
  for (const started = Date.now(); Date.now() - started < SEED_WAIT_MS;) {
    await sleep(LOCK_WAIT_MS);
    if (await kvs.get(seedClaimKey(projectKey))) continue;
    const made = await finishedSample(projectKey);
    return made ? { ...made, reused: true } : { more: true, key: (await kvs.get(seedKey(projectKey)))?.key ?? null }; // its step ended unfinished: ask again
  }
  return { error: `A sample is already being created in ${projectKey} · try again in a moment` };
}
resolver.define('seedSample', async ({ payload }) => {
  const { projectKey } = payload;
  const token = await claimSeed(projectKey);
  if (!token) return waitForSeed(projectKey);
  try { return await seedStep(projectKey, payload.spaceId ?? null); } catch (e) { return { error: e.message }; } finally { await releaseKey(seedClaimKey(projectKey), token); }
});
resolver.define('finishedSample', async ({ payload }) => {
  try { return await finishedSample(payload.projectKey); } catch { return null; }
});

export const handler = resolver.getDefinitions();

// Slack → Jira. `/decided KAN-9 what was decided` records a Decided comment on the issue. The comment is the app's,
// and names the paired person in its text, owner and source; an unpaired Slack user gets told how to pair, not guessed.
const plain = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': ['text/plain'] }, body });
export async function slackEvents(request, context) {
  const check = await verifySlack(request);
  if (!check.ok) return plain(check.status, check.reason);
  if (licenceEnded(context)) return slackResponse(LICENCE_ENDED); // undocumented for web triggers: checked if present
  const form = parseForm(request.body);
  if (form.payload) return plain(200, ''); // buttons belong to Policy review's trigger
  const m = /^\s*([A-Za-z][A-Za-z0-9_]+-\d+)\s+(.+)$/s.exec(form.text ?? '');
  if (!m) return slackResponse(`Usage: ${decidedUsage('KAN-9')} Paste the message link to keep it as the source.`);
  const pending = { issueKey: m[1].toUpperCase(), text: m[2].trim(), teamDomain: form.team_domain, channelId: form.channel_id, responseUrl: form.response_url };
  const person = await pairedAccount(form.user_id);
  if (!person) {
    const code = await issuePairCode(form.user_id, pending);
    const home = await homeUrl();
    const where = home ? `<${home}|My focus → More → Channels>` : 'Jira → Apps → My focus → More → Channels';
    return slackResponse(`Not linked yet · code *${code}* · 15 min\nPaste it under ${where}; ${pending.issueKey} then posts.`);
  }
  await rememberWorkspace(person.accountId, form.team_domain);
  const done = await recordFromSlack(person, pending);
  return done.error ? slackResponse(done.error) : slackResponse(done.line, true);
}

// The decision as typed in Slack, split the way the Rovo action splits it, posted as the app and named to the person.
const DECIDED_CLAUSE = /\s*\b(Because|Not taken):\s*/i;
const slackRecorderLine = (name) => `Recorded from Slack by ${name}.`; // recorderOf (states.js) reads this line back
// The app posts the comment, so it first asks Jira whether the person could have: browse the issue and add comments.
async function canComment(accountId, issueKey) {
  try {
    const issue = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=project`);
    if (!issue.ok) return false;
    const id = Number((await issue.json()).id);
    const res = await api.asApp().requestJira(route`/rest/api/3/permissions/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId, projectPermissions: [{ issues: [id], permissions: ['BROWSE_PROJECTS', 'ADD_COMMENTS'] }] }) });
    if (!res.ok) return false;
    const { projectPermissions = [] } = await res.json();
    const has = (key) => (projectPermissions.find((x) => x.permission === key)?.issues ?? []).includes(id);
    return has('BROWSE_PROJECTS') && has('ADD_COMMENTS');
  } catch { return false; }
}
async function recordFromSlack(person, { issueKey, text: typed, teamDomain, channelId }) {
  if (!(await canComment(person.accountId, issueKey))) return { error: `You can't comment on ${issueKey} in Jira, so nothing was posted.` };
  // A pasted message link is the source; a slash command carries no message of its own, so without one it is the channel.
  const { text, url: permalink } = slackPermalink(typed);
  const parts = text.split(DECIDED_CLAUSE);
  const clause = (name) => { const i = parts.findIndex((x) => x.toLowerCase() === name.toLowerCase()); return i >= 0 ? ` ${name}: ${parts[i + 1].trim().replace(/\.$/, '')}.` : ''; };
  const decision = parts[0].trim();
  const body = commentBody(`**Decided:** ${decision}${clause('Because')}${clause('Not taken')}`);
  body.content.push({ type: 'paragraph', content: [{ type: 'text', text: slackRecorderLine(person.name) }] });
  const source = permalink ?? (teamDomain && channelId ? `https://${teamDomain}.slack.com/archives/${channelId}` : null);
  await rememberPerson(person, { issueKey });
  // The lock comes first: a busy issue posts nothing, so a retry never doubles the comment. 1 s keeps Slack under its 3 s.
  let posted;
  try {
    posted = await withOverlayLock(issueKey, async () => {
      const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
      if (!res.ok) return { error: `Jira ${res.status} on ${issueKey} · issue missing or app not installed` };
      const comment = await res.json();
      await rememberPerson(person, { slackComment: `${issueKey}/${comment.id}` }); // erasure rewrites the line that names them
      const at = new Date().toISOString();
      try {
        return { overlay: await editOverlayHeld(issueKey, (o) => {
          o.owners[comment.id] = { accountId: person.accountId, name: person.name, by: `${person.name} (Slack)`, at };
          if (source) o.sources[comment.id] = { url: source, by: person.name, at };
        }, api.asApp()) };
      } catch (e) {
        console.error(`Slack /decided on ${issueKey}: owner not saved:`, e);
        return { error: `Recorded on ${await slackIssue(issueKey)}; owner not saved, set it in the panel` };
      }
    }, { waitMs: 1000 });
  } catch (e) {
    if (e instanceof OverlayBusy) return { error: `${issueKey} is being saved by someone else · try /decided again in a moment` };
    throw e;
  }
  if (posted.error) return posted;
  await refreshIndex(issueKey, await readComments(issueKey, api.asApp()), posted.overlay, api.asApp()); // JQL and the register see it now
  const line = `${await slackIssue(issueKey)} · Decided: ${decision.slice(0, 200)} · recorded by ${person.name} from Slack`;
  if (!(await narrowAudience(null, issueKey))) await notify(line, { skipSlack: true }); // Slack hears it as the command's own reply; Teams needs the post, unless the issue is secured
  return { line };
}

// The Rovo action that brings a Slack or meeting decision into the ticket: a Decided comment in the user's own words,
// posted as the user after Rovo's confirmation step, with the source link kept beside it. Nothing is rephrased.
export async function recordDecision(payload, context) {
  if (licenceEnded(context, payload?.context)) return { error: LICENCE_ENDED };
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
    await editOverlay(issueKey, (o) => { o.sources[comment.id] = { url: sourceUrl, by: comment.author?.displayName ?? 'Rovo', at: new Date().toISOString() }; }, { people: [comment.author] });
  }
  // The source stays on the issue, not in the channel line: only this site's links are live there.
  if (await narrowAudience(null, issueKey)) return { commentId: comment.id, message: `Recorded on ${issueKey} as Decided` }; // secured: not announced
  await notify(`${await slackIssue(issueKey)} · Decided: ${decision.trim().slice(0, 200)} · recorded by ${comment.author?.displayName ?? 'Rovo'}`);
  return { commentId: comment.id, message: `Recorded on ${issueKey} as Decided` };
}

// The Rovo action and MCP tool: "what is my focus today" is Your list, as the My focus page ranks it. The day planner
// was cut, so no Today lanes and no items planned on an earlier day: Rovo and the page never disagree.
export async function getMyFocus() {
  const me = await currentUser();
  const [across, waiting] = await Promise.all([acrossMyIssues(), waitingRows(me)]);
  const yourList = myList(across.rows, waiting.rows).map((i) => `${i.key}: ${i.label} · ${i.text}${i.more ? ` (+${i.more} more: ${i.others.map((o) => `${o.label} · ${o.text}`).join('; ')})` : ''}`);
  const errors = [across.error, waiting.error].filter(Boolean);
  return { yourList, ...(errors.length ? { error: errors.join(' · ') } : {}) };
}

// The Rovo action: the same grouping the panel shows, as plain data.
export async function getIssueStates(payload) {
  const issueKey = payload?.issueKey ?? payload?.inputs?.issueKey;
  if (!issueKey) return { error: 'issueKey is required' };
  let comments, overlay;
  try { [comments, overlay] = await Promise.all([readComments(issueKey), readOverlay(issueKey)]); } catch (e) {
    if (/^Jira 404 /.test(e.message)) return { error: `No issue ${issueKey}, or you can't see it` };
    throw e;
  }
  const states = withPeople(statesOf(comments, overlay, issueKey), overlay);
  // Each Blocked says what it names and whether that is Done, so the agent never calls a cleared blocker live.
  const named = await briefsOf(blockedKeys(states.blocked, issueKey));
  const blocked = states.blocked.map((b) => {
    const blockers = namedKeys(b.text, issueKey).filter((k) => named.has(k) && !named.get(k).missing).map((k) => ({ key: k, status: named.get(k).status, done: named.get(k).category === 'done' }));
    return { ...b, blockers, cleared: blockers.length > 0 && blockers.every((x) => x.done) };
  });
  return { ...states, blocked };
}

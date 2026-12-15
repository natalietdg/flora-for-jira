// Personal data reporting: every person whose name or account ID Flora stores is listed here, reported to Atlassian once
// a week, and erased (account closed) or renamed (profile changed) wherever Flora wrote them.
// API: https://developer.atlassian.com/platform/forge/runtime-reference/privacy-api/
import { privacy } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs'; // named: the default import is undefined once bundled

const PERSON_PREFIX = 'person:';
const personKey = (accountId) => `${PERSON_PREFIX}${accountId}`; // → { accountId, name, updatedAt, issues, pages }
const REPORT_PROGRESS = 'privacy:report'; // → { cursor }: where a run cut short by time starts next week
const REPORT_BATCH = 90; // accounts per report call, the API's own limit
const PLACES_CAP = 500; // places per list on the person's own record; a full record moves its lists to olderPlacesKey
const olderPlacesKey = (accountId, n) => `olderPlaces:${accountId}:${n}`; // → { issues, pages, slackComments }
export const FORMER_USER = 'Former user';

const nameOf = (person) => person?.displayName ?? person?.name ?? null;
const withPlace = (list = [], place) => (place && !list.includes(place) ? [...list, place] : list);

// Record that Flora stored this person, and where: an issue whose properties name them, a page, or a comment the app
// posted in their name (`slackComment`, "KEY/commentId"). Writes only when something is new, so a repeat edit costs one read.
export async function rememberPerson(person, { issueKey, pageId, slackComment } = {}) {
  const accountId = person?.accountId;
  const name = nameOf(person);
  if (!accountId || !name) return;
  const now = new Date().toISOString();
  const stored = await kvs.get(personKey(accountId));
  const known = { accountId, name, updatedAt: now, issues: [], pages: [], slackComments: [], olderPlaces: 0, ...stored };
  let issues = withPlace(known.issues, issueKey), pages = withPlace(known.pages, pageId && String(pageId)), slackComments = withPlace(known.slackComments, slackComment);
  const renamed = known.name !== name;
  if (stored && !renamed && issues === known.issues && pages === known.pages && slackComments === known.slackComments) return;
  let { olderPlaces } = known;
  // Never dropped: a full record keeps its lists under their own key, so erasure still finds every place.
  if ([issues, pages, slackComments].some((list) => list.length > PLACES_CAP)) {
    await kvs.set(olderPlacesKey(accountId, olderPlaces), { issues: known.issues, pages: known.pages, slackComments: known.slackComments });
    olderPlaces += 1;
    issues = withPlace([], issueKey); pages = withPlace([], pageId && String(pageId)); slackComments = withPlace([], slackComment);
  }
  await kvs.set(personKey(accountId), { ...known, name, issues, pages, slackComments, olderPlaces, ...(renamed ? { updatedAt: now } : {}) });
}

// Every place this person was written, the moved lists included.
export async function placesOf(person) {
  const lists = [person];
  for (let n = 0; n < (person.olderPlaces ?? 0); n += 1) lists.push((await kvs.get(olderPlacesKey(person.accountId, n))) ?? {});
  const all = (field) => [...new Set(lists.flatMap((l) => l[field] ?? []))];
  return { issues: all('issues'), pages: all('pages'), slackComments: all('slackComments') };
}

export async function forgetPerson(accountId) {
  const stored = await kvs.get(personKey(accountId));
  for (let n = 0; n < (stored?.olderPlaces ?? 0); n += 1) await kvs.delete(olderPlacesKey(accountId, n));
  await kvs.delete(personKey(accountId));
}
export const savePerson = (person) => kvs.set(personKey(person.accountId), person);

// Rewrite one person in any stored value. Their name (or "name (Slack)") becomes `newName`; with `dropAccountId`,
// a field holding their account ID is removed. Returns the same value when nothing matched.
// Matching is by exact display name, so another person with the identical name is rewritten too.
export function replacePerson(value, { accountId, name }, { newName = FORMER_USER, dropAccountId = true } = {}) {
  const again = (v) => replacePerson(v, { accountId, name }, { newName, dropAccountId });
  if (typeof value === 'string') {
    if (value === name) return newName;
    if (name && value.startsWith(`${name} (`)) return `${newName}${value.slice(name.length)}`;
    return value;
  }
  if (Array.isArray(value)) {
    const next = value.map(again);
    return next.some((v, i) => v !== value[i]) ? next : value;
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const next = {};
    for (const [k, v] of Object.entries(value)) {
      if (dropAccountId && v === accountId) { changed = true; continue; }
      const r = again(v);
      if (r !== v) changed = true;
      next[k] = r;
    }
    return changed ? next : value;
  }
  return value;
}

// One weekly pass over everyone Flora stores. `onClosed` erases, `onUpdated` refreshes the name.
// Each account is reported at most once per run; a run cut short by `budgetMs` resumes from its cursor next week.
export async function reportPeople({ onClosed, onUpdated, budgetMs = 840000 }) {
  const started = Date.now();
  let cursor = (await kvs.get(REPORT_PROGRESS))?.cursor;
  let reported = 0, closed = 0, updated = 0;
  do {
    if (Date.now() - started > budgetMs) {
      await kvs.set(REPORT_PROGRESS, { cursor });
      return { reported, closed, updated, cut: true };
    }
    let query = kvs.query().where('key', WhereConditions.beginsWith(PERSON_PREFIX)).limit(REPORT_BATCH);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    const people = (page.results ?? []).map((r) => r.value).filter((p) => p?.accountId && p.accountId !== 'unknown');
    if (people.length) {
      const updates = await privacy.reportPersonalData(people.map((p) => ({ accountId: p.accountId, updatedAt: p.updatedAt })));
      reported += people.length;
      for (const u of updates ?? []) {
        const person = people.find((p) => p.accountId === u.accountId);
        if (!person) continue;
        if (u.status === 'closed') { await onClosed(person); closed += 1; }
        else if (u.status === 'updated') { await onUpdated(person); updated += 1; }
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  await kvs.delete(REPORT_PROGRESS);
  return { reported, closed, updated, cut: false };
}

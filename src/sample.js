// The one-click sample: a realistic, messy forty-comment issue, so a judge's first screen is full and the demo starts cold.
// Labels are sparse on purpose: most comments are unmarked, the way real threads are, and a few are tagged by a reader later.
const people = ['Mei', 'Arjun', 'Dana', 'Sam', 'Priya'];

const THREAD = [
  'Proposing we cap at 5 retries with backoff, thoughts?',
  '5 feels high given the partner rate limit, what about 3?',
  'Partner docs say 10 requests a second per key, so 3 should be fine.',
  '**Open:** do webhook retries share this budget or get their own?',
  'Good question, the webhook path is a different queue today.',
  '**Decided:** max 3 retries, exponential backoff starting at 2s, and webhook retries share the same budget. Because: the partner allows 10 requests a second per key, and finance reports on one retry budget. Not taken: 5 retries, and a separate webhook budget. Spec said: Failed payouts retry up to 5 times with backoff.',
  'Does this cover the sandbox partner too? Their timeouts are weird.',
  'Sandbox goes through the same client, so yes.',
  '**Blocked:** on PAY-398, we need the idempotency keys before any retry is safe.',
  'How far is PAY-398?',
  'Keys are in review, should merge this week.',
  'Reminder that finance wants a report of every retried payout.',
  '**Open:** does the retry report need the partner reference or just our id?',
  'Partner reference, they reconcile on it.',
  'PAY-398 merged, unblocked.',
  '**Done:** retry client wired, unit tests green, 42 of 42.',
  'PR is up, #209. Two reviewers please.',
  'Looking now.',
  'Left two comments on the backoff math, otherwise good.',
  'Fixed, re-requesting.',
  'Still wondering about the webhook budget question above, nobody answered.',
  'Approved.',
  'Approved too.',
  '**Done:** PR #209 merged to main.',
  'Flag is payout-retry, on in staging only for now.',
  'Staging run looks clean, 0 double payouts in 300 retries.',
  'When do we roll prod?',
  'After PAY-431 lands, they touch the same file and I want one rollout, not two.',
  'What is PAY-431 again?',
  'Webhook retries, Arjun has it, PR open.',
  '**Open:** should prod start at 10% or 1%?',
  'Finance is fine with 10% if the report is in place.',
  'Report is in place, shipped with #209.',
  '**Decided:** start production at 10%. Not taken: 1%.',
  'Can we get a runbook entry before the rollout?',
  'Yes, drafting it in the Payouts space.',
  'Runbook page is up, linked from the epic.',
  '**Done:** runbook written and reviewed.',
  'Heads up: hotfix PR #231 sets MAX_RETRIES=5 for the partner incident, we should look at the budget again.',
  '**Next:** roll the flag to 10% in production after PAY-431 lands, Mei owns it.',
];

export const SAMPLE_SUMMARY = 'Retry failed payouts automatically';
// Which question each decision answers, as the seed saves it. The partner-reference question is answered only in an
// unmarked reply, so it stays open.
export const SAMPLE_ANSWERS = [['**Decided:** max 3 retries', '**Open:** do webhook retries'], ['**Decided:** start production at 10%', '**Open:** should prod start']];
// What the first decision rests on; the hotfix comment near the end changes it, so a fresh site shows Anchor changed.
export const SAMPLE_ANCHORS = ['MAX_RETRIES'];
// Posted after the anchor is saved: a later change to what the decision rests on, so a fresh seed shows the flow.
export const SAMPLE_ANCHOR_FOLLOWUP = 'PR #236 raises MAX_RETRIES to 4 on the webhook path. Does the shared budget of 3 still hold?';
// Who the seed tags: the Next's owner and the decision owner become the installer, so the sample lands on their My focus.
export const SAMPLE_NEXT_OWNER = 'Mei';
export const SAMPLE_FOLLOWUP_TAGGED = SAMPLE_ANCHOR_FOLLOWUP.replace('Does', '{owner}, does');
// True for the follow-up in either form (tagged since round 33, untagged before), so old and new samples both read as finished.
export const isSampleFollowup = (markdown) => markdown.startsWith(SAMPLE_ANCHOR_FOLLOWUP.split('.')[0]);

// The second sample: a short thread nobody has marked, the way most real threads arrive. One comment reads like a decision
// and one like an action, so the panel's unconfirmed suggestions have something to offer.
export const UNMARKED_SUMMARY = 'Sandbox partner timeouts';
export function sampleUnmarked() {
  return [
    'The sandbox partner times out after 8 seconds, our client waits 30.',
    'Should sandbox get its own shorter timeout?',
    'We agreed in standup to keep one client and use a 10 second timeout everywhere.',
    'Add the 10 second timeout to the client config and rerun the sandbox suite.',
  ];
}

// The third sample issue: "Webhook retries" waits on it, and it holds its own decision, so Team, Your list and the
// register each show more than the main thread.
export const PARTNER_SUMMARY = 'Partner sign-off on the retry schedule';
export function samplePartnerThread() {
  return [
    '**Decided:** retries stay under the partner limit of 10 requests a second per key. Because: the partner confirmed the limit by email. Not taken: asking the partner for a higher limit.',
    '**Next:** send the partner the retry schedule so they can confirm it fits.',
  ];
}

// Forty comments, authors rotating, six hours apart for the first ten and two hours apart after that.
// `blockerKey` is the sample's real "Webhook retries" issue, so the thread names the key Jira links to.
// `keysKey` is the real, Done "Idempotency keys" issue, so the thread's earlier blocker clears instead of naming a ghost.
export function sampleComments(blockerKey = 'PAY-431', keysKey = 'PAY-398') {
  let at = Date.parse('2026-11-04T09:00:00.000Z');
  return THREAD.map((raw, i) => {
    if (i > 0) at += (i <= 10 ? 6 : 2) * 60 * 60 * 1000;
    const text = raw.replaceAll('PAY-431', blockerKey).replaceAll('PAY-398', keysKey);
    return { author: people[i % people.length], text, at: new Date(at).toISOString() };
  });
}

// One policy flag as Policy review writes it after an approval with an effective date: the change is agreed, the page
// publishes later, and the issue has until then to confirm. The same record feeds the seeded issue and the demo page.
export function samplePolicyFlags() {
  return [{
    state: 'scheduled', pageId: '4210', pageTitle: 'Runbook: payout retries', version: 4, effectiveDate: '2026-12-01',
    title: 'One retry budget for payouts and webhooks', proposalId: 'prop-27',
    reason: 'Finance reports on one retry budget, so webhooks cannot keep their own.',
    newText: 'Webhook retries share the payout retry budget of three attempts.', oldText: 'Webhook retries have their own budget.', more: 1,
    mergedBy: 'Dana', at: '2026-11-13T10:00:00.000Z',
  }];
}

// Waiting on you, one row of each kind, as the resolver would return them for Mei; dated so the oldest ranks first.
export function sampleWaiting() {
  return [
    { key: 'PAY-433', summary: 'Payout retry dashboard', kind: 'blocker', line: 'Blocked: on PAY-412, the retry flag must be on in production first.', by: 'Arjun', since: '2026-11-05T08:00:00.000Z' },
    { key: 'PAY-405', summary: 'Partner rate-limit numbers', kind: 'owner', line: 'Next: send the partner the new rate-limit numbers, Mei owns it.', by: 'Dana', since: '2026-11-06T09:00:00.000Z' },
    { key: 'PAY-418', summary: 'Payout report for finance', kind: 'link', line: 'Blocked by PAY-412, which is yours', by: 'Arjun', since: '2026-11-10T14:00:00.000Z' },
    { key: 'PAY-420', summary: 'Sandbox partner timeouts', kind: 'slack', line: 'Decided: sandbox goes through the same client', by: 'Mei', since: '2026-11-12T16:30:00.000Z' },
  ];
}

// One concluded issue: the row the week's tray shows.
export function sampleConcluded() {
  return { key: 'PAY-398', summary: 'Idempotency keys for payouts', status: 'Done', line: 'idempotency keys on every payout call.', by: 'Sam', at: '2026-11-13T15:00:00.000Z' };
}

// A comment body in Atlassian Document Format, with a leading **Label:** kept bold so the panel reads it.
// `tag` swaps the first `tag.name` in the text for a real @mention of `tag.accountId` (the installer, in the seed).
export function commentBody(text, tag = null) {
  const m = /^\*\*([^*]+)\*\*\s*(.*)$/s.exec(text);
  const rest = m ? ` ${m[2]}` : text;
  const at = tag ? rest.indexOf(tag.name) : -1;
  const body = at < 0 ? [{ type: 'text', text: rest }] : [
    ...(at > 0 ? [{ type: 'text', text: rest.slice(0, at) }] : []),
    { type: 'mention', attrs: { id: tag.accountId, text: `@${tag.displayName}` } },
    { type: 'text', text: rest.slice(at + tag.name.length) },
  ];
  const content = m ? [{ type: 'text', text: m[1], marks: [{ type: 'strong' }] }, ...body] : body;
  return { version: 1, type: 'doc', content: [{ type: 'paragraph', content }] };
}

export const SAMPLE_DESCRIPTION = {
  version: 1, type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A sample issue created by Flora. Its forty comments are a realistic thread: a few carry states, most do not. Open the Flora panel.' }] }],
};

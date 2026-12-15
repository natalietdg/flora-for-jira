// The docs promise only what the code does. Each claim below is a phrase README, SUBMISSION or JUDGES uses for a
// behaviour, paired with the code that delivers it; a claim with no code fails here, before a judge finds it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const DOCS_DIR = process.env.DOCS_DIR ? `${process.env.DOCS_DIR.replace(/\/$/, '')}/` : ''; // lets an older copy of the docs be checked
const docs = Object.fromEntries(['README.md', 'SUBMISSION.md', 'JUDGES.md'].map((d) => [d, DOCS_DIR ? readFileSync(`${DOCS_DIR}${d}`, 'utf8') : read(d)]));
const code = { index: read('src/index.js'), states: read('src/states.js'), main: read('static/panel/src/main.ts'), manifest: read('manifest.yml') };
const allDocs = Object.values(docs).join('\n');

// claim: the phrase as the docs write it. needs: every code fact it rests on, as [source, text or RegExp].
const CLAIMS = [
  { claim: '@mention', needs: [['index', "type: 'mention'"], ['index', 'alertAnchorOwners'], ['index', "keyPolicy: 'FAIL_IF_EXISTS'"]] },
  { claim: 'glance', needs: [['manifest', 'jira:issueGlance'], ['manifest', 'dynamicProperties'], ['index', 'export async function glanceStatusOf']] },
  { claim: /digest|only when it changes/i, needs: [['manifest', 'scheduledTrigger'], ['manifest', 'interval: day'], ['index', 'export async function morningDigest'], ['index', 'digestSignature(rows, roots)']] },
  { claim: 'Monday recap', needs: [['index', '`Monday recap · nothing changed since'], ['index', 'getUTCDay() === 1']] },
  { claim: 'until they press Still holds', needs: [['states', "`alert:${a.issueKey}:${a.decidedId}:${a.holdsUpTo ?? 'open'}`"]] },
  { claim: /\bnamed MAX_RETRIES|reads "named"|"named"/, needs: [['states', "(hit.pr ? 'changed' : 'named')"]] },
  { claim: 'Not set', needs: [['states', "label: 'Not set'"]] },
  { claim: 'floraAnchored', needs: [['manifest', 'searchAlias: floraAnchored'], ['index', 'floraAnchored > 0'], ['states', 'anchored: states.decided']] },
  { claim: /Anchor check read \d+ of \d+/, needs: [['main', 'Anchor check read ${s.checked} of'], ['index', 'anchorScan:']] },
  { claim: 'Teamwork Graph', needs: [['index', 'requestTeamworkGraph'], ['manifest', 'read:graph:pull-request:external'], ['main', 'PR waiting on your review']] },
  { claim: '/decided', needs: [['index', 'export async function slackEvents'], ['manifest', 'slack-events']] },
  { claim: 'Recorded by', needs: [['states', "['Recorded by', 'recordedBy']"], ['states', 'r.recordedBy || r.who']] },
  { claim: 'chain verified', needs: [['states', 'chain verified']] },
  { claim: 'floraTouches', needs: [['manifest', 'searchAlias: floraTouches']] },
  { claim: 'Still holds', needs: [['main', "stillHolds: 'Still holds'"], ['main', "review: 'Still holds'"], ['main', "policyComplies: 'Still holds'"]] }, // round 38: one verb
  { claim: 'Drop it', needs: [['main', "dismiss: 'Drop it'"]] },
  { claim: 'Download CSV', needs: [['main', "'Download CSV'"]] },
  { claim: 'Create sample issue', needs: [['main', 'Create sample issue'], ['index', "resolver.define('seedSample'"]] },
  { claim: 'Confirm next step', needs: [['main', 'Confirm next step']] },
  { claim: 'Looks like a decision', needs: [['main', 'Looks like a decision']] },
  { claim: '32 KB', needs: [['index', 'PROPERTY_CAP = 32768']] },
  { claim: 'stuck N days', needs: [['states', "`stuck ${d} day"]] },
  { claim: 'avi:jira:commented:issue', needs: [['manifest', 'avi:jira:commented:issue']] },
  { claim: 'Changed under you', needs: [['main', "'Changed under you'"], ['main', "'.changed', '.across'"]] }, // and the first j lands there
  { claim: 'Your list, reviews and team', needs: [['main', "el('summary', undefined, 'Your list, reviews and team')"], ['main', "order.filter((k) => k !== 'changed')"]] }, // the one fold, everything but Changed under you
];
// Phrases that described behaviour the code never had. They stay out of the docs.
const RETIRED = [
  'On the first open of a new day a modal asks', // the day modal opens only from Review focus
  'is not active on the deployed build', // Teamwork Graph is wired
  'are coming in a major version',
  'press **Show** and reload', // Show moves Team up at once
  'one button that clears it',
  'AI accelerated everything', // round 10: the thesis is "AI sped up the work, not your attention"
  'Anchor changed · PR #231 changed MAX_RETRIES. @Mei', // the alert now leads with the person and the action
  'stuck line and root row once a day', // the digest posts on change, plus a Monday recap
  'Each change is claimed once', // one mention per decision until Still holds, not per change
  'More in My focus', // round 38: the fold is "Your list, reviews and team"
  'Disconnect all', // round 38b: it disconnects Slack and Teams only
];

describe('docs claim only what the code does', () => {
  for (const { claim, needs } of CLAIMS) {
    const named = Object.entries(docs).filter(([, text]) => (typeof claim === 'string' ? text.includes(claim) : claim.test(text))).map(([d]) => d);
    it(`${claim} (${named.join(', ') || 'not claimed'})`, () => {
      if (!named.length) return;
      const missing = needs.filter(([src, want]) => !(typeof want === 'string' ? code[src].includes(want) : want.test(code[src]))).map(([src, want]) => `${src}: ${want}`);
      expect(missing, `${named.join(', ')} claim "${claim}" but the code lacks it`).toEqual([]);
    });
  }
  it('no retired claim is back', () => {
    expect(RETIRED.filter((p) => allDocs.includes(p))).toEqual([]);
  });
  it('README Outbound lists every egress address in manifest.yml', () => {
    const egress = [...code.manifest.split('backend:')[1].split(/\n\s*scopes:/)[0].matchAll(/address: '?([^'\n]+)'?/g)].map((m) => m[1]);
    const outbound = docs['README.md'].split('## Outbound')[1].split('\n## ')[0];
    expect(egress.length).toBeGreaterThan(0);
    expect(egress.filter((a) => !outbound.includes(a))).toEqual([]);
    expect(outbound).not.toMatch(/only outbound addresses are the webhooks/);
  });
  it('the ticket card and My focus use the same word for an anchor change', () => {
    const cardWord = /A card whose anchor changed shows "([^·"]+?) ·/.exec(docs['README.md'])?.[1];
    expect(cardWord).toBeTruthy();
    expect(code.main).toContain(`anchor: '${cardWord}'`); // My focus row
    expect(code.main).toContain(`lozenge('${cardWord}', 'warn'), ' ');`); // ticket card
  });
});

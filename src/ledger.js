// The edit ledger: every change to a decision's Source, Owner, Affects, Anchors, Answers, Tag and Superseded, kept in
// Forge app storage, which no Jira user can write. Append-only and hash-chained per issue so an edit or removal shows.
// One record per key, claimed with FAIL_IF_EXISTS: two saves at once never fork the chain, the later one moves on.
// The issue property keeps the last twenty as a mirror that travels with the issue after uninstall.
import { kvs } from '@forge/kvs'; // named: the default import is undefined once bundled
import { createHash } from 'node:crypto';
import { chainEntry, verifyChain } from './states.js';

export const LEDGER_PAGE = 20; // records per batchGet, inside the KVS batch limit
const MAX_CLAIMS = 50; // a save that loses this many races in a row gives up loudly
const headKey = (issueKey) => `ledger:${issueKey}`; // → { count }: a hint where the end is, never trusted alone
const recordKey = (issueKey, seq) => `ledger:${issueKey}:r:${String(seq).padStart(7, '0')}`;
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// The first free slot at or after the hint, and the hash of the record before it.
async function endOf(issueKey) {
  let seq = (await kvs.get(headKey(issueKey)))?.count ?? 0;
  let prev = seq ? (await kvs.get(recordKey(issueKey, seq - 1)))?.hash ?? '' : '';
  for (;;) {
    const at = await kvs.get(recordKey(issueKey, seq));
    if (!at) return { seq, prev };
    prev = at.hash; seq += 1;
  }
}
// Claim one slot; a refusal means someone else wrote it first, so its record becomes our prev and we try the next.
async function claim(issueKey, seq, record) {
  try {
    await kvs.set(recordKey(issueKey, seq), record, { keyPolicy: 'FAIL_IF_EXISTS' });
    return null;
  } catch (e) {
    const taken = await kvs.get(recordKey(issueKey, seq));
    if (!taken) throw e; // not a conflict: a real storage failure
    return taken;
  }
}

/** @param {string} issueKey @param {{ commentId: string, field: string, old: unknown, new: unknown, by: string, at: string }[]} entries */
export async function appendLedger(issueKey, entries) {
  if (!entries.length) return;
  let { seq, prev } = await endOf(issueKey);
  for (const entry of entries) {
    for (let tries = 0; ; tries += 1) {
      if (tries >= MAX_CLAIMS) throw new Error(`Edit history on ${issueKey} is busy · try again`);
      const record = chainEntry(prev, entry, sha256);
      const taken = await claim(issueKey, seq, record);
      seq += 1;
      if (!taken) { prev = record.hash; break; }
      prev = taken.hash;
    }
  }
  await kvs.set(headKey(issueKey), { count: seq }); // a stale hint only costs a few extra reads
}

export async function readLedger(issueKey) {
  const records = [];
  for (let start = 0; ; start += LEDGER_PAGE) {
    const keys = Array.from({ length: LEDGER_PAGE }, (_, i) => recordKey(issueKey, start + i));
    const { successfulKeys = [], failedKeys = [] } = await kvs.batchGet(keys.map((key) => ({ key })));
    const found = new Map(successfulKeys.map((r) => [r.key, r.value]));
    // A key the batch could not return is read alone: absent means the end, a real failure throws.
    for (const f of failedKeys) { const value = await kvs.get(f.key); if (value) found.set(f.key, value); }
    const page = keys.map((k) => found.get(k));
    const gap = page.findIndex((r) => !r);
    records.push(...(gap < 0 ? page : page.slice(0, gap)));
    if (gap >= 0) return records;
  }
}

// Personal data erasure: rewrite each record with `rewrite` and re-seal the chain from the first changed record.
// Run under the issue's overlay lock, so no append lands mid-rewrite. Returns how many records changed.
export async function rewriteLedger(issueKey, rewrite) {
  const records = await readLedger(issueKey);
  let prev = '', changed = 0, resealing = false;
  for (let seq = 0; seq < records.length; seq += 1) {
    const { prev: _prev, hash: _hash, ...entry } = records[seq];
    const next = rewrite(entry);
    if (next !== entry) { changed += 1; resealing = true; }
    const record = resealing ? chainEntry(prev, next, sha256) : records[seq];
    if (resealing) await kvs.set(recordKey(issueKey, seq), record);
    prev = record.hash;
  }
  return changed;
}

// A record removed from the middle ends the read early; the head's count then says records are missing.
export async function ledgerState(issueKey) {
  const [records, head] = await Promise.all([readLedger(issueKey), kvs.get(headKey(issueKey))]);
  const chain = verifyChain(records, sha256);
  if (chain.ok && (head?.count ?? 0) > records.length) return { records, chain: { ok: false, records: records.length, brokenAt: records.length } };
  return { records, chain };
}

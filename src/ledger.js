// The edit ledger: every change to a decision's Source, Owner, Affects, Anchors, Answers, Tag and Superseded, kept in
// Forge app storage, which no Jira user can write. Append-only, paged, and hash-chained per issue so an edit shows.
// The issue property keeps the last twenty as a mirror that travels with the issue after uninstall.
import { storage } from '@forge/api';
import { createHash } from 'node:crypto';
import { chainEntry, verifyChain } from './states.js';

export const LEDGER_PAGE = 50; // records per storage value, far under Forge's per-value size limit
const headKey = (issueKey) => `ledger:${issueKey}`; // → { pages, count, last }
const pageKey = (issueKey, n) => `ledger:${issueKey}:${n}`; // → records[]
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** @param {string} issueKey @param {{ commentId: string, field: string, old: unknown, new: unknown, by: string, at: string }[]} entries */
export async function appendLedger(issueKey, entries) {
  if (!entries.length) return;
  const head = (await storage.get(headKey(issueKey))) ?? { pages: 0, count: 0, last: '' };
  let n = Math.max(0, head.pages - 1);
  let page = head.pages ? ((await storage.get(pageKey(issueKey, n))) ?? []) : [];
  let last = head.last;
  for (const entry of entries) {
    if (page.length >= LEDGER_PAGE) { await storage.set(pageKey(issueKey, n), page); n += 1; page = []; }
    const record = chainEntry(last, entry, sha256);
    page.push(record);
    last = record.hash;
  }
  await storage.set(pageKey(issueKey, n), page);
  await storage.set(headKey(issueKey), { pages: n + 1, count: head.count + entries.length, last });
}

export async function readLedger(issueKey) {
  const head = await storage.get(headKey(issueKey));
  if (!head?.pages) return [];
  const pages = await Promise.all(Array.from({ length: head.pages }, (_, n) => storage.get(pageKey(issueKey, n))));
  return pages.flatMap((p) => p ?? []);
}

// The records and whether their chain still holds.
export async function ledgerState(issueKey) {
  const records = await readLedger(issueKey);
  return { records, chain: verifyChain(records, sha256) };
}

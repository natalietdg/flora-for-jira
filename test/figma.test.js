// Idea 1 · Design changed: a Figma frame linked on an issue changed after the issue was ready for development.
import { describe, expect, it } from 'vitest';
import { figmaLinks, frameFingerprint, designChange } from '../src/figma.js';

describe('figmaLinks', () => {
  it('finds design and legacy file links with a frame, and turns 1-2 into 1:2', () => {
    const text = 'Spec: https://www.figma.com/design/AbC123/Checkout?node-id=12-34&t=x and old https://figma.com/file/ZZ9/Old?node-id=5%3A6 plus https://www.figma.com/design/NoFrame/x';
    expect(figmaLinks(text)).toEqual([
      { fileKey: 'AbC123', nodeId: '12:34', url: 'https://www.figma.com/design/AbC123/Checkout?node-id=12-34&t=x' },
      { fileKey: 'ZZ9', nodeId: '5:6', url: 'https://figma.com/file/ZZ9/Old?node-id=5%3A6' },
    ]);
  });
  it('lists one link once', () => {
    expect(figmaLinks('https://www.figma.com/design/A/x?node-id=1-2 https://www.figma.com/design/A/y?node-id=1-2')).toHaveLength(1);
  });
});

describe('frameFingerprint', () => {
  const frame = { id: '1:2', name: 'Summary', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 375, height: 800 }, children: [{ id: '1:3', type: 'TEXT', characters: 'Pay now' }] };
  it('is the same for the same frame', () => {
    expect(frameFingerprint(frame)).toBe(frameFingerprint(structuredClone(frame)));
  });
  it('changes when text inside the frame changes', () => {
    expect(frameFingerprint(frame)).not.toBe(frameFingerprint({ ...frame, children: [{ id: '1:3', type: 'TEXT', characters: 'Pay' }] }));
  });
  it('ignores where the frame sits on the canvas', () => {
    expect(frameFingerprint(frame)).toBe(frameFingerprint({ ...frame, absoluteBoundingBox: { x: 900, y: 40, width: 375, height: 800 } }));
  });
  // Round 15: children carry canvas boxes too, so moving the frame moved them and read as a change.
  const boxed = (dx) => ({ ...frame, absoluteBoundingBox: { x: dx, y: 0, width: 375, height: 800 }, children: [{ id: '1:3', type: 'TEXT', characters: 'Pay now', absoluteBoundingBox: { x: dx + 16, y: 24, width: 80, height: 20 }, absoluteRenderBounds: { x: dx + 16, y: 24, width: 80, height: 20 } }] });
  it('ignores a move of the whole frame, children included', () => {
    expect(frameFingerprint(boxed(0))).toBe(frameFingerprint(boxed(900)));
  });
  it('still sees a child moved inside the frame', () => {
    const moved = boxed(0); moved.children[0].absoluteBoundingBox.x = 40;
    expect(frameFingerprint(boxed(0))).not.toBe(frameFingerprint(moved));
  });
});

describe('designChange', () => {
  const versions = [{ id: 'v9', created_at: '2026-11-25T08:00:00Z', label: 'Spacing fix', user: { handle: 'Mei' } }, { id: 'v8', created_at: '2026-11-20T08:00:00Z', label: '', user: { handle: 'Dana' } }];
  it('names who changed the frame, when and the version label', () => {
    expect(designChange({ seen: 'aaa', now: 'bbb', versions, since: '2026-11-21T00:00:00Z', name: 'Checkout / Summary' }))
      .toEqual({ frame: 'Checkout / Summary', by: 'Mei', at: '2026-11-25T08:00:00Z', label: 'Spacing fix' });
  });
  it('is nothing when the frame is the same', () => {
    expect(designChange({ seen: 'aaa', now: 'aaa', versions, since: '2026-11-21T00:00:00Z', name: 'x' })).toBeNull();
  });
  it('is nothing on the first look: there is no earlier fingerprint to compare', () => {
    expect(designChange({ seen: null, now: 'bbb', versions, since: '2026-11-21T00:00:00Z', name: 'x' })).toBeNull();
  });
});

// The daily check, against a fake Figma: versions first, the frame only when a new version exists.
import { beforeEach, vi } from 'vitest';
import { adf, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';
vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { checkDesigns, designItems } = await import('../src/index.js');

const LINKED = 'Build it to https://www.figma.com/design/F1/Checkout?node-id=1-2';
const frame = (label) => ({ id: '1:2', name: 'Summary', type: 'FRAME', children: [{ id: '1:3', type: 'TEXT', characters: label }] });
let figma;
beforeEach(() => {
  resetFake();
  secrets.figma = 'figd_test';
  figma = { versions: [{ id: 'v1', created_at: '2026-11-20T08:00:00Z', label: '', user: { handle: 'Dana' } }], frame: frame('Pay now') };
  jira.search = () => [{ key: 'KAN-1', fields: { summary: 'Checkout', description: adf(LINKED), comment: { comments: [] } } }];
  fetch.mockImplementation(async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('/versions') ? { versions: figma.versions } : { name: 'Checkout', nodes: { '1:2': { document: figma.frame } } }) }));
});
const figmaCalls = () => fetch.mock.calls.map(([url]) => String(url).replace('https://api.figma.com', ''));

describe('checkDesigns', () => {
  it('does nothing without a Figma token', async () => {
    delete secrets.figma;
    expect(await checkDesigns('2026-11-21T00:00:00Z')).toEqual({ checked: 0, reason: 'no Figma token' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('first look records the frame and flags nothing', async () => {
    await checkDesigns('2026-11-21T00:00:00Z');
    expect(await designItems(['KAN-1'])).toEqual([]);
    expect(fetch.mock.calls[0][1].headers['X-Figma-Token']).toBe('figd_test');
  });
  it('skips the frame read when the file has no new version', async () => {
    await checkDesigns('2026-11-21T00:00:00Z');
    fetch.mockClear();
    await checkDesigns('2026-11-22T00:00:00Z');
    expect(figmaCalls()).toEqual(['/v1/files/F1/versions']);
  });
  it('flags the issue when the frame itself changed, with who, when and the label', async () => {
    await checkDesigns('2026-11-21T00:00:00Z');
    figma.versions = [{ id: 'v2', created_at: '2026-11-25T08:00:00Z', label: 'Spacing fix', user: { handle: 'Mei' } }, ...figma.versions];
    figma.frame = frame('Pay');
    await checkDesigns('2026-11-26T00:00:00Z');
    const [item] = await designItems(['KAN-1']);
    expect(item).toMatchObject({ kind: 'design', key: 'KAN-1', text: 'Summary', evidence: 'Mei · “Spacing fix” · 25 Nov 2026', url: 'https://www.figma.com/design/F1/Checkout?node-id=1-2', at: '2026-11-25T08:00:00Z' });
  });
  it('a fingerprint from older rules is recorded again, not read as a change', async () => {
    await checkDesigns('2026-11-21T00:00:00Z');
    const key = Object.keys(plain).find((k) => k.startsWith('design:KAN-1:'));
    plain[key] = { ...plain[key], fingerprint: 'old-rules-hash', fpv: undefined }; // as stored before the version field
    figma.versions = [{ id: 'v2', created_at: '2026-11-25T08:00:00Z', label: 'Other page', user: { handle: 'Mei' } }, ...figma.versions];
    await checkDesigns('2026-11-26T00:00:00Z');
    expect(await designItems(['KAN-1'])).toEqual([]);
  });
  it('a new version that leaves this frame alone flags nothing', async () => {
    await checkDesigns('2026-11-21T00:00:00Z');
    figma.versions = [{ id: 'v2', created_at: '2026-11-25T08:00:00Z', label: 'Other page', user: { handle: 'Mei' } }, ...figma.versions];
    await checkDesigns('2026-11-26T00:00:00Z');
    expect(await designItems(['KAN-1'])).toEqual([]);
  });
  it('records the last run for the admin line: files read, files linked, and the first error', async () => {
    fetch.mockImplementation(async () => ({ ok: false, status: 403, json: async () => ({}) }));
    expect(await checkDesigns('2026-11-21T00:00:00Z')).toEqual({ at: '2026-11-21T00:00:00Z', checked: 0, files: 1, error: 'Figma 403 on /v1/files/F1/versions' });
  });
});

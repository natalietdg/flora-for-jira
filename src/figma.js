// Design changed: a Figma frame linked on an issue, compared with what the frame looked like when last checked.
import { createHash } from 'node:crypto';

// Stops at whitespace, brackets and quotes, so a link inside a Jira document's JSON reads the same as one in plain text.
const LINK = /https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)\/[^\s?#)\]"'<>]*\?[^\s)\]"'<>]*?node-id=([0-9]+(?:-|:|%3A)[0-9]+)[^\s)\]"'<>]*/g;

// Every Figma frame link in a piece of text, once each, with the node id in the API's "1:2" form.
export function figmaLinks(text) {
  const found = new Map();
  for (const m of String(text ?? '').matchAll(LINK)) {
    const nodeId = decodeURIComponent(m[2]).replace('-', ':');
    const key = `${m[1]}/${nodeId}`;
    if (!found.has(key)) found.set(key, { fileKey: m[1], nodeId, url: m[0] });
  }
  return [...found.values()];
}

// Where a frame sits on the canvas is not a design change; its size, content, styling and inner layout are.
// Every box is re-measured from the frame's own top-left corner, so moving the frame moves nothing it holds.
const CANVAS_ONLY = new Set(['absoluteRenderBounds', 'relativeTransform', 'x', 'y']);
const stable = (node, origin, top = true) => {
  if (Array.isArray(node)) return node.map((n) => stable(n, origin, false));
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const k of Object.keys(node).sort()) {
    if (top && CANVAS_ONLY.has(k)) continue;
    if (k === 'absoluteRenderBounds') continue;
    const box = node[k];
    out[k] = k === 'absoluteBoundingBox' && box ? { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height } : stable(box, origin, false);
  }
  return out;
};
// Bumped when the fingerprint rules change, so an old fingerprint is re-recorded instead of read as a design change.
export const FINGERPRINT_VERSION = 2;
// A short hash of the frame's own content, so two looks can be compared without storing the frame.
export const frameFingerprint = (node) => {
  const origin = { x: node?.absoluteBoundingBox?.x ?? 0, y: node?.absoluteBoundingBox?.y ?? 0 };
  return createHash('sha256').update(JSON.stringify(stable(node, origin))).digest('hex').slice(0, 16);
};

// What changed, for the flag: who saved the newest version since the issue was ready, when, and its label.
// Null when the frame is unchanged, or on the first look, which only records the fingerprint.
export function designChange({ seen, now, versions, since, name }) {
  if (!seen || seen === now) return null;
  const newest = [...versions].filter((v) => v.created_at > since).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return { frame: name, by: newest?.user?.handle ?? 'someone', at: newest?.created_at ?? null, label: newest?.label ?? '' };
}

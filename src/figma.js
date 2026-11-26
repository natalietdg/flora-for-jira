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

// Where a frame sits on the canvas is not a design change; its size, content and styling are.
const PLACEMENT = new Set(['absoluteBoundingBox', 'absoluteRenderBounds', 'relativeTransform', 'x', 'y']);
const stable = (node, top = true) => {
  if (Array.isArray(node)) return node.map((n) => stable(n, false));
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const k of Object.keys(node).sort()) {
    if (top && PLACEMENT.has(k)) out[k] = k === 'absoluteBoundingBox' ? { width: node[k].width, height: node[k].height } : undefined;
    else out[k] = stable(node[k], false);
  }
  return out;
};
// A short hash of the frame's own content, so two looks can be compared without storing the frame.
export const frameFingerprint = (node) => createHash('sha256').update(JSON.stringify(stable(node))).digest('hex').slice(0, 16);

// What changed, for the flag: who saved the newest version since the issue was ready, when, and its label.
// Null when the frame is unchanged, or on the first look, which only records the fingerprint.
export function designChange({ seen, now, versions, since, name }) {
  if (!seen || seen === now) return null;
  const newest = [...versions].filter((v) => v.created_at > since).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return { frame: name, by: newest?.user?.handle ?? 'someone', at: newest?.created_at ?? null, label: newest?.label ?? '' };
}

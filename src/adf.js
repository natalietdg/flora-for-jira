// Atlassian Document Format in, the markdown Petal's parsers read out. Bold survives as **…** so a leading label is found;
// everything else is plain text, one paragraph per line.
import { LABEL } from './states.js';

const strong = (node) => (node.marks ?? []).some((m) => m.type === 'strong');
// The first paragraph opens with a bold state label ("**Decided:**"); a bold "**Note:**" is the author's own words.
const opensWithLabel = (head) => head?.type === 'paragraph' && head.content?.[0]?.type === 'text' && strong(head.content[0]) && /:$/.test(head.content[0].text ?? '') && LABEL.test(`**${head.content[0].text}**`);
const trimStart = (tail) => { if (tail[0]?.type === 'text') tail[0] = { ...tail[0], text: (tail[0].text ?? '').replace(/^\s+/, '') }; if (tail[0]?.type === 'text' && !tail[0].text) tail.shift(); };

function inline(node) {
  if (node.type === 'text') return strong(node) ? `**${node.text}**` : node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text ?? '';
  if (node.type === 'emoji') return node.attrs?.text ?? '';
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';
  return (node.content ?? []).map(inline).join('');
}

function block(node) {
  switch (node.type) {
    case 'paragraph': return inline(node);
    case 'heading': return `## ${inline(node)}`;
    case 'codeBlock': return `\`\`\`\n${(node.content ?? []).map((n) => n.text ?? '').join('')}\n\`\`\``;
    case 'bulletList': case 'orderedList': return (node.content ?? []).map((item) => `- ${(item.content ?? []).map(block).join(' ')}`).join('\n');
    case 'blockquote': return (node.content ?? []).map((n) => `> ${block(n)}`).join('\n');
    case 'rule': return '';
    default: return (node.content ?? []).map(block).join('\n');
  }
}

export function adfToMarkdown(doc) {
  if (!doc || typeof doc !== 'object') return typeof doc === 'string' ? doc : '';
  return (doc.content ?? []).map(block).filter((line) => line !== '').join('\n\n').replace(/\*\*\*\*/g, '');
}

// Mark as… blank: the comment without its opening bold label, the rest of the body unchanged.
export function unlabelParagraph(doc) {
  const content = Array.isArray(doc?.content) ? doc.content : [];
  const [head, ...rest] = content;
  if (!opensWithLabel(head)) return { version: 1, type: 'doc', content };
  const tail = head.content.slice(1);
  trimStart(tail);
  return { version: 1, type: 'doc', content: [{ ...head, content: tail }, ...rest] };
}

// The label as the comment's first paragraph: "**Decided:** " in bold, then the original body unchanged.
export function labelParagraph(label, doc) {
  const first = { type: 'paragraph', content: [{ type: 'text', text: `${label}:`, marks: [{ type: 'strong' }] }, { type: 'text', text: ' ' }] };
  const content = Array.isArray(doc?.content) ? doc.content : [];
  const [head, ...rest] = content;
  // A comment that already opens with a label gets it replaced, never stacked.
  if (opensWithLabel(head)) {
    const tail = head.content.slice(1);
    trimStart(tail); // the old label's own spacer, not stacked twice
    return { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [...first.content, ...tail] }, ...rest] };
  }
  if (head?.type === 'paragraph') return { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [...first.content, ...(head.content ?? [])] }, ...rest] };
  return { version: 1, type: 'doc', content: [first, ...content] };
}

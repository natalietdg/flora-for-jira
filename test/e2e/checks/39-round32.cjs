// Round 32 (Flora): the spec line's "Why this" is a 24 px target on a laptop and 32 px on a phone.
const heights = (page, selector) => page.$$eval(selector, (nodes) => nodes.filter((n) => n.offsetParent !== null).map((n) => Math.round(n.getBoundingClientRect().height)));

module.exports = [
  { name: 'r32-F5 Why this on every spec-line row is at least 24 px', route: '?demo=prd', viewport: [1280, 800], run: async (page, t) => {
    const h = await heights(page, '.prd-row .row-link');
    t.expect(h.length >= 3 && h.every((x) => x >= 24), 'Why this ≥ 24 px', h);
  } },
  { name: 'r32-F5 Why this is at least 32 px on a phone', route: '?demo=prd', viewport: [390, 844], run: async (page, t) => {
    const h = await heights(page, '.prd-row .row-link');
    t.expect(h.length >= 3 && h.every((x) => x >= 32), 'Why this ≥ 32 px', h);
  } },
];

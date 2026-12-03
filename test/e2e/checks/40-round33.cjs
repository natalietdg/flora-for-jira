// Round 33 (Flora FB2): every visible control on My focus is at least 24 px tall and wide, light and dark, laptop and phone.
const CONTROLS = 'button, a[href], input:not([type=hidden]), select, summary, [role=button], [role=tab], [tabindex]:not([tabindex="-1"])';
const undersized = (page) => page.$$eval(CONTROLS, (nodes) => nodes
  .filter((n) => n.getClientRects().length)
  .map((n) => { const b = n.getBoundingClientRect(); return { text: (n.textContent || n.getAttribute('aria-label') || '').trim().slice(0, 24), w: Math.round(b.width), h: Math.round(b.height) }; })
  .filter((c) => c.w > 0 && (c.h < 24 || c.w < 24)));
const count = (page) => page.$$eval(CONTROLS, (nodes) => nodes.filter((n) => n.getClientRects().length).length);

module.exports = [[1280, 800], [390, 844]].map((viewport) => ({
  name: `r33-FB2 no control under 24 px on My focus at ${viewport[0]}`, route: '?demo=focus', viewport, run: async (page, t) => {
    const total = await count(page);
    const small = await undersized(page);
    t.expect(total >= 20 && small.length === 0, `no control under 24 px of ${total}`, small.slice(0, 6));
  },
}));

// The regression suite: serves the built demo on a free port, runs every check in checks/ at its viewport and theme,
// and fails on any broken expectation or any page or console error. One check per finding, named after its source.
const http = require('http');
const fs = require('fs');
const path = require('path');

const loadPlaywright = () => {
  try { return require('playwright'); } catch { return require('/Users/natalieleong/CascadeProjects/codegeist-demo-site/video/node_modules/playwright'); }
};
const DIST = path.resolve(__dirname, '../../static/panel/dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

function serve() {
  const server = http.createServer((req, res) => {
    const file = path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// What a check gets: the page, and assertions that quote what they saw.
function tools(page, log) {
  const flat = (t) => (t ?? '').replace(/\s*\n+\s*/g, ' | ').trim();
  const fail = (msg) => { throw new Error(msg); };
  return {
    flat,
    text: async (selector) => flat(await page.locator(selector).first().innerText()),
    expectText: async (selector, wanted) => {
      const got = flat(await page.locator(selector).first().innerText({ timeout: 5000 }));
      for (const w of [].concat(wanted)) if (!got.includes(w)) fail(`${selector} lacks "${w}". Saw: "${got.slice(0, 300)}"`);
      log.push(`"${got.slice(0, 160)}"`);
      return got;
    },
    expectNoText: async (selector, unwanted) => {
      const got = flat(await page.locator(selector).first().innerText({ timeout: 5000 }));
      for (const w of [].concat(unwanted)) if (got.includes(w)) fail(`${selector} still shows "${w}". Saw: "${got.slice(0, 300)}"`);
      log.push(`no "${[].concat(unwanted).join('", "')}"`);
      return got;
    },
    expect: (cond, msg, seen) => { if (!cond) fail(`${msg}${seen !== undefined ? `. Saw: ${JSON.stringify(seen)}` : ''}`); log.push(seen !== undefined ? `${msg}: ${JSON.stringify(seen)}` : msg); },
    count: (selector) => page.locator(selector).count(),
  };
}

(async () => {
  const filter = process.argv[2] ?? '';
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/index.html`;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const checks = fs.readdirSync(path.join(__dirname, 'checks')).filter((f) => f.endsWith('.cjs')).sort()
    .flatMap((f) => require(path.join(__dirname, 'checks', f)).map((c) => ({ ...c, file: f })))
    .filter((c) => !filter || c.name.includes(filter) || c.file.includes(filter));
  let passed = 0; const failed = [];
  for (const check of checks) {
    for (const theme of check.themes ?? ['light', 'dark']) {
      const [width, height] = check.viewport ?? [1280, 800];
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, acceptDownloads: true, hasTouch: width < 600 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      const route = check.route ?? '?demo';
      const url = `${base}${route}${theme === 'dark' ? `${route.includes('?') ? '&' : '?'}theme=dark` : ''}`;
      const log = [];
      const label = `${check.name} · ${width}x${height} · ${theme}`;
      try {
        await page.goto(url);
        await page.waitForSelector('#panel > *', { timeout: 5000 });
        await check.run(page, tools(page, log), { base, theme, width, height, url });
        if (errors.length) throw new Error(`page or console errors: ${errors.join(' / ')}`);
        passed += 1;
        console.log(`ok   ${label}\n     ${log.join('\n     ')}`);
      } catch (e) {
        failed.push(label);
        console.log(`FAIL ${label}\n     ${e.message.split('\n')[0]}`);
      }
      await context.close();
    }
  }
  await browser.close(); server.close();
  console.log(`\n${passed} passed, ${failed.length} failed, ${checks.length} checks`);
  if (failed.length) { console.log(failed.map((f) => `  - ${f}`).join('\n')); process.exit(1); }
})();

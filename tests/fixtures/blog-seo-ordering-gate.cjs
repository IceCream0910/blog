// Deterministic gates from the independent race.cjs and snapshot.cjs controls.
const fs = require('node:fs/promises');
const { syncBuiltinESMExports } = require('node:module');
const { createHash } = require('node:crypto');
const { basename, dirname, join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { post, first, second } = require('./blog-seo-notion.cjs');

const gate = process.env.BLOG_SEO_ORDERING_GATE;
const kind = process.env.BLOG_SEO_ORDERING_KIND;
const key = createHash('sha256').update(`blog-catalog-observations/v1/${post}`).digest('hex');
let held = false;

async function hold(at) {
  held = true;
  await fs.writeFile(join(gate, 'ready'), String(at));
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await fs.access(join(gate, 'release')).then(() => true, () => false)) return;
    await delay(100);
  }
  throw new Error('Ordering regression did not release its gate');
}

if (kind === 'persist') {
  const rename = fs.rename;
  fs.rename = async (from, to) => {
    if (!held && (basename(to) === key || basename(dirname(to)) === `${key}.observations`)) {
      await hold(JSON.parse(await fs.readFile(from, 'utf8')).at);
    }
    return rename(from, to);
  };
  syncBuiltinESMExports();
} else {
  const fetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    const target = kind.startsWith('catalog')
      ? url.includes('api.notion.com/v1/databases/') && url.endsWith('/query')
      : url.endsWith('/loadPageChunk');
    const sentAt = Date.now();
    if (target && (kind.startsWith('catalog-ineligible') || kind === 'catalog-missing-tail')) {
      const request = JSON.parse(options.body);
      if (!held) {
        await hold(sentAt);
        return Response.json({ results: [second], has_more: true, next_cursor: 'ineligible-tail' });
      }
      if (request.start_cursor !== 'ineligible-tail') throw new Error('Expected ineligible tail cursor');
      const row = kind === 'catalog-missing-tail' ? null
        : { ...first, properties: { ...first.properties, 이름: { title: [] } } };
      await fs.writeFile(join(gate, 'later-page'), JSON.stringify({ sentAt, hasMore: false, id: row?.id ?? null }));
      return Response.json({ results: row ? [row] : [], has_more: false });
    }
    if (!held && target && kind.endsWith('-retry')) {
      await hold(sentAt);
      // The anonymous client enforces a 60-second 429 cooldown beyond the body
      // deadline. Its 503 retry is observable within that same deadline.
      const status = kind === 'catalog-retry' ? 429 : 503;
      return Response.json({}, { status, headers: { 'Retry-After': '0' } });
    }
    const response = await fetch(input, options);
    if (target && kind.endsWith('-retry')) {
      await fs.writeFile(join(gate, 'retry'), JSON.stringify({ sentAt, status: response.status }));
    } else if (!held && target) await hold(Date.now());
    return response;
  };
}

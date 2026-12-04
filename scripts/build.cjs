const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { loadEnvConfig } = require('@next/env');
const ts = require('typescript');
const { buildInteractive } = require('./build-interactive.cjs');

// Load the same server utilities that Next uses, before its workers start.
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(
  readFileSync(filename, 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText, filename);
const { getNotionPage, isNotionNotFound } = require('../utils/get-notion-page.ts');
const { drainNotionPrerenderQueue } = require('../utils/notion-prerender-queue.ts');
const { catalogEntries, getBlogRows, isBlogRoot, postCard, resolveBlogCollectionId } = require('../utils/public-posts.ts');
const unavailableHome = { list: [], available: false };

const REQUEST_GAP_MS = 500;
const ATTEMPT_MS = 12_000;
const DEFAULT_BUDGET_MS = 120_000;

async function preparePosts(dir) {
  if (!process.env.NOTION_API_KEY) {
    console.warn('[Notion prerender] No database key; posts will render on demand.');
    return { paths: [], home: unavailableHome };
  }
  const configuredBudget = Number(process.env.NOTION_PRERENDER_BUDGET_MS);
  const budget = Number.isSafeInteger(configuredBudget) && configuredBudget > 0
    ? Math.min(configuredBudget, 600_000) : DEFAULT_BUDGET_MS;
  const deadline = Date.now() + budget;
  let posts;
  let collectionId;
  try {
    const { results, rowStartedAt } = await getBlogRows(AbortSignal.timeout(Math.min(budget, ATTEMPT_MS)));
    posts = new Map(catalogEntries(results, rowStartedAt).map((entry) => [entry.post.id, entry]));
  } catch (error) {
    console.warn('[Notion prerender] Could not load the post list; posts will render on demand.', error.status || error.name);
    return { paths: [], home: unavailableHome };
  }
  let nextRequest = Date.now() + REQUEST_GAP_MS;
  if (posts.size && Date.now() < deadline) {
    try {
      collectionId = await resolveBlogCollectionId(AbortSignal.timeout(Math.min(deadline - Date.now(), ATTEMPT_MS)));
    } catch (error) {
      console.warn('[Notion prerender] Could not resolve the public collection.', error.status || error.name);
    }
  }
  const beforeRequest = async (signal) => {
    await sleep(Math.max(0, nextRequest - Date.now()), undefined, { signal });
    signal.throwIfAborted();
    nextRequest = Date.now() + REQUEST_GAP_MS;
  };
  const denied = new Set();
  const prepared = await drainNotionPrerenderQueue([...posts.keys()], async (id, signal) => {
    let recordMap;
    try {
      recordMap = await getNotionPage(id, { signal, beforeRequest });
    } catch (error) {
      if (isNotionNotFound(error)) denied.add(id);
      throw error;
    }
    signal.throwIfAborted();
    const { row, post, startedAt: catalogVerifiedAt } = posts.get(id);
    const properties = row.properties ?? {};
    const key = Object.keys(properties).find((name) => name.toLowerCase().replace(/_/g, '') === 'aisummary');
    const cachedSummary = properties[key]?.rich_text?.map((part) => part.plain_text || '').join('') || '';
    if (!isBlogRoot(recordMap, id, collectionId)) {
      if (collectionId) denied.add(id);
      throw Object.assign(new Error('Not a public blog post'), { status: 404 });
    }
    await writeFile(join(dir, `${id}.json`), JSON.stringify({ recordMap, cachedSummary, blogPost: post, catalogVerifiedAt }), { signal });
  }, {
    deadline, attemptMs: ATTEMPT_MS, maxAttempts: 3, wait: sleep,
    onFailure: (id, error) => console.warn(`[Notion prerender] Attempt failed for ${id} (${error.statusCode || error.status || error.name}).`),
  });
  console.log(`[Notion prerender] Prepared ${prepared.length}/${posts.size} posts. Remaining posts will render on demand.`);
  const verified = new Set(prepared);
  const homeIds = [...posts.keys()];
  const available = homeIds.every((id) => verified.has(id) || denied.has(id));
  return { paths: prepared, home: {
    available,
    list: homeIds.filter((id) => verified.has(id)).map((id) => postCard(posts.get(id))),
  } };
}

async function main() {
  await buildInteractive();
  process.env.NODE_ENV ||= 'production';
  loadEnvConfig(process.cwd());
  const dir = await mkdtemp(join(tmpdir(), 'blog-notion-prerender-'));
  try {
    const { paths, home } = await preparePosts(dir);
    await writeFile(join(dir, 'paths.json'), JSON.stringify(paths));
    await writeFile(join(dir, 'home.json'), JSON.stringify(home));
    const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'build', '--turbopack', ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: { ...process.env, NOTION_PRERENDER_DIR: dir },
    });
    const [code] = await once(child, 'exit');
    process.exitCode = code ?? 1;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

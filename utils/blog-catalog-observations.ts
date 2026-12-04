import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import type { IncrementalCache } from 'next/dist/server/lib/incremental-cache';
import type { CachedRouteKind, IncrementalCacheKind } from 'next/dist/server/response-cache';
import type { RouteKind } from 'next/dist/server/route-kind';
import { notionId } from './blog-urls';

// These records only veto stale eligibility. They never authorize publication.
// Retain a veto for the maximum age of the default Pages ISR artifact.
const RETENTION_SECONDS = 365 * 24 * 60 * 60;
const MAX_IDS = 25_000;
const WRITE_BATCH = 12;
const OBSERVATION_FILE = /^\d{16}-[a-f0-9-]{36}\.json$/;
const localVetoes = new Map<string, number>();
type Observation = { at: number; ids?: string[] };
type FilesystemCache = { serverDistDir?: string; flushToDisk?: boolean };

export function catalogCache() {
  return (globalThis as typeof globalThis & { __incrementalCache?: IncrementalCache }).__incrementalCache;
}

function key(name: string) {
  return createHash('sha256').update(`blog-catalog-observations/v1/${name}`).digest('hex');
}

function localCache(cache: IncrementalCache) {
  const handler = (cache as unknown as { cacheHandler?: FilesystemCache }).cacheHandler;
  const injected = globalThis[Symbol.for('@next/cache-handlers')]?.FetchCache;
  if (!cache.hasCustomCacheHandler && !injected && handler?.serverDistDir) {
    return { dir: join(dirname(handler.serverDistDir), 'cache', 'blog-catalog-observations'), writable: handler.flushToDisk };
  }
}

async function committedFiles(dir: string) {
  return readdir(dir).catch((error) => {
    if (error?.code === 'ENOENT') return [];
    throw error;
  });
}

async function readLocal(file: string): Promise<Observation | undefined> {
  const dir = `${file}.observations`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const newest = (await committedFiles(dir)).filter((name) => OBSERVATION_FILE.test(name)).sort().at(-1);
    try {
      const observation = JSON.parse(await readFile(newest ? join(dir, newest) : file, 'utf8'));
      // A legacy single-file observation can be newer during rollout.
      if (!newest) return observation;
      const legacy = await readFile(file, 'utf8').then(JSON.parse).catch((error) => {
        if (error?.code === 'ENOENT') return undefined;
        throw error;
      });
      return legacy?.at > observation.at ? legacy : observation;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      if (!newest) return;
      // Collection may remove the listed file after a newer file was published.
    }
  }
  throw new Error('Blog catalog observations changed repeatedly during read');
}

async function writeLocal(file: string, observation: Observation) {
  const dir = `${file}.observations`;
  await mkdir(dir, { recursive: true });
  const name = `${String(observation.at).padStart(16, '0')}-${randomUUID()}.json`;
  const temporary = join(dir, `${name}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(observation));
    // An older writer has a different destination even if paused before rename.
    await rename(temporary, join(dir, name));
  } finally {
    await unlink(temporary).catch(() => {});
  }
  const entries = await committedFiles(dir);
  const newest = entries.filter((entry) => OBSERVATION_FILE.test(entry)).sort().at(-1);
  const expired = Date.now() - RETENTION_SECONDS * 1000;
  // Only collect records dominated by a committed successor. Concurrent
  // collectors can replace that successor only with a greater committed record.
  for (const entry of entries) {
    const superseded = OBSERVATION_FILE.test(entry) && entry < newest;
    const expiredTemporary = entry.endsWith('.tmp') && OBSERVATION_FILE.test(entry.slice(0, -4)) &&
      Number(entry.slice(0, 16)) < expired;
    if (superseded || expiredTemporary) await unlink(join(dir, entry)).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  }
}

async function read(cache: IncrementalCache | undefined, name: string): Promise<Observation | undefined> {
  if (!cache) return;
  const cacheKey = key(name);
  // next start's filesystem handler also has an in-process LRU. For these
  // vetoes consult the shared disk copy first so another origin's write wins.
  const local = localCache(cache);
  let observation: Observation;
  if (local) {
    observation = await readLocal(join(local.dir, cacheKey));
  } else {
    const stored = await cache.get(cacheKey, {
      kind: 'FETCH' as IncrementalCacheKind.FETCH, revalidate: RETENTION_SECONDS,
    });
    if (stored?.value?.kind !== 'FETCH') return;
    observation = JSON.parse(stored.value.data.body);
  }
  if (Number.isFinite(observation?.at) && Date.now() - observation.at <= RETENTION_SECONDS * 1000) return observation;
}

async function write(cache: IncrementalCache, name: string, observation: Observation) {
  const cacheKey = key(name);
  const local = localCache(cache);
  if (local) {
    if (!local.writable) return;
    await writeLocal(join(local.dir, cacheKey), observation);
    return;
  }
  // Generic Fetch Cache has no compare-and-set. Its adapter controls ordering.
  await cache.set(cacheKey, {
    kind: 'FETCH' as CachedRouteKind.FETCH,
    data: { body: JSON.stringify(observation), headers: {}, status: 200, url: '' },
    revalidate: RETENTION_SECONDS,
  }, { fetchCache: true });
}

export async function catalogDenies(cache: IncrementalCache | undefined, id: string, verifiedAt: number) {
  const local = localVetoes.get(id);
  if (local !== undefined && local >= verifiedAt && Date.now() - local <= RETENTION_SECONDS * 1000) return true;
  try {
    const denial = await read(cache, id);
    return !!denial && denial.at >= verifiedAt;
  } catch (error) {
    console.error('Cannot read the blog catalog veto:', error);
    return true;
  }
}

export async function rememberCatalogDenial(cache: IncrementalCache | undefined, id: string, at: number) {
  if ((localVetoes.get(id) ?? 0) < at) localVetoes.set(id, at);
  if (localVetoes.size > MAX_IDS) localVetoes.delete(localVetoes.keys().next().value);
  if (cache) {
    try {
      const denial = await read(cache, id);
      if (!denial || denial.at < at) await write(cache, id, { at });
    } catch (error) {
      console.error('Cannot persist the blog catalog veto:', error);
    }
  }
}

export async function readCanonicalBlogProps(cache: IncrementalCache | undefined, id: string) {
  const previous = await cache?.get(`/${id}`, {
    route: { kind: 'PAGES' as RouteKind.PAGES, sourceRoute: '/[pageId]' },
    kind: 'PAGES' as IncrementalCacheKind.PAGES,
    isFallback: false,
  });
  if (previous?.value?.kind === 'PAGES') {
    return (previous.value.pageData as { pageProps?: { pageId?: string; blogPost?: { id: string }; catalogVerifiedAt?: number; recordMap?: unknown } })?.pageProps;
  }
}

export async function isKnownCatalogId(cache: IncrementalCache | undefined, id: string) {
  return !!cache?.prerenderManifest.routes[`/${id}`] ||
    !!(await read(cache, 'membership'))?.ids?.includes(id) ||
    (await readCanonicalBlogProps(cache, id))?.blogPost?.id === id;
}

export async function rememberCatalogMembership(
  cache: IncrementalCache | undefined, ids: Set<string>, at: number,
  denialAt: (id: string) => number | undefined = () => at,
) {
  if (!cache) return;
  const previous = await read(cache, 'membership').catch((error) => {
    console.error('Cannot read prior blog catalog membership:', error);
    return undefined;
  });
  const known = new Set<string>(previous?.ids ?? []);
  for (const path of Object.keys(cache.prerenderManifest.routes)) {
    const id = notionId(path.slice(1));
    if (id) known.add(id);
  }
  const tracked = new Set(ids);
  const removed: { id: string; at: number }[] = [];
  for (const id of known) {
    if (ids.has(id)) continue;
    const deniedAt = denialAt(id);
    if (deniedAt === undefined) tracked.add(id);
    else removed.push({ id, at: deniedAt });
  }
  for (let start = 0; start < removed.length; start += WRITE_BATCH) {
    await Promise.all(removed.slice(start, start + WRITE_BATCH).map(({ id, at }) => rememberCatalogDenial(cache, id, at)));
  }
  // Membership is a list of candidates for future revocation, not eligibility.
  if (tracked.size <= MAX_IDS && (!previous || previous.at < at)) {
    await write(cache, 'membership', { at, ids: [...tracked] }).catch((error) => {
      console.error('Cannot persist blog catalog membership:', error);
    });
  }
}

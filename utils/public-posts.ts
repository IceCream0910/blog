import { NotionAPI } from 'notion-client';
import { blockValue } from './backlink-graph';
import { notionId } from './blog-urls';
import { getDatabase } from './get-database';
import { getPublicPageRoot, isNotionNotFound } from './get-notion-page';
import { deniesRead, hasReadRole } from './public-notion-records';
import { catalogCache, catalogDenies, isKnownCatalogId, rememberCatalogDenial, rememberCatalogMembership } from './blog-catalog-observations';

export const POST_DATABASE_ID = '1a346171ed574b0a9c1c3f5a29b39919';
const DATABASE_UUID = notionId(POST_DATABASE_ID);
const REVALIDATE_MS = 10_000;

export type BlogPost = {
  id: string;
  title: string;
  category: string;
  tags: string[];
  published: string | null;
  modified: string | null;
};

export function notionDate(value: unknown): string | null {
  if (typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null;
  const day = new Date(value.slice(0, 10));
  const time = new Date(value);
  if (!Number.isFinite(time.valueOf()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  return value.length === 10 ? value : time.toISOString();
}

function catalogPageId(row: any) {
  const id = notionId(row?.id);
  return id && row.object === 'page' && row.parent?.type === 'database_id' &&
    notionId(row.parent.database_id) === DATABASE_UUID ? id : undefined;
}

function catalogTitle(row: any) {
  const parts = row.properties?.이름?.title;
  if (!Array.isArray(parts)) return;
  const text = parts.map((part) => part?.plain_text ?? part?.text?.content);
  if (text.some((part) => typeof part !== 'string')) return;
  return text.join('').trim();
}

export function blogRow(row: any): BlogPost | null {
  const id = catalogPageId(row);
  if (!id || row.archived || row.in_trash) return null;
  const props = row.properties;
  const title = catalogTitle(row);
  if (!title) return null;
  return {
    id,
    title,
    category: props.카테고리?.select?.name || '',
    tags: Array.isArray(props.태그?.multi_select) ? props.태그.multi_select.map((tag) => tag?.name).filter(Boolean) : [],
    published: notionDate(props.작성일?.date?.start),
    modified: notionDate(row.last_edited_time),
  };
}

export function isBlogRoot(recordMap: any, id: string, collectionId?: string) {
  const entry = recordMap?.block?.[id];
  const root = blockValue(entry);
  const parentId = notionId(root?.parent_id);
  if (!hasReadRole(entry) || notionId(root?.id) !== id || root.type !== 'page' || root.alive === false ||
    root.parent_table !== 'collection' || !parentId) return false;
  if (parentId === DATABASE_UUID || parentId === collectionId) return true;
  const collection = blockValue(recordMap.collection?.[parentId]);
  return notionId(collection?.id) === parentId && collection.alive !== false &&
    collection.parent_table === 'block' && notionId(collection.parent_id) === DATABASE_UUID;
}

type CatalogEntry = { row: any; post: BlogPost; startedAt: number };
export const BLOG_PAGE_SIZE = 12;
const RECENT_LIMIT = 25;
const PROBE_CONCURRENCY = 3;
const PROOF_MS = 300_000;
const positive = new Map<string, { post: BlogPost; parentId: string; expires: number; verifiedAt: number }>();
let latestCatalog: ReturnType<typeof catalogSnapshot>;
export type PublicPostCard = BlogPost & { cover: any; icon: any };
export const postCard = ({ row, post }: CatalogEntry): PublicPostCard =>
  ({ ...post, cover: row.cover ?? null, icon: row.icon ?? null });

export function getBlogRows(signal?: AbortSignal) {
  return getDatabase(POST_DATABASE_ID, {
    sorts: [{ property: 'cwqu', direction: 'descending' }],
  }, signal, { restartOnThrottle: true });
}

export function catalogEntries(rows: any[], rowStartedAt: Map<any, number>) {
  return catalogSnapshot(rows, rowStartedAt, 0).rows;
}

export function catalogSnapshot(rows: any[], rowStartedAt: Map<any, number>, catalogStartedAt: number) {
  const entries = new Map<string, CatalogEntry>();
  const represented = new Set<string>();
  const explicitIneligibleAt = new Map<string, number>();
  for (const row of rows) {
    const id = notionId(row?.id);
    if (!id) continue;
    represented.add(id);
    const post = blogRow(row);
    const startedAt = rowStartedAt.get(row);
    if (post) {
      if (!entries.has(id)) entries.set(id, { post, row, startedAt });
    } else if (catalogPageId(row) && (row.archived === true || row.in_trash === true || catalogTitle(row) === '') &&
      Number.isFinite(startedAt)) {
      explicitIneligibleAt.set(id, Math.max(explicitIneligibleAt.get(id) ?? 0, startedAt));
    }
  }
  const eligible = [...entries.values()].sort((left, right) =>
    (right.post.published ?? '').localeCompare(left.post.published ?? '') || left.post.id.localeCompare(right.post.id));
  return {
    rows: eligible,
    byId: entries,
    denialAt(id: string) {
      // Pagination can repeat a row across revisions. A valid eligible entry
      // wins within this traversal, preserving existing deduplication.
      if (entries.has(id)) return;
      return explicitIneligibleAt.get(id) ?? (represented.has(id) ? undefined : catalogStartedAt);
    },
  };
}

function cacheCatalog<T>(load: () => Promise<T>) {
  let cached: { catalog: T; expires: number } | undefined;
  let pending: Promise<T> | undefined;
  return () => {
    if (cached && Date.now() < cached.expires) return Promise.resolve(cached.catalog);
    pending ??= load().then((catalog) => {
      cached = { catalog, expires: Date.now() + REVALIDATE_MS };
      return catalog;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}

const getCatalog = cacheCatalog(async () => {
  const cache = catalogCache();
  const catalog = await getBlogRows(AbortSignal.timeout(10_000));
  const snapshot = catalogSnapshot(catalog.results, catalog.rowStartedAt, catalog.startedAt);
  latestCatalog = snapshot;
  const observedAt = Date.now();
  for (const [id, proof] of positive) {
    const deniedAt = snapshot.denialAt(id);
    if ((deniedAt !== undefined && proof.verifiedAt <= deniedAt) || proof.expires <= observedAt) positive.delete(id);
  }
  await rememberCatalogMembership(cache, new Set(snapshot.byId.keys()), catalog.startedAt, snapshot.denialAt);
  return { ...snapshot, observedAt };
});

export async function resolveBlogCollectionId(signal: AbortSignal) {
  const notion = new NotionAPI();
  const result = await notion.getBlocks([DATABASE_UUID], { signal, retry: 0 });
  if (!result?.recordMap?.block) throw new Error('Incomplete public Notion database response');
  const entry = result.recordMap.block[DATABASE_UUID];
  const database = blockValue(entry);
  const id = notionId(database?.format?.collection_pointer?.id ?? database?.collection_id);
  if (!hasReadRole(entry) || database?.id !== DATABASE_UUID || database.alive === false ||
    !['collection_view_page', 'collection_view'].includes(database.type) || !id) {
    throw new Error('Unverified public Notion database collection');
  }
  return id;
}

let latestCollection: string | undefined;
export const getBlogCollectionId = cacheCatalog(async () => {
  const id = await resolveBlogCollectionId(AbortSignal.timeout(10_000));
  if (latestCollection && latestCollection !== id) {
    positive.clear();
    bodyProofs.clear();
  }
  latestCollection = id;
  return id;
});

async function checkBlogPost(id: string, recordMap: any, cache = catalogCache(), bodyStartedAt = Date.now()) {
  const { byId, observedAt, denialAt } = await getCatalog();
  const entry = byId.get(id);
  if (!entry) {
    const deniedAt = denialAt(id);
    if (deniedAt === undefined) return { post: null, verifiedAt: 0, indeterminate: true };
    if (recordMap) await revokeBlogPost(id, cache, deniedAt);
    return null;
  }
  const { post, startedAt } = entry;
  if (!recordMap) return await catalogDenies(cache, id, startedAt) ? null : { post, verifiedAt: startedAt };
  const verifiedAt = Math.min(bodyStartedAt, startedAt);
  if (!isBlogRoot(recordMap, id) && !isBlogRoot(recordMap, id, await getBlogCollectionId())) {
    await revokeBlogPost(id, cache, bodyStartedAt);
    return null;
  }
  if (await catalogDenies(cache, id, verifiedAt)) return null;
  if (latestCatalog.byId !== byId) return checkBlogPost(id, recordMap, cache, bodyStartedAt);
  const parentId = notionId(blockValue(recordMap.block[id]).parent_id);
  const proof = { post, parentId, expires: observedAt + PROOF_MS, verifiedAt };
  if (parentId) positive.set(id, proof);
  rememberBodyProof(id, true, post.modified, bodyStartedAt);
  return proof;
}

export async function findBlogPost(id: string, recordMap?: any, bodyStartedAt?: number) {
  return (await checkBlogPost(id, recordMap, undefined, bodyStartedAt))?.post ?? null;
}

export async function revokeBlogPost(id: string, cache = catalogCache(), at = Date.now()) {
  const proof = positive.get(id);
  if (proof && proof.verifiedAt <= at) positive.delete(id);
  const body = bodyProofs.get(id);
  if (body?.ok && body.at <= at) bodyProofs.delete(id);
  const known = latestCatalog?.byId.has(id) || await isKnownCatalogId(cache, id).catch((error) => {
    console.error('Cannot check prior blog membership:', error);
    return false;
  });
  if (known) await rememberCatalogDenial(cache, id, at);
}

export function isTransientBlogMetadataError(error: any) {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status;
  return status === 429 || (status >= 500 && status < 600) ||
    error?.name === 'TimeoutError' || error?.name === 'AbortError' || error instanceof TypeError;
}

export function matchesPriorBlogRoot(id: string, recordMap: any, priorMap: any, verifiedAt: number) {
  const parentId = notionId(blockValue(priorMap?.block?.[id])?.parent_id);
  const deniedAt = latestCatalog?.denialAt(id);
  return !!parentId && (deniedAt === undefined || deniedAt < verifiedAt) &&
    notionId(blockValue(recordMap.block[id])?.parent_id) === parentId &&
    isBlogRoot(recordMap, id, latestCollection ?? parentId);
}

export async function findIndexableBlogPost(id: string, recordMap: any, cache = catalogCache(), bodyStartedAt = Date.now()) {
  try {
    return await checkBlogPost(id, recordMap, cache, bodyStartedAt);
  } catch (error) {
    const transient = isTransientBlogMetadataError(error);
    const proof = positive.get(id);
    const sameBodyParent = proof && isBlogRoot(recordMap, id, proof.parentId) &&
      notionId(blockValue(recordMap.block[id]).parent_id) === proof.parentId;
    if (transient && sameBodyParent && proof.expires > Date.now()) {
      if (await catalogDenies(cache, id, proof.verifiedAt)) return null;
      return proof;
    }
    if (!sameBodyParent || !transient) positive.delete(id);
    throw error;
  }
}

// Discovery is verified in two stages so list refreshes stay within Notion's
// anonymous rate limits:
// 1. Root records for every row in one syncRecordValues request per 100 rows.
//    Role, alive and parent are checked on every refresh, so unpublishing,
//    archiving or moving a post is still reflected immediately.
// 2. The page endpoint (loadPageChunk) that renders the post. A readable root
//    does not prove the page itself loads (see the "divergent" smoke case), so
//    a successful probe is kept as a body proof until the row is edited.
//    Only unproven rows are probed, instead of every row on every refresh.
const ROOT_BATCH_SIZE = 100;
const BODY_PROOF_MS = 24 * 60 * 60_000;
const BODY_DENIAL_MS = 10 * 60_000;
const MAX_BODY_PROOFS = 2_000;
const HOME_BODY_PROBES = 3;
const bodyProofs = new Map<string, { ok: boolean; modified: string | null; at: number }>();
const pendingProbes = new Map<string, Promise<boolean>>();

function rememberBodyProof(id: string, ok: boolean, modified: string | null, at: number) {
  const existing = bodyProofs.get(id);
  if (existing && existing.modified === modified && existing.at > at) return;
  bodyProofs.delete(id);
  bodyProofs.set(id, { ok, modified, at });
  if (bodyProofs.size > MAX_BODY_PROOFS) bodyProofs.delete(bodyProofs.keys().next().value);
}

function bodyProof({ post }: CatalogEntry, now = Date.now()) {
  const proof = bodyProofs.get(post.id);
  if (!proof || proof.modified !== post.modified) return;
  if (now - proof.at < (proof.ok ? BODY_PROOF_MS : BODY_DENIAL_MS)) return proof;
}

function awaitWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

async function verifyRoots(rows: CatalogEntry[], collectionId: string, signal: AbortSignal, cache: ReturnType<typeof catalogCache>) {
  const notion = new NotionAPI();
  const posts: CatalogEntry[] = [];
  for (let start = 0; start < rows.length; start += ROOT_BATCH_SIZE) {
    const slice = rows.slice(start, start + ROOT_BATCH_SIZE);
    const bodyStartedAt = Date.now();
    // retry: 0 — notion-client otherwise waits out a 60s cooldown on 429.
    const result = await notion.getBlocks(slice.map(({ post }) => post.id), { signal, retry: 0 });
    const block = result?.recordMap?.block;
    if (!block) throw new Error('Incomplete public Notion block response');
    for (const entry of slice) {
      const id = entry.post.id;
      const record = block[id];
      const root = blockValue(record);
      if (deniesRead(record) || root?.alive === false) {
        await revokeBlogPost(id, cache, bodyStartedAt);
        continue;
      }
      if (!hasReadRole(record)) throw new Error('Unverified public Notion page role');
      if (root?.id !== id || root.type !== 'page') throw new Error(`Incomplete Notion page response: ${id}`);
      if (isBlogRoot({ block }, id, collectionId)) posts.push(entry);
      else await revokeBlogPost(id, cache, bodyStartedAt);
    }
  }
  return posts;
}

function probeBody(entry: CatalogEntry, collectionId: string, signal: AbortSignal, cache: ReturnType<typeof catalogCache>) {
  if (signal.aborted) return Promise.reject(signal.reason);
  const id = entry.post.id;
  const key = `${collectionId}:${id}:${entry.post.modified ?? ''}`;
  let pending = pendingProbes.get(key);
  if (!pending) {
    pending = (async () => {
      const bodyStartedAt = Date.now();
      try {
        const recordMap = await getPublicPageRoot(id, AbortSignal.timeout(10_000));
        if (!hasReadRole(recordMap.block[id])) throw new Error('Unverified public Notion page role');
        if (isBlogRoot(recordMap, id, collectionId)) {
          if (await catalogDenies(cache, id, bodyStartedAt)) return false;
          rememberBodyProof(id, true, entry.post.modified, bodyStartedAt);
          return true;
        }
      } catch (error) {
        if (!isNotionNotFound(error)) throw error;
      }
      await revokeBlogPost(id, cache, bodyStartedAt);
      rememberBodyProof(id, false, entry.post.modified, bodyStartedAt);
      return false;
    })().finally(() => {
      if (pendingProbes.get(key) === pending) pendingProbes.delete(key);
    });
    pendingProbes.set(key, pending);
    pending.catch(() => {});
  }
  return awaitWithSignal(pending, signal);
}

/**
 * @param probeLimit Unproven rows to probe. Infinity: every listed row must
 *   carry a body proof and any probe failure fails the whole list (discovery).
 *   Finite: probe failures stop probing, and rows beyond the limit are listed
 *   on their root record alone until a later refresh proves them (home).
 */
async function verifyRows(rows: CatalogEntry[], probeLimit = Infinity) {
  if (!rows.length) return [];
  const collectionId = await getBlogCollectionId();
  const signal = AbortSignal.timeout(12_000);
  const cache = catalogCache();
  const roots = await verifyRoots(rows, collectionId, signal, cache);
  const excluded = new Set<string>();
  const unproven: CatalogEntry[] = [];
  for (const entry of roots) {
    const proof = bodyProof(entry);
    if (!proof) unproven.push(entry);
    else if (!proof.ok) excluded.add(entry.post.id);
  }
  const probes = unproven.slice(0, probeLimit);
  probing: for (let start = 0; start < probes.length; start += PROBE_CONCURRENCY) {
    const batch = probes.slice(start, start + PROBE_CONCURRENCY);
    const results = await Promise.allSettled(batch.map((entry) => probeBody(entry, collectionId, signal, cache)));
    for (const [index, result] of results.entries()) {
      if (result.status === 'fulfilled') {
        if (!result.value) excluded.add(batch[index].post.id);
        continue;
      }
      if (probeLimit === Infinity) throw result.reason;
      console.error('Deferred blog body verification:', result.reason);
      break probing;
    }
  }
  return roots.filter(({ post }) => !excluded.has(post.id));
}

export async function getPublicPosts() {
  return verifyRows((await getCatalog()).rows.slice(0, RECENT_LIMIT));
}

export async function getSitemapCandidates() {
  return [...(await getCatalog()).byId.keys()].sort();
}

export async function getSitemapPosts(ids: string[]) {
  const { byId } = await getCatalog();
  return verifyRows(ids.flatMap((id) => byId.get(id) ?? []));
}

// The home lists every row. Requiring a fresh body probe per row on each ISR
// refresh tripped Notion's 429 and left the page stale, so it probes a few
// unproven rows per refresh (newest first) and converges on later refreshes.
export async function getHomePosts() {
  return verifyRows((await getCatalog()).rows, HOME_BODY_PROBES);
}

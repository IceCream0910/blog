import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BlogPost, PublicPostCard } from './public-posts';

export function readPrerenderedHome(): { list: PublicPostCard[]; available: boolean } | undefined {
  const dir = process.env.NOTION_PRERENDER_DIR;
  if (dir) return JSON.parse(readFileSync(join(dir, 'home.json'), 'utf8'));
}

export function notionPrerenderPaths() {
  const dir = process.env.NOTION_PRERENDER_DIR;
  const ids: string[] = dir ? JSON.parse(readFileSync(join(dir, 'paths.json'), 'utf8')) : [];
  return { paths: ids.map((pageId) => ({ params: { pageId } })), fallback: 'blocking' as const };
}

export function readPrerenderedNotionPage(pageId: string): {
  recordMap: any; cachedSummary: string; blogPost: BlogPost | null; catalogVerifiedAt?: number;
} | undefined {
  const dir = process.env.NOTION_PRERENDER_DIR;
  if (!dir) return;
  try {
    return JSON.parse(readFileSync(join(dir, `${pageId}.json`), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

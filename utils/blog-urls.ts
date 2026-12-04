export const BLOG_ORIGIN = 'https://blog.yuntae.in';
export const BLOG_TITLE = '태인의 Blog';
export const BLOG_DESCRIPTION = '코드, 그리고 그 사이의 생각을 기록합니다.';

const NOTION_ID = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const LEGACY_ID = /([a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

export function notionId(value: unknown): string | undefined {
  if (typeof value !== 'string' || !NOTION_ID.test(value)) return;
  return value.replace(/-/g, '').toLowerCase().replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

export function legacyPageId(value: unknown) {
  return typeof value === 'string' ? notionId(value.match(LEGACY_ID)?.[1]) : undefined;
}

export const postUrl = (id: string) => `${BLOG_ORIGIN}/${id}`;
export const markdownPath = (id: string) => `/markdown/${id}`;
export const socialImageUrl = (id?: string) => `${BLOG_ORIGIN}/api/social-image${id ? `?id=${id}` : ''}`;

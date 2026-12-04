import { BLOG_DESCRIPTION, BLOG_ORIGIN, BLOG_TITLE, markdownPath, postUrl } from './blog-urls';
import { escapeMarkdown } from './post-content';
import type { BlogPost } from './public-posts';

const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

export function xmlText(value: string) {
  return value
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
    .replace(/[&<>"']/g, (char) => ENTITIES[char]);
}

export function sitemapIndexXml(links: string[]) {
  const parts = links.map((part) =>
    `  <sitemap><loc>${BLOG_ORIGIN}/sitemap-${part}.xml</loc></sitemap>`);
  return [XML, '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...parts, '</sitemapindex>', ''].join('\n');
}

export function sitemapXml(posts: BlogPost[], includeHome = true) {
  const entries = posts.map((post) => {
    const date = post.modified;
    return `  <url><loc>${xmlText(postUrl(post.id))}</loc>${date ? `<lastmod>${date}</lastmod>` : ''}</url>`;
  });
  return [
    XML,
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...(includeHome ? [`  <url><loc>${BLOG_ORIGIN}/</loc></url>`] : []),
    ...entries,
    '</urlset>',
    '',
  ].join('\n');
}

export function rssXml(posts: BlogPost[]) {
  return [
    XML,
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '<channel>',
    `  <title>${xmlText(BLOG_TITLE)}</title>`,
    `  <link>${BLOG_ORIGIN}/</link>`,
    `  <atom:link href="${BLOG_ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />`,
    `  <description>${xmlText(BLOG_DESCRIPTION)}</description>`,
    '  <language>ko</language>',
    ...posts.slice(0, 25).map((post) => [
      '  <item>',
      `    <title>${xmlText(post.title)}</title>`,
      `    <link>${xmlText(postUrl(post.id))}</link>`,
      `    <guid isPermaLink="true">${xmlText(postUrl(post.id))}</guid>`,
      post.published && `    <pubDate>${new Date(post.published).toUTCString()}</pubDate>`,
      ...[post.category, ...post.tags].filter(Boolean).map((value) => `    <category>${xmlText(value)}</category>`),
      '  </item>',
    ].filter(Boolean).join('\n')),
    '</channel>',
    '</rss>',
    '',
  ].join('\n');
}

export function llmsText(posts: BlogPost[]) {
  const safeLabel = (value: string) => escapeMarkdown(value).replace(/[\x00-\x1f\x7f]/g, '');
  return [
    `# ${BLOG_TITLE}`,
    '',
    `> ${BLOG_DESCRIPTION}`,
    '',
    '## 사이트',
    '',
    `- [블로그](${BLOG_ORIGIN}/): 공개 게시물과 원문.`,
    `- [사이트맵](${BLOG_ORIGIN}/sitemap.xml): 전체 공개 게시물 URL.`,
    `- [RSS](${BLOG_ORIGIN}/rss.xml): 최근 게시물 피드.`,
    '',
    '아래 링크는 최근 게시물의 Markdown입니다. 각 파일에서 원문으로 이동할 수 있습니다.',
    '',
    '## 최근 게시물',
    '',
    ...posts.slice(0, 25).map((post) =>
      `- [${safeLabel(post.title)}](${BLOG_ORIGIN}${markdownPath(post.id)})${post.category ? `: ${safeLabel(post.category)}` : ''}`),
    '',
  ].join('\n');
}

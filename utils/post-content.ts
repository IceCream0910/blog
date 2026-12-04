import { getInteractiveSource, parseInteractiveBlock } from '../components/Interactive/parser';
import { describeInteractive } from '../components/Interactive/static-representation';
import { blockValue } from './backlink-graph';
import { BLOG_ORIGIN, notionId, postUrl } from './blog-urls';
import type { BlogPost } from './public-posts';

// Only follow children of the rendered page. Record maps also contain parents,
// linked pages, collections, users, and signed URLs that are outside the article.
function readPostContent(recordMap: any, rootId: string) {
  const root = blockValue(recordMap.block?.[rootId]);
  const seen = new Set([rootId]);
  function readChildren(block: any): PostBlock[] {
    return (Array.isArray(block?.content) ? block.content : []).flatMap((id: string) => {
      if (!notionId(id) || seen.has(id)) return [];
      seen.add(id);
      const entry = recordMap.block?.[id];
      const child = blockValue(entry);
      const role = entry?.value?.role ?? entry?.role;
      if (child?.id !== id || child.alive === false || role === 'none' || role === 'restricted' ||
        child.parent_id !== block.id || child.parent_table !== 'block') return [];
      return [{ block: child, children: CONTAINERS.has(child.type) ? readChildren(child) : [] }];
    });
  }
  return readChildren(root);
}

type PostBlock = { block: any; children: PostBlock[] };
const PROSE = new Set(['text', 'quote', 'callout', 'bulleted_list', 'numbered_list', 'to_do', 'toggle']);
const HEADINGS = ['header', 'sub_header', 'sub_sub_header', 'header_4'];
const CONTAINERS = new Set([...PROSE, ...HEADINGS, 'column_list', 'column', 'table']);
const MEDIA = new Set(['image', 'video', 'audio', 'file', 'pdf', 'embed', 'tweet', 'figma', 'maps', 'gist', 'codepen']);

function textOf(parts: unknown) {
  return Array.isArray(parts) ? parts.map((part) => typeof part?.[0] === 'string' ? part[0] : '').join('') : '';
}

export function postDescription(recordMap: any, id: string, post: BlogPost) {
  const paragraphs: string[] = [];
  function collect(nodes: PostBlock[]) {
    for (const { block, children } of nodes) {
      if (PROSE.has(block.type)) paragraphs.push(textOf(block.properties?.title));
      collect(children);
    }
  }
  collect(readPostContent(recordMap, id));
  const text = paragraphs.join(' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(text);
  if (chars.length > 160) return `${chars.slice(0, 159).join('').trimEnd()}…`;
  return text || [post.title, post.category, ...post.tags].filter(Boolean).join(' · ');
}

export function escapeMarkdown(value: string) {
  return value.replace(/[\r\n]+/g, ' ').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch])
    .replace(/[\\`*_{}\[\]()#+.!|~\-]/g, '\\$&');
}

function markdownHref(value: unknown) {
  if (typeof value !== 'string' || !/^(?:https?:\/\/|\/(?!\/)|#)/i.test(value)) return '';
  try {
    const url = new URL(value, BLOG_ORIGIN);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    const id = url.origin === BLOG_ORIGIN ? notionId(url.pathname.slice(1)) : undefined;
    if (id) url.pathname = `/${id}`;
    // Signed and direct-storage URLs belong to the HTML renderer.
    if (/(?:^|\.)(?:amazonaws\.com|notion-static\.com|notionusercontent\.com)$/i.test(url.hostname) ||
      [...url.searchParams.keys()].some((key) => /^(?:x-amz-|token$|signature$)/i.test(key))) return '';
    return url.href.replace(/[<>()\\]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  } catch {
    return '';
  }
}

function codeFence(source: string, language = '') {
  const runs: string[] = source.match(/~+/g) ?? [];
  const maxRun = runs.reduce((max, run) => Math.max(max, run.length), 2);
  const fence = '~'.repeat(maxRun + 1);
  return `${fence}${/^[\w+-]+$/.test(language) ? language : ''}\n${source}\n${fence}`;
}

function markdownRichText(parts: unknown, pageUrl: string) {
  if (!Array.isArray(parts)) return '';
  return parts.map(([value, annotations]) => {
    let content = escapeMarkdown(typeof value === 'string' ? value : '');
    for (const [kind, target] of Array.isArray(annotations) ? annotations : []) {
      if (kind === 'a') {
        const href = typeof target === 'string' && target.startsWith('#') ? markdownHref(pageUrl + target) : markdownHref(target);
        if (href && content) content = `[${content}](${href})`;
      }
      if (kind === 'b' && content.trim()) content = `**${content}**`;
      if (kind === 'i' && content.trim()) content = `*${content}*`;
    }
    return content;
  }).join('');
}

function markdownTable(fields: string[], rows: string[][]) {
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [row(fields), row(fields.map(() => '---')), ...rows.map(row)].join('\n');
}

export function postMarkdown(recordMap: any, post: BlogPost) {
  const url = postUrl(post.id);
  const rich = (parts: unknown) => markdownRichText(parts, url);
  const plain = (value: string) => escapeMarkdown(value);

  function render(nodes: PostBlock[]): string {
    return nodes.map(({ block, children }) => {
      const props = block.properties;
      const text = rich(props?.title);
      const heading = HEADINGS.indexOf(block.type);
      const nested = render(children);
      if (heading !== -1) return [`${'#'.repeat(heading + 2)} ${text}`, nested].filter(Boolean).join('\n\n');
      if (block.type === 'code') {
        const spec = parseInteractiveBlock(block);
        if (!spec) return codeFence(textOf(props?.title), getInteractiveSource(block).language);
        const { title, detail, table } = describeInteractive(spec);
        return [
          `**${plain(title)}**`,
          detail && plain(detail),
          table && `차트 데이터 (${table.rows.length}/${table.total}행)\n\n${markdownTable(table.fields.map(plain), table.rows.map((row) => row.map(plain)))}`,
          `[원문에서 인터랙티브 콘텐츠 보기](${url})`,
        ].filter(Boolean).join('\n\n');
      }
      if (block.type === 'table' && children.length) {
        const columns = block.format?.table_block_column_order;
        if (!Array.isArray(columns) || !columns.length) return '';
        const rows = children.filter(({ block }) => block.type === 'table_row')
          .map(({ block }) => columns.map((key) => rich(block.properties?.[key])));
        const headers = block.format?.table_block_column_header ? rows.shift() : columns.map((_, i) => `${i + 1}열`);
        return headers ? markdownTable(headers, rows) : '';
      }
      if (block.type === 'bookmark') {
        const href = markdownHref(textOf(props?.link));
        return href ? `[${text || '링크'}](${href})` : text;
      }
      if (MEDIA.has(block.type)) return rich(props?.caption);
      if (block.type === 'equation') return textOf(props?.title) ? codeFence(textOf(props?.title), 'tex') : '';
      if (block.type === 'divider') return '---';
      if (block.type === 'column' || block.type === 'column_list') return nested;
      if (!PROSE.has(block.type)) return '';
      const prefix = { quote: '> ', bulleted_list: '- ', numbered_list: '1. ', to_do: props?.checked?.[0]?.[0] === 'Yes' ? '- [x] ' : '- [ ] ' }[block.type] || '';
      if (nested && ['bulleted_list', 'numbered_list', 'to_do'].includes(block.type)) {
        return `${prefix}${text}\n\n${nested.split('\n').map((line) => line ? `    ${line}` : '').join('\n')}`;
      }
      return [text && `${prefix}${text}`, nested].filter(Boolean).join('\n\n');
    }).filter(Boolean).join('\n\n');
  }

  return [
    `# ${plain(post.title)}`,
    `[원문](${url})`,
    [post.published, post.category, ...post.tags].filter(Boolean).map(plain).join(' · '),
    render(readPostContent(recordMap, post.id)),
  ].filter(Boolean).join('\n\n') + '\n';
}

import type { GetServerSideProps } from 'next';
import { notionId, postUrl } from '../../utils/blog-urls';
import { getNotionPage, isNotionNotFound } from '../../utils/get-notion-page';
import { postMarkdown } from '../../utils/post-content';
import { findBlogPost, revokeBlogPost } from '../../utils/public-posts';

export const getServerSideProps: GetServerSideProps = async ({ params, res }) => {
  const id = notionId(params?.pageId);
  res.setHeader('Cache-Control', 'no-store');
  if (!id || id !== params?.pageId) return { notFound: true };

  try {
    const post = await findBlogPost(id);
    if (!post) return { notFound: true };
    let recordMap;
    const bodyStartedAt = Date.now();
    try {
      recordMap = await getNotionPage(id, { forMarkdown: true });
    } catch (error) {
      if (isNotionNotFound(error)) {
        await revokeBlogPost(id, undefined, bodyStartedAt);
        return { notFound: true };
      }
      throw error;
    }
    if (!(await findBlogPost(id, recordMap, bodyStartedAt))) return { notFound: true };

    const body = postMarkdown(recordMap, post);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Link', `<${postUrl(id)}>; rel="canonical"`);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    res.end(body);
  } catch (error) {
    console.error('Public post Markdown unavailable:', error);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Retry-After', '60');
    res.end('Public post temporarily unavailable.\n');
  }
  return { props: {} };
};

export default function Markdown() { return null; }

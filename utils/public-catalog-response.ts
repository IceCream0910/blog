import type { GetServerSideProps } from 'next';
import { getPublicPosts, type BlogPost } from './public-posts';

export function publicDiscoveryResponse(contentType: string, load: (params: any) => Promise<string | null>): GetServerSideProps {
  return async ({ res, params }) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const body = await load(params);
      if (body === null) {
        res.statusCode = 404;
        res.setHeader('Cache-Control', 'no-store');
        res.end();
        return { props: {} };
      }
      res.setHeader('Content-Type', `${contentType}; charset=utf-8`);
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
      res.end(body);
    } catch (error) {
      console.error('Public blog catalog unavailable:', error);
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Retry-After', '60');
      res.end('Public blog catalog temporarily unavailable.\n');
    }
    return { props: {} };
  };
}

export function publicCatalogResponse(contentType: string, serialize: (posts: BlogPost[]) => string): GetServerSideProps {
  return publicDiscoveryResponse(contentType, async () => serialize((await getPublicPosts()).map(({ post }) => post)));
}

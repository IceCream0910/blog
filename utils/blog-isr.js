import { matchesPriorBlogRoot } from './public-posts';
import { catalogCache, catalogDenies, readCanonicalBlogProps } from './blog-catalog-observations';

// Pages getStaticProps receives the same reason ('stale') on an ISR miss and
// a background refresh. Next 16.4 sets this cache before calling the renderer.
export const getBlogIsrCache = catalogCache;

export async function priorBlogIsrEligibility(cache, id, recordMap) {
  const props = await readCanonicalBlogProps(cache, id);
  const verifiedAt = props?.catalogVerifiedAt ?? 0;
  if (await catalogDenies(cache, id, verifiedAt)) return 'revoked';
  if (props?.pageId === id && props.blogPost?.id === id && matchesPriorBlogRoot(id, recordMap, props.recordMap, verifiedAt)) {
    return 'indexable';
  }
}

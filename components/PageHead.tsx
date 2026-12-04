import Head from 'next/head'
import * as React from 'react'

import { BLOG_DESCRIPTION, BLOG_ORIGIN, BLOG_TITLE } from '../utils/blog-urls'

type PageHeadProps = {
  title: string;
  description?: string;
  image?: string;
  url?: string;
  indexable?: boolean;
  article?: { published: string | null; modified: string | null; category: string; tags: string[] };
  markdownUrl?: string;
  hasFeed?: boolean;
  jsonLd?: Record<string, unknown>;
}

export const PageHead: React.FC<PageHeadProps> = ({
  title, description = BLOG_DESCRIPTION, image, url, indexable = true, article, markdownUrl, hasFeed, jsonLd,
}) => {

  return (
    <Head>
      <meta charSet='utf-8' />
      <meta httpEquiv='Content-Type' content='text/html; charset=utf-8' />
      <meta
        name='viewport'
        content='width=device-width, initial-scale=1, shrink-to-fit=no'
      />

      <meta name='robots' content={indexable ? 'index,follow' : 'noindex,follow'} />
      <meta property='og:type' content={article ? 'article' : 'website'} />

      <meta property='og:site_name' content={BLOG_TITLE} />
      <meta name='twitter:domain' content={new URL(BLOG_ORIGIN).hostname} />

      <meta name='description' content={description} />
      <meta property='og:description' content={description} />
      <meta name='twitter:description' content={description} />

      {image ? (
        <>
          <meta name='twitter:card' content='summary_large_image' />
          <meta name='twitter:image' content={image} />
          <meta property='og:image' content={image} />
        </>
      ) : (
        <meta name='twitter:card' content='summary' />
      )}

      {url && (
        <>
          <link rel='canonical' href={url} />
          <meta property='og:url' content={url} />
          <meta name='twitter:url' content={url} />
        </>
      )}

      {article?.published && <meta property='article:published_time' content={article.published} />}
      {article?.modified && <meta property='article:modified_time' content={article.modified} />}
      {article?.category && <meta property='article:section' content={article.category} />}
      {article?.tags.map((tag) => <meta key={`article-tag-${tag}`} property='article:tag' content={tag} />)}
      {markdownUrl && <link rel='alternate' type='text/markdown' href={markdownUrl} />}
      {hasFeed && <link rel='alternate' type='application/rss+xml' title={BLOG_TITLE} href={`${BLOG_ORIGIN}/rss.xml`} />}
      {jsonLd && <script type='application/ld+json'
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}

      <meta property='og:title' content={title} />
      <meta name='twitter:title' content={title} />
      <title>{title}</title>
    </Head>
  )
}

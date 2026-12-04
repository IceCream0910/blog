import { NotionRenderer } from '../packages/notionx'
import 'katex/dist/katex.min.css'
import { useEffect, useRef } from 'react'
import Comments from '../components/Comments'
import { Backlinks } from '../components/Backlinks'
import { PageHead } from '../components/PageHead'
import { motion } from 'framer-motion';
import { Collection, Equation, Modal } from '../utils/notion-components'
import { InteractiveCode } from "../components/Interactive/InteractiveCode";
import { getNotionPage, isNotionNotFound } from '../utils/get-notion-page'
import { notionPrerenderPaths, readPrerenderedNotionPage } from '../utils/notion-prerender-data'
import { getCachedSummary, manageSummary } from '../utils/notion-summary-service'
import { extractTextFromRecordMap } from '../utils/extract-text'
import { findIndexableBlogPost, revokeBlogPost, isTransientBlogMetadataError } from '../utils/public-posts'
import { getBlogIsrCache, priorBlogIsrEligibility } from '../utils/blog-isr'
import { BLOG_ORIGIN, BLOG_TITLE, legacyPageId, markdownPath, notionId, postUrl, socialImageUrl } from '../utils/blog-urls'
import { postDescription } from '../utils/post-content'

import { usePostMetadata } from '../hooks/usePostMetadata'
import { useReadingTime } from '../hooks/useReadingTime'
import { useDarkMode } from '../hooks/useDarkMode'

import { PostHeader } from '../components/Post/PostHeader'
import { PostActions } from '../components/Post/PostActions'

const CodeWithPreview = (props) => <InteractiveCode {...props} staticPreview />;
const mapPageUrl = (id) => `/${notionId(id) ?? id}`;

export async function getStaticPaths() {
    return notionPrerenderPaths();
}

export async function getStaticProps({ params, revalidateReason }) {
    const pageId = legacyPageId(params?.pageId);
    if (!pageId) return { notFound: true };

    const isrCache = getBlogIsrCache();
    const prepared = readPrerenderedNotionPage(pageId);
    let bodyStartedAt = Date.now();
    let recordMap;
    try {
        recordMap = prepared?.recordMap ?? await getNotionPage(pageId, {
            onRootAttempt: (startedAt) => { bodyStartedAt = startedAt; },
        });
    } catch (error) {
        console.error('Error fetching page:', error);
        if (isNotionNotFound(error)) {
            await revokeBlogPost(pageId, isrCache, bodyStartedAt);
            return { notFound: true, revalidate: 60 };
        }
        throw error;
    }

    // A direct document URL can remain readable even when it is not a blog post.
    let blogPost = null;
    let catalogVerifiedAt = 0;
    let indeterminate = false;
    if (recordMap.block[pageId].value.parent_table === 'collection') {
        try {
            if (prepared) {
                blogPost = prepared.blogPost ?? null;
                catalogVerifiedAt = prepared.catalogVerifiedAt ?? 0;
            }
            else if (process.env.NOTION_API_KEY) {
                const eligibility = await findIndexableBlogPost(pageId, recordMap, isrCache, bodyStartedAt);
                blogPost = eligibility?.post ?? null;
                catalogVerifiedAt = eligibility?.verifiedAt ?? 0;
                indeterminate = eligibility?.indeterminate === true;
            }
        } catch (error) {
            // A transient lookup failure must not publish a replacement for the
            // existing ISR render. Let Next retain its last successful response.
            if (isTransientBlogMetadataError(error) && (params.pageId === pageId || revalidateReason === 'on-demand')) {
                const prior = await priorBlogIsrEligibility(isrCache, pageId, recordMap);
                if (prior === 'indexable' || (prior !== 'revoked' && revalidateReason === 'on-demand')) throw error;
            }
            console.error('Blog catalog unavailable for direct page:', error);
        }
    } else await revokeBlogPost(pageId, isrCache, bodyStartedAt);
    if (indeterminate && params.pageId === pageId &&
        await priorBlogIsrEligibility(isrCache, pageId, recordMap) === 'indexable') {
        // Keep the cached render on inconclusive metadata without publishing a new one.
        throw new Error('Indeterminate catalog row during blog revalidation');
    }
    let summary = null;
    if (blogPost && recordMap.block[pageId].value.properties?.["fVc<"]) {
        const text = extractTextFromRecordMap(recordMap);
        summary = prepared ? getCachedSummary(prepared.cachedSummary ?? '', text) : await manageSummary(pageId, text);
    }

    return {
        props: {
            pageId,
            recordMap,
            summary,
            blogPost,
            catalogVerifiedAt,
            description: blogPost ? postDescription(recordMap, pageId, blogPost) : null,
        },
        revalidate: 10,
    };
}

export default function Page({ pageId, recordMap, summary, blogPost, description }) {
    if (!recordMap || !recordMap.block || Object.keys(recordMap.block).length === 0) {
        return <div>Invalid page data</div>;
    }

    const display = usePostMetadata(pageId, recordMap);
    const title = blogPost?.title || display.title || '제목 없는 문서';
    const category = blogPost?.category || display.category;
    const tags = blogPost?.tags ?? display.tags;
    const date = (blogPost?.published || display.date)?.slice(0, 10);
    const readTime = useReadingTime(recordMap);
    const darkMode = useDarkMode();
    const narrationContentRef = useRef(null);

    useEffect(() => {
        return () => {
            window.speechSynthesis?.cancel();
        };
    }, []);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const { pathname, search, hash } = window.location;
            if (pathname !== `/${pageId}`) {
                window.history.replaceState(window.history.state, '', `/${pageId}${search}${hash}`);
            }
        }
    }, [pageId]);

    const containerVariants = {
        hidden: { opacity: 0 },
        visible: {
            opacity: 1,
            transition: {
                staggerChildren: 0.15,
                delayChildren: 0.1
            }
        }
    };

    const itemVariants = {
        hidden: { opacity: 0, y: 20 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.25 } }
    };

    const url = postUrl(pageId);
    const image = socialImageUrl(pageId);
    const markdownUrl = blogPost ? `${BLOG_ORIGIN}${markdownPath(pageId)}` : undefined;
    const jsonLd = blogPost ? {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        '@id': url,
        url,
        mainEntityOfPage: url,
        headline: title,
        description,
        image,
        inLanguage: 'ko',
        datePublished: blogPost.published || undefined,
        dateModified: blogPost.modified || undefined,
        articleSection: category || undefined,
        keywords: tags.length ? tags : undefined,
        author: { '@type': 'Person', name: '윤태인', url: 'https://yuntae.in' },
        isPartOf: { '@type': 'Blog', name: BLOG_TITLE, url: `${BLOG_ORIGIN}/` },
    } : undefined;

    return (
        <motion.main
            className="post-reading-layout"
            initial={false}
            animate="visible"
            exit="hidden"
            variants={containerVariants}
        >
            <PageHead
                title={blogPost ? `${title} | ${BLOG_TITLE}` : title}
                url={url}
                image={image}
                description={description || undefined}
                indexable={!!blogPost}
                article={blogPost}
                jsonLd={jsonLd}
                markdownUrl={markdownUrl}
            />

            <div className='page-container'>
                <article>
                    <PostHeader
                        pageId={pageId}
                        contentRef={narrationContentRef}
                        title={title}
                        category={category}
                        tags={tags}
                        date={date}
                        readTime={readTime}
                        summary={summary}
                    />

                    <motion.div variants={itemVariants} ref={narrationContentRef} className="post-narration-content">
                        <NotionRenderer
                            blockId={pageId}
                            recordMap={recordMap}
                            components={{
                                Code: CodeWithPreview,
                                Collection,
                                Equation,
                                Modal
                            }}
                            fullPage={false}
                            semanticArticle
                            mapPageUrl={blogPost ? mapPageUrl : undefined}
                            darkMode={darkMode}
                            showTableOfContents={true}
                            previewImages={!!recordMap.preview_images}
                        />
                    </motion.div>
                </article>

                <motion.div variants={itemVariants} className='m-16' />

                <PostActions title={title} markdownPath={markdownUrl ? markdownPath(pageId) : undefined} />

                <motion.div variants={itemVariants}>
                    <Backlinks currentId={pageId} currentTitle={title} recordMap={recordMap} />
                </motion.div>
                <motion.div variants={itemVariants}>
                    <Comments pageId={pageId} />
                </motion.div>
            </div>
        </motion.main>
    );
}

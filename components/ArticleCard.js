import { motion } from 'framer-motion';
import { useRouter } from 'next/router';

export const ArticleCard = ({ post }) => {
    const router = useRouter();
    const href = `/${post.id}`;
    // Avoid Next Link prefetch on both viewport entry and hover.
    const openPost = (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        router.push(href).catch((error) => {
            if (!error.cancelled) window.location.assign(href);
        });
    };

    return (
        <article>
            <motion.a href={href} onClick={openPost}
                data-post-card={post.id.replaceAll('-', '')}
                aria-labelledby={`card-title-${post.id}`}
                style={{
                    background: 'var(--card-bg)',
                    position: 'relative',
                }}
                className="no-underline rounded-3xl overflow-hidden hover:shadow-lg transition-shadow ease-out cursor-pointer aspect-none flex flex-col p-6 md:aspect-square"
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                transition={{ duration: .18, ease: [.22, 1, .36, 1] }}
            >
                <div
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        backgroundImage: `url(${post.cover && (post.cover.file?.url || post.cover.external?.url || '')})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center center',
                        opacity: 0.1,
                        transition: 'opacity 0.3s ease',
                    }}
                    className="hover:display-none"
                />

                <div className="relative z-10 flex flex-col h-full">
                    <div
                        className="flex items-center gap-2 mb-4 font-bold"
                    >
                        <span
                            style={{
                                color: post.category.includes('스터디')
                                    ? 'var(--category-text-1)'
                                    : post.category.includes('프로젝트')
                                        ? 'var(--category-text-2)'
                                        : 'var(--category-text-3)',
                            }}
                            className="text-xs"
                        >
                            <span>{post.category}</span>

                            &nbsp;&nbsp;
                            {post.tags.map((tag) => (
                                <span
                                    key={tag}
                                    style={{
                                        color: 'var(--tag-text)',
                                        opacity: .7
                                    }}
                                    className="text-xs"
                                >
                                    #{tag}&nbsp;
                                </span>
                            ))}
                        </span>
                    </div>

                    <h2
                        id={`card-title-${post.id}`}
                        style={{
                            color: 'var(--foreground)',
                            wordBreak: 'keep-all',
                            overflowWrap: 'break-word',
                        }}
                        className="text-xl md:text-2xl font-black m-0 w-2/3 h-full mb-3"
                    >
                        {post.title}
                    </h2>

                    {post.published && <time
                        dateTime={post.published}
                        style={{ color: 'var(--date-text)' }}
                        className="text-xs mt-auto font-bold"
                    >
                        {new Date(post.published).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}
                    </time>}

                    {post.icon && (
                        <div
                            className="article-card-icon absolute bottom-0 right-0 w-1/5 md:w-2/5"
                        >
                            {post.icon.emoji ? (
                                <span aria-hidden="true" className="article-card-emoji tossface grid w-full aspect-square place-items-center leading-none">
                                    {post.icon.emoji}
                                </span>
                            ) : (
                                <img
                                    src={(post.icon.icon?.name && post.icon.icon?.color) ? `https://www.notion.so/icons/${post.icon.icon.name}_${post.icon.icon.color}.svg` : (post.icon.file?.url || post.icon.external?.url)}
                                    alt=""
                                    className="w-full rounded-none aspect-square"
                                />
                            )}
                        </div>
                    )}
                </div>
            </motion.a>
        </article>
    );
};

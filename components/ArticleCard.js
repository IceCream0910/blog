import { motion } from 'framer-motion';
import { useState, useContext } from 'react';
import { useRouter } from 'next/router';
import { currentPostContext } from '../pages/_app';

export const ArticleCard = ({ post }) => {
    const router = useRouter();
    const [isAnimating, setIsAnimating] = useState(false);
    const { setTitle, setPostId } = useContext(currentPostContext);
    const href = `/${post.id}`;

    const handleClick = (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (isAnimating) return;
        setTitle(post.title);
        setPostId(post.id);
        setIsAnimating(true);
        setTimeout(() => {
            router.push(href).then((navigated) => {
                if (!navigated) setIsAnimating(false);
            }).catch((error) => {
                if (error.cancelled) setIsAnimating(false);
                else window.location.assign(href);
            });
        }, 700);
    };

    if (isAnimating) {
        return (
            <motion.div
                layoutId={`container-${post.id}`}
                style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    width: '100vw',
                    height: '100vh',
                    background: 'var(--background)',
                    overflow: 'hidden',
                    zIndex: 300,
                }}
                transition={{ layout: { duration: 0.5, ease: "easeInOut" } }}
                className="flex flex-col justify-center px-4 md:px-16"
            >
                <motion.h2
                    layoutId={`title-${post.id}`}
                    transition={{ duration: 0.5, ease: "easeInOut" }}
                    style={{
                        color: 'var(--foreground)',
                        wordBreak: 'keep-all',
                        overflowWrap: 'break-word',
                        textWrap: 'balance'
                    }}
                    className="shimmering w-fit text-3xl md:text-5xl font-black mt-2"
                >
                    {post.title}
                </motion.h2>
            </motion.div>
        );
    }

    return (
        <article>
            <motion.a
                href={href}
                aria-labelledby={`card-title-${post.id}`}
                layoutId={`container-${post.id}`}
                onClick={handleClick}
                style={{
                    background: 'var(--card-bg)',
                    position: 'relative',
                }}
                className="no-underline rounded-3xl overflow-hidden hover:shadow-lg transition-all ease-in cursor-pointer aspect-none flex flex-col p-6 md:aspect-square"
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                exit={{
                    scale: 1,
                    filter: "blur(0px)",
                    transition: { duration: 0.3 }
                }}
            >
                <motion.div
                    layoutId={`cover-${post.id}`}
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

                <motion.div className="relative z-10 flex flex-col h-full">
                    <motion.div
                        layoutId={`category-${post.id}`}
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
                    </motion.div>

                    <motion.h2
                        id={`card-title-${post.id}`}
                        layoutId={`title-${post.id}`}
                        style={{
                            color: 'var(--foreground)',
                            wordBreak: 'keep-all',
                            overflowWrap: 'break-word',
                        }}
                        className="text-xl md:text-2xl font-black m-0 w-2/3 h-full mb-3"
                    >
                        {post.title}
                    </motion.h2>

                    {post.published && <motion.time
                        layoutId={`date-${post.id}`}
                        dateTime={post.published}
                        style={{ color: 'var(--date-text)' }}
                        className="text-xs mt-auto font-bold"
                    >
                        {new Date(post.published).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}
                    </motion.time>}

                    {post.icon && (
                        <motion.div
                            layoutId={`icon-${post.id}`}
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
                        </motion.div>
                    )}
                </motion.div>
            </motion.a>
        </article>
    );
};

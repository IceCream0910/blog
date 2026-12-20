import { PageHead } from "../components/PageHead";
import { motion, AnimatePresence } from 'framer-motion';
import { ArticleCard } from '../components/ArticleCard';
import { getHomePosts, postCard } from "../utils/public-posts";
import { readPrerenderedHome } from "../utils/notion-prerender-data";
import { BLOG_ORIGIN, BLOG_TITLE, socialImageUrl } from "../utils/blog-urls";
import IonIcon from "@reacticons/ionicons";
import { useEffect } from 'react';

export async function getStaticProps({ revalidateReason }) {
  if (revalidateReason === 'build') {
    const home = readPrerenderedHome() ?? { list: [], available: false };
    return { props: home, revalidate: home.available ? 60 : 10 };
  }
  if (!process.env.NOTION_API_KEY) throw new Error('Blog catalog is not configured');
  return { props: { list: (await getHomePosts()).map(postCard), available: true }, revalidate: 60 };
}

export default function Home({ list, available }) {
  useEffect(() => {
    const savedPosition = sessionStorage.getItem('indexScrollPosition');
    if (savedPosition) {
      window.scrollTo(0, parseInt(savedPosition, 10));
    }
    const handleScroll = () => {
      if (window.scrollY !== 0) {
        sessionStorage.setItem('indexScrollPosition', window.scrollY);
      }
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <motion.main
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="container mx-auto px-4 py-8"
    >
      <PageHead
        title={BLOG_TITLE}
        url={`${BLOG_ORIGIN}/`}
        image={socialImageUrl()}
        indexable={available}
        hasFeed={available}
      />
      {!available && <p role="status">게시물 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
      <motion.h1 layoutId="page-hero" className="text-2xl text-gray-400 font-black mb-4 md:text-3xl text-balance" style={{ wordBreak: 'keep-all', overflowWrap: 'break-word' }}>
        안녕하세요, <span style={{ color: 'var(--foreground)' }}>윤태인</span>입니다.<br />
        <span style={{ color: 'var(--foreground)' }}>코드</span>, 그 사이의 <span style={{ color: 'var(--foreground)' }}>생각</span>을 기록합니다.
      </motion.h1>
      <motion.a
        href="https://yuntae.in"
        target="_blank"
        rel="noopener noreferrer"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        className="inline-block no-underline text-white text-md font-extrabold py-2 px-4 rounded-2xl mb-16"
        style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
        About Me <IonIcon name="chevron-forward" className="relative top-1" />
      </motion.a>


      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
        <AnimatePresence>
          {list.map((post) => (
            <div key={post.id} className="no-underline">
              <ArticleCard post={post} />
            </div>
          ))}
        </AnimatePresence>
      </div>
    </motion.main>
  );
}

import React, { useEffect } from "react";
import 'prismjs/themes/prism-tomorrow.css';
import "../styles/globals.css";
import '../styles/notion.css'
import "../styles/interactive.css";
import '../styles/recap.css'
import '../styles/forest.css'
import '../styles/search.css'
import '../styles/comments.css'
import '../styles/graph.css'
import '../styles/post-narration.css'
import { Header } from "../components/Header";
import { useRouter } from 'next/router';
import Head from "next/head";
import { usePostTransition } from "../components/PostTransition";
import { MotionConfig } from 'framer-motion';

import { ThemeProvider } from "../hooks/useDarkMode";
import { SearchProvider } from "../components/Search/SearchProvider";

export default function App({ Component, pageProps }) {
  const router = useRouter();
  const postTransition = usePostTransition(Component);
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  return (
    <ThemeProvider manageDocumentTheme={router.pathname !== "/embed/[pageId]"}>
      {router.pathname === "/embed/[pageId]" && <Head><meta name="robots" content="noindex,follow" /></Head>}
      <MotionConfig reducedMotion="user">
        <SearchProvider>
          <Component {...pageProps} key={router.pathname === '/forest' ? router.pathname : router.asPath} />
          {postTransition}
          {router.pathname !== '/graph' && <Header />}
        </SearchProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}

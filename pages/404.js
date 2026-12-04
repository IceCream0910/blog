import { PageHead } from "../components/PageHead";
import { motion } from "framer-motion";

export default function NotFound() {
  return (
    <main className="container mx-auto px-4 py-8">
      <PageHead
        title="404 Not Found"
        indexable={false}
      />
      <h1>이런 {':{'}</h1>
      <h2 className="m-0 text-xl">찾으시는 페이지가 없네요.</h2>
      <motion.a
        href="/"
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.98 }}
        style={{
          background: 'var(--primary-light)',
          color: 'var(--primary)',
        }}
        className="inline-block no-underline text-white font-bold py-2 px-4 rounded-xl mt-4"
      >
        홈으로 가기
      </motion.a>
    </main>
  );
}

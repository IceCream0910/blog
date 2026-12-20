import Router from 'next/router';
import { useEffect, useRef } from 'react';

const enter = 'cubic-bezier(.22, 1, .36, 1)';
const travel = 'cubic-bezier(.4, 0, .12, 1)';

function cardBounds(id) {
  if (!/^[a-f0-9]{32}$/i.test(id)) return;
  const card = document.querySelector(`[data-post-card="${id}"]`);
  const rect = card?.getBoundingClientRect();
  if (!rect || rect.bottom <= 0 || rect.top >= innerHeight) return;
  return {
    title: card.querySelector('h2').textContent,
    transform: `translate(${rect.left}px, ${rect.top}px) scale(${rect.width / innerWidth}, ${rect.height / innerHeight})`,
  };
}

// Keep the route mounted during loading. Only the backdrop scales, so the
// title remains legible even when a wide viewport meets a narrow card.
export function PostTransition() {
  const overlay = useRef(null);
  useEffect(() => {
    const layer = overlay.current;
    const [surface, label] = layer.children;
    let pending;
    let timer;

    function clear() {
      clearTimeout(timer);
      pending = null;
      layer.hidden = true;
      layer.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
      label.textContent = '';
    }

    function start(url, { shallow } = {}) {
      if (shallow) return;
      clear();
      const path = new URL(url, location.href).pathname;
      const heading = path === '/' ? document.querySelector('[data-post-heading]') : null;
      const card = cardBounds(path.slice(1).replaceAll('-', ''));
      const back = heading?.dataset.postHeading;
      pending = { url, back };
      if ((!back && !card) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        timer = setTimeout(() => {
          layer.hidden = false;
          label.textContent = '불러오는 중…';
        }, 300);
        return;
      }

      label.textContent = back ? heading.textContent : card.title;
      layer.hidden = false;
      if (card) {
        pending.opening = surface.animate([
          { transform: card.transform, opacity: .8 },
          { transform: 'none', opacity: 1 },
        ], { duration: 390, easing: travel });
      } else {
        layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 135, easing: enter });
      }
      label.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 240, delay: card ? 100 : 0, fill: 'backwards', easing: enter });
    }

    async function complete(url) {
      const current = pending;
      if (!current || current.url !== url) return;
      clearTimeout(timer);
      if (new URL(url, location.href).pathname === '/') {
        try { window.scrollTo(0, Number(sessionStorage.getItem('indexScrollPosition')) || 0); } catch {}
      }
      if (layer.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return clear();
      try {
        if (current.opening) await current.opening.finished;
        if (pending !== current) return;
        const card = current.back && cardBounds(current.back);
        if (card) {
          label.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
          surface.animate([{ transform: 'none' }, { transform: card.transform }],
            { duration: 360, easing: travel, fill: 'forwards' });
        }
        await layer.animate([{ opacity: 1 }, { opacity: 0 }],
          { duration: 165, delay: card ? 195 : 0, easing: 'ease-in', fill: 'forwards' }).finished;
      } catch {
        // A newer navigation cancelled the animation.
      } finally {
        if (pending === current) clear();
      }
    }

    function error(_, url) {
      if (pending?.url === url) clear();
    }
    Router.events.on('routeChangeStart', start);
    Router.events.on('routeChangeComplete', complete);
    Router.events.on('routeChangeError', error);
    return () => {
      Router.events.off('routeChangeStart', start);
      Router.events.off('routeChangeComplete', complete);
      Router.events.off('routeChangeError', error);
      clear();
    };
  }, []);

  return (
    <div ref={overlay} hidden aria-hidden="true" className="fixed inset-0 z-[300] pointer-events-none">
      <div className="absolute inset-0 origin-top-left" style={{ background: 'var(--background)' }} />
      <div className="relative flex h-full items-center px-4 md:px-16 text-3xl md:text-5xl font-black text-balance [overflow-wrap:anywhere]" />
    </div>
  );
}

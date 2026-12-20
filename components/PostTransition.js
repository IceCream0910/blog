import Router from 'next/router';
import { use, useEffect, useRef } from 'react';

const travel = 'cubic-bezier(.45, 0, .18, 1)';
// Reversing the title keyframes also reverses their easing. Mirror the
// curve so title and clipping edge still travel together on the way back.
const reverseTravel = 'cubic-bezier(.82, 0, .55, 1)';
const settle = 'cubic-bezier(.22, .75, .22, 1)';
const full = 'inset(0px 0px 0px 0px round 0px)';

function visible(element) {
  const rect = element?.getBoundingClientRect();
  return rect?.width && rect.bottom > 0 && rect.top < innerHeight;
}

function findCard(id) {
  if (!/^[a-f0-9]{32}$/i.test(id)) return;
  const card = document.querySelector(`[data-post-card="${id}"]`);
  if (visible(card)) return card;
}

function frame(card) {
  const { top, right, bottom, left } = card.getBoundingClientRect();
  return `inset(${top}px ${innerWidth - right}px ${innerHeight - bottom}px ${left}px round 24px)`;
}

function animate(node, frames, duration, easing = travel, delay = 0) {
  return node.animate(frames, { duration, easing, delay, fill: 'both' });
}

// Move each word to its measured position before handing it to the highlighted
// title. This avoids drawing two overlapping lines when the wrap changes.
function titleMotion(label, copy, target, duration, returning) {
  const rect = target.getBoundingClientRect();
  const style = getComputedStyle(target);
  Object.assign(copy.style, {
    left: rect.left + 'px', top: rect.top + 'px', width: style.width,
    fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing, textWrap: style.textWrap, color: style.color,
    wordBreak: style.wordBreak, overflowWrap: style.overflowWrap,
  });
  const intro = label.getBoundingClientRect();
  const scale = parseFloat(style.fontSize) / parseFloat(getComputedStyle(label).fontSize);
  const dx = rect.left - intro.left, dy = rect.top - intro.top;
  const options = {
    duration, fill: 'both', direction: returning ? 'reverse' : 'normal',
    easing: returning ? reverseTravel : travel,
  };
  const words = [];
  const range = document.createRange();
  for (const match of target.textContent.matchAll(/\s+|\S+/gu)) {
    const text = match[0];
    if (!text.trim()) {
      copy.append(text);
      continue;
    }
    const word = document.createElement('span');
    word.style.display = 'inline-block';
    word.style.transformOrigin = 'top left';
    word.textContent = text;
    copy.append(word);
    words.push({ word, index: match.index });
  }
  const positions = words.map(({ word, index }) => {
    range.setStart(label.firstChild, index);
    range.setEnd(label.firstChild, index + word.textContent.length);
    const to = range.getBoundingClientRect();
    range.selectNodeContents(word);
    const from = range.getBoundingClientRect();
    const box = word.getBoundingClientRect();
    return {
      word,
      // Words crossing a line boundary would otherwise pass through their neighbours.
      wraps: Math.abs((to.left - intro.left) * scale - (from.left - rect.left)) > parseFloat(style.fontSize) * 1.4,
      x: to.left - box.left - (from.left - box.left) / scale,
      y: to.top - box.top - (from.top - box.top) / scale,
    };
  });
  for (const { word, x, y, wraps } of positions) {
    if (wraps) word.animate([
      { opacity: 1 }, { opacity: 0, offset: .16 },
      { opacity: 0, offset: .84 }, { opacity: 1 },
    ], options);
    word.animate([
      { transform: 'none' },
      { transform: `translate(${x}px,${y}px) scale(${1 / scale})` },
    ], options);
  }
  label.animate([
    { transform: `translate(${dx}px,${dy}px) scale(${scale})`, opacity: 0 },
    { opacity: 0, offset: .86 },
    { transform: 'none', opacity: 1 },
  ], options);
  copy.animate([{ opacity: 1 }, { opacity: 1, offset: .86 }, { opacity: 0 }], options);
}

// Next renders the destination in a React transition. Let data fetching run
// immediately, but keep the old page visible until the intro covers it.
export function usePostTransition(Component) {
  const overlay = useRef(null);
  const gate = useRef(null);
  const source = useRef(Component);
  if (gate.current && source.current !== Component) use(gate.current);

  useEffect(() => { source.current = Component; }, [Component]);
  useEffect(() => {
    const layer = overlay.current;
    const [surface, label, copy] = layer.children;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let pending;
    let timer;

    function clear() {
      clearTimeout(timer);
      gate.current = null;
      pending?.hideHeading?.cancel();
      pending = null;
      layer.hidden = true;
      layer.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
      label.textContent = copy.textContent = '';
    }

    function start(url, { shallow } = {}) {
      if (shallow) return;
      clear();
      const path = new URL(url, location.href).pathname;
      const heading = path === '/' ? document.querySelector('[data-post-heading]') : null;
      const card = findCard(path.slice(1).replaceAll('-', ''));
      const back = heading?.dataset.postHeading;
      pending = { url, back };
      if ((!back && !card) || reduced.matches) {
        timer = setTimeout(() => {
          layer.hidden = false;
          label.textContent = '불러오는 중…';
        }, 300);
        return;
      }

      const title = heading || card.querySelector('h2');
      label.textContent = title.textContent;
      layer.hidden = false;
      const duration = card ? 640 : 360;
      const target = card || heading;
      const opening = card
        ? animate(layer, [{ clipPath: frame(card) }, { clipPath: full }], duration)
        : animate(surface, [{ opacity: 0 }, { opacity: 1 }], duration, settle);
      if (card) animate(surface, [{ backgroundColor: 'var(--card-bg)' }, { backgroundColor: 'var(--background)' }], duration);
      if (visible(target)) {
        titleMotion(label, copy, title, duration, false);
        if (heading) pending.hideHeading = animate(heading, [{ opacity: 0 }, { opacity: 0 }], duration);
      } else animate(label, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], duration, settle);
      if (card) {
        pending.highlight = label.animate([{ backgroundPosition: '100% 0' }, { backgroundPosition: '0% 0' }],
          { delay: 285, duration: 650, easing: 'ease-in-out', iterations: Infinity });
      }
      gate.current = opening.finished.catch(() => {});
      pending.opening = gate.current;
    }

    async function complete(url) {
      const current = pending;
      if (!current || current.url !== url) return;
      clearTimeout(timer);
      if (new URL(url, location.href).pathname === '/') {
        try { window.scrollTo(0, Number(sessionStorage.getItem('indexScrollPosition')) || 0); } catch {}
      }
      if (layer.hidden || reduced.matches) return clear();
      try {
        await current.opening;
        if (pending !== current) return;
        gate.current = null;
        const card = current.back && findCard(current.back);
        const title = current.back ? card?.querySelector('h2') : document.querySelector('[data-post-heading]');
        // Reset the intro transforms before measuring the centered title.
        label.getAnimations().forEach(animation => {
          if (animation !== current.highlight) animation.cancel();
        });
        copy.getAnimations().forEach(animation => animation.cancel());
        copy.textContent = '';
        const duration = card ? 640 : 480;
        if (visible(title) && title.textContent === label.textContent) {
          titleMotion(label, copy, title, duration, true);
          if (card) {
            animate(layer, [{ clipPath: full }, { clipPath: frame(card) }], duration);
            animate(surface, [{ backgroundColor: 'var(--background)' }, { backgroundColor: 'var(--card-bg)' }], duration);
          }
          await animate(layer, [{ opacity: 1 }, { opacity: 0 }], 190, 'ease-in-out', duration - 150).finished;
        } else {
          await animate(layer, [{ opacity: 1 }, { opacity: 0 }], 260, settle).finished;
        }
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
    <div ref={overlay} hidden aria-hidden="true" className="fixed inset-0 z-[300] pointer-events-none overflow-hidden">
      <div className="absolute inset-0" style={{ background: 'var(--background)' }} />
      <div className="post-intro-title absolute origin-top-left font-black" />
      <div className="absolute origin-top-left [overflow-wrap:anywhere]" />
    </div>
  );
}

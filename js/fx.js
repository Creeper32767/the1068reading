/* 全站基础动效层：滚动揭示、视差、按压墨点与页面进场。
   内容默认可见——不依赖任何「初始隐藏」状态；进入视口的元素才加上 .is-in 播放动画，
   屏外元素保持原样可见（整页截图、打印、旧浏览器都不会缺块）。 */
(function () {
  'use strict';

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const canObserve = 'IntersectionObserver' in window;
  function reduce() { return motion.matches; }

  /* --------------------------- 滚动揭示 --------------------------- */
  let observer = null;

  function getObserver() {
    if (observer || !canObserve) return observer;
    observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        el.classList.add('is-in');
        observer.unobserve(el);
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -4% 0px' });
    return observer;
  }

  function reveal(root) {
    const scope = root && root.querySelectorAll ? root : document;
    let items = Array.from(scope.querySelectorAll('[data-reveal]'));
    if (scope !== document && scope.matches && scope.matches('[data-reveal]')) items.unshift(scope);
    /* 进过场的元素不再重复绑：动态追加内容时只观察新节点。 */
    items = items.filter(el => !el.__fxSeen);
    if (!items.length) return;
    items.forEach((el, i) => {
      el.__fxSeen = true;
      if (!el.style.getPropertyValue('--fx-i')) el.style.setProperty('--fx-i', String(Math.min(i, 9)));
      /* 语义变体：data-reveal="fade|left|zoom" 交给 CSS 选对应关键帧，空值按默认上浮 */
      const kind = (el.getAttribute('data-reveal') || '').trim();
      if (kind && kind !== 'up' && kind !== 'true') el.setAttribute('data-fx', kind);
      if (reduce() || !canObserve) { el.classList.add('is-in'); return; }
      /* 已经在视口里、或页面根本不能滚动的（整页截图、矮页面）直接落定，不等观察器回调。 */
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 0;
      const scrollable = document.documentElement.scrollHeight > vh + 8;
      const inView = r.top < vh * 0.96 && r.bottom > 0;
      if (!scrollable || inView) el.classList.add('is-in');
      else getObserver().observe(el);
    });
  }

  /* 给已渲染的区块补上揭示标记并登记（页面脚本插入 DOM 后调用）。 */
  function arm(root, selector) {
    const scope = root && root.querySelectorAll ? root : document;
    const list = Array.from(scope.querySelectorAll(selector || '[data-reveal]'));
    list.forEach((el, i) => {
      if (!el.hasAttribute('data-reveal')) el.setAttribute('data-reveal', '');
      if (!el.style.getPropertyValue('--fx-i')) el.style.setProperty('--fx-i', String(Math.min(i, 9)));
      el.__fxSeen = false;
    });
    reveal(scope);
    return list;
  }

  /* ------------------------------ 视差 ------------------------------ */
  /* [data-fx-parallax="-6"]：滚动时按元素在视口里的位置做极轻的竖直位移（最多 ±12px）。
     只写个体属性 translate，不碰 transform，不会打掉元素自己的动画。 */
  let parallaxEls = [];
  let parallaxRaf = 0;
  function collectParallax() {
    parallaxEls = Array.from(document.querySelectorAll('[data-fx-parallax]'));
  }
  function paintParallax() {
    parallaxRaf = 0;
    if (reduce() || !parallaxEls.length) return;
    const vh = window.innerHeight || 1;
    parallaxEls.forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      if (r.bottom < -160 || r.top > vh + 160) return;
      const k = (r.top + r.height / 2 - vh / 2) / vh; // -1..1
      const amp = Math.max(-12, Math.min(12, Number(el.getAttribute('data-fx-parallax')) || -6));
      el.style.translate = '0 ' + (k * amp).toFixed(2) + 'px';
    });
  }
  function scheduleParallax() {
    if (parallaxRaf || reduce()) return;
    parallaxRaf = requestAnimationFrame(paintParallax);
  }

  /* --------------------------- 按压墨点涟漪 --------------------------- */
  /* 只给 .btn 生效：涟漪绝对定位、裁在按钮内、pointer-events:none，动画完立刻移除。 */
  function ripple(event) {
    if (reduce() || !fine.matches) return;
    const btn = event.target && event.target.closest ? event.target.closest('.btn') : null;
    if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
    const rect = btn.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const old = btn.querySelector('.btn__ripple');
    if (old) old.remove();
    const span = document.createElement('span');
    span.className = 'btn__ripple';
    span.setAttribute('aria-hidden', 'true');
    const size = Math.max(rect.width, rect.height) * 1.2;
    span.style.width = span.style.height = size.toFixed(0) + 'px';
    span.style.left = (event.clientX - rect.left - size / 2).toFixed(0) + 'px';
    span.style.top = (event.clientY - rect.top - size / 2).toFixed(0) + 'px';
    btn.appendChild(span);
    span.addEventListener('animationend', () => span.remove(), { once: true });
    window.setTimeout(() => { if (span.isConnected) span.remove(); }, 720);
  }

  function init() {
    reveal(document);
    collectParallax();
    scheduleParallax();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.addEventListener('scroll', scheduleParallax, { passive: true });
  window.addEventListener('resize', () => { collectParallax(); scheduleParallax(); }, { passive: true });
  document.addEventListener('pointerdown', ripple, { passive: true });
  if (motion.addEventListener) {
    motion.addEventListener('change', () => {
      if (reduce()) {
        document.querySelectorAll('[data-reveal]').forEach(el => el.classList.add('is-in'));
        parallaxEls.forEach(el => { el.style.translate = ''; });
        document.querySelectorAll('.btn__ripple').forEach(el => el.remove());
      } else {
        scheduleParallax();
      }
    });
  }

  window.RM.fx = {
    reduce: reduce,
    reveal: reveal,
    arm: arm,
    parallax: () => { collectParallax(); scheduleParallax(); }
  };
})();

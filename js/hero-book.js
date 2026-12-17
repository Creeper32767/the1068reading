/* 滚动只驱动这一个舞台：书脊为轴翻封面、页叶扇开、摊成两页，再交还正常文档流。
   所有位移都写进 CSS 变量，动画本身交给合成层；滚动值做一次平滑，跟手但不抖。 */
(function () {
  'use strict';

  const hero = document.querySelector('[data-hero]');
  const track = document.getElementById('heroScroll');
  if (!hero || !track) return;

  const book = document.getElementById('heroBook');
  const leaves = book ? Array.from(book.querySelectorAll('.bigbook__leaf')) : [];
  const hint = hero.querySelector('.hero__hint');
  const feed = document.getElementById('feed');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia('(hover: none)');

  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
  const smooth = (a, b, p) => {
    const t = clamp01((p - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const lerp = (a, b, f) => a + (b - a) * f;
  const set = (name, val, unit = '') => hero.style.setProperty(name, val.toFixed(3) + unit);

  /* 提示按钮：平滑滚到信息流，键盘与修饰键保持原生跳转。 */
  if (hint && feed) {
    hint.addEventListener('click', event => {
      if (reduce.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      feed.focus({ preventScroll: true });
      feed.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  }

  let distance = 1;
  let narrow = true;
  let travel = 0.12;
  let rise = 0.05;
  let peak = 1.35;
  let target = 0;        // 滚动位置换算出的目标进度
  let p = 0;             // 平滑后的进度
  let manual = 0;        // 点击翻开的手动进度
  let manualTarget = 0;
  let tiltX = 0;         // 拖动带来的俯仰
  let tiltY = 0;         // 拖动带来的左右转
  let tiltTX = 0;
  let tiltTY = 0;
  let raf = 0;
  let last = 0;

  function measure() {
    narrow = document.documentElement.clientWidth <= 700;
    distance = track.offsetHeight || 1;
    travel = narrow ? 0.08 : 0.12;
    rise = narrow ? 0.07 : 0.05;
    peak = narrow ? 1.5 : 1.35;
  }

  function paint() {
    const open = Math.max(smooth(0.06, 0.36, p), manual);
    const move = smooth(0.18, 0.64, p);
    /* 书先翻完、再淡出；一张空白纸从下面升上来接住，字最后才落到纸上，
       中间不会出现「书没了、页还没来」的一段空白。 */
    const fold = smooth(0.4, 0.52, p);
    const sheet = smooth(0.34, 0.5, p);
    const page = smooth(0.42, 0.54, p);
    const type = smooth(0.05, 0.32, p);

    /* 标题：两行不同步地往上走，朱印轻轻转一点，墨色随之退场。 */
    set('--type-o', 1 - type);
    set('--type-y', -30 * type, 'px');
    set('--word-a-y', -11 * type, 'px');
    set('--word-b-y', -21 * type, 'px');
    set('--seal-r', -4 * type, 'deg');
    set('--seal-s', 1 - 0.08 * type);

    /* 两层薄纸与远处立着的书：只做轻微错位，负责纵深。 */
    set('--sheet-back', -34 * smooth(0, 0.6, p), 'px');
    set('--sheet-front', -18 * smooth(0, 0.6, p), 'px');
    set('--sheet-o', 1 - smooth(0.16, 0.64, p));
    set('--sheet-r', 1.1 * smooth(0, 0.6, p), 'deg');
    set('--mid-y', -10 * smooth(0, 0.6, p), 'px');

    /* 书：先扶正，再翻盖，最后向左后方退场。 */
    set('--book-turn', 17 - 17 * smooth(0.02, 0.24, p) - 4 * open, 'deg');
    set('--book-lean', 3 - 3 * smooth(0.02, 0.24, p), 'deg');
    set('--book-skew', 5 - 5 * smooth(0.02, 0.24, p), 'deg');
    set('--book-s', 1 + peak * move);
    set('--book-x', -100 * travel * move, 'vw');
    set('--book-y', -100 * rise * move, 'svh');
    set('--book-o', 1 - fold);
    set('--drag-x', tiltY, 'deg');
    set('--drag-y', tiltX, 'deg');

    /* 封面绕书脊翻过去；三张页叶跟得慢一点，扇成一个小角度。 */
    set('--cover-r', -172 * open, 'deg');
    /* 封面先起来，页叶再一张比一张慢半拍地跟上去，翻完停在不同角度，像一叠没对齐的纸。 */
    const leafEnd = [-170, -164, -156];
    leaves.forEach((leaf, i) => {
      const from = 0.36 + i * 0.06;
      leaf.style.setProperty('--leaf', (leafEnd[i] * smooth(from, 1, open)).toFixed(3) + 'deg');
    });
    set('--cover-shade', Math.sin(Math.PI * clamp01(open)) * 0.85);
    set('--gutter-o', 0.42 + 0.34 * open);

    /* 影子：书翻开时摊大、变淡，像纸面上的接触阴影。 */
    set('--cast-o', 0.9 - 0.3 * open);
    set('--cast-s', 1 + 0.38 * open);
    set('--cast-y', 5 * open, 'px');

    /* 摊开的那一页：从书里升起来，铺满纸面，最后放大淡出，把位置让给信息流。 */
    /* 纸页不是淡入，而是像一张纸从下面抽上来盖住书；字随后落上去。
       摊开之后就停在这里：继续往下滚，信息流会从下面推上来盖住这一页。 */
    set('--sheet-y', (1 - sheet) * 100, '%');
    set('--spread-o', 1);
    set('--page-o', page);
    set('--spread-s', 0.9 + 0.1 * smooth(0.4, 0.6, p));
    set('--spread-rx', 10 * (1 - smooth(0.4, 0.58, p)), 'deg');
    set('--spread-y', 2 * (1 - smooth(0.4, 0.58, p)), 'svh');
    set('--spread-lift', 0, 'svh');

    /* 纸屑、进度尺：跟着滚动淡出。 */
    set('--mote-o', 1 - smooth(0.05, 0.45, p));
    set('--rail', p);
    set('--rail-o', 1 - smooth(0.55, 0.82, p));

    if (p > 0.48) hero.classList.add('is-page-a');
    else if (p < 0.44) hero.classList.remove('is-page-a');
    hero.classList.toggle('is-open', p > 0.16 || manual > 0.55);
    const gone = target >= 0.999;
    hero.classList.toggle('is-gone', gone);
    hero.inert = gone;
  }

  function kick() {
    if (raf || reduce.matches) return;
    last = 0;
    raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16.7;
    last = now;
    /* 帧率无关的平滑：60fps 时每帧补 20%，掉帧时自动补得更多。 */
    const f = 1 - Math.pow(0.8, dt / 16.7);
    p = lerp(p, target, f);
    manual = lerp(manual, manualTarget, f);
    tiltX = lerp(tiltX, tiltTX, f);
    tiltY = lerp(tiltY, tiltTY, f);
    if (Math.abs(target - p) < 0.0005) p = target;
    if (Math.abs(manualTarget - manual) < 0.0015) manual = manualTarget;
    if (Math.abs(tiltTX - tiltX) < 0.02) tiltX = tiltTX;
    if (Math.abs(tiltTY - tiltY) < 0.02) tiltY = tiltTY;
    paint();
    const busy = p !== target || manual !== manualTarget || tiltX !== tiltTX || tiltY !== tiltTY;
    if (busy) raf = requestAnimationFrame(tick);
  }

  function onScroll() {
    if (reduce.matches) return;
    target = clamp01((window.scrollY || 0) / distance);
    /* 一旦真的往下读，手动翻开的那一页就交还给滚动。 */
    if (target > 0.02 && manualTarget) manualTarget = 0;
    kick();
  }

  /* 拖动书体：左右转、上下俯仰；松手回正。触屏只做轻微倾斜，不抢纵向滚动。 */
  if (book) {
    let dragging = false;
    let pid = null;
    let startX = 0;
    let startY = 0;
    let moved = 0;
    const end = () => {
      if (!dragging) return;
      dragging = false;
      book.classList.remove('is-grabbing');
      if (pid !== null) {
        try { book.releasePointerCapture(pid); } catch (e) { /* 已释放 */ }
        pid = null;
      }
      tiltTX = 0;
      tiltTY = 0;
      /* 鼠标点一下 = 翻开 / 合上；触屏留给滚动，避免误触。 */
      if (moved < 8 && !coarse.matches) manualTarget = manualTarget > 0.5 ? 0 : 1;
      kick();
    };
    book.addEventListener('pointerdown', event => {
      if (reduce.matches) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragging = true;
      moved = 0;
      startX = event.clientX;
      startY = event.clientY;
      pid = event.pointerId;
      book.classList.add('is-grabbing');
      try { book.setPointerCapture(pid); } catch (e) { /* 不支持捕获 */ }
    });
    book.addEventListener('pointermove', event => {
      if (!dragging) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      if (moved < 5) return;
      tiltTY = clamp(dx * 0.11, -13, 13);
      tiltTX = clamp(-dy * 0.09, -9, 9);
      kick();
    });
    book.addEventListener('pointerup', end);
    book.addEventListener('pointercancel', end);
    book.addEventListener('lostpointercapture', end);
  }

  function sync() {
    hero.classList.toggle('hero--scrolling', !reduce.matches);
    if (reduce.matches) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      hero.removeAttribute('style');
      hero.classList.remove('is-gone', 'is-open', 'is-page-a', 'hero--enter');
      hero.inert = false;
      if (book) book.classList.remove('is-grabbable', 'is-grabbing');
      return;
    }
    measure();
    target = clamp01((window.scrollY || 0) / distance);
    p = target;
    paint();
    if (book) book.classList.add('is-grabbable');
    /* 文案填好、首帧画完再演进场，避免先闪一下空白。 */
    if (!hero.classList.contains('hero--enter')) {
      requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add('hero--enter')));
    }
  }

  sync();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => { measure(); onScroll(); paint(); }, { passive: true });
  reduce.addEventListener('change', sync);
})();

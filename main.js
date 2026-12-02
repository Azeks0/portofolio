/* ============================================================
   Page-level ASCII effects:
     1. hero name — block-letter reveal + occasional glitch
     2. [data-scramble] — text decodes from random glyphs on view
     3. .ascii-box — responsive + - | frames, marching on hover
     4. cuneiform reconstruction loop (now fully ASCII-driven)
     5. ASCII bar chart for the paper stats
     6. scroll cue + active nav link
   ============================================================ */

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOISE = '!<>-_\\/[]{}=+*^?#%&$@';
const BLOCKS = '░▒▓';
const rand = (s) => s[Math.floor(Math.random() * s.length)];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function onceVisible(el, cb, threshold = 0.25) {
  if (REDUCED || !('IntersectionObserver' in window)) { cb(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) { io.disconnect(); cb(); }
  }, { threshold });
  io.observe(el);
}

/* ---------- 1. hero name ---------- */
function heroName() {
  const pre = document.querySelector('.hero__ascii');
  if (!pre) return;
  const lines = pre.textContent.replace(/^\n+|\n+$/g, '').split('\n');
  const width = Math.max(...lines.map((l) => l.length));
  const grid = lines.map((l) => l.padEnd(width, ' '));
  pre.textContent = grid.join('\n');
  if (REDUCED) return;

  const delays = grid.map((row) => [...row].map((_, x) => (x / width) * 0.55 + Math.random() * 0.35));
  const DURATION = 1700;
  const start = performance.now();

  function reveal(now) {
    const p = (now - start) / DURATION;
    const out = grid.map((row, y) => [...row].map((c, x) => {
      if (c === ' ') return ' ';
      const d = delays[y][x];
      if (p >= d + 0.12) return c;
      if (p >= d) return rand(BLOCKS);
      return ' ';
    }).join(''));
    pre.textContent = out.join('\n');
    if (p < 1.05) requestAnimationFrame(reveal);
    else { pre.textContent = grid.join('\n'); scheduleGlitch(); }
  }
  requestAnimationFrame(reveal);

  // every few seconds, slice a couple of rows sideways for a beat
  function scheduleGlitch() {
    setTimeout(() => {
      const rows = grid.slice();
      const n = 1 + Math.floor(Math.random() * 2);
      for (let k = 0; k < n; k++) {
        const y = Math.floor(Math.random() * rows.length);
        const shift = Math.random() < 0.5 ? 1 : -1;
        rows[y] = shift > 0 ? ' ' + rows[y].slice(0, -1) : rows[y].slice(1) + ' ';
        rows[y] = [...rows[y]].map((c) => (c !== ' ' && Math.random() < 0.08 ? rand(BLOCKS) : c)).join('');
      }
      pre.textContent = rows.join('\n');
      pre.classList.add('is-glitching');
      setTimeout(() => {
        pre.textContent = grid.join('\n');
        pre.classList.remove('is-glitching');
        scheduleGlitch();
      }, 90 + Math.random() * 80);
    }, 2800 + Math.random() * 3500);
  }
}

/* ---------- 2. scramble-decode text ---------- */
function scramble(el, duration = 900) {
  const final = el.dataset.final ?? el.textContent;
  el.dataset.final = final;
  if (REDUCED) { el.textContent = final; return; }
  const chars = [...final];
  const at = chars.map(() => Math.random() * 0.7);
  const start = performance.now();
  let lastSwap = 0;
  let noise = chars.map(() => rand(NOISE));
  function step(now) {
    const p = (now - start) / duration;
    if (now - lastSwap > 50) { noise = chars.map(() => rand(NOISE)); lastSwap = now; }
    el.textContent = chars.map((c, i) => (c === ' ' || p >= at[i] + 0.3 ? c : noise[i])).join('');
    if (p < 1) requestAnimationFrame(step);
    else el.textContent = final;
  }
  requestAnimationFrame(step);
}

function scrambleOnView() {
  document.querySelectorAll('[data-scramble]').forEach((el) => {
    const final = el.textContent;
    el.dataset.final = final;
    if (!REDUCED) el.textContent = [...final].map((c) => (c === ' ' ? ' ' : rand(NOISE))).join('');
    onceVisible(el, () => scramble(el, +el.dataset.scramble || 900), 0.6);
  });
}

/* ---------- 3. ASCII frames ---------- */
function asciiBoxes() {
  const LONG = 400;
  document.querySelectorAll('.ascii-box').forEach((box) => {
    const label = box.dataset.label ? `-[ ${box.dataset.label} ]` : '';
    const mk = (cls, text) => {
      const s = document.createElement('span');
      s.className = `af ${cls}`;
      s.setAttribute('aria-hidden', 'true');
      s.textContent = text;
      box.appendChild(s);
      return s;
    };
    const topLine = (marker) => {
      const base = ('+' + label + '-'.repeat(LONG)).split('');
      if (marker >= 0) for (let k = 0; k < 5; k++) {
        const i = marker + k;
        if (i > label.length && i < LONG) base[i] = '=';
      }
      return base.join('');
    };
    const bottomLine = (marker) => {
      const base = ('+' + '-'.repeat(LONG)).split('');
      if (marker >= 0) for (let k = 0; k < 5; k++) if (marker + k > 0) base[marker + k] = '=';
      return base.join('');
    };
    const top = mk('af--top', topLine(-1));
    mk('af--tr', '+');
    const bottom = mk('af--bottom', bottomLine(-1));
    mk('af--br', '+');
    mk('af--left', '|\n'.repeat(120));
    mk('af--right', '|\n'.repeat(120));

    if (REDUCED) return;
    let timer = null, pos = 0;
    box.addEventListener('mouseenter', () => {
      const cols = Math.ceil(box.clientWidth / 7.8);
      clearInterval(timer);
      timer = setInterval(() => {
        pos = (pos + 2) % (cols + 6);
        top.textContent = topLine(pos);
        bottom.textContent = bottomLine(cols - pos);
      }, 40);
    });
    box.addEventListener('mouseleave', () => {
      clearInterval(timer);
      top.textContent = topLine(-1);
      bottom.textContent = bottomLine(-1);
    });
  });
}

/* ---------- 4. reconstruction loop ---------- */
function reconstruction() {
  const stage = document.querySelector('.reconstruction__stage');
  if (!stage) return;
  const glyphs = [...stage.querySelectorAll('.reconstruction__cuneiform .glyph')];
  const translitEl = stage.querySelector('.reconstruction__translit');
  const engineEl = stage.querySelector('.reconstruction__engine');
  const engineWrap = stage.querySelector('.reconstruction__engine-wrap');
  const translationEl = stage.querySelector('.reconstruction__translation');

  // lock each glyph's width so glitching never reflows the line
  glyphs.forEach((g) => {
    g.dataset.glyph = g.dataset.resolved || g.textContent;
    if (g.dataset.resolved) g.textContent = g.dataset.resolved;
  });
  const lockWidths = () => glyphs.forEach((g) => {
    g.style.width = '';
    g.style.width = `${g.getBoundingClientRect().width}px`;
  });

  const words = [...translitEl.querySelectorAll('.word')].map((w) => ({
    text: w.textContent.trim(), gap: w.classList.contains('gap'),
  }));
  const translation = translationEl.textContent.trim();

  /* engine: tiny 3-layer net -> flowing channel -> rule block */
  const NET = [
    "o-.   .-o  ",
    "o-+-o-+-o-.",
    "o-+-o-+-o-+",
    "o-'   '-o-'",
    "           ",
  ];
  const CH_LEN = 10;
  function engineFrame(t) {
    const step = Math.floor(t * 12);
    // neurons flicker as they fire
    const rows = NET.map((r) => [...r].map((c) => {
      if (c !== 'o') return c;
      return Math.random() < 0.18 ? (Math.random() < 0.5 ? '@' : 'O') : c;
    }).join(''));
    // marching arrows carry the signal into the rule block
    let channel = '';
    for (let k = 0; k < CH_LEN - 1; k++) channel += (((k - step) % 4) + 4) % 4 === 0 ? '>' : '-';
    channel += '>';
    const bars = [0, 1, 2].map((i) => {
      const len = 3 + Math.round((Math.sin(t * (1.6 + i * 0.7) + i * 2) * 0.5 + 0.5) * 6);
      return ' ' + '='.repeat(len).padEnd(9, ' ');
    });
    const pad = ' '.repeat(CH_LEN);
    return [
      rows[0] + pad + ".----------.",
      rows[1] + pad + "|" + bars[0] + "|",
      rows[2] + channel + "|" + bars[1] + "|",
      rows[3] + pad + "|" + bars[2] + "|",
      rows[4] + pad + "'----------'",
    ].join('\n');
  }

  const RISE = 5.5, HOLD_FULL = 1.8, HOLD_EMPTY = 1.2;
  const CYCLE = RISE * 2 + HOLD_FULL + HOLD_EMPTY;
  function loopProgress(e) {
    const t = e % CYCLE;
    if (t < RISE) return t / RISE;
    if (t < RISE + HOLD_FULL) return 1;
    if (t < RISE * 2 + HOLD_FULL) return 1 - (t - RISE - HOLD_FULL) / RISE;
    return 0;
  }

  const gapAt = [0.45, 0.92];
  const translitLen = words.reduce((n, w) => n + w.text.length + 1, 0);
  let cache = {};
  const write = (el, key, html) => { if (cache[key] !== html) { cache[key] = html; el.innerHTML = html; } };

  function render(p1, p2, p3, pe, t) {
    const tick = Math.floor(t * 16); // how often noise characters re-roll

    // cuneiform: gaps get "scanned" then resolved; whole line glitches out with p2
    let gi = 0;
    glyphs.forEach((g, i) => {
      let html, cls = '';
      const out = (i / glyphs.length) * 0.5;
      if (p2 > out + 0.3) { html = '&nbsp;'; }
      else if (p2 > out) { html = esc(rand(NOISE)); cls = 'is-noise'; }
      else if (g.classList.contains('gap')) {
        const at = gapAt[gi];
        if (p1 >= at) { html = g.dataset.glyph; cls = 'is-resolved'; }
        else if (p1 > at - 0.35) { html = esc(rand('?#%&@')); cls = 'is-scanning'; }
        else { html = '?'; cls = 'is-missing'; }
      } else html = g.dataset.glyph;
      if (g.classList.contains('gap')) gi++;
      const key = `g${i}`;
      const noisy = cls === 'is-noise' || cls === 'is-scanning';
      const sig = noisy ? `${cls}|${tick}` : `${cls}|${html}`;
      if (cache[key] !== sig) {
        cache[key] = sig;
        g.innerHTML = html;
        g.className = `glyph${g.classList.contains('gap') ? ' gap' : ''} ${cls}`;
      }
    });

    // transliteration decodes in left-to-right from noise
    let k = 0;
    const html = words.map((w) => {
      const inner = [...w.text].map((c) => {
        const th = (k++ / translitLen) * 0.6 + 0.05;
        if (p2 >= th + 0.3) return esc(c);
        if (p2 >= th) return `<span class="noise">${esc(rand(NOISE))}</span>`;
        return `<span class="ghost">${esc(c)}</span>`;
      }).join('');
      k++;
      return `<span class="word${w.gap ? ' gap' : ''}">${inner}</span>`;
    }).join(' ');
    if (cache.tt !== tick || p2 === 0 || p2 === 1) { cache.tt = tick; write(translitEl, 'translit', html); }

    // engine
    engineWrap.style.opacity = pe.toFixed(3);
    if (pe > 0.01) engineEl.textContent = engineFrame(t);

    // translation types itself out
    const n = Math.floor(p3 * translation.length);
    const cursor = p3 > 0 && p3 < 1 ? '<span class="cursor">█</span>' : '';
    write(translationEl, 'tr',
      `${esc(translation.slice(0, n))}${cursor}<span class="ghost">${esc(translation.slice(n))}</span>`);
  }

  if (REDUCED) {
    engineEl.textContent = engineFrame(0);
    render(1, 1, 1, 0, 0);
    // show the resolved line rather than the glitched-out state
    glyphs.forEach((g) => {
      g.innerHTML = g.dataset.glyph;
      if (g.dataset.resolved) g.classList.add('is-resolved');
    });
    stage.classList.add('is-static');
    return;
  }

  const start = performance.now();
  let visible = true;
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(stage);
  (document.fonts?.ready ?? Promise.resolve()).then(lockWidths);
  window.addEventListener('resize', lockWidths);

  // the cuneiform layer and transliteration layer overlap; the
  // cuneiform glitches away as p2 rises, so swap stacking with p2
  function tick(now) {
    requestAnimationFrame(tick);
    if (!visible) return;
    const t = (now - start) / 1000;
    const pr = loopProgress(t);
    const p1 = clamp01(pr * 3);
    const p2 = clamp01(pr * 3 - 1);
    const p3 = clamp01(pr * 3 - 2);
    render(p1, p2, p3, p1 * (1 - p2), t);
  }
  requestAnimationFrame(tick);
}

/* ---------- 5. ASCII stats chart ---------- */
function statsChart() {
  const pre = document.querySelector('.ascii-chart');
  if (!pre) return;
  const W = 20;
  const bar = (v) => {
    const f = Math.round((v / 100) * W);
    return `[${'#'.repeat(f)}${'.'.repeat(W - f)}]`;
  };
  const draw = (k) => {
    const a = 18.0 * k, b = 86.7 * k, d = 68.7 * k, n = Math.round(370 * k);
    pre.innerHTML = [
      `<span class="dim">hit@10 · masked-token prediction</span>`,
      ``,
      `vanilla mBERT  <span class="dim">${bar(a)}</span> ${a.toFixed(1).padStart(5)}%`,
      `+ validator    <span class="hi">${bar(b)}</span> <span class="hi">${b.toFixed(1).padStart(5)}%</span>`,
      `               <span class="cy">${('+' + d.toFixed(1)).padStart(W + 2)}pp</span>`,
      ``,
      `annotated tablets <span class="dim">${'.'.repeat(W - 3)}</span> <span class="hi">${String(n).padStart(4)}</span>`,
    ].join('\n');
  };
  draw(REDUCED ? 1 : 0);
  onceVisible(pre, () => {
    const start = performance.now();
    const step = (now) => {
      const p = clamp01((now - start) / 1600);
      draw(1 - Math.pow(1 - p, 3));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, 0.5);
}

/* ---------- 6. scroll cue + nav ---------- */
function scrollCue() {
  const pre = document.querySelector('.scroll-cue__ascii');
  if (!pre || REDUCED) return;
  const H = 4;
  let k = 0;
  setInterval(() => {
    const rows = [];
    for (let i = 0; i < H; i++) rows.push(i === k ? 'v' : i < k ? '|' : ':');
    pre.textContent = rows.join('\n');
    k = (k + 1) % H;
  }, 220);
}

function navActive() {
  const links = [...document.querySelectorAll('.nav__links a')];
  const map = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      const a = map.get(e.target.id);
      if (a && e.isIntersecting) {
        links.forEach((l) => l.classList.remove('is-active'));
        a.classList.add('is-active');
      }
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  map.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

heroName();
scrambleOnView();
asciiBoxes();
reconstruction();
statsChart();
scrollCue();
navActive();

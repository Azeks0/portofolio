/* ============================================================
   AsciiSurface — a tiny character-grid renderer drawn onto a
   <canvas>. Scenes project their geometry into cell space, then
   call set()/line()/text(); render() paints every non-empty cell
   as a monospace glyph. A per-cell depth buffer keeps nearer
   characters on top, exactly like a z-buffer for pixels.
   ============================================================ */

export const COLORS = [
  'transparent', // 0 — empty
  '#16244a',     // 1 — very dim blue
  '#24408f',     // 2 — dim blue
  '#3d76ff',     // 3 — electric blue
  '#5b8dff',     // 4 — bright blue
  '#59d6ff',     // 5 — cyan glow
  '#eafcff',     // 6 — white-hot
  '#9aa1af',     // 7 — raw scan gray
  '#4a505e',     // 8 — dark gray
];

export const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class AsciiSurface {
  constructor(canvas, { fontSize = 12, lineHeight = 1.3 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.fontSize = fontSize;
    this.lineHeight = lineHeight;
    this.cols = 0;
    this.rows = 0;
  }

  setFontSize(px) {
    this.fontSize = px;
  }

  get font() {
    return `500 ${this.fontSize}px 'JetBrains Mono', ui-monospace, monospace`;
  }

  resize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.font = this.font;
    this.cw = this.ctx.measureText('M').width || this.fontSize * 0.6;
    this.ch = this.fontSize * this.lineHeight;
    this.cols = Math.max(1, Math.floor(w / this.cw));
    this.rows = Math.max(1, Math.floor(h / this.ch));
    // center the grid inside the canvas
    this.ox = (w - this.cols * this.cw) / 2;
    this.oy = (h - this.rows * this.ch) / 2;
    const n = this.cols * this.rows;
    this.chars = new Array(n).fill('');
    this.color = new Uint8Array(n);
    this.depth = new Float32Array(n);
    this.clear();
  }

  clear() {
    this.chars.fill('');
    this.color.fill(0);
    this.depth.fill(-Infinity);
  }

  /* pixel -> cell helpers */
  cx(px) { return Math.floor((px - this.ox) / this.cw); }
  cy(py) { return Math.floor((py - this.oy) / this.ch); }

  set(x, y, ch, color, depth = 0) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    const i = y * this.cols + x;
    if (depth < this.depth[i]) return;
    this.depth[i] = depth;
    this.chars[i] = ch;
    this.color[i] = color;
  }

  /* slope-aware ASCII line: picks - | / \ from the on-screen angle */
  slopeChar(dx, dy) {
    const a = Math.atan2(dy * this.ch, dx * this.cw); // true visual angle
    let deg = (a * 180) / Math.PI;
    if (deg < 0) deg += 180;
    if (deg < 22.5 || deg >= 157.5) return '-';
    if (deg < 67.5) return '\\';
    if (deg < 112.5) return '|';
    return '/';
  }

  /* Bresenham in cell space. `ch` null = auto slope char.
     `fraction` lets a line be partially "drawn on". */
  line(x0, y0, x1, y1, color, d0 = 0, d1 = 0, ch = null, fraction = 1) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const glyph = ch || this.slopeChar(x1 - x0, y1 - y0);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    const steps = Math.max(dx, -dy) || 1;
    const maxStep = Math.floor(steps * fraction);
    let err = dx + dy, x = x0, y = y0, s = 0;
    // guard against absurd off-screen lines
    if (steps > 2000) return;
    for (;;) {
      this.set(x, y, glyph, color, d0 + (d1 - d0) * (s / steps));
      if ((x === x1 && y === y1) || s >= maxStep) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
      s++;
    }
  }

  text(x, y, str, color, depth = 1e9) {
    for (let k = 0; k < str.length; k++) this.set(x + k, y, str[k], color, depth);
  }

  render() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.font = this.font;
    ctx.textBaseline = 'top';
    const { cols, chars, color, cw, ch, ox, oy } = this;
    const yPad = (ch - this.fontSize) / 2;
    for (let c = 1; c < COLORS.length; c++) {
      ctx.fillStyle = COLORS[c];
      for (let i = 0; i < chars.length; i++) {
        if (color[i] !== c || !chars[i]) continue;
        const x = i % cols;
        const y = (i - x) / cols;
        ctx.fillText(chars[i], ox + x * cw, oy + y * ch + yPad);
      }
    }
  }
}

/* Wait for the mono font so glyph metrics are measured correctly. */
export function fontsReady() {
  if (document.fonts && document.fonts.ready) {
    return Promise.race([
      document.fonts.load("500 12px 'JetBrains Mono'").then(() => document.fonts.ready),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  }
  return Promise.resolve();
}

/* Only animate while the element is on screen — saves CPU/battery. */
export function whenVisible(el, cb) {
  let visible = true;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      cb(visible);
    }, { rootMargin: '100px' }).observe(el);
  }
  return () => visible;
}

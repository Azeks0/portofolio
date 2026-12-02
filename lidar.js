import { AsciiSurface, REDUCED_MOTION, fontsReady, whenVisible } from './ascii.js';

/* ============================================================
   ASCII point-cloud "scan" — a sidewalk beside a road, a pedestrian
   pacing the sidewalk and a parked car. Same self-running loop:
     p1 — the scan resolves in (points appear in random order)
     p2 — points dissolve from raw gray '.' to classified glyphs
          (ground ':' , pedestrian '#', car '%')
     p3 — ASCII bounding boxes are drawn on edge by edge and the
          detection labels type themselves out
   A scan sweep rolls through the depth of the scene, flaring the
   points it passes.
   ============================================================ */

const canvas = document.getElementById('lidar-canvas');
const panel = document.querySelector('.lidar-panel');

if (canvas && panel) {
  const surface = new AsciiSurface(canvas, { fontSize: 11, lineHeight: 1.2 });

  const SIDEWALK_Z = [-0.9, -0.3];
  const ROAD_Z = [-2.5, -1.1];
  const X_RANGE = [-3, 3];

  const pts = []; // {x,y,z,cluster,seed}
  const add = (x, y, z, cluster) => pts.push({ x, y, z, cluster, seed: Math.random() });

  function sampleBoxSurface(cx, cy, cz, sx, sy, sz, count, cluster) {
    const faces = ['-x', '+x', '+y', '-z', '+z'];
    for (let i = 0; i < count; i++) {
      const face = faces[Math.floor(Math.random() * faces.length)];
      const u = (Math.random() - 0.5) * sx;
      const v = (Math.random() - 0.5) * sy;
      const w = (Math.random() - 0.5) * sz;
      let x, y, z;
      switch (face) {
        case '-x': x = -sx / 2; y = v; z = w; break;
        case '+x': x = sx / 2; y = v; z = w; break;
        case '+y': x = u; y = sy / 2; z = w; break;
        case '-z': x = u; y = v; z = -sz / 2; break;
        default: x = u; y = v; z = sz / 2;
      }
      add(cx + x, cy + sy / 2 + y, cz + z, cluster);
    }
  }

  // sidewalk paving
  for (let x = X_RANGE[0]; x <= X_RANGE[1]; x += 0.22) {
    for (let z = SIDEWALK_Z[0]; z <= SIDEWALK_Z[1]; z += 0.12) {
      add(x + (Math.random() - 0.5) * 0.05, Math.random() * 0.015, z + (Math.random() - 0.5) * 0.05, 'ground');
    }
  }
  // curb line
  for (let x = X_RANGE[0]; x <= X_RANGE[1]; x += 0.08) add(x, 0.05, -1.0, 'curb');
  // road
  for (let x = X_RANGE[0]; x <= X_RANGE[1]; x += 0.2) {
    for (let z = ROAD_Z[0]; z <= ROAD_Z[1]; z += 0.17) {
      add(x + (Math.random() - 0.5) * 0.06, Math.random() * 0.015, z + (Math.random() - 0.5) * 0.06, 'ground');
    }
  }
  // dashed lane markings
  const laneZ = (ROAD_Z[0] + ROAD_Z[1]) / 2;
  for (let x = X_RANGE[0]; x <= X_RANGE[1]; x += 0.06) {
    if (Math.floor((x + 3) / 0.5) % 2 === 0) continue;
    add(x, 0.02, laneZ, 'lane');
  }

  // pedestrian (local space, x translated each frame)
  const pedZ = (SIDEWALK_Z[0] + SIDEWALK_Z[1]) / 2;
  const pedStart = pts.length;
  for (let i = 0; i < 110; i++) {
    const t = Math.random();
    const y = 0.22 + t * 1.2;
    const r = 0.14 * (1 - Math.abs(t - 0.5) * 0.3);
    const a = Math.random() * Math.PI * 2;
    add(Math.cos(a) * r, y, pedZ + Math.sin(a) * r, 'pedestrian');
  }
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    const p = Math.random() * Math.PI;
    const r = 0.12;
    add(r * Math.sin(p) * Math.cos(a), 1.5 + r * Math.cos(p), pedZ + r * Math.sin(p) * Math.sin(a), 'pedestrian');
  }
  // legs — two thin columns so the figure reads as a person
  for (let i = 0; i < 30; i++) {
    const leg = i % 2 ? 0.06 : -0.06;
    add(leg, Math.random() * 0.24, pedZ, 'pedestrian');
  }
  const pedEnd = pts.length;
  const pedLocalX = pts.slice(pedStart, pedEnd).map((p) => p.x);
  const WALK_RANGE = 1.6;

  // parked car
  const carX = 1.1, carZ = laneZ;
  sampleBoxSurface(carX, 0.02, carZ, 1.9, 0.42, 0.85, 220, 'car');
  sampleBoxSurface(carX - 0.15, 0.44, carZ, 1.05, 0.32, 0.62, 110, 'car');

  function bounds(cluster, pad) {
    const b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const p of pts) {
      if (p.cluster !== cluster) continue;
      [p.x, p.y, p.z].forEach((v, k) => {
        if (v < b.min[k]) b.min[k] = v;
        if (v > b.max[k]) b.max[k] = v;
      });
    }
    b.min = b.min.map((v) => v - pad);
    b.max = b.max.map((v) => v + pad);
    return b;
  }
  const pedBounds = bounds('pedestrian', 0.1);
  const carBounds = bounds('car', 0.06);

  /* ---------- camera: eye (0,3.4,2.6) looking at (0,0,-1.6) ---------- */
  const eye = [0, 2.7, 3.1];
  const target = [0.25, -0.15, -1.5];
  const norm = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const fwd = norm(target.map((v, i) => v - eye[i]));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const F = 1 / Math.tan((46 * Math.PI) / 360);

  let groupRot = 0;
  const out = [0, 0, 0];
  function project(x, y, z) {
    // gentle group drift around Y
    const c = Math.cos(groupRot), s = Math.sin(groupRot);
    const rx = x * c + z * s;
    const rz = -x * s + z * c;
    const d = [rx - eye[0], y - eye[1], rz - eye[2]];
    const cx = dot(d, right), cy = dot(d, up), cz = dot(d, fwd);
    const aspect = surface.width / surface.height;
    out[0] = ((cx * F) / (cz * aspect) * 0.5 + 0.5) * surface.width;
    out[1] = (-(cy * F) / cz * 0.5 + 0.5) * surface.height;
    out[2] = -cz; // larger = nearer
    return out;
  }

  /* ---------- loop progress (rise / hold / fall / hold) ---------- */
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const RISE = 5.5, HOLD_FULL = 1.8, HOLD_EMPTY = 1.2;
  const CYCLE = RISE * 2 + HOLD_FULL + HOLD_EMPTY;
  function loopProgress(e) {
    const t = e % CYCLE;
    if (t < RISE) return t / RISE;
    if (t < RISE + HOLD_FULL) return 1;
    if (t < RISE * 2 + HOLD_FULL) return 1 - (t - RISE - HOLD_FULL) / RISE;
    return 0;
  }

  const CLASS_GLYPH = { ground: ':', curb: '=', lane: '=', pedestrian: '#', car: '%' };
  const CLASS_COLOR = { ground: 2, curb: 3, lane: 3, pedestrian: 5, car: 4 };

  function drawBox(b, offsetX, frac, label) {
    if (frac <= 0) return;
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
    const corners = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ].map(([x, y, z]) => {
      const p = project(x + offsetX, y, z);
      return [surface.cx(p[0]), surface.cy(p[1])];
    });
    const E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    E.forEach(([a, c], k) => {
      // edges are drawn on one after another
      const local = clamp01(frac * E.length - k * 0.55);
      if (local <= 0) return;
      surface.line(corners[a][0], corners[a][1], corners[c][0], corners[c][1], 4, 1e6, 1e6, null, local);
    });
    if (frac > 0.85) corners.forEach(([x, y]) => surface.set(x, y, '+', 5, 1e7));

    // label above the top-front of the box
    const top = corners.reduce((m, c) => (c[1] < m[1] ? c : m), corners[0]);
    const cxs = corners.map((c) => c[0]);
    const mid = Math.round((Math.min(...cxs) + Math.max(...cxs)) / 2);
    const n = Math.floor(clamp01((frac - 0.3) / 0.6) * label.length);
    if (n > 0) {
      const shown = label.slice(0, n) + (n < label.length ? '_' : '');
      surface.text(mid - Math.floor(label.length / 2), top[1] - 2, shown, 6);
    }
  }

  let elapsed = 0;
  let last = performance.now();
  let isVisible = () => true;

  function draw() {
    const t = elapsed;
    let p1 = 1, p2 = 1, p3 = 1;
    if (!REDUCED_MOTION) {
      const pr = loopProgress(t);
      p1 = clamp01(pr * 3);
      p2 = clamp01(pr * 3 - 1);
      p3 = clamp01(pr * 3 - 2);
      groupRot = Math.sin(t * 0.12) * 0.04;
    }

    const walkX = -0.4 + (REDUCED_MOTION ? 0 : Math.sin(t * 0.18) * WALK_RANGE);
    for (let i = pedStart; i < pedEnd; i++) pts[i].x = pedLocalX[i - pedStart] + walkX;

    const sweepZ = REDUCED_MOTION ? 99 : -2.6 + ((t * 0.22) % 1) * 3.2;

    surface.clear();
    for (const p of pts) {
      // scan resolve: always show a faint 15% of points, rest appear with p1
      if (p.seed > 0.15 + p1 * 0.85) continue;
      const pr = project(p.x, p.y, p.z);
      const classified = p.seed < p2 * 1.05 - 0.02;
      let ch = '.', color = 8;
      if (classified) {
        ch = CLASS_GLYPH[p.cluster];
        color = CLASS_COLOR[p.cluster];
      } else if (p.cluster === 'pedestrian' || p.cluster === 'car') {
        ch = '+'; color = 7;
      } else if (p.cluster !== 'ground') {
        color = 7;
      }
      // sweep flare
      if (Math.abs(p.z - sweepZ) < 0.09) { color = classified ? 6 : 7; if (ch === '.') ch = '-'; }
      surface.set(surface.cx(pr[0]), surface.cy(pr[1]), ch, color, pr[2]);
    }

    drawBox(pedBounds, walkX, p3, '[PEDESTRIAN 0.97]');
    drawBox(carBounds, 0, p3, '[CAR 0.91]');

    // HUD in the top-left corner, like a scanner readout
    const phase = p3 > 0 ? 'DETECT' : p2 > 0 ? 'CLASSIFY' : 'SCAN';
    const pct = Math.round((p1 + p2 + p3) / 3 * 100).toString().padStart(3, ' ');
    surface.text(1, 0, `> lidar.${phase.toLowerCase()}()`, 4);
    const barW = 12;
    const fill = Math.round(((p1 + p2 + p3) / 3) * barW);
    surface.text(1, 1, `[${'#'.repeat(fill)}${'.'.repeat(barW - fill)}] ${pct}%`, 2);

    surface.render();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!isVisible()) return;
    elapsed += dt;
    draw();
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    surface.setFontSize(w < 420 ? 9 : 11);
    surface.resize(w, h);
    if (REDUCED_MOTION) draw();
  }

  fontsReady().then(() => {
    resize();
    window.addEventListener('resize', resize);
    isVisible = whenVisible(panel, () => {});
    if (!REDUCED_MOTION) requestAnimationFrame(frame);
  });
}

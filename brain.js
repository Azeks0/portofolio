import { AsciiSurface, REDUCED_MOTION, fontsReady, whenVisible } from './ascii.js';

/* ============================================================
   ASCII neural brain — the same brain-shaped graph as before
   (Fibonacci-sphere nodes mapped onto a two-lobed surface, K-NN
   edges, ambient shimmer, random surges and signals walking the
   graph), but projected into a character grid instead of WebGL.
   Depth picks the glyph and colour: far = '.', near = 'o'/'O',
   synapses use slope characters - | / \, signals are '@'.
   ============================================================ */

const NODE_COUNT = 420;
const K_NEAREST = 3;
const MAX_EDGE_DIST = 0.38;
const BASE_ROTATE_SPEED = 0.11;
const JITTER_AMPLITUDE = 0.026;
const JITTER_SPEED = 0.85;
const POINTER_INFLUENCE = 0.35;

const AMBIENT_BASE = 0.28;
const AMBIENT_AMPLITUDE = 0.22;
const AMBIENT_SPEED = 0.75;
const SURGE_MIN_INTERVAL = 0.03;
const SURGE_MAX_INTERVAL = 0.12;
const SURGE_BURST_MIN = 3;
const SURGE_BURST_MAX = 9;
const SURGE_DECAY_SPEED = 3.6;
const SURGE_PEAK = 1.6;

const SIGNAL_COUNT = 18;
const SIGNAL_PATH_MIN = 3;
const SIGNAL_PATH_MAX = 7;
const SIGNAL_SEGMENT_TIME_MIN = 0.12;
const SIGNAL_SEGMENT_TIME_MAX = 0.22;
const SIGNAL_RESPAWN_MIN = 0.02;
const SIGNAL_RESPAWN_MAX = 0.2;
const SIGNAL_EDGE_PEAK = 4.5;
const SIGNAL_NODE_PEAK = 3.8;
const SIGNAL_NODE_DECAY_SPEED = 7;

const CAMERA_Z = 6.2;
const FOV = (42 * Math.PI) / 180;

/* ---------- geometry (same maths as the WebGL version) ---------- */
function pseudoNoise3(x, y, z, seed = 0) {
  return (
    Math.sin(x * 1.7 + seed) * Math.cos(y * 2.3 - seed) +
    Math.sin(y * 1.3 + z * 1.9 + seed * 0.7) +
    Math.cos(x * 2.1 - z * 1.4 + seed * 1.3)
  ) / 3;
}

function brainPoint(theta, phi) {
  const x = Math.sin(theta) * Math.cos(phi);
  const y = Math.cos(theta);
  const z = Math.sin(theta) * Math.sin(phi);
  const sx = 1.0, sy = 0.84, sz = 1.22;
  const fissure = Math.exp(-Math.pow(x * 4.4, 2)) * Math.max(0, y) * 0.17;
  const bottomFlatten = y < -0.5 ? (y + 0.5) * 0.4 : 0;
  const taper = 1 - Math.max(0, Math.abs(z) - 0.82) * 0.55;
  const wrinkle = 1 + pseudoNoise3(x * 3.1, y * 3.1, z * 3.1, 0) * 0.055;
  const r = wrinkle * taper;
  let px = x * sx * r;
  const py = y * sy * r - fissure - bottomFlatten;
  const pz = z * sz * r;
  px += Math.sign(x || 1) * fissure * 0.55;
  return [px, py, pz];
}

function generateBrainPoints(n) {
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const t = golden * i;
    const x = Math.cos(t) * radiusAtY;
    const z = Math.sin(t) * radiusAtY;
    pts.push(brainPoint(Math.acos(Math.max(-1, Math.min(1, y))), Math.atan2(z, x)));
  }
  return pts;
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function buildEdges(points, k, maxDist) {
  const seen = new Set();
  const edges = [];
  for (let i = 0; i < points.length; i++) {
    const d = [];
    for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      const dd = dist(points[i], points[j]);
      if (dd < maxDist) d.push([dd, j]);
    }
    d.sort((a, b) => a[0] - b[0]);
    for (let m = 0; m < Math.min(k, d.length); m++) {
      const j = d[m][1];
      const key = i < j ? `${i}_${j}` : `${j}_${i}`;
      if (!seen.has(key)) { seen.add(key); edges.push([i, j]); }
    }
  }
  return edges;
}

/* ---------- state ---------- */
const canvas = document.getElementById('brain-canvas');
const hero = document.querySelector('.hero');

if (canvas && hero) {
  const surface = new AsciiSurface(canvas, { fontSize: 12, lineHeight: 1.25 });

  const base = generateBrainPoints(NODE_COUNT);
  const edges = buildEdges(base, K_NEAREST, MAX_EDGE_DIST);
  const cur = base.map((p) => p.slice());
  const phases = Array.from({ length: NODE_COUNT }, () => Math.random() * Math.PI * 2);
  const nodeGlow = new Float32Array(NODE_COUNT);
  const edgePulse = new Float32Array(edges.length);
  const edgePhase = Array.from({ length: edges.length }, () => Math.random() * Math.PI * 2);

  const adjacency = Array.from({ length: NODE_COUNT }, () => []);
  const edgeIndex = new Map();
  edges.forEach(([a, b], e) => {
    adjacency[a].push(b);
    adjacency[b].push(a);
    edgeIndex.set(a < b ? `${a}_${b}` : `${b}_${a}`, e);
  });

  /* projected positions, reused each frame */
  const sx = new Float32Array(NODE_COUNT);
  const sy = new Float32Array(NODE_COUNT);
  const sd = new Float32Array(NODE_COUNT); // nearness 0..1

  let scale = 2.1;
  let rotY = 0, rotX = -0.15;
  let autoRot = 0;
  let pointerX = 0, pointerY = 0;
  let nextSurgeAt = 0;

  window.addEventListener('pointermove', (e) => {
    pointerX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerY = (e.clientY / window.innerHeight) * 2 - 1;
  });

  function randomWalk() {
    const len = SIGNAL_PATH_MIN + Math.floor(Math.random() * (SIGNAL_PATH_MAX - SIGNAL_PATH_MIN + 1));
    let start = Math.floor(Math.random() * NODE_COUNT);
    for (let t = 0; t < 20 && adjacency[start].length === 0; t++) start = Math.floor(Math.random() * NODE_COUNT);
    if (!adjacency[start].length) return null;
    const path = [start];
    let prev = -1, curN = start;
    for (let i = 1; i < len; i++) {
      const nb = adjacency[curN];
      const cand = nb.filter((n) => n !== prev);
      const pool = cand.length ? cand : nb;
      const next = pool[Math.floor(Math.random() * pool.length)];
      path.push(next);
      prev = curN;
      curN = next;
    }
    return path.length >= 2 ? path : null;
  }

  const signals = Array.from({ length: SIGNAL_COUNT }, () => ({
    active: false,
    respawnAt: Math.random() * SIGNAL_RESPAWN_MAX,
    path: null, seg: 0, segStart: 0, segDur: 0.15,
  }));

  function updateSignal(s, t) {
    if (!s.active) {
      if (t >= s.respawnAt) {
        const w = randomWalk();
        if (!w) { s.respawnAt = t + 0.2; return null; }
        Object.assign(s, {
          path: w, seg: 0, segStart: t, active: true,
          segDur: SIGNAL_SEGMENT_TIME_MIN + Math.random() * (SIGNAL_SEGMENT_TIME_MAX - SIGNAL_SEGMENT_TIME_MIN),
        });
      } else return null;
    }
    let u = (t - s.segStart) / s.segDur;
    if (u >= 1) {
      s.seg++;
      if (s.seg >= s.path.length - 1) {
        s.active = false;
        s.respawnAt = t + SIGNAL_RESPAWN_MIN + Math.random() * (SIGNAL_RESPAWN_MAX - SIGNAL_RESPAWN_MIN);
        return null;
      }
      s.segStart = t;
      u = 0;
    }
    const a = s.path[s.seg], b = s.path[s.seg + 1];
    const e = edgeIndex.get(a < b ? `${a}_${b}` : `${b}_${a}`);
    const crossing = Math.sin(Math.min(u, 1) * Math.PI);
    if (e !== undefined) edgePulse[e] = Math.max(edgePulse[e], crossing * SIGNAL_EDGE_PEAK);
    nodeGlow[a] = Math.max(nodeGlow[a], (1 - u) * SIGNAL_NODE_PEAK);
    nodeGlow[b] = Math.max(nodeGlow[b], u * SIGNAL_NODE_PEAK);
    return [a, b, u];
  }

  /* rotate + perspective-project every node into pixel space */
  function project() {
    const cyR = Math.cos(rotY), syR = Math.sin(rotY);
    const cxR = Math.cos(rotX), sxR = Math.sin(rotX);
    const czR = Math.cos(0.05), szR = Math.sin(0.05);
    const f = 1 / Math.tan(FOV / 2);
    const aspect = surface.width / surface.height;
    for (let i = 0; i < NODE_COUNT; i++) {
      let [x, y, z] = cur[i];
      x *= scale; y *= scale; z *= scale;
      // Y rotation
      let x1 = x * cyR + z * syR;
      let z1 = -x * syR + z * cyR;
      // X rotation
      let y1 = y * cxR - z1 * sxR;
      let z2 = y * sxR + z1 * cxR;
      // slight Z roll
      const x2 = x1 * czR - y1 * szR;
      const y2 = x1 * szR + y1 * czR;
      const d = CAMERA_Z - z2;
      const ndcX = (x2 * f) / (d * aspect);
      const ndcY = (y2 * f) / d;
      sx[i] = (ndcX * 0.5 + 0.5) * surface.width;
      sy[i] = (-ndcY * 0.5 + 0.5) * surface.height;
      sd[i] = Math.max(0, Math.min(1, (z2 + 2.6) / 5.2));
    }
  }

  function draw(t, dt) {
    surface.clear();
    project();

    // synapses
    for (let e = 0; e < edges.length; e++) {
      if (edgePulse[e] > 0.001) edgePulse[e] *= Math.exp(-dt * SURGE_DECAY_SPEED);
      else edgePulse[e] = 0;
      const [a, b] = edges[e];
      const near = (sd[a] + sd[b]) / 2;
      const ambient = 0.5 + 0.5 * Math.sin(t * AMBIENT_SPEED + edgePhase[e]);
      const intensity = (AMBIENT_BASE + AMBIENT_AMPLITUDE * ambient) * (0.35 + near) + edgePulse[e];
      let color, ch = null;
      if (intensity < 0.32) { color = 1; ch = '.'; }
      else if (intensity < 0.55) { color = 2; ch = near < 0.5 ? '.' : null; }
      else if (intensity < 1.0) color = 3;
      else if (intensity < 2.0) color = 4;
      else color = 5;
      surface.line(
        surface.cx(sx[a]), surface.cy(sy[a]),
        surface.cx(sx[b]), surface.cy(sy[b]),
        color, sd[a] - 0.01, sd[b] - 0.01, ch
      );
    }

    // neurons
    for (let i = 0; i < NODE_COUNT; i++) {
      if (nodeGlow[i] > 0.001) nodeGlow[i] *= Math.exp(-dt * SIGNAL_NODE_DECAY_SPEED);
      else nodeGlow[i] = 0;
      const g = nodeGlow[i];
      const n = sd[i];
      let ch, color;
      if (g > 1.2) { ch = '*'; color = 6; }
      else if (g > 0.4) { ch = 'O'; color = 5; }
      else if (n > 0.72) { ch = 'O'; color = 4; }
      else if (n > 0.45) { ch = 'o'; color = 4; }
      else if (n > 0.25) { ch = 'o'; color = 3; }
      else { ch = '.'; color = 2; }
      surface.set(surface.cx(sx[i]), surface.cy(sy[i]), ch, color, n + 0.02);
    }

    // travelling signals
    for (const s of signals) {
      const r = REDUCED_MOTION ? null : updateSignal(s, t);
      if (!r) continue;
      const [a, b, u] = r;
      const px = sx[a] + (sx[b] - sx[a]) * u;
      const py = sy[a] + (sy[b] - sy[a]) * u;
      surface.set(surface.cx(px), surface.cy(py), '@', 6, 5);
    }

    surface.render();
  }

  function resize() {
    const w = hero.clientWidth;
    const h = hero.clientHeight;
    const small = w < 640;
    surface.setFontSize(small ? 9 : w < 1100 ? 11 : 12);
    surface.resize(w, h);
    scale = small ? 1.45 : 2.1;
    if (REDUCED_MOTION) draw(0, 0);
  }

  let isVisible = () => true;
  let last = performance.now();
  let autoTime = 0;

  function triggerSurges(t) {
    if (t < nextSurgeAt) return;
    const n = SURGE_BURST_MIN + Math.floor(Math.random() * (SURGE_BURST_MAX - SURGE_BURST_MIN + 1));
    for (let i = 0; i < n; i++) edgePulse[Math.floor(Math.random() * edges.length)] = SURGE_PEAK;
    nextSurgeAt = t + SURGE_MIN_INTERVAL + Math.random() * (SURGE_MAX_INTERVAL - SURGE_MIN_INTERVAL);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!isVisible()) return;
    autoTime += dt;
    const t = autoTime;

    if (!REDUCED_MOTION) {
      autoRot += dt * BASE_ROTATE_SPEED;
      for (let i = 0; i < NODE_COUNT; i++) {
        const p = phases[i];
        cur[i][0] = base[i][0] + Math.sin(t * JITTER_SPEED + p) * JITTER_AMPLITUDE;
        cur[i][1] = base[i][1] + Math.cos(t * JITTER_SPEED * 0.8 + p * 1.3) * JITTER_AMPLITUDE;
        cur[i][2] = base[i][2] + Math.sin(t * JITTER_SPEED * 1.15 + p * 0.6) * JITTER_AMPLITUDE;
      }
      triggerSurges(t);
    }

    const targetY = autoRot + pointerX * POINTER_INFLUENCE;
    const targetX = -0.15 + pointerY * POINTER_INFLUENCE * 0.4;
    rotY += (targetY - rotY) * 0.04;
    rotX += (targetX - rotX) * 0.04;

    draw(t, dt);
  }

  fontsReady().then(() => {
    resize();
    window.addEventListener('resize', resize);
    isVisible = whenVisible(hero, () => {});
    if (REDUCED_MOTION) {
      draw(0, 0); // one static frame
    } else {
      requestAnimationFrame(frame);
    }
  });
}

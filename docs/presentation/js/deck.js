/* cMAPS deck
   Space / PageDown  → next fragment (or next slide when none are left)
   Shift+Space / Backspace / PageUp → previous fragment
   → / ←  (also ↓ / ↑) → next / previous slide
   F → fullscreen · Home / End → first / last slide */
(function () {
  const W = 1920, H = 1080;
  const stage = document.getElementById('stage');
  const slides = [...document.querySelectorAll('.slide')];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // ?print: static rendering for the PDF export (no title cycle, full heartbeat trace)
  const PRINT = /[?&]print\b/.test(location.search);

  /* ------------------------------------------------------------ models */
  const MODELS = {
    graph:   [['Graph', 'Clustered graph'], 'Knowledge graph'],
    heart:   [['Heart', 'Heart with pulse ring'], 'Cardiology'],
    lobes:   [['Brain', 'Brain lobes'], 'Neurology'],
    dna:     [['DNA', 'Double helix'], 'Genomics'],
    eye:     [['Eye', 'Eye with optic nerve'], 'Ophthalmology'],
    eyeicon: [['Eye', 'Eye icon'], 'Seeing'],
    virus:   [['Pathogen', 'Virus'], 'Virology'],
    lungs:   [['Lungs', 'Lungs with airways'], 'Pulmonology'],
    neuron:  [['Cell', 'Neuron'], 'Neuroscience'],
    patient: [['Graph', 'Patient-centred graph'], 'Patient-centred data'],
    hub:     [['Graph', 'Patient at the centre'], 'Patient at the centre'],
    stetho:  [['Stethoscope', 'Stethoscope'], 'Primary care'],
    kidney:  [['Kidney', 'Kidney'], 'Nephrology'],
    ribs:    [['Skeleton', 'Rib cage'], 'Radiology'],
    syringe: [['Medication', 'Syringe'], 'Medication'],
    globe:   [['Graph', 'Globe network'], 'Population health'],
    brain:   [['Brain', 'Neural network brain'], 'Knowledge'],
    scatter: ['scatter', 'Scattered data'],
    linked:  ['linked', 'Connected data'],
    ecg:     ['ecg', 'Heartbeat'],
  };
  const TITLE_CYCLE = ['graph', 'heart', 'lobes', 'dna', 'eye', 'virus', 'lungs', 'neuron', 'patient', 'kidney', 'ribs', 'syringe', 'globe'];

  function shuffleInto(B, n, seed) {
    let r = seed >>> 0; const rand = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
    const perm = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const pts = new Float32Array(n * 3), col = new Uint8Array(n), size = new Float32Array(n);
    for (let i = 0; i < n; i++) { const src = i % B.n, t = perm[i]; pts.set(B.pts.subarray(src * 3, src * 3 + 3), t * 3); col[t] = B.col[src]; size[t] = B.size[src]; }
    const edges = new Uint16Array(B.edges.length);
    for (let k = 0; k < B.edges.length; k++) edges[k] = perm[B.edges[k]];
    return { pts, col, size, edges, sway: 1 };
  }

  // "200 applications": ~200 tiny, disconnected islands of data
  function scatter(n, seed) {
    let r = seed >>> 0; const rand = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
    const C = 200, pts = new Float32Array(n * 3), col = new Uint8Array(n), size = new Float32Array(n).fill(1), edges = [];
    const cs = [];
    for (let c = 0; c < C; c++) {
      let p, tries = 0;
      do { p = [(rand() * 2 - 1) * 1.05, (rand() * 2 - 1) * 0.95, (rand() * 2 - 1) * 0.4]; tries++; }
      while (tries < 30 && cs.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.1));
      cs.push(p);
    }
    for (let i = 0; i < n; i++) {
      const c = i % C, ce = cs[c], a = rand() * Math.PI * 2, d = i < C ? 0 : 0.035 + rand() * 0.03;
      pts[i * 3] = ce[0] + Math.cos(a) * d; pts[i * 3 + 1] = ce[1] + Math.sin(a) * d; pts[i * 3 + 2] = ce[2] + (rand() - 0.5) * 0.04;
      col[i] = c % 11 === 0 ? 2 : c % 5 === 0 ? 1 : c % 3 === 0 ? 3 : 0;
      if (i < C) size[i] = 1.6; else edges.push(c, i);
    }
    return { pts, col, size, edges: Uint16Array.from(edges), sway: 0.7 };
  }

  // Heart-rate monitor: an ECG trace (with a sweeping bright head) over a faint grid
  function ecg(n) {
    const g = (u, c, w, h) => h * Math.exp(-Math.pow((u - c) / w, 2));
    const beat = (u) => g(u, -0.3, 0.05, 0.14) + g(u, -0.05, 0.018, -0.16) + g(u, 0, 0.022, 1.1) + g(u, 0.05, 0.02, -0.34) + g(u, 0.24, 0.07, 0.26);
    const P = 0.95, X0 = -1.3, X1 = 1.3, f = (x) => beat((((x + P / 2) % P) + P) % P - P / 2) - 0.3;
    const pts = new Float32Array(n * 3), col = new Uint8Array(n), size = new Float32Array(n).fill(1), sweep = new Float32Array(n).fill(-1), edges = [];
    let i = 0;
    const gx = 14, gy = 7;
    for (let a = 0; a < gx; a++) for (let b = 0; b < gy; b++, i++) {
      pts.set([X0 + ((X1 - X0) * a) / (gx - 1), -0.72 + (1.5 * b) / (gy - 1), 0.05], i * 3); col[i] = 3; size[i] = 0.7;
    }
    const line = [], L = [0];
    for (let k = 0; k <= 4000; k++) { const x = X0 + ((X1 - X0) * k) / 4000; line.push([x, f(x - 0.18)]); if (k) L.push(L[k - 1] + Math.hypot(x - line[k - 1][0], line[k][1] - line[k - 1][1])); }
    const m = n - i, total = L[L.length - 1], first = i;
    for (let j = 0, s = 0; j < m; j++, i++) {
      const d = (j / (m - 1)) * total;
      while (s < L.length - 2 && L[s + 1] < d) s++;
      const t = (d - L[s]) / (L[s + 1] - L[s] || 1), x = line[s][0] + (line[s + 1][0] - line[s][0]) * t, y = line[s][1] + (line[s + 1][1] - line[s][1]) * t;
      pts.set([x, y, 0], i * 3); col[i] = 2; size[i] = 1.1; sweep[i] = (x - X0) / (X1 - X0);
      if (j) edges.push(i - 1, i);
    }
    return { pts, col, size, edges: Uint16Array.from(edges), sway: 0.12, sweep, wob: 0.15 };
  }

  // The same scattered islands, now linked into one knowledge graph: positions and colours are
  // unchanged, only new links between the island hubs are added (MST + 2 nearest neighbours).
  function linked(n, seed) {
    const S = scatter(n, seed), C = 200, P = S.pts;
    // pull the islands together into a few communities (k-means on the island hubs);
    // every island moves as a whole, so its own shape and colours stay the same
    const K = 7, PULL = 0.35, cent = [[P[0], P[1], P[2]]];
    while (cent.length < K) { // farthest-point initialisation (deterministic)
      let bi = 0, bd = -1;
      for (let a = 0; a < C; a++) { const dd = Math.min(...cent.map((q) => Math.hypot(P[a * 3] - q[0], P[a * 3 + 1] - q[1], P[a * 3 + 2] - q[2]))); if (dd > bd) { bd = dd; bi = a; } }
      cent.push([P[bi * 3], P[bi * 3 + 1], P[bi * 3 + 2]]);
    }
    const lab = new Uint8Array(C);
    for (let it = 0; it < 20; it++) {
      for (let a = 0; a < C; a++) { let bk = 0, bd = Infinity; cent.forEach((q, k) => { const dd = Math.hypot(P[a * 3] - q[0], P[a * 3 + 1] - q[1], P[a * 3 + 2] - q[2]); if (dd < bd) { bd = dd; bk = k; } }); lab[a] = bk; }
      cent.forEach((q, k) => { let sx = 0, sy = 0, sz = 0, m = 0; for (let a = 0; a < C; a++) if (lab[a] === k) { sx += P[a * 3]; sy += P[a * 3 + 1]; sz += P[a * 3 + 2]; m++; } if (m) { q[0] = sx / m; q[1] = sy / m; q[2] = sz / m; } });
    }
    const shift = new Float32Array(C * 3);
    for (let a = 0; a < C; a++) for (let k = 0; k < 3; k++) shift[a * 3 + k] = (cent[lab[a]][k] - P[a * 3 + k]) * PULL;
    for (let i = 0; i < n; i++) { const h = i % C; for (let k = 0; k < 3; k++) P[i * 3 + k] += shift[h * 3 + k]; }
    const d = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    const seen = new Set(), links = [], adj = Array.from({ length: C }, () => []);
    const add = (a, b) => { const k = a < b ? a * C + b : b * C + a; if (a !== b && !seen.has(k)) { seen.add(k); links.push([a, b]); adj[a].push(b); adj[b].push(a); } };
    // minimum spanning tree (Prim) keeps the graph in one piece
    const inT = new Uint8Array(C), best = new Float32Array(C).fill(Infinity), from = new Int16Array(C).fill(-1);
    best[0] = 0;
    for (let it = 0; it < C; it++) {
      let u = -1; for (let v = 0; v < C; v++) if (!inT[v] && (u < 0 || best[v] < best[u])) u = v;
      inT[u] = 1; if (from[u] >= 0) add(u, from[u]);
      for (let v = 0; v < C; v++) if (!inT[v]) { const dv = d(u, v); if (dv < best[v]) { best[v] = dv; from[v] = u; } }
    }
    for (let a = 0; a < C; a++) {
      const near = []; for (let b = 0; b < C; b++) if (b !== a) near.push([b, d(a, b)]);
      near.sort((x, y) => x[1] - y[1]).slice(0, 2).forEach(([b]) => add(a, b));
    }
    // links appear in waves, spreading out from the hub nearest the centre
    let root = 0; for (let a = 1; a < C; a++) if (Math.hypot(P[a * 3], P[a * 3 + 1]) < Math.hypot(P[root * 3], P[root * 3 + 1])) root = a;
    const depth = new Int16Array(C).fill(-1), q = [root]; depth[root] = 0;
    while (q.length) { const u = q.shift(); adj[u].forEach((v) => { if (depth[v] < 0) { depth[v] = depth[u] + 1; q.push(v); } }); }
    const maxD = Math.max(...depth), waves = [];
    links.forEach(([a, b]) => { const w = Math.min(depth[a], depth[b]); (waves[w] = waves[w] || []).push(a, b); });
    S.waves = waves.filter(Boolean).map((E, k, all) => ({ t: 0.15 + (1.5 * k) / Math.max(1, all.length - 1), E }));
    S.family = 'scatter';
    return S;
  }

  function buildShape(key, n) {
    const seed = 1000 + Object.keys(MODELS).indexOf(key) * 7919;
    const spec = MODELS[key][0];
    if (spec === 'scatter') { const S = scatter(n, seed); S.family = 'scatter'; return S; }
    if (spec === 'linked') return linked(n, 1000 + Object.keys(MODELS).indexOf('scatter') * 7919);
    if (spec === 'ecg') return ecg(n);
    const m = window.NodusModels.list.find((x) => x.group === spec[0] && x.name === spec[1]);
    return shuffleInto(window.NodusModels.build(m, n, seed), n, seed);
  }

  /* ------------------------------------------------------------ field */
  const PAL = {
    light:  { pts: [[13, 15, 20], [68, 51, 255], [255, 92, 57], [178, 178, 186]], edge: '13,15,20', ea: 0.16, bg: [243, 241, 236] },
    tint:   { pts: [[13, 15, 20], [68, 51, 255], [255, 92, 57], [170, 170, 178]], edge: '13,15,20', ea: 0.16, bg: [232, 229, 221] },
    dark:   { pts: [[243, 241, 236], [143, 133, 255], [255, 92, 57], [96, 99, 110]], edge: '243,241,236', ea: 0.15, bg: [13, 15, 20] },
    accent: { pts: [[255, 255, 255], [255, 255, 255], [255, 140, 110], [170, 160, 255]], edge: '255,255,255', ea: 0.24, bg: [68, 51, 255] },
  };

  class Field {
    constructor(canvas, host, n) {
      this.c = canvas; this.ctx = canvas.getContext('2d'); this.n = n;
      this.cache = {};
      this.pos = new Float32Array(n * 3); this.from = new Float32Array(n * 3);
      this.colNow = new Float32Array(n * 3); this.colFrom = new Float32Array(n * 3);
      this.sizeNow = new Float32Array(n).fill(1); this.sizeFrom = new Float32Array(n).fill(1);
      this.delay = new Float32Array(n); this.burst = new Float32Array(n * 3); this.phase = new Float32Array(n);
      this.sx = new Float32Array(n); this.sy = new Float32Array(n); this.ox = new Float32Array(n); this.oy = new Float32Array(n);
      this.depth = new Float32Array(n); this.zz = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const r = 0.05 * Math.random(); // everything starts collapsed into a single dot
        for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] = (Math.random() - 0.5) * r; this.burst[i * 3 + k] = (Math.random() - 0.5) * 0.7; }
        this.delay[i] = Math.random() * 0.45; this.phase[i] = Math.random() * Math.PI * 2;
        this.colNow.set(PAL.light.pts[0], i * 3);
      }
      this.pal = PAL.light; this.key = null; this.prevS = null; this.first = true; this.t0 = 0;
      this.view = { x: 0.73, y: 0.47, s: 0.37, a: 0 }; this.target = { x: 0.73, y: 0.47, s: 0.37, a: 1 };
      this.cycle = null;
      this.glow = new Float32Array(n).fill(1);
      this.frame = this.frame.bind(this);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.kick(); });
      this.resize();
    }
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), r = this.c.getBoundingClientRect();
      this.w = r.width; this.h = r.height;
      this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    shape(k) { return this.cache[k] || (this.cache[k] = buildShape(k, this.n)); }
    prebuildAll(keys) {
      const todo = keys.filter((k) => !this.cache[k]);
      const next = () => { const k = todo.shift(); if (!k) return; this.shape(k); setTimeout(next, 30); };
      setTimeout(next, 400);
    }
    kick() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }
    go(key, force) {
      if (key === this.key && !force) return;
      this.from.set(this.pos); this.colFrom.set(this.colNow); this.sizeFrom.set(this.sizeNow);
      this.prevS = this.key && !this.first ? this.shape(this.key) : null;
      this.firstMorph = this.first; this.first = false;
      this.key = key; this.shape(key); this.t0 = performance.now();
      if (this.cycle && this.cycle.onShape) this.cycle.onShape(key);
      this.kick();
    }
    set(state) {
      Object.assign(this.target, state.view);
      const pal = PAL[state.theme] || PAL.light, palChanged = pal !== this.pal;
      this.pal = pal;
      if (state.cycle) {
        if (!this.cycle) { this.cycle = state.cycle; this.go(state.cycle.keys[0], true); }
      } else {
        this.cycle = null;
        if (state.shape) this.go(state.shape, palChanged);
        else if (palChanged && this.key) this.go(this.key, true);
      }
      this.kick();
    }
    frame(now) {
      this.raf = null;
      if (document.hidden || !this.key) return;
      const { ctx, n } = this, pal = this.pal.pts, v = this.view, T = this.target;
      const S = this.shape(this.key);
      const el = (now - this.t0) / 1000, MORPH = 1.35;
      if (this.cycle && el * 1000 > this.cycle.hold + 1800) {
        const ks = this.cycle.keys; this.go(ks[(ks.indexOf(this.key) + 1) % ks.length]);
      }
      // glide the camera towards this slide's framing
      const k = 0.055;
      v.x += (T.x - v.x) * k; v.y += (T.y - v.y) * k; v.s += (T.s - v.s) * k; v.a += (T.a - v.a) * 0.07;

      ctx.clearRect(0, 0, this.w, this.h);
      if (v.a < 0.005 && T.a === 0) { this.raf = requestAnimationFrame(this.frame); return; }

      const prevSway = this.prevS ? this.prevS.sway : S.sway;
      const sw = prevSway + (S.sway - prevSway) * Math.min(1, Math.max(0, el / MORPH));
      const ay = Math.sin(now * 0.00022) * 0.55 * sw, ax = Math.sin(now * 0.00017) * 0.18 * sw;
      const cY = Math.cos(ay), sY = Math.sin(ay), cX = Math.cos(ax), sX = Math.sin(ax);
      const cx = this.w * v.x, cy = this.h * v.y, sc = this.h * v.s, f = 3.2;
      const unit = this.w / 1600; // keep point and line weight proportional to the stage
      // same nodes, different links (scatter ⇄ linked): nodes stay put, only the links change
      const calm = !!(this.prevS && S.family && this.prevS.family === S.family);
      const burstK = calm ? 0 : this.firstMorph ? 0.3 : 1;
      const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      // ECG sweep: a bright head runs left→right, the trace behind it fades out
      const sweepK = S.sweep ? smooth(MORPH * 0.8, MORPH + 0.8, el) : 0, head = ((now / 2600) % 1) * 1.15;
      const wobK = S.wob != null ? S.wob + (1 - S.wob) * (1 - Math.min(1, el / MORPH)) : 1;

      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        let p = (el - this.delay[i]) / MORPH; p = p < 0 ? 0 : p > 1 ? 1 : p;
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const b = Math.sin(Math.PI * e) * burstK;
        const wob = 0.012 * wobK * Math.sin(now * 0.0012 + this.phase[i]);
        const x = this.from[i3] + (S.pts[i3] - this.from[i3]) * e + this.burst[i3] * b + wob;
        const y = this.from[i3 + 1] + (S.pts[i3 + 1] - this.from[i3 + 1]) * e + this.burst[i3 + 1] * b + wob * 0.7;
        const z = this.from[i3 + 2] + (S.pts[i3 + 2] - this.from[i3 + 2]) * e + this.burst[i3 + 2] * b;
        this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
        const tc = pal[S.col[i]];
        for (let c = 0; c < 3; c++) this.colNow[i3 + c] = this.colFrom[i3 + c] + (tc[c] - this.colFrom[i3 + c]) * e;
        this.sizeNow[i] = this.sizeFrom[i] + (S.size[i] - this.sizeFrom[i]) * e;

        const X = x * cY + z * sY, Z1 = -x * sY + z * cY;
        const Y = y * cX - Z1 * sX, Z = y * sX + Z1 * cX;
        const persp = f / (f + Z);
        const px = cx + X * sc * persp, py = cy - Y * sc * persp;
        this.sx[i] = px; this.sy[i] = py; this.depth[i] = persp; this.zz[i] = Z;
        if (sweepK > 0 && S.sweep[i] >= 0 && !PRINT) {
          let age = head - S.sweep[i]; if (age < 0) age += 1.15;
          this.glow[i] = 1 - sweepK * (1 - (0.15 + 0.85 * Math.exp(-age * 1.4)));
          this.glow[i] += sweepK * 2.2 * Math.exp(-age * 60); // hot spot at the head
        } else this.glow[i] = 1;
      }

      ctx.globalAlpha = Math.min(1, v.a);
      const drawEdges = (E, alpha) => {
        if (alpha <= 0.01) return;
        ctx.strokeStyle = `rgba(${this.pal.edge},${this.pal.ea * alpha})`; ctx.lineWidth = 0.9 * unit;
        ctx.beginPath();
        for (let q = 0; q < E.length; q += 2) { const a = E[q], c = E[q + 1]; ctx.moveTo(this.sx[a], this.sy[a]); ctx.lineTo(this.sx[c], this.sy[c]); }
        ctx.stroke();
      };
      const drawWaves = (Sh, fn) => Sh.waves && Sh.waves.forEach((w) => drawEdges(w.E, 1.4 * fn(w)));
      if (calm) {
        drawEdges(S.edges, 1);
        drawWaves(S, (w) => smooth(w.t, w.t + 0.35, el));                               // links grow outwards
        if (this.prevS.waves) drawWaves(this.prevS, (w) => 1 - smooth(1.6 - w.t, 1.95 - w.t, el)); // …or retract
      } else {
        if (this.prevS) { drawEdges(this.prevS.edges, 1 - smooth(0, 0.3, el)); drawWaves(this.prevS, () => 1 - smooth(0, 0.3, el)); }
        drawWaves(S, () => smooth(MORPH * 0.95, MORPH + 0.6, el));
      }
      if (calm) { /* edges drawn above */ } else if (S.sweep && sweepK > 0) { // the monitor trace: each segment lit by the sweep
        ctx.lineWidth = 2.4 * unit; ctx.lineCap = 'round';
        const E = S.edges, c = pal[2];
        for (let q = 0; q < E.length; q += 2) {
          const a = E[q], b = E[q + 1], gl = Math.min(1, this.glow[b]);
          if (gl < 0.02) continue;
          ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${gl * sweepK})`;
          ctx.beginPath(); ctx.moveTo(this.sx[a], this.sy[a]); ctx.lineTo(this.sx[b], this.sy[b]); ctx.stroke();
        }
      } else drawEdges(S.edges, smooth(MORPH * 0.95, MORPH + 0.6, el));

      const bg = this.pal.bg, ps = 1.75 * unit;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3, gl = this.glow[i], r = ps * this.sizeNow[i] * this.depth[i] * (gl > 1 ? 1 + (gl - 1) * 0.9 : 1);
        const t = 1 - (1 - Math.min(1, Math.max(0, (this.zz[i] + 1) / 2)) * 0.55) * Math.min(1, gl); // depth cue + sweep fade
        const cr = this.colNow[i3] + (bg[0] - this.colNow[i3]) * t, cg = this.colNow[i3 + 1] + (bg[1] - this.colNow[i3 + 1]) * t, cb = this.colNow[i3 + 2] + (bg[2] - this.colNow[i3 + 2]) * t;
        ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
        ctx.beginPath(); ctx.arc(this.sx[i], this.sy[i], r, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1;
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  /* ------------------------------------------------------------ layout */
  let field = null;
  function fit() {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = `translate(-50%, -50%) scale(${s})`;
    field && field.resize();
  }
  window.addEventListener('resize', fit);
  fit();

  // stagger indices for entrance animations
  slides.forEach((sl) => {
    sl.querySelectorAll('.r').forEach((el, i) => el.style.setProperty('--i', i));
    sl.querySelectorAll('.split .line').forEach((el, i) => el.firstElementChild.style.setProperty('--l', i));
    sl.querySelectorAll('.step').forEach((el, i) => el.style.setProperty('--i', i));
  });

  /* ------------------------------------------------------------ title caption */
  const onShape = null;
  const N = 640;

  /* ------------------------------------------------------------ navigation */
  const steps = slides.map((s) => [...s.querySelectorAll('.step')]);
  let idx = -1, step = 0;
  const counter = document.getElementById('counter'), bar = document.getElementById('bar');

  function stateFor(i, st) {
    const sl = slides[i], d = sl.dataset;
    let shape = d.shape || (PRINT && d.cycle != null ? TITLE_CYCLE[0] : null), x = d.x, y = d.y, s = d.s;
    steps[i].slice(0, st).forEach((el) => {
      if (el.dataset.shape) shape = el.dataset.shape;
      if (el.dataset.x) x = el.dataset.x; if (el.dataset.y) y = el.dataset.y; if (el.dataset.s) s = el.dataset.s;
    });
    const visible = !!shape || d.cycle != null;
    return {
      theme: d.theme || 'light', shape,
      cycle: d.cycle != null && !PRINT ? { keys: TITLE_CYCLE, hold: reduced ? 9000 : 3800, onShape } : null,
      view: Object.assign({ a: visible ? 1 : 0 }, x && { x: +x }, y && { y: +y }, s && { s: +s }),
    };
  }

  function show(i, st, how) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    const max = steps[i].length; st = Math.max(0, Math.min(max, st));
    const changed = i !== idx;
    if (changed) {
      slides.forEach((s, j) => s.classList.toggle('active', j === i));
      if (i === 0 || idx === -1) setTimeout(() => document.querySelectorAll('.stage [data-logo]').forEach((el) => window.NodusLogo.play(el)), 200);
    }
    steps[i].forEach((el, j) => {
      el.classList.toggle('on', j < st);
      el.classList.toggle('instant', how === 'all');
    });
    idx = i; step = st;
    const theme = slides[i].dataset.theme || 'light';
    stage.dataset.theme = theme; document.body.dataset.theme = theme;
    stage.classList.toggle('on-title', i === 0);
    if (field) field.set(stateFor(i, st));
    counter.textContent = `${i + 1} / ${slides.length}`;
    bar.style.width = ((i + 1) / slides.length) * 100 + '%';
    if (changed) history.replaceState(null, '', '#' + (i + 1));
  }

  const nextStep = () => (step < steps[idx].length ? show(idx, step + 1, 'step') : idx < slides.length - 1 && show(idx + 1, 0, 'step'));
  const prevStep = () => (step > 0 ? show(idx, step - 1, 'step') : idx > 0 && show(idx - 1, steps[idx - 1].length, 'all'));
  const nextSlide = () => idx < slides.length - 1 && show(idx + 1, steps[idx + 1].length, 'all');
  const prevSlide = () => idx > 0 && show(idx - 1, steps[idx - 1].length, 'all');

  function toggleFullscreen() {
    const d = document;
    if (!d.fullscreenElement && !d.webkitFullscreenElement) {
      const el = d.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    } else (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  }

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    let handled = true;
    switch (e.key) {
      case ' ': case 'Spacebar': e.shiftKey ? prevStep() : nextStep(); break;
      case 'PageDown': case 'Enter': nextStep(); break;
      case 'PageUp': case 'Backspace': prevStep(); break;
      case 'ArrowRight': case 'ArrowDown': nextSlide(); break;
      case 'ArrowLeft': case 'ArrowUp': prevSlide(); break;
      case 'Home': show(0, 0, 'all'); break;
      case 'End': show(slides.length - 1, steps[slides.length - 1].length, 'all'); break;
      case 'f': case 'F': toggleFullscreen(); break;
      default: handled = false;
    }
    if (handled) e.preventDefault();
  });

  // hide the cursor when idle (nicer on a projector)
  let idleT;
  document.addEventListener('mousemove', () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 2500); });

  /* ------------------------------------------------------------ start */
  if (window.NodusModels) {
    field = new Field(document.getElementById('field'), stage, N);
    field.prebuildAll(Object.keys(MODELS));
  }
  const start = parseInt((location.hash || '').slice(1), 10);
  const startIdx = start >= 1 && start <= slides.length ? start - 1 : 0;
  window.addEventListener('hashchange', () => {
    const h = parseInt(location.hash.slice(1), 10) - 1;
    if (h >= 0 && h < slides.length && h !== idx) show(h, steps[h].length, 'all');
  });
  // let fonts settle a beat so the first headline animation is smooth
  requestAnimationFrame(() => setTimeout(() => show(startIdx, startIdx ? steps[startIdx].length : 0, 'all'), 120));
})();

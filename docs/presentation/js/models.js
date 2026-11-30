/* Nodus 3D point-cloud models.
   Every model is a set of parts (3D surface/curve samplers). Candidates are drawn from all parts,
   then thinned with weighted farthest-point sampling so points are evenly spaced, then
   neighbouring points are linked into a graph.
   Conventions: y is up, the front of a model faces -z (towards the viewer).
   Colours: 0 ink, 1 accent blue, 2 coral, 3 light grey. */
(function () {
  /* ------------------------------------------------------------ random */
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let R = rng(1);
  const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const TAU = Math.PI * 2;

  /* ------------------------------------------------------------ vectors */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => mul(a, 1 / (len(a) || 1));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const unit = () => { const z = 2 * R() - 1, a = R() * TAU, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), z, q * Math.sin(a)]; };
  const frame = (d) => { d = norm(d); const t = Math.abs(d[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]; const u = norm(cross(d, t)); return [u, cross(d, u)]; };
  const rx = (a) => (p) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c, ...p.slice(3)]; };
  const ry = (a) => (p) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c, ...p.slice(3)]; };
  const rz = (a) => (p) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2], ...p.slice(3)]; };
  const mv = (o) => (p) => [p[0] + o[0], p[1] + o[1], p[2] + o[2], ...p.slice(3)];
  const sc = (k) => (p) => [p[0] * k, p[1] * k, p[2] * k, ...p.slice(3)];
  const chain = (...fs) => (p) => fs.reduce((q, f) => f(q), p);

  /* ------------------------------------------------------------ samplers
     A sampler is () => [x, y, z, colour?, size?, density?] */
  const S = {
    sphere: (c, r) => () => add(c, mul(unit(), r)),
    ellipsoid: (c, rad, keep) => () => {
      for (let i = 0; i < 200; i++) { const u = unit(), p = [u[0] * rad[0], u[1] * rad[1], u[2] * rad[2]]; if (!keep || keep(p)) return add(c, p); }
      return c.slice();
    },
    line: (a, b) => () => lerp(a, b, R()),
    tube: (a, b, r) => { const d = sub(b, a), [u, v] = frame(d); return () => { const t = R(), th = R() * TAU; return add(add(a, mul(d, t)), add(mul(u, r * Math.cos(th)), mul(v, r * Math.sin(th)))); }; },
    cyl: (a, b, r) => { // closed cylinder
      const d = sub(b, a), h = len(d), [u, v] = frame(d), side = TAU * r * h, cap = Math.PI * r * r;
      return () => {
        const th = R() * TAU, k = R() * (side + 2 * cap);
        if (k < side) return add(add(a, mul(d, R())), add(mul(u, r * Math.cos(th)), mul(v, r * Math.sin(th))));
        const rr = r * Math.sqrt(R()), base = k < side + cap ? a : b;
        return add(base, add(mul(u, rr * Math.cos(th)), mul(v, rr * Math.sin(th))));
      };
    },
    // polyline with optional tube radius (r may be a function of t in [0,1])
    path: (pts, r = 0) => {
      const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + len(sub(pts[i], pts[i - 1])));
      const total = L[L.length - 1];
      return () => {
        const s = R() * total; let i = 1; while (i < L.length - 1 && L[i] < s) i++;
        const t = (s - L[i - 1]) / (L[i] - L[i - 1] || 1), p = lerp(pts[i - 1], pts[i], t);
        const rr = typeof r === 'function' ? r(s / total) : r;
        if (!rr) return p;
        const [u, v] = frame(sub(pts[i], pts[i - 1])), th = R() * TAU;
        return add(p, add(mul(u, rr * Math.cos(th)), mul(v, rr * Math.sin(th))));
      };
    },
    curve: (fn, r = 0, steps = 160) => S.path(Array.from({ length: steps + 1 }, (_, i) => fn(i / steps)), r),
    torus: (c, Rr, r, axis = [0, 1, 0], a0 = 0, a1 = TAU) => {
      const ax = norm(axis), [u, v] = frame(ax);
      return () => {
        const a = a0 + R() * (a1 - a0), b = R() * TAU, dir = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
        return add(add(c, mul(dir, Rr)), mul(add(mul(dir, Math.cos(b)), mul(ax, Math.sin(b))), r));
      };
    },
    disc: (c, r, axis = [0, 0, 1], r0 = 0) => { const [u, v] = frame(axis); return () => { const rr = Math.sqrt(r0 * r0 + R() * (r * r - r0 * r0)), th = R() * TAU; return add(c, add(mul(u, rr * Math.cos(th)), mul(v, rr * Math.sin(th)))); }; },
    box: (c, h) => { // surface of an axis-aligned box with half-sizes h
      const A = [h[1] * h[2], h[0] * h[2], h[0] * h[1]], tot = 2 * (A[0] + A[1] + A[2]);
      return () => {
        let k = R() * tot, ax = 0; while (k > 2 * A[ax]) { k -= 2 * A[ax]; ax++; }
        const p = [(R() * 2 - 1) * h[0], (R() * 2 - 1) * h[1], (R() * 2 - 1) * h[2]];
        p[ax] = (k < A[ax] ? -1 : 1) * h[ax];
        return add(c, p);
      };
    },
    // star-shaped implicit surface: inside when F < 0, origin inside
    implicit: (F, rmax = 2) => () => {
      const d = unit(); let a = 0, b = 0;
      for (let r = 0.02; r <= rmax; r += 0.02) { if (F(d[0] * r, d[1] * r, d[2] * r) > 0) { b = r; break; } a = r; }
      if (!b) return mul(d, rmax);
      for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (F(d[0] * m, d[1] * m, d[2] * m) > 0) b = m; else a = m; }
      return mul(d, (a + b) / 2);
    },
    xf: (s, f) => () => f(s()),
    reject: (s, ok) => () => { for (let i = 0; i < 400; i++) { const p = s(); if (ok(p)) return p; } return s(); },
  };

  // part: sampler + weight (relative size, used to share candidates) + colour + options
  const part = (f, w, c = 0, o = {}) => ({ f, w, c, dens: o.dens || 1, size: o.size || 1 });
  const bez = (p0, p1, p2, p3) => (t) => { const u = 1 - t; return [0, 1, 2].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]); };

  /* ------------------------------------------------------------ shared shapes */
  // Taubin heart, written with y up and z as the (thin) depth axis
  const heartF = (x, y, z) => { const a = x * x + 2.25 * z * z + y * y - 1; return a * a * a - x * x * y * y * y - 0.1125 * z * z * y * y * y; };
  const heartRadial = (d) => { let a = 0, b = 0; for (let r = 0.02; r < 2; r += 0.02) { if (heartF(d[0] * r, d[1] * r, d[2] * r) > 0) { b = r; break; } a = r; } for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (heartF(d[0] * m, d[1] * m, d[2] * m) > 0) b = m; else a = m; } return mul(d, (a + b) / 2); };
  const heartSurface = () => heartRadial(unit());

  const ecgBeat = (u) => { const g = (c, w, h) => h * Math.exp(-Math.pow((u - c) / w, 2)); return g(-0.4, 0.06, 0.14) + g(-0.06, 0.02, -0.16) + g(0, 0.026, 1.1) + g(0.06, 0.024, -0.34) + g(0.3, 0.08, 0.28); };

  function gyri(seed) { // labyrinth-like field from random plane waves
    const r2 = rng(seed), W = Array.from({ length: 7 }, () => { const z = 2 * r2() - 1, a = r2() * TAU, q = Math.sqrt(1 - z * z); return [q * Math.cos(a) * 8, z * 8, q * Math.sin(a) * 8, r2() * TAU]; });
    return (p) => W.reduce((s, w) => s + Math.sin(w[0] * p[0] + w[1] * p[1] + w[2] * p[2] + w[3]), 0) / Math.sqrt(W.length);
  }

  // One cerebral hemisphere: main lobe ∪ temporal lobe, flattened medially, with gyri bumps.
  function hemisphere(s, colourFn, fold = 0.05, band = 0.28) {
    const g = gyri(7 + s);
    const A = { c: [s * 0.4, 0.1, 0], r: [0.4, 0.5, 0.8] }, T = { c: [s * 0.47, -0.26, -0.12], r: [0.3, 0.25, 0.5] };
    const inside = (p, E) => ((p[0] - E.c[0]) / E.r[0]) ** 2 + ((p[1] - E.c[1]) / E.r[1]) ** 2 + ((p[2] - E.c[2]) / E.r[2]) ** 2 < 0.98;
    const sa = S.ellipsoid(A.c, A.r), st = S.ellipsoid(T.c, T.r);
    return () => {
      let p;
      for (;;) { if (R() < 0.75) { p = sa(); if (!inside(p, T)) break; } else { p = st(); if (!inside(p, A)) break; } }
      if (p[1] < -0.05 && p[2] < -0.2) p[1] = -0.05 + (p[1] + 0.05) * 0.7; // flatter underside of the frontal lobe
      if (s * p[0] < 0.03) p[0] = s * 0.03;
      const v = g(p), sulcus = Math.abs(v) < band;
      const c = [s * 0.4, -0.05, 0], k = 1 + fold * (sulcus ? -1 : Math.min(1, Math.abs(v)) * 0.6);
      p = add(c, mul(sub(p, c), k));
      const [col, size] = colourFn(p, sulcus);
      return [p[0], p[1], p[2], col, size, undefined, sulcus];
    };
  }


  function branches(start, dir, length, depth, spread, out, shrink = 0.72) {
    const end = add(start, mul(norm(dir), length));
    out.push([start, end, depth]);
    if (depth <= 0) return;
    const [u, v] = frame(dir);
    const twist = R() * TAU;
    for (let k = 0; k < 2; k++) {
      const a = twist + k * Math.PI, side = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
      const nd = add(mul(norm(dir), Math.cos(spread)), mul(side, Math.sin(spread)));
      branches(end, nd, length * shrink * (0.85 + 0.3 * R()), depth - 1, spread * (0.9 + 0.2 * R()), out, shrink);
    }
  }

  const ico = () => {
    const f = (1 + Math.sqrt(5)) / 2, V = [];
    [[0, 1, f], [0, -1, f], [0, 1, -f], [0, -1, -f], [1, f, 0], [-1, f, 0], [1, -f, 0], [-1, -f, 0], [f, 0, 1], [-f, 0, 1], [f, 0, -1], [-f, 0, -1]].forEach((p) => V.push(p));
    const E = []; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) if (Math.abs(len(sub(V[i], V[j])) - 2) < 1e-6) E.push([i, j]);
    const rot = rx(-Math.atan(f));
    return { V: V.map((p) => rot(norm(p))), E };
  };

  // Evans–Fung red blood cell (disc normal = y)
  const rbc = (k = 1) => () => {
    const rho = Math.sqrt(R()), th = R() * TAU, h = 0.5 * Math.sqrt(Math.max(0, 1 - rho * rho)) * (0.207 + 2.003 * rho * rho - 1.123 * rho ** 4);
    return [rho * Math.cos(th) * k, (R() < 0.5 ? -1 : 1) * h * k, rho * Math.sin(th) * k, rho < 0.55 ? 3 : 2, rho < 0.55 ? 0.85 : 1.05];
  };

  function bust(c, k, colHead, colBody) {
    return [
      part(S.sphere(add(c, [0, 0.42 * k, 0]), 0.3 * k), 1.1 * k * k, colHead),
      part(S.tube(add(c, [0, 0.02 * k, 0]), add(c, [0, 0.16 * k, 0]), 0.12 * k), 0.15 * k * k, colBody),
      part(S.ellipsoid(add(c, [0, -0.58 * k, 0]), [0.62 * k, 0.56 * k, 0.32 * k], (p) => p[1] > -0.02 * k), 1.6 * k * k, colBody),
    ];
  }

  function capsule(a, b, r, colA, colB) {
    const d = sub(b, a), h = len(d), side = TAU * r * h, cap = 2 * TAU * r * r;
    const dn = norm(d), [u, v] = frame(d);
    return () => {
      const k = R() * (side + 2 * cap); let p, t;
      if (k < side) { t = R(); const th = R() * TAU; p = add(add(a, mul(d, t)), add(mul(u, r * Math.cos(th)), mul(v, r * Math.sin(th)))); }
      else { const top = k > side + cap, w = unit(); let q = mul(w, r); if ((q[0] * dn[0] + q[1] * dn[1] + q[2] * dn[2]) * (top ? 1 : -1) < 0) q = mul(q, -1); p = add(top ? b : a, q); t = top ? 1 : 0; }
      return [p[0], p[1], p[2], t > 0.5 ? colB : colA];
    };
  }

  function stethoscope(tubePts, chest, chestAxis, yJoint, ears) {
    const parts = [
      part(S.curve(tubePts, 0.045), 2.2, 1),
      part(S.cyl(chest, add(chest, mul(norm(chestAxis), 0.08)), 0.2), 0.5, 0, { dens: 1.3 }),
      part(S.torus(add(chest, mul(norm(chestAxis), 0.04)), 0.2, 0.035, chestAxis), 0.35, 0, { dens: 1.3 }),
    ];
    ears.forEach(([mid, tip]) => {
      parts.push(part(S.curve(bez(yJoint, add(yJoint, [mid[0] * 0.3, 0.25, 0]), mid, tip), 0.025), 0.6, 0));
      parts.push(part(S.sphere(tip, 0.055), 0.12, 2, { dens: 1.6 }));
    });
    return parts;
  }

  /* ------------------------------------------------------------ models */
  const M = [];
  const def = (group, name, fn, opts = {}) => M.push(Object.assign({ group, name, fn, k: 3, edge: 2.1, fps: true }, opts));

  // HEART ---------------------------------------------------------------
  def('Heart', 'Solid heart', () => [part(heartSurface, 1, 2)]);
  def('Heart', 'Wireframe heart', () => {
    const parts = [];
    for (let k = 0; k < 9; k++) {
      const phi = (k / 9) * Math.PI;
      parts.push(part(S.curve((t) => { const s = t * TAU, d = [Math.cos(s) * Math.cos(phi), Math.sin(s), Math.cos(s) * Math.sin(phi)]; return heartRadial(d); }, 0, 240), 1, k % 3 === 0 ? 0 : 2));
    }
    return parts;
  }, { k: 2, edge: 2.4 });
  def('Heart', 'Heart with pulse ring', () => [
    part(S.xf(heartSurface, sc(0.72)), 1, 2),
    part(S.curve((t) => { const a = t * TAU, u = ((t * 3) % 1) - 0.5; return [Math.cos(a) * 1.18, ecgBeat(u * 1.3) * 0.35 - 0.05, Math.sin(a) * 1.18]; }, 0, 600), 1.1, 1, { dens: 1.3 }),
  ]);

  // BRAIN ---------------------------------------------------------------
  def('Brain', 'Folded brain', () => [
    part(hemisphere(-1, (p, sul) => (sul ? [0, 1.05] : [1, 0.95])), 1, 1, { dens: 1.1 }),
    part(hemisphere(1, (p, sul) => (sul ? [0, 1.05] : [1, 0.95])), 1, 1, { dens: 1.1 }),
    part(S.xf(S.ellipsoid([0, -0.36, 0.55], [0.46, 0.2, 0.26]), (p) => [...p, Math.sin(p[1] * 70) > 0.2 ? 0 : 2]), 0.22, 2),
    part(S.tube([0, -0.36, 0.3], [0, -0.95, 0.4], 0.1), 0.12, 0),
  ]);
  def('Brain', 'Brain lobes', () => {
    const lobe = (p) => (p[1] < -0.12 && p[2] < 0.35 ? 3 : p[2] < -0.25 ? 1 : p[2] > 0.45 ? 2 : 0);
    return [
      part(hemisphere(-1, (p) => [lobe(p), 1], 0.03), 1, 1),
      part(hemisphere(1, (p) => [lobe(p), 1], 0.03), 1, 1),
      part(S.ellipsoid([0, -0.36, 0.55], [0.46, 0.2, 0.26]), 0.22, 2),
      part(S.tube([0, -0.36, 0.3], [0, -0.95, 0.4], 0.1), 0.12, 0),
    ];
  });
  def('Brain', 'Neural network brain', () => [
    part(hemisphere(-1, () => [0, 1], 0), 1, 0),
    part(hemisphere(1, () => [0, 1], 0), 1, 0),
    part(S.ellipsoid([0, -0.36, 0.55], [0.46, 0.2, 0.26]), 0.22, 0),
  ], {
    count: 0.6, edge: 2.6,
    post(B) { // hubs + long-range connections
      const n = B.col.length, hubs = [];
      for (let i = 0; i < n; i += 9) { B.col[i] = i % 4 ? 1 : 2; B.size[i] = 2; hubs.push(i); }
      for (let k = 0; k < 70; k++) { const a = hubs[Math.floor(R() * hubs.length)], b = hubs[Math.floor(R() * hubs.length)]; if (a !== b) B.extra.push([a, b]); }
    },
  });

  // EYE -----------------------------------------------------------------
  const eyeball = (iris = 1) => () => {
    const u = unit(), a = Math.acos(-u[2]);
    const r = a < 0.5 ? 1 + 0.09 * Math.cos((a / 0.5) * Math.PI / 2) : 1;
    let col = 3, size = 0.8, dens = 0.8;
    if (a < 0.18) { col = 0; size = 1.1; dens = 2.2; }
    else if (a < 0.44) { col = iris; size = 1.05; dens = 2; }
    else if (a < 0.48) { col = 0; size = 1; dens = 2.2; }
    return [u[0] * r, u[1] * r, u[2] * r, col, size, dens];
  };
  def('Eye', 'Eyeball', () => [part(eyeball(1), 1, 3)]);
  def('Eye', 'Eye with optic nerve', () => [
    part(eyeball(1), 1, 3),
    part(S.curve(bez([0, 0, 0.98], [0, -0.05, 1.3], [0.15, -0.2, 1.55], [0.35, -0.3, 1.85]), 0.15), 0.35, 0),
    part(S.curve(bez([0.75, 0.62, -0.1], [0.75, 0.6, 0.6], [0.45, 0.35, 1.2], [0.25, 0.15, 1.6]), 0.05), 0.15, 3),
    part(S.curve(bez([-0.75, -0.62, -0.1], [-0.75, -0.6, 0.6], [-0.4, -0.4, 1.2], [-0.2, -0.25, 1.6]), 0.05), 0.15, 3),
  ]);
  def('Eye', 'Eye icon', () => {
    const lid = (s) => (t) => { const x = t * 2.2 - 1.1, w = 1 - (x / 1.1) ** 2; return [x, s * 0.62 * Math.pow(w, 0.9), -0.35 * w]; };
    const parts = [
      part(S.curve(lid(1), 0.035), 0.9, 0),
      part(S.curve(lid(-1), 0.035), 0.9, 0),
      part(S.disc([0, 0, -0.42], 0.46, [0, 0, 1], 0.2), 0.8, 1, { dens: 1.3 }),
      part(S.disc([0, 0, -0.46], 0.17, [0, 0, 1]), 0.25, 0, { dens: 1.6 }),
      part(S.sphere([0.12, 0.12, -0.55], 0.035), 0.03, 2, { dens: 2 }),
    ];
    [-0.7, -0.35, 0, 0.35, 0.7].forEach((x) => { const p = lid(1)((x + 1.1) / 2.2); parts.push(part(S.line(p, add(p, [x * 0.25, 0.22, -0.05])), 0.12, 0)); });
    return parts;
  }, { k: 2 });

  // PERSON --------------------------------------------------------------
  def('Person', 'Standing figure', () => {
    const P = [
      part(S.sphere([0, 0.8, 0], 0.16), 0.32, 1, { dens: 1.2 }),
      part(S.tube([0, 0.6, 0], [0, 0.67, 0], 0.06), 0.03, 0),
      part(S.ellipsoid([0, 0.26, 0], [0.25, 0.35, 0.13]), 0.9, 0),
      part(S.ellipsoid([0, -0.13, 0], [0.2, 0.13, 0.12]), 0.25, 0),
    ];
    [-1, 1].forEach((s) => {
      P.push(part(S.path([[s * 0.25, 0.5, 0], [s * 0.36, 0.2, -0.02], [s * 0.42, -0.12, -0.06]], 0.055), 0.3, 0));
      P.push(part(S.sphere([s * 0.43, -0.17, -0.07], 0.055), 0.04, 0));
      P.push(part(S.path([[s * 0.1, -0.2, 0], [s * 0.13, -0.58, -0.02], [s * 0.14, -0.95, 0]], 0.075), 0.45, 0));
      P.push(part(S.ellipsoid([s * 0.15, -0.99, -0.06], [0.06, 0.04, 0.11]), 0.04, 0));
    });
    return P;
  });
  def('Person', 'Patient bust', () => bust([0, 0, 0], 1, 1, 0));
  def('Person', 'Group of patients', () => [
    ...bust([-0.62, -0.08, 0.3], 0.78, 0, 0),
    ...bust([0.62, -0.08, 0.3], 0.78, 0, 0),
    ...bust([0, 0, -0.1], 1, 1, 1),
  ]);

  // CELL ----------------------------------------------------------------
  def('Cell', 'Cell with nucleus', () => {
    const P = [
      part(S.xf(S.sphere([0, 0, 0], 1), (p) => { const k = 1 + 0.05 * Math.sin(3 * p[0] + 2 * p[1]) * Math.cos(2 * p[2]); return [p[0] * k, p[1] * k, p[2] * k, 3, 0.8]; }), 1, 3, { dens: 0.75 }),
      part(S.sphere([0.08, 0.05, 0], 0.38), 0.25, 1, { dens: 1.7 }),
      part(S.sphere([0.15, 0.12, -0.12], 0.12), 0.04, 2, { dens: 2 }),
    ];
    [[-0.5, 0.35, -0.2, 0.6], [0.45, -0.45, -0.25, -0.4], [-0.35, -0.5, 0.3, 1.2], [0.5, 0.45, 0.25, 2.1]].forEach(([x, y, z, a]) => {
      P.push(part(S.xf(S.ellipsoid([0, 0, 0], [0.16, 0.07, 0.07]), chain(rz(a), ry(a * 1.7), mv([x, y, z]))), 0.04, 2, { dens: 1.8 }));
    });
    return P;
  });
  def('Cell', 'Neuron', () => {
    R = rng(42);
    const soma = [-0.35, 0.15, 0], segs = [];
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.4; branches(add(soma, [Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0]), [Math.cos(a), Math.sin(a), (R() - 0.5) * 0.8], 0.28, 3, 0.45, segs, 0.7); }
    const axon = bez(add(soma, [0.15, -0.05, 0]), [0.3, -0.1, 0.1], [0.6, -0.45, -0.1], [1.15, -0.55, 0]);
    const P = [part(S.sphere(soma, 0.16), 0.3, 1, { dens: 1.5 })];
    segs.forEach(([a, b, d]) => P.push(part(S.line(a, b), len(sub(b, a)), d > 1 ? 0 : 3)));
    P.push(part(S.curve(axon, 0), 1, 0));
    for (let k = 0; k < 5; k++) { const t0 = 0.18 + k * 0.15; P.push(part(S.curve((t) => axon(t0 + t * 0.11), 0.04), 0.2, 1, { dens: 1.2 })); }
    const end = axon(1); [-0.5, -0.15, 0.2, 0.55].forEach((a) => { const tip = add(end, [Math.cos(a) * 0.22, Math.sin(a) * 0.22, (R() - 0.5) * 0.2]); P.push(part(S.line(end, tip), 0.2, 0)); P.push(part(S.sphere(tip, 0.035), 0.03, 2, { dens: 2 })); });
    return P;
  }, { k: 2, edge: 2.4 });
  def('Cell', 'Red blood cells', () => [
    part(S.xf(rbc(0.62), chain(rx(1.2), rz(0.3), mv([-0.35, 0.25, 0]))), 1, 2),
    part(S.xf(rbc(0.55), chain(rx(0.4), ry(0.6), mv([0.5, 0.35, 0.2]))), 0.8, 2),
    part(S.xf(rbc(0.5), chain(rx(-0.9), rz(-0.5), mv([0.1, -0.5, -0.15]))), 0.7, 2),
  ]);

  // PATHOGEN ------------------------------------------------------------
  def('Pathogen', 'Virus', () => {
    const P = [part(S.sphere([0, 0, 0], 0.62), 1, 1)];
    const ga = Math.PI * (3 - Math.sqrt(5)), N = 32;
    for (let i = 0; i < N; i++) { const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), d = [Math.cos(i * ga) * r, y, Math.sin(i * ga) * r]; P.push(part(S.line(mul(d, 0.62), mul(d, 0.86)), 0.03, 0)); P.push(part(S.sphere(mul(d, 0.9), 0.055), 0.012, 2, { dens: 1.8 })); }
    return P;
  });
  def('Pathogen', 'Bacterium', () => {
    const P = [part(capsule([-0.55, 0, 0], [0.55, 0, 0], 0.3, 1, 1), 1, 1)];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU, o = [0.82, Math.cos(a) * 0.15, Math.sin(a) * 0.15], dir = norm([1, Math.cos(a) * 0.9, Math.sin(a) * 0.9]), [u, v] = frame(dir);
      P.push(part(S.curve((t) => add(add(o, mul(dir, t * 0.9)), add(mul(u, Math.cos(t * 14) * 0.06), mul(v, Math.sin(t * 14) * 0.06)))), 0.18, 0));
    }
    for (let k = 0; k < 14; k++) { const x = -0.5 + R(), a = R() * TAU, b = [x, Math.cos(a) * 0.3, Math.sin(a) * 0.3]; P.push(part(S.line(b, add(b, mul([0, Math.cos(a), Math.sin(a)], 0.12))), 0.02, 0)); }
    return P;
  }, { k: 2 });
  def('Pathogen', 'Bacteriophage', () => {
    const { V, E } = ico(), c = [0, 0.55, 0], r = 0.38;
    const P = E.map(([a, b]) => part(S.line(add(c, mul(V[a], r)), add(c, mul(V[b], r))), 0.08, 1, { dens: 1.2 }));
    V.forEach((v) => P.push(part(S.sphere(add(c, mul(v, r)), 0.035), 0.01, 1, { dens: 1.5 })));
    P.push(part(S.cyl([0, 0.12, 0], [0, 0.18, 0], 0.11), 0.06, 0));
    P.push(part(S.tube([0, 0.12, 0], [0, -0.42, 0], 0.06), 0.25, 0));
    P.push(part(S.cyl([0, -0.46, 0], [0, -0.42, 0], 0.16), 0.08, 0));
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.3, b = [Math.cos(a) * 0.15, -0.45, Math.sin(a) * 0.15]; P.push(part(S.path([b, [Math.cos(a) * 0.5, -0.6, Math.sin(a) * 0.5], [Math.cos(a) * 0.6, -0.98, Math.sin(a) * 0.6]]), 0.12, 0)); }
    return P;
  }, { k: 2 });

  // DNA -----------------------------------------------------------------
  def('DNA', 'Double helix', () => {
    const H = 2.2, r = 0.42, turns = 1.6, hel = (s) => (t) => { const a = t * turns * TAU + s * Math.PI; return [r * Math.cos(a), (t - 0.5) * H, r * Math.sin(a)]; };
    const P = [part(S.curve(hel(0), 0.045, 300), 1, 0), part(S.curve(hel(1), 0.045, 300), 1, 0)];
    for (let k = 0; k < 18; k++) { const t = (k + 0.5) / 18, a = hel(0)(t), b = hel(1)(t), m = lerp(a, b, 0.5); P.push(part(S.line(a, m), 0.08, k % 2 ? 1 : 2, { dens: 1.2 })); P.push(part(S.line(m, b), 0.08, k % 2 ? 2 : 1, { dens: 1.2 })); }
    return P.map((p) => Object.assign(p, { f: S.xf(p.f, rz(0.35)) }));
  }, { k: 2 });
  def('DNA', 'Chromosome', () => {
    const bands = [[0.12, 0.17], [0.27, 0.31], [0.38, 0.41], [0.6, 0.64], [0.72, 0.78], [0.86, 0.9]];
    const chromatid = (s) => {
      const c = bez([s * 0.55, 1, 0], [s * 0.05, 0.45, 0], [s * 0.05, -0.45, 0], [s * 0.55, -1, 0]);
      return () => {
        const t = R(), p = c(t), q = c(Math.min(1, t + 0.01)), [u, v] = frame(sub(q, c(Math.max(0, t - 0.01)))), th = R() * TAU;
        const rr = 0.2 * (1 - 0.6 * Math.exp(-Math.pow((t - 0.5) / 0.07, 2))) * (t < 0.04 || t > 0.96 ? Math.sqrt(Math.max(0, 1 - Math.pow((Math.min(t, 1 - t) - 0.04) / 0.04, 2))) : 1);
        const x = add(p, add(mul(u, rr * Math.cos(th)), mul(v, rr * Math.sin(th))));
        const band = bands.some(([a, b]) => t > a && t < b);
        return [x[0], x[1], x[2], Math.abs(t - 0.5) < 0.04 ? 2 : band ? 0 : 1];
      };
    };
    return [part(chromatid(-1), 1, 1), part(chromatid(1), 1, 1)];
  });
  def('DNA', 'Ball-and-stick helix', () => {
    const H = 2.2, r = 0.45, turns = 1.4, hel = (s) => (t) => { const a = t * turns * TAU + s * Math.PI * 0.8; return [r * Math.cos(a), (t - 0.5) * H, r * Math.sin(a)]; };
    const P = [part(S.curve(hel(0), 0, 300), 0.5, 3), part(S.curve(hel(1), 0, 300), 0.5, 3)];
    for (let k = 0; k < 16; k++) {
      const t = (k + 0.5) / 16, a = hel(0)(t), b = hel(1)(t);
      P.push(part(S.sphere(a, 0.05), 0.04, 0, { dens: 2.2 }), part(S.sphere(b, 0.05), 0.04, 0, { dens: 2.2 }));
      P.push(part(S.line(a, lerp(a, b, 0.5)), 0.07, k % 2 ? 1 : 2), part(S.line(lerp(a, b, 0.5), b), 0.07, k % 2 ? 2 : 1));
    }
    return P.map((p) => Object.assign(p, { f: S.xf(p.f, rz(-0.3)) }));
  }, { k: 2 });

  // LUNGS ---------------------------------------------------------------
  const lobe = (s) => S.xf(S.ellipsoid([0, 0, 0], [0.4, 0.78, 0.32]), (p) => {
    const t = (p[1] / 0.78 + 1) / 2;               // 0 bottom … 1 apex
    const w = 0.35 + 0.75 * Math.sqrt(Math.max(0, 1 - t)) * (t < 0.15 ? 1 : 1); // taper to the apex
    let x = p[0] * w, z = p[2] * Math.min(1, w + 0.15);
    if (s * x < -0.12) x = -s * 0.12 + (x + s * 0.12) * 0.3; // flat inner side
    let y = p[1]; if (y < -0.5) y = -0.5 + (y + 0.5) * 0.35;   // broad flat base
    if (s < 0 && s * x < 0.05 && y < -0.05 && y > -0.45 && z < 0) x = -0.05 * s + x * 0.4; // cardiac notch hint
    return [s * 0.5 + x + s * 0.05 * t, y - 0.08, z];
  });
  const airways = (depth, seed) => {
    R = rng(seed);
    const segs = [[[0, 1, 0], [0, 0.42, 0], -1]];
    [-1, 1].forEach((s) => branches([0, 0.42, 0], [s * 0.9, -0.55, 0], 0.32, depth, 0.5, segs, 0.74));
    return segs;
  };
  def('Lungs', 'Lungs', () => [
    part(lobe(-1), 1, 1),
    part(lobe(1), 0.92, 1),
    part(S.tube([0, 1, 0], [0, 0.42, 0], 0.075), 0.12, 0, { dens: 1.3 }),
    part(S.tube([0, 0.42, 0], [-0.26, 0.24, 0], 0.055), 0.05, 0, { dens: 1.3 }),
    part(S.tube([0, 0.42, 0], [0.26, 0.24, 0], 0.055), 0.05, 0, { dens: 1.3 }),
  ]);
  def('Lungs', 'Bronchial tree', () => airways(5, 3).map(([a, b, d]) => part(S.line(a, b), len(sub(b, a)) * (d < 0 ? 1.4 : 1), d >= 3 || d < 0 ? 0 : d >= 1 ? 1 : 2, { dens: d < 1 ? 1 : 1.1 })), { k: 2, edge: 2.6 });
  def('Lungs', 'Lungs with airways', () => [
    part(lobe(-1), 1, 3, { dens: 0.55, size: 0.8 }),
    part(lobe(1), 0.92, 3, { dens: 0.55, size: 0.8 }),
    ...airways(4, 5).map(([a, b, d]) => part(S.line(a, b), len(sub(b, a)) * 0.6, d < 2 ? 2 : 1, { dens: 1.5 })),
  ], { k: 2 });

  // SKELETON ------------------------------------------------------------
  def('Skeleton', 'Spine', () => {
    const P = [], N = 18, sp = (t) => [0, 1 - 2 * t, 0.12 * Math.sin(t * Math.PI * 1.6 + 0.4)];
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N, c = sp(t), d = norm(sub(sp(t + 0.01), sp(t - 0.01))), h = 0.032, w = 0.075 + t * 0.05;
      P.push(part(S.cyl(add(c, mul(d, -h)), add(c, mul(d, h)), w), 0.12, 0));
      P.push(part(S.line(add(c, [0, 0, w * 0.8]), add(c, [0, -0.07, w + 0.16])), 0.05, 0));
      [-1, 1].forEach((s) => P.push(part(S.line(add(c, [s * w * 0.8, 0, w * 0.4]), add(c, [s * (w + 0.12), -0.02, w * 0.5])), 0.04, 0)));
      if (i < N - 1) { const c2 = sp((i + 1) / N); P.push(part(S.cyl(add(c2, mul(d, -0.012)), add(c2, mul(d, 0.012)), w * 0.92), 0.05, 1, { dens: 1.2 })); }
    }
    return P;
  }, { k: 2 });
  def('Skeleton', 'Bone', () => [
    part(S.tube([-0.62, 0, 0], [0.62, 0, 0], 0.12), 1, 0),
    ...[[-0.72, 0.13], [-0.72, -0.13], [0.72, 0.13], [0.72, -0.13]].map(([x, y]) => part(S.reject(S.sphere([x, y, 0], 0.17), (p) => Math.abs(p[0]) > 0.6 || Math.abs(p[1]) > 0.12), 0.32, 0)),
  ].map((p) => Object.assign(p, { f: S.xf(p.f, rz(0.6)) })));
  def('Skeleton', 'Rib cage', () => {
    const P = [part(S.tube([0, 0.95, 0.36], [0, -0.75, 0.36], 0.05), 0.5, 1, { dens: 1.2 }), part(S.tube([0, 0.75, -0.42], [0, 0.08, -0.4], 0.045), 0.2, 1, { dens: 1.2 })];
    for (let i = 0; i < 10; i++) {
      const y = 0.78 - i * 0.15, a = 0.32 + 0.3 * Math.sin((Math.PI * (i + 1.5)) / 11), end = i < 7 ? 2.95 : 2.4 - (i - 7) * 0.3;
      [-1, 1].forEach((s) => P.push(part(S.curve((t) => { const th = 0.12 + t * (end - 0.12); return [s * a * Math.sin(th), y - 0.16 * (1 - Math.cos(th)) / 2, 0.38 * Math.cos(th)]; }, 0.022), a * 2, 0)));
    }
    return P;
  }, { k: 2 });

  // STETHOSCOPE ---------------------------------------------------------
  def('Stethoscope', 'Stethoscope', () => stethoscope(bez([0, -0.62, -0.05], [0.7, -0.6, 0], [0.5, 0.1, 0], [0, 0.25, 0]), [0, -0.72, -0.05], [0, 0, -1], [0, 0.25, 0], [[[0.3, 0.75, 0], [0.2, 1, 0]], [[-0.3, 0.75, 0], [-0.2, 1, 0]]]));
  def('Stethoscope', 'Draped stethoscope', () => stethoscope(bez([0, -0.75, -0.05], [-0.9, -0.5, 0.1], [-0.5, 0.35, 0.1], [0, 0.3, 0]), [0, -0.85, -0.05], [0, 0.4, -1], [0, 0.3, 0], [[[0.45, 0.7, 0.05], [0.4, 0.98, 0.05]], [[-0.45, 0.7, -0.05], [-0.4, 0.98, -0.05]]]));
  def('Stethoscope', 'Looped stethoscope', () => stethoscope((t) => { const a = Math.PI * 0.5 + t * Math.PI * 1.7; return [Math.cos(a) * 0.62 + 0.0, Math.sin(a) * 0.62 - 0.05, Math.sin(t * Math.PI) * 0.15]; }, [0.05, -0.2, -0.05], [0, 0, -1], [0, 0.57, 0], [[[0.35, 0.85, 0], [0.25, 1.05, 0]], [[-0.15, 0.9, 0], [-0.1, 1.08, 0]]]).concat([part(S.line([0.05, -0.2, -0.05], [-0.4, -0.45, 0.1]), 0.2, 1)]));

  // MEDICATION ----------------------------------------------------------
  def('Medication', 'Capsule', () => [part(S.xf(capsule([0, -0.55, 0], [0, 0.55, 0], 0.38, 0, 1), chain(rz(-0.8), rx(0.35))), 1, 0)]);
  def('Medication', 'Tablets', () => {
    const tab = (c, rot, col) => [
      part(S.xf(S.cyl([0, -0.07, 0], [0, 0.07, 0], 0.3), chain(rot, mv(c))), 0.7, col),
      part(S.xf(S.line([-0.27, 0.075, 0], [0.27, 0.075, 0]), chain(rot, mv(c))), 0.06, col === 1 ? 0 : 1, { dens: 1.5 }),
    ];
    return [
      ...tab([-0.4, 0.3, 0], chain(rx(-1.1), rz(0.2)), 1),
      ...tab([0.45, 0.05, 0.1], chain(rx(-0.6), ry(0.8)), 3),
      ...tab([-0.2, -0.45, -0.1], chain(rx(-1.3), rz(-0.4)), 0),
      part(S.xf(capsule([0, -0.3, 0], [0, 0.3, 0], 0.17, 1, 2), chain(rz(-0.9), mv([0.45, 0.65, 0]))), 0.5, 1),
    ];
  });
  def('Medication', 'Syringe', () => {
    const P = [
      part(S.tube([0, -0.55, 0], [0, 0.45, 0], 0.17), 1, 3, { dens: 0.9, size: 0.9 }),
      part(S.ellipsoid([0, -0.25, 0], [0.13, 0.28, 0.13]), 0.3, 1, { dens: 1.3 }),
      part(S.cyl([0, 0.45, 0], [0, 0.48, 0], 0.3), 0.25, 0),
      part(S.tube([0, 0.05, 0], [0, 0.95, 0], 0.035), 0.2, 0),
      part(S.cyl([0, 0.95, 0], [0, 0.98, 0], 0.2), 0.15, 0),
      part(S.cyl([0, -0.6, 0], [0, -0.55, 0], 0.17), 0.08, 0),
      part(S.tube([0, -0.7, 0], [0, -0.6, 0], 0.04), 0.03, 0),
      part(S.line([0, -0.7, 0], [0, -1.15, 0]), 0.12, 0, { dens: 1.3 }),
    ];
    for (let k = 0; k < 6; k++) P.push(part(S.torus([0, -0.4 + k * 0.14, 0], 0.172, 0.004, [0, 1, 0]), 0.05, 0, { dens: 1.3 }));
    return P.map((p) => Object.assign(p, { f: S.xf(p.f, chain(rz(-0.7), rx(0.25))) }));
  });

  // CARE / HOSPITAL -----------------------------------------------------
  const plus = (t, w, h) => {
    const A = S.box([0, 0, 0], [w, h, t]), B = S.box([0, 0, 0], [h, w, t]);
    const inA = (p) => Math.abs(p[0]) < w - 1e-6 && Math.abs(p[1]) < h - 1e-6 && Math.abs(p[2]) < t - 1e-6;
    const inB = (p) => Math.abs(p[0]) < h - 1e-6 && Math.abs(p[1]) < w - 1e-6 && Math.abs(p[2]) < t - 1e-6;
    return () => { for (;;) { const p = R() < 0.5 ? A() : B(); if (!inA(p) && !inB(p)) return p; } };
  };
  def('Care', 'Medical cross', () => [part(S.xf(plus(0.2, 0.3, 0.9), ry(0.3)), 1, 1)]);
  def('Care', 'Cross in a ring', () => [part(plus(0.14, 0.2, 0.6), 0.6, 1, { dens: 1.2 }), part(S.torus([0, 0, 0], 0.95, 0.07, [0, 0, 1]), 0.9, 0)]);
  def('Care', 'Hospital', () => {
    const wing = S.box([0, -0.45, 0], [1, 0.35, 0.35]), tower = S.box([0, 0.05, 0], [0.36, 0.85, 0.38]);
    const inside = (p, c, h) => Math.abs(p[0] - c[0]) < h[0] - 1e-6 && Math.abs(p[1] - c[1]) < h[1] - 1e-6 && Math.abs(p[2] - c[2]) < h[2] - 1e-6;
    const colour = (p) => {
      const front = p[2] < -0.34;
      if (front && Math.abs(p[0]) < 0.36 && p[1] > 0.3) { const x = Math.abs(p[0]), y = Math.abs(p[1] - 0.6); if ((x < 0.18 && y < 0.06) || (x < 0.06 && y < 0.18)) return [2, 1.2, 2.8]; }
      const fx = ((p[0] + 10.1) / 0.26) % 1, fy = ((p[1] + 10) / 0.26) % 1;
      if (front && Math.abs(p[0]) < 0.14 && p[1] < -0.52) return [1, 1.1, 2.4];             // entrance
      if (front && p[1] < 0.3 && p[1] > -0.72 && fx > 0.25 && fx < 0.75 && fy > 0.3 && fy < 0.75) return [0, 1.15, 2.6]; // windows
      return [3, 0.8, front ? 1.6 : 0.6];
    };
    return [
      part(() => { for (;;) { const p = wing(); if (!inside(p, [0, 0.05, 0], [0.36, 0.85, 0.38])) return [...p, ...colour(p)]; } }, 1, 3),
      part(() => { for (;;) { const p = tower(); if (!inside(p, [0, -0.45, 0], [1, 0.35, 0.35])) return [...p, ...colour(p)]; } }, 1, 3),
    ].map((p) => Object.assign(p, { f: S.xf(p.f, ry(0.45)) }));
  });

  // KIDNEY --------------------------------------------------------------
  const kidney = (s, k = 1) => S.xf(S.ellipsoid([0, 0, 0], [0.38, 0.7, 0.26]), (p) => {
    let x = p[0]; if (s * x < 0) x += s * 0.3 * Math.exp(-(p[1] * p[1]) / 0.08) * Math.min(1, -s * x / 0.2 + 0.4);
    return [x * k, p[1] * k, p[2] * k];
  });
  def('Kidney', 'Kidney', () => [
    part(kidney(1), 1, 2),
    part(S.curve(bez([-0.05, 0.05, 0], [-0.3, 0.1, 0], [-0.5, 0.2, 0], [-0.8, 0.22, 0]), 0.04), 0.15, 2, { dens: 1.3 }),
    part(S.curve(bez([-0.05, -0.04, 0], [-0.3, -0.04, 0.05], [-0.5, 0, 0.05], [-0.8, 0.02, 0.05]), 0.045), 0.15, 1, { dens: 1.3 }),
    part(S.curve(bez([-0.03, -0.12, 0], [-0.25, -0.3, 0], [-0.2, -0.7, 0], [-0.25, -1.1, 0]), 0.03), 0.18, 0, { dens: 1.3 }),
  ]);
  def('Kidney', 'Kidneys & bladder', () => [
    part(S.xf(kidney(1, 0.6), mv([-0.55, 0.45, 0])), 1, 2),
    part(S.xf(kidney(-1, 0.6), mv([0.55, 0.45, 0])), 1, 2),
    part(S.curve(bez([-0.42, 0.38, 0], [-0.3, 0, 0], [-0.25, -0.4, 0], [-0.12, -0.6, 0])), 0.25, 0),
    part(S.curve(bez([0.42, 0.38, 0], [0.3, 0, 0], [0.25, -0.4, 0], [0.12, -0.6, 0])), 0.25, 0),
    part(S.ellipsoid([0, -0.78, 0], [0.26, 0.22, 0.22]), 0.6, 1),
  ]);
  def('Kidney', 'Kidney with adrenal gland', () => [
    part(kidney(1), 1, 2),
    part(S.xf(S.ellipsoid([0, 0, 0], [0.22, 0.12, 0.1]), chain(rz(-0.25), mv([0.05, 0.75, 0]))), 0.15, 1, { dens: 1.4 }),
    part(S.curve(bez([-0.03, -0.12, 0], [-0.25, -0.3, 0], [-0.2, -0.7, 0], [-0.25, -1.1, 0]), 0.03), 0.18, 0, { dens: 1.3 }),
  ]);

  // KNOWLEDGE GRAPH -----------------------------------------------------
  def('Graph', 'Clustered graph', () => {
    R = rng(99);
    const C = 14, centers = Array.from({ length: C }, () => mul(unit(), 0.35 + 0.6 * Math.cbrt(R())));
    return centers.map((c, i) => part(() => add(c, [gauss() * 0.08, gauss() * 0.08, gauss() * 0.08]), 1, i % 5 === 0 ? 2 : 0));
  }, {
    fps: false, edge: 2.4,
    post(B, parts) { const per = Math.floor(B.col.length / parts.length); for (let c = 0; c < parts.length; c++) { const hub = c * per; B.col[hub] = 1; B.size[hub] = 2.4; for (let d = 1; d < 3; d++) B.extra.push([hub, ((c + d * 3) % parts.length) * per]); } },
  });
  def('Graph', 'Globe network', () => [part(S.sphere([0, 0, 0], 1), 1, 0)], {
    edge: 2.2,
    post(B) { const n = B.col.length; for (let i = 0; i < n; i += 13) { B.col[i] = i % 3 ? 1 : 2; B.size[i] = 2; } for (let k = 0; k < 18; k++) { const a = Math.floor(R() * n / 13) * 13, b = Math.floor(R() * n / 13) * 13; if (a !== b) B.extra.push([a, b]); } },
  });
  def('Graph', 'Patient-centred graph', () => {
    R = rng(7);
    const P = [part(S.sphere([0, 0, 0], 0.22), 0.6, 1, { dens: 1.6 })];
    for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU, c = [Math.cos(a) * 0.85, (R() - 0.5) * 0.6, Math.sin(a) * 0.85]; P.push(part(() => add(c, [gauss() * 0.07, gauss() * 0.07, gauss() * 0.07]), 0.4, k % 3 === 0 ? 2 : 0)); P.push(part(S.line(mul(norm(c), 0.25), mul(c, 0.88)), 0.25, 3)); }
    return P;
  }, { k: 2, edge: 2.3 });

  // "Connect the data around the patient": a patient in the middle, a tilted orbit around them and
  // six data sources (clusters) sitting on the orbit, each linked to the patient by a spoke.
  def('Graph', 'Patient at the centre', () => {
    const P = bust([0, 0.1, 0], 1, 1, 0);
    const orbit = (a) => [Math.cos(a) * 1.12, -0.42 + Math.sin(a) * 0.2, Math.sin(a) * 0.85];
    P.push(part(S.curve((t) => orbit(t * TAU), 0, 240), 0.55, 3, { size: 0.8 }));
    const cols = [2, 1, 2, 1, 2, 1], chest = [0, -0.35, 0];
    for (let k = 0; k < 6; k++) {
      const c = orbit((k / 6) * TAU + 0.5);
      P.push(part(() => add(c, [gauss() * 0.055, gauss() * 0.055, gauss() * 0.055]), 0.14, cols[k], { dens: 1.8, size: 1.2 }));
      P.push(part(S.line(add(c, mul(norm(sub(chest, c)), 0.1)), add(chest, mul(norm(sub(c, chest)), 0.62))), 0.05, 3, { size: 0.8 }));
    }
    return P;
  }, { k: 3, edge: 2.2 });

  /* ------------------------------------------------------------ build */
  function build(model, n, seed = 1) {
    R = rng(seed);
    const parts = model.fn();
    R = rng(seed + 1);
    const count = Math.round(n * (model.count || 1));
    const W = parts.reduce((s, p) => s + p.w, 0);
    const cand = [];
    const M = model.fps ? count * 6 : count;
    parts.forEach((p, i) => {
      const m = model.fps ? Math.max(40, Math.round((M * p.w) / W)) : (i === parts.length - 1 ? count - cand.length : Math.round((count * p.w) / W));
      for (let j = 0; j < m; j++) {
        const q = p.f();
        cand.push({ x: q[0], y: q[1], z: q[2], c: q[3] != null ? q[3] : p.c, s: (q[4] != null ? q[4] : 1) * p.size, d: q[5] != null ? q[5] : p.dens });
      }
    });
    let pick;
    if (model.fps) { // weighted farthest-point sampling → even spacing, denser where d > 1
      const m = cand.length, dist = new Float32Array(m).fill(Infinity);
      pick = []; let cur = Math.floor(R() * m);
      for (let k = 0; k < count && k < m; k++) {
        pick.push(cur);
        const a = cand[cur]; let best = -1, bi = 0;
        for (let i = 0; i < m; i++) {
          const b = cand[i], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < dist[i]) dist[i] = d2;
          const score = dist[i] * b.d * b.d;
          if (score > best) { best = score; bi = i; }
        }
        cur = bi;
      }
    } else pick = cand.map((_, i) => i);
    const P = pick.map((i) => cand[i]);
    const N = P.length;

    // normalise: centre, fit radius (so it never clips while rotating)
    let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity, mnz = Infinity, mxz = -Infinity;
    P.forEach((p) => { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mny = Math.min(mny, p.y); mxy = Math.max(mxy, p.y); mnz = Math.min(mnz, p.z); mxz = Math.max(mxz, p.z); });
    const cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2, cz = (mnz + mxz) / 2;
    let rad = 0; P.forEach((p) => { rad = Math.max(rad, Math.hypot(p.x - cx, p.z - cz)); });
    const s = 1 / Math.max(rad, (mxy - mny) / 2, 1e-3);
    const pts = new Float32Array(N * 3), col = new Uint8Array(N), size = new Float32Array(N);
    P.forEach((p, i) => { pts[i * 3] = (p.x - cx) * s; pts[i * 3 + 1] = (p.y - cy) * s; pts[i * 3 + 2] = (p.z - cz) * s; col[i] = p.c; size[i] = p.s; });

    // k nearest neighbours, capped at edge × median nearest-neighbour distance
    const nn = [], near1 = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const best = [];
      for (let j = 0; j < N; j++) {
        if (i === j) continue;
        const dx = pts[i * 3] - pts[j * 3], dy = pts[i * 3 + 1] - pts[j * 3 + 1], dz = pts[i * 3 + 2] - pts[j * 3 + 2], d = dx * dx + dy * dy + dz * dz;
        if (best.length < model.k || d < best[best.length - 1][1]) { best.push([j, d]); best.sort((a, b) => a[1] - b[1]); if (best.length > model.k) best.pop(); }
      }
      nn.push(best); near1[i] = Math.sqrt(best[0] ? best[0][1] : 0);
    }
    const sorted = Array.from(near1).sort((a, b) => a - b), med = sorted[Math.floor(N / 2)], maxD = med * model.edge;
    const seen = new Set(), edges = [];
    const addE = (a, b) => { const key = a < b ? a * N + b : b * N + a; if (a !== b && !seen.has(key)) { seen.add(key); edges.push(a, b); } };
    nn.forEach((best, i) => best.forEach(([j, d]) => { if (Math.sqrt(d) <= maxD) addE(i, j); }));
    const B = { pts, col, size, extra: [] };
    if (model.post) { R = rng(seed + 2); model.post(B, parts); }
    B.extra.forEach(([a, b]) => addE(a, b));
    return { pts, col, size, edges: Uint16Array.from(edges), n: N };
  }

  window.NodusModels = { list: M, build };
})();

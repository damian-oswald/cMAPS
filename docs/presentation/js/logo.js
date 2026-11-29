/* Graph logo: a single dot that grows outward into a tiny knowledge graph.
   Spec: { nodes: [[x, y, r, parent], ...], edges: [[a, b], ...], parents?: [...], anim?: {...} }
   in a 40×40 viewBox; node 0 is the core. Each node is born from its parent (or `parents[i]`). */
(function () {
  // Site logo: layout 21 ("Knot + far point") with animation 61 ("Quick stretch").
  const DEFAULT = {
    nodes: [
      [16, 16, 4.2, -1], // core (drawn 20% larger)
      [30, 9, 2.4, 0],
      [26, 27, 3, 0],
      [38, 30, 1.6, 2],
      [13, 35, 1.6, 2],
      [4, 6, 1.6, 0],
      [38, 2, 1.3, 1],   // far point
    ],
    edges: [[0, 1], [0, 2], [1, 2], [2, 3], [2, 4], [0, 5], [1, 6]],
    anim: {
      mode: 'stretch', step: 200, sib: 50, nodeDur: 550, edgeDur: 380, edgeLag: 180, coreDur: 500,
      ease: 'cubic-bezier(.34,1.56,.64,1)', handoff: 0.8,
    },
  };

  const CORE_SCALE = 1.2;

  /* Animation options
     mode:  'fly'     nodes travel out of their parent, lines draw once both ends have arrived
            'stretch' lines grow together with the travelling node
            'pop'     lines draw out first, then the node pops at the end of the line
            'fade'    nodes appear in place (no travel), lines draw between them
     core:  'pulse' | 'beat' (double heartbeat) | 'ripple' (ring wave) | 'pop'
     step / sib: ms between a parent and its children / between siblings
     closeLast: [a, b] edge that is drawn last, closing the graph */
  const ANIM = {
    mode: 'fly', core: 'pulse',
    step: 380, sib: 90, edgeLag: 420,
    nodeDur: 1000, edgeDur: 700, coreDur: 900,
    ease: 'cubic-bezier(.2,.8,.2,1)', edgeEase: 'ease',
    closeLast: null,
    speed: 1,        // multiplies every duration/delay
    handoff: 0.75,   // fraction of a parent's flight before its children launch
    gap: 0,          // extra pause between waves (ms)
    levelSpeed: 1,   // duration multiplier per wave beyond the first
    edgeAt: null,    // if set: lines start when both ends reach this fraction of their flight
    lead: null,      // ms the first wave waits for the core (default depends on `core`)
  };
  const SPRING = 'cubic-bezier(.34,1.56,.64,1)';

  function svg(spec, animOpts) {
    const A = Object.assign({}, ANIM, spec.anim, animOpts);
    const N = spec.nodes;
    const parent = (i) => (spec.parents ? spec.parents[i] : N[i][3]);
    const T = (ms) => ms * A.speed; // global tempo
    const lead = T(A.lead != null ? A.lead : A.core === 'beat' ? 650 : A.core === 'ripple' ? 250 : 0); // growth waits for the core
    const moving = A.mode === 'fly' || A.mode === 'stretch';

    const depth = (i) => (parent(i) < 0 ? 0 : 1 + depth(parent(i)));
    const lvl = (i) => Math.pow(A.levelSpeed, Math.max(0, depth(i) - 1)); // later waves faster (<1) or slower (>1)
    const dur = (i) => (i === 0 ? 0 : T(A.nodeDur) * lvl(i));

    const d = [], e = [];
    const delay = (i) => {
      if (d[i] != null) return d[i];
      const p = parent(i);
      if (p < 0) return (d[i] = 0);
      const k = N.filter((n, j) => parent(j) === p && j < i).length;
      const base = delay(p) + (p === 0 ? lead : 0) + T(A.sib) * k;
      if (A.mode === 'pop') { e[i] = base + T(A.step) * 0.5; return (d[i] = e[i] + T(A.edgeDur) * 0.85); }
      let start = base + T(A.step) * lvl(i);
      // a child only launches once its (moving) parent has (nearly) landed, so it never appears detached
      if (p !== 0 && moving) start = Math.max(start, delay(p) + dur(p) * A.handoff + T(A.gap) + T(A.sib) * k);
      return (d[i] = start);
    };
    N.forEach((_, i) => delay(i));
    const arrive = (i) => (i === 0 ? 0 : d[i] + dur(i) * A.edgeAt);
    const end = Math.max(...N.map((_, i) => d[i] + dur(i)));

    const lines = spec.edges.map(([a0, b0]) => {
      const [a, b] = d[a0] <= d[b0] ? [a0, b0] : [b0, a0]; // always draw outward
      const tree = parent(b) === a;
      let del, len = T(A.edgeDur), ease = A.edgeEase;
      if (tree && A.mode === 'pop') del = e[b];
      else if (tree && A.mode === 'stretch') { del = d[b]; len = dur(b) * 0.75; ease = 'cubic-bezier(.2,.8,.2,1)'; }
      else if (A.edgeAt != null) del = Math.max(arrive(a), arrive(b));
      else del = Math.max(d[a], d[b]) + T(A.edgeLag);
      if (A.closeLast && ((a === A.closeLast[0] && b === A.closeLast[1]) || (a === A.closeLast[1] && b === A.closeLast[0]))) del = end + T(100);
      return `<line x1="${N[a][0]}" y1="${N[a][1]}" x2="${N[b][0]}" y2="${N[b][1]}" pathLength="1" style="--d:${Math.round(del)}ms;--ed:${Math.round(len)}ms;--ee:${ease}"/>`;
    }).join('');

    const nodeAnim = { fly: 'nodeOut', stretch: 'nodeOut', pop: 'nodePop', fade: 'nodeFade' }[A.mode];
    const coreAnim = { pulse: 'corePulse', beat: 'coreBeat', ripple: 'corePulse', pop: 'nodePop' }[A.core];
    const circles = N.map(([x, y, r], i) => {
      const p = parent(i);
      const [px, py] = p < 0 || A.mode !== 'fly' && A.mode !== 'stretch' ? [x, y] : N[p];
      if (i === 0) {
        const rr = +(r * CORE_SCALE).toFixed(2);
        const ripple = A.core === 'ripple' ? `<circle class="ripple" cx="${x}" cy="${y}" r="${rr}"/>` : '';
        return `${ripple}<circle class="core" cx="${x}" cy="${y}" r="${rr}" style="--ca:${coreAnim};--cd:${Math.round(T(A.core === 'beat' ? 1100 : A.coreDur))}ms"/>`;
      }
      return `<circle class="n" cx="${x}" cy="${y}" r="${r}" style="--dx:${px - x}px;--dy:${py - y}px;--d:${Math.round(d[i])}ms;--na:${nodeAnim};--nd:${Math.round(A.mode === 'pop' ? T(500) : dur(i))}ms;--ne:${A.ease}"/>`;
    }).join('');
    return `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true">${lines}${circles}</svg>`;
  }

  function play(el) {
    const s = el.querySelector('.logo');
    if (!s) return;
    s.classList.remove('play');
    void s.getBoundingClientRect(); // restart animation
    s.classList.add('play');
  }

  function render(el, spec, hoverHost) {
    el.innerHTML = svg(spec || DEFAULT);
    const host = hoverHost || el.closest('a, .footer__brand') || el;
    host.addEventListener('mouseenter', () => play(el));
  }

  document.querySelectorAll('[data-logo]').forEach((el) => render(el));

  window.NodusLogo = { play, render, svg, DEFAULT, SPRING };
})();

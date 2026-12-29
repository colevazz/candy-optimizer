// Engine: Candy Crush Saga rules + move search. No DOM; runs in the browser, a worker or Node.
const Engine = (() => {
  // ---- pieces: small integers so boards copy fast ----
  // candy = special*8 + colour (1..6). special: 0 plain, 1 striped-row, 2 striped-column, 3 wrapped, 4 fish, 5 wrapped about to explode again
  const EMPTY = 0, UNKNOWN = 7, BOMB = 56, HOLE = 255;
  const BIG = 47; // wrapped+wrapped, waiting for its second 5x5 blast
  const PLAIN = 0, SH = 1, SV = 2, WRAP = 3, FISH = 4, PRIMED = 5;
  const T = { FROST: 64, SWIRL: 72, CHOC: 80, TOFFEE: 88, CAKE: 96, SHELL: 104, MACHINE: 112, INGR: 120, OTHER: 128, GUM: 136 };
  const LOCK_NONE = 0, LOCK_LICORICE = 1, LOCK_MARM = 2; // LOCK_MARM + n-1 for n layers of marmalade/honey
  const candy = (color, special = 0) => special * 8 + color;
  const colorOf = p => (p < 48 ? p & 7 : 0);
  const specOf = p => p >> 3;
  const isCandy = p => p > 0 && p < 48 && (p & 7) !== 7;
  const isSpecial = p => p === BOMB || (isCandy(p) && p >= 8);
  const typeOf = p => p & ~7, layersOf = p => p & 7;
  const isBlocker = p => p >= 64 && p < 255;
  const fixed = p => p >= 64 && (typeOf(p) === T.INGR || typeOf(p) === T.OTHER); // nothing breaks these
  const falls = p => p !== EMPTY && p !== HOLE && (p < 64 || typeOf(p) === T.SWIRL || typeOf(p) === T.TOFFEE || typeOf(p) === T.INGR);

  const DEFAULTS = {
    colors: 0,               // 0 = infer from the board
    fishFromSquare: true,    // 2x2 squares make a fish (added to Saga in 2025)
    tapSpecials: false,      // tap a special candy to fire it (King was testing this in 2026)
    weights: { candy: 1, jelly: 5, blocker: 3.5, swirl: 2, ingredient: 25, target: 8, color: 0, orderColor: 0, choc: 4 },
  };

  function rngFrom(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function makeState(rows, cols) { const n = rows * cols; return { rows, cols, p: new Uint8Array(n), lock: new Uint8Array(n), jelly: new Uint8Array(n), target: new Uint8Array(n), balls: 0 /* gumballs still wanted from the machines; 0 = not counted in this level */, feed: null /* per square: 1 = new candies start here (a dome above), 2 = nothing comes in from above, 3 = a dome that also drops licorice swirls; null = the gaps let everything through */, exits: null /* per square: 1 = dragons leave here; null = at the bottom of every column */, belt: null /* per square: where a conveyor belt takes its piece after each move, -1 = not on a belt */, only: 0 /* what a blocker goal counts, see counts() */ }; }
  const clone = s => ({ rows: s.rows, cols: s.cols, p: s.p.slice(), lock: s.lock.slice(), jelly: s.jelly.slice(), target: s.target.slice(), balls: s.balls || 0, feed: s.feed || null, exits: s.exits || null, belt: s.belt || null, only: s.only || 0 }); // feed, exits and belts never change, so copies share them

  // Text boards for tests: r o y g b p + h v w f, BB, S swirl, F1-5, C1-3 chocolate, T1-5 toffee, K1-2 cake, P1-3 shell, U1-5 bubblegum, M machine, I ingredient, '.' hole, '_' empty, '?' unknown; prefix x licorice lock, m marmalade; suffix +1/+2 jelly, * target
  function parse(text) {
    const rows = text.trim().split('\n').map(l => l.trim().split(/\s+/)), s = makeState(rows.length, rows[0].length), C = 'roygbp';
    rows.forEach((row, r) => { if (row.length !== s.cols) throw Error('ragged board row ' + r); row.forEach((t, c) => {
      const i = r * s.cols + c;
      if (t.endsWith('*')) { s.target[i] = 1; t = t.slice(0, -1); }
      const j = t.match(/\+(\d)$/); if (j) { s.jelly[i] = +j[1]; t = t.slice(0, -2); }
      if (t[0] === 'x' && t.length > 1) { s.lock[i] = LOCK_LICORICE; t = t.slice(1); } else if (t[0] === 'm') { s.lock[i] = LOCK_MARM; t = t.slice(1); }
      const n = +t[1] || 1;
      s.p[i] = t === '.' ? HOLE : t === '_' ? EMPTY : t === '?' ? UNKNOWN : t === 'BB' ? BOMB : t === 'S' ? T.SWIRL + 1 : t === 'M' ? T.MACHINE + 1 : t === 'I' ? T.INGR + 1
        : t[0] === 'F' ? T.FROST + n : t[0] === 'C' ? T.CHOC + n : t[0] === 'T' ? T.TOFFEE + n : t[0] === 'K' ? T.CAKE + n : t[0] === 'P' ? T.SHELL + n : t[0] === 'U' ? T.GUM + n
          : candy(C.indexOf(t[0]) + 1, ' hvwf'.indexOf(t[1] || ' '));
    }); });
    return s;
  }
  function show(s) {
    const C = ' roygbp', N = { [T.FROST]: 'F', [T.CHOC]: 'C', [T.TOFFEE]: 'T', [T.CAKE]: 'K', [T.SHELL]: 'P', [T.GUM]: 'U' }, out = [];
    for (let r = 0; r < s.rows; r++) out.push(Array.from({ length: s.cols }, (_, c) => {
      const i = r * s.cols + c, p = s.p[i]; let t = p === HOLE ? '.' : p === EMPTY ? '_' : p === UNKNOWN ? '?' : p === BOMB ? 'BB' : typeOf(p) === T.SWIRL && p >= 64 ? 'S' : p >= 64 ? (typeOf(p) === T.MACHINE ? 'M' : typeOf(p) === T.INGR ? 'I' : (N[typeOf(p)] || 'X') + layersOf(p)) : C[colorOf(p)] + (' hvwf!'[specOf(p)]).trim();
      if (s.lock[i]) t = (s.lock[i] === 1 ? 'x' : 'm') + t; if (s.jelly[i]) t += '+' + s.jelly[i]; return t.padEnd(6);
    }).join('').trimEnd());
    return out.join('\n');
  }

  // ---- matching ----
  const matchColor = (s, i) => (s.lock[i] < LOCK_MARM && isCandy(s.p[i]) && specOf(s.p[i]) !== PRIMED ? s.p[i] & 7 : 0);
  function runLen(s, r, c, dr, dc, col) { let n = 0; for (r += dr, c += dc; r >= 0 && c >= 0 && r < s.rows && c < s.cols && matchColor(s, r * s.cols + c) === col; r += dr, c += dc) n++; return n; }
  function matchesAt(s, i, square) {
    const col = matchColor(s, i); if (!col) return false;
    const r = (i / s.cols) | 0, c = i % s.cols, L = runLen(s, r, c, 0, -1, col), R = runLen(s, r, c, 0, 1, col), U = runLen(s, r, c, -1, 0, col), D = runLen(s, r, c, 1, 0, col);
    if (L + R >= 2 || U + D >= 2) return true;
    if (!square) return false;
    const h = L ? -1 : R ? 1 : 0, v = U ? -1 : D ? 1 : 0;
    return !!(h && v && matchColor(s, (r + v) * s.cols + c + h) === col);
  }

  // Is there anything to match at all? Most boards the search looks at have nothing, so this quick look saves most of the work.
  const hue = new Uint8Array(256);
  function anyGroup(s, square) {
    const { rows: R, cols: C, p: P, lock: L } = s, n = R * C;
    for (let i = 0; i < n; i++) { const p = P[i]; hue[i] = L[i] < LOCK_MARM && isCandy(p) && p >> 3 !== PRIMED ? p & 7 : 0; }
    for (let r = 0, i = 0; r < R; r++) for (let c = 0; c < C; c++, i++) { const h = hue[i]; if (!h) continue;
      if (c + 1 < C && hue[i + 1] === h && ((c + 2 < C && hue[i + 2] === h) || (square && r + 1 < R && hue[i + C] === h && hue[i + C + 1] === h))) return true;
      if (r + 2 < R && hue[i + C] === h && hue[i + 2 * C] === h) return true;
    }
    return false;
  }
  // All match groups on the board, with the special candy each one makes.
  function findGroups(s, opt, prefer) {
    if (!anyGroup(s, opt.fishFromSquare)) return [];
    const { rows: R, cols: C } = s, n = R * C, runs = [], id = new Int16Array(n).fill(-1);
    for (let r = 0; r < R; r++) for (let c = 0; c < C;) { const col = hue[r * C + c]; let e = c + 1; while (e < C && col && hue[r * C + e] === col) e++; if (col && e - c >= 3) runs.push({ col, h: 1, cells: Array.from({ length: e - c }, (_, k) => r * C + c + k) }); c = e; }
    for (let c = 0; c < C; c++) for (let r = 0; r < R;) { const col = hue[r * C + c]; let e = r + 1; while (e < R && col && hue[e * C + c] === col) e++; if (col && e - r >= 3) runs.push({ col, h: 0, cells: Array.from({ length: e - r }, (_, k) => (r + k) * C + c) }); r = e; }
    const groups = [];
    for (const run of runs) {
      let g = null;
      for (const i of run.cells) if (id[i] >= 0) { const o = groups[id[i]]; if (!g) g = o; else if (g !== o) { for (const x of o.cells) id[x] = g.k; g.cells = [...new Set([...g.cells, ...o.cells])]; g.runs.push(...o.runs); o.dead = true; } }
      if (!g) { g = { k: groups.length, col: run.col, cells: [], runs: [] }; groups.push(g); }
      g.runs.push(run); for (const i of run.cells) { if (id[i] !== g.k) g.cells.push(i); id[i] = g.k; } g.cells = [...new Set(g.cells)];
    }
    if (opt.fishFromSquare) for (let r = 0; r + 1 < R; r++) for (let c = 0; c + 1 < C; c++) {
      const k = r * C + c, col = hue[k]; if (!col || hue[k + 1] !== col || hue[k + C] !== col || hue[k + C + 1] !== col) continue;
      const q = [k, k + 1, k + C, k + C + 1];
      const hit = [...new Set(q.map(i => id[i]).filter(k => k >= 0))];
      if (!hit.length) { const g = { k: groups.length, col, cells: q, runs: [], fish: true }; groups.push(g); for (const i of q) id[i] = g.k; }
      else { const g = groups[hit[0]]; g.fish = true; for (const i of q) if (id[i] < 0) { id[i] = g.k; g.cells.push(i); } }
    }
    const out = [];
    for (const g of groups) {
      if (g.dead) continue;
      const long = g.runs.reduce((a, b) => (!a || b.cells.length > a.cells.length ? b : a), null), len = long ? long.cells.length : 0, H = g.runs.some(x => x.h), V = g.runs.some(x => !x.h);
      let make = 0, at = -1;
      if (len >= 5) make = BOMB; else if (H && V) make = candy(g.col, WRAP); else if (len === 4) make = candy(g.col, long.h ? SV : SH); else if (g.fish) make = candy(g.col, FISH);
      if (make) {
        at = (prefer || []).find(i => g.cells.includes(i)); if (at === undefined) at = -1;
        if (at < 0 && H && V) at = g.cells.find(i => g.runs.some(x => x.h && x.cells.includes(i)) && g.runs.some(x => !x.h && x.cells.includes(i))) ?? -1;
        if (at < 0) at = long ? long.cells[len >> 1] : g.cells[3];
        if (s.lock[at]) at = g.cells.find(i => !s.lock[i]) ?? -1; // a locked cell keeps its own candy
      }
      out.push({ col: g.col, cells: g.cells, make: at < 0 ? 0 : make, at });
    }
    return out;
  }

  // ---- one "wave": everything that gets hit at the same moment ----
  function wave(s, ctx) {
    const { rows: R, cols: C } = s, n = R * C, W = ctx.opt.weights;
    const done = new Uint8Array(n), adj = new Uint8Array(n), queue = [], fishJobs = [];
    const w = { done, queue };
    const gain = (k, v, i) => { ctx.score += v; ctx.info[k] = (ctx.info[k] || 0) + 1; if (s.target[i]) { ctx.score += W.target; ctx.info.targets = (ctx.info.targets || 0) + 1; s.target[i] = 0; } };
    const hitJelly = i => { if (s.jelly[i]) { s.jelly[i]--; gain('jelly', W.jelly, i); } };
    const blockerHit = (i, adjacent) => {
      const p = s.p[i], t = typeOf(p), L = layersOf(p);
      if (fixed(p)) return;
      if (t === T.SHELL && adjacent) return;           // licorice shell / popcorn: special candies only
      if (t === T.MACHINE) { // every touch takes one ball from a counter all machines share, and they leave together when it runs out
        gain('blockers', W.blocker, i); if (s.balls && !--s.balls) for (let k = 0; k < n; k++) if (s.p[k] !== HOLE && s.p[k] >= 64 && typeOf(s.p[k]) === T.MACHINE) { s.p[k] = EMPTY; hitJelly(k); }
        return;
      }
      if (L > 1) { s.p[i] = p - 1; gain(t === T.CHOC ? 'choc' : 'blockers', W.blocker, i); return; }
      if (t === T.SHELL) { s.p[i] = BOMB; gain('blockers', W.blocker + 6, i); return; }
      s.p[i] = EMPTY; hitJelly(i);
      if (t === T.CHOC) gain('choc', W.choc, i); else if (t === T.SWIRL) gain('swirls', W.swirl, i); else gain('blockers', W.blocker, i);
      if (t === T.GUM) { const r = (i / C) | 0, c = i % C; for (let y = Math.max(0, r - 1); y <= Math.min(R - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(C - 1, c + 1); x++) queue.push([y * C + x, 0]); } // pops like a wrapped candy
      if (t === T.CAKE) { // last slice of a cake bomb clears the board
        const r = (i / C) | 0, c = i % C; let left = false;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const y = r + a, x = c + b; if (y >= 0 && x >= 0 && y < R && x < C && typeOf(s.p[y * C + x]) === T.CAKE && s.p[y * C + x] < 255) left = true; }
        if (!left) for (let k = 0; k < n; k++) queue.push([k, 0]);
      }
    };
    // returns true if a stripe beam must stop here
    w.hit = i => {
      const p = s.p[i]; if (p === HOLE) return false;
      const stops = p >= 64 && typeOf(p) === T.SWIRL && s.lock[i] < LOCK_MARM;
      if (done[i]) return stops; done[i] = 1;
      if (s.lock[i]) { s.lock[i] = s.lock[i] > LOCK_MARM ? s.lock[i] - 1 : 0; gain('locks', W.blocker, i); return stops; } // contents survive
      if (p === EMPTY) { hitJelly(i); return false; }
      if (p >= 64) { blockerHit(i, false); return stops; }
      s.p[i] = EMPTY; hitJelly(i); if (ctx.tally && p < 48) ctx.tally[p & 7]++; gain('candies', W.candy + (ctx.opt.orderColors && ctx.opt.orderColors.includes(colorOf(p)) ? W.orderColor || 4 : 0), i);
      if (isSpecial(p) || p === BIG) { ctx.info.fired = (ctx.info.fired || 0) + 1; w.fire(i, p); }
      return false;
    };
    w.neighbours = i => { const r = (i / C) | 0, c = i % C; if (r) adj[i - C] = 1; if (r < R - 1) adj[i + C] = 1; if (c) adj[i - 1] = 1; if (c < C - 1) adj[i + 1] = 1; };
    w.beam = (r, c, horiz) => { for (const d of [-1, 1]) for (let y = r, x = c; y >= 0 && x >= 0 && y < R && x < C; horiz ? x += d : y += d) { const i = y * C + x; if (y === r && x === c) { if (d === 1) w.hit(i); continue; } if (w.hit(i)) break; } };
    w.box = (r, c, k) => { for (let y = Math.max(0, r - k); y <= Math.min(R - 1, r + k); y++) for (let x = Math.max(0, c - k); x <= Math.min(C - 1, c + k); x++) w.hit(y * C + x); };
    w.color = col => { for (let i = 0; i < n; i++) if (isCandy(s.p[i]) && (s.p[i] & 7) === col && s.lock[i] < LOCK_MARM) w.hit(i); };
    w.fire = (i, p) => {
      const r = (i / C) | 0, c = i % C, sp = specOf(p);
      if (p === BOMB) { const cnt = [0, 0, 0, 0, 0, 0, 0]; for (let k = 0; k < n; k++) if (isCandy(s.p[k])) cnt[s.p[k] & 7]++; let best = 1; for (let k = 2; k < 7; k++) if (cnt[k] > cnt[best]) best = k; w.color(best); }
      else if (sp === SH) w.beam(r, c, true); else if (sp === SV) w.beam(r, c, false);
      else if (sp === WRAP) { w.box(r, c, 1); s.p[i] = candy(p & 7, PRIMED); }   // explodes again after falling
      else if (sp === PRIMED) w.box(r, c, p === BIG ? 2 : 1);
      else if (sp === FISH) w.fish(1, 0);
    };
    w.fish = (count, carry) => fishJobs.push([count, carry]);
    // What a striped or wrapped fish would break if it landed on square i.
    const reach = (i, carry) => {
      const r = (i / C) | 0, c = i % C, val = k => { const p = s.p[k]; return done[k] || p === HOLE ? 0 : (s.target[k] ? 3 : 0) + (s.lock[k] ? 1 : 0) + (p >= 64 && !fixed(p) ? 1 : 0) + (s.jelly[k] && p < 64 && !s.lock[k] ? 1 : 0); };
      let v = val(i);
      if (carry === WRAP) { for (let y = Math.max(0, r - 1); y <= Math.min(R - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(C - 1, c + 1); x++) if (y !== r || x !== c) v += val(y * C + x); return v; }
      for (const d of [-1, 1]) for (let y = r, x = c; ;) { if (carry === SH) x += d; else y += d; if (y < 0 || x < 0 || y >= R || x >= C) break; const k = y * C + x; v += val(k); if (s.p[k] >= 64 && typeOf(s.p[k]) === T.SWIRL && s.lock[k] < LOCK_MARM) break; }
      return v;
    };
    w.release = () => { // fish pick goal cells first, then blockers, then any candy
      while (fishJobs.length || queue.length) {
        while (queue.length) w.hit(queue.shift()[0]);
        if (!fishJobs.length) break;
        const [count, carry] = fishJobs.shift();
        for (let f = 0; f < count; f++) {
          let best = 0, pool = [];
          for (let i = 0; i < n; i++) {
            const p = s.p[i]; if (p === HOLE || done[i] || (p === EMPTY && !s.jelly[i]) || fixed(p)) continue;
            const v = s.target[i] ? 4 : s.jelly[i] && p < 64 ? 3 : p >= 64 || s.lock[i] ? 2 : 1;
            if (v > best) { best = v; pool = [i]; } else if (v === best) pool.push(i);
          }
          if (!pool.length) break;
          // a striped or wrapped fish lands where it breaks the most (seen in a recorded game, where three of four did exactly that)
          if (carry && pool.length > 1 && ctx.rng() < 0.75) { let top = -1, keep = []; for (const k of pool) { const v = reach(k, carry); if (v > top) { top = v; keep = [k]; } else if (v === top) keep.push(k); } pool = keep; }
          const i = pool[(ctx.rng() * pool.length) | 0], r = (i / C) | 0, c = i % C; w.hit(i);
          if (carry === SH || carry === SV) w.beam(r, c, carry === SH); else if (carry === WRAP) w.box(r, c, 1);
        }
      }
    };
    w.finish = () => { w.release(); for (let i = 0; i < n; i++) if (adj[i] && !done[i]) { if (s.lock[i] >= LOCK_MARM) { s.lock[i] = s.lock[i] > LOCK_MARM ? s.lock[i] - 1 : 0; gain('locks', W.blocker, i); } else if (isBlocker(s.p[i]) && !s.lock[i]) blockerHit(i, true); } w.release(); };
    return w;
  }

  // ---- gravity ----
  function settle(s, ctx, spawn) {
    const { rows: R, cols: C, feed: F, exits: X } = s, P = s.p, L = s.lock;
    const solid = i => P[i] !== HOLE && P[i] !== EMPTY && (L[i] || !falls(P[i]));
    for (let again = true; again;) {
      again = false;
      for (let c = 0; c < C; c++) {
        let w = R - 1; // next slot to fill, scanning up
        for (let r = R - 1; r >= 0; r--) {
          const i = r * C + c; if (P[i] === HOLE) continue;
          if (P[i] !== EMPTY) {
            if (solid(i)) w = r - 1;
            else {
              while (w > r && P[w * C + c] !== EMPTY) w--;
              if (w > r) { P[w * C + c] = P[i]; P[i] = EMPTY; }
            }
          }
          if (F && F[i]) w = r - 1; // a stretch of its own ends here
        }
        for (let r = 0, open = true, kind = 0; r < R; r++) { const i = r * C + c; if (P[i] === HOLE) continue; if (F && F[i]) { open = F[i] !== 2; kind = F[i]; } if (!open) continue; if (P[i] !== EMPTY) { if (!F) break; open = false; continue; } P[i] = spawn(kind); }
      }
      // gaps under blockers fill diagonally
      for (let r = 1; r < R && !again; r++) for (let c = 0; c < C; c++) {
        const i = r * C + c; if (P[i] !== EMPTY) continue;
        const opts = [c - 1, c + 1].filter(x => x >= 0 && x < C).map(x => (r - 1) * C + x).filter(j => P[j] !== EMPTY && P[j] !== HOLE && !solid(j));
        if (opts.length) { const j = opts[0]; P[i] = P[j]; P[j] = EMPTY; again = true; break; }
      }
      // dragons leave where the board marks an exit, or at the bottom of their column if no marks were seen
      if (X) { for (let i = 0; i < P.length; i++) if (X[i] && P[i] >= 64 && P[i] < 255 && typeOf(P[i]) === T.INGR && !L[i]) { P[i] = EMPTY; ctx.score += ctx.opt.weights.ingredient; ctx.info.ingredients = (ctx.info.ingredients || 0) + 1; again = true; } }
      else for (let c = 0; c < C; c++) { let r = R - 1; while (r >= 0 && P[r * C + c] === HOLE) r--; if (r >= 0) { const i = r * C + c; if (P[i] >= 64 && P[i] < 255 && typeOf(P[i]) === T.INGR && !L[i]) { P[i] = EMPTY; ctx.score += ctx.opt.weights.ingredient; ctx.info.ingredients = (ctx.info.ingredients || 0) + 1; again = true; } } }
    }
  }

  // ---- moves ----
  const swappable = (s, i) => { const p = s.p[i]; return !s.lock[i] && p !== EMPTY && p !== HOLE && p !== UNKNOWN && (p < 64 || typeOf(p) === T.SWIRL || typeOf(p) === T.TOFFEE || typeOf(p) === T.INGR); };
  function legalMoves(s, opt) {
    const out = [], { rows: R, cols: C, p: P } = s;
    const test = (a, b) => {
      if (!swappable(s, a) || !swappable(s, b)) return;
      const x = P[a], y = P[b], combo = (isSpecial(x) && isSpecial(y)) || (x === BOMB && isCandy(y)) || (y === BOMB && isCandy(x));
      if (combo) { out.push({ a, b }); if (x !== BOMB && y !== BOMB && isSpecial(x) && isSpecial(y)) out.push({ a: b, b: a }); return; } // a combo is centred where the swipe ends
      if (x === y) return;
      P[a] = y; P[b] = x; const ok = matchesAt(s, a, opt.fishFromSquare) || matchesAt(s, b, opt.fishFromSquare); P[a] = x; P[b] = y;
      if (ok) out.push({ a, b });
    };
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const i = r * C + c; if (c + 1 < C) test(i, i + 1); if (r + 1 < R) test(i, i + C); if (opt.tapSpecials && !s.lock[i] && isSpecial(P[i])) out.push({ a: i, b: i, tap: true }); }
    return out;
  }

  // Swapping two specials (or anything with a colour bomb).
  function combo(s, w, a, b, ctx) {
    const P = s.p, C = s.cols, n = P.length, x = P[a], y = P[b], r = (b / C) | 0, c = b % C, sx = specOf(x), sy = specOf(y), stripe = q => q === SH || q === SV;
    const eat = () => { P[a] = candy(1); P[b] = candy(1); w.hit(a); w.hit(b); };
    if (x === BOMB && y === BOMB) { ctx.info.combo = 'two color bombs'; eat(); for (let i = 0; i < n; i++) w.hit(i); return; }
    if (x === BOMB || y === BOMB) {
      const other = x === BOMB ? y : x, col = other & 7, sp = specOf(other);
      ctx.info.combo = 'color bomb + ' + pieceName(other);
      P[x === BOMB ? a : b] = candy(col);
      const list = []; for (let i = 0; i < n; i++) if (isCandy(P[i]) && (P[i] & 7) === col && s.lock[i] < LOCK_MARM) list.push(i);
      if (sp) for (const i of list) if (!s.lock[i] && P[i] < 8) P[i] = candy(col, stripe(sp) ? (ctx.rng() < 0.5 ? SH : SV) : sp);
      for (const i of list) w.hit(i);
      return;
    }
    if (stripe(sx) && stripe(sy)) { ctx.info.combo = 'striped + striped'; eat(); w.beam(r, c, true); w.beam(r, c, false); return; }
    if ((stripe(sx) && sy === WRAP) || (stripe(sy) && sx === WRAP)) { ctx.info.combo = 'striped + wrapped'; eat(); for (let k = -1; k <= 1; k++) { if (r + k >= 0 && r + k < s.rows) w.beam(r + k, c, true); if (c + k >= 0 && c + k < C) w.beam(r, c + k, false); } return; }
    if (sx === WRAP && sy === WRAP) { ctx.info.combo = 'wrapped + wrapped'; eat(); w.box(r, c, 2); P[b] = BIG; return; }
    const o = sx === FISH ? sy : sx; ctx.info.combo = o === FISH ? 'fish + fish' : 'fish + ' + (o === WRAP ? 'wrapped' : 'striped'); eat(); w.fish(o === FISH ? 3 : 1, o === FISH ? 0 : o); // one striped or wrapped fish; two fish make three
  }

  // Every piece on a conveyor belt moves one square along, with whatever holds it. The jelly below stays.
  function carry(s) { const { belt: B, p: P, lock: L } = s, p = P.slice(), l = L.slice(); for (let i = 0; i < B.length; i++) if (B[i] >= 0) { P[B[i]] = p[i]; L[B[i]] = l[i]; } }

  // ---- power-ups: used between moves, they cost none ----
  // hammer: one square is hit once. switch: two neighbours change places, matching or not. brush: a plain candy gets stripes (b = SH or SV).
  // ufo: three wrapped candies land at random and go off. party: every square is hit once (the game adds a few random blasts, left out here).
  const POWERS = ['switch', 'ufo', 'hammer', 'party', 'brush']; // in the order of the game's own bar
  function power(s, m, ctx) {
    const { p: P, cols: C } = s, { a, b } = m;
    if (m.use === 'switch') { const x = P[a]; P[a] = P[b]; P[b] = x; return false; }
    if (m.use === 'brush') { P[a] = candy(colorOf(P[a]), b); return false; }
    if (m.use === 'none') return false; const w = wave(s, ctx);
    if (m.use === 'hammer') w.hit(a);
    else if (m.use === 'party') for (let i = 0; i < P.length; i++) w.hit(i);
    else if (m.use === 'ufo') { const at = []; for (let i = 0; i < P.length; i++) if (isCandy(P[i]) && P[i] < 8 && !s.lock[i]) at.push(i); for (let k = 0; k < 3 && at.length; k++) { const i = at.splice((ctx.rng() * at.length) | 0, 1)[0]; if (isCandy(P[i]) && !w.done[i]) P[i] = candy(colorOf(P[i]), WRAP); w.hit(i); } }
    w.finish(); return true;
  }

  // Plays a move on s in place. spawn() supplies candies falling in from the top.
  function play(s, m, opt, rng, spawn) {
    const ctx = { score: 0, info: {}, opt, rng, made: [], tally: opt.orderColors && opt.orderColors.length ? new Uint16Array(8) : null }, P = s.p, { a, b } = m, hadChoc = P.some(p => p >= 64 && p < 255 && typeOf(p) === T.CHOC);
    const x = P[a], y = P[b]; let first = true, w = null;
    if (m.use) { if (!power(s, m, ctx)) first = false; }
    else if (m.tap) { w = wave(s, ctx); ctx.info.combo = 'tap'; w.hit(a); w.finish(); }
    else {
      const special = (isSpecial(x) && isSpecial(y)) || x === BOMB || y === BOMB;
      if (special) { w = wave(s, ctx); combo(s, w, a, b, ctx); w.finish(); } else { P[a] = y; P[b] = x; first = false; }
    }
    if (first) settle(s, ctx, spawn);
    const run = from => { for (let step = from; step < from + 40; step++) {
      const groups = findGroups(s, opt, step === 0 && !first ? [b, a] : null), primed = [];
      for (let i = 0; i < P.length; i++) if (P[i] < 48 && specOf(P[i]) === PRIMED) primed.push(i);
      if (!groups.length && !primed.length) return step;
      w = wave(s, ctx);
      for (const g of groups) for (const i of g.cells) if (!s.lock[i]) w.neighbours(i); // a webbed candy only loses its web: what is beside it stays whole (seen in recorded games)
      for (const g of groups) for (const i of g.cells) w.hit(i);
      for (const i of primed) w.hit(i);
      w.finish();
      for (const g of groups) if (g.make && P[g.at] === EMPTY) { P[g.at] = g.make; ctx.made.push({ piece: g.make, step }); }
      if (step) ctx.info.cascades = step;
      settle(s, ctx, spawn);
    } return from + 40; };
    const n0 = run(0); if (m.use) return ctx; // a power-up isn't a move: belts stand still and chocolate doesn't grow
    if (s.belt) { carry(s); settle(s, ctx, spawn); run(Math.max(1, n0)); } // the belts move once everything has come to rest, and that can make new matches
    if (hadChoc && !ctx.info.choc) { // untouched chocolate eats a neighbour
      const C = s.cols, opts = [];
      for (let i = 0; i < P.length; i++) if (P[i] >= 64 && P[i] < 255 && typeOf(P[i]) === T.CHOC) for (const j of [i % C ? i - 1 : -1, i % C < C - 1 ? i + 1 : -1, i - C, i + C]) if (j >= 0 && j < P.length && P[j] > 0 && P[j] < 48 && !s.lock[j]) opts.push(j);
      if (opts.length) { P[opts[(rng() * opts.length) | 0]] = T.CHOC + 1; ctx.score -= opt.weights.choc; ctx.info.chocSpread = 1; }
    }
    return ctx;
  }

  // Value of specials still on the board, and of specials sitting next to each other.
  const HOLD = [0, 5, 5, 6.5, 5, 0, 0, 15];
  // The level is over once everything the player picked as a goal is gone.
  const GOAL = { jelly: (s, i) => s.jelly[i], ingredient: (s, i) => is(s, i, T.INGR), choc: (s, i) => is(s, i, T.CHOC), swirl: (s, i) => is(s, i, T.SWIRL), blocker: (s, i) => (s.lock[i] && s.only < 2) || blocks(s, i) };
  const blocks = (s, i) => s.p[i] >= 64 && s.p[i] < 255 && (s.only < 3 || typeOf(s.p[i]) === s.only) && ![T.INGR, T.SWIRL, T.CHOC, s.balls ? 0 : T.MACHINE].includes(typeOf(s.p[i]));
  const is = (s, i, t) => s.p[i] !== HOLE && s.p[i] >= 64 && typeOf(s.p[i]) === t;
  const remaining = (s, goals) => { let n = 0; for (const g of goals) if (GOAL[g]) for (let i = 0; i < s.p.length; i++) if (GOAL[g](s, i)) n++; return n; };
  // How much of each goal is on the board now, counted the way the game counts it. If the game wants more than that, the rest still has to drop in.
  const supply = (s, g) => { let n = 0; for (let i = 0; i < s.p.length; i++) if (GOAL[g](s, i)) n += g === 'jelly' ? s.jelly[i] : g === 'blocker' ? (s.lock[i] && s.only < 2 ? 1 : 0) + (blocks(s, i) && typeOf(s.p[i]) !== T.MACHINE ? layersOf(s.p[i]) : 0) : 1; return n + (g === 'blocker' && s.balls && s.p.some(p => p >= 64 && p < 255 && typeOf(p) === T.MACHINE) ? s.balls : 0); };
  // A blocker goal can ask for every blocker, or for one kind only: the bubblegum, say, but not the marmalade around it. The number the game shows tells which.
  // 0 = blockers and locks, 2 = blockers without locks, a piece type = only that kind.
  function counts(s, need) {
    if (!need || s.balls) return 0; const kinds = new Set(); for (const p of s.p) if (p >= 64 && p < 255 && ![T.INGR, T.SWIRL, T.CHOC, T.MACHINE].includes(typeOf(p))) kinds.add(typeOf(p));
    let best = 0, off = Infinity; for (const only of [0, 2, ...(kinds.size > 1 ? kinds : [])]) { const d = Math.abs(supply({ ...s, only }, 'blocker') - need); if (d < off) { off = d; best = only; } }
    return off <= 0.06 * need ? best : 0;
  }
  const left = (s, goals) => { let n = 0; for (const g of goals) n += supply(s, g); return n; };
  const WIN = 1000, won = (s, opt) => !!opt.finish && remaining(s, opt.goals) === 0;
  // Layers under a dragon in a walled-off column, where no match can be made beside them. Only specials get there, so breaking one is worth more than it looks.
  // (On level 153 this took simulated wins from about 2% to about 9%. On open dragon levels it didn't help, so it is left out there.)
  function sealed(s) {
    let v = 0; const { cols: C, p: P, lock: L } = s, wall = (j, d) => (d < 0 ? j % C === 0 : j % C === C - 1) || P[j + d] === HOLE;
    for (let i = 0; i < P.length; i++) if (is(s, i, T.INGR)) for (let j = i + C, k = i; j < P.length && !(s.exits && s.exits[k]) && !(s.feed && s.feed[j]); k = j, j += C) { if (P[j] === HOLE || !wall(j, -1) || !wall(j, 1)) continue; if (L[j]) v += L[j] >= LOCK_MARM ? L[j] - 1 : 1; if (P[j] >= 64 && !fixed(P[j])) v += layersOf(P[j]); }
    return v;
  }
  function potential(s, opt) {
    let v = 0; const { rows: R, cols: C, p: P } = s;
    for (let i = 0; i < P.length; i++) { const p = P[i]; if (!isSpecial(p)) continue; const h = HOLD[specOf(p)] * (s.lock[i] ? 0.5 : 1); v += h; if (s.lock[i]) continue; const c = i % C; if (c + 1 < C && isSpecial(P[i + 1]) && !s.lock[i + 1]) v += 0.5 * (h + HOLD[specOf(P[i + 1])]); if (i + C < P.length && isSpecial(P[i + C]) && !s.lock[i + C]) v += 0.5 * (h + HOLD[specOf(P[i + C])]); }
    if (opt.goals && opt.goals.includes('ingredient')) v -= (opt.sealed ?? 5) * sealed(s);
    return v;
  }
  const unknownSpawn = () => UNKNOWN;
  // One-move look: only what is certain, ignoring lucky refills.
  function sureValue(s, m, opt, seed = 99) { const t = clone(s), r = play(t, m, opt, rngFrom(seed), unknownSpawn); return { value: r.score + potential(t, opt) + (won(t, opt) ? WIN : 0), r, t }; }
  let spare = null; // one board reused for every look, instead of a new one each time
  function greedy(s, opt) {
    let best = null; if (!spare || spare.p.length !== s.p.length || spare.cols !== s.cols) spare = clone(s); const t = spare;
    for (const m of legalMoves(s, opt)) { t.p.set(s.p); t.lock.set(s.lock); t.jelly.set(s.jelly); t.target.set(s.target); t.balls = s.balls; t.feed = s.feed; t.exits = s.exits; t.belt = s.belt; t.only = s.only; const v = play(t, m, opt, rngFrom(99), unknownSpawn).score + potential(t, opt) + (won(t, opt) ? WIN : 0); if (!best || v > best.v) best = { m, v }; }
    return best;
  }

  function options(s, user = {}) {
    const o = { ...DEFAULTS, ...user, weights: { ...DEFAULTS.weights, ...(user.weights || {}) } };
    const seen = new Set(user.hues || []); for (const p of s.p) if (isCandy(p)) seen.add(p & 7);
    o.palette = [...seen]; for (const c of [2, 5, 4, 6, 1, 3]) if (o.palette.length < Math.max(4, o.colors || 0) && !seen.has(c)) /* the usual four first */ { o.palette.push(c); seen.add(c); }
    return o;
  }

  // Ranks every legal move: average result over many random refills, looking `depth` moves ahead.
  function setup(state, user) {
    const opt = options(state, user); opt.goals = (user.goals || []).filter(g => GOAL[g]);
    opt.finish = opt.goals.length > 0 && remaining(state, opt.goals) > 0 && !(user.orderColors || []).length && opt.goals.every(g => !(user.need && user.need[g] > supply(state, g))); return opt;
  }
  const dropper = (rng, pal) => kind => (kind === 3 && rng() < 0.35 /* 10 of 28 on level 356 */ ? T.SWIRL + 1 : pal[(rng() * pal.length) | 0]);
  function solve(state, user = {}) {
    if (user.balls) state = { ...state, balls: user.balls };
    if (user.need && user.need.blocker && !state.only) state = { ...state, only: counts(state, user.need.blocker) };
    const opt = setup(state, user), turns = user.movesLeft || 0, depth = turns ? Math.min(turns, user.depth || 3) : user.depth || 3, last = turns > 0 && turns <= depth, had = left(state, opt.goals);
    const budget = user.timeMs || 700, maxRounds = user.rounds || 5000, t0 = Date.now(), base = potential(state, opt);
    let cand = legalMoves(state, opt).map(m => { const q = sureValue(state, m, opt); return { ...m, sure: q.value - base, info: q.r.info, made: q.r.made, combo: q.r.info.combo, n: 0, sum: 0, sq: 0, wins: 0, gone: 0, then: new Map() }; });
    if (user.only) { const keep = new Set(user.only); cand = cand.filter(m => keep.has(m.a + ',' + m.b + ',' + !!m.tap)); }
    const D = depth, all = cand, seed = user.seed || 12345; let rounds = 0;
    for (; rounds < maxRounds && cand.length; rounds++) {
      if (!user.rounds && Date.now() - t0 > budget) break;
      for (const m of cand) {
        const rng = rngFrom(seed + rounds * 7919), spawn = dropper(rng, opt.palette), s = clone(state);
        let v = play(s, m, opt, rng, spawn).score, f = 1; if (had) m.gone += had - left(s, opt.goals);
        for (let d = 1; d < D; d++) { if (won(s, opt)) break; const g = greedy(s, opt); if (!g) { v -= 3; break; } if (d === 1) { const k = g.m.a * 1000 + g.m.b; m.then.set(k, (m.then.get(k) || 0) + 1); } f *= 0.92; v += f * play(s, g.m, opt, rng, spawn).score; }
        const end = won(s, opt); if (end) m.wins++; v += (end ? f * WIN : 0) + (last ? 0 : f * potential(s, opt)) - base; m.n++; m.sum += v; m.sq += v * v;
      }
      if (rounds >= 7 && rounds % 4 === 3 && cand.length > 2) { // spend the remaining time on the close contenders
        const st = m => { const mean = m.sum / m.n; return { mean, se: Math.sqrt(Math.max(1e-6, m.sq / m.n - mean * mean) / m.n) }; };
        const top = cand.reduce((x, y) => (y.sum / y.n > x.sum / x.n ? y : x)), T0 = st(top);
        cand = cand.filter(m => { const q = st(m); return m === top || q.mean + 2.2 * Math.hypot(q.se, T0.se) > T0.mean; });
      }
    }
    const moves = all.map(m => ({ a: m.a, b: m.b, tap: !!m.tap, value: m.n ? m.sum / m.n : m.sure, se: m.n > 1 ? Math.sqrt(Math.max(0, m.sq / m.n - (m.sum / m.n) ** 2) / m.n) : 0, sims: m.n, wins: m.n ? m.wins / m.n : 0, gone: m.n ? m.gone / m.n : 0, info: m.info, made: m.made.map(x => x.piece), combo: m.combo, alive: cand.includes(m), then: [...m.then] /* follow-up moves [from * 1000 + to, times it came out best] */ }));
    moves.sort((x, y) => (y.alive - x.alive) || y.value - x.value);
    return { moves, rounds, ms: Date.now() - t0, depth: D, last, finish: opt.finish };
  }

  // ---- to the end of the level ----
  function shuffle(s, rng) { const at = []; for (let i = 0; i < s.p.length; i++) if (isCandy(s.p[i]) && !s.lock[i]) at.push(i); for (let i = at.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0, t = s.p[at[i]]; s.p[at[i]] = s.p[at[j]]; s.p[at[j]] = t; } }
  // The rest of the level as a game that can be played out: the board, what is still to be done, and how to tell. null when that isn't known.
  // The game's counter can ask for more than is in sight: jelly under blockers, layers that weren't seen, dragons and swirls still to drop in. Those are put in.
  function outlook(state, user) {
    let s = clone(state); if (user.balls) s.balls = user.balls; const need = user.need || {}, colors = user.orderColors || [], known = g => need[g] !== null && need[g] !== undefined, turns = user.movesLeft || 0;
    if (need.blocker && !s.only) s.only = counts(s, need.blocker);
    const opt = options(state, user); opt.goals = (user.goals || []).filter(g => GOAL[g]); const G = opt.goals; let unseen = 0; const owed = { ingredient: 0, swirl: 0 };
    if (!turns || (!G.length && !colors.length) || colors.some(c => !(need.colors && need.colors[c] >= 0))) return null;
    if (G.includes('blocker') && !s.balls && s.p.some(p => p >= 64 && p < 255 && typeOf(p) === T.MACHINE)) { if (!known('blocker')) return null; s.balls = Math.max(1, need.blocker - supply(s, 'blocker')); unseen = 1; }
    const aim = {};
    for (const g of G) {
      let have = supply(s, g); if (!known(g)) { aim[g] = have; continue; }
      let more = need[g] - have; aim[g] = need[g]; if (more <= 0) continue;
      if (g === 'ingredient' || g === 'swirl') { owed[g] = more; continue; }
      if (more > 0.1 * need[g] + 1) unseen = 1;
      if (g === 'jelly') { // most likely where it can't be seen, then as second layers
        const spots = [...s.p.keys()].filter(i => s.p[i] !== HOLE), hid = spots.filter(i => (s.lock[i] || s.p[i] >= 64) && !s.jelly[i]), one = spots.filter(i => s.jelly[i] === 1), rest = spots.filter(i => !s.jelly[i] && !hid.includes(i));
        for (const list of [hid, one, hid, rest, rest]) for (const i of list) if (more > 0 && s.jelly[i] < 2) { s.jelly[i]++; more--; }
      } else if (g === 'blocker') for (let again = true; more > 0 && again;) { again = false; for (let i = 0; i < s.p.length && more > 0; i++) if (blocks(s, i) && [T.FROST, T.TOFFEE, T.GUM].includes(typeOf(s.p[i])) && layersOf(s.p[i]) < 5) { s.p[i]++; more--; again = true; } }
      aim[g] = need[g] - Math.max(0, more);
    }
    const whole = G.reduce((n, g) => n + aim[g], 0) + colors.reduce((n, c) => n + need.colors[c], 0); if (!(whole > 0)) return null;
    const have = {}; for (const g of G) have[g] = supply(s, g); const room = Math.max(1, have.ingredient || 0), dome = !!s.feed && s.feed.includes(3);
    return { state: s, opt, turns, whole, unseen: !!unseen, start(rng) {
      const b = clone(s), pal = opt.palette, got = { ingredient: 0, swirl: 0 }, col = new Float64Array(8); let due = 0, late = { ...owed };
      const spawn = kind => {
        if (due > 0 && rng() < 0.3) { due--; late.ingredient--; return T.INGR + 1; }
        if (kind === 3 ? rng() < 0.35 /* 10 of 28 on level 356 */ : !dome && late.swirl > 0 && rng() < 0.08) { late.swirl--; return T.SWIRL + 1; }
        return pal[(rng() * pal.length) | 0];
      };
      const w = { s: b, turn: 0, shuffles: 0,
        play(m) { if (late.ingredient > 0) due = Math.max(0, Math.min(late.ingredient, room - supply(b, 'ingredient'))); const r = play(b, m, opt, rng, spawn); got.swirl += r.info.swirls || 0; got.ingredient += r.info.ingredients || 0; if (r.tally) for (let c = 1; c < 7; c++) col[c] += r.tally[c]; if (!m.use) w.turn++; return r; },
        rest() { let n = 0; for (const g of G) n += Math.max(0, aim[g] - (g === 'ingredient' ? got.ingredient : g === 'swirl' && (dome || owed.swirl) ? got.swirl : have[g] - supply(b, g))); for (const c of colors) n += Math.max(0, need.colors[c] - col[c]); return n; },
        quick() { const g = greedy(b, opt); if (g || w.shuffles++ > 3) return g && g.m; shuffle(b, rng); return w.quick(); },
      }; return w;
    } };
  }
  // Makes a move (or uses a power-up), then plays the moves that are left quickly and simply, many times over. How often does that finish the level?
  // `ends` counts how many games stopped with 1, 2, 3… goal pieces to go (the last place holds all beyond).
  const ENDS = 40;
  function forecast(state, user, moves) {
    const L = outlook(state, user); if (!L) return null; const out = moves.map(m => ({ m: { a: m.a, b: m.b, tap: !!m.tap, ...(m.use && { use: m.use }) }, n: 0, wins: 0, rest: 0, ends: new Array(ENDS + 1).fill(0), unseen: L.unseen })), t0 = Date.now(), seed = user.seed || 12345;
    for (let k = 0; user.rounds ? k < user.rounds : Date.now() - t0 < (user.timeMs || 800); k++) for (const o of out) {
      const w = L.start(rngFrom(seed + k * 6151)); w.play(o.m); let r = w.rest(); while (r && w.turn < L.turns) { const m = w.quick(); if (!m) break; w.play(m); r = w.rest(); }
      o.n++; if (!r) o.wins++; else { o.rest += r / L.whole; o.ends[Math.min(ENDS, r)]++; }
    }
    return out;
  }
  // The most promising places for each power-up: what it breaks for certain, plus the best move after it.
  function spots(state, user, kinds, keep = 4) {
    const L = outlook(state, user); if (!L) return []; const { opt } = L, s0 = L.state, P = s0.p, C = s0.cols, out = []; opt.finish = opt.goals.length > 0 && !(user.orderColors || []).length;
    for (const use of kinds) {
      const list = [];
      if (use === 'ufo' || use === 'party') { out.push({ use, a: -1, b: -1 }); continue; }
      for (let i = 0; i < P.length; i++) {
        if (use === 'hammer') { if (P[i] !== HOLE && P[i] !== EMPTY && P[i] !== UNKNOWN && (s0.lock[i] || !fixed(P[i]))) list.push({ use, a: i, b: i }); }
        else if (use === 'brush') { if (isCandy(P[i]) && P[i] < 8 && !s0.lock[i]) list.push({ use, a: i, b: SH }, { use, a: i, b: SV }); }
        else for (const j of [i % C < C - 1 ? i + 1 : -1, i + C]) if (j > 0 && j < P.length && P[i] !== P[j] && swappable(s0, i) && swappable(s0, j) && P[i] !== BOMB && P[j] !== BOMB && !(isSpecial(P[i]) && isSpecial(P[j]))) list.push({ use, a: i, b: j });
      }
      for (const m of list) { const s = clone(s0); m.v = play(s, m, opt, rngFrom(99), unknownSpawn).score; if (won(s, opt)) m.v += 2 * WIN; else { const g = greedy(s, opt); m.v += g ? 0.95 * g.v : potential(s, opt); } }
      list.sort((x, y) => y.v - x.v); out.push(...list.slice(0, keep).map(({ use, a, b }) => ({ use, a, b })));
    }
    return out;
  }

  // Playouts are quick and simple; the page's own advice does better. LIFT turns the one's odds into the other's: hardly at all for the last move, more with many to go (fitted to 1713 whole games from 54 recorded boards).
  const LIFT = turns => [0.065 + 0.0467 * Math.min(25, turns), 0.853], logit = p => Math.log(p / (1 - p)), expit = x => 1 / (1 + Math.exp(-x)), share = (w, n) => (w + 0.5) / (n + 1);
  const chance = (h, turns = 10) => { const [a, b] = LIFT(turns); return expit(a + b * logit(share(h.wins, h.n))); };
  // Is a power-up worth using now, or worth more later? `none`, `item`: playouts of the same futures without and with it. `top`: playouts of the advised move.
  // Kept to the end, it wins the games that would stop just short: by no more than what it saves now.
  function worth(none, item, top, turns = 10) {
    const [A, B] = LIFT(turns);
    const mean = o => o.ends.reduce((a, c, r) => a + c * r, 0) / o.n, saves = Math.max(0, mean(none) - mean(item)), late = none.ends.reduce((a, c, r) => a + (r && r <= saves ? c : 0), 0);
    const base = A + B * logit(share(top.wins, top.n)), shift = o => expit(base + B * (logit(o) - logit(share(none.wins, none.n)))), without = expit(base), now = shift(share(item.wins, item.n)), keep = shift(share(none.wins + late, none.n));
    const p = (item.wins + none.wins + 1) / (item.n + none.n + 2), sure = (item.wins / item.n - none.wins / none.n) / Math.sqrt(p * (1 - p) * (1 / item.n + 1 / none.n)); // how many standard errors ahead
    return { without, now, keep, saves, use: sure > 2.5 && now - without >= 0.08 && now >= keep - 0.02 };
  }

  // Among moves the search can't tell apart, the one that finishes the level clearly more often in the look-ahead. Returns its place in the list.
  function better(moves) {
    const T = moves[0], h = T && T.ahead; if (!h || h.n < 60) return 0; let at = 0, top = 0; const score = q => (q.wins - 0.2 * (q.rest || 0)) / q.n; // `rest`: how much was left undone, for when hardly any game finishes
    moves.forEach((m, i) => { const q = m.ahead; if (!i || !m.alive || !q || q.n < 60 || T.value - m.value > 2.5 * Math.hypot(T.se, m.se)) return; const p = (q.wins + h.wins + 1) / (q.n + h.n + 2), lead = score(q) - score(h); if (lead > Math.max(top, Math.sqrt(p * (1 - p) * (1 / q.n + 1 / h.n)))) { top = lead; at = i; } });
    return at;
  }

  // Several workers think about the same board with different luck; this pools what they found.
  function merge(list) {
    if (list.length < 2) return list[0]; const at = new Map();
    for (const r of list) for (const m of r.moves) { const k = m.a + ',' + m.b + ',' + m.tap, e = at.get(k); if (e) { e.n += m.sims; e.sum += m.sims * m.value; e.sq += m.sims * (m.se * m.se * m.sims + m.value * m.value); e.w += m.sims * m.wins; e.g += m.sims * m.gone; e.alive += m.alive; for (const [q, c] of m.then) e.then.set(q, (e.then.get(q) || 0) + c); } else at.set(k, { m, n: m.sims, sum: m.sims * m.value, sq: m.sims * (m.se * m.se * m.sims + m.value * m.value), w: m.sims * m.wins, g: m.sims * m.gone, alive: +m.alive, then: new Map(m.then) }); }
    const moves = [...at.values()].map(e => { const n = e.n || 1, v = e.n ? e.sum / n : e.m.value; return { ...e.m, value: v, se: Math.sqrt(Math.max(0, e.sq / n - v * v) / n), sims: e.n, wins: e.w / n, gone: e.g / n, alive: 2 * e.alive >= list.length, then: [...e.then] }; });
    moves.sort((x, y) => (y.alive - x.alive) || y.value - x.value); return { ...list[0], moves, rounds: list.reduce((a, r) => a + r.rounds, 0), ms: Math.max(...list.map(r => r.ms)) };
  }

  // More thinking about the moves still in the running, added to what was known. The move already on screen stays unless another is clearly ahead, so the advice doesn't flicker.
  const keyOf = m => m.a + ',' + m.b + ',' + !!m.tap;
  function refine(old, more) {
    const live = new Map(more.moves.map(m => [keyOf(m), m.alive])), out = merge([old, more]), top = keyOf(old.moves[0]); for (const m of out.moves) m.alive = !!live.get(keyOf(m));
    out.moves.sort((x, y) => (y.alive - x.alive) || y.value - x.value); const k = out.moves.findIndex(m => keyOf(m) === top), a = out.moves[0], b = out.moves[k];
    if (k > 0 && b.alive && a.value - b.value < Math.hypot(a.se, b.se)) out.moves.unshift(...out.moves.splice(k, 1));
    for (const m of out.moves) { const was = old.moves.find(q => keyOf(q) === keyOf(m)); if (was && was.ahead) m.ahead = was.ahead; } return out;
  }

  // The move most likely to be best after this one, when it is the same in most of the simulated futures.
  function followUp(m, share = 0.5) { let n = 0, top = null; for (const q of m.then || []) { n += q[1]; if (!top || q[1] > top[1]) top = q; } return top && n >= 12 && top[1] >= share * n ? { a: Math.floor(top[0] / 1000), b: top[0] % 1000, share: top[1] / n } : null; }

  const pieceName = p => p === BOMB ? 'color bomb' : ['', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'unknown'][p & 7] + ['', ' striped candy', ' striped candy', ' wrapped candy', ' fish'][specOf(p)];
  function explain(m) {
    const i = m.info || {}, s = [], pl = (n, w, ws) => `${n} ${n > 1 ? ws || w + 's' : w}`;
    if (m.combo === 'tap') s.push('Fires the special candy in place'); else if (m.combo) s.push('Combo: ' + m.combo);
    const names = m.made.map(pieceName); if (names.length) s.push('Makes ' + names.map(n => 'a ' + n).join(' and ').replace(/\ba orange/g, 'an orange'));
    const c = []; if (i.candies) c.push(pl(i.candies, 'candy', 'candies')); if (i.jelly) c.push(pl(i.jelly, 'jelly layer')); if (i.blockers) c.push(pl(i.blockers, 'blocker layer')); if (i.swirls) c.push(pl(i.swirls, 'licorice swirl')); if (i.locks) c.push(pl(i.locks, 'lock')); if (i.choc) c.push(pl(i.choc, 'chocolate')); if (c.length) s.push('Clears ' + c.join(', '));
    const sure = (i.jelly || 0) + (i.blockers || 0) + (i.swirls || 0) + (i.locks || 0) + (i.choc || 0) + (i.ingredients || 0); if (m.gone >= Math.max(1, sure + 0.8)) s.push(`With what falls after, about ${Math.round(m.gone)} goal pieces go on average`);
    if (i.ingredients) s.push('Brings down ' + pl(i.ingredients, 'dragon')); if (i.targets) s.push('Hits ' + pl(i.targets, 'marked target')); if (i.chocSpread) s.push('Chocolate will spread');
    return s.join('. ');
  }
  const hasMatch = (s, opt = DEFAULTS) => findGroups(s, { ...opt, fishFromSquare: false }).length > 0;

  return { EMPTY, UNKNOWN, BOMB, HOLE, T, PLAIN, SH, SV, WRAP, FISH, PRIMED, LOCK_NONE, LOCK_LICORICE, LOCK_MARM, DEFAULTS, candy, colorOf, specOf, isCandy, isSpecial, isBlocker, typeOf, layersOf, makeState, clone, parse, show, findGroups, legalMoves, play, solve, forecast, outlook, spots, worth, chance, POWERS, better, left, supply, counts, carry, merge, refine, keyOf, greedy, settle, sureValue, potential, options, explain, followUp, pieceName, sealed, hasMatch, rngFrom, remaining };
})();
if (typeof module !== 'undefined') module.exports = Engine;

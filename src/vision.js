// Vision: finds the board grid in a screenshot and turns each cell into features.
// Pure functions over {data,width,height} RGBA images, so it runs in the browser, a worker or Node.
const Vision = (() => {
  // ---------- colour helpers ----------
  function hsv(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d + 6) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, mx ? d / mx : 0, mx / 255];
  }
  // 1 red, 2 orange, 3 yellow, 4 green, 5 blue, 6 purple, 0 = not a candy hue
  function hueClass(h, s, v) {
    if (s < 0.5 || v < 0.35) return 0;
    if (h < 14 || h >= 345) return 1;
    if (h < 41) return 2;
    if (h < 62) return 3;
    if (h >= 80 && h < 150) return 4;
    if (h >= 200 && h < 236) return 5;
    if (h >= 265 && h < 312) return 6;
    return 0;
  }

  function shrink(img, maxSide) {
    const k = Math.max(1, Math.max(img.width, img.height) / maxSide);
    const w = Math.round(img.width / k), h = Math.round(img.height / k), out = new Uint8ClampedArray(w * h * 4), d = img.data;
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * k)));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * k)));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * img.width + xx) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return { data: out, width: w, height: h, scale: k };
  }

  // Connected blobs of one candy hue with a candy-like size and shape.
  function blobs(im) {
    const { width: W, height: H, data: d } = im, n = W * H, cls = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const [h, s, v] = hsv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); cls[i] = hueClass(h, s, v); }
    const seen = new Uint8Array(n), stack = new Int32Array(n), out = [], minS = Math.max(7, Math.min(W, H) * 0.012), maxS = Math.min(W, H) * 0.24;
    for (let i = 0; i < n; i++) {
      if (!cls[i] || seen[i]) continue;
      const c = cls[i]; let sp = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, area = 0; stack[sp++] = i; seen[i] = 1;
      while (sp) {
        const j = stack[--sp], x = j % W, y = (j / W) | 0; area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !seen[j - 1] && cls[j - 1] === c) { seen[j - 1] = 1; stack[sp++] = j - 1; }
        if (x < W - 1 && !seen[j + 1] && cls[j + 1] === c) { seen[j + 1] = 1; stack[sp++] = j + 1; }
        if (y > 0 && !seen[j - W] && cls[j - W] === c) { seen[j - W] = 1; stack[sp++] = j - W; }
        if (y < H - 1 && !seen[j + W] && cls[j + W] === c) { seen[j + W] = 1; stack[sp++] = j + W; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, a = w / h;
      if (Math.max(w, h) < minS || Math.max(w, h) > maxS || a < 0.45 || a > 1.9 || area / (w * h) < 0.4) continue;
      out.push({ x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, w, h, c, s: Math.max(w, h) });
    }
    return out;
  }

  // Most common spacing between neighbouring blobs along one axis.
  function pitches(bs, ax, ay) {
    const ds = [];
    for (const a of bs) for (const b of bs) {
      const d = b[ax] - a[ax], s = Math.max(a.s, b.s);
      if (d > 0.9 * s && d < 1.9 * s && Math.abs(b[ay] - a[ay]) < 0.2 * s && Math.min(a.s, b.s) > 0.6 * s) ds.push(d);
    }
    ds.sort((p, q) => p - q);
    const peaks = [];
    for (let i = 0; i < ds.length; i++) { let n = 0, sum = 0; for (let j = i; j < ds.length && ds[j] <= ds[i] * 1.06; j++) { n++; sum += ds[j]; } peaks.push([n, sum / n]); }
    peaks.sort((p, q) => q[0] - p[0]);
    const res = [];
    for (const [n, p] of peaks) { if (res.every(r => Math.abs(r.p - p) > 0.05 * p)) res.push({ p, n }); if (res.length >= 4) break; }
    return res;
  }

  // Robust fit of origin and pitch. With a fixed proportion k, height = k * width.
  function fitGrid(inl, k, px, py) {
    let ox = 0, oy = 0, w = inl.map(() => 1), res = 0;
    for (let it = 0; it < 12; it++) {
      let W = 0, si = 0, sj = 0, sx = 0, sy = 0;
      inl.forEach((t, n) => { W += w[n]; si += w[n] * t.i; sj += w[n] * t.j; sx += w[n] * t.b.x; sy += w[n] * t.b.y; });
      const mi = si / W, mj = sj / W, mx = sx / W, my = sy / W; let nx = 0, dx = 0, ny = 0, dy = 0;
      inl.forEach((t, n) => { nx += w[n] * (t.i - mi) * (t.b.x - mx); dx += w[n] * (t.i - mi) ** 2; ny += w[n] * (t.j - mj) * (t.b.y - my); dy += w[n] * (t.j - mj) ** 2; });
      if (k) { const den = dx + k * k * dy; if (den > 1e-6) px = (nx + k * ny) / den; py = k * px; }
      else { if (dx > 1e-6) px = nx / dx; if (dy > 1e-6) py = ny / dy; }
      ox = mx - px * mi; oy = my - py * mj; res = 0;
      inl.forEach((t, n) => { const e = Math.hypot((t.b.x - ox - px * t.i) / px, (t.b.y - oy - py * t.j) / py); w[n] = 1 / (1 + (e / 0.025) ** 2); res += Math.min(1, e / 0.12); });
    }
    return { px, py, ox, oy, res: res / inl.length };
  }

  // Candidate lattices of candies as {x,y,pw,ph,cols,rows} in image pixels, strongest first, one per cell size.
  function detectGrids(img) {
    const im = shrink(img, 1400), bs = blobs(im);
    if (bs.length < 5) return [];
    const P = pitches(bs, 'x', 'y'), Q = pitches(bs, 'y', 'x');
    const found = new Map();
    const tryFit = (px, py) => {
      if (py / px < 0.82 || py / px > 1.22) return;
      const cand = bs.filter(b => b.s > 0.62 * px && b.s < 1.12 * Math.max(px, py));
      for (const a of cand) {
        let inl = cand.map(b => ({ b, i: Math.round((b.x - a.x) / px), j: Math.round((b.y - a.y) / py) }))
          .filter(t => Math.abs(t.i) <= 12 && Math.abs(t.j) <= 12 && Math.abs(t.b.x - a.x - t.i * px) < 0.16 * px && Math.abs(t.b.y - a.y - t.j * py) < 0.16 * py);
        // keep only the connected cluster (neighbours at most 2 cells away)
        const keep = new Set([inl.find(t => t.b === a)]); let grew = true;
        while (grew) { grew = false; for (const t of inl) if (!keep.has(t)) for (const k of keep) if (Math.abs(t.i - k.i) <= 2 && Math.abs(t.j - k.j) <= 2) { keep.add(t); grew = true; break; } }
        inl = [...keep];
        let score = 0;
        for (const t of inl) score += 1 - 12 * (((t.b.x - a.x - t.i * px) / px) ** 2 + ((t.b.y - a.y - t.j * py) / py) ** 2);
        const size = Math.round(Math.log(px) / 0.12), old = found.get(size);
        if (inl.length >= 5 && (!old || score > old.score)) found.set(size, { inl, px, py, score });
      }
    };
    // The game draws cells with a few fixed proportions (current app 1.087, web 0.921, old web 0.887),
    // which rescues boards where blockers hide most neighbouring candies.
    for (const p of P) { for (const q of Q) tryFit(p.p, q.p); for (const k of [1.087, 0.921, 0.887]) tryFit(p.p, p.p * k); }
    for (const q of Q) for (const k of [1.087, 0.921, 0.887]) tryFit(q.p / k, q.p);
    return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 5).map(best => toGrid(best, img, im)).filter(Boolean);
  }
  function toGrid(best, img, im) {
    let fit = null;
    for (const k of [1.087, 0.921, 0.887, 0]) { // the unconstrained fit must be clearly better to win
      const f = fitGrid(best.inl, k, best.px, best.py), cost = f.res + (k ? 0 : 0.35);
      if (!fit || cost < fit.cost) fit = { ...f, cost };
    }
    if (fit.py / fit.px < 0.8 || fit.py / fit.px > 1.25) return null;
    const fx = { p: fit.px, o: fit.ox }, fy = { p: fit.py, o: fit.oy };
    let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
    for (const t of best.inl) { i0 = Math.min(i0, t.i); i1 = Math.max(i1, t.i); j0 = Math.min(j0, t.j); j1 = Math.max(j1, t.j); }
    const ky = img.height / im.height, kx = img.width / im.width;
    return { x: (fx.o + (i0 - 0.5) * fx.p) * kx, y: (fy.o + (j0 - 0.5) * fy.p) * ky, pw: fx.p * kx, ph: fy.p * ky, cols: i1 - i0 + 1, rows: j1 - j0 + 1, hits: best.inl.length };
  }

  // Grow the grid over rows/columns that hold only blockers. classify(img,grid,r,c) -> true if the cell is part of a board.
  function extendGrid(img, g, isPiece) {
    g = { ...g }; let last = -1;
    // A board can end in a point: one square, sure of itself, in the middle of the row below, touching the piece above it.
    const tip = side => side === 'B' && count(side, 1) === 1 && 2 * last === g.cols - 1 && g.cols >= 5 && (r => looksPlayable(img, g, r, last, 0.95) && looksPlayable(img, g, r - 1, last))(g.rows);
    // How many board pieces lie on the line `far` cells beyond an edge.
    const count = (side, far) => {
      let hit = 0; last = -1; const vert = side === 'T' || side === 'B', n = vert ? g.cols : g.rows;
      for (let k = 0; k < n; k++) {
        const r = side === 'T' ? -far : side === 'B' ? g.rows - 1 + far : k, c = side === 'L' ? -far : side === 'R' ? g.cols - 1 + far : k, x = g.x + c * g.pw, y = g.y + r * g.ph;
        if (x < -0.1 * g.pw || y < -0.1 * g.ph || x + g.pw > img.width + 0.1 * g.pw || y + g.ph > img.height + 0.1 * g.ph) continue;
        if (isPiece(img, g, r, c)) { hit++; last = k; }
      }
      return hit;
    };
    const grow = (side, n) => { if (side === 'T') { g.y -= n * g.ph; g.rows += n; } else if (side === 'B') g.rows += n; else if (side === 'L') { g.x -= n * g.pw; g.cols += n; } else g.cols += n; };
    for (let guard = 0, grew = true; grew && guard < 14; guard++) {
      grew = false;
      for (const side of ['T', 'B', 'L', 'R']) {
        const tall = side === 'T' || side === 'B', size = tall ? g.rows : g.cols, most = tall ? 11 : 9; // the game's boards are never wider than nine
        if (size < most && (count(side, 1) >= 2 || tip(side))) { grow(side, 1); grew = true; }
        else if (size < most - 1 && count(side, 2) >= 4) { grow(side, 2); grew = true; } // detached strip or island
      }
    }
    return g;
  }

  // ---------- cell features ----------
  const N = 14; // each cell becomes N x N averaged RGB samples
  function patch(img, g, r, c, jx = 0, jy = 0, zoom = 1) {
    const out = new Float32Array(N * N * 3), { data: d, width: W, height: H } = img;
    const pw = g.pw * zoom, ph = g.ph * zoom, x0 = g.x + (c + 0.5 + jx) * g.pw - pw / 2, y0 = g.y + (r + 0.5 + jy) * g.ph - ph / 2, sx = pw / N, sy = ph / N;
    const kx = Math.max(1, Math.min(4, Math.round(sx))), ky = Math.max(1, Math.min(4, Math.round(sy)));
    for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o += 3) {
      let R = 0, G = 0, B = 0;
      for (let b = 0; b < ky; b++) for (let a = 0; a < kx; a++) {
        const x = Math.min(W - 1, Math.max(0, Math.floor(x0 + (i + (a + 0.5) / kx) * sx))), y = Math.min(H - 1, Math.max(0, Math.floor(y0 + (j + (b + 0.5) / ky) * sy)));
        const q = (y * W + x) * 4; R += d[q]; G += d[q + 1]; B += d[q + 2];
      }
      const n = kx * ky; out[o] = R / n; out[o + 1] = G / n; out[o + 2] = B / n;
    }
    return out;
  }

  // ---------- recogniser ----------
  let net = null;
  function unpack(layers) {
    const bytes = b => { const t = typeof atob === 'function' ? atob(b) : Buffer.from(b, 'base64').toString('binary'), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
    return layers.map(l => { const u = bytes(l.b64); if (!l.scale) return new Float32Array(u.buffer); const q = new Int8Array(u.buffer), f = new Float32Array(q.length); for (let i = 0; i < q.length; i++) f[i] = q[i] * l.scale; return f; });
  }
  function load(model) { net = { ...model, L: unpack(model.layers) }; }
  function dense(x, W, b, relu) { const n = x.length, m = b.length, y = Float32Array.from(b); for (let i = 0; i < n; i++) { const v = x[i]; if (v) for (let j = 0, o = i * m; j < m; j++) y[j] += v * W[o + j]; } if (relu) for (let j = 0; j < m; j++) if (y[j] < 0) y[j] = 0; return y; }
  function infer(p) {
    const x = new Float32Array(p.length); for (let i = 0; i < p.length; i++) x[i] = p[i] / 127.5 - 1;
    const L = net.L, o = dense(dense(dense(x, L[0], L[1], true), L[2], L[3], true), L[4], L[5], false), res = []; let s = 0;
    for (const k of net.heads) { let mx = -Infinity, at = 0, z = 0; for (let i = 0; i < k; i++) if (o[s + i] > mx) { mx = o[s + i]; at = i; } for (let i = 0; i < k; i++) z += Math.exp(o[s + i] - mx); res.push([at, 1 / z]); s += k; }
    const g = net.locks, w = s - g.length, top = res[res.length - 1]; if (top[0] >= 2) { let z = 0, y = 0; for (let i = 0; i < g.length; i++) { const e = Math.exp(o[w + i]); z += e; if (i >= 2) y += e; } top[1] = y / z; } // marmalade and honey work the same here, so doubt between those two is no doubt
    return res;
  }
  // -> {p, lock, conf} using the engine's piece codes
  const KIND = { hole: 255, bomb: 56, F1: 65, F2: 66, F3: 67, F4: 68, F5: 69, swirl: 73, machine: 113, chocolate: 81, ingredient: 121, ribbon: 67, gum: 138, U1: 137, U2: 138, U3: 139, U4: 140, U5: 141, bubbles: 113, jelly: 255, W1: 89, W2: 90, W3: 91, W4: 92 }, COLOR = { r: 1, o: 2, y: 3, g: 4, b: 5, p: 6 };
  function decode(res) { // `kind` also names two pictures that only appear as goals: jelly, and bubbles from a machine
    const [k, c, sp, l] = res, kind = net.kinds[k[0]]; let p = KIND[kind], conf = k[1];
    if (kind === 'candy') { p = sp[0] * 8 + COLOR[net.colors[c[0]]]; conf = Math.min(conf, c[1], sp[1]); }
    const lock = kind === 'hole' ? 0 : Math.min(2, l[0]); if (kind !== 'hole') conf = Math.min(conf, l[1]);
    return { p, lock, conf, kind, sure: [k[1], c[1], sp[1]] };
  }
  // Cells the user corrected are remembered as small pictures and win over the network when they look the same.
  function nearest(p, lessons) { let best = null, bd = 9; for (const e of lessons) { let d = 0; const lim = bd * p.length; for (let i = 0; i < p.length && d < lim; i++) d += Math.abs(p[i] - e.v[i]); d /= p.length; if (d < bd) { bd = d; best = e; } } return best && { p: best.p, lock: best.lock, conf: 1, taught: true }; }
  // Jelly layers, from the colour of the tile's rim behind the candy: pale lavender = 2, dull glass = 1, bare tile = 0.
  // (Checked against level goals: a board of 65 pale squares asks for 130, one of 73 dull squares asks for 73.)
  // Jelly shows only in the rim of a square, around the candy. Count how much of the rim is pale lavender (two layers),
  // dull glass (one layer) or neither.
  function jellyAt(img, g, r, c) {
    const d = img.data; let n = 0, pale = 0, dull = 0;
    for (let k = 0; k < 17; k++) {
      const u = 0.06 + 0.055 * k;
      for (const [fx, fy] of [[u, 0.07], [u, 0.93], [0.07, u], [0.93, u]]) {
        const x = Math.round(g.x + (c + fx) * g.pw), y = Math.round(g.y + (r + fy) * g.ph); if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        const i = (y * img.width + x) * 4, [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); n++;
        if (v > 0.8 && s < 0.36) pale++; else if (h >= 225 && h <= 262 && v > 0.53 && v <= 0.8 && s < 0.4) dull++;
      }
    }
    if (n < 20) return 0;
    return pale / n >= 0.45 ? 2 : (pale + dull) / n >= 0.45 ? 1 : 0;
  }
  const rimVisible = c => !c.lock && c.p < 64 && c.p >> 3 !== 3;
  // Frosting, swirls, locks and wrappers hide the tile. If practically every square we can see has jelly, the hidden ones do too.
  // `under` carries that answer through the level, because by the end most visible jelly is gone.
  function hiddenJelly(cells, under) {
    const seen = cells.filter(c => c.p !== 255 && rimVisible(c)), n = [0, 0, 0]; for (const c of seen) n[c.jelly]++;
    if (seen.length >= 8 && n[1] + n[2] >= 0.85 * seen.length) return under === 2 || n[1] <= 0.15 * n[2] ? 2 : 1; // two layers stay two: only the ones in sight get hit
    return seen.length && n[1] + n[2] === 0 && !cells.some(c => c.p !== 255 && !rimVisible(c)) ? 0 : under || 0;
  }
  // The game counts every layer, in sight or not, so what is missing from sight is under the pieces that hide their square.
  function countedJelly(jelly, hides, count, under) {
    let shown = 0, n = 0; jelly.forEach((j, i) => { if (hides[i]) n++; else shown += j; }); if (n < 4) return null;
    const each = (count - shown) / n; return each < -0.3 || each > 2.5 ? null /* no answer */ : Math.abs(each - under) < 0.65 ? under : Math.max(0, Math.min(2, Math.round(each)));
  }
  const look = v => decode(infer(v)); // what a square's picture says on its own, before any corrections
  const apart = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
  function readCell(img, g, r, c, lessons) { const v = patch(img, g, r, c); return { ...((lessons && lessons.length && nearest(v, lessons)) || decode(infer(v))), v }; }
  // How busy a square's picture is. Gaps in a board are smooth; a piece the network has never seen is not, even when it calls it a gap.
  function busy(v) { let q = 0; for (let j = 2; j < N - 2; j++) for (let i = 2; i < N - 2; i++) for (let c = 0; c < 3; c++) { const k = (j * N + i) * 3 + c; q += Math.abs(v[k] - v[k + 3]) + Math.abs(v[k] - v[k + N * 3]); } return q / ((N - 4) * (N - 4) * 6); }
  // ---- what the frame around the squares says: where candies come in and where dragons leave ----
  const at = (img, g, r, c, u, v) => { const x = Math.round(g.x + (c + u) * g.pw), y = Math.round(g.y + (r + v) * g.ph); if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null; const i = (y * img.width + x) * 4, d = img.data; return [d[i], d[i + 1], d[i + 2]]; };
  // A dome with a teal foot sits in the gap above a square and drops new candies. 0 = none, 1 = candies, 2 = licorice swirls as well (its picture is a black square).
  function domeAt(img, g, r, c) {
    let teal = 0, dark = 0; for (let a = 0; a < 9; a++) { let n = 0; for (let b = 0; b < 11; b++) { const q = at(img, g, r, c, 0.14 + 0.09 * a, 0.62 + 0.05 * b); if (q && q[0] < 85 && q[1] > 88 && q[2] > 105 && q[1] - q[0] > 58 && q[2] - q[1] < 72) n++; } if (n > 1) teal++; }
    if (teal < 6) return 0; let pale = 0; for (let a = 0; a < 9; a++) { const q = at(img, g, r, c, 0.3 + 0.05 * a, 0.86); if (q && Math.min(q[0], q[1], q[2]) > 180) pale++; } if (pale < 5) return 0; // white inside: a gumball machine right below has a teal top, too
    for (let a = 0; a < 5; a++) for (let b = 0; b < 4; b++) { const q = at(img, g, r, c, 0.41 + 0.04 * a, 0.62 + 0.04 * b); if (q && Math.max(q[0], q[1], q[2]) < 125) dark++; } return dark > 11 ? 2 : 1;
  }
  // The glowing ring of a portal at the top edge of a square, white around a black opening: candies above the gap come out here.
  function ringAt(img, g, r, c) {
    let n = 0; for (let a = 0; a < 9; a++) { let white = 0, hit = false; for (let b = 0; b < 16 && !hit; b++) { const q = at(img, g, r, c, 0.3 + 0.05 * a, -0.18 + 0.02 * b); if (!q) continue; const hi = Math.max(q[0], q[1], q[2]), lo = Math.min(q[0], q[1], q[2]); if (lo > 165 && hi - lo < 48) white = b + 1; else if (hi < 118 && white && b - white < 6) hit = true; } if (hit) n++; }
    return n > 4;
  }
  // The pale chevron at the bottom of a square where dragons leave. It fades in and out, so one look can miss it.
  function exitAt(img, g, r, c) {
    let best = -99; const lum = q => q[0] + q[1] + q[2];
    for (let s = -2; s <= 2; s++) for (let t = -3; t <= 3; t++) { let v = 0, n = 0; for (let a = -8; a <= 8; a++) { if (!a) continue; const u = 0.5 + t * 0.02 + a * 0.02, y = 0.975 + s * 0.02 - Math.abs(a) * 0.0125, on = at(img, g, r, c, u, y), up = at(img, g, r, c, u, y - 0.055), dn = at(img, g, r, c, u, y + 0.055); if (!on || !up || !dn) continue; v += Math.max(-60, Math.min(120, Math.min(lum(on) - lum(up), lum(on) - lum(dn)))) / 3; n++; } if (n > 10) best = Math.max(best, v / n); }
    return best >= 22;
  }
  // A conveyor belt is a dark band under the pieces, with a bright arrow tip where one square meets the next.
  // Looks at the joint between a square and its right-hand (or lower) neighbour. 1 = moves right (down), -1 = left (up), 0 = no belt.
  const bright = q => q && q[2] > 150 && q[1] > 120 && q[0] < 165 && q[2] - q[0] > 70 && q[1] > 0.66 * q[2], deep = q => q && q[0] < 48 && q[1] > 48 && q[1] < 118 && q[2] > 72 && q[2] < 158 && q[2] - q[0] > 62 && q[1] < 0.88 * q[2];
  function beltAt(img, g, r, c, down) {
    const look = (u, v) => (down ? at(img, g, r, c, v, u) : at(img, g, r, c, u, v)); let peak = 0, band = 0;
    for (const v of [0.47, 0.5, 0.53]) for (let j = 0; j < 14; j++) { const q = look(0.9 + 0.01 * j, v); if (bright(q)) peak = Math.max(peak, q[1]); }
    if (!peak) return 0;
    // Beside the tip an arrow to the left is already as wide as the joint, and one to the right has ended: there it is as dark as the band.
    const side = lines => { let sum = 0, n = 0; for (const v of lines) for (const u of [0.965, 0.975, 0.985, 0.995]) { const q = look(u, v); if (q && q[2] - q[0] > 45 && q[0] < 130 && q[1] > 0.5 * q[2]) { sum += q[1]; n++; } if (deep(look(u - 0.055, v)) || deep(q)) band++; } return n > 5 ? sum / n : null; };
    const a = side([0.34, 0.37, 0.4]), b = side([0.6, 0.63, 0.66]); if (a === null || b === null || band < 8) return 0; const k = (a + b) / 2 / peak; return k < 0.4 && k > 0.24 ? 1 : k > 0.45 && k < 0.85 ? -1 : 0;
  }
  // Two plain candies leave the corners of their joint free. No band there means no belt.
  const bareAt = (img, g, r, c, down) => { let n = 0; for (const v of [0.38, 0.62]) for (let j = -3; j <= 3; j++) { const u = 1 + 0.014 * j, q = down ? at(img, g, r, c, v, u) : at(img, g, r, c, u, v); if (deep(q)) n++; } return !n; };
  // The glowing ring, seen from the side, where a belt leaves the board or comes in: cyan above and below a dark blue middle, on a square's outer edge.
  function gateAt(img, g, r, c, down, far) {
    const look = (u, v) => { const e = far ? 1 - u : u; return down ? at(img, g, r, c, v, e) : at(img, g, r, c, e, v); }; let ring = 0, mid = 0;
    for (const v of [0.18, 0.22, 0.78, 0.82]) { let n = 0; for (let j = 0; j < 7; j++) { const q = look(-0.07 + 0.02 * j, v); if (q && q[1] > 150 && q[2] > 205 && q[0] < 185 && q[2] - q[0] > 60) n++; } if (n > 1) ring++; }
    for (const v of [0.46, 0.5, 0.54]) { let n = 0; for (let j = 0; j < 8; j++) { const q = look(-0.06 + 0.02 * j, v); if (q && q[0] < 75 && q[1] < 85 && q[2] > 95 && q[2] < 190) n++; } if (n > 1) mid++; }
    return ring > 2 && mid > 1;
  }
  // Adds one look at the board to what is known about its frame. `m` starts as null and lasts as long as the level.
  function frame(img, g, cells, m, dragons) {
    const n = cells.length, C = g.cols; if (!m || m.dome.length !== n) m = { looks: 0, dome: new Uint8Array(n), ring: new Uint8Array(n), exit: new Uint8Array(n), on: [new Uint8Array(n), new Uint8Array(n)] /* belts moving right, down */, back: [new Uint8Array(n), new Uint8Array(n)] /* left, up */, bare: [new Uint8Array(n), new Uint8Array(n)], gate: [0, 1, 2, 3].map(() => new Uint8Array(n)) /* belt ends: left, right, top, bottom */ }; if (++m.looks > 240) { m.looks >>= 1; for (const a of [m.ring, m.exit, ...m.on, ...m.back, ...m.bare, ...m.gate]) for (let i = 0; i < n; i++) a[i] >>= 1; } // keep the shares, fade the past
    const add = (a, i) => { a[i]++; }, open = i => i >= 0 && i < n && cells[i].p !== 255;
    for (let i = 0; i < n; i++) { const r = (i / C) | 0, c = i % C; if (cells[i].dome) { m.dome[i] = Math.max(m.dome[i], cells[i].dome); continue; } if (!open(i)) continue; if (r && !open(i - C) && ringAt(img, g, r, c)) add(m.ring, i); if (dragons && !open(i + C) && exitAt(img, g, r, c)) add(m.exit, i);
      if ((!c || !open(i - 1)) && gateAt(img, g, r, c, 0, false)) add(m.gate[0], i); if ((c === C - 1 || !open(i + 1)) && gateAt(img, g, r, c, 0, true)) add(m.gate[1], i); if (!open(i - C) && gateAt(img, g, r, c, 1, false)) add(m.gate[2], i); if (!open(i + C) && gateAt(img, g, r, c, 1, true)) add(m.gate[3], i);
      for (const d of [0, 1]) { const j = d ? i + C : i + 1; if ((d || c + 1 < C) && open(j)) { const k = beltAt(img, g, r, c, d); if (k) add(k > 0 ? m.on[d] : m.back[d], i); else if (cells[i].p < 8 && cells[j].p < 8 && !cells[i].lock && !cells[j].lock && bareAt(img, g, r, c, d)) add(m.bare[d], i); } } }
    return m;
  }
  // What that means for falling candies and leaving dragons, in the engine's terms. `is` tells which squares belong to the board.
  function flow(m, is, cols) {
    const n = is.length, feed = new Uint8Array(n), exits = new Uint8Array(n), above = new Uint8Array(cols); let odd = false, marked = false; const enough = Math.max(1, 0.03 * m.looks);
    for (let i = 0; i < n; i++) { if (!is[i]) continue; const c = i % cols; if (i >= cols && !is[i - cols]) { feed[i] = m.dome[i - cols] ? (m.dome[i - cols] === 2 ? 3 : 1) : above[c] && m.ring[i] * 4 <= m.looks ? 2 : 0; if (feed[i]) odd = true; } above[c] = 1; if (m.exit[i] > enough) marked = true; }
    if (marked) for (let i = 0; i < n; i++) if (is[i]) { let last = true; for (let j = i + cols; j < n; j += cols) if (is[j]) last = false; exits[i] = m.exit[i] > enough || (last && m.looks < 40 /* too early to say that a mark is missing */) ? 1 : 0; }
    return { feed: odd ? feed : null, exits: marked ? exits : null };
  }
  // The belts: for every square the one its piece moves to after a move, or -1. null = there are none.
  // Wide pieces hide some of the arrows, so a stretch of squares with arrows that agree is one belt, up to where the board ends or the floor shows no band.
  // A stretch that glows at both ends is a belt too; until an arrow shows, it runs against the belt nearest to it.
  function belts(m, is, cols) {
    const n = is.length, rows = n / cols, next = new Array(n).fill(-1); let any = false;
    for (const d of [0, 1]) {
      const len = d ? rows : cols, sure = [], open = [], lay = ({ a, b, e }, way) => { any = true; for (let k = b; k < e; k++) { const q = sq(a, k), t = sq(a, k + 1); if (way > 0) next[q] = t; else next[t] = q; } }, sq = (a, b) => (d ? b * cols + a : a * cols + b);
      for (let a = 0; a < (d ? cols : rows); a++) for (let b = 0; b < len;) {
        if (!is[sq(a, b)]) { b++; continue; } let e = b; const floor = q => m.bare[d][q] > 1 + m.on[d][q] + m.back[d][q]; while (e + 1 < len && is[sq(a, e + 1)] && !floor(sq(a, e))) e++;
        let on = 0, back = 0, spots = 0; for (let k = b; k < e; k++) { const q = sq(a, k); on += m.on[d][q]; back += m.back[d][q]; if (m.on[d][q] + m.back[d][q]) spots++; }
        const glow = 2 * Math.min(m.gate[2 * d][sq(a, b)], m.gate[2 * d + 1][sq(a, e)]) > m.looks, run = { a, b, e };
        if (e > b && on + back > 1 && Math.max(on, back) >= 5 * Math.min(on, back) && (glow || spots > 1)) sure.push({ ...run, way: on > back ? 1 : -1 }); else if (e > b && glow && on + back < 2) open.push(run);
        b = e + 1;
      }
      for (const q of sure) lay(q, q.way);
      for (const near = q => sure.reduce((x, y) => (Math.abs(y.a - q.a) < Math.abs(x.a - q.a) ? y : x)); open.length && sure.length;) { open.sort((x, y) => Math.abs(near(y).a - y.a) - Math.abs(near(x).a - x.a)); const q = open.pop(); q.way = -near(q).way; sure.push(q); lay(q, q.way); }
    }
    return any ? next : null;
  }
  const strange = q => q.p === 255 && !q.taught && q.conf < 0.95 && busy(q.v) > 11 /* art it has learned to ignore, like the gift box, scores higher */;
  function readBoard(img, g, lessons) {
    const cells = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) { const q = readCell(img, g, r, c, lessons); if ((q.p === 255 || (q.conf < 0.8 && q.p !== 113)) && r + 1 < g.rows && (q.dome = domeAt(img, g, r, c))) { q.p = 255; q.lock = 0; q.conf = 1; q.strange = false; } q.jelly = q.p !== 255 && rimVisible(q) ? jellyAt(img, g, r, c) : 0; cells.push(q); }
    const odd = cells.filter(strange); if (odd.length > 2) for (const q of odd) { q.conf = Math.min(q.conf, 0.3); q.strange = true; } // say "not sure" instead of leaving pieces out; one or two are usually decoration
    return cells;
  }
  const looksPlayable = (img, g, r, c, min = 0.75) => { const q = decode(infer(patch(img, g, r, c))); return q.p !== 255 && q.conf > min; };
  const clearlyPlayable = (img, g, r, c) => looksPlayable(img, g, r, c, 0.87); // adding an edge row needs stronger evidence

  // Whole pipeline: for each candidate lattice, grow it over blocker-only rows and trim empty edges,
  // then keep the one whose squares cover the most screen with pieces we recognise.
  function findBoard(img) {
    let best = null, top = 0;
    for (const start of detectGrids(img)) {
      const g = extendGrid(img, start, clearlyPlayable), hit = [];
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) hit.push(looksPlayable(img, g, r, c));
      const W = g.cols, row = r => { let n = 0; for (let c = 0; c < W; c++) n += hit[r * W + c]; return n; }, col = c => { let n = 0; for (let r = 0; r * W < hit.length; r++) n += hit[r * W + c]; return n; };
      let r0 = 0, r1 = g.rows - 1, c0 = 0, c1 = W - 1; while (r0 < r1 && !row(r0)) r0++; while (r1 > r0 && !row(r1)) r1--; while (c0 < c1 && !col(c0)) c0++; while (c1 > c0 && !col(c1)) c1--;
      const n = hit.reduce((a, b) => a + b, 0), cols = c1 - c0 + 1, rows = r1 - r0 + 1, area = n * g.pw * g.ph;
      if (cols < 3 || rows < 3 || n < 12 || area <= top) continue; // anything smaller is scenery or a half-covered board
      top = area; best = { ...g, x: g.x + c0 * g.pw, y: g.y + r0 * g.ph, cols, rows };
    }
    return best && widen(img, best);
  }
  // The game centres its board on the phone. If what was found sits to one side, there are pieces on the other side that weren't recognised.
  function widen(img, g) {
    const across = img.width / g.pw; if (img.width / img.height > 0.62 || across < 8.4 || across > 10.6) return g; // only when the picture is just the phone
    const left = g.x / g.pw, right = across - left - g.cols, n = Math.round(Math.abs(left - right)); if (n < 1 || g.cols + n > 9 || Math.min(left, right) < -0.2) return g;
    const w = { ...g, cols: g.cols + n, x: left > right ? g.x - n * g.pw : g.x }; let seen = 0;
    for (let r = 0; r < w.rows; r++) for (let c = 0; c < n; c++) { const v = patch(img, w, r, left > right ? c : g.cols + c), q = decode(infer(v)); if ((q.p !== 255 && q.conf > 0.6) || busy(v) > 11) seen++; }
    return seen > 2 ? w : g;
  }

  return { hsv, hueClass, shrink, blobs, detectGrids, extendGrid, patch, unpack, load, infer, readBoard, findBoard, jellyAt, rimVisible, domeAt, beltAt, bareAt, gateAt, frame, flow, belts, hiddenJelly, countedJelly, look, apart, busy, N };
})();
if (typeof module !== 'undefined') module.exports = Vision;

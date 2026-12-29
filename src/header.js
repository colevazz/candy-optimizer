// Header: reads the strip at the top of the game, which shows the moves left and a panel with the goals and how many of each remain.
// Works in units of one board square (U pixels after scaling), measured from the middle of the board.
const Header = (() => {
  const V = typeof Vision !== 'undefined' ? Vision : require('./vision.js'), U = 56, HALF = 1.745; // the goal panel is about 3.5 squares wide
  const TILE = [70, 90, 125];

  // Copies part of the picture at U pixels per square.
  function lift(img, pw, x0, y0, w, h) {
    const W = Math.round(w * U), H = Math.round(h * U), o = new Uint8Array(W * H * 3), k = pw / U, d = img.data, n = Math.max(1, Math.min(4, Math.round(k * 1.2)));
    for (let y = 0, q = 0; y < H; y++) for (let x = 0; x < W; x++, q += 3) {
      let r = 0, g = 0, b = 0;
      if (k < 1) { // enlarge smoothly
        const fx = Math.min(img.width - 1.001, Math.max(0, x0 + (x + 0.5) * k - 0.5)), fy = Math.min(img.height - 1.001, Math.max(0, y0 + (y + 0.5) * k - 0.5)), ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = (iy * img.width + ix) * 4, j = i + img.width * 4;
        const m = c => (d[i + c] * (1 - ax) + d[i + 4 + c] * ax) * (1 - ay) + (d[j + c] * (1 - ax) + d[j + 4 + c] * ax) * ay; r = m(0); g = m(1); b = m(2);
      } else { for (let a = 0; a < n; a++) for (let e = 0; e < n; e++) { const i = (Math.min(img.height - 1, Math.max(0, Math.floor(y0 + (y + (a + 0.5) / n) * k))) * img.width + Math.min(img.width - 1, Math.max(0, Math.floor(x0 + (x + (e + 0.5) / n) * k)))) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; } const s = n * n; r /= s; g /= s; b /= s; }
      o[q] = r; o[q + 1] = g; o[q + 2] = b;
    }
    return { d: o, w: W, h: H };
  }

  // The goal panel: a flat, lighter box with straight sides, centred on the phone.
  function findPanel(im, cx) {
    const { d, w, h } = im, sum = new Float64Array((h + 1) * w * 3); // running totals down each column
    for (let y = 0; y < h; y++) for (let i = 0; i < w * 3; i++) sum[(y + 1) * w * 3 + i] = sum[y * w * 3 + i] + d[y * w * 3 + i];
    const T = Math.round(0.85 * U), mean = (x, y, c) => (sum[((y + T) * w + x) * 3 + c] - sum[(y * w + x) * 3 + c]) / T, lum = (x, y) => (mean(x, y, 0) + mean(x, y, 1) + mean(x, y, 2)) / 3;
    const gap = (xa, xb, y) => Math.max(Math.abs(mean(xa, y, 0) - mean(xb, y, 0)), Math.abs(mean(xa, y, 1) - mean(xb, y, 1)), Math.abs(mean(xa, y, 2) - mean(xb, y, 2)));
    const found = [];
    for (let y = 0, best, top; y + T < h; y += 3) { best = null; top = 0; for (let m = Math.round(cx - 0.45 * U); m <= cx + 0.45 * U; m += 2) for (let half = Math.round((HALF - 0.17) * U); half <= (HALF + 0.17) * U; half++) {
      const l = m - half, r = m + half; if (l < 6 || r + 6 >= w) continue;
      const e = Math.min(gap(l - 3, l + 3, y), gap(r - 3, r + 3, y)); if (e < 20 || e < top) continue;
      if (gap(l + 5, r - 5, y) > 24 || gap(l + 5, l + 12, y) > 14 || gap(r - 5, r - 12, y) > 14 || lum(l + 5, y) < lum(l - 5, y) + 6) continue;
      top = e; best = { l, r, y, e };
    } if (best) found.push(best); }
    found.sort((a, b) => b.e - a.e); for (const f of found.slice(0, 12)) { const p = outline(im, f, T); if (p) return p; } return null;
  }
  function outline({ d, w, h }, best, T) {
    // follow the inside colour up and down to the panel's own edges
    const at = (x, y) => { const i = (y * w + x) * 3; return [d[i], d[i + 1], d[i + 2]]; }, xs = [best.l + 9, best.l + 13, best.r - 13, best.r - 9], ref = xs.map(x => at(x, Math.min(h - 1, best.y + (T >> 1)))), same = y => xs.filter((x, k) => { const p = at(x, y); return Math.max(...p.map((v, c) => Math.abs(v - ref[k][c]))) < 30; }).length >= 3;
    let t = best.y + (T >> 1), b = t; while (t > 0 && same(t - 1)) t--; while (b < h - 1 && same(b + 1)) b++;
    const H = (b - t) / U; return H > 0.95 && H < 1.75 ? { l: best.l, r: best.r, t, b, bg: ref[0].map((_, c) => (ref[0][c] + ref[3][c]) / 2), edge: best.e } : null;
  }

  // Connected blobs of pixels that pass `on`, inside a box.
  function blobs(im, x0, y0, x1, y1, on) {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(im.w, Math.round(x1)); y1 = Math.min(im.h, Math.round(y1)); const W = x1 - x0, H = y1 - y0; if (W < 3 || H < 3) return [];
    const m = new Uint8Array(W * H), out = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((y + y0) * im.w + x + x0) * 3; m[y * W + x] = on(im.d[i], im.d[i + 1], im.d[i + 2]) ? 1 : 0; }
    for (let s = 0; s < m.length; s++) if (m[s] === 1) {
      const q = [s]; m[s] = 2; let a = W, b = 0, c = H, e = 0; for (let k = 0; k < q.length; k++) { const i = q[k], x = i % W, y = (i / W) | 0; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > e) e = y; if (x && m[i - 1] === 1) { m[i - 1] = 2; q.push(i - 1); } if (x < W - 1 && m[i + 1] === 1) { m[i + 1] = 2; q.push(i + 1); } if (y && m[i - W] === 1) { m[i - W] = 2; q.push(i - W); } if (y < H - 1 && m[i + W] === 1) { m[i + W] = 2; q.push(i + W); } }
      out.push({ x: a + x0, y: c + y0, w: b - a + 1, h: e - c + 1, n: q.length, cut: !a || !c || b === W - 1 || e === H - 1, px: q, W, x0, y0 });
    }
    return out.sort((p, q) => p.x - q.x);
  }
  const DW = 10, DH = 14;
  // A digit as a small grey picture: its share of filled pixels, stretched to a fixed size, plus how wide it was.
  function shape(b) {
    const v = new Float32Array(DW * DH + 1), on = new Set(b.px), K = 3;
    for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) { let n = 0; for (let a = 0; a < K; a++) for (let c = 0; c < K; c++) { const x = b.x - b.x0 + Math.floor((i + (c + 0.5) / K) / DW * b.w), y = b.y - b.y0 + Math.floor((j + (a + 0.5) / K) / DH * b.h); if (on.has(y * b.W + x)) n++; } v[j * DW + i] = n / (K * K); }
    v[DW * DH] = b.w / b.h; return v;
  }
  let net = null;
  function load(model) { net = { L: V.unpack(model.digits.layers) }; }
  function digit(b) {
    const x = shape(b), L = net.L, lay = (x, W, B, relu) => { const y = Float32Array.from(B), m = y.length; for (let i = 0; i < x.length; i++) if (x[i]) for (let j = 0; j < m; j++) y[j] += x[i] * W[i * m + j]; if (relu) for (let j = 0; j < m; j++) if (y[j] < 0) y[j] = 0; return y; };
    const o = lay(lay(x, L[0], L[1], true), L[2], L[3]); let at = 0, z = 0; for (let i = 1; i < o.length; i++) if (o[i] > o[at]) at = i; for (const q of o) z += Math.exp(q - o[at]); return [at, 1 / z];
  }
  const number = bs => { if (!bs.length || bs.length > 3) return null; let n = 0; for (const b of bs) { const [k, c] = digit(b); if (c < 0.7 || k > 9) return null; n = n * 10 + k; } return bs.length > 1 && n < 10 ** (bs.length - 1) ? null : n; };

  const moveDigits = (im, p) => blobs(im, p.l - 2.45 * U, p.t - 0.03 * U, p.l - 0.3 * U, p.t + 1.1 * U, (r, g, b) => Math.min(r, g, b) > 172).filter(b => !b.cut && b.h > 0.38 * U && b.h < 0.8 * U && b.w < 0.62 * U && b.n > 0.02 * U * U);
  // Small digits can touch: cut a blob that is too wide for one digit where it's thinnest.
  function split(b) {
    const k = b.w / b.h > 0.98 ? Math.max(2, Math.round(b.w / b.h / 0.72)) : 1; if (k < 2) return [b]; const col = new Uint16Array(b.w), ox = b.x - b.x0; for (const i of b.px) col[i % b.W - ox]++;
    const cuts = [0]; for (let j = 1; j < k; j++) { const at = j * b.w / k, d = b.w / k * 0.32; let best = Math.round(at); for (let x = Math.ceil(at - d); x <= at + d; x++) if (col[x] < col[best]) best = x; cuts.push(best); } cuts.push(b.w);
    return cuts.slice(1).map((e, j) => { const px = b.px.filter(i => { const x = i % b.W - ox; return x >= cuts[j] && x < e; }); let x0 = b.W, x1 = 0, y0 = 1e9, y1 = 0; for (const i of px) { const x = i % b.W, y = (i / b.W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { ...b, px, x: x0 + b.x0, y: y0 + b.y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n: px.length }; });
  }
  const navy = (r, g, b) => r < 100 && b - r > 34 && g < 128 && b < 180;
  // At small sizes a thin stroke can break and leave one digit in two pieces, one above the other: put those back together.
  function mend(bs) {
    const out = []; for (const b of bs.filter(b => b.n > 4)) {
      const a = out.find(a => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) >= 0.55 * Math.min(a.w, b.w) && Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) < 0.36 * U && Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x) < 0.3 * U);
      if (!a) { out.push({ ...b }); continue; }
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); a.w = Math.max(a.x + a.w, b.x + b.w) - x; a.h = Math.max(a.y + a.h, b.y + b.h) - y; a.x = x; a.y = y; a.n += b.n; a.px = [...a.px, ...b.px]; a.cut = a.cut || b.cut;
    }
    return out.sort((p, q) => p.x - q.x);
  }
  const soft = (r, g, b) => r < 130 && b - r > 26 && g < 158 && b < 205; // thin digits in a small window fade into their white rim
  const countDigits = (im, x0, x1, p, on = navy) => {
    const line = b => (b.h < 3 && b.w > 5) || (b.h < 4 && b.w > 13) || (b.w < 3 && b.h > 5); // the rim of the goal's own picture, not a stroke of a digit
    const all = mend(blobs(im, x0, p.t + 0.55 * U, x1, p.b, on).filter(b => !line(b))), good = b => b.h > 0.17 * U && b.h < 0.42 * U && b.w < 0.85 * U && b.n > 0.007 * U * U, ds = all.filter(good);
    if (ds.length && all.some(b => !good(b) && b.n > 0.004 * U * U && b.h < 0.42 * U && b.y < ds[0].y + ds[0].h && b.y + b.h > ds[0].y && Math.min(Math.abs(b.x - ds.at(-1).x - ds.at(-1).w), Math.abs(b.x + b.w - ds[0].x), ...ds.map(d => Math.abs(b.x - d.x))) < 0.2 * U)) return []; // a digit is in pieces: no count is better than a wrong one
    return ds.flatMap(split);
  };

  // A finished goal shows a green tick where its count was.
  const ticked = (im, x0, x1, p) => blobs(im, x0 + 0.3 * (x1 - x0), p.t + 0.5 * U, x1 + 0.12 * U, p.b + 0.04 * U, (r, g, b) => g > 105 && g - r > 55 && g - b > 55).some(b => b.w > 0.24 * U && b.w < 0.5 * U && b.h > 0.2 * U && b.h < 0.45 * U && b.n < 0.62 * b.w * b.h);

  // One goal's picture as a board-sized 14x14 square: panel colour swapped for a board tile, and the count (bottom right) replaced by the mirrored left side.
  function icon(im, p, cx, side, tile = TILE) {
    const N = V.N, v = new Float32Array(N * N * 3), cy = p.t + 0.62 * U, s = side * U / N, K = 3;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let e = 0; e < K; e++) for (let f = 0; f < K; f++) { const x = Math.floor(cx + (i + (f + 0.5) / K - N / 2) * s), y = Math.floor(cy + (j + (e + 0.5) / K - N / 2) * s), q = (Math.min(im.h - 1, Math.max(0, y)) * im.w + Math.min(im.w - 1, Math.max(0, x))) * 3, c = [im.d[q], im.d[q + 1], im.d[q + 2]], far = Math.max(...c.map((t, k) => Math.abs(t - p.bg[k]))), m = y >= p.b ? 0 : Math.min(1, Math.max(0, (far - 12) / 22)); r += c[0] * m + tile[0] * (1 - m); g += c[1] * m + tile[1] * (1 - m); b += c[2] * m + tile[2] * (1 - m); a++; }
      const o = (j * N + i) * 3; v[o] = r / a; v[o + 1] = g / a; v[o + 2] = b / a;
    }
    for (let j = 8; j < N; j++) for (let i = 7; i < N; i++) for (let c = 0; c < 3; c++) v[(j * N + i) * 3 + c] = v[(j * N + N - 1 - i) * 3 + c];
    return v;
  }
  function icons(im, p) { // columns of the panel that aren't background, grouped
    const y0 = p.t + Math.round(0.14 * U), y1 = p.b - Math.round(0.1 * U), out = []; let run = null;
    for (let x = p.l + Math.round(0.14 * U); x <= p.r - Math.round(0.14 * U); x++) {
      let n = 0; for (let y = y0; y < y1; y++) { const i = (y * im.w + x) * 3; if (Math.max(Math.abs(im.d[i] - p.bg[0]), Math.abs(im.d[i + 1] - p.bg[1]), Math.abs(im.d[i + 2] - p.bg[2])) > 26) n++; }
      if (n > 0.06 * U) { if (run && x - run[1] <= 0.05 * U) run[1] = x; else out.push(run = [x, x]); }
    }
    return out.filter(r => r[1] - r[0] > 0.35 * U);
  }

  // How different two goal pictures are, leaving out the corner where the count is drawn (it changes as you play).
  function differ(a, b) { const N = V.N; let d = 0, n = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (j < 8 || i < 4) for (let c = 0; c < 3; c++) { const k = (j * N + i) * 3 + c; d += Math.abs(a[k] - b[k]); n++; } return d / n; }
  // Which setting a goal's picture stands for. `known` holds pictures the player has named before.
  function goalOf(v, known = []) {
    let near = null, d = 18; for (const k of known) { const q = differ(v, k.v); if (q < d) { d = q; near = k; } } if (near) return { goal: near.goal, color: near.color || 0, named: true };
    const q = V.look(v), k = q.kind;
    if (k === 'jelly' || k === 'hole') { const [r, g, b] = [0, 1, 2].map(c => { let t = 0; for (let i = c; i < v.length; i += 3) t += v[i]; return t / (v.length / 3); }); if (b > 194 && b - r > 65 && g - r > 6 && g - r < 30) return { goal: 'jelly', color: 0, balls: false }; } // see-through, so it is easily taken for an empty square; its pale blue is its own
    if (q.sure[0] < 0.6 || k === 'hole') return { goal: null, color: 0 };
    if (k === 'candy') return { goal: null, color: q.sure[1] > 0.6 && (q.p < 8 || q.sure[2] < 0.8) ? q.p & 7 : 0 }; // plain candies are a colour to collect; specials have no setting
    return { goal: { swirl: 'swirl', chocolate: 'choc', ingredient: 'ingredient', jelly: 'jelly' }[k] || (k === 'bomb' ? null : 'blocker'), color: 0, balls: k === 'bubbles' };
  }

  // A new kind of goal can share a candy's colour. Is this one drawn like that candy on the board? (How far off the closest one is; null when none is in sight.)
  function likeness(im, p, cx, cells, color) {
    const same = cells.filter(q => q.p === color && !q.lock).slice(0, 12), N = V.N; let best = null;
    for (const q of same) { const tile = [0, 1, 2].map(c => [0, N - 1, N * (N - 1), N * N - 1].map(i => q.v[i * 3 + c]).sort((a, b) => a - b).slice(1, 3).reduce((a, b) => a + b) / 2); for (const side of [0.92, 1.05, 1.2, 1.35]) { const d = V.apart(icon(im, p, cx, side, tile), q.v); if (best === null || d < best) best = d; } }
    return best;
  }

  // -> {moves, goals: [{v, count}], at} or null when the strip can't be seen
  function read(img, g, near) {
    const cx = g.x + g.cols * g.pw / 2, up = near ? near.up : Math.min(9, g.y / g.pw), tall = near ? 2 : up; if (up < 1.5) return null;
    const im = lift(img, g.pw, cx - 4.7 * g.pw, g.y - up * g.pw, 6.9, tall), p = findPanel(im, 4.7 * U); if (!p) return null;
    const runs = icons(im, p), mid = (p.l + p.r) / 2, n = runs.length, off = n === 1 ? [0] : n === 2 ? [-0.61, 0.61] : n === 3 ? [-1.09, 0, 1.09] : runs.map(r => (r[0] - mid) / U + 0.4);
    const tidy = runs.every((r, k) => Math.abs((r[0] + r[1]) / 2 - mid - off[k] * U) < 0.22 * U && r[1] - r[0] < 1.12 * U); // icons sit at fixed places: when one is hidden by something flying past, the rest don't line up
    return { im, panel: p, tidy, moves: number(moveDigits(im, p)), goals: runs.map((r, k) => ({ cx: mid + off[k] * U, box: [Math.max(0, Math.round((r[0] + r[1]) / 2 - 0.5 * U)), p.t + Math.round(0.08 * U), U], v: icon(im, p, mid + off[k] * U, 0.92), count: number(countDigits(im, r[0] - 2, r[1] + 3, p)) ?? number(countDigits(im, r[0] - 2, r[1] + 3, p, soft)) ?? (ticked(im, r[0], r[1], p) ? 0 : null) })), up: up - p.t / U + 0.35 };
  }
  // The bar of power-ups at the bottom of the phone: five round blue buttons in fixed places, always in the same order. A pale badge shows how many the player has; a green plus means none.
  const SLOTS = [-2.19, -0.76, 0.66, 2.09, 3.52], POWER = ['switch', 'ufo', 'hammer', 'party', 'brush'];
  function bar(img, g) { // -> [{use, count}] with count 0 for none and null when there are some but the number can't be read; null when the bar isn't in sight
    const cx = g.x + g.cols * g.pw / 2, top = g.y + g.rows * g.ph, tall = Math.min(9, (img.height - top) / g.pw); if (tall < 1.4) return null;
    const im = lift(img, g.pw, cx - 4.8 * g.pw, top, 9.6, tall), px = (x, y) => { const i = (Math.min(im.h - 1, Math.max(0, Math.round(y))) * im.w + Math.min(im.w - 1, Math.max(0, Math.round(x)))) * 3; return [im.d[i], im.d[i + 1], im.d[i + 2]]; };
    const blue = q => q[2] > 150 && q[0] < 120 && q[1] > 105 && q[2] - q[0] > 85 && q[1] - q[0] > 45, rim = []; for (let k = 0; k < 12; k++) { const t = (95 + k * 20) * Math.PI / 180; rim.push([Math.cos(t), Math.sin(t)]); } // the badge covers the lower right
    let best = null;
    for (let y = 0.6 * U; y < im.h - 0.45 * U; y += 2) for (let dx = -0.3 * U; dx <= 0.3 * U; dx += 3) {
      let all = 0, low = 1; for (const o of SLOTS) { const x = (4.8 + o) * U + dx; let n = 0; for (const [a, b] of rim) if (blue(px(x + a * 0.52 * U, y + b * 0.52 * U)) && !blue(px(x + a * 0.76 * U, y + b * 0.76 * U))) n++; const q = n / rim.length; all += q; if (q < low) low = q; if (low < 0.5) break; }
      if (low >= 0.5 && (!best || all > best.all)) best = { all, x: dx, y };
    }
    if (!best || best.all < 3.4) return null;
    return SLOTS.map((o, k) => {
      const x = (4.8 + o) * U + best.x + 0.49 * U, y = best.y + 0.43 * U; let green = 0, pale = 0, n = 0; for (let a = -9; a <= 9; a += 2) for (let b = -9; b <= 9; b += 2) if (a * a + b * b < 90) { const [r, h, l] = px(x + a, y + b); n++; if (h > r + 50 && h > l + 30) green++; else if (r > 205 && h > 195 && l > 165) pale++; }
      if (green > 0.35 * n) return { use: POWER[k], count: 0 }; if (pale < 0.25 * n) return { use: POWER[k], count: undefined };
      const ds = blobs(im, x - 0.24 * U, y - 0.2 * U, x + 0.24 * U, y + 0.2 * U, (r, h, l) => r < 175 && h < 130 && l < 120).filter(b => !b.cut && b.h > 0.14 * U && b.h < 0.36 * U && b.n > 8);
      return { use: POWER[k], count: ds.length ? number(ds) : null };
    });
  }
  return { U, DW, DH, blobs, split, navy, lift, findPanel, moveDigits, countDigits, icons, icon, shape, digit, load, goalOf, differ, likeness, read, bar };
})();
if (typeof module !== 'undefined') module.exports = Header;

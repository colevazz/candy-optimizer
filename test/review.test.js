const test = require('node:test'), assert = require('node:assert'), E = require('../src/engine.js'), R = require('../src/review.js');
const snap = s => ({ at: '', rows: s.rows, cols: s.cols, p: [...s.p], lock: [...s.lock], jelly: [...s.jelly], target: [...s.target] });
const deal = (seed, rows = 9, cols = 9, k = 5) => { const r = E.rngFrom(seed), s = E.makeState(rows, cols); for (let i = 0; i < s.p.length; i++) do s.p[i] = 1 + (r() * k | 0); while (E.hasMatch(s)); return s; };
const after = (s, m, fish, seed = 5) => { const r = E.rngFrom(seed), t = E.clone(s); E.play(t, m, E.options(s, { fishFromSquare: fish }), r, () => 1 + (r() * 5 | 0)); return t; };

test('finds the move that was played', () => {
  let right = 0, wrong = 0, n = 0;
  for (let g = 0; g < 12; g++) { const s = deal(g + 1), L = E.legalMoves(s, E.options(s)); for (const m of L) { n++; const q = R.identify(snap(s), snap(after(s, m, true, g + 9))); if (!q) continue; if ((q.a === m.a && q.b === m.b) || (q.a === m.b && q.b === m.a)) right++; else wrong++; } }
  assert.ok(right > 0.7 * n, `${right}/${n}`); assert.ok(wrong < 0.06 * n, `${wrong}/${n} wrong`);
});
test('a hint settles near ties, and seldom claims a move that was not played', () => {
  let yes = 0, n = 0, lie = 0;
  for (let g = 0; g < 10; g++) { const s = deal(g + 1), L = E.legalMoves(s, E.options(s)); L.forEach((m, k) => { const b = snap(after(s, m, true, g + 9)), hint = L[(k + 5) % L.length], q = R.identify(snap(s), b, m), w = R.identify(snap(s), b, hint); n++; yes += !!q && q.a === m.a && q.b === m.b; lie += !!w && w.a === hint.a && w.b === hint.b && hint !== m; }); }
  assert.ok(yes > 0.8 * n, `${yes}/${n}`); assert.ok(lie < 0.08 * n, `${lie}/${n} wrong`);
});
test('says nothing when two different boards share no move', () => assert.equal(R.identify(snap(deal(1)), snap(deal(2))), null));
test('learns over a game whether squares make a fish', () => {
  const tally = { right: 0, wrong: 0, open: 0 };
  for (const fish of [true, false]) for (let g = 1; g <= 14; g++) {
    const r = E.rngFrom(g * 31), o = E.options(deal(g), { fishFromSquare: fish }); let s = deal(g), prev = null, yes = 0, no = 0;
    for (let k = 0; k < 25; k++) { const t = snap(s), q = R.follow(prev, t); prev = t; yes += q.fish > 0; no += q.fish < 0; const L = E.legalMoves(s, o); if (!L.length) break; s = after(s, L[r() * L.length | 0], fish, g * 100 + k); }
    const v = R.fishRule(yes, no); tally[v === null ? 'open' : v === fish ? 'right' : 'wrong']++;
  }
  assert.equal(tally.wrong, 0, JSON.stringify(tally)); assert.ok(tally.right >= 9, JSON.stringify(tally));
});
test('tells the same turn, the next turn and a new level apart', () => {
  const s = deal(3), t = after(s, E.legalMoves(s, E.options(s))[0], true), step = (a, b, away) => R.follow(a && snap(a), snap(b), away).step;
  assert.equal(step(null, s), 'new'); assert.equal(step(s, s), 'same'); assert.equal(step(s, t), 'next'); assert.equal(step(t, t, true), 'same', 'a popup does not end the level');
  assert.equal(step(t, deal(77), true), 'new', 'new board after being away'); assert.equal(step(t, deal(78, 7, 8)), 'new', 'different size');
});
test('a corrected square is still the same turn', () => { const s = deal(4), t = E.clone(s); t.p[0] = E.T.FROST + 1; assert.equal(R.follow(snap(s), snap(t)).step, 'same'); });
test('a jump in moves left starts a new level', () => {
  const s = snap(deal(4)), m = n => ({ ...s, movesLeft: n }); assert.equal(R.follow(m(2), m(7)).step, 'same'); assert.equal(R.follow(m(7), m(23)).step, 'new');
  const u = { ...m(6), p: [...s.p] }; u.p[0] = u.p[0] % 5 + 1; assert.equal(R.follow(m(7), u).step, 'next', 'the game counted a move'); assert.equal(R.follow(m(7), m(6)).step, 'same', 'the counter can change before the board does');
});
test('nothing is stored or sent, and only the recorder takes pictures', () => {
  const fs = require('node:fs'), read = f => fs.readFileSync(__dirname + '/../src/' + f, 'utf8'), rest = ['app.js', 'review.js', 'vision.js', 'header.js', 'engine.js', 'index.html'].map(read).join('\n'), all = rest + read('recorder.js');
  for (const w of ['setItem', 'indexedDB', 'sessionStorage', 'document.cookie', 'caches.', 'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'MediaRecorder']) assert.ok(!all.includes(w), w);
  assert.ok(!/toDataURL|toBlob/.test(rest));
});

test('a present that changes its picture does not start a new level while the counter ticks on', () => {
  const s = snap(deal(4)), box = (v, m) => { const u = { ...s, p: [...s.p], movesLeft: m }; for (const r of [1, 2, 3]) for (const c of [0, 1]) u.p[r * s.cols + c] = v; return u; };
  assert.equal(R.follow(box(E.HOLE, 19), box(3, 18)).step, 'next'); assert.equal(R.follow(box(E.HOLE, 19), box(3, 18), true).step, 'new', 'out of sight in between'); assert.equal(R.follow(box(E.HOLE, 3), box(3, 25)).step, 'new');
});
test('a level that moves on to its next screen stays one level', () => {
  const s = snap(deal(4)), next = { ...E.makeState(3, 5), movesLeft: 15 }; next.p.fill(1); const t = { ...s, movesLeft: 15 };
  assert.equal(R.follow(t, next).step, 'next'); assert.equal(R.follow(t, { ...next, movesLeft: 14 }).step, 'next'); assert.equal(R.follow(t, next, true).step, 'new'); assert.equal(R.follow(t, { ...next, movesLeft: 24 }).step, 'new');
});
test('extra moves bought after running out carry the same level on', () => {
  const s = E.makeState(3, 4); s.p.fill(1); s.p[0] = E.T.FROST + 3; s.p[5] = E.T.FROST + 1; const a = { ...snap(s), movesLeft: 1 }, left = { ...a, p: [...a.p], movesLeft: 50 }; left.p[5] = 2;
  assert.equal(R.follow(a, left, true).step, 'next'); const again = { ...a, p: [...a.p], movesLeft: 19 }; again.p[3] = E.T.FROST + 2; assert.equal(R.follow(a, again, true).step, 'new', 'a new try has everything back');
  assert.equal(R.follow({ ...a, movesLeft: 9 }, { ...left, movesLeft: 25 }, true).step, 'new', 'moves are only bought at the end');
});
test('a long cascade that hides the board does not split the level', () => {
  const s = E.makeState(4, 5); s.p.forEach((_, i) => { s.p[i] = 1 + i % 5; }); s.p[0] = s.p[1] = s.p[2] = E.T.FROST + 2; const a = { ...snap(s), movesLeft: 7 }, t = { ...a, movesLeft: 6, p: a.p.map((p, i) => (i < 1 ? E.T.FROST + 1 : 1 + (i * 3 + 2) % 5)) };
  assert.equal(R.follow(a, t, true).step, 'next'); const other = { ...t, p: [...t.p] }; other.p[9] = E.T.FROST + 3; assert.equal(R.follow(a, other, true).step, 'new', 'another level with other frosting');
});
test('jelly nobody can see follows from the game’s own count', () => {
  const V = require('../src/vision.js'), jelly = [2, 2, 1, 0, 0, 0, 0, 0], hides = [0, 0, 0, 1, 1, 1, 1, 1].map(Boolean);
  assert.equal(V.countedJelly(jelly, hides, 15, 1), 2); assert.equal(V.countedJelly(jelly, hides, 10, 2), 1); assert.equal(V.countedJelly(jelly, hides, 13, 2), 2, 'a counter that lags a little changes nothing'); assert.equal(V.countedJelly(jelly, hides, 90, 2), null, 'a misread count is ignored'); assert.equal(V.countedJelly([...Array(14).fill(2), ...Array(67).fill(0)], Array.from({ length: 81 }, (_, i) => i > 13), 95, 2), 1, 'double in sight, single under the rest (level 357)');
});
// A board drawn with plain colours: `paint` fills part of a square.
const drawn = () => { const g = { x: 10, y: 10, pw: 40, ph: 44, rows: 5, cols: 3 }, w = 140, h = 240, img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(90) }; return { g, img, paint: (r, c, u0, v0, u1, v1, [a, b, d]) => { for (let y = Math.round(g.y + (r + v0) * g.ph); y < g.y + (r + v1) * g.ph; y++) for (let x = Math.round(g.x + (c + u0) * g.pw); x < g.x + (c + u1) * g.pw; x++) { const i = (y * w + x) * 4; img.data[i] = a; img.data[i + 1] = b; img.data[i + 2] = d; } } }; };
test('the frame tells domes, swirl domes, portals and plain gaps apart', () => {
  const V = require('../src/vision.js'), { g, img, paint } = drawn(), cells = Array.from({ length: 15 }, (_, i) => ({ p: [4, 6, 7, 8].includes(i) ? 255 : 1 }));
  for (const c of [0, 1]) { paint(2, c, 0, 0.92, 1, 1.1, [20, 150, 180]); paint(2, c, 0.1, 0.3, 0.9, 0.92, [240, 240, 250]); } paint(2, 1, 0.35, 0.55, 0.65, 0.8, [40, 40, 45]); paint(3, 2, 0.1, -0.1, 0.9, -0.03, [250, 250, 255]); paint(3, 2, 0.1, -0.03, 0.9, 0.06, [40, 30, 50]);
  assert.equal(V.domeAt(img, g, 2, 0), 1); assert.equal(V.domeAt(img, g, 2, 1), 2); assert.equal(V.domeAt(img, g, 2, 2), 0); cells[6].dome = 1; cells[7].dome = 2;
  const m = V.frame(img, g, cells, null, false), w = V.flow(m, cells.map(q => +(q.p !== 255)), 3); assert.deepEqual([w.feed[9], w.feed[10], w.feed[11]], [1, 3, 0]); assert.equal(w.exits, null);
  m.ring.fill(0); assert.equal(V.flow(m, cells.map(q => +(q.p !== 255)), 3).feed[11], 2, 'no ring: nothing comes through');
});
test('exit marks count once they have been seen twice', () => {
  const V = require('../src/vision.js'), m = { looks: 50, dome: new Uint8Array(6), ring: new Uint8Array(6), exit: Uint8Array.from([0, 0, 0, 1, 5, 0]) }, is = [1, 1, 1, 1, 1, 1];
  assert.deepEqual([...V.flow(m, is, 3).exits], [0, 0, 0, 0, 1, 0]); assert.deepEqual([...V.flow({ ...m, looks: 3 }, is, 3).exits], [0, 0, 0, 1, 1, 1], 'too early to rule one out'); m.exit.fill(0); assert.equal(V.flow(m, is, 3).exits, null);
});
test('belts are read off their arrows and glowing ends, and stay unseen where there are none', () => {
  const V = require('../src/vision.js'), { g, img, paint } = drawn(), cells = Array.from({ length: 15 }, () => ({ p: 73 })), band = [10, 78, 116], tip = [110, 220, 250];
  const glow = r => { for (const [a, b] of [[-0.1, 0.06], [2.94, 3.1]]) { paint(r, 0, a, 0.1, b, 0.35, [120, 215, 245]); paint(r, 0, a, 0.35, b, 0.65, [45, 50, 135]); paint(r, 0, a, 0.65, b, 0.9, [120, 215, 245]); } };
  assert.equal(V.belts(V.frame(img, g, cells, null, false), cells.map(() => 1), 3), null);
  paint(1, 0, 0, 0.25, 3, 0.75, band); paint(3, 0, 0, 0.25, 3, 0.75, band); // row 2: arrows to the right; row 4: only its glowing ends show
  for (const c of [0, 1]) paint(1, c, 0.9, 0.43, 0.98, 0.57, tip); glow(1); glow(3);
  let m = null; for (let k = 0; k < 3; k++) m = V.frame(img, g, cells, m, false); const next = V.belts(m, cells.map(() => 1), 3);
  assert.deepEqual(next, [-1, -1, -1, 4, 5, -1, -1, -1, -1, -1, 9, 10, -1, -1, -1]);
  assert.deepEqual([...R.join(next)].slice(3, 12), [4, 5, 11, -1, -1, -1, 3, 9, 10]);
});
test('a played move shows which belt feeds which', () => {
  const next = new Array(24).fill(-1); for (const r of [0, 2, 3]) for (let c = 0; c < 5; c++) next[r * 6 + c] = r * 6 + c + 1; // three belts to the right; really each one feeds itself
  assert.equal(R.join(next)[5], 12); const real = Int16Array.from(next); real[5] = 0; real[17] = 12; real[23] = 18; let seen = {};
  for (let k = 0; k < 40; k++) { const s = E.makeState(4, 6), r = E.rngFrom(900 + k); do for (let i = 0; i < 24; i++) s.p[i] = 1 + (r() * 6 | 0); while (E.hasMatch(s)); s.belt = real; const o = E.options(s, {}), m = E.legalMoves(s, o)[0]; if (!m) continue; const t = E.clone(s); E.play(t, m, o, r, () => 1 + (r() * 6 | 0)); const f = (q, n) => ({ rows: 4, cols: 6, p: q.p, lock: q.lock, jelly: q.jelly, target: q.target, movesLeft: n }); seen = R.watchBelts(next, seen, f(s, 10), f(t, 9)); }
  const full = R.join(next, seen); assert.deepEqual([full[5], full[17], full[23]], [0, 12, 18]);
});
test('the last board, with no moves left, still belongs to the level that just ended', () => {
  const a = { ...snap(deal(3)), movesLeft: 3 }, b = { ...snap(deal(8)), movesLeft: 0 }; assert.equal(R.follow(a, b).step, 'next'); assert.equal(R.follow(a, b, true).step, 'next');
  assert.equal(R.follow({ ...a, movesLeft: 0 }, b, true).step, 'next', 'and a second look at it'); assert.equal(R.follow(a, { ...b, movesLeft: 24 }).step, 'new'); assert.equal(R.follow({ ...a, movesLeft: 0 }, { ...b, movesLeft: 24 }).step, 'new', 'the next try'); assert.equal(R.follow({ ...a, movesLeft: 20 }, b, true).step, 'new');
});
test('the bar of power-ups shows which ones the player has', () => {
  const H = require('../src/header.js'), V = require('../src/vision.js'), M = require('../src/model.js'); V.load(M); H.load(M);
  const w = 580, h = 1100, pw = 60, img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(225) }, disc = (cx, cy, r, [a, b, c]) => { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { const i = (y * w + x) * 4; img.data[i] = a; img.data[i + 1] = b; img.data[i + 2] = c; } };
  const g = { x: 20, y: 200, pw, ph: 64, rows: 9, cols: 9 }, cy = 980; assert.equal(H.bar(img, g), null);
  [-2.19, -0.76, 0.66, 2.09, 3.52].forEach((o, k) => { const cx = 290 + o * pw; disc(cx, cy, 0.62 * pw, [30, 180, 225]); disc(cx, cy, 0.35 * pw, [235, 80, 140]); disc(cx + 0.49 * pw, cy + 0.43 * pw, 0.24 * pw, k % 2 ? [60, 185, 50] : [255, 248, 228]); });
  assert.deepEqual(H.bar(img, g), ['switch', 'ufo', 'hammer', 'party', 'brush'].map((use, k) => ({ use, count: k % 2 ? 0 : null })));
});

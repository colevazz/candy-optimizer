const test = require('node:test'), assert = require('node:assert/strict'), E = require('../src/engine.js');
const opt = E.options(E.parse('r o y g'), {}), U = () => E.UNKNOWN;
const go = (txt, a, b, o = {}) => { const s = E.parse(txt), i = ([r, c]) => r * s.cols + c, ctx = E.play(s, { a: i(a), b: i(b) }, { ...opt, ...o }, E.rngFrom(1), U); return { s, ctx, t: E.show(s).split('\n').map(l => l.trim().split(/\s+/)) }; };
const made = x => x.ctx.made.map(m => E.pieceName(m.piece).replace(' candy', '') + (E.specOf(m.piece) === 1 ? '-row' : E.specOf(m.piece) === 2 ? '-col' : ''));

test('three in a row clears and leaves nothing special', () => { const x = go('r r o\no y r\ny g b', [0, 2], [1, 2]); assert.deepEqual(made(x), []); assert.equal(x.ctx.info.candies, 3); });
test('four in a row (vertical swipe) makes a column-striped candy at the swiped cell', () => { const x = go('r r o r\no y r g', [1, 2], [0, 2]); assert.deepEqual(made(x), ['red striped-col']); assert.equal(x.t[0][2], 'rv'); });
test('four in a column makes a row-striped candy', () => assert.deepEqual(made(go('r o\nr y\ng r\nr b', [2, 1], [2, 0])), ['red striped-row']));
test('L or T makes a wrapped candy', () => assert.deepEqual(made(go('o r y g\ny r b g\no g r r\ny r b o', [3, 1], [2, 1])), ['red wrapped']));
test('five in a row makes a color bomb', () => assert.deepEqual(made(go('r r o r r\no y r g b', [1, 2], [0, 2])), ['color bomb']));
test('2x2 square makes a fish only when enabled', () => { const b = 'r r o\nr o y\ng r b'; assert.deepEqual(made(go(b, [2, 1], [1, 1])), ['red fish']); assert.equal(E.legalMoves(E.parse(b), { ...opt, fishFromSquare: false }).some(m => m.a === 4 && m.b === 7), false); });
test('row-striped candy clears its row; licorice swirl stops the beam', () => { const x = go('g b o r S y\nr rh o g b p\no y r b g y', [2, 2], [1, 2]); assert.equal(x.ctx.info.candies, 6); const y = go('g b o y p y\nr rh o S b p\no y r b g y', [2, 2], [1, 2]); assert.equal(y.ctx.info.candies, 3); assert.equal(y.ctx.info.swirls, 1); });
test('wrapped candy explodes twice', () => { const x = go('p b y p g\ng y o b p\nr rw o g b\no y r b g\ny g b p o', [3, 2], [2, 2]); assert.ok(x.ctx.info.cascades >= 1); assert.ok(x.ctx.info.candies > 9 + 3); });
test('color bomb clears one color, bomb+bomb clears the board', () => { assert.equal(go('BB r o\nr g r\no y r', [0, 0], [0, 1]).ctx.info.candies, 5); assert.equal(go('BB BB o\nr g r\no y r', [0, 0], [0, 1]).ctx.info.candies, 9); });
test('striped+striped clears a cross; striped+wrapped clears a fat cross', () => {
  const b = (x, y) => 'r o y g b\no y g b r\ny g ' + x + ' ' + y + ' o\ng b r o y\nb r o y g';
  assert.equal(go(b('rh', 'bh'), [2, 2], [2, 3]).ctx.info.candies, 9); assert.equal(go(b('rh', 'bw'), [2, 3], [2, 2]).ctx.info.candies, 21);
});
test('wrapped+wrapped hits 5x5 twice', () => { const rows = Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => 'roygb'[(r * 2 + c) % 5])); rows[4][4] = 'rw'; rows[4][5] = 'bw'; const x = go(rows.map(r => r.join(' ')).join('\n'), [4, 5], [4, 4]); assert.ok(x.ctx.info.candies >= 45, x.ctx.info.candies); });
test('frosting loses one layer per match next to it, only once', () => { const x = go('r r o\nF3 F1 r\ny g b', [0, 2], [1, 2]); assert.equal(x.t[1][0], 'F2'); assert.equal(x.ctx.info.blockers, 2); });
test('licorice lock: matching frees the candy but keeps it; locked candy cannot be swapped', () => { const s = 'xr r o\no y r\ny g b', x = go(s, [0, 2], [1, 2]); assert.equal(x.t[0][0], 'r'); assert.ok(!E.legalMoves(E.parse(s), opt).some(m => m.a === 0 || m.b === 0)); });
test('marmalade protects contents and goes when a match is next to it', () => { const x = go('r r o\nmb y r\ny g b', [0, 2], [1, 2]); assert.equal(x.t[1][0], 'b'); assert.equal(E.legalMoves(E.parse('mr r o\no y r'), opt).length, 0); });
test('jelly clears under matched candies, one layer each', () => { const x = go('r+1 r+2 o\no y r\ny g b', [0, 2], [1, 2]); assert.equal(x.ctx.info.jelly, 2); assert.match(x.t[0][1], /\+1$/); });
test('chocolate spreads when not hit and not when hit', () => { assert.equal(go('r r o y\no y r g\ny g b C1', [0, 2], [1, 2]).ctx.info.chocSpread, 1); assert.equal(go('r r o y\no C1 r g\ny g b o', [0, 2], [1, 2]).ctx.info.chocSpread, undefined); });
test('licorice shell ignores matches, special hits turn it into a color bomb', () => { assert.equal(go('r r o\nP1 y r\ny g b', [0, 2], [1, 2]).t[1][0], 'P1'); assert.equal(go('g b y r\nr rh o P1\no y r b', [2, 2], [1, 2]).t[1][3], 'BB'); });
test('ingredient drops out at the bottom', () => { assert.equal(go('g I b\no y g\nr r o\n. . r', [3, 2], [2, 2]).ctx.info.ingredients, undefined); assert.equal(go('g I b\nr r o\n. . r', [2, 2], [1, 2]).ctx.info.ingredients, 1); });
test('candies fall past holes and stop on blockers; gaps under blockers fill diagonally', () => { const x = go('b g y\n. F5 o\nr r o\no y r', [3, 2], [2, 2]); assert.ok(x.t.every(r => !r.includes('_'))); assert.equal(x.t[1][1].slice(0, 1), 'F'); });
test('fish go for marked targets', () => { const s = E.parse('rf rf o\no y g*\nb p y'), c = E.play(s, { a: 0, b: 1 }, opt, E.rngFrom(3), U); assert.equal(c.info.targets, 1); });
test('no legal move is ever a dud and every board stays full', () => {
  const rnd = E.rngFrom(5); for (let k = 0; k < 150; k++) { const s = E.makeState(8, 8); for (let i = 0; i < 64; i++) s.p[i] = E.candy(1 + (rnd() * 5 | 0)); const sp = () => E.candy(1 + (rnd() * 5 | 0)); for (const m of E.legalMoves(s, opt).slice(0, 6)) { const t = E.clone(s), c = E.play(t, m, opt, rnd, sp); assert.ok(c.info.candies >= 3); assert.ok(!t.p.includes(E.EMPTY)); assert.ok(!E.hasMatch(t)); } }
});
test('solver takes an obvious color bomb', () => { const r = E.solve(E.parse('r r o r r y\no y r g b g\ny g b p o y\ng o y b p r'), { rounds: 20 }); assert.deepEqual([r.moves[0].a, r.moves[0].b], [2, 8]); assert.match(E.explain(r.moves[0]), /color bomb/); });
test('a matched fish sends out one fish, fish+fish three', () => {
  const x = go('rf r o y*\no y r g*\nb p y b*\ny g b p*', [1, 2], [0, 2]); assert.equal(x.ctx.info.targets, 1);
  const y = go('rf bf o y*\no y g g*\nb p y b*\ny g b p*', [0, 0], [0, 1]); assert.equal(y.ctx.info.targets, 3);
});
test('with one move left the solver takes the move that finishes the level', () => {
  const s = E.parse('r r o r r y\no y r g b g\ny g b p o y\ng o y b p b\nb p g y b o\no y p o p b'), i = 5 * 6 + 5; s.jelly[i - 6] = 1; // a color bomb is on offer at the top, the last jelly sits at the bottom right
  const bomb = E.solve(s, { goals: ['jelly'], rounds: 20, timeMs: 5000 }), r = E.solve(s, { goals: ['jelly'], movesLeft: 1, rounds: 20, timeMs: 5000 });
  assert.equal(r.finish, true); assert.equal(r.last, true); assert.equal(r.moves[0].wins, Math.max(...r.moves.map(m => m.wins))); assert.ok(r.moves[0].wins > 0.9, JSON.stringify([r.moves[0], bomb.moves[0]]));
});
test('bubblegum loses a layer per match beside it and pops like a wrapped candy', () => {
  const x = go('r r o y\nU2 F1 r g\ny g b o', [0, 2], [1, 2]); assert.equal(x.t[1][0], 'U1'); assert.equal(x.ctx.info.blockers, 2);
  const y = go('r r o y\nU1 F2 r g\nF1 F1 b o', [0, 2], [1, 2]); assert.ok(y.ctx.info.blockers >= 4, y.ctx.info.blockers); assert.ok(!E.show(y.s).includes('U'));
});
test('the solver does not count on finishing while more of a goal still has to drop in', () => {
  const s = E.parse('r o y g\no r g y\nr y r o\nI g o y'); assert.equal(E.solve(s, { goals: ['ingredient'], need: { ingredient: 1 }, rounds: 2 }).finish, true); assert.equal(E.solve(s, { goals: ['ingredient'], need: { ingredient: 9 }, rounds: 2 }).finish, false);
});

test('pooling several searches gives the same as one long one would', () => {
  const s = E.parse('r o y g b\no r g y p\nr y r o g\ng b o y b\np g b o r'), run = seed => E.solve(s, { rounds: 8, seed }), one = run(5), two = E.merge([run(5), run(5)]), mix = E.merge([run(5), run(9), run(77)]);
  assert.equal(E.merge([one]), one); two.moves.forEach((m, i) => { assert.ok(Math.abs(m.value - one.moves[i].value) < 1e-9); assert.equal(m.sims, 2 * one.moves[i].sims); });
  assert.equal(mix.moves.length, one.moves.length); assert.ok(mix.moves.every(m => Number.isFinite(m.value) && Number.isFinite(m.se)));
});

test('a dragon in a walled-off column: only the layers nobody can match beside count', () => {
  const s = E.parse('I . g b\nmF2 . b g\nF1 . g b\n. . b g'); assert.equal(E.sealed(s), 4); // one marmalade, two frosting, one frosting
  assert.equal(E.sealed(E.parse('I r g b\nmF2 g b g\nF1 r g b\nr g b g')), 0); // open column: nothing extra
});
test('marmalade over bubblegum takes a hit of its own first', () => {
  const s = E.parse('r r b r\nmU2 g b g\nb g r g'), m = E.legalMoves(s, E.options(s)).find(m => m.a === 2 && m.b === 3); assert.ok(m);
  E.play(s, m, E.options(s), E.rngFrom(1), () => E.UNKNOWN); assert.equal(s.lock[4], 0); assert.equal(E.layersOf(s.p[4]), 2);
});
test('gumball machines share one counter and leave together when it runs out', () => {
  const T = 'M r b r\nb g r g\nM g b g', m = s => E.legalMoves(s, E.options(s)).find(m => m.a === 2 && m.b === 6), run = balls => { const s = E.parse(T); s.balls = balls; E.play(s, m(s), E.options(s), E.rngFrom(1), () => E.UNKNOWN); return s; };
  const a = run(5); assert.equal(a.balls, 4, 'one machine touched'); assert.equal(E.show(a).split('M').length - 1, 2);
  const b = run(1); assert.equal(b.balls, 0); assert.ok(!E.show(b).includes('M'), 'both gone');
  const c = run(0); assert.equal(E.show(c).split('M').length - 1, 2, 'no counter: they stay'); 
  const s = E.parse(T); s.balls = 3; assert.equal(E.remaining(s, ['blocker']), 2); s.balls = 0; assert.equal(E.remaining(s, ['blocker']), 0);
});
test('the follow-up move is only named when most futures agree on it', () => {
  assert.deepEqual(E.followUp({ then: [[4005, 30], [9010, 10]] }), { a: 4, b: 5, share: 0.75 }); assert.equal(E.followUp({ then: [[4005, 10], [9010, 11], [1002, 9]] }), null); assert.equal(E.followUp({ then: [[4005, 3]] }), null); assert.equal(E.followUp({}), null);
  const r = E.solve(E.parse('r o y g b\no r g y p\nr y r o g\ng b o y b\np g b o r'), { rounds: 16, depth: 2 }), n = r.moves[0]; assert.ok(n.then.reduce((q, x) => q + x[1], 0) <= n.sims);
});
// Column 0 of this board: a match at the bottom leaves a hole under a gap in the board.
const under = (feed, exits) => { const s = E.parse('b y\n. g\no r\nr p\no r\ng o'), n = []; if (feed) s.feed = Uint8Array.from({ length: 12 }, (_, i) => (i === 4 ? feed : 0)); if (exits) s.exits = Uint8Array.from({ length: 12 }, (_, i) => +exits.includes(i)); s.p[7] = E.candy(5); s.p[4] = s.p[6] = s.p[8] = E.EMPTY; const c = { score: 0, info: {}, opt, rng: () => 0 }; E.settle(s, c, k => { n.push(k); return k === 3 ? E.T.SWIRL + 1 : E.candy(1); }); return { s, n, col: [0, 4, 6, 8, 10].map(i => s.p[i]), info: c.info }; };
test('a portal lets candies fall across a gap; a dome starts new ones; a plain gap lets nothing through', () => {
  const portal = under(0), dome = under(1), plain = under(2), swirls = under(3), blue = E.candy(5);
  assert.equal(portal.col.indexOf(blue), 3, 'the candy above fell through'); assert.equal(portal.n.length, 3);
  assert.equal(dome.col[0], blue, 'it stays above the dome'); assert.deepEqual(dome.n, [1, 1, 1]);
  assert.equal(plain.col[0], blue); assert.ok(!plain.n.includes(2), 'nothing new comes out of a plain gap');
  assert.deepEqual(swirls.col.slice(1, 4), [73, 73, 73]);
});
test('dragons leave where the board marks it, not at the foot of every column', () => {
  const run = exits => { const s = E.parse('g b\nI y\nr o'); s.p[4] = E.EMPTY; if (exits) s.exits = Uint8Array.from(exits); const c = { score: 0, info: {}, opt, rng: () => 0 }; E.settle(s, c, U); return c.info.ingredients || 0; };
  assert.equal(run(), 1); assert.equal(run([0, 0, 0, 0, 0, 1]), 0); assert.equal(run([0, 0, 0, 0, 1, 0]), 1);
});
test('a webbed candy in a match only loses its web and leaves its neighbours whole', () => {
  const a = go('g F2 b\nxr y g\no r r\nr b g', [3, 0], [2, 0]); assert.equal(a.s.p[1], E.T.FROST + 2);
  const b = go('y xF2 b g\nr xr o y\no g r b', [2, 2], [1, 2]); assert.equal(E.layersOf(b.s.p[1]), 2); assert.equal(b.s.lock[1], 1, 'beside the webbed one'); assert.equal(b.s.lock[5], 0);
});
test('looking ahead to the last move: easy levels finish, hopeless ones do not, and without the moves left there is no answer', () => {
  const s = E.parse('r o y g\no r g y\nr y r o\ng g o y'); s.jelly[10] = 1; const u = { goals: ['jelly'], need: { jelly: 1 }, rounds: 30 }, m = E.solve(s, { ...u, movesLeft: 9, rounds: 6 }).moves.slice(0, 2);
  const easy = E.forecast(s, { ...u, movesLeft: 9 }, m); assert.equal(easy.length, m.length); assert.ok(easy.every(q => q.n === 30 && q.wins > 24));
  s.jelly.fill(2); const hard = E.forecast(s, { ...u, need: { jelly: 32 }, movesLeft: 1 }, m); assert.ok(hard.every(q => q.wins === 0 && q.rest > 0));
   assert.equal(E.forecast(s, { goals: ['jelly'], rounds: 2 }, m), null, 'moves left not known');
});
test('the average of what goes counts the candies that fall after', () => {
  const s = E.parse('r o y g b\no r g y p\nr y r o g\ng b o y b\np g b o r'); s.jelly.fill(1); const m = E.solve(s, { goals: ['jelly'], need: { jelly: 25 }, movesLeft: 12, rounds: 40 }).moves; assert.ok(m.every(q => q.gone >= q.info.jelly - 1e-9)); assert.ok(m.some(q => q.gone > q.info.jelly));
  assert.match(E.explain({ info: { jelly: 3 }, made: [], gone: 5.2 }), /about 5 goal pieces/); assert.ok(!/average/.test(E.explain({ info: { jelly: 3 }, made: [], gone: 3.1 })));
});
test('the look-ahead only decides between moves that are nearly tied, and only on a clear lead', () => {
  const m = (value, wins, n = 400, alive = true) => ({ value, se: 1, alive, ahead: { n, wins, rest: 0 } });
  assert.equal(E.better([m(20, 100), m(19, 200)]), 1); assert.equal(E.better([m(20, 100), m(19, 104)]), 0, 'too close'); assert.equal(E.better([m(20, 100), m(9, 300)]), 0, 'clearly worse now'); assert.equal(E.better([m(20, 100), m(19, 200, 400, false)]), 0);
  assert.equal(E.better([m(20, 100), m(19, 200), m(18.5, 300)]), 2); assert.equal(E.better([{ value: 3, se: 1, alive: true }]), 0); assert.equal(E.better([]), 0);
});
test('conveyor belts move their pieces one square after every move, webs and all, and can make new matches', () => {
  const s = E.parse(`r g r r b
    o p y o r
    r r b xS g
    p o y p o`); s.belt = new Int16Array(20).fill(-1); for (let c = 0; c < 4; c++) s.belt[c + 10] = c + 11; s.belt[14] = 10;
  const t = E.clone(s); E.carry(t); assert.deepEqual([...t.p.slice(10, 15)], [4, 1, 1, 5, 73]); assert.deepEqual([...t.lock.slice(10, 15)], [0, 0, 0, 0, 1]); assert.deepEqual([...s.p.slice(10, 15)], [1, 1, 5, 73, 4], 'a copy moves on its own');
  // the move clears nothing on the belt; the belt then brings the blue under two blues
  const q = E.parse(`g y b r
    y g b p
    g p r o
    o b p y`); q.belt = new Int16Array(16).fill(-1); q.belt[12] = 13; q.belt[13] = 14; q.belt[14] = 15; q.belt[15] = 12;
  const still = E.clone(q); still.belt = null; const opt = E.options(q, { fishFromSquare: false }), go = b => E.play(b, { a: 4, b: 5 }, opt, E.rngFrom(3), () => E.UNKNOWN); go(q); go(still);
  assert.equal(still.p[13], 5); assert.equal(q.p[14] === 5 || q.p[14] === E.UNKNOWN, true); assert.equal(q.p[12], 3);
});
test('a blocker goal that counts one kind only is recognised from its number', () => {
  const s = E.parse(`mU5 r F2
    xg U4 b`); assert.equal(E.supply(s, 'blocker'), 13); assert.equal(E.counts(s, 13), 0); assert.equal(E.counts(s, 11), 2); assert.equal(E.counts(s, 9), E.T.GUM); assert.equal(E.counts(s, 2), E.T.FROST); assert.equal(E.counts(s, 40), 0);
  s.only = E.T.GUM; assert.equal(E.supply(s, 'blocker'), 9); s.p[0] = s.p[4] = 1; assert.equal(E.remaining(s, ['blocker']), 0, 'frosting and webs may stay');
});
test('thinking on keeps the move on screen unless another is clearly ahead', () => {
  const m = (a, value, se, alive = true) => ({ a, b: a + 1, tap: false, value, se, sims: 100, wins: 0, gone: 0, alive, then: [], made: [] }), R = moves => ({ moves, rounds: 100, ms: 1 });
  const old = R([m(0, 10, 1), m(4, 9.5, 1), m(8, 2, 1)]);
  assert.equal(E.refine(old, R([m(4, 10.8, 1), m(0, 10, 1)])).moves[0].a, 0); assert.equal(E.refine(old, R([m(4, 20, 1), m(0, 10, 1)])).moves[0].a, 4);
  const r = E.refine(old, R([m(4, 20, 1), m(0, 10, 1)])); assert.equal(r.moves.length, 3); assert.equal(r.moves.find(x => x.a === 8).alive, false); assert.equal(r.moves[0].sims, 200);
});
test('power-ups do what the game says, and cost no move: belts stand still and chocolate does not grow', () => {
  const O = E.options(E.parse('r o y g'), { fishFromSquare: false }), use = (s, m) => E.play(s, m, O, E.rngFrom(4), U);
  let s = E.parse('r o y g\nF2 g b o\nxr y C1 b\ng b o y'); s.belt = Int16Array.from({ length: 16 }, (_, i) => (i > 11 && i < 15 ? i + 1 : i === 15 ? 12 : -1)); const row = [...s.p.slice(12)];
  use(s, { use: 'hammer', a: 4, b: 4 }); assert.equal(s.p[4], E.T.FROST + 1, 'one layer'); use(s, { use: 'hammer', a: 8, b: 8 }); assert.equal(s.lock[8], 0); assert.equal(s.p[8], 1, 'only the web goes'); assert.deepEqual([...s.p.slice(12)], row); assert.equal(s.p.filter(p => p === E.T.CHOC + 1).length, 1);
  s = E.parse('r o y g\no rh b y\ny g o b'); assert.equal(use(s, { use: 'hammer', a: 5, b: 5 }).info.candies, 4, 'a special goes off');
  s = E.parse('r r y r\no y b o\ny g o b'); assert.equal(use(s, { use: 'switch', a: 2, b: 3 }).info.candies, 3); s = E.parse('r o\ny g'); assert.equal(use(s, { use: 'switch', a: 0, b: 1 }).info.candies, undefined); assert.deepEqual([...s.p.slice(0, 2)], [2, 1], 'needs no match');
  s = E.parse('r o\ny g'); use(s, { use: 'brush', a: 0, b: E.SV }); assert.equal(E.pieceName(s.p[0]), 'red striped candy'); assert.equal(E.specOf(s.p[0]), E.SV);
  s = E.parse('F2 o y\nr F1 g\ny b I'); use(s, { use: 'party', a: -1, b: -1 }); assert.equal(s.p[0], E.T.FROST + 1); assert.ok(!s.p.includes(E.T.FROST + 2));
  s = E.parse(Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => 'roygb'[(r * 2 + c) % 5]).join(' ')).join('\n')); assert.ok(use(s, { use: 'ufo', a: -1, b: -1 }).info.candies >= 12);
});
test('the end of the level can be foreseen when the game counts more than is in sight, and for colors to collect', () => {
  const s = E.parse('r o y g\no r g y\nF1 y r o\ng g o y'), L = E.outlook(s, { goals: ['blocker', 'ingredient'], need: { blocker: 3, ingredient: 2 }, movesLeft: 20 });
  assert.equal(E.supply(L.state, 'blocker'), 3, 'unseen layers are put in'); const w = L.start(E.rngFrom(2)); assert.equal(w.rest(), 5); for (let i = 0; i < 12; i++) w.play(w.quick()); assert.ok(w.s.p.includes(E.T.INGR + 1) || w.rest() < 5, 'the dragons drop in');
  const c = { goals: [], orderColors: [1], need: { colors: { 1: 6 } }, rounds: 20 }, m = [{ use: 'none', a: 0, b: 0 }]; assert.ok(E.forecast(s, { ...c, movesLeft: 15 }, m)[0].wins > 12); assert.equal(E.forecast(s, { ...c, need: { colors: { 1: 90 } }, movesLeft: 2 }, m)[0].wins, 0); assert.equal(E.forecast(s, { ...c, need: {}, movesLeft: 9 }, m), null, 'number not known');
});
test('a power-up is advised where it wins games, and saved while it would win as many at the end', () => {
  const s = E.parse('r o y g b\no r g y p\ny g b F1 o\ng b o y r\nr y g b o'), u = { goals: ['blocker'], need: { blocker: 1 }, movesLeft: 1, rounds: 30 }, at = E.spots(s, u, ['hammer', 'ufo']); assert.deepEqual({ ...at[0] }, { use: 'hammer', a: 13, b: 13 }); assert.ok(at.some(m => m.use === 'ufo'));
  const [n, h] = E.forecast(s, u, [{ use: 'none', a: 0, b: 0 }, at[0]]); assert.equal(h.wins, 30); assert.ok(n.wins <= 30);
  const f = (wins, near) => { const ends = new Array(41).fill(0); ends[near] = 400 - wins; return { n: 400, wins, rest: 0, ends }; };
  const now = E.worth(f(100, 20), f(240, 9), f(100, 20), 10), keep = E.worth(f(100, 2), f(180, 1), f(100, 2), 10), no = E.worth(f(100, 9), f(108, 9), f(100, 9), 10);
  assert.ok(now.use && now.now > now.without + 0.2); assert.equal(no.use, false); assert.ok(E.chance({ wins: 200, n: 400 }, 20) > 0.6 && Math.abs(E.chance({ wins: 200, n: 400 }, 1) - 0.5) < 0.05); assert.ok(keep.keep >= keep.without);
});
test('refills use every color of the level, not only those in sight', () => {
  const s = E.parse('b o b o\no b o b\nb o b o'), n = u => E.options(s, u).palette.slice().sort().join(''); assert.equal(n({}), '2456'); assert.equal(n({ colors: 5 }), '12456'); assert.equal(n({ hues: [1, 3, 5, 2] }), '1235');
});

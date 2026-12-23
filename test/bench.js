// Plays full simulated levels with different strategies. usage: node bench.js LEVEL GAMES SEED
const E = require('../src/engine.js');
const L = {
  jelly: { goal: 'jelly', moves: 40, make: r => { const s = E.makeState(8, 8); for (let i = 0; i < 64; i++) { s.p[i] = E.candy(1 + (r() * 5 | 0)); s.jelly[i] = 1; } return s; } },
  frosting: { goal: 'blockers', moves: 40, make: r => { const s = E.makeState(9, 8); for (let i = 0; i < 72; i++) s.p[i] = i >= 40 ? E.T.FROST + 2 : E.candy(1 + (r() * 5 | 0)); return s; } },
  score: { goal: 'candies', moves: 15, make: r => { const s = E.makeState(8, 8); for (let i = 0; i < 64; i++) s.p[i] = E.candy(1 + (r() * 5 | 0)); return s; } },
};
const [lvl, games, seed] = [process.argv[2], +process.argv[3], +process.argv[4] || 1], cfg = L[lvl], need = { jelly: 64, frosting: 64, score: Infinity }[lvl];
const pol = {
  random: (s, o, r) => { const m = E.legalMoves(s, o); return m[(r() * m.length) | 0]; },
  greedy: (s, o) => { const g = E.greedy(s, o); return g && g.m; },
  lookahead: s => E.solve(s, { rounds: 40, depth: 3 }).moves[0],
};
const res = {};
for (const name in pol) { const out = []; for (let g = 0; g < games; g++) {
  const r = E.rngFrom(seed * 1000 + g), s = cfg.make(r), sp = () => E.candy(1 + (r() * 5 | 0)); let got = 0, used = 0;
  const o = E.options(s, {}); { const c = { score: 0, info: {}, opt: o, rng: r }; for (let k = 0; k < 30 && E.hasMatch(s); k++) for (const q of E.findGroups(s, o)) for (const i of q.cells) s.p[i] = sp(); }
  for (; used < cfg.moves && got < need; used++) { let m = pol[name](s, o, r); if (!m) { for (let i = 0; i < s.p.length; i++) if (E.isCandy(s.p[i])) s.p[i] = sp(); continue; } got += E.play(s, m, o, r, sp).info[cfg.goal] || 0; }
  out.push(need === Infinity ? got : used);
} res[name] = out; }
console.log(JSON.stringify({ lvl, res }));

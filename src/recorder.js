// Recorder: off until the player presses Record. Everything stays in this page's memory until they save the file or throw it away.
// It keeps what is needed to judge the bot afterwards: each settled board as read and as seen, the advice, short glimpses of the move being played, and what the page said when.
const Recorder = (() => {
  const LIMIT = 60e6; // characters; past this only the readings are kept, no more pictures
  const cv = document.createElement('canvas');
  let d = null, on = false, size = 0, t0 = 0, turn = null, glimpses = 0, last = '', beat = 0;
  const now = () => Math.round(performance.now() - t0);
  const shot = (from, x, y, w, h, wide, q) => { // a JPEG of part of a picture
    if (size > LIMIT || !(w > 4 && h > 4)) return null; const k = Math.min(1, wide / w); cv.width = Math.round(w * k); cv.height = Math.round(h * k); const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(from, x, y, w, h, 0, 0, cv.width, cv.height);
    const s = cv.toDataURL('image/jpeg', q); size += s.length; return s;
  };
  const event = (type, more) => { if (on) { d.events.push({ t: now(), type, ...more }); size += 80; } };
  function start(info) { d = { kind: 'candy-optimizer-game', version: 2, ...info, started: new Date().toISOString(), events: [], games: [] }; on = true; size = 0; t0 = performance.now(); turn = null; glimpses = 0; last = ''; beat = 0; }
  function stop() { if (!on) return; event('stop'); on = false; d.lasted = now(); d.games = d.games.filter(g => g.turns.length); }
  // One settled board. `phone` draws from the shared picture, `crop` is the board as the reader saw it.
  function board(step, t, crop, g) {
    if (!on) return; if (step === 'new' || !d.games.length) d.games.push({ t: now(), result: '', turns: [] });
    turn = { t: now(), step, ...t, picture: shot(crop, g.x - 0.1 * g.pw, g.y - 0.1 * g.ph, (g.cols + 0.2) * g.pw, (g.rows + 0.2) * g.ph, (g.cols + 0.2) * 60, 0.88), advice: null }; size += 3000; d.games[d.games.length - 1].turns.push(turn); glimpses = 5;
  }
  function ahead(res) { if (on && turn && turn.advice) for (const m of res.moves) if (m.ahead) { const q = turn.advice.moves.find(q => q.a === m.a && q.b === m.b && !!q.tap === !!m.tap); if (q) q.ahead = [m.ahead.wins, m.ahead.n]; } }
  function advice(res, more) { if (!on || !turn || (turn.advice && !more)) return; const was = turn.advice; turn.advice = { t: was ? was.t : now(), ...(was && { first: was.first || [was.moves[0] && was.moves[0].a, was.moves[0] && was.moves[0].b] }), ms: res.ms, rounds: res.rounds, depth: res.depth, moves: res.moves.map(m => ({ a: m.a, b: m.b, ...(m.tap && { tap: 1 }), value: +m.value.toFixed(2), se: +m.se.toFixed(2), sims: m.sims, wins: +m.wins.toFixed(3), gone: +m.gone.toFixed(1) })) }; }
  const odds = o => { if (on && turn) turn.odds = o; }, power = items => { if (on && turn) turn.power = items.map(o => ({ ...o.m, n: o.n, without: +o.without.toFixed(3), now: +o.now.toFixed(3), keep: +o.keep.toFixed(3), when: o.use ? 'now' : 'keep' })); };
  // The first moments after a board starts to change show which candies were swapped.
  function glimpse(crop, g, p) { if (on && turn && glimpses > 0) { glimpses--; event('move', { p: [...p], picture: shot(crop, g.x, g.y, g.cols * g.pw, g.rows * g.ph, g.cols * 30, 0.6) }); } }
  function phone(why, from, r) { if (on) event('phone', { why, picture: shot(from, r.x, r.y, r.w, r.h, 330, 0.6) }); }
  const says = text => { if (on && text !== last) { last = text; event('says', { text }); } };
  function tick() { if (!on) return; const n = performance.now(); if (beat && n - beat > 1500) event('stall', { ms: Math.round(n - beat) }); beat = n; } // the page itself stopped for a while
  const strip = c => shot(c, 0, 0, c.width, c.height, 420, 0.8); // the goals and moves
  return { start, stop, strip, board, advice, ahead, odds, power, glimpse, phone, says, event, tick, discard: () => { d = null; on = false; turn = null; }, get on() { return on; }, get data() { return d; }, get bytes() { return size; } };
})();

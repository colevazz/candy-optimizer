(() => {
  const $ = id => document.getElementById(id), E = Engine, V = Vision, H = Header, R = Review, Rec = Recorder; V.load(VISION_MODEL); H.load(VISION_MODEL);
  // Nothing is ever saved. Clear what versions 1 to 6 left in this browser.
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('candyopt.')) localStorage.removeItem(k); } catch { /* storage is blocked, so there is nothing to clear */ }
  const video = $('video'), view = $('view'), full = document.createElement('canvas'), crop = document.createElement('canvas');
  const HEX = ['', '#e8262a', '#ff8a1c', '#ffd21a', '#2fb52f', '#2f7cf6', '#b13cf0'], NAMES = ['', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'];
  const APP = 17;
  const S = { source: null, image: null, grid: null, manual: false, cells: null, state: null, key: '', seen: 0, solved: '', result: null, pick: 0, marks: {}, busy: false, job: 0, lost: 0, odd: 0, lastFind: 0, first: 0, was: null, moved: 0, show: false, drag: null, box: null, held: null, trouble: null, sum: 0, still: 0, asked: 0, prev: null, odds: null, bag: null, own: {}, power: null, powerPick: null, only: 0, lastNeed: {}, links: {}, calm: 0, fishYes: 0, fishNo: 0, movesLeft: null, lessons: [] };

  let F = null; // the square being corrected
  const stale = () => { S.solved = ''; S.job++; S.held = null; }; // forget the current advice and cancel any answer still on its way

  // ---- background workers: one solves, one keeps time (page timers slow down when the game covers this window) ----
  const blob = src => new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  const TEAM = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)); let team = [], found = [];
  function startSolver() { // also restarts them, should one ever fail or hang: otherwise the page would say "Thinking…" for good
    for (const w of team) w.terminate(); S.busy = false; S.solved = ''; found = [];
    seen = []; team = Array.from({ length: TEAM }, () => {
      const w = blob($('engine-src').textContent + ';onmessage=e=>{const{id,state,opt,ahead,more,spots,power}=e.data;postMessage(spots?{id,spots:Engine.spots(state,opt,spots)}:power?{id,power:Engine.forecast(state,opt,power)}:ahead?{id,ahead:Engine.forecast(state,opt,ahead)}:{id,more,res:Engine.solve(state,opt)})}');
      w.onerror = e => { e.preventDefault(); setTimeout(startSolver, 500); };
      w.onmessage = e => {
        if ('ahead' in e.data) return sawAhead(e.data); if ('spots' in e.data) return sawSpots(e.data); if ('power' in e.data) return sawPower(e.data); if (e.data.more) return sawMore(e.data);
        found.push(e.data); if (found.length < TEAM) return; const all = found; found = []; S.busy = false; if (all[0].id !== S.job) { S.solved = ''; return solveIfNeeded(); } // something changed while they were thinking: ask again
        S.result = E.merge(all.map(q => q.res)); S.pick = 0; Rec.advice(S.result); render(); seen = []; think(1);
      };
      return w;
    });
  }
  // The first answer comes quickly. The rest of the thinking time goes to the moves still in the running, in short turns so that a new board never has to wait.
  const SLICE = 400;
  function think(turn) {
    const R = S.result, opt = S.asking; if (!R || !opt || S.busy) return; const open = R.moves.filter(m => m.alive); if (turn * SLICE >= opt.total || open.length < 2) return lookAhead(0);
    team.forEach((w, k) => w.postMessage({ id: S.job, more: turn, state: S.board, opt: { ...opt, only: open.map(E.keyOf), seed: 4242 + k * 1000003 + turn * 10009 } }));
  }
  function sawMore(d) {
    if (d.id !== S.job || !S.result || S.busy) return; seen.push(d.res); if (seen.length < TEAM) return; const all = seen; seen = []; const mine = S.pick ? E.keyOf(S.result.moves[S.pick]) : null;
    S.result = E.refine(S.result, E.merge(all)); S.pick = mine ? Math.max(0, S.result.moves.findIndex(m => E.keyOf(m) === mine)) : 0; Rec.advice(S.result, true); render(); think(d.more + 1);
  }
  // Once the best moves are known, play the rest of the level out from each of them, in short turns so that a new board never has to wait.
  let seen = [];
  function lookAhead(turn) {
    const R = S.result, opt = S.asking; if (!R || !opt || !opt.movesLeft || S.busy || !R.moves.length) return; if (turn === 2 && !S.power && owned().length) return startPowers(); if (turn > 4) return;
    const top = R.moves.filter((m, i) => i < 4 && (!i || m.alive)); team.forEach((w, k) => w.postMessage({ id: S.job, state: S.board, ahead: top.map(m => ({ a: m.a, b: m.b, tap: m.tap })), opt: { ...opt, timeMs: 400, seed: 777 + k * 1000003 + turn * 10007 } })); S.turn = turn;
  }
  function sawAhead(d) {
    if (d.id !== S.job || !S.result || S.busy) return; seen.push(d.ahead); if (seen.length < TEAM) return; const all = seen; seen = []; if (all.some(a => !a)) return;
    for (const a of all) for (const o of a) { const m = S.result.moves.find(m => m.a === o.m.a && m.b === o.m.b && !!m.tap === o.m.tap); if (m) { const h = m.ahead || (m.ahead = { n: 0, wins: 0, rest: 0 }); h.n += o.n; h.wins += o.wins; h.rest += o.rest; } }
    if (S.turn === 1 && !S.pick) { const k = E.better(S.result.moves); if (k) S.result.moves.unshift(...S.result.moves.splice(k, 1)); } // once, a second in, so the advice doesn't keep changing
    const h = S.result.moves[0].ahead; if (h && h.n >= 60) setOdds(E.chance(h, S.movesLeft), h, all[0][0].unseen);
    judge(); Rec.ahead(S.result); render(); lookAhead(S.turn + 1);
  }
  // ---- the chance to beat the level ----
  // S.odds: p now, `was` before the last move, `fresh` false while a new board is being worked out
  function setOdds(p, h, rough) { const o = S.odds || (S.odds = { was: null, path: [] }); o.p = p; o.n = h.n; o.rough = rough; o.fresh = true; const last = o.path.at(-1), m = S.movesLeft; if (last && last[0] === m) last[1] = p; else o.path.push([m, p]); Rec.odds({ p: +p.toFixed(3), wins: h.wins, n: h.n }); }
  const pct = p => (p < 0.01 ? 'under 1%' : p > 0.99 ? 'over 99%' : Math.round(100 * p) + '%');
  // ---- power-ups: where each one the player has would help most, and whether now is the time ----
  const POWER = { hammer: 'Lollipop Hammer', switch: 'Free Switch', brush: 'Striped Brush', ufo: 'UFO', party: 'Party Popper' };
  const THRIFT = ['hammer', 'switch', 'brush', 'ufo', 'party'];
  const count = k => (S.own[k] !== undefined ? (S.own[k] ? 1 : 0) : S.bag && S.bag[k] !== undefined ? S.bag[k] ?? 1 : 0), owned = () => Object.keys(POWER).filter(k => count(k) > 0); // S.own: what the player said; S.bag: read from the bar (null = some, but the number wasn't clear)
  const place = i => `row ${(i / S.state.cols | 0) + 1}, column ${i % S.state.cols + 1}`;
  const where = m => (m.use === 'hammer' ? `hit ${place(m.a)}` : m.use === 'switch' ? `swap ${place(m.a)} with the one ${m.b - m.a === 1 ? 'to its right' : 'below it'}` : m.use === 'brush' ? `paint ${place(m.a)}, swiping ${m.b === E.SH ? 'sideways' : 'up or down'}` : 'it works on the whole board');
  const NONE = { use: 'none', a: 0, b: 0 }, same = (x, y) => x.use === y.use && x.a === y.a && x.b === y.b;
  function startPowers() { const opt = S.asking; S.power = { round: 0, list: null, out: [] }; team[0].postMessage({ id: S.job, spots: owned(), state: S.board, opt }); }
  function askPower() { const P = S.power; team.forEach((w, k) => w.postMessage({ id: S.job, power: [NONE, ...P.list], state: S.board, opt: { ...S.asking, timeMs: 400, seed: 9001 + k * 1000003 + P.round * 10037 } })); }
  function sawSpots(d) { if (d.id !== S.job || !S.result || S.busy || !S.power) return; if (!d.spots.length) return lookAhead(2); S.power.list = d.spots; seen = []; askPower(); }
  function sawPower(d) {
    const P = S.power; if (d.id !== S.job || !S.result || S.busy || !P) return; seen.push(d.power); if (seen.length < TEAM) return; const all = seen; seen = []; if (all.some(a => !a)) return lookAhead(2);
    const sum = all[0].map((o, i) => all.reduce((t, a) => ({ m: o.m, n: t.n + a[i].n, wins: t.wins + a[i].wins, rest: t.rest + a[i].rest, ends: t.ends.map((v, j) => v + a[i].ends[j]) }), { n: 0, wins: 0, rest: 0, ends: o.ends.map(() => 0) }));
    const add = (t, o) => { const e = t.find(q => same(q.m, o.m)); if (!e) t.push(o); else { e.n += o.n; e.wins += o.wins; e.rest += o.rest; e.ends = e.ends.map((v, j) => v + o.ends[j]); } }; for (const o of sum) add(P.heat || (P.heat = []), o);
    if (P.list.length > new Set(P.list.map(m => m.use)).size) { // the first rounds only choose the place; what is shown is measured afresh, so a lucky place doesn't look better than it is
      const score = o => (o.wins - 0.2 * o.rest) / o.n, keep = P.round || sum[0].n > 60 ? 1 : 2, by = {}; for (const m of P.list) (by[m.use] = by[m.use] || []).push(P.heat.find(q => same(q.m, m))); P.list = Object.values(by).flatMap(l => l.sort((x, y) => score(y) - score(x)).slice(0, keep).map(o => o.m));
    } else {
      for (const o of sum) add(P.out, o); judge();
    }
    render(); if (++P.round < 9) askPower(); else lookAhead(2);
  }
  function judge() { // measured against the same number the page shows as the chance to win
    const P = S.power, none = P && P.out.find(o => o.m.use === 'none'); if (!none || none.n < 100) return;
    P.items = P.out.filter(o => o !== none).map(o => ({ m: o.m, n: o.n, ...E.worth(none, o, S.result.moves[0].ahead || none, S.movesLeft) })).sort((x, y) => y.use - x.use || y.now - x.now); const near = P.items.filter(o => o.use && P.items[0].use && o.now > P.items[0].now - 0.05).sort((x, y) => count(y.m.use) - count(x.m.use) || THRIFT.indexOf(x.m.use) - THRIFT.indexOf(y.m.use))[0]; // nearly as good: spend the one there is more of, or else the lesser one
    if (near) P.items.unshift(...P.items.splice(P.items.indexOf(near), 1)); Rec.power(P.items);
  }
  // Reads the bar at the bottom of the phone. The same reading twice in a row counts.
  const foot = document.createElement('canvas');
  function lookDown() {
    const g = S.grid, now = performance.now(); if (!g || S.box || S.whole || S.lost > 0 || (S.source === 'live' && now - (S.footAt || 0) < 1200)) return; S.footAt = now;
    const x0 = Math.floor(g.x + g.cols * g.pw / 2 - 4.9 * g.pw), y0 = Math.floor(g.y + g.rows * g.ph), w = Math.ceil(9.8 * g.pw), h = Math.ceil(Math.min(size()[1] - y0, 9 * g.pw)); if (h < g.pw) return;
    if (foot.width !== w || foot.height !== h) { foot.width = w; foot.height = h; } const x = foot.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.drawImage(src(), x0, y0, w, h, 0, 0, w, h);
    const q = H.bar(x.getImageData(0, 0, w, h), { ...g, x: g.x - x0, y: 0 - g.rows * g.ph }); if (!q || q.some(o => o.count === undefined)) return; const key = q.map(o => (o.count === 0 ? 0 : 1)).join(''); // which ones there are matters, not how many
    if (key !== S.bagKey && S.source === 'live') { S.bagKey = key; return; } const old = S.bag, bag = Object.fromEntries(q.map(o => [o.use, o.count === null && old && old[o.use] ? old[o.use] : o.count])); S.bagKey = key;
    const other = !old || Object.keys(bag).some(k => !old[k] !== !bag[k] && bag[k] !== old[k]); for (const k in bag) if (old && (old[k] === 0) !== (bag[k] === 0)) delete S.own[k]; S.bag = bag;
    if (other) { Rec.event('bag', { bag }); newBag(); } else if (JSON.stringify(old) !== JSON.stringify(bag)) powerUI();
  }
  function newBag() { S.power = null; S.powerPick = null; powerUI(); if (S.result && S.result.moves.length && !S.busy && S.solved === S.key) { S.job++; seen = []; lookAhead(Math.min(2, S.turn)); } }
  function powerUI() {
    const P = S.power, items = P && P.items, mine = owned(), box = $('powers'), best = items && items[0], say = $('powersay');
    $('owned').replaceChildren(...Object.keys(POWER).map(k => { const b = document.createElement('button'), n = count(k); b.type = 'button'; b.textContent = POWER[k] + (n > 1 ? ' ×' + n : ''); b.setAttribute('aria-pressed', n > 0); b.onclick = () => { const at = [...$('owned').children].indexOf(b); S.own[k] = !(n > 0); newBag(); $('owned').children[at].focus(); }; return b; }));
    $('ownsay').textContent = S.bag ? 'Read from the bar at the bottom of your game. Press one to change it.' : 'They are in the bar at the bottom of your game. If I can’t see it, press the ones you have.';
    say.textContent = !mine.length ? (S.bag ? 'You have none right now.' : 'I haven’t found them yet.') : !S.movesLeft ? 'I need the moves left to judge these.' : !items ? (!S.result || !S.result.moves.length ? 'Waiting for a board.' : S.blind ? S.blind + ' judge these.' : 'Trying them out…') : best.use ? `Use now: ${POWER[best.m.use]}, ${where(best.m)}. Your chance goes from ${pct(best.without)} to ${pct(best.now)}.` : best.without > 0.9 ? 'Save them. You’re likely to win without.' : 'Save them for now.'; $('powercard').classList.toggle('go', !!(best && best.use));
    box.hidden = !items || !mine.length; if (!items) return;
    const at = [...box.querySelectorAll('button')].indexOf(document.activeElement);
    box.replaceChildren(...items.map(o => { const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('small'), w = where(o.m); b.type = 'button'; b.append(`${POWER[o.m.use]}: ${pct(o.now)}`); t.textContent = w[0].toUpperCase() + w.slice(1) + '. ' + (o.use ? (o === items[0] ? 'Use this one now.' : 'Would help now too, but use one at a time.') : o.now - o.without < 0.03 ? 'Hardly helps on this board.' : o.keep > o.now + 0.02 ? `Better kept for the last moves (about ${pct(o.keep)}).` : 'Helps a little. Better saved for a tighter spot.'); b.append(t); const on = shownPower() === o; b.setAttribute('aria-pressed', on); b.onclick = () => { S.powerPick = S.powerPick && same(S.powerPick, o.m) ? null : o.m; render(); }; li.append(b); return li; }));
    if (at >= 0 && box.querySelectorAll('button')[at]) box.querySelectorAll('button')[at].focus();
  }
  // The power-up drawn on the board: the one the player pressed, else the one to use now.
  function shownPower() { const it = S.power && S.power.items; if (!it || !S.result) return null; return (S.powerPick && it.find(o => same(o.m, S.powerPick))) || (it[0] && it[0].use ? it[0] : null); }
  function oddsUI() {
    const o = S.odds, live = o && S.source, box = $('odds'); $('oddsbar').hidden = !live; box.classList.toggle('old', !!(live && !o.fresh));
    if (!live) { box.textContent = '–'; $('oddssay').textContent = !S.source ? 'Shows up once a level is open.' : S.blind ? S.blind + ' work this out.' : 'Working it out…'; return; }
    box.textContent = pct(o.p); $('oddsfill').style.width = Math.max(1.5, 100 * o.p) + '%'; const d = o.was === null ? 0 : Math.round(100 * o.p) - Math.round(100 * o.was);
    $('oddssay').textContent = !o.fresh ? 'Updating…' : (o.was === null ? '' : d > 1 ? `Up ${d} points since your last move. ` : d < -1 ? `Down ${-d} points since your last move. ` : 'About the same as before your last move. ') + (o.rough ? 'Rough: the game counts more than I can see on the board.' : 'If you follow the advice, without power-ups.');
  }
  startSolver();
  const clock = blob('setInterval(()=>postMessage(0),200)');
  clock.onmessage = () => { if (S.busy && performance.now() - S.asked > 9000) startSolver(); if (S.source === 'live') { Rec.tick(); watch(); tick(); } };

  // ---- settings ----
  const prefs = { goals: [], colors: [], fish: true, tap: false, deep: false, auto: true };
  const GOALS = [['jelly', 'Jelly'], ['blocker', 'Frosting & blockers'], ['swirl', 'Licorice'], ['choc', 'Chocolate'], ['ingredient', 'Dragons & ingredients'], ['candy', 'Score']];
  // What the game still asks for. Jelly shards flying past the counter can garble it: it never asks for less jelly than is in plain sight.
  function wanted() {
    const n = S.head && S.head.need; if (!n) return null; const out = { ...n };
    if (n.jelly && S.cells && S.cells.reduce((a, c) => a + (c.p !== E.HOLE && V.rimVisible(c) ? c.jelly : 0), 0) > n.jelly + 4) out.jelly = null;
    for (const k in out) if (k !== 'colors') { if (out[k] !== null) S.lastNeed[k] = out[k]; else if (S.lastNeed[k] !== undefined && S.state && E.left(S.state, [k]) > S.lastNeed[k]) out[k] = S.lastNeed[k]; } // a count hidden for a moment is never more than it was
    if (n.colors) { const seen0 = S.lastNeed.colors || (S.lastNeed.colors = {}); out.colors = {}; for (const c in n.colors) { if (n.colors[c] !== null) seen0[c] = n.colors[c]; out.colors[c] = n.colors[c] ?? seen0[c] ?? null; } }
    return out;
  }
  // The colors of this level: every one seen since it began. A first board laid out by hand in two or three colors says nothing about what will fall, so then five are assumed.
  function hues() { const h = S.hues || (S.hues = { all: new Set(), loose: new Set() }); S.state.p.forEach((p, i) => { if (p < 56 && (p & 7) > 0 && (p & 7) < 7) { h.all.add(p & 7); if (!S.state.lock[i] && p < 8) h.loose.add(p & 7); } }); return { hues: [...h.all], colors: h.loose.size < 4 ? 5 : 0 }; }
  function solveOptions() {
    const w = { ...E.DEFAULTS.weights }, g = prefs.goals.filter(k => k !== 'candy');
    if (prefs.goals.length || prefs.colors.length) for (const k of ['jelly', 'blocker', 'swirl', 'choc', 'ingredient']) w[k] *= g.includes(k) ? 1.8 : 0.45;
    if (prefs.goals.includes('candy')) w.candy = 1.6;
    return { fishFromSquare: prefs.fish, tapSpecials: prefs.tap, orderColors: prefs.colors, ...hues(), goals: g, need: wanted(), balls: (S.head && S.head.balls) || 0, movesLeft: S.movesLeft || 0, weights: { ...w, orderColor: 4 }, timeMs: SLICE, total: prefs.deep ? 2000 : 800, depth: TEAM * (prefs.deep ? 2000 : 800) >= 1000 ? 3 : 2 /* with enough time to think, three moves did a little better than two in simulated endings; with little time, two did */ };
  }
  function applyPrefs() { Rec.event('settings', { by: 'player', ...structuredClone(prefs) }); stale(); if (S.source === 'image') analyse(); }
  function chips(box, items, isOn, onClick) {
    box.replaceChildren(...items.map(([k, label, dot]) => { const b = document.createElement('button'); b.type = 'button'; if (dot) { const d = document.createElement('span'); d.className = 'dot'; d.style.background = dot; b.append(d); } b.append(label); b.setAttribute('aria-pressed', isOn(k)); b.onclick = () => { const at = [...box.children].indexOf(b); onClick(k); if (b.isConnected) chips(box, items, isOn, onClick); /* unless onClick already redrew the row */ if (box.children[at]) box.children[at].focus(); }; return b; }));
  }
  const flip = (list, k) => { if (asking()) return teachGoal(list, k); const i = list.indexOf(k); if (i < 0) list.push(k); else list.splice(i, 1); applyPrefs(); };
  function goalUI() {
    chips($('goals'), GOALS, k => prefs.goals.includes(k), k => flip(prefs.goals, k));
    chips($('colors'), NAMES.slice(1).map((n, i) => [i + 1, n[0].toUpperCase() + n.slice(1), HEX[i + 1]]), k => prefs.colors.includes(k), k => flip(prefs.colors, k));
  }

  // ---- goals and moves left, read from the top of the game ----
  const head0 = () => ({ near: null, key: '', same: 0, applied: '', live: 0, miss: 0, last: -9e9, goals: [], moves: null, need: null, balls: 0, base: null, odd: 0, skipped: '', shown: '', since: performance.now() });
  const strip = document.createElement('canvas');
  let known = [];
  const asking = () => prefs.auto && S.head && S.head.live && S.head.applied !== S.head.skipped && S.head.applied.split(',').includes('?') && S.head.goals.find(g => !g.goal && !g.color);
  function lookUp() { // one look at the strip above the board; true when a setting changed
    if (!prefs.auto || !S.grid || S.box) return false; const h = S.head || (S.head = head0()), now = performance.now(); if (!h.near && now - h.last < 600) return false; h.last = now;
    const g = S.grid, up = h.near ? h.near.up : Math.min(9, g.y / g.pw); if (up < 1.5) return false;
    const x0 = Math.floor(g.x + g.cols * g.pw / 2 - 4.8 * g.pw), y0 = Math.max(0, Math.floor(g.y - (up + 0.1) * g.pw)), w = Math.ceil(7.1 * g.pw), t = Math.ceil(Math.min(g.y - y0, (h.near ? 2.2 : 99) * g.pw)); if (t < 20) return false;
    if (strip.width !== w || strip.height !== t) { strip.width = w; strip.height = t; } const x = strip.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillRect(0, 0, w, t); x.drawImage(src(), x0, y0, w, t, 0, 0, w, t);
    const q = H.read(x.getImageData(0, 0, w, t), { ...g, x: g.x - x0, y: g.y - y0 }, h.near);
    if (!q || !q.goals.length || (!h.live && q.moves === null)) { if (++h.miss > 4) { h.near = null; h.same = 0; h.odd = 0; } return false; } // a popup, a flying candy, or not the game’s strip
    h.miss = 0; h.near = { up: q.up };
    const goals = q.goals.map((o, i) => { 
      const was = h.goals.length === q.goals.length && H.differ(o.v, h.goals[i].v) < 14 && h.goals[i]; let k = H.goalOf(o.v, known); // `was`: the same picture a moment ago
      if (k.color && !k.named) { const d = was && was.color === k.color && was.checked ? 0 : H.likeness(q.im, q.panel, o.cx, S.cells, k.color); k.checked = d !== null; if (d > 23) k = { goal: null, color: 0, unlike: true }; }
      return { ...(k.goal || k.color || k.unlike || !was ? k : /* a blurred moment keeps the last answer, a rejected colour doesn't */ { goal: was.goal, color: was.checked || was.named ? was.color : 0 /* a guess never compared with the board doesn't stick */, checked: was.checked, named: was.named, balls: was.balls }), v: o.v, box: o.box, count: o.count };
    });
    // A level's goals stay the same to its end. Pieces flying to the header can hide one for a moment: keep the goals while the moves tick on, unless the new picture lasts.
    const dim = q.moves === null /* the counter can't be read: a banner still covers part of the strip */, set = goals.map(k => k.goal || k.color || '?').join(), going = h.applied && !h.applied.includes('?') && h.goals.length && h.goals.every(k => k.goal || k.checked || k.named) && h.base && (dim || (q.moves <= h.base && q.moves >= h.base - 3)); // `base`: the moves left when the goals last matched
    const lower = goals.length === h.goals.length && !dim && q.moves < h.base && goals.every((k, i) => k.count !== null && h.goals[i].count !== null && k.count <= h.goals[i].count); // fewer moves and no more left to do: the same level, whatever the picture looks like
    if (S.source === 'live' && going && set !== h.applied && (!q.tidy || dim || lower || set.includes('?'))) { h.odd = h.odd || now; if (now - h.odd < (!q.tidy || dim || lower || (goals.length === h.goals.length && h.applied.split(',').every((k, i) => [k, '?'].includes(set.split(',')[i]))) ? 6000 : 1500)) { if (!dim && q.moves !== h.moves) { h.same = h.oddMoves === q.moves ? h.same + 1 : 0; h.oddMoves = q.moves; if (h.same) { h.moves = q.moves; setMoves(q.moves); } } h.live = now; return false; } } else { h.odd = 0; if (set === h.applied && !dim) h.base = q.moves; }
    const key = q.moves + '|' + goals.map(k => k.goal || k.color || '?').join(), many = goals.map(k => k.count).join(); h.same = key === h.key ? h.same + 1 : 0; h.key = key; h.steady = many === h.many; h.many = many;
    if (h.same < 1 && S.source === 'live') return false;
    h.goals = goals; h.live = now; let changed = false;
    if (q.moves !== null && q.moves !== h.moves) { const n = h.moves; h.moves = q.moves; if (S.movesLeft !== q.moves) { setMoves(q.moves); if (n === null || q.moves <= 3) changed = true; } } // the count only steers the last few moves
    if (h.steady || S.source !== 'live') { const need = {}; for (const k of goals) if (k.goal) need[k.goal] = need[k.goal] === null || k.count === null ? null : (need[k.goal] || 0) + k.count; else if (k.color) { const c = need.colors || (need.colors = {}); c[k.color] = c[k.color] === null || k.count === null ? null : (c[k.color] || 0) + k.count; } h.need = need; if (need.jelly && S.seen > 1 && S.state) { const u = V.countedJelly([...S.state.jelly], S.cells.map(c => c.p !== E.HOLE && !V.rimVisible(c)), need.jelly, S.under); if (u !== null) { S.under = u; S.counted = true; } /* the game's own count beats the guess from what is in sight */ }; h.balls = goals.reduce((n, k) => n + (k.balls ? k.count ?? h.balls ?? 0 : 0), 0); }
    if (set !== h.applied && (h.same > 1 || S.source !== 'live')) { h.applied = set; prefs.goals = [...new Set(goals.map(k => k.goal).filter(Boolean))]; prefs.colors = [...new Set(goals.map(k => k.color).filter(Boolean))]; goalUI(); changed = true; }
    headUI(q); return changed;
  }
  function headUI(q) {
    const h = S.head, on = prefs.auto && !!S.source, ask = asking(); $('autobox').hidden = !on; if (!on) return;
    const say = !h || !h.live ? (S.source === 'live' && (!h || performance.now() - h.since < 5000) ? 'Reading the goals and moves…' : 'I can’t see the goals at the top of the game, so set them below.') : ask ? 'I don’t know this goal yet. Press the button it belongs to.' : 'Read from the top of your game:';
    const key = say + (h ? h.moves + h.many + h.applied : ''); if (h && key === h.shown) return; if (h && !q && h.live) return; if (h) h.shown = key;
    $('autosay').textContent = say; $('autoskip').hidden = !ask; const row = []; if (h && h.live && h.moves !== null && !ask) { const s = document.createElement('span'); s.textContent = `${h.moves} move${h.moves === 1 ? '' : 's'} left`; row.push(s); }
    if (h && h.live) for (const k of ask ? [ask] : h.goals) { const s = document.createElement('span'), c = document.createElement('canvas'), im = q.im, [x0, y0, n] = k.box; c.width = c.height = n; const p = new ImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = (Math.min(im.h - 1, y + y0) * im.w + Math.min(im.w - 1, x + x0)) * 3, b = (y * n + x) * 4; p.data[b] = im.d[a]; p.data[b + 1] = im.d[a + 1]; p.data[b + 2] = im.d[a + 2]; p.data[b + 3] = 255; } c.getContext('2d').putImageData(p, 0, 0); const name = k.goal ? GOALS.find(z => z[0] === k.goal)[1] : k.color ? NAMES[k.color] : ''; c.setAttribute('role', 'img'); c.setAttribute('aria-label', name || 'unknown goal'); s.append(c); row.push(s); }
    $('autorow').replaceChildren(...row);
  }
  function teachGoal(list, k) { // a press while asking names the goal instead of switching the button
    const g = asking(), colour = list === prefs.colors; known = known.filter(o => H.differ(o.v, g.v) > 18); known.push({ v: [...g.v].map(Math.round), goal: colour ? null : k, color: colour ? k : 0 }); if (known.length > 40) known.shift();
    S.head.applied = ''; S.head.key = ''; if (!list.includes(k)) list.push(k); stale(); if (S.source === 'image') analyse(); else lookUp();
  }
  $('autoskip').onclick = () => { S.head.skipped = S.head.applied; S.head.shown = ''; $('autosay').textContent = 'Read from the top of your game:'; $('autoskip').hidden = true; };
  $('auto').checked = prefs.auto; $('auto').onchange = () => { prefs.auto = $('auto').checked; S.head = null; if (S.source === 'image') analyse(); else headUI(); };
  for (const k of ['fish', 'tap', 'deep']) { $(k).checked = prefs[k]; $(k).onchange = () => { prefs[k] = $(k).checked; applyPrefs(); }; }
  goalUI();
  $('moves').oninput = () => { const n = Math.round(+$('moves').value); S.movesLeft = $('moves').value && n > 0 && n < 100 ? n : null; stale(); if (S.source === 'image') solveIfNeeded(); };
  const setMoves = n => { S.movesLeft = n; $('moves').value = n ?? ''; };

  function status(t, warn) { const e = $('status'); if (Rec.on && warn !== undefined && e.textContent !== t) Rec.event('status', { text: t }); if (e.textContent !== t) e.textContent = t; e.classList.toggle('warn', !!warn); }

  // ---- sources ----
  async function share() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { $('unsupported').hidden = false; return; }
    let stream;
    try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 12 }, cursor: 'never' }, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' }); }
    catch (e) { status(e.name === 'NotAllowedError' ? 'Sharing was cancelled. If you picked a window and still see this, allow screen recording for your browser in your computer’s privacy settings.' : 'Sharing failed: ' + e.message, true); return; }
    stop(); video.srcObject = stream; stream.getVideoTracks()[0].onended = () => { stop(); trouble('Sharing stopped', 'The shared window closed or the connection dropped. Choose “Share game window” to carry on. Your settings are still here.'); };
    await video.play(); begin('live'); S.whole = stream.getVideoTracks()[0].getSettings().displaySurface === 'monitor'; status('Looking for the board…');
  }
  // The picture can stop while sharing still counts as on (phone paused, window minimized or on another desktop). Say so instead of showing old advice as if it were live.
  function trouble(head, why) { if (S.trouble && S.trouble.head === head) return; S.trouble = head ? { head, why } : null; render(); status(why || '', !!head); draw(); }
  function watch() {
    const t = video.srcObject && video.srcObject.getVideoTracks()[0], now = performance.now(); if (!t) return; if (video.paused) video.play().catch(() => {});
    S.muted = t.muted ? S.muted || now : 0;
    if (S.muted && now - S.muted > 1200) trouble('Picture paused', 'Your browser isn’t getting a picture. Bring the game window back in view and unpause iPhone Mirroring. I’ll carry on by myself.');
    else if (S.trouble) trouble(null);
    const frozen = now - S.still > 20000; if (frozen !== S.frozen) { S.frozen = frozen; render(); } // the advice stays: the player may just be thinking
  }
  function stop() { if (video.srcObject) for (const t of video.srcObject.getTracks()) t.stop(); video.srcObject = null; if (S.source === 'live') { S.source = null; S.result = null; S.head = null; S.odds = S.power = null; headUI(); $('stop').hidden = $('again').hidden = true; $('share').hidden = false; render(); } }
  function begin(kind) { Object.assign(S, { trouble: null, frozen: false, muted: 0, sum: 0, still: performance.now(), lostAt: 0, source: kind, whole: false, grid: null, manual: false, cells: null, state: null, key: '', seen: 0, solved: '', result: null, marks: {}, lost: 0, odd: 0, lastFind: 0, first: 0, was: null, moved: 0, box: null, phone: null, shots: 0, lastShot: 0 }); S.away = true; S.head = null; S.odds = S.power = S.powerPick = S.bag = null; S.bagKey = ''; S.own = {}; S.lastNeed = {}; S.only = 0; S.hues = null; stale(); headUI(); $('welcome').hidden = true; view.hidden = false; $('tools').hidden = false; $('stop').hidden = $('again').hidden = kind !== 'live'; $('share').hidden = kind === 'live'; $('pop').hidden = !('documentPictureInPicture' in window); }
  async function openImage(file) { if (!file) return; let bmp; try { bmp = await createImageBitmap(file); } catch { return status('That file isn’t an image I can read.', true); } stop(); S.image = bmp; begin('image'); analyse(); }
  const src = () => (S.source === 'live' ? video : S.image), size = () => (S.source === 'live' ? [video.videoWidth, video.videoHeight] : [S.image.width, S.image.height]);

  // ---- reading ----
  function find(sight) { // detection runs on a reduced copy, then scales back up
    const [w, h] = size(); if (!w) return null; const k = Math.min(2, 1500 / Math.max(w, h)); /* a mirrored phone is small, so enlarge it */ full.width = Math.round(w * k); full.height = Math.round(h * k);
    const x = full.getContext('2d', { willReadFrequently: true }); x.drawImage(src(), 0, 0, full.width, full.height);
    const im = x.getImageData(0, 0, full.width, full.height), g = V.findBoard(im); if (!g) return null;
    const kx = w / full.width, ky = h / full.height, b = { ...g, x: g.x * kx, y: g.y * ky, pw: g.pw * kx, ph: g.ph * ky }; return sight && early(b, im, g) ? null : b;
  }
  // A board that just came into sight may still be flying in, or half under a popup. Give it up to 2.5 seconds to become clear and whole.
  function early(b, im, g) {
    const now = performance.now(), o = S.was, some = o && b.rows * b.cols < o.rows * o.cols && Math.abs(b.pw / o.pw - 1) < 0.04 && b.x > o.x - 0.3 * o.pw && b.y > o.y - 0.3 * o.ph && b.x + b.cols * b.pw < o.x + (o.cols + 0.3) * o.pw && b.y + b.rows * b.ph < o.y + (o.rows + 0.3) * o.ph;
    if (!some) { const c = V.readBoard(im, g, S.lessons).filter(c => c.p !== E.HOLE); if (c.filter(c => c.conf < 0.5).length <= 0.4 * c.length) return false; }
    S.first = S.first || now; return now - S.first < 2500;
  }
  function moving(d) { let q = 0; for (let i = 0; i < d.length; i += 332) q = (q * 31 + d[i]) | 0; if (q !== S.sum) { S.sum = q; S.still = performance.now(); } } // notes when the picture last changed
  function read() {
    const g = S.grid, m = g.pw * 0.35, w = Math.round(g.cols * g.pw + 2 * m), h = Math.round(g.rows * g.ph + 2 * m); if (crop.width !== w || crop.height !== h) { crop.width = w; crop.height = h; }
    const x = crop.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#150d19'; x.fillRect(0, 0, w, h); x.drawImage(src(), g.x - m, g.y - m, w, h, 0, 0, w, h);
    const im = x.getImageData(0, 0, w, h); S.local = { ...g, x: m, y: m }; S.cells = V.readBoard(im, S.local, S.lessons); moving(im.data);
    if (!S.counted) S.under = V.hiddenJelly(S.cells, S.under); for (const c of S.cells) if (c.p !== E.HOLE && !V.rimVisible(c)) c.jelly = S.under;
    if ((prefs.goals.length || prefs.colors.length) && !prefs.goals.includes('jelly')) for (const c of S.cells) c.jelly = 0; // the level doesn’t ask for jelly, so what looks like it is background
    const st = E.makeState(g.rows, g.cols);
    S.cells.forEach((c, i) => {
      const k = S.marks[i] || {};
      if (k.fix) { // corrected by hand: holds while the square still looks the same (the game makes candies glow and swell a little)
        if (V.apart(c.v, k.fix.v) < 17) k.fix.gone = 0; else if (++k.fix.gone > 3) delete k.fix;
        if (k.fix) { c.p = k.fix.p; c.lock = k.fix.lock; c.conf = 1; c.taught = true; }
      }
      if (k.jelly !== undefined) { if (c.jelly === k.jellyWas) c.jelly = k.jelly; else if (V.rimVisible(c)) delete k.jelly; } 
      // Scenery inside the board, like a big present, changes its picture as it is unwrapped. A square that was a plain gap when the level began stays one unless it clearly holds a piece.
      if (S.bare && S.bare[i] && !S.ever[i] && !c.taught && !k.fix && (c.p !== E.HOLE ? c.conf < 0.93 : true)) { c.p = E.HOLE; c.lock = 0; c.jelly = 0; c.conf = 1; c.strange = false; }
      if (c.p !== E.HOLE && c.conf > 0.7 && (S.source !== 'live' || (S.last && S.last[i] === c.p && (!S.bare || !S.bare[i] || (S.stay[i] = (S.stay[i] || 0) + 1) > 4)))) S.ever[i] = 1; else if (S.last && S.last[i] !== c.p) S.stay[i] = 0; // seen there twice in a row, or for about a second where the level began with a gap: a candy flying past doesn't make it a square
      // a square that held something before is empty now, not a gap in the board
      st.p[i] = c.conf < 0.4 ? E.UNKNOWN : c.p === E.HOLE && S.ever[i] && !c.taught ? E.EMPTY : c.p;
      st.lock[i] = c.lock; st.jelly[i] = c.p !== E.HOLE ? c.jelly : st.p[i] === E.EMPTY && prefs.goals.includes('jelly') ? V.jellyAt(im, S.local, i / g.cols | 0, i % g.cols) : 0; st.target[i] = k.target ? 1 : 0;
    });
    if (S.source !== 'live' || (S.last && S.cells.every((c, i) => c.p === S.last[i]))) S.frame = V.frame(im, S.local, S.cells, S.frame, st.p.some(p => p >= 120 && p < 128) || prefs.goals.includes('ingredient')); // only a board at rest
    S.last = S.cells.map(c => c.p); S.state = st; return st.p.join() + '|' + st.lock.join('') + st.jelly.join('') + st.target.join('');
  }
  const pieces = () => S.cells.filter(c => c.p !== E.HOLE && c.conf > 0.6).length;
  const adopt = (g, manual) => { const fresh = !g || !S.grid || !S.ever || g.cols !== S.grid.cols || g.rows !== S.grid.rows; if (fresh) { if (S.ever && Object.keys(S.ever).length) S.level = { ever: S.ever, under: S.under, counted: S.counted, bare: S.bare, frame: S.frame, links: S.links }; S.links = {}; S.ever = {}; S.stay = {}; S.under = 0; S.counted = false; S.bare = null; S.frame = null; } S.grid = g; S.manual = !!manual; S.marks = {}; if (S.head) { S.head.near = null; S.head.miss = 0; S.head.last = -9e9; } stale(); S.result = null; S.seen = 0; S.lost = 0; S.key = ''; if (!g) return; read(); // a popup may have hidden the board for a while: it’s still the same level
    if (fresh && S.level && S.prev && R.sameGame(S.prev, S.state, true)) { S.ever = { ...S.level.ever }; S.stay = {}; S.under = S.level.under; S.counted = S.level.counted; S.bare = S.level.bare; S.frame = S.level.frame; S.links = S.level.links; read(); }
    S.full = pieces(); };

  function back(g) { // a board is in sight again: if it’s the one that was covered, keep the corrections and the advice
    const k = S.kept; S.kept = null; S.lostAt = 0; adopt(g); if (!k || !S.prev || !R.sameGame(S.prev, S.state, true)) return;
    if (Object.keys(k.marks).length) { S.marks = k.marks; read(); } S.held = k.held;
  }
  const phoneArea = () => { const g = S.grid, mid = g.x + g.cols * g.pw / 2, w = 9.6 * g.pw, y = Math.max(0, g.y - 5 * g.pw); return { x: mid - w / 2, y, w, h: Math.min(size()[1], g.y + g.rows * g.ph + 5 * g.pw) - y }; }; // the phone only, nothing around it
  function tick() {
    if (S.box || !video.videoWidth) { if (S.box) draw(); return; }
    const now = performance.now();
    if (S.phone && S.lost > 3 && Rec.on) { const k = S.shots; if (k < 4 && now - S.lastShot > [0, 1500, 3000, 5000][k]) { S.shots++; S.lastShot = now; Rec.phone('covered', video, S.phone); } } // popups say how a level ended
    if (!S.grid) { if (now - S.lastFind > 700) { S.lastFind = now; const g = find(true); if (g) { S.first = 0; back(g); } else { moving(full.getContext('2d').getImageData(0, 0, full.width, full.height).data); if (now - S.lostAt > 10000) status('I can’t see a board yet. Make sure a level is open and the game window isn’t minimized.'); draw(); } } if (!S.grid) return; }
    const key = read(); S.seen = key === S.key ? S.seen + 1 : 0; S.key = key;
    let off = 0; if (S.ref && S.ref.length === S.state.p.length) S.state.p.forEach((p, i) => { if (p !== S.ref[i]) off++; }); else off = 99; if (off > 2) { S.ref = S.state.p.slice(); S.calm = 0; } else S.calm++; // a glow can make one or two squares flicker for good: the board counts as settled all the same
    // the board is gone or has moved: look again
    S.lost = pieces() < S.full * 0.55 ? S.lost + 1 : 0; if (S.lost === 4) { S.phone = phoneArea(); S.shots = 0; } if (S.lost > 4) S.away = true;
    if (S.lost > 6) { if (!S.manual) { const keep = { held: S.held, marks: S.marks }; S.was = S.grid; S.first = 0; S.grid = null; S.result = null; stale(); S.kept = keep; S.lostAt = now; S.lastFind = now - 400; status('Something is covering the board. I’ll carry on when it’s back.'); render(); return; } status('The board looks covered.', true); }
    if (!S.manual && now - S.lastFind > 2500 && S.seen > 2) {
      S.lastFind = now; const g = find(), o = S.grid;
      if (g && (Math.abs(g.x - o.x) > 0.12 * o.pw || Math.abs(g.y - o.y) > 0.12 * o.ph || Math.abs(g.pw / o.pw - 1) > 0.03 || g.cols !== o.cols || g.rows !== o.rows)) { if (++S.moved > 1) { S.moved = 0; adopt(g); return; } } else S.moved = 0;
    }
    if (S.solved && key !== S.solved) { // drop old advice at once when the board really changed
      let n = 0, soft = true; const A = S.solvedP, B = S.state.p, plain = p => (p > 0 && p < 48) || p === E.UNKNOWN;
      if (A && A.length === B.length) B.forEach((v, i) => { if (v !== A[i]) { n++; if (!plain(v) || !plain(A[i])) soft = false; } }); else n = 99;
      // The game pulses the candies it hints at, and the mouse pointer can cover one. Keep the advice (and keep thinking) unless that lasts.
      Rec.glimpse(crop, S.local, S.state.p);
      if (S.seen < (n < 2 || (soft && n < 6) ? 8 : n > 2 ? 0 : 1)) { draw(); return; }
      const held = S.result ? { key: S.solved, p: S.solvedP, result: S.result, pick: S.pick } : S.held; stale(); S.held = held; S.result = null; render(); // the same board may come right back, from behind a popup or a flash
    }
    if ((S.seen === 14 || S.seen === 45) && !S.busy && S.solved === key && S.result && moreInSight()) stale(); // an exit mark that had faded came into sight
    if (S.lost <= 1) { if (lookUp()) stale(); else if (S.head && !S.head.live) headUI(); lookDown(); solveIfNeeded(); } draw();
  }
  const covered = s => { for (let r = 0; r < s.rows; r++) { let n = 0, any = 0; for (let c = 0; c < s.cols; c++) { const p = s.p[r * s.cols + c]; if (p === E.EMPTY) n++; else if (p !== E.HOLE) any++; } if (n > 2 && !any) return true; } return false; }; // a banner such as “Out of moves!”
  const falling = s => { for (let c = 0; c < s.cols; c++) for (let r = 0; r < s.rows; r++) { const p = s.p[r * s.cols + c]; if (p === E.HOLE) continue; if (p === E.EMPTY) return true; break; } return false; };
  // Where candies come in and dragons leave, as far as it has been seen.
  // Marks fade in and out. One that comes into sight changes the advice; one that fades is still there.
  function moreInSight() {
    const st = S.state, was = S.board || st, arrows = S.arrows, n = o => (o.feed || []).filter(Boolean).length + (o.exits || []).filter(Boolean).length + (o.belt || []).filter(j => j >= 0).length, now = route();
    if (now !== S.routed && n(st) > n(was)) return true; st.feed = was.feed; st.exits = was.exits; st.belt = was.belt; S.arrows = arrows; return false;
  }
  function route() { const w = S.frame ? V.flow(S.frame, S.state.p.map(p => (p === E.HOLE ? 0 : 1)), S.state.cols) : {}; S.state.feed = w.feed || null; S.state.exits = w.exits || null; const b = S.frame && V.belts(S.frame, S.state.p.map(p => (p === E.HOLE ? 0 : 1)), S.state.cols); S.arrows = b; S.state.belt = b ? R.join(b, S.links) : null; return [S.state.feed, S.state.exits, S.state.belt].join('|'); }
  function solveIfNeeded() {
    if (!S.state || S.busy || S.key === S.solved || (S.source === 'live' && S.seen < 2 && S.calm < 6)) return;
    if (S.held && S.held.key === S.key) { const h = S.held; S.held = null; S.solved = h.key; S.solvedP = h.p; S.result = h.result; S.pick = h.pick; S.away = false; render(); return; }
    if (S.source === 'live' && covered(S.state)) { status('Something is covering part of the board.'); return; }
    route(); const ready = E.hasMatch(S.state) || falling(S.state); // three in a row or a gap at the top: candies are still falling, or a square was misread
    S.odd = ready ? S.odd + 1 : 0; if (S.source === 'live' && ready && S.odd < 8) { status('Waiting for the candies to settle…'); return; }
    if (S.source === 'live' && S.odd >= 8 && S.prev && S.key !== S.forgot && !Object.keys(S.marks).length && R.follow(S.prev, snap(), S.away).step === 'new') { forget(); S.forgot = S.key; return; } // the “gaps” may be squares the last level had
    S.misread = E.hasMatch(S.state); S.solved = S.key; S.solvedP = S.state.p.slice(); if (S.source === 'live' && !ready) follow(); S.routed = route(); S.busy = true; S.asked = performance.now(); S.result = null; S.blind = ''; S.power = null; S.powerPick = null; S.turn = 0; S.job++; const opt = solveOptions(); S.asking = opt; S.blind = E.outlook(S.state, opt) ? '' : !opt.movesLeft ? 'I need the moves left to' : !opt.goals.length && !opt.orderColors.length ? 'I need the level’s goals to' : 'I can’t read how much is left to do, so I can’t'; if (opt.need && opt.need.blocker && S.head.need.blocker) S.only = E.counts(S.state, opt.need.blocker); if (S.only) S.state.only = S.only; S.board = S.state; team.forEach((w, k) => w.postMessage({ id: S.job, state: S.state, opt: { ...opt, seed: 12345 + k * 1000003 } })); render();
  }
  function analyse() { if (!S.manual) { const g = find(); if (!g) { S.grid = null; status('I couldn’t find a board in that picture. Use “Set board by hand”.', true); draw(); return; } if (!S.grid || g.x !== S.grid.x || g.cols !== S.grid.cols) adopt(g); } S.key = read(); if (lookUp()) S.key = read(); else headUI(); lookDown(); stale(); solveIfNeeded(); draw(); }

  // ---- output ----
  function say(m, c = S.state.cols) {
    const r = (m.a / c | 0) + 1, k = m.a % c + 1; if (m.tap) return `Tap row ${r}, column ${k}`;
    const d = m.b - m.a; return `Row ${r}, column ${k}: swipe ${d === 1 ? 'right' : d === -1 ? 'left' : d > 0 ? 'down' : 'up'}`;
  }
  function render() {
    const R = S.result, box = $('others'); let head = 'Waiting for a board', why = '';
    if (S.trouble) { head = S.trouble.head; why = S.trouble.why; }
    else if (S.source === 'live' && !S.grid && S.lostAt) { head = 'Board covered'; why = 'I’ll carry on when it’s back.'; }
    else if (S.busy) head = 'Thinking…';
    else if (R && !R.moves.length) { head = 'No moves available'; why = 'The game should shuffle the board.'; }
    else if (R) { const m = R.moves[S.pick]; head = say(m); why = E.explain(m); const n = R.moves[1]; if (!S.pick && n && n.alive && m.value - n.value < 1.5 * Math.hypot(m.se, n.se)) why += '. Nearly tied with the next move.'; else why += '.'; const f = E.followUp(m); if (f && !(R.last && R.finish && R.depth < 2)) why += ` Likely next: ${say(f).replace('Row', 'row').replace(':', ',')}.`;  }
    else if (S.grid && S.source) head = 'Watching the board';
    if (S.frozen && !S.trouble && S.source === 'live') why += ' (The shared picture hasn’t changed for a while. If your game has moved on, share it again.)';
    $('move').textContent = head; $('why').textContent = why; const show = R && R.moves.length > 1; $('otherbox').hidden = !show;
    if (show) { const top = Math.max(1, R.moves[0].value); box.replaceChildren(...R.moves.slice(0, 5).map((m, i) => { const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('small'), bar = document.createElement('span'); b.append(`${i + 1}. ${say(m)}`); s.textContent = E.explain(m) + (m.ahead && m.ahead.n >= 60 ? `. Chance to win ${pct(E.chance(m.ahead, S.movesLeft || 10))}` : ''); bar.className = 'bar'; bar.style.width = Math.max(3, Math.min(100, 100 * m.value / top)) + '%'; b.append(s, bar); if (i === S.pick) b.style.color = 'var(--hot)'; b.onclick = () => { S.pick = i; render(); }; li.append(b); return li; })); }
    if (S.cells && S.grid && !S.box && !S.trouble && S.source) {
      const un = S.cells.filter(c => c.conf < 0.6).length;
      if (S.misread && R) status('There’s already a match on the board I read, so a square may be misread. Turn on “Show what I read” and click it to fix.', true);
      else if (un) status(`Not sure about ${un} square${un > 1 ? 's' : ''} (dashed). Click ${un > 1 ? 'one' : 'it'} to tell me what it is.`, true);
      else if (R || S.busy) status(`Reading a ${S.grid.cols} × ${S.grid.rows} board.` + (R ? ` Compared ${R.moves.length} moves over ${R.moves.reduce((a, m) => a + m.sims, 0)} simulated futures.` : ''));
    }
    oddsUI(); powerUI();
    if (Rec.on) Rec.says($('move').textContent + ' | ' + $('status').textContent);
    draw();
  }
  function arrow(x, a, b, g, ink = '#ff2f8e') {
    const at = i => [g.x + (i % g.cols + 0.5) * g.pw, g.y + ((i / g.cols | 0) + 0.5) * g.ph], [ax, ay] = at(a), [bx, by] = at(b), u = Math.min(g.pw, g.ph), t = Math.atan2(by - ay, bx - ax);
    const ring = (i, col) => { const [cx, cy] = at(i); x.lineWidth = u * 0.13; x.strokeStyle = '#fff'; x.beginPath(); x.roundRect(cx - g.pw * 0.47, cy - g.ph * 0.47, g.pw * 0.94, g.ph * 0.94, u * 0.2); x.stroke(); x.lineWidth = u * 0.075; x.strokeStyle = col; x.stroke(); };
    ring(b, ink); ring(a, ink); if (a === b) return;
    const L = Math.hypot(bx - ax, by - ay); x.save(); x.translate(ax, ay); x.rotate(t); x.beginPath(); x.moveTo(-u * 0.12, -u * 0.1); x.lineTo(L - u * 0.12, -u * 0.1); x.lineTo(L - u * 0.12, -u * 0.27); x.lineTo(L + u * 0.27, 0); x.lineTo(L - u * 0.12, u * 0.27); x.lineTo(L - u * 0.12, u * 0.1); x.lineTo(-u * 0.12, u * 0.1); x.closePath(); x.lineJoin = 'round'; x.lineWidth = u * 0.14; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = ink; x.fill(); x.restore();
  }
  const COOL = '#00a3e8'; // power-ups are blue, like the game's own buttons
  function mark(x, m, g) {
    if (m.a < 0) return; if (m.use === 'switch') return arrow(x, m.a, m.b, g, COOL); arrow(x, m.a, m.a, g, COOL); const u = Math.min(g.pw, g.ph), cx = g.x + (m.a % g.cols + 0.5) * g.pw, cy = g.y + ((m.a / g.cols | 0) + 0.5) * g.ph, up = m.b === E.SV;
    const line = (w, c) => { x.lineWidth = w; x.strokeStyle = c; x.lineCap = 'round'; x.beginPath(); if (m.use === 'hammer') { x.arc(cx, cy, u * 0.17, 0, 7); x.moveTo(cx, cy - u * 0.3); x.lineTo(cx, cy + u * 0.3); x.moveTo(cx - u * 0.3, cy); x.lineTo(cx + u * 0.3, cy); } else for (const d of [-0.18, 0, 0.18]) { x.moveTo(up ? cx + d * u : cx - u * 0.28, up ? cy - u * 0.28 : cy + d * u); x.lineTo(up ? cx + d * u : cx + u * 0.28, up ? cy + u * 0.28 : cy + d * u); } x.stroke(); x.lineCap = 'butt'; }; line(u * 0.13, '#fff'); line(u * 0.065, COOL);
  }
  const tag = c => (c.p === E.HOLE ? '' : (c.lock === 1 ? '⛓' : c.lock === 2 ? '▣' : '') + (c.p === E.BOMB ? '✺' : c.p === E.UNKNOWN ? '?' : c.p < 64 ? ['', '≡', '|||', '▢', '><>'][E.specOf(c.p)] : { [E.T.FROST]: 'F' + E.layersOf(c.p), [E.T.SWIRL]: '@', [E.T.CHOC]: 'C', [E.T.INGR]: '↓', [E.T.GUM]: 'G' + E.layersOf(c.p), [E.T.TOFFEE]: 'T' + E.layersOf(c.p), [E.T.MACHINE]: 'M' }[E.typeOf(c.p)] || '#'));
  function paint(cv, marks) {
    const x = cv.getContext('2d'); if (cv.width !== crop.width || cv.height !== crop.height) { cv.width = crop.width; cv.height = crop.height; } x.filter = S.whole ? 'grayscale(1)' : 'none'; x.drawImage(crop, 0, 0); x.filter = 'none'; const g = S.local, u = Math.min(g.pw, g.ph);
    if (marks) S.cells.forEach((c, i) => {
      const X = g.x + i % g.cols * g.pw, Y = g.y + (i / g.cols | 0) * g.ph;
      if (S.marks[i] && S.marks[i].target) { x.strokeStyle = '#fff'; x.lineWidth = u * 0.05; x.beginPath(); x.arc(X + g.pw / 2, Y + g.ph / 2, u * 0.4, 0, 7); x.stroke(); }
      if (c.conf < 0.6) { x.setLineDash([u * 0.12, u * 0.08]); x.strokeStyle = '#ffd76b'; x.lineWidth = u * 0.06; x.strokeRect(X + 3, Y + 3, g.pw - 6, g.ph - 6); x.setLineDash([]); }
      if (S.show && !S.whole) { if (c.p === E.HOLE) { x.fillStyle = '#000a'; x.fillRect(X, Y, g.pw, g.ph); return; } const t = tag(c), w = u * (t ? 0.24 + 0.17 * [...t].length : 0.3); x.fillStyle = '#160c1ae0'; x.beginPath(); x.roundRect(X + 2, Y + 2, w + u * 0.12, u * 0.34, u * 0.1); x.fill(); x.fillStyle = HEX[E.colorOf(c.p)] || '#fff'; x.beginPath(); x.arc(X + u * 0.18, Y + u * 0.18, u * 0.1, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = `700 ${u * 0.24}px system-ui`; x.fillText(t, X + u * 0.31, Y + u * 0.27); if (c.jelly) { x.fillStyle = '#9fc4ff'; x.fillRect(X + 4, Y + g.ph - u * 0.1, (g.pw - 8) * (c.jelly > 1 ? 1 : 0.5), u * 0.07); } }
    });
    if (marks && S.show && !S.whole && S.state && S.state.belt) S.state.belt.forEach((j, i) => { if (j < 0) return; const X = g.x + (i % g.cols + 0.5) * g.pw, Y = g.y + ((i / g.cols | 0) + 0.88) * g.ph, near = Math.abs(j - i) === 1 || Math.abs(j - i) === g.cols, t = near ? Math.atan2((j / g.cols | 0) - (i / g.cols | 0), j % g.cols - i % g.cols) : 0; x.save(); x.translate(X, Y); x.rotate(t); x.strokeStyle = '#4fe3ff'; x.lineWidth = u * 0.06; x.beginPath(); if (near) { x.moveTo(-u * 0.06, -u * 0.08); x.lineTo(u * 0.05, 0); x.lineTo(-u * 0.06, u * 0.08); } else x.arc(0, 0, u * 0.06, 0, 7); x.stroke(); x.restore(); });
    if (S.result && S.result.moves.length && !S.trouble) { const m = S.result.moves[S.pick], o = shownPower(); arrow(x, m.a, m.b, g); if (o) mark(x, o.m, g); }
    if (marks && F) { const X = g.x + F.i % g.cols * g.pw, Y = g.y + (F.i / g.cols | 0) * g.ph; x.lineWidth = u * 0.1; x.strokeStyle = '#1b0f20'; x.strokeRect(X + 2, Y + 2, g.pw - 4, g.ph - 4); x.lineWidth = u * 0.055; x.strokeStyle = '#fff'; x.strokeRect(X + 2, Y + 2, g.pw - 4, g.ph - 4); }
  }
  function draw() {
    if (F && (!S.source || !S.grid || S.box)) { F = null; fixUI(); }
    if (!S.source) { view.hidden = true; $('welcome').hidden = false; $('tools').hidden = true; drawPop(); return; }
    if (!S.box && !S.grid && S.lostAt && performance.now() - S.lostAt < 10000) { drawPop(); return; } // a popup: leave the last picture up instead of jumping to the whole window
    if (S.box || !S.grid) { const [w, h] = size(); if (!w) return; view.width = w; view.height = h; const x = view.getContext('2d'); if (S.whole) x.filter = 'grayscale(1)'; x.drawImage(src(), 0, 0); x.filter = 'none'; const b = S.box; if (b && b.w) { const C = +$('mc').value || 9, R = +$('mr').value || 9; x.strokeStyle = '#ff2f8e'; x.lineWidth = Math.max(2, w / 500); for (let i = 0; i <= C; i++) { x.beginPath(); x.moveTo(b.x + b.w * i / C, b.y); x.lineTo(b.x + b.w * i / C, b.y + b.h); x.stroke(); } for (let i = 0; i <= R; i++) { x.beginPath(); x.moveTo(b.x, b.y + b.h * i / R); x.lineTo(b.x + b.w, b.y + b.h * i / R); x.stroke(); } } drawPop(); return; }
    if (F && S.cells) { const c = S.cells[F.i]; if (!c) closeFix(); else if (F.shown !== c.p + '/' + c.lock + '/' + c.jelly) fixUI(); }
    paint(view, true); drawPop();
  }

  // ---- what changed since the last board (only that one board is kept, in memory) ----
  const snap = () => { const st = S.state; return { rows: st.rows, cols: st.cols, p: st.p.slice(), lock: st.lock.slice(), jelly: st.jelly.slice(), target: st.target.slice(), ...(st.feed && { feed: st.feed.slice() }), ...(st.exits && { exits: st.exits.slice() }), ...(st.belt && { belt: st.belt.slice() }), movesLeft: S.head && S.head.live ? S.head.moves : S.movesLeft }; };
  const forget = () => { S.ever = {}; S.stay = {}; S.bare = null; S.frame = null; S.links = {}; S.under = 0; S.counted = false; S.level = null; S.key = read(); }; // a new level: which squares exist is its own, even if the last one had the same size
  function follow() { // called once per settled board, just before asking for its best move
    const shown = S.head && S.head.live; let t = snap();
    const had = S.prev, { step, fish } = R.follow(had, t, S.away); S.away = false;
    if (step === 'new' && had && S.source === 'live' && !Object.keys(S.marks).length) { forget(); S.solved = S.key; S.solvedP = S.state.p.slice(); t = snap(); }
    if (step === 'next' && had && S.arrows) S.links = R.watchBelts(S.arrows, S.links, had, t); // which belt feeds which
    if (!S.bare) S.bare = S.cells.map((c, i) => c.p === E.HOLE && c.conf > 0.9 && !S.ever[i]); // the level's first settled board shows where its gaps are
    if (step === 'new') { S.fishYes = S.fishNo = 0; S.hues = null; if (had) { S.odds = null; S.lastNeed = {}; S.only = 0; } } if (step !== 'same' && S.odds) { if (S.odds.fresh) S.odds.was = S.odds.p; } if (S.odds) S.odds.fresh = false; if (fish > 0) S.fishYes++; if (fish < 0) S.fishNo++;
    if (fish && prefs.auto) { const rule = R.fishRule(S.fishYes, S.fishNo); if (rule !== null) prefs.fish = $('fish').checked = rule; }
    if (shown && performance.now() - S.head.live < 3000) { /* the game shows the number */ } else if (step === 'new' && had) setMoves(null); else if (step === 'next' && S.movesLeft) setMoves(S.movesLeft - 1 || null);
    t.movesLeft = S.movesLeft; S.prev = t;
    if (Rec.on) Rec.board(step, { rows: t.rows, cols: t.cols, p: [...t.p], lock: [...t.lock], jelly: [...t.jelly], target: [...t.target], ...(t.feed && { feed: [...t.feed] }), ...(t.exits && { exits: [...t.exits] }), ...(t.belt && { belt: [...t.belt] }), movesLeft: t.movesLeft, conf: S.cells.map(c => Math.round(c.conf * 100)), taught: S.cells.flatMap((c, i) => (c.taught ? [i] : [])), options: solveOptions(), prefs: structuredClone(prefs), header: shown ? { moves: S.head.moves, goals: S.head.goals.map(k => ({ goal: k.goal, color: k.color, count: k.count, v: [...k.v].map(Math.round) })) } : null, strip: Rec.strip(strip) }, crop, S.local);
  }

  // ---- recording: only between Record and Stop, and only into the file the player saves ----
  function recUI() {
    const d = Rec.data, n = d ? d.games.reduce((a, g) => a + g.turns.filter(t => t.step !== 'same').length, 0) : 0, done = d && !Rec.on;
    $('rec').hidden = !!done; $('rec').textContent = Rec.on ? 'Stop recording' : 'Start recording'; $('rec').classList.toggle('main', Rec.on); $('recdone').hidden = !done; $('recdot').hidden = !Rec.on;
    $('recsay').textContent = Rec.on ? `Recording: ${n} board${n === 1 ? '' : 's'}, ${(Rec.bytes / 1.37e6).toFixed(1)} MB${S.source === 'live' ? '' : '. Share your game window to begin.'}` : done ? (n ? 'Recording stopped. Tell me how it went, then save the file.' : 'Nothing was recorded, because no board was in sight.') : 'Off. Nothing is kept unless you start a recording.';
    if (pip) pip.document.querySelector('i').hidden = !Rec.on;
    if (!done) return; $('recsave').hidden = $('recnotes').hidden = !n;
    $('recgames').replaceChildren(...d.games.map((g, i) => { const w = document.createElement('div'), h = document.createElement('p'), c = document.createElement('div'); h.className = 'hint'; h.textContent = `${d.games.length > 1 ? `Level ${i + 1} (${g.turns.length} boards)` : 'The level'}: how did it end?`; c.className = 'chips'; chips(c, [['won', 'Won'], ['lost', 'Lost'], ['', 'Didn’t finish']], k => k === g.result, k => { g.result = k; }); w.append(h, c); return w; }));
  }
  $('rec').onclick = () => { if (Rec.on) Rec.stop(); else { Rec.start({ app: APP, settings: structuredClone(prefs) }); S.recSaved = false; S.prev = null; S.away = false; stale(); S.result = null; $('recnote').value = ''; } recUI(); };
  $('recsave').onclick = () => {
    const d = Rec.data, at = new Date(d.started), two = n => String(n).padStart(2, '0'), a = document.createElement('a'); d.note = $('recnote').value; const url = URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' }));
    a.href = url; a.download = `candy-game-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000); S.recSaved = true; $('recsay').textContent = `Saved as ${a.download} in your downloads. Give that file to Claude.`;
  };
  $('recdrop').onclick = () => { Rec.discard(); S.recSaved = false; recUI(); };
  addEventListener('beforeunload', e => { if (Rec.on || (Rec.data && Rec.data.games.length && !S.recSaved)) e.preventDefault(); }); // an unsaved recording would be lost
  setInterval(() => { if (Rec.on) recUI(); }, 1000);

  // ---- always-on-top window ----
  let pip = null;
  function drawPop() { if (!pip) return; const d = pip.document, c = d.querySelector('canvas'); const on = S.grid && S.cells && S.source; c.style.display = on ? '' : 'none'; if (on) paint(c, false); d.querySelector('b').textContent = $('move').textContent; d.querySelector('p').textContent = $('why').textContent; d.getElementById('odds').textContent = S.odds ? 'Chance to beat this level: ' + pct(S.odds.p) + (S.odds.fresh ? '' : ' …') : ''; { const o = shownPower(), e = d.getElementById('power'); e.hidden = !(o && o.use); if (o && o.use) e.textContent = $('powersay').textContent; } d.querySelector('button').hidden = !!S.source; }
  $('pop').onclick = async () => {
    if (pip) { pip.close(); return; }
    try { pip = await documentPictureInPicture.requestWindow({ width: 340, height: 470 }); } catch (e) { return status('The pop-out couldn’t open: ' + e.message, true); }
    pip.document.body.innerHTML = '<style>body{margin:0;background:#150d19;color:#f6ecf6;font:14px/1.35 system-ui;display:flex;flex-direction:column;height:100vh}canvas{min-height:0;flex:1;width:100%;object-fit:contain}div{padding:8px 12px 12px}b{font-size:18px;display:block}p{margin:3px 0 0;color:#cdbbd2;font-size:13px}</style><canvas></canvas><div><u id="odds" style="display:block;text-decoration:none;font-weight:700;color:#8fdcff;margin-bottom:2px"></u><i hidden style="font-style:normal;float:right;color:#ff7a7a;font-size:13px">● Recording</i><b></b><p></p><p id="power" hidden style="background:#003e5c;color:#d8f3ff;padding:7px 10px;border-radius:9px;margin-top:8px;font-weight:600"></p><button hidden style="font:inherit;font-weight:600;margin-top:8px;padding:8px 14px;border:0;border-radius:10px;background:#ff5fa6;color:#2b0a1b">Share again</button></div>'; pip.document.querySelector('button').onclick = share;
    $('pop').textContent = 'Close pop-out'; pip.addEventListener('pagehide', () => { pip = null; $('pop').textContent = 'Pop out on top'; }); drawPop(); recUI();
  };

  // ---- set the board by hand ----
  const point = e => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) * view.width / r.width, (e.clientY - r.top) * view.height / r.height]; };
  $('manual').onclick = () => { const g = S.grid; S.box = g ? { x: g.x, y: g.y, w: g.cols * g.pw, h: g.rows * g.ph } : { x: 0, y: 0, w: 0, h: 0 }; if (g) { $('mc').value = g.cols; $('mr').value = g.rows; } $('manualbar').hidden = false; draw(); };
  $('mc').oninput = $('mr').oninput = () => draw();
  const endManual = () => { S.box = null; S.drag = null; $('manualbar').hidden = true; };
  $('mcancel').onclick = () => { endManual(); draw(); };
  $('muse').onclick = () => { const b = S.box, C = Math.round(+$('mc').value), R = Math.round(+$('mr').value); if (!(b.w > 40 && b.h > 40 && C >= 3 && C <= 11 && R >= 3 && R <= 11)) return status('Drag a box around the board and set 3 to 11 rows and columns.', true); endManual(); adopt({ x: b.x, y: b.y, pw: b.w / C, ph: b.h / R, cols: C, rows: R }, true); if (S.source === 'image') analyse(); };
  view.onpointerdown = e => { if (!S.box) return; const [x, y] = point(e); S.drag = [x, y]; S.box = { x, y, w: 0, h: 0 }; view.setPointerCapture(e.pointerId); };
  view.onpointermove = e => { if (!S.box || !S.drag) return; const [x, y] = point(e), [a, b] = S.drag; S.box = { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(x - a), h: Math.abs(y - b) }; draw(); };
  view.onpointerup = () => { S.drag = null; };

  // ---- correcting squares: a panel beside the board, so every square stays in reach; each choice applies at once ----
  const T = E.T;
  const OTHER = [[E.BOMB, 'Color bomb'], [T.SWIRL + 1, 'Licorice swirl'], [T.INGR + 1, 'Dragon or ingredient'], ...[1, 2, 3, 4, 5].map(n => [T.FROST + n, 'Frosting ' + n]), [T.CHOC + 1, 'Chocolate'], [T.CHOC + 2, 'Dark chocolate'], ...[1, 2, 3, 4, 5].map(n => [T.TOFFEE + n, 'Toffee swirl ' + n]), [T.CAKE + 2, 'Cake bomb'], ...[1, 2, 3, 4, 5].map(n => [T.GUM + n, 'Bubblegum ' + n]), [T.SHELL + 3, 'Licorice shell'], [T.MACHINE + 1, 'Candy machine'], [T.OTHER + 1, 'Other blocker'], [E.HOLE, 'Not part of the board']];
  for (const [p, label] of OTHER) $('fother').add(new Option(label, p));
  const named = c => (c.p === E.EMPTY ? 'empty' : c.p === E.UNKNOWN ? 'not sure' : c.p < 64 ? E.pieceName(c.p) : (OTHER.find(o => o[0] === c.p) || [0, 'blocker'])[1].toLowerCase()) + (c.lock === 1 ? ' under a licorice lock' : c.lock ? ' in marmalade or honey' : '');
  function change(what) { Rec.event('fix', { square: F && F.i, ...what }); // what: any of p, lock, jelly, target
    const c = S.cells && S.cells[F.i]; if (!c) return; const k = S.marks[F.i] || (S.marks[F.i] = { ever: S.ever[F.i] });
    if ('p' in what || 'lock' in what) {
      const p = what.p ?? c.p, lock = p === E.HOLE ? 0 : what.lock ?? c.lock, v = Uint8Array.from(c.v, Math.round); k.fix = { p, lock, v, gone: 0 };
    }
    if ('jelly' in what) { k.jellyWas = k.jelly === undefined ? c.jelly : k.jellyWas; k.jelly = what.jelly; }
    if ('target' in what) k.target = what.target;
    redo();
  }
  const twins = ({ p, lock, v }) => S.cells.filter((c, i) => i !== F.i && !(S.marks[i] && S.marks[i].fix) && (c.p !== p || c.lock !== lock) && V.apart(v, c.v) < 9).length; // squares that look the same but are read differently
  // When you move on from a square, keep what it looked like until the page closes, so it’s read right next time. If that would also change other squares on this board, only do it when asked.
  function learn(all) {
    const k = F && S.cells && S.marks[F.i]; if (!k || !k.fix || (!all && twins(k.fix))) return; const { p, lock, v } = k.fix, raw = V.look(v), n = S.lessons.length;
    S.lessons = S.lessons.filter(l => V.apart(v, l.v) > 9); const same = raw.p === p && raw.lock === lock && raw.conf > 0.6; if (same && S.lessons.length === n) return;
    if (!same) { S.lessons.push({ p, lock, v }); if (S.lessons.length > 200) S.lessons.shift(); } if (S.source === 'live') stale(); else { S.key = read(); stale(); S.result = null; solveIfNeeded(); }
  }
  function redo() { S.key = read(); stale(); S.result = null; S.odd = 9; if (S.source === 'image') solveIfNeeded(); render(); fixUI(); }
  function fixUI() {
    const c = F && S.cells && S.cells[F.i]; $('fix').hidden = !c; $('desk').classList.toggle('editing', !!c); if (!c) return;
    const g = S.local, candy = E.isCandy(c.p), col = candy ? c.p & 7 : 0, sp = candy ? c.p >> 3 : -1, k = S.marks[F.i] || {}; if (col) F.col = col;
    $('fixpic').getContext('2d').drawImage(crop, g.x + F.i % g.cols * g.pw, g.y + (F.i / g.cols | 0) * g.ph, g.pw, g.ph, 0, 0, 64, 64);
    $('fixtitle').textContent = `Row ${(F.i / g.cols | 0) + 1}, column ${F.i % g.cols + 1}`; $('fixnow').textContent = 'I read: ' + named(c) + (k.fix ? ' (your correction)' : c.conf < 0.6 ? ' (not sure)' : ''); F.shown = c.p + '/' + c.lock + '/' + c.jelly;
    chips($('fcolor'), NAMES.slice(1).map((n, i) => [i + 1, n[0].toUpperCase() + n.slice(1), HEX[i + 1]]), q => q === col, q => change({ p: Math.max(0, sp) * 8 + q }));
    chips($('fspec'), [[0, 'Plain'], [1, 'Stripes ≡'], [2, 'Stripes |||'], [3, 'Wrapped'], [4, 'Fish']], q => q === sp, q => change({ p: q * 8 + (col || F.col || 1) }));
    $('fother').value = OTHER.some(o => o[0] === c.p) ? c.p : '';
    chips($('flock'), [[0, 'Nothing'], [1, 'Licorice lock'], [2, 'Marmalade or honey']], q => q === Math.min(2, c.lock), q => change({ lock: q }));
    chips($('fjelly'), [[0, 'None'], [1, '1 layer'], [2, '2 layers']], q => q === c.jelly, q => change({ jelly: q }));
    chips($('ftarget'), [[false, 'Normal'], [true, 'Go for this square']], q => q === !!k.target, q => change({ target: q }));
    const n = k.fix ? twins(k.fix) : 0; $('fall').hidden = !n; $('fall').textContent = n > 1 ? `Same for the ${n} that look like it` : 'Same for the one that looks like it';
    $('fundo').hidden = !(k.fix || k.jelly !== undefined || k.target);
  }
  $('fother').onchange = () => { if ($('fother').value !== '') change({ p: +$('fother').value }); };
  $('fundo').onclick = () => { const k = S.marks[F.i]; if (k && k.fix) { S.lessons = S.lessons.filter(l => V.apart(k.fix.v, l.v) > 9); } if (k) S.ever[F.i] = k.ever; delete S.marks[F.i]; redo(); };
  $('fall').onclick = () => { learn(true); redo(); };
  const closeFix = () => { learn(); F = null; fixUI(); draw(); };
  $('fdone').onclick = closeFix; addEventListener('keydown', e => { if (e.key === 'Escape' && F) closeFix(); });
  view.onclick = e => {
    if (S.box || !S.grid || !S.cells) return; const [x, y] = point(e), g = S.local, c = Math.floor((x - g.x) / g.pw), r = Math.floor((y - g.y) / g.ph); if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return;
    const i = r * g.cols + c; if (F && F.i === i) return; learn(); F = { i, col: F && F.col }; fixUI(); draw();
  };

  $('share').onclick = $('share2').onclick = share; $('stop').onclick = () => { stop(); status('Sharing stopped.'); };
  $('again').onclick = () => { S.away = true; S.lastFind = 0; adopt(null); render(); };
  $('open').onclick = () => $('file').click(); $('file').onchange = () => { openImage($('file').files[0]); $('file').value = ''; };
  $('show').onclick = () => { S.show = !S.show; $('show').setAttribute('aria-pressed', S.show); $('show').textContent = S.show ? 'Hide what I read' : 'Show what I read'; draw(); };
  $('clear').onclick = () => { for (const i in S.marks) S.ever[i] = S.marks[i].ever; S.marks = {}; stale(); if (S.source === 'image') analyse(); };
  addEventListener('paste', e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])].find(q => q.type.startsWith('image/')); if (f) openImage(f); });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); openImage(e.dataTransfer.files[0]); });
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) $('unsupported').hidden = false;
  recUI(); oddsUI(); powerUI();
  window.__candy = S; // handy for the end-to-end test
})();

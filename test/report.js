// Judges a recorded game: reading, advice, the player's moves, outcome, and hiccups.
// usage: node report.js candy-game-….json OUTDIR [rounds]   (needs playwright for the picture checks)
const fs = require('fs'), path = require('path'), E = require('../src/engine.js'), R = require('../src/review.js');
const [, , file, outDir = 'report', rounds = 60] = process.argv, D = JSON.parse(fs.readFileSync(file, 'utf8')); fs.mkdirSync(outDir, { recursive: true });
const state = t => { const s = E.makeState(t.rows, t.cols); for (const k of ['p', 'lock', 'jelly', 'target']) s[k].set(t[k]); return s; };
const sec = t => (t / 1000).toFixed(1) + 's', at = (i, c) => `r${(i / c | 0) + 1}c${i % c + 1}`, mv = (m, c) => (m ? `${at(m.a, c)}>${at(m.b, c)}` : '?'), same = (x, y) => x && y && ((x.a === y.a && x.b === y.b) || (x.a === y.b && x.b === y.a)), pct = (a, b) => (b ? `${a}/${b} (${Math.round(100 * a / b)}%)` : 'none');
const med = a => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);
console.log(`Recorded with version ${D.app}, ${D.started}, lasted ${sec(D.lasted || 0)}. Note: ${D.note || '(none)'}`);

(async () => {
  let page = null, browser; try { const { chromium } = require('playwright'); browser = await chromium.launch(); page = await browser.newPage(); await page.goto('file://' + path.join(__dirname, '../candy-optimizer.html')); } catch (e) { console.log('no browser, so pictures are not checked:', e.message.split('\n')[0]); }
  // Reads the recorded picture again with today's reader and draws what was read on top of it.
  const reread = (t, marks) => page.evaluate(async ([t, marks]) => {
    const im = new Image(); im.src = t.picture; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const pw = im.width / (t.cols + 0.2), ph = im.height / (t.rows + 0.2), g = { x: 0.1 * pw, y: 0.1 * ph, pw, ph, rows: t.rows, cols: t.cols }, B = Vision.readBoard(x.getImageData(0, 0, c.width, c.height), g);
    const k = 1.6, o = document.createElement('canvas'); o.width = im.width * k; o.height = im.height * k; const y = o.getContext('2d'); y.drawImage(im, 0, 0, o.width, o.height); y.font = '600 15px sans-serif'; const names = Engine.show({ rows: t.rows, cols: t.cols, p: t.p, lock: t.lock, jelly: t.jelly }).split('\n').map(l => l.trim().split(/\s+/));
    for (let i = 0; i < t.p.length; i++) { const X = (g.x + i % t.cols * pw) * k, Y = (g.y + (i / t.cols | 0) * ph) * k, n = names[i / t.cols | 0][i % t.cols]; y.fillStyle = '#000b'; y.fillRect(X + 2, Y + 2, y.measureText(n).width + 6, 18); y.fillStyle = t.conf[i] < 60 ? '#ffd76b' : '#fff'; y.fillText(n, X + 5, Y + 16); if (marks.includes(i)) { y.strokeStyle = '#ff3030'; y.lineWidth = 4; y.strokeRect(X + 3, Y + 3, pw * k - 6, ph * k - 6); } }
    return { p: B.map(b => b.p), lock: B.map(b => b.lock), pic: o.toDataURL('image/jpeg', 0.85) };
  }, [t, marks]);

  D.games.forEach((g, n) => { g.n = n + 1; });
  for (const g of D.games) {
    // one entry per turn: a board that was read again replaces the first reading, but keeps the first advice the player saw
    const T = []; for (const t of g.turns) { const l = T[T.length - 1]; if (t.step === 'same' && l) { l.again = (l.again || 0) + 1; T[T.length - 1] = { ...t, t0: l.t0, again: l.again, first: l.first || l.advice }; } else T.push({ ...t, t0: t.t }); }
    console.log(`\n===== Level ${g.n}: ${T.length} boards, ended "${g.result || 'not said'}" =====`); const c = T[0].cols, S = { followed: 0, told: 0, best: 0, bot: 0, graded: 0, lowSq: 0, sq: 0, changed: 0, odd: 0, known: 0, fixed: new Set() }, misses = [], hard = [];
    const H = T.map(t => t.header && t.header.moves); console.log('goals read:', JSON.stringify([...new Set(T.map(t => (t.header ? t.header.goals.map(k => k.goal || k.color || '?').join('+') : 'not seen')))]), '| moves read:', H.map(m => m ?? '-').join(' ')); T.forEach((t, i) => { if (i && H[i] !== null && H[i - 1] !== null && ![0, 1].includes(H[i - 1] - H[i])) console.log(`  moves jump at board ${i + 1}: ${H[i - 1]} -> ${H[i]}`); });
    for (let i = 0; i < T.length; i++) {
      const t = T[i], next = T[i + 1], odd = []; t.sq = t.p.filter(p => p !== E.HOLE).length; S.sq += t.sq; const low = t.conf.map((v, k) => (v < 60 && t.p[k] !== E.HOLE ? k : -1)).filter(k => k >= 0); S.lowSq += low.length; t.taught.forEach(k => S.fixed.add(k));
      let line = `${String(i + 1).padStart(2)} ${sec(t.t0).padStart(7)} moves ${t.movesLeft ?? '-'}`; const s = state(t), adv = t.first || t.advice, top = adv && adv.moves[0];
      if (next) { // which move was played? then: does the rest of the board follow from it?
        const m = R.identify(t, next, top); S.known += !!m; t.played = m;
        if (m && !m.likely) { const q = E.sureValue(s, m, E.options(s, { ...t.options, fishFromSquare: t.options.fishFromSquare })).t; for (let k = 0; k < q.p.length; k++) if (q.p[k] !== E.UNKNOWN && q.p[k] !== E.EMPTY && next.p[k] !== E.UNKNOWN && next.p[k] !== E.EMPTY && q.p[k] !== next.p[k]) odd.push(k); S.odd += odd.length; }
      }
      if (t.played && top) { S.told++; S.followed += same(top, t.played); }
      if (top) { // a slower, more careful look than the player got
        const r = E.solve(s, { ...t.options, timeMs: 0, rounds: +rounds }), best = r.moves[0], find = m => m && r.moves.find(x => same(x, m)), mine = find(t.played), bot = find(top), close = m => m && best.value - m.value < 2 * Math.hypot(best.se, m.se); S.graded++; S.bot += !!close(bot); if (mine) { S.best += !!close(mine); if (!close(mine)) misses.push({ i: i + 1, lost: best.value - mine.value, mine, best }); } if (bot && !close(bot)) hard.push({ i: i + 1, lost: best.value - bot.value, bot, best });
        line += ` | bot ${mv(top, c)} (${r.moves.length} legal) played ${mv(t.played, c)}${same(top, t.played) ? (t.played.likely ? ' = (likely)' : ' =') : ''} careful ${mv(best, c)}`;
      }
      if (page && t.picture) { const q = await reread(t, [...odd, ...low]); const diff = q.p.map((p, k) => (p !== t.p[k] && t.p[k] !== E.EMPTY && !t.taught.includes(k) ? `${at(k, c)}:${t.p[k]}->${p}` : 0)).filter(Boolean); S.changed += diff.length; fs.writeFileSync(path.join(outDir, `g${g.n}_${String(i + 1).padStart(2, '0')}.jpg`), Buffer.from(q.pic.split(',')[1], 'base64')); if (diff.length) line += ` | reads differently now: ${diff.slice(0, 5).join(' ')}`; }
      if (low.length) line += ` | unsure of ${low.map(k => at(k, c)).slice(0, 5).join(' ')}`; if (odd.length) line += ` | not explained by the move (a cascade or a misread): ${odd.map(k => at(k, c)).slice(0, 6).join(' ')}`; if (t.again) line += ` | read ${t.again + 1}x`; console.log(line);
    }
    const wait = T.filter(t => (t.first || t.advice)).map(t => (t.first || t.advice).t - t.t0);
    console.log(`Reading: unsure of ${pct(S.lowSq, S.sq)} squares, corrected by hand ${S.fixed.size}, read differently now ${S.changed}, squares the played move doesn't explain (cascades count too) ${S.odd}`);
    console.log(`Advice: given on ${pct(T.filter(t => t.first || t.advice).length, T.length)} boards, thinking ${med(wait)} ms; a careful look agrees with it on ${pct(S.bot, S.graded)}`); hard.sort((a, b) => b.lost - a.lost).slice(0, 3).forEach(h => console.log(`  bot slip at board ${h.i}: ${mv(h.bot, c)} worth ${h.lost.toFixed(1)} less than ${mv(h.best, c)}`));
    console.log(`Player: move known on ${pct(S.known, T.length - 1)}, followed the bot ${pct(S.followed, S.told)}`); misses.sort((a, b) => b.lost - a.lost).slice(0, 5).forEach(h => console.log(`  board ${h.i}: played ${mv(h.mine, c)}, worth ${h.lost.toFixed(1)} less than ${mv(h.best, c)}`));
    const l = state(T[T.length - 1]), G = T[T.length - 1].options.goals; console.log(`Goal pieces left on the last board: ${G.map(k => `${k} ${E.remaining(l, [k])}`).join(', ') || 'no goal set'} (at the start ${G.map(k => E.remaining(state(T[0]), [k])).join(', ')})`);
  }
  const ev = D.events, by = {}; for (const e of ev) by[e.type] = (by[e.type] || 0) + 1; console.log('\nEvents', JSON.stringify(by)); for (const e of ev) if (e.type === 'stall' || (e.type === 'says' && /covered|paused|stopped|can’t see/i.test(e.text))) console.log(' ', sec(e.t), e.type, e.ms ? e.ms + ' ms' : e.text.slice(0, 110));
  let n = 0; for (const e of ev) if (e.picture) fs.writeFileSync(path.join(outDir, `${e.type}_${String(++n).padStart(3, '0')}_${sec(e.t)}.jpg`), Buffer.from(e.picture.split(',')[1], 'base64')); for (const g of D.games) if (g.turns[0].strip) fs.writeFileSync(path.join(outDir, `g${g.n}_header.jpg`), Buffer.from(g.turns[0].strip.split(',')[1], 'base64'));
  console.log('pictures in', outDir); if (browser) await browser.close();
})();

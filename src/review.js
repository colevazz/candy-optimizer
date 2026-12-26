// Review: compares a board with the one just before it: same turn, next turn or a new level, and whether 2x2 squares make fish. No DOM.
const Review = (() => {
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const known = p => p !== E.UNKNOWN && p !== E.EMPTY && p !== E.HOLE;
  const board = t => { const s = E.makeState(t.rows, t.cols); for (const k of ['p', 'lock', 'jelly', 'target']) s[k].set(t[k]); for (const k of ['feed', 'exits']) if (t[k]) s[k] = Uint8Array.from(t[k]); return s; };

  // Tries every legal move, with and without the 2x2 fish rule, and keeps the one whose result looks most like the next board.
  // Refills are random, so squares that fell in from the top don't count for or against.
  function identify(a, b, hint /* the move the bot advised: it wins a near tie */) {
    const A = board(a), found = [];
    for (const fish of [true, false]) {
      const opt = E.options(A, { fishFromSquare: fish });
      for (const m of E.legalMoves(A, opt)) {
        const luck = E.isSpecial(A.p[m.a]) || E.isSpecial(A.p[m.b]) ? 12 : 1; // a fish picks its own target, so try several
        for (let k = 0; k < luck; k++) {
        const q = E.sureValue(A, m, opt, 99 + k).t.p; let yes = 0, no = 0, still = 0;
        for (let i = 0; i < q.length; i++) if (known(q[i]) && known(b.p[i])) { if (q[i] === b.p[i]) yes++; else no++; still += a.p[i] === b.p[i] ? 1 : -1; }
        let e = found.find(x => x.a === m.a && x.b === m.b); if (!e) found.push(e = { a: m.a, b: m.b, score: -1e9 });
        const key = fish ? 'withFish' : 'without'; e[key] = Math.max(e[key] ?? -1e9, yes - no); if (yes - no > still /* else it looks more like nothing happened there */ && yes - no > e.score) Object.assign(e, { score: yes - no, fit: yes / Math.max(1, yes + no) });
        }
      }
    }
    found.sort((x, y) => y.score - x.score); let m = found[0], n = found[1]; if (!m) return null;
    if (!(m.fit >= 0.7) || (n && m.score - n.score < 3)) { const h = hint && found.find(x => (x.a === hint.a && x.b === hint.b) || (x.a === hint.b && x.b === hint.a)); if (!h || !(h.fit >= 0.6) || m.score - h.score > 2) return null; return { a: h.a, b: h.b, fit: Math.round(h.fit * 100) / 100, fish: 0, likely: true }; }
    // did this move show whether 2x2 squares make a fish in this game?
    const f = m.fit < 0.85 ? 0 : m.without === undefined ? 1 : m.withFish === undefined || m.withFish === m.without ? 0 : m.withFish > m.without ? 1 : -1;
    return { a: m.a, b: m.b, fit: Math.round(m.fit * 100) / 100, fish: f };
  }

  const blockers = t => { let n = 0; for (let i = 0; i < t.p.length; i++) n += (t.lock[i] ? 1 : 0) + (t.p[i] >= 64 && t.p[i] < 255 ? E.layersOf(t.p[i]) : 0); return n; };
  // `away` = the board was out of sight in between. A new level always goes through the map or a popup, so without that it's the same game.
  function sameGame(a, b, away) {
    if (a.rows !== b.rows || a.cols !== b.cols) return false; let shape = 0, same = 0, all = 0;
    for (let i = 0; i < a.p.length; i++) { const x = a.p[i], y = b.p[i]; if ((x === E.HOLE && y !== E.HOLE && y !== E.EMPTY) || (y === E.HOLE && x !== E.HOLE && x !== E.EMPTY)) shape++; else if (known(x) && known(y) && (x < 64 || y < 64)) { all++; same += x === y; } }
    if (shape > 2 || blockers(b) > blockers(a) + 3) return false;
    return !away || same >= 0.55 * all;
  }

  // Extra moves were bought after running out: the counter jumps up, but what is left to clear is where it was, and no more of it. (A new try starts with everything back.)
  function carriesOn(a, b) { return a.movesLeft <= 3 && noMoreLeft(a, b, true); }
  function noMoreLeft(a, b, jelly) {
    if (a.rows !== b.rows || a.cols !== b.cols) return false; let was = 0, now = 0;
    for (let i = 0; i < a.p.length; i++) { const n = t => (t.lock[i] ? 1 : 0) + (t.p[i] >= 64 && t.p[i] < 255 && E.typeOf(t.p[i]) !== E.T.INGR && E.typeOf(t.p[i]) !== E.T.SWIRL ? E.layersOf(t.p[i]) : 0) + (jelly ? t.jelly[i] : 0), x = n(a), y = n(b); if (y > x) return false; was += x; now += y; }
    return now > 0 && was > 0;
  }

  // How board t follows board a: 'same' turn, a 'next' turn, or a 'new' level. `fish`: 1 or -1 when the move showed whether 2x2 squares make a fish.
  function follow(a, t, away) {
    const counting = a && !away && a.movesLeft && t.movesLeft && t.movesLeft <= a.movesLeft && t.movesLeft >= a.movesLeft - 2; // the game's counter ticks on: the same level, even if a present changed its picture or the game moved on to the level's next screen
    const kept = a && away && a.movesLeft && t.movesLeft && t.movesLeft <= a.movesLeft && t.movesLeft >= a.movesLeft - 2 && noMoreLeft(a, t); // a long cascade can hide the board like a popup does
    if (a && a.movesLeft !== null && t.movesLeft > a.movesLeft && carriesOn(a, t)) return { step: 'next', fish: 0 };
    if (!a || (a.movesLeft && t.movesLeft > a.movesLeft + 6 /* more than any +5 booster: a new try */) || !(counting || kept || sameGame(a, t, away))) return { step: 'new', fish: 0 };
    if (a.rows !== t.rows || a.cols !== t.cols) return { step: 'next', fish: 0 };
    let diff = 0; for (let i = 0; i < t.p.length; i++) diff += t.p[i] !== a.p[i] || t.lock[i] !== a.lock[i]; const m = diff ? identify(a, t) : null;
    return diff <= 3 && !m && !(diff && a.movesLeft && t.movesLeft === a.movesLeft - 1 /* the game counted a move */) ? { step: 'same', fish: 0 } : { step: 'next', fish: m ? m.fish : 0 };
  }
  // one odd reading shouldn't decide it: ask for three signs, and five to one
  const fishRule = (yes, no) => (yes > 2 && yes >= 5 * no ? true : no > 2 && no >= 5 * yes ? false : null);
  return { identify, sameGame, carriesOn, follow, fishRule };
})();
if (typeof module !== 'undefined') module.exports = Review;

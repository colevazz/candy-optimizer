# Candy Optimizer

Reads Candy Crush Saga from a shared window and shows the best move. It only gives advice; it never plays for you.

**Nothing is kept unless you record.** Settings, corrections and answers last until the page is closed. *Start recording* keeps boards, pictures of them, the advice, and what the page said, in memory, until *Save file* downloads them as `candy-game-….json` or *Clear recording* drops them. Popups are pictured too, cropped to the phone. Nothing is uploaded.

**Use it:** open https://colevazz.github.io/candy-optimizer/ in Chrome or Edge on a computer. Reload the page to get the newest version. Choose *Share game window*, pick the game's window or tab, then *Pop out on top*.

| File | What it does |
| --- | --- |
| `src/engine.js` | Game rules (matches, specials, combos, blockers, gravity) and the move search |
| `src/vision.js`, `src/model.js` | Finds the board, recognises each square |
| `src/header.js` | Reads moves left and the goals from the strip at the top of the game |
| `src/review.js` | Compares a board with the one before it: next turn or new level, and the 2×2 fish rule |
| `src/recorder.js` | The recording: what it holds and the pictures in it |
| `src/app.js`, `src/index.html` | Screen sharing, live loop, page |
| `build.mjs` | `node build.mjs` packs `src/` into `index.html`, the page the link serves (and `candy-optimizer.html`, the same page as a file) |
| `test/engine.test.js`, `test/review.test.js` | `node --test test/*.test.js` |
| `test/report.js` | `node test/report.js candy-game-….json OUTDIR` judges a recording: reading, advice, your moves, outcome, hiccups |
| `test/bench.js` | `node test/bench.js score 4 1` compares strategies on simulated games |
| `train/train.py` | Retrains the recogniser for squares and goal pictures from labelled screenshots (not included) |
| `train/digits.py`, `train/pack.py` | Retrains the digit reader; packs both models into `src/model.js` |

**Correcting a square:** click it. A panel opens beside the board, each choice applies at once, and any other square can be clicked next. A correction holds while the square still looks the same. If other squares look the same but are read differently, a button offers to change them too.

**New pieces:** a square the reader doesn't know shows as "not sure" rather than as a gap. When the picture is just the phone, the board is expected to be centred, so unknown pieces can't hide half of it.

**Presents and other scenery** inside the board: a gap at the start of a level stays a gap unless a piece is clearly there.

**Goals and moves left** are read from the phone game's header and set automatically (*Set this for me*). A change made by hand stays until the level's goals change. A goal picture it doesn't know is shown with a question; the button pressed is used until the page is closed. A new goal that looks a lot like a candy can be taken for that color. Orders for striped or wrapped candies count as their color, or it asks. A green tick counts as zero left. A banner that hides part of the header never changes goals already read. The older pink header (web version) isn't read. In the last three moves the search stops saving up for later and ranks moves by how often they finish the chosen goals, unless the header asks for more than the board holds.

**Looking ahead:** every legal move is played out many times with random refills, together with the two moves that look best after it (one on computers with little to spare). *Likely next* names the follow-up when at least half of those futures agree on it. The first answer takes about half a second of thinking; the rest of the time goes to the moves still in the running, and the move on screen changes only when another is clearly better. Then, while you look at the board, the best few moves are each played on to the last move of the level hundreds of times, quickly and simply. The share that finishes the level becomes the chance to win, below. If moves are nearly tied, a clear lead here decides, once, about a second in. In 99 paired simulated games this won 81 against 78 for spending the same time on more search, so it does no harm but isn't shown to win more. *About N goal pieces go on average* counts the candies that fall after the move as well; what comes before it is what is certain. Tried and left out because it won no more: scoring one move further without refills.

**Chance to beat the level:** the rest of the level is played out hundreds of times from the board on screen, quickly and simply. That is too gloomy, because the page's own advice plays better, so the share of wins is corrected by a curve fitted to 1713 whole games played with the real advice from 54 recorded boards. Where the game's counter asks for more than is in sight (jelly under blockers, dragons still to drop), the missing pieces are put in and the number is marked as rough when much is missing. New candies come in every color seen since the level began; while the loose candies have shown fewer than four, as on a first board laid out by hand, five are assumed. It needs the moves left and the goal counts; a level that only asks for a score gets no number.

**Power-ups:** the five in the bar at the bottom of the phone (Free Switch, UFO, Lollipop Hammer, Party Popper, Striped Brush) are read as had or not had, and can be switched by hand. Each one is tried on every square, the best few places are played out to the end of the level, and the winner is measured afresh so that a lucky place doesn't look better than it is. *Use now* appears when it adds at least 8 points and keeping it for the last moves wouldn't do as well. Assumed: none of them costs a move; the hammer takes one layer; the switch isn't used on two specials; the UFO lands three wrapped candies at random; the Party Popper hits every square once (its extra blasts are left out, so it is slightly underrated). In 428 simulated games from recorded boards, each with one power-up in hand, following this advice won 81%, using it at once 75%, keeping it for the last two moves 72%, and never using it 65%. The boosters picked before a level starts are not covered.

**When the picture is interrupted:** a covered board keeps its corrections and advice until it is back; a board that is still flying in or half under a popup gets up to 2.5 seconds to become whole; moves bought after running out carry the same level on in a recording; a paused picture or ended share is named in the panel and the pop-out, which has a *Share again* button; a move calculator that fails or hangs is restarted.

**Rules it assumes:** a 2×2 square makes one fish, and a matched fish sends out one fish (fish + fish sends three). X locks on dragons open only to specials. Frosting with a ribbon takes three hits: the ribbon, then two layers (level 155's counter adds up that way). Toffee swirls have one to four rings, one hit each (level 150 adds up to its goal that way). Marmalade takes one hit and then leaves the piece under it as it was; the reader learns the glaze itself, so it can name most pieces under it. A board may end in a point, one square in the middle of the last row (level 191, whose counter confirms the five-layer frosting under marmalade). The orange block in level 150 is bubblegum under marmalade. Bubblegum has three looks for three, two and one layers left (level 164's counter adds up that way); it loses one per match beside it and then pops like a wrapped candy. Gumball machines share one counter: every touch takes a ball, and all the machines leave when it reaches zero (levels 164, 165 and 169).

**Where candies come from and dragons go** is read off the board's frame. Candies fall through a gap only where a glowing portal ring is seen below it. A dome starts new candies of its own, and one that shows a licorice swirl drops those too (about one in three, on level 356). A plain gap lets nothing through; the squares below it fill from the side. Dragons leave at the pale chevrons, which fade in and out; until some are seen, the foot of each column counts. A webbed candy in a match loses its web and does no harm to its neighbours.

**Conveyor belts** are read off their arrows and the glow at their ends. After every move each piece on a belt goes one square along, taking its lock with it, and that can make new matches; jelly stays where it is. Which belt feeds which can't be seen, so it starts from the usual reading order and is corrected by what your moves show. *Show what I read* draws the arrows.

**Bubblegum** has five stages, from fresh and striped to nearly gone. When the game counts only one kind of blocker, the page works out which from the number and leaves the rest alone unless they're in the way.

**Not modelled:** portals that lead round a corner, fences between squares, and candy-bomb countdowns. Jelly under frosting, locks and wrappers can't be seen; when nearly every visible square has jelly the reader assumes the hidden ones do too, and checks that against the game's own jelly count, and you can click a square to correct it. Boards drawn in the game's pre-2016 art may show a few squares of jelly that isn't there.

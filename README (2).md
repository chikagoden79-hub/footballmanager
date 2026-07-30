# NEON PITCH

An indie 5-a-side football manager/sim. Build a club, play a season against
five CPU clubs, watch matches live on canvas — ball physics, an honest
(no cheating) AI, goalkeeper saves, goal replays, a table, career saves
between sessions, and from season 10 onward a transfer market with
auctions for star players.

No build step, no server, no dependencies — plain HTML/CSS/JS. Opens
straight in the browser.

---

## How to play

**1. Title screen.** "New Career" starts from scratch (wipes any existing
save). "Continue Season" resumes a saved career if one exists.

**2. Club setup.** Name, kit colour, and squad: click agent cards on the
left to add them to your XI on the right. You need exactly 5 players: 1
goalkeeper, 2 defenders, 1 midfielder, 1 forward. Once the XI is complete,
hit "Start Season".

> Every player and club name is unique for the whole career — no two
> agents (and no two clubs) ever end up sharing an identity, even after
> many transfer windows. Names are a single token (first name OR surname)
> so they're easy to read and remember on the pitch.
>
> Kit colour is picked once at creation and never changes mid-season or
> between seasons — same for CPU clubs, each assigned its own colour from
> a palette spaced evenly around the hue wheel, so any two clubs are
> always clearly distinguishable at a glance.

**3. League.** The league screen is your hub between rounds: table, next
match, season log, chemistry, and squad management. Two ways to play a round:
- **"Watch Match"** — a live match on the pitch (see below);
- **"Quick Simulate"** — an instant result with no viewing, for when you
  just want to fast-forward the season.

Every other fixture in the round is simulated automatically either way —
you only ever watch your own match.

**4. Squad still learning (season 1 only).** In a club's rookie first
season, the whole league's AI starts a little rough — slower decisions,
looser positioning, less accurate passing and finishing — and visibly
improves round by round as the season goes on, shown by a training-progress
bar on the league hub. From season 2 onward every squad plays at full
strength. On top of that, **team chemistry** rewards keeping the same
starting XI together match after match (tighter passing, better shape);
swapping starters resets a chunk of it.

**5. Match.** Speed controls (0.1x/0.5x/1x/2x/4x) and pause on the right.
Commentary and stats update live. Players decide for themselves when to
shoot, pass, or dribble — including a professional backpass to their own
keeper when under pressure with no good option ahead — and the keeper can
either save or be beaten. **After every goal**, a short slow-motion replay
(0.5x) plays back the last ~5 seconds of play and the goal itself before
kickoff resumes.

**6. Off-season.** After the season's last round — a recap screen: champion,
your table position. Players grow or decline a little depending on age and
appearances (this happens every season, even before the market opens — so
by season 10 the squads are no longer "day one" rosters).

**7. Season Cup.** Right after the last round of the regular season, the
table's top 4 clubs play a knockout: two semi-finals (1st vs 4th, 2nd vs
3rd) and a final. You only play live the matches your club is in — the
rest are simulated instantly. A drawn knockout match is decided "on
penalties" (no penalty shootout shown — the winner is just resolved). If
your club didn't make the top 4, the whole cup plays out automatically and
you see the result immediately.

**8. Economy (from season 10).** From this point on, a transfer window
opens before every new season:
- you have a budget (topped up by season-end prize money — the higher your
  finish, the more you get);
- the market has random free agents at fixed prices (price depends on
  attributes and age — young and strong costs more, older costs less);
- **"Sign for XI"** automatically swaps out your weakest player in that
  position — your squad always stays a legal XI, nothing to sell manually;
- **"Sign to Bench"** adds a player as extra squad depth (up to 3 bench
  spots) without touching your starting XI;
- from the squad management screen (or the league hub's "Manage Squad"
  button) you can **substitute** a bench player into the XI for a starter
  in the same position at any time between rounds;
- a released (swapped-out) starter isn't discarded — they return to the
  market at a small discount, and anyone else can sign them later in the
  same window, including CPU clubs;
- **star ("marquee") players go to auction instead of a fixed price** —
  every club in the league can bid, and placing a bid immediately triggers
  a response round from interested rivals, so strong players actually cost
  a bidding war instead of a static price tag;
- you can **rename your club** at any time from the league hub;
- CPU clubs run their own automated transfer activity and auction bids with
  their own budgets right after you press "Start Next Season" — get in
  early if you want a good player before they do.

---

## Project structure

```
neon-pitch/
├── index.html          # markup for every screen
├── css/
│   └── style.css       # visual theme — "stadium at dusk"
└── js/
    ├── vector.js        # small math helpers
    ├── data.js          # names, roles, formation, name/club-name uniqueness, roster generation
    ├── economy.js        # player value, market, auctions, chemistry, CPU transfers, growth/aging
    ├── ball.js           # ball physics
    ├── player.js         # player: movement, stamina, collisions
    ├── ai.js             # positioning, pass/shoot/dribble, saves, rookie-season & chemistry scaling
    ├── match.js           # match game loop, score, stats, goal replay buffer, rendering
    ├── league.js          # calendar, table, seasons, cup, bench/substitutions, save
    ├── ui.js              # screens, draft, transfer window, squad management, live match, replay
    └── main.js            # entry point
```

---

## Running it locally

Option A — just double-click `index.html`.

Option B (more reliable) — a local server:
```bash
cd neon-pitch
python3 -m http.server 8000
# then open http://localhost:8000
```

---

## Publishing to GitHub

**If you don't have Git or a GitHub account yet** — install Git
(https://git-scm.com/downloads) and sign up at github.com. Then:

**1. Create an empty repository on GitHub.** Go to github.com → **New**
button (or "+" in the top right → "New repository"). Name it, e.g.,
`neon-pitch`. Don't check anything (no README/.gitignore — we already have
those). Create it.

**2. Push the project.** In a terminal, inside the `neon-pitch` folder:
```bash
cd neon-pitch
git init
git add .
git commit -m "Neon Pitch: first playable"
git branch -M main
git remote add origin https://github.com/<your-username>/neon-pitch.git
git push -u origin main
```
(GitHub will ask you to sign in — either via browser, or a personal access
token instead of a password if Git asks for one and rejects a plain
password.)

**3. Turn on free hosting (GitHub Pages).** In the repository:
**Settings → Pages** → under Source pick branch `main`, folder `/ (root)` →
Save. Within a minute or two the game will be live at
`https://<your-username>.github.io/neon-pitch/` — shareable with anyone,
no install needed, plays right in the browser.

**If you change the code later** — push updates like this:
```bash
git add .
git commit -m "what changed"
git push
```
GitHub Pages picks up changes automatically within a minute or so.

---

## The road to Steam (short and honest)

Steam doesn't accept websites — you need an executable. The fastest path
for an HTML/CSS/JS game is wrapping it in Electron
(https://www.electronjs.org/) or Tauri (https://tauri.app/) (Tauri makes a
much smaller build):

1. `npm init -y && npm install --save-dev electron`
2. A small root-level `main.js` (not to be confused with `js/main.js`) that
   opens `index.html` in a window.
3. `npx electron .` — confirm it opens as a desktop app.
4. Build an installer with `electron-builder`.
5. Set up a Steamworks developer account (one-time $100 fee), upload the
   build via SteamPipe.

That's a packaging step, separate from the game code — happy to walk
through it in detail if you get there.

---

## What's left to polish

- Showing the penalty shootout in the cup as its own mini-event, instead of
  an instant coin-flip.
- Sound and music via `<audio>` — no new dependencies needed.
- CPU bench rotation and squad depth of their own (currently only the human
  club manages a bench and substitutions).
- Incoming transfer offers FROM other clubs for your players (right now the
  initiative is only yours and the CPU's, over their own rosters).
- A free-text bid amount in the auction house instead of a single fixed
  "next increment" button.

Every system is still its own file with a single responsibility, so any of
the above can be added without rewriting the rest.

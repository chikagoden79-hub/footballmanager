// Small clickable "ⓘ" icon to drop into any player card — opens a modal
// with that player's stats/ELO chart, without interfering with the card's
// other behaviour (draft pick, etc).
function infoIcon(id) {
  return `<span class="info-ico" data-info="${id}" title="Player stats">ⓘ</span>`;
}

function attrRow(p) {
  return `
    <span>PAC <b>${Math.round(p.pace * 100)}</b></span>
    <span>PAS <b>${Math.round(p.pass * 100)}</b></span>
    <span>SHO <b>${Math.round(p.shot * 100)}</b></span>
    <span>CTL <b>${Math.round(p.control * 100)}</b></span>`;
}

const UI = {
  league: null,
  match: null,
  draftPool: [],
  draftPicked: [],
  chosenColor: GAME_DATA.CLUB_COLORS[0],
  simSpeed: 1,
  paused: false,
  animId: null,
  matchContext: null, // { type: 'league' } or { type: 'cup', stage: 'semi'|'final' }
  replayActive: false,
  selectedBenchId: null,

  // ---------------------------------------------------------------- screens
  showScreen(id) {
    document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
    document.getElementById(id).classList.add("active");
    this._currentScreenId = id;
    this.updateTopBar();
  },

  // Visible on the league hub / cup / off-season — stays out of the way during a live match.
  updateTopBar() {
    const bar = document.getElementById("top-bar");
    const showOn = ["screen-league", "screen-cup", "screen-offseason", "screen-squad"];
    if (this.league && showOn.includes(this._currentScreenId)) {
      bar.style.display = "flex";
      document.getElementById("top-bar-season").textContent = `Season ${this.league.season}`;
    } else {
      bar.style.display = "none";
    }
  },

  init() {
    document.getElementById("btn-new-career").onclick = () => this.startNewCareer();
    document.getElementById("btn-continue").onclick = () => this.continueCareer();
    document.getElementById("btn-start-league").onclick = () => this.finishSetup();
    document.getElementById("btn-play-match").onclick = () => this.playNextMatch();
    document.getElementById("btn-sim-match").onclick = () => this.quickSimNextMatch();
    document.getElementById("btn-back-to-league").onclick = () => this.afterMatchReturn();
    document.getElementById("btn-pause").onclick = () => this.togglePause();
    document.getElementById("btn-next-season-plain").onclick = () => this.finalizeSeason();
    document.getElementById("btn-finish-window").onclick = () => this.finalizeSeason();
    document.getElementById("btn-cup-continue").onclick = () => this.renderLeagueHub();
    document.getElementById("btn-rename-club").onclick = () => this.renameClub();
    document.getElementById("btn-manage-squad").onclick = () => this.enterSquadScreen();
    document.getElementById("btn-squad-back").onclick = () => this.renderLeagueHub();
    document.querySelectorAll("[data-speed]").forEach(btn => {
      btn.onclick = () => this.setSpeed(parseFloat(btn.dataset.speed), btn);
    });

    document.getElementById("btn-autosim10").onclick = () => this.autoSimSeasons(10);
    document.getElementById("pm-close").onclick = () => { document.getElementById("player-modal").style.display = "none"; };
    document.getElementById("player-modal").onclick = (e) => {
      if (e.target.id === "player-modal") e.currentTarget.style.display = "none";
    };
    // Delegated handler: works for any card, even one redrawn later, without
    // re-attaching listeners by hand.
    document.addEventListener("click", (e) => {
      const el = e.target.closest(".info-ico");
      if (!el) return;
      e.stopPropagation();
      const p = this.findPlayerById(el.dataset.info);
      if (p) this.openPlayerCard(p);
    });

    const saved = League.load();
    if (saved) {
      document.getElementById("continue-hint").textContent =
        `Saved season found: ${saved.clubs[0].name}, round ${Math.min(saved.round + 1, saved.fixtures.length)} of ${saved.fixtures.length}.`;
      document.getElementById("btn-continue").disabled = false;
    } else {
      document.getElementById("btn-continue").disabled = true;
      document.getElementById("continue-hint").textContent = "No saved season yet.";
    }
  },

  // ---------------------------------------------------------------- setup screen
  startNewCareer() {
    League.clear();
    GAME_DATA.resetRegistry();
    this.draftPool = GAME_DATA.generatePool(16);
    this.draftPicked = [];
    this.chosenColor = Vec.choice(GAME_DATA.CLUB_COLORS);
    document.getElementById("club-name").value = "";
    this.renderColorPicker();
    this.renderDraft();
    this.showScreen("screen-setup");
  },

  renderColorPicker() {
    const wrap = document.getElementById("color-picker");
    wrap.innerHTML = "";
    GAME_DATA.CLUB_COLORS.forEach(c => {
      const el = document.createElement("div");
      el.className = "color-swatch" + (c === this.chosenColor ? " selected" : "");
      el.style.background = c;
      el.onclick = () => { this.chosenColor = c; this.renderColorPicker(); };
      wrap.appendChild(el);
    });
  },

  renderDraft() {
    const pool = document.getElementById("agent-pool");
    pool.innerHTML = "";
    this.draftPool.forEach(agent => {
      const picked = this.draftPicked.includes(agent);
      const card = document.createElement("div");
      card.className = "agent-card" + (picked ? " picked" : "");
      card.innerHTML = `
        <div class="name">${agent.name} ${infoIcon(agent.id)}</div>
        <div class="role">${GAME_DATA.ROLE_LABEL[agent.role]}</div>
        <div class="attrs">${attrRow(agent)}</div>`;
      card.onclick = () => this.pickAgent(agent);
      pool.appendChild(card);
    });
    document.getElementById("roster-count").textContent = `(${this.draftPicked.length} / 5)`;
    this.renderRoster();
  },

  pickAgent(agent) {
    if (this.draftPicked.includes(agent)) return;
    if (this.draftPicked.length >= 5) return;
    if (this.draftPicked.some(a => a.role === "GK") && agent.role === "GK") return; // one keeper only
    this.draftPicked.push(agent);
    this.renderDraft();
  },

  removeAgent(agent) {
    this.draftPicked = this.draftPicked.filter(a => a !== agent);
    this.renderDraft();
  },

  renderRoster() {
    const wrap = document.getElementById("my-roster");
    wrap.innerHTML = "";
    const order = ["GK", "DEF", "DEF", "MID", "FWD"];
    const picked = [...this.draftPicked];
    order.forEach(role => {
      const idx = picked.findIndex(a => a.role === role);
      const agent = idx >= 0 ? picked.splice(idx, 1)[0] : null;
      const row = document.createElement("div");
      row.className = "roster-slot";
      if (agent) {
        row.innerHTML = `<span>${agent.name} ${infoIcon(agent.id)} — <em style="color:var(--muted)">${GAME_DATA.ROLE_LABEL[role]}</em></span>`;
        const btn = document.createElement("button");
        btn.textContent = "✕";
        btn.onclick = () => this.removeAgent(agent);
        row.appendChild(btn);
      } else {
        row.innerHTML = `<span class="empty">${GAME_DATA.ROLE_LABEL[role]} — open</span>`;
      }
      wrap.appendChild(row);
    });
    const complete = this.draftPicked.length === 5 && GAME_DATA.ROLES.every(r =>
      this.draftPicked.filter(a => a.role === r).length === GAME_DATA.ROLES.filter(x => x === r).length
    );
    document.getElementById("btn-start-league").disabled = !complete;
  },

  finishSetup() {
    const name = document.getElementById("club-name").value.trim() || "FC Midnight";
    GAME_DATA.usedClubNames.add(name.toLowerCase());
    const playerClub = makeClub(name, this.chosenColor, this.draftPicked.map(a => ({ ...a })), true);

    // Distinct, non-repeating colours: shuffle whatever's left in the
    // (already well-separated) palette and hand them out one each.
    const remainingColors = GAME_DATA.CLUB_COLORS.filter(c => c !== this.chosenColor);
    for (let i = remainingColors.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [remainingColors[i], remainingColors[j]] = [remainingColors[j], remainingColors[i]];
    }

    const cpuClubs = [];
    for (let i = 1; i < GAME_DATA.LEAGUE_SIZE; i++) {
      const color = remainingColors[(i - 1) % remainingColors.length];
      cpuClubs.push(makeClub(GAME_DATA.randomClubName(), color, GAME_DATA.generateBalancedRoster()));
    }

    this.league = new League(playerClub, cpuClubs);
    this.league.save();
    this.renderLeagueHub();
  },

  continueCareer() {
    const saved = League.load();
    if (!saved) return;
    this.league = saved;
    GAME_DATA.seedRegistryFromLeague(this.league);
    this.renderLeagueHub();
  },

  // ---------------------------------------------------------------- league hub
  renderLeagueHub() {
    const lg = this.league;
    if (lg.isSeasonOver()) {
      if (!lg.cup || !lg.cup.finished) { this.enterCupStage(); return; }
      this.beginOffSeason();
      return;
    }

    this.showScreen("screen-league");
    document.getElementById("league-title").textContent = `${lg.clubs[0].name} — Season ${lg.season}`;
    document.getElementById("league-round").textContent = `Round ${lg.round + 1} of ${lg.fixtures.length}`;

    const rookieBanner = document.getElementById("rookie-banner");
    if (lg.season === 1) {
      rookieBanner.style.display = "block";
      const pct = Math.round(((lg.aiQuality() - 0.55) / 0.45) * 100);
      document.getElementById("rookie-progress-fill").style.width = pct + "%";
      document.getElementById("rookie-progress-label").textContent = `Training progress: ${pct}% — passing, positioning and finishing all improve as the season goes on.`;
    } else {
      rookieBanner.style.display = "none";
    }

    const f = lg.nextPlayerFixture();
    const homeClub = lg.clubById(f.home), awayClub = lg.clubById(f.away);
    document.getElementById("next-fixture").innerHTML =
      `<div>${homeClub.name}</div><div class="vs">vs</div><div>${awayClub.name}</div>`;
    document.getElementById("btn-play-match").disabled = false;
    document.getElementById("btn-sim-match").disabled = false;

    const table = document.getElementById("standings-table");
    const rows = lg.standings().map(c => `
      <tr class="${c.isPlayer ? "me" : ""}">
        <td>${c.name}</td><td>${c.stats.played}</td><td>${c.stats.won}</td>
        <td>${c.stats.drawn}</td><td>${c.stats.lost}</td>
        <td>${c.stats.gf - c.stats.ga}</td><td>${c.stats.pts}</td>
      </tr>`).join("");
    table.innerHTML = `<tr><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr>${rows}`;

    const logBox = document.getElementById("season-log");
    logBox.innerHTML = lg.log.slice(-30).map(l => `<div>${l}</div>`).join("");
    logBox.scrollTop = logBox.scrollHeight;

    const club = lg.clubs[0];
    Economy.ensureChemistry(club);
    document.getElementById("chemistry-label").textContent = `Team chemistry: ${Math.round(club.chemistry * 100)}%`;

    document.getElementById("league-roster").innerHTML = club.roster.map(p => `
      <div class="agent-card" style="cursor:default;">
        <div class="name">${p.name} ${infoIcon(p.id)}</div>
        <div class="role">${GAME_DATA.ROLE_LABEL[p.role]} · age ${p.age} · ELO ${Math.round(p.elo || 0)}</div>
        <div class="attrs">${attrRow(p)}</div>
      </div>`).join("");
  },

  renameClub() {
    const lg = this.league;
    const current = lg.clubs[0].name;
    const name = prompt("New club name:", current);
    if (name == null) return;
    const result = lg.renameClub(name);
    if (!result.ok) { alert(result.msg); return; }
    this.renderLeagueHub();
  },

  quickSimNextMatch() {
    const lg = this.league;
    const f = lg.nextPlayerFixture();
    const homeClub = lg.clubById(f.home), awayClub = lg.clubById(f.away);
    const sim = lg.quickSim(homeClub, awayClub);
    const fakeMatch = { scoreHome: sim.home, scoreAway: sim.away };
    lg.log.push(`Round ${lg.round + 1}: ${homeClub.name} ${sim.home}-${sim.away} ${awayClub.name}`);
    homeClub.roster.forEach(p => p.apps = (p.apps || 0) + 1);
    awayClub.roster.forEach(p => p.apps = (p.apps || 0) + 1);
    lg.completeRound(fakeMatch);
    this.renderLeagueHub();
  },

  // ---------------------------------------------------------------- squad management
  enterSquadScreen() {
    this.selectedBenchId = null;
    this.showScreen("screen-squad");
    this.renderSquadScreen();
  },

  renderSquadScreen() {
    const club = this.league.clubs[0];
    if (!club.bench) club.bench = [];

    const startersBox = document.getElementById("squad-starters");
    startersBox.innerHTML = club.roster.map(p => `
      <div class="roster-slot selectable" data-starter="${p.id}">
        <span>${p.name} ${infoIcon(p.id)} — <em style="color:var(--muted)">${GAME_DATA.ROLE_LABEL[p.role]}, age ${p.age}, ELO ${Math.round(p.elo || 0)}</em></span>
      </div>`).join("");
    startersBox.querySelectorAll("[data-starter]").forEach(row => {
      row.onclick = (e) => {
        if (e.target.closest(".info-ico")) return;
        this.trySubstitute(row.dataset.starter);
      };
    });

    document.getElementById("squad-bench-count").textContent = `(${club.bench.length} / ${Economy.BENCH_SIZE})`;
    const benchBox = document.getElementById("squad-bench");
    if (!club.bench.length) {
      benchBox.innerHTML = `<div class="roster-slot"><span class="empty">No bench players yet — sign some during a transfer window.</span></div>`;
    } else {
      benchBox.innerHTML = club.bench.map(p => `
        <div class="roster-slot selectable${p.id === this.selectedBenchId ? " selected" : ""}" data-bench="${p.id}">
          <span>${p.name} ${infoIcon(p.id)} — <em style="color:var(--muted)">${GAME_DATA.ROLE_LABEL[p.role]}, age ${p.age}, ELO ${Math.round(p.elo || 0)}</em></span>
        </div>`).join("");
      benchBox.querySelectorAll("[data-bench]").forEach(row => {
        row.onclick = (e) => {
          if (e.target.closest(".info-ico")) return;
          this.selectedBenchId = this.selectedBenchId === row.dataset.bench ? null : row.dataset.bench;
          this.renderSquadScreen();
        };
      });
    }
  },

  trySubstitute(starterId) {
    if (!this.selectedBenchId) return;
    const result = this.league.substitute(this.selectedBenchId, starterId);
    this.selectedBenchId = null;
    this.renderSquadScreen();
    if (!result.ok) alert(result.msg);
  },

  // ---------------------------------------------------------------- off-season
  afterMatchReturn() {
    this.matchContext = null;
    this.renderLeagueHub();
  },

  // ---------------------------------------------------------------- cup
  enterCupStage() {
    const lg = this.league;
    lg.startCup(); // no-op if already created this season
    this.showScreen("screen-cup");
    this.renderCupBracket();
  },

  renderCupBracket() {
    const lg = this.league;
    const cup = lg.cup;

    const rowFor = (m, label) => {
      const home = lg.clubById(m.home), away = lg.clubById(m.away);
      if (m.winner == null) return `<div>${label}: ${home.name} — ${away.name} (not yet played)</div>`;
      const suffix = m.penalties ? " (on penalties)" : "";
      return `<div>${label}: ${home.name} ${m.scoreHome}:${m.scoreAway} ${away.name}${suffix} → <b>${lg.clubById(m.winner).name}</b></div>`;
    };

    document.getElementById("cup-semis").innerHTML =
      rowFor(cup.semis[0], "Semi 1") + rowFor(cup.semis[1], "Semi 2");

    document.getElementById("cup-final").innerHTML = cup.final.home == null
      ? `<div>Waiting for the semi-final winners…</div>`
      : rowFor(cup.final, "Final");

    const pending = lg.pendingCupFixture();
    const playBtn = document.getElementById("btn-play-cup-match");
    const continueBtn = document.getElementById("btn-cup-continue");
    const status = document.getElementById("cup-status");

    if (cup.finished) {
      status.innerHTML = `🏆 Cup Champion: <b style="color:var(--amber)">${lg.clubById(cup.champion).name}</b>`;
      playBtn.style.display = "none";
      continueBtn.style.display = "inline-block";
    } else if (pending) {
      const opponentIdx = pending.match.home === 0 ? pending.match.away : pending.match.home;
      status.textContent = `Your ${pending.stage === "final" ? "final" : "semi-final"}: vs ${lg.clubById(opponentIdx).name}`;
      playBtn.style.display = "inline-block";
      playBtn.onclick = () => this.playCupFixture(pending.match, pending.stage);
      continueBtn.style.display = "none";
    } else {
      status.textContent = "Waiting for other results…";
      playBtn.style.display = "none";
      continueBtn.style.display = "none";
    }
  },

  beginOffSeason() {
    const lg = this.league;
    if (!lg.offSeasonDone) {
      lg.applyOffSeasonGrowth();
      lg.awardSeasonPrizeMoney();
      lg.offSeasonDone = true;
      lg.save();
    }
    this.showScreen("screen-offseason");

    const table = lg.standings();
    const champion = table[0];
    const playerPos = table.findIndex(c => c.isPlayer) + 1;
    document.getElementById("offseason-title").textContent = `Season ${lg.season} complete`;
    document.getElementById("season-recap").innerHTML = `
      <div class="stat-row"><span>Champion</span><span style="color:${champion.color}">${champion.name}</span></div>
      <div class="stat-row"><span>Your finish</span><span>${playerPos} of ${lg.clubs.length}</span></div>`;

    if (lg.economyUnlocksNextSeason()) {
      document.getElementById("offseason-sub").textContent = `Transfer window open — Season ${lg.season + 1}`;
      document.getElementById("transfer-window").style.display = "block";
      document.getElementById("offseason-plain").style.display = "none";
      lg.startTransferWindow();
      this.renderTransferWindow();
    } else {
      document.getElementById("offseason-sub").textContent =
        `Your club carries straight on with this squad. The transfer market opens in Season ${Economy.START_SEASON}.`;
      document.getElementById("transfer-window").style.display = "none";
      document.getElementById("offseason-plain").style.display = "block";
      const btn = document.getElementById("btn-next-season-plain");
      btn.textContent = `Start Season ${lg.season + 1} with this squad`;
    }
  },

  renderTransferWindow() {
    const lg = this.league;
    const club = lg.clubs[0];
    if (!club.bench) club.bench = [];
    document.getElementById("tw-budget").textContent = `${Math.round(club.budget)}k`;

    document.getElementById("tw-roster").innerHTML = club.roster.map(p => `
      <div class="roster-slot">
        <span>${p.name} ${infoIcon(p.id)} — <em style="color:var(--muted)">${GAME_DATA.ROLE_LABEL[p.role]}, age ${p.age}, ELO ${Math.round(p.elo || 0)}</em></span>
        <span style="color:var(--amber); font-size:12px;">${Economy.value(p)}k</span>
      </div>`).join("");

    document.getElementById("tw-bench-count").textContent = `(${club.bench.length} / ${Economy.BENCH_SIZE})`;
    document.getElementById("tw-bench").innerHTML = club.bench.length
      ? club.bench.map(p => `
        <div class="roster-slot">
          <span>${p.name} ${infoIcon(p.id)} — <em style="color:var(--muted)">${GAME_DATA.ROLE_LABEL[p.role]}, age ${p.age}</em></span>
          <span style="color:var(--amber); font-size:12px;">${Economy.value(p)}k</span>
        </div>`).join("")
      : `<div class="roster-slot"><span class="empty">Empty</span></div>`;

    document.getElementById("tw-market").innerHTML = lg.market.map(m => {
      const affordable = m.price <= club.budget;
      const benchFull = club.bench.length >= Economy.BENCH_SIZE;
      return `
      <div class="agent-card">
        <div class="name">${m.name} ${infoIcon(m.id)}</div>
        <div class="role">${GAME_DATA.ROLE_LABEL[m.role]} · age ${m.age}</div>
        <div class="attrs">${attrRow(m)}</div>
        <div class="bid-row">
          <button class="btn btn-small" style="flex:1;" ${affordable ? "" : "disabled"}
            onclick="UI.buyMarketPlayer('${m.id}')">Sign for XI · ${m.price}k</button>
          <button class="btn btn-small" style="flex:1;" ${affordable && !benchFull ? "" : "disabled"}
            onclick="UI.buyToBench('${m.id}')">Sign to Bench</button>
        </div>
      </div>`;
    }).join("");

    const auctions = lg.auctions || [];
    document.getElementById("tw-auctions").innerHTML = auctions.length ? auctions.map(lot => {
      const m = lot.player;
      const club0 = lg.clubs[0];
      const affordable = (lot.currentBid + Economy.AUCTION_MIN_INCREMENT) <= club0.budget;
      let statusText, statusClass;
      if (lot.leader == null) { statusText = "No bids yet"; statusClass = ""; }
      else if (lot.leader === 0) { statusText = "You lead the bidding"; statusClass = "you-lead"; }
      else { statusText = `${lg.clubs[lot.leader].name} leads`; statusClass = "you-outbid"; }
      return `
      <div class="agent-card auction-card">
        <div class="name">⭐ ${m.name} ${infoIcon(m.id)}</div>
        <div class="role">${GAME_DATA.ROLE_LABEL[m.role]} · age ${m.age} · star quality</div>
        <div class="attrs">${attrRow(m)}</div>
        <div class="auction-status ${statusClass}">${statusText} — current bid ${lot.currentBid}k</div>
        <div class="bid-row">
          <button class="btn btn-small" style="flex:1;" ${affordable && !lot.closed ? "" : "disabled"}
            onclick="UI.bidOnAuction('${lot.id}')">Bid ${lot.currentBid + Economy.AUCTION_MIN_INCREMENT}k</button>
        </div>
      </div>`;
    }).join("") : `<div class="hint">No star players up for auction this window.</div>`;
  },

  buyMarketPlayer(marketId) {
    const result = this.league.buyPlayer(marketId);
    this.renderTransferWindow();
    if (!result.ok) this.flashNote(result.msg);
  },

  buyToBench(marketId) {
    const result = this.league.buyToBench(marketId);
    this.renderTransferWindow();
    if (!result.ok) this.flashNote(result.msg);
  },

  bidOnAuction(auctionId) {
    const lg = this.league;
    const lot = lg.auctions.find(a => a.id === auctionId);
    if (!lot) return;
    const amount = lot.currentBid + Economy.AUCTION_MIN_INCREMENT;
    const result = lg.placeBid(auctionId, amount);
    this.renderTransferWindow();
    if (!result.ok) this.flashNote(result.msg);
    else if (result.outbid) this.flashNote("A rival club immediately outbid you.");
  },

  flashNote(msg) {
    const box = document.getElementById("tw-budget").parentElement;
    const note = document.createElement("div");
    note.style.cssText = "color:var(--bad); font-size:11px; margin-top:4px;";
    note.textContent = msg;
    box.appendChild(note);
    setTimeout(() => note.remove(), 2500);
  },

  finalizeSeason() {
    const lg = this.league;
    if (lg.market) lg.resolveCpuTransfers();
    lg.advanceSeason();
    this.renderLeagueHub();
  },

  // ---------------------------------------------------------------- match
  startMatch(homeClub, awayClub, title, context) {
    const quality = this.league ? this.league.aiQuality() : 1;
    this.match = new Match(homeClub, awayClub, quality);
    this.matchContext = context;
    this.simSpeed = 1;
    this.tickAccumulator = 0;
    this.paused = false;
    this.replayActive = false;
    document.getElementById("replay-banner").style.display = "none";

    document.getElementById("match-title").textContent = title;
    document.getElementById("score-home-name").textContent = homeClub.name;
    document.getElementById("score-away-name").textContent = awayClub.name;
    document.querySelectorAll("[data-speed]").forEach(b => b.classList.toggle("active", b.dataset.speed === "1"));

    this.showScreen("screen-match");
    this.lastTime = performance.now();
    this.loop();
  },

  playNextMatch() {
    const lg = this.league;
    const f = lg.nextPlayerFixture();
    const homeClub = lg.clubById(f.home), awayClub = lg.clubById(f.away);
    this.startMatch(homeClub, awayClub, `${homeClub.name} — ${awayClub.name}`, { type: "league" });
  },

  playCupFixture(matchObj, stage) {
    const lg = this.league;
    const homeClub = lg.clubById(matchObj.home), awayClub = lg.clubById(matchObj.away);
    const label = stage === "final" ? "Cup Final" : "Cup Semi-final";
    this.startMatch(homeClub, awayClub, `${label}: ${homeClub.name} — ${awayClub.name}`, { type: "cup", stage });
  },

  setSpeed(s, btn) {
    this.simSpeed = s;
    document.querySelectorAll("[data-speed]").forEach(b => b.classList.remove("active"));
    if (btn) btn.classList.add("active");
  },

  togglePause() {
    this.paused = !this.paused;
    document.getElementById("btn-pause").textContent = this.paused ? "Resume" : "Pause";
  },

  loop() {
    if (!UI.match || UI.match.finished) { UI.finishMatchView(); return; }

    if (!UI.paused) {
      // simSpeed can be fractional (0.1x / 0.5x slow motion) as well as a
      // whole multiple (2x / 4x). An accumulator lets both work with the
      // same code: at 0.1x we only actually step the simulation once every
      // ~10 rendered frames, which is what makes the action visibly slow
      // down instead of just re-rendering the same physics faster/slower.
      UI.tickAccumulator = (UI.tickAccumulator || 0) + UI.simSpeed;
      while (UI.tickAccumulator >= 1 && !UI.match.finished && !UI.match.awaitingReplay) {
        UI.match.update();
        UI.tickAccumulator -= 1;
      }
    }
    UI.renderMatchFrame();
    if (UI.match.finished) { UI.finishMatchView(); return; }
    if (UI.match.awaitingReplay) { UI.startReplay(); return; }
    UI.animId = requestAnimationFrame(UI.loop);
  },

  // Plays the goal's recorded frame buffer back at half real-time speed
  // (each stored frame rendered twice), then hands control back to the
  // normal live loop once it's finished.
  startReplay() {
    const m = UI.match;
    const frames = (m.pendingReplay && m.pendingReplay.frames) || [];
    if (!frames.length) { m.resumeAfterReplay(); UI.animId = requestAnimationFrame(UI.loop); return; }

    UI.replayActive = true;
    UI.replayIdx = 0;
    let subFrame = 0;
    const STEP_EVERY = 2; // render each stored frame twice → half speed
    const banner = document.getElementById("replay-banner");
    banner.textContent = `▶ REPLAY · ${m.pendingReplay.scorerName} (${m.pendingReplay.clubName}) · 0.5x`;
    banner.style.display = "block";
    const canvas = document.getElementById("pitch");
    const ctx = canvas.getContext("2d");

    function step() {
      if (UI.replayIdx >= frames.length) {
        UI.replayActive = false;
        banner.style.display = "none";
        m.resumeAfterReplay();
        UI.animId = requestAnimationFrame(UI.loop);
        return;
      }
      Match.drawReplayFrame(ctx, frames[UI.replayIdx], m.homeClub.color, m.awayClub.color);
      subFrame++;
      if (subFrame >= STEP_EVERY) { subFrame = 0; UI.replayIdx++; }
      UI.animId = requestAnimationFrame(step);
    }
    step();
  },

  renderMatchFrame() {
    const m = UI.match;
    const canvas = document.getElementById("pitch");
    m.draw(canvas.getContext("2d"));

    document.getElementById("score-value").textContent = `${m.scoreHome} : ${m.scoreAway}`;
    document.getElementById("match-clock").textContent = `${String(m.minute()).padStart(2, "0")}'`;
    document.getElementById("stat-shots").textContent = `${m.shotsHome} : ${m.shotsAway}`;
    document.getElementById("stat-goals").textContent = `${m.scoreHome} : ${m.scoreAway}`;

    const pct = m.possessionPct();
    document.getElementById("poss-home").style.width = pct.home + "%";
    document.getElementById("poss-home-pct").textContent = pct.home + "%";
    document.getElementById("poss-away-pct").textContent = pct.away + "%";

    const logBox = document.getElementById("match-log");
    logBox.innerHTML = m.log.slice(-20).map(l => `<div>${l}</div>`).join("");
    logBox.scrollTop = logBox.scrollHeight;
  },

  finishMatchView() {
    cancelAnimationFrame(UI.animId);
    const m = UI.match;

    [...m.home, ...m.away].forEach(pInstance => {
      const club = pInstance.team === "home" ? m.homeClub : m.awayClub;
      const roster = club.roster.find(r => r.id === pInstance.id);
      if (roster) {
        roster.apps = (roster.apps || 0) + 1;
        roster.goalsSeason = (roster.goalsSeason || 0) + pInstance.goals;
      }
    });

    let headline;
    if (UI.matchContext && UI.matchContext.type === "cup") {
      const goalsMap = {};
      [...m.home, ...m.away].forEach(pi => { goalsMap[pi.id] = pi.goals; });
      UI.league.submitCupMatchResult(UI.matchContext.stage, m.scoreHome, m.scoreAway, goalsMap);
      const label = UI.matchContext.stage === "final" ? "Cup Final" : "Cup Semi-final";
      if (m.scoreHome === m.scoreAway) {
        headline = `${label}: draw — winner decided on penalties`;
      } else {
        const winnerName = m.scoreHome > m.scoreAway ? m.homeClub.name : m.awayClub.name;
        headline = `${label}: ${winnerName} go through!`;
      }
    } else {
      UI.league.completeRound(m);
      headline = m.scoreHome === m.scoreAway ? "Draw" :
        (m.scoreHome > m.scoreAway ? `${m.homeClub.name} win!` : `${m.awayClub.name} win!`);
    }

    document.getElementById("result-headline").textContent = headline;
    document.getElementById("result-score").textContent =
      `${m.homeClub.name} ${m.scoreHome} : ${m.scoreAway} ${m.awayClub.name}`;
    UI.showScreen("screen-result");
  },

  // ---------------------------------------------------------------- player card modal
  // Looks a player up anywhere: draft pool, every club's roster/bench, market, auctions.
  findPlayerById(id) {
    let p = this.draftPool.find(a => a.id === id);
    if (p) return p;
    if (this.league) {
      for (const c of this.league.clubs) {
        p = c.roster.find(r => r.id === id);
        if (p) return p;
        p = (c.bench || []).find(r => r.id === id);
        if (p) return p;
      }
      if (this.league.market) {
        p = this.league.market.find(mk => mk.id === id);
        if (p) return p;
      }
      if (this.league.auctions) {
        const lot = this.league.auctions.find(a => a.player.id === id);
        if (lot) return lot.player;
      }
    }
    return null;
  },

  openPlayerCard(player) {
    document.getElementById("pm-name").textContent = player.name;
    const roleLabel = GAME_DATA.ROLE_LABEL[player.role] || player.role || "Player";
    const ageTxt = player.age != null ? `age ${player.age} · ` : "";
    document.getElementById("pm-role").textContent = `${roleLabel} · ${ageTxt}ELO ${Math.round(player.elo || 0)}`;
    document.getElementById("pm-attrs").innerHTML = `
      ${attrRow(player)}
      <span>Career goals <b>${player.careerGoals || 0}</b></span>`;

    const hist = player.eloHistory || [];
    this.drawEloChart(document.getElementById("pm-chart"), hist, player.elo || 0);

    const rows = hist.map(h => `<tr><td>Season ${h.season}</td><td>${h.elo}</td><td>${h.apps}</td><td>${h.goals}</td></tr>`).join("");
    document.getElementById("pm-table").innerHTML =
      `<tr><th>Season</th><th>ELO</th><th>Apps</th><th>Goals</th></tr>` +
      (rows || `<tr><td colspan="4" style="color:var(--muted); text-align:center;">No seasons played yet</td></tr>`);

    document.getElementById("player-modal").style.display = "flex";
  },

  // Simple canvas line chart, no external libraries — plots ELO by season and
  // appends the current (not-yet-locked-in) value as the last point, so the
  // chart still feels "alive" mid-season.
  drawEloChart(canvas, history, currentElo) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height, pad = 20;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0a1120";
    ctx.fillRect(0, 0, W, H);

    const series = history.map(h => h.elo);
    if (!series.length || series[series.length - 1] !== Math.round(currentElo)) {
      series.push(Math.round(currentElo));
    }
    if (series.length < 2) series.unshift(0);

    const min = Math.min(...series, 0), max = Math.max(...series, 1);
    const range = (max - min) || 1;

    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = pad + (H - pad * 2) * (i / 3);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();
    }

    ctx.strokeStyle = "#ffb454";
    ctx.lineWidth = 2;
    ctx.beginPath();
    series.forEach((v, i) => {
      const x = pad + (W - pad * 2) * (i / (series.length - 1));
      const y = H - pad - (H - pad * 2) * ((v - min) / range);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = "#ffb454";
    series.forEach((v, i) => {
      const x = pad + (W - pad * 2) * (i / (series.length - 1));
      const y = H - pad - (H - pad * 2) * ((v - min) / range);
      ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
    });

    ctx.fillStyle = "#8a95ad";
    ctx.font = "10px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`min ${Math.round(min)}`, 4, H - 5);
    ctx.textAlign = "right";
    ctx.fillText(`max ${Math.round(max)}`, W - 4, 12);
  },

  // ---------------------------------------------------------------- auto-sim
  // Instantly plays N seasons forward (quick simulation, no match viewing),
  // including the cup and off-season — a fast way to reach the season where
  // the transfer economy unlocks (Economy.START_SEASON).
  autoSimSeasons(n) {
    const lg = this.league;
    if (!lg) return;
    const ok = confirm(
      `Auto-play ${n} seasons forward? The current and following seasons will ` +
      `be played out with quick simulation (no match viewing), and CPU transfer ` +
      `windows will resolve automatically. Your own purchases stay available ` +
      `in the seasons after this.`
    );
    if (!ok) return;

    for (let s = 0; s < n; s++) {
      while (!lg.isSeasonOver()) {
        const f = lg.nextPlayerFixture();
        const home = lg.clubById(f.home), away = lg.clubById(f.away);
        const sim = lg.quickSim(home, away);
        lg.log.push(`Round ${lg.round + 1}: ${home.name} ${sim.home}-${sim.away} ${away.name}`);
        home.roster.forEach(p => p.apps = (p.apps || 0) + 1);
        away.roster.forEach(p => p.apps = (p.apps || 0) + 1);
        lg.completeRound({ scoreHome: sim.home, scoreAway: sim.away });
      }

      lg.startCup();
      let guard = 0;
      while (!lg.cup.finished && guard++ < 12) {
        const pending = lg.pendingCupFixture();
        if (pending) {
          const home = lg.clubById(pending.match.home), away = lg.clubById(pending.match.away);
          const sim = lg.quickSim(home, away);
          lg.submitCupMatchResult(pending.stage, sim.home, sim.away);
        } else {
          lg.autoSimCup();
        }
      }

      if (!lg.offSeasonDone) {
        lg.applyOffSeasonGrowth();
        lg.awardSeasonPrizeMoney();
        lg.offSeasonDone = true;
      }
      if (lg.economyUnlocksNextSeason()) {
        lg.startTransferWindow();
        lg.resolveCpuTransfers();
      }
      lg.advanceSeason();
    }
    lg.save();
    this.renderLeagueHub();
  },
};

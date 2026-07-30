// Manages the season: club list, fixture list (round-robin), the table,
// and save/load of the whole career to localStorage.
class League {
  static STORAGE_KEY = "neon_pitch_career_v1";

  constructor(playerClub, cpuClubs) {
    this.clubs = [playerClub, ...cpuClubs]; // playerClub always index 0
    this.fixtures = this.buildRoundRobin(this.clubs);
    this.round = 0; // index into fixtures rounds already completed
    this.season = 1;
    this.market = null;   // populated only during an open transfer window (instant-buy list)
    this.auctions = null; // populated only during an open transfer window (marquee bidding lots)
    this.cup = null;      // populated only during the post-season knockout stage
    this.log = [];
  }

  // Standard round-robin (circle method). Returns an array of rounds,
  // each round an array of { home, away } club-index pairs.
  buildRoundRobin(clubs) {
    const ids = clubs.map((c, i) => i);
    if (ids.length % 2 !== 0) ids.push(-1); // bye
    const n = ids.length;
    const rounds = [];
    let arr = ids.slice();
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        if (a !== -1 && b !== -1) {
          pairs.push(r % 2 === 0 ? { home: a, away: b } : { home: b, away: a });
        }
      }
      rounds.push(pairs);
      arr = [arr[0], ...arr.slice(-1), ...arr.slice(1, -1)];
    }
    return rounds;
  }

  nextFixture() {
    if (this.round >= this.fixtures.length) return null;
    return this.fixtures[this.round];
  }

  // Finds the player's club's game within the current round (there's exactly one).
  nextPlayerFixture() {
    const round = this.nextFixture();
    if (!round) return null;
    return round.find(f => f.home === 0 || f.away === 0) || null;
  }

  clubById(i) { return this.clubs[i]; }

  // How "trained" the player's club's AI should look right now: during the
  // whole-league rookie first season this climbs from ~55% to 100% as the
  // rounds go by; from season 2 on the squad is always fully drilled.
  aiQuality() {
    if (this.season > 1) return 1;
    const progress = this.fixtures.length ? this.round / this.fixtures.length : 0;
    return 0.55 + 0.45 * Vec.clamp(progress, 0, 1);
  }

  // Applies a finished Match's result into standings, then advances CPU-only
  // fixtures of the same round automatically (simulated instantly).
  completeRound(playerMatch) {
    const round = this.nextFixture();
    // If this was a "live" match (not a quick sim), it has real home/away
    // Player instances — from those we can honestly count who scored how
    // many goals in THIS game, and factor that into ELO.
    let goalsMap = null;
    if (playerMatch.home && playerMatch.away) {
      goalsMap = {};
      [...playerMatch.home, ...playerMatch.away].forEach(pi => { goalsMap[pi.id] = pi.goals; });
    }
    round.forEach(f => {
      if (f.home === 0 || f.away === 0) {
        this.applyResult(f.home, f.away, playerMatch.scoreHome, playerMatch.scoreAway, goalsMap);
      } else {
        const sim = this.quickSim(this.clubs[f.home], this.clubs[f.away]);
        this.applyResult(f.home, f.away, sim.home, sim.away);
        this.clubs[f.home].roster.forEach(p => p.apps = (p.apps || 0) + 1);
        this.clubs[f.away].roster.forEach(p => p.apps = (p.apps || 0) + 1);
        this.log.push(`Round ${this.round + 1}: ${this.clubs[f.home].name} ${sim.home}-${sim.away} ${this.clubs[f.away].name}`);
      }
      Economy.bumpChemistryAfterMatch(this.clubs[f.home]);
      Economy.bumpChemistryAfterMatch(this.clubs[f.away]);
    });
    this.round++;
    this.save();
  }

  // Fast statistical simulation for CPU-vs-CPU fixtures (no need to render them).
  quickSim(clubA, clubB) {
    const strength = c => c.roster.reduce((s, p) => s + p.pace + p.pass + p.shot + p.control, 0);
    const sA = strength(clubA), sB = strength(clubB);
    const total = sA + sB;
    const favA = sA / total;
    const goals = () => Math.random() < 0.28 ? 1 : 0;
    let a = 0, b = 0;
    for (let i = 0; i < 8; i++) { if (Math.random() < favA * 0.5) a += goals(); if (Math.random() < (1 - favA) * 0.5) b += goals(); }
    return { home: a, away: b };
  }

  applyResult(homeIdx, awayIdx, gh, ga, goalsMap) {
    const home = this.clubs[homeIdx], away = this.clubs[awayIdx];
    home.stats.played++; away.stats.played++;
    home.stats.gf += gh; home.stats.ga += ga;
    away.stats.gf += ga; away.stats.ga += gh;
    if (gh > ga) { home.stats.won++; away.stats.lost++; home.stats.pts += 3; }
    else if (gh < ga) { away.stats.won++; home.stats.lost++; away.stats.pts += 3; }
    else { home.stats.drawn++; away.stats.drawn++; home.stats.pts += 1; away.stats.pts += 1; }
    Economy.applyEloForMatch(home, away, gh, ga, goalsMap);
  }

  standings() {
    return [...this.clubs].sort((a, b) => {
      if (b.stats.pts !== a.stats.pts) return b.stats.pts - a.stats.pts;
      const gdA = a.stats.gf - a.stats.ga, gdB = b.stats.gf - b.stats.ga;
      if (gdB !== gdA) return gdB - gdA;
      return b.stats.gf - a.stats.gf;
    });
  }

  isSeasonOver() { return this.round >= this.fixtures.length; }

  // Does the season about to start have the transfer market open?
  economyUnlocksNextSeason() { return (this.season + 1) >= Economy.START_SEASON; }

  // Ages/develops every roster, but does NOT yet touch fixtures/season number —
  // called once, right when the season ends, before showing the recap screen.
  applyOffSeasonGrowth() {
    this.clubs.forEach(c => Economy.applyGrowth(c, this.season));
    this.save();
  }

  startTransferWindow() {
    GAME_DATA.seedRegistryFromLeague(this);
    const pool = Economy.generateMarketPool(Economy.MARKET_SIZE, this.season + 1);
    this.market = pool.filter(p => !p.marquee);
    this.auctions = Economy.buildAuctionLots(pool.filter(p => p.marquee));
    this.save();
  }

  // Human-driven transfer: swaps the weakest current starter in that role
  // (or the weaker of the two defenders) for the chosen market player.
  buyPlayer(marketId) {
    const club = this.clubs[0];
    const target = this.market.find(m => m.id === marketId);
    if (!target) return { ok: false, msg: "That player is no longer available." };
    if (target.price > club.budget) return { ok: false, msg: "Not enough budget." };

    const slotPlayers = club.roster
      .map((p, idx) => ({ p, idx }))
      .filter(x => x.p.role === target.role)
      .sort((a, b) => Economy.rating(a.p) - Economy.rating(b.p));
    if (!slotPlayers.length) return { ok: false, msg: "No matching position in the starting XI." };

    const weakest = slotPlayers[0];
    club.budget -= target.price;
    const released = weakest.p;
    club.roster[weakest.idx] = { ...target };
    Economy.registerRosterChange(club);
    this.market = this.market.filter(m => m.id !== marketId);

    // The released player isn't discarded — they go back on the market,
    // so another club (including a CPU one, later in this same window) can sign them.
    released.price = Math.max(15, Math.round(Economy.value(released) * 0.85));
    this.market.push(released);

    this.save();
    return { ok: true, msg: `${target.name} signed in place of ${weakest.p.name}.` };
  }

  // Human-driven transfer: buys a player straight onto the bench (extra
  // squad depth) without touching the starting XI — useful for cover,
  // rotation, or simply setting up a future substitution.
  buyToBench(marketId) {
    const club = this.clubs[0];
    if (!club.bench) club.bench = [];
    if (club.bench.length >= Economy.BENCH_SIZE) return { ok: false, msg: "The bench is already full." };
    const target = this.market.find(m => m.id === marketId);
    if (!target) return { ok: false, msg: "That player is no longer available." };
    if (target.price > club.budget) return { ok: false, msg: "Not enough budget." };

    club.budget -= target.price;
    club.bench.push({ ...target });
    this.market = this.market.filter(m => m.id !== marketId);
    this.save();
    return { ok: true, msg: `${target.name} joins the squad as backup.` };
  }

  // Substitution: swaps a bench player into the starting XI in place of a
  // current starter (same position only, so the formation stays legal) —
  // the outgoing starter simply moves to the bench, nobody is released.
  substitute(benchId, starterSlotId) {
    const club = this.clubs[0];
    if (!club.bench) club.bench = [];
    const benchIdx = club.bench.findIndex(p => p.id === benchId);
    const starterIdx = club.roster.findIndex(p => p.id === starterSlotId);
    if (benchIdx < 0 || starterIdx < 0) return { ok: false, msg: "Player not found." };
    const benchPlayer = club.bench[benchIdx];
    const starter = club.roster[starterIdx];
    if (benchPlayer.role !== starter.role) return { ok: false, msg: `${benchPlayer.name} doesn't play ${GAME_DATA.ROLE_LABEL[starter.role]}.` };

    club.roster[starterIdx] = benchPlayer;
    club.bench[benchIdx] = starter;
    Economy.registerRosterChange(club);
    this.save();
    return { ok: true, msg: `${benchPlayer.name} comes in for ${starter.name}.` };
  }

  // Renames the human's club at any time — enforced unique among all clubs
  // in the career (case-insensitive), same as every CPU club's name is.
  renameClub(newName) {
    const trimmed = (newName || "").trim();
    if (!trimmed) return { ok: false, msg: "Enter a name." };
    const clash = this.clubs.some((c, i) => i !== 0 && c.name.toLowerCase() === trimmed.toLowerCase());
    if (clash) return { ok: false, msg: "Another club already uses that name." };
    GAME_DATA.usedClubNames.delete(this.clubs[0].name.toLowerCase());
    this.clubs[0].name = trimmed;
    GAME_DATA.usedClubNames.add(trimmed.toLowerCase());
    this.save();
    return { ok: true };
  }

  // --- Auctions (marquee/star players) ------------------------------------
  placeBid(auctionId, amount) {
    const club = this.clubs[0];
    const lot = (this.auctions || []).find(a => a.id === auctionId);
    if (!lot || lot.closed) return { ok: false, msg: "This auction has closed." };
    const minBid = lot.currentBid + Economy.AUCTION_MIN_INCREMENT;
    if (amount < minBid) return { ok: false, msg: `Minimum bid is ${minBid}k.` };
    if (amount > club.budget) return { ok: false, msg: "Not enough budget." };

    lot.currentBid = amount;
    lot.leader = 0;
    lot.rounds++;
    lot.history.push({ club: 0, bid: amount });

    // The rest of the league reacts immediately — a realistic bidding war
    // instead of a silent, static price tag.
    let guard = 0;
    while (guard++ < Economy.AUCTION_MAX_ROUNDS) {
      const responded = Economy.cpuAuctionResponses(this.clubs, lot);
      if (!responded) break;
    }
    this.save();
    return { ok: true, outbid: lot.leader !== 0 };
  }

  // Every CPU club takes its automated instant-buy shopping pass against
  // what's left in the market, then every open auction lot is settled.
  resolveCpuTransfers() {
    const cpuClubs = this.clubs.slice(1).sort(() => Math.random() - 0.5);
    cpuClubs.forEach(club => {
      const entries = Economy.cpuTransferPass(club, this.market);
      this.log.push(...entries);
    });
    if (this.auctions && this.auctions.length) {
      // A few more automatic rounds so lots nobody actively watched still resolve realistically.
      this.auctions.forEach(lot => {
        let guard = 0;
        while (!lot.closed && guard++ < Economy.AUCTION_MAX_ROUNDS) {
          if (!Economy.cpuAuctionResponses(this.clubs, lot)) break;
        }
      });
      Economy.finalizeAuctions(this.clubs, this.auctions, this.log);
    }
    this.save();
  }

  // Prize money by final league position, paid out right when the season
  // ends — available to spend in this same off-season's transfer window.
  // Once the economy has been running a while, the league itself grows
  // richer (bigger sponsorship deals, bigger TV money) — placement and cup
  // prizes both scale up gradually past season 10, so the transfer market
  // keeps mattering instead of the same flat payout every year forever.
  awardSeasonPrizeMoney() {
    const finalTable = this.standings();
    const seasonsIntoEconomy = Math.max(0, this.season - Economy.START_SEASON);
    const scale = 1 + seasonsIntoEconomy * 0.08;

    finalTable.forEach((club, pos) => {
      const placementBonus = 60 + (finalTable.length - pos) * 15; // 1st place earns the most
      club.budget += Math.round(placementBonus * scale);
    });

    // Cup success pays its own prize, on top of league placement.
    if (this.cup && this.cup.finished && this.cup.champion != null) {
      const champion = this.clubs[this.cup.champion];
      if (champion) champion.budget += Math.round(140 * scale);
      const finalMatch = this.cup.final;
      const runnerUpIdx = finalMatch.home === this.cup.champion ? finalMatch.away : finalMatch.home;
      const runnerUp = this.clubs[runnerUpIdx];
      if (runnerUp) runnerUp.budget += Math.round(55 * scale);
    }
    this.save();
  }

  // Rebuilds the calendar, resets the table, bumps the season counter.
  advanceSeason() {
    this.season++;
    this.market = null;
    this.auctions = null;
    this.cup = null;
    this.offSeasonDone = false;
    this.clubs.forEach(c => { c.stats = { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 }; });
    this.fixtures = this.buildRoundRobin(this.clubs);
    this.round = 0;
    this.log.push(`— Season ${this.season} begins —`);
    this.save();
  }

  // ------------------------------------------------------------ cup (top-4 knockout)
  startCup() {
    if (this.cup) return; // idempotent — safe to call every time the hub renders
    const table = this.standings();
    const top4 = table.slice(0, 4).map(c => this.clubs.indexOf(c));
    this.cup = {
      semis: [
        { home: top4[0], away: top4[3], scoreHome: null, scoreAway: null, winner: null, penalties: false },
        { home: top4[1], away: top4[2], scoreHome: null, scoreAway: null, winner: null, penalties: false },
      ],
      final: { home: null, away: null, scoreHome: null, scoreAway: null, winner: null, penalties: false },
      champion: null,
      finished: false,
    };
    this.autoSimCup();
  }

  // Resolves every cup fixture that doesn't involve the player's club (index 0),
  // and advances the bracket (sets up the final once both semis are decided).
  autoSimCup() {
    const cup = this.cup;
    if (!cup) return;

    cup.semis.forEach(m => {
      if (m.winner == null && m.home !== 0 && m.away !== 0) {
        const sim = this.quickSim(this.clubs[m.home], this.clubs[m.away]);
        this.recordCupResult("semi", m, sim.home, sim.away);
      }
    });

    if (cup.semis.every(m => m.winner != null) && cup.final.home == null) {
      cup.final.home = cup.semis[0].winner;
      cup.final.away = cup.semis[1].winner;
    }

    if (cup.final.home != null && cup.final.winner == null && cup.final.home !== 0 && cup.final.away !== 0) {
      const sim = this.quickSim(this.clubs[cup.final.home], this.clubs[cup.final.away]);
      this.recordCupResult("final", cup.final, sim.home, sim.away);
    }

    if (cup.final.winner != null && !cup.finished) {
      cup.champion = cup.final.winner;
      cup.finished = true;
      this.log.push(`🏆 Season ${this.season} Cup champion: ${this.clubs[cup.champion].name}!`);
    }
    this.save();
  }

  recordCupResult(stage, matchObj, gh, ga, goalsMap) {
    matchObj.scoreHome = gh; matchObj.scoreAway = ga;
    if (gh === ga) {
      matchObj.penalties = true;
      matchObj.winner = Math.random() < 0.5 ? matchObj.home : matchObj.away; // knockout: no draws, decided on penalties
    } else {
      matchObj.winner = gh > ga ? matchObj.home : matchObj.away;
    }
    Economy.applyEloForMatch(this.clubs[matchObj.home], this.clubs[matchObj.away], gh, ga, goalsMap);
    const stageLabel = stage === "final" ? "Final" : "Semi-final";
    const suffix = matchObj.penalties ? " (on penalties)" : "";
    this.log.push(`Cup ${stageLabel}: ${this.clubs[matchObj.home].name} ${gh}-${ga} ${this.clubs[matchObj.away].name}${suffix}`);
  }

  // Called after the human plays their live cup fixture.
  submitCupMatchResult(stage, gh, ga, goalsMap) {
    const matchObj = stage === "final"
      ? this.cup.final
      : this.cup.semis.find(m => m.winner == null && (m.home === 0 || m.away === 0));
    if (!matchObj) return;
    this.recordCupResult(stage, matchObj, gh, ga, goalsMap);
    this.autoSimCup();
  }

  // The one cup fixture still waiting on the human (if any).
  pendingCupFixture() {
    if (!this.cup || this.cup.finished) return null;
    const semi = this.cup.semis.find(m => m.winner == null && (m.home === 0 || m.away === 0));
    if (semi) return { stage: "semi", match: semi };
    const f = this.cup.final;
    if (f.home != null && f.winner == null && (f.home === 0 || f.away === 0)) return { stage: "final", match: f };
    return null;
  }

  save() {
    localStorage.setItem(League.STORAGE_KEY, JSON.stringify({
      clubs: this.clubs, fixtures: this.fixtures, round: this.round,
      season: this.season, market: this.market, auctions: this.auctions,
      cup: this.cup, log: this.log
    }));
  }

  static load() {
    const raw = localStorage.getItem(League.STORAGE_KEY);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      const lg = Object.create(League.prototype);
      Object.assign(lg, data);
      lg.clubs.forEach(c => { if (!c.bench) c.bench = []; if (c.chemistry == null) c.chemistry = 0.3; });
      return lg;
    } catch (e) { return null; }
  }

  static clear() { localStorage.removeItem(League.STORAGE_KEY); }
}

// A club is the persisted unit: name, color, 5-man starting roster, a small
// bench of extra squad depth, season stats, budget and chemistry.
function makeClub(name, color, roster, isPlayer = false) {
  return {
    name, color, roster, isPlayer,
    bench: [],
    budget: Economy.STARTING_BUDGET,
    chemistry: 0.3,
    stats: { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 }
  };
}

// Transfer economy. Kept in its own file because it only turns on from a
// certain season and shouldn't tangle with match-day code at all.
const Economy = {
  START_SEASON: 10,       // economy/transfer window unlocks once this season is about to begin
  STARTING_BUDGET: 320,   // in "k" (thousands) — arbitrary in-game currency
  MARKET_SIZE: 10,
  MAX_MARKET_SIZE: 16,     // the market's ceiling once it's grown for a while
  MAX_CPU_SIGNINGS: 2,    // per club, per transfer window — keeps one club from buying the whole pool
  MARQUEE_CHANCE: 0.16,   // per market slot, chance of rolling a rare star-quality player
  MARQUEE_PRICE_MULT: 1.4,
  BENCH_SIZE: 3,          // extra squad slots beyond the starting five

  AUCTION_START_FRACTION: 0.65, // marquee auctions open below full value, then get bid up
  AUCTION_MIN_INCREMENT: 8,
  AUCTION_MAX_ROUNDS: 8,        // safety cap on automatic CPU counter-bidding rounds

  CHEMISTRY_MATCH_GAIN: 0.02,
  CHEMISTRY_CHANGE_PENALTY: 0.22, // chemistry lost per starter swapped out

  rating(p) { return (p.pace + p.pass + p.shot + p.control) / 4; },

  ELO_K: 24,

  // Club roster's average ELO (0 if the roster is somehow empty).
  clubElo(club) {
    if (!club.roster.length) return 0;
    return club.roster.reduce((s, p) => s + (p.elo || 0), 0) / club.roster.length;
  },

  // ELO change for the home/away club from one match, classic ELO formula
  // (expectation from the average-rating gap between the two rosters).
  eloDelta(clubA, clubB, goalsA, goalsB) {
    const ra = this.clubElo(clubA), rb = this.clubElo(clubB);
    const expA = 1 / (1 + Math.pow(10, (rb - ra) / 400));
    const actA = goalsA > goalsB ? 1 : (goalsA < goalsB ? 0 : 0.5);
    const deltaA = this.ELO_K * (actA - expA);
    const deltaB = this.ELO_K * ((1 - actA) - (1 - expA));
    return { deltaA, deltaB };
  },

  // Applies the ELO delta to every player in the roster. If a goalsMap is
  // given (playerId -> goals scored in THIS match), scorers get a bit more
  // weight — so growth isn't just spread evenly, it favours whoever actually
  // decided the game.
  applyEloToClub(club, delta, goalsMap) {
    club.roster.forEach(p => {
      if (p.elo == null) p.elo = 0;
      const bonus = goalsMap && goalsMap[p.id] ? 1 + goalsMap[p.id] * 0.2 : 1;
      p.elo = Math.max(0, Math.round((p.elo + delta * bonus) * 10) / 10);
    });
  },

  // Single entry point: both the league and the cup call this after any result.
  applyEloForMatch(clubA, clubB, goalsA, goalsB, goalsMap) {
    const { deltaA, deltaB } = this.eloDelta(clubA, clubB, goalsA, goalsB);
    this.applyEloToClub(clubA, deltaA, goalsMap);
    this.applyEloToClub(clubB, deltaB, goalsMap);
  },

  // What a player is worth on the market: ability first, age second.
  value(p) {
    let ageFactor = 1;
    if (p.age <= 22) ageFactor = 1.2;
    else if (p.age <= 27) ageFactor = 1.05;
    else if (p.age <= 30) ageFactor = 0.85;
    else ageFactor = 0.6;
    let v = Math.max(15, Math.round(this.rating(p) * 220 * ageFactor));
    if (p.marquee) v = Math.round(v * this.MARQUEE_PRICE_MULT);
    return v;
  },

  generateMarketPlayer() {
    const role = Vec.choice(["GK", "DEF", "DEF", "MID", "FWD"]); // DEF listed twice: two starting slots need it most
    const age = Math.round(Vec.rand(18, 33));
    // Rare marquee/star signing: noticeably above the usual market ceiling,
    // priced at a premium, and sold at auction instead of a fixed price —
    // a jackpot worth saving budget for, so the market isn't the same
    // predictable spread window after window.
    const marquee = Math.random() < this.MARQUEE_CHANCE;
    const lo = marquee ? 0.85 : 0.5, hi = marquee ? 0.99 : 0.97;
    const p = {
      id: "mkt_" + Math.random().toString(36).slice(2),
      name: GAME_DATA.randomName(),
      role, age, marquee,
      pace: +Vec.rand(lo, hi).toFixed(2),
      pass: +Vec.rand(lo, hi).toFixed(2),
      shot: +Vec.rand(lo, hi).toFixed(2),
      control: +Vec.rand(lo, hi).toFixed(2),
      apps: 0, goals: 0,
      elo: 0, eloHistory: [],
    };
    p.price = this.value(p);
    return p;
  },

  // The market gets a little deeper as the career goes on past season 10 —
  // more clubs are competing for players by then, so more agents are in
  // play each window — up to a cap so it never becomes overwhelming.
  generateMarketPool(size = this.MARKET_SIZE, season = this.START_SEASON) {
    const growth = Math.max(0, season - this.START_SEASON);
    const actualSize = Math.min(this.MAX_MARKET_SIZE, size + Math.floor(growth / 2));
    return Array.from({ length: actualSize }, () => this.generateMarketPlayer());
  },

  // Splits a freshly generated pool into the instant-buy list and the
  // auction lots (marquee players only sell at auction, everyone bidding
  // against everyone else — a plain "buy it now" price would undersell them).
  buildAuctionLots(marqueePlayers) {
    return marqueePlayers.map(p => ({
      id: "lot_" + p.id,
      player: p,
      currentBid: Math.max(15, Math.round(p.price * this.AUCTION_START_FRACTION)),
      leader: null, // club index, or null if still at the opening price
      rounds: 0,
      closed: false,
      history: [],
    }));
  },

  // Ages every player up, and nudges attributes based on appearances this
  // season — a rough stand-in for "the squad trained a little". Young
  // players trend up, veterans trend down; everyone's seasonal appearance
  // count resets. This is also where visible physical decline with age lives.
  applyGrowth(club, season) {
    club.roster.concat(club.bench || []).forEach(p => {
      if (p.age == null) p.age = Math.round(Vec.rand(19, 30));
      if (p.elo == null) p.elo = 0;
      if (!p.eloHistory) p.eloHistory = [];
      // Snapshot of the player's state at season end — before the counters
      // below reset — so the history keeps THIS season's numbers.
      p.eloHistory.push({
        season: season != null ? season : (p.eloHistory.length + 1),
        elo: Math.round(p.elo),
        apps: p.apps || 0,
        goals: p.goalsSeason || 0,
      });
      if (p.eloHistory.length > 60) p.eloHistory.shift();

      const apps = p.apps || 0;
      p.age += 1;
      let step = 0;
      if (p.age <= 24) step = Vec.rand(0.01, 0.045) * Math.min(apps, 6);
      else if (p.age >= 31) step = -Vec.rand(0.01, 0.035) * Math.min(apps, 6);
      else step = Vec.rand(-0.005, 0.02) * Math.min(apps, 6);

      ["pace", "pass", "shot", "control"].forEach(attr => {
        p[attr] = +Vec.clamp(p[attr] + step + Vec.rand(-0.01, 0.01), 0.3, 0.99).toFixed(2);
      });
      p.careerGoals = (p.careerGoals || 0) + (p.goalsSeason || 0);
      p.apps = 0;
      p.goalsSeason = 0;
    });
  },

  // Runs one club's automated instant-buy transfer activity against the
  // shared non-auction pool. Mutates club.roster / club.budget / pool in
  // place. Returns a list of human-readable transaction strings for the
  // season log.
  cpuTransferPass(club, pool) {
    const log = [];
    let signings = 0;
    const roles = Vec.choice([["GK", "DEF", "DEF2", "MID", "FWD"], ["FWD", "MID", "DEF2", "DEF", "GK"]]);

    for (const slot of roles) {
      if (signings >= this.MAX_CPU_SIGNINGS) break;
      const baseRole = slot.replace("2", "");
      const slotPlayers = club.roster.filter(p => p.role === baseRole);
      // For DEF there are two — always compare against the weaker of the two.
      const current = slotPlayers.sort((a, b) => this.rating(a) - this.rating(b))[slot === "DEF2" ? 1 : 0];
      if (!current) continue;

      const candidates = pool.filter(m => m.role === baseRole && m.price <= club.budget);
      if (!candidates.length) continue;
      candidates.sort((a, b) => this.rating(b) - this.rating(a));
      const best = candidates[0];
      if (this.rating(best) > this.rating(current) + 0.06) {
        club.budget -= best.price;
        pool.splice(pool.indexOf(best), 1);
        const idx = club.roster.indexOf(current);
        const released = current;
        club.roster[idx] = { ...best };
        signings++;
        log.push(`${club.name} signs ${best.name} (${GAME_DATA.ROLE_LABEL[baseRole]}) for ${best.price}k`);
        this.registerRosterChange(club);

        // Released player re-enters the shared pool at a discount — another
        // club (CPU later this pass, or the human next window) can sign them.
        released.price = Math.max(15, Math.round(this.value(released) * 0.85));
        pool.push(released);
      }
    }
    return log;
  },

  // CPU clubs also chase marquee players at auction: each gets one chance
  // per bidding round to outbid the current leader if the lot fits a real
  // need (their current player in that role is clearly weaker) and their
  // budget allows it.
  cpuAuctionResponses(clubs, lot) {
    let bestBid = null, bestClub = -1;
    clubs.forEach((club, idx) => {
      if (idx === lot.leader) return; // already winning, no need to bid against themselves
      const slotPlayers = club.roster.filter(p => p.role === lot.player.role);
      if (!slotPlayers.length) return;
      const weakest = slotPlayers.sort((a, b) => this.rating(a) - this.rating(b))[0];
      const needsUpgrade = this.rating(lot.player) > this.rating(weakest) + 0.05;
      if (!needsUpgrade) return;

      const nextBid = lot.currentBid + this.AUCTION_MIN_INCREMENT + Math.round(Vec.rand(0, 14));
      if (nextBid > club.budget) return;
      // Not every interested club bids every single round — keeps auctions
      // from resolving in one instant jump and gives the human a window to react.
      if (Math.random() < 0.55 && (bestBid === null || nextBid > bestBid)) {
        bestBid = nextBid;
        bestClub = idx;
      }
    });
    if (bestClub >= 0) {
      lot.currentBid = bestBid;
      lot.leader = bestClub;
      lot.rounds++;
      lot.history.push({ club: bestClub, bid: bestBid });
      return true;
    }
    return false;
  },

  // Finalises every open auction lot at the end of the transfer window: the
  // leading bidder (human or CPU) pays and receives the player, replacing
  // their weakest player in that role. If nobody ever bid, the lot simply
  // expires (no default winner).
  finalizeAuctions(clubs, auctions, log) {
    auctions.forEach(lot => {
      if (lot.closed) return;
      lot.closed = true;
      if (lot.leader == null) {
        log.push(`Auction for ${lot.player.name} closes with no bids — he stays a free agent.`);
        return;
      }
      const club = clubs[lot.leader];
      if (lot.currentBid > club.budget) {
        log.push(`${club.name} could no longer cover the winning bid for ${lot.player.name} — the deal collapses.`);
        return;
      }
      const slotPlayers = club.roster
        .map((p, idx) => ({ p, idx }))
        .filter(x => x.p.role === lot.player.role)
        .sort((a, b) => this.rating(a.p) - this.rating(b.p));
      if (!slotPlayers.length) return;
      club.budget -= lot.currentBid;
      const weakest = slotPlayers[0];
      club.roster[weakest.idx] = { ...lot.player };
      this.registerRosterChange(club);
      log.push(`🔨 Auction won: ${club.name} signs ${lot.player.name} for ${lot.currentBid}k, replacing ${weakest.p.name}.`);
    });
  },

  // --- Team chemistry -----------------------------------------------------
  // Chemistry rewards squad continuity: the same starting five, playing
  // together match after match, gradually reads and moves as a real unit —
  // reflected in-game as tighter passing and shape. Any change to the
  // starting XI knocks a chunk of that off immediately.
  ensureChemistry(club) {
    if (club.chemistry == null) club.chemistry = 0.3;
  },

  bumpChemistryAfterMatch(club) {
    this.ensureChemistry(club);
    club.chemistry = Vec.clamp(club.chemistry + this.CHEMISTRY_MATCH_GAIN, 0, 1);
  },

  registerRosterChange(club) {
    this.ensureChemistry(club);
    club.chemistry = Vec.clamp(club.chemistry - this.CHEMISTRY_CHANGE_PENALTY, 0, 1);
  },
};

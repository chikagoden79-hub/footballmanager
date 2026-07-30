// Static content: names, roles, formation anchors, palette.
const GAME_DATA = {
  // Single-token names only (first name OR surname) — easier to recognise
  // and remember on the pitch and in lists than "First Last" pairs.
  NAME_POOL: [
    "Kai","Leo","Marek","Rafael","Egor","Milos","Darius","Renn","Artem","Bruno",
    "Diego","Sven","Yuri","Omar","Luca","Noah","Igor","Viktor","Ezra","Samir",
    "Thomas","Ari","Kian","Pavel","Ruslan","Zane","Jonas","Maxim","Damir","Timur",
    "Roman","Gleb","Bogdan","Zakhar","Yaroslav","Rodion","Matvei","Finch","Cole","Adan",
    "Vega","Kroft","Aznar","Bellman","Sato","Orlov","Reyes","Dunev","Marsh","Silvano",
    "Haas","Costa","Voss","Ivers","Barros","Lindqvist","Nagy","Pires","Kwan","Duval",
    "Sokol","Volkov","Moroz","Gromov","Bystrov","Ershov","Litvin","Prokhor","Zakharov","Valeyev",
    "Osei","Nakamura","Alvez","Berger","Tanaka","Rivas","Kessler","Dubois","Ferro","Halden",
  ],

  ROLES: ["GK", "DEF", "DEF", "MID", "FWD"],
  ROLE_LABEL: { GK: "Goalkeeper", DEF: "Defender", MID: "Midfielder", FWD: "Forward" },
  ROLE_LETTER: { GK: "GK", DEF: "D", MID: "M", FWD: "F" },

  // Anchor positions relative to a 900x560 pitch, for the team attacking to the RIGHT.
  // Mirrored horizontally for the team attacking to the LEFT.
  FORMATION: {
    GK:  { x: 45,  y: 280 },
    DEF: { x: 190, y: 190 },
    DEF2:{ x: 190, y: 370 },
    MID: { x: 400, y: 280 },
    FWD: { x: 620, y: 280 },
  },

  // Eight hues spaced 45° apart around the wheel so any two clubs picked at
  // random are always clearly distinguishable at a glance, even as a small
  // moving dot on the pitch.
  CLUB_COLORS: ["#ff5c5c","#ff9f45","#c7e04a","#4ad991","#45d8e0","#4a90ff","#a24aff","#ff4ad9"],

  LEAGUE_SIZE: 6, // total clubs including the player's

  // Every name and every club name handed out this career is tracked here so
  // no two agents (and no two clubs) ever end up sharing an identity — which
  // used to make it look like the same "player" was appearing on both teams.
  usedNames: new Set(),
  usedClubNames: new Set(),

  resetRegistry() {
    this.usedNames.clear();
    this.usedClubNames.clear();
  },

  // Re-seeds the uniqueness registries from an existing (loaded) career, so
  // that names generated later in the same session — market refreshes, new
  // CPU signings — still can't collide with anyone already on the pitch.
  seedRegistryFromLeague(league) {
    this.resetRegistry();
    if (!league) return;
    league.clubs.forEach(c => {
      this.usedClubNames.add(c.name.toLowerCase());
      (c.roster || []).forEach(p => this.usedNames.add(p.name));
      (c.bench || []).forEach(p => this.usedNames.add(p.name));
    });
    (league.market || []).forEach(p => this.usedNames.add(p.name));
    (league.auctions || []).forEach(a => this.usedNames.add(a.player.name));
  },

  randomName() {
    for (let i = 0; i < 200; i++) {
      const n = Vec.choice(this.NAME_POOL);
      if (!this.usedNames.has(n)) { this.usedNames.add(n); return n; }
    }
    // Pool exhausted (very long career) — disambiguate with a Roman-numeral suffix.
    let n, suffix = 2;
    do { n = `${Vec.choice(this.NAME_POOL)} ${this.toRoman(suffix)}`; suffix++; } while (this.usedNames.has(n));
    this.usedNames.add(n);
    return n;
  },

  toRoman(n) {
    const table = [[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];
    let out = "";
    table.forEach(([v, sym]) => { while (n >= v) { out += sym; n -= v; } });
    return out;
  },

  randomClubName() {
    for (let i = 0; i < 200; i++) {
      const name = `FC ${Vec.choice(this.NAME_POOL)}`;
      if (!this.usedClubNames.has(name.toLowerCase())) { this.usedClubNames.add(name.toLowerCase()); return name; }
    }
    let name, suffix = 2;
    do { name = `FC ${Vec.choice(this.NAME_POOL)} ${suffix}`; suffix++; } while (this.usedClubNames.has(name.toLowerCase()));
    this.usedClubNames.add(name.toLowerCase());
    return name;
  },

  // Generates a pool of free-agent players for the draft screen.
  //
  // IMPORTANT: the squad requires exactly 1 GK, 2 DEF, 1 MID, 1 FWD. Rolling
  // each slot's role fully at random (as this used to do) could — and did —
  // sometimes produce a pool with only 0 or 1 DEF in it, making it
  // impossible to complete a legal roster and locking the player out of
  // starting a season entirely. To guarantee that can never happen, we
  // first seed the pool with a guaranteed minimum of each role (enough for
  // a real choice, not just the bare minimum), then fill any remaining
  // slots randomly among the outfield roles for variety.
  generatePool(count) {
    const minGK = Math.max(2, Math.round(count * 0.15));
    const minDEF = Math.max(4, Math.round(count * 0.3)); // 2 DEF needed — keep real options
    const minMID = Math.max(2, Math.round(count * 0.15));
    const minFWD = Math.max(2, Math.round(count * 0.15));

    const roles = [];
    for (let i = 0; i < minGK; i++) roles.push("GK");
    for (let i = 0; i < minDEF; i++) roles.push("DEF");
    for (let i = 0; i < minMID; i++) roles.push("MID");
    for (let i = 0; i < minFWD; i++) roles.push("FWD");
    while (roles.length < count) roles.push(Vec.choice(["DEF", "MID", "FWD"]));

    // Shuffle so the guaranteed roles aren't grouped together in the UI.
    for (let i = roles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [roles[i], roles[j]] = [roles[j], roles[i]];
    }

    return roles.map((role, i) => ({
      id: "p" + i + "_" + Date.now() + Math.floor(Math.random() * 1000),
      name: this.randomName(),
      role,
      age: Math.round(Vec.rand(18, 29)),
      pace: +Vec.rand(0.55, 1.0).toFixed(2),
      pass: +Vec.rand(0.55, 1.0).toFixed(2),
      shot: +Vec.rand(0.55, 1.0).toFixed(2),
      control: +Vec.rand(0.55, 1.0).toFixed(2),
      apps: 0, goalsSeason: 0, careerGoals: 0,
      elo: 0, eloHistory: [],
    }));
  },

  // Builds a balanced 5-man roster with exactly one GK, two DEF, one MID, one FWD.
  generateBalancedRoster() {
    const need = ["GK", "DEF", "DEF", "MID", "FWD"];
    return need.map(role => ({
      id: "cpu_" + Math.random().toString(36).slice(2),
      name: this.randomName(),
      role,
      age: Math.round(Vec.rand(19, 31)),
      pace: +Vec.rand(0.5, 0.95).toFixed(2),
      pass: +Vec.rand(0.5, 0.95).toFixed(2),
      shot: +Vec.rand(0.5, 0.95).toFixed(2),
      control: +Vec.rand(0.5, 0.95).toFixed(2),
      apps: 0, goalsSeason: 0, careerGoals: 0,
      elo: 0, eloHistory: [],
    }));
  }
};

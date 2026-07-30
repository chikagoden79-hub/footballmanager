class Match {
  constructor(homeClub, awayClub, aiQuality = 1) {
    this.homeClub = homeClub;
    this.awayClub = awayClub;
    this.aiQuality = aiQuality; // 1 = fully trained; lower during a club's rookie season 1

    this.home = this.spawnTeam(homeClub, "home");
    this.away = this.spawnTeam(awayClub, "away");
    this.ball = new Ball();

    this.scoreHome = 0;
    this.scoreAway = 0;
    this.shotsHome = 0;
    this.shotsAway = 0;
    this.possHome = 1;
    this.possAway = 1;

    this.frame = 0;
    this.maxFrames = 60 * 95; // ~95 seconds of real time at 1x = one full "match"
    this.finished = false;
    this.log = [];

    // Rolling buffer of recent frames for goal replays — roughly the last
    // 5 seconds of play at the base simulation rate, independent of
    // whatever playback speed the viewer has selected.
    this.replayBuffer = [];
    this.REPLAY_BUFFER_FRAMES = 300;
    this.awaitingReplay = false;
    this.pendingReplay = null;
    this.pendingKickoffTeam = null;

    this.kickoff("home");
  }

  spawnTeam(club, side) {
    return club.roster.map(attrs => {
      const slotKey = this.slotKeyFor(club.roster, attrs);
      const p = new Player(attrs, side, attrs.role, slotKey);
      return p;
    });
  }

  // Assigns each of the two DEF players a distinct formation slot (DEF / DEF2).
  slotKeyFor(roster, attrs) {
    if (attrs.role !== "DEF") return attrs.role;
    const defs = roster.filter(r => r.role === "DEF");
    return defs[0] === attrs ? "DEF" : "DEF2";
  }

  kickoff(startingTeam) {
    this.ball.reset();
    [...this.home, ...this.away].forEach(p => {
      const a = p.anchor(this);
      p.x = a.x; p.y = a.y;
      p.stamina = Math.min(100, p.stamina + 4);
      p.hasBallCooldown = 0;
    });
    // Give the kicking team's midfielder the ball at center.
    const mid = (startingTeam === "home" ? this.home : this.away).find(p => p.slotKey === "MID");
    if (mid) { mid.x = PITCH.midX + (startingTeam === "home" ? -20 : 20); mid.y = PITCH.midY; this.ball.holder = mid; }
  }

  minute() { return Math.min(90, Math.floor((this.frame / this.maxFrames) * 90)); }

  update() {
    if (this.finished || this.awaitingReplay) return;
    this.frame++;

    if (this.ball.holder) {
      if (this.ball.holder.team === "home") this.possHome++; else this.possAway++;
    }

    AI.step(this);
    this.ball.update();
    this.recordReplayFrame();

    const result = this.ball.checkGoalLine();
    if (result === "goal-home") this.scoreGoal("home");
    else if (result === "goal-away") this.scoreGoal("away");
    else if (result === "out-left" || result === "out-right") {
      // Simplified dead-ball: ball rebounds off the side netting back into play.
      this.ball.vx *= -0.7;
      this.ball.x = Vec.clamp(this.ball.x, PITCH.left + 6, PITCH.right - 6);
    }

    if (this.frame >= this.maxFrames) this.finish();
  }

  // A lightweight snapshot of everything the renderer needs to redraw this
  // instant later, purely from stored data (no live Player references) —
  // that's what lets a replay keep playing correctly even after the real
  // match has moved on to the next kickoff.
  recordReplayFrame() {
    const snap = {
      ball: { x: this.ball.x, y: this.ball.y },
      players: [...this.home, ...this.away].map(p => ({
        x: p.x, y: p.y, team: p.team, role: p.role, name: p.name, hasBall: this.ball.holder === p,
      })),
      scoreHome: this.scoreHome, scoreAway: this.scoreAway,
    };
    this.replayBuffer.push(snap);
    if (this.replayBuffer.length > this.REPLAY_BUFFER_FRAMES) this.replayBuffer.shift();
  }

  scoreGoal(scoringTeam) {
    if (scoringTeam === "home") this.scoreHome++;
    else this.scoreAway++;
    const scorer = this.ball.lastToucher;
    if (scorer && scorer.team === scoringTeam) scorer.goals++;
    const scorerName = scorer ? scorer.name : "Unknown";
    this.pushLog(`⚽ GOAL! ${scorerName} (${scoringTeam === "home" ? this.homeClub.name : this.awayClub.name})`);

    // Freeze the simulation and hand the last ~5 seconds + the goal itself
    // to the UI for a slow-motion replay before kicking off again.
    this.pendingReplay = {
      frames: this.replayBuffer.slice(),
      scoringTeam,
      scorerName,
      clubName: scoringTeam === "home" ? this.homeClub.name : this.awayClub.name,
    };
    this.pendingKickoffTeam = scoringTeam === "home" ? "away" : "home";
    this.awaitingReplay = true;
  }

  // Called by the UI once the replay has finished playing back.
  resumeAfterReplay() {
    this.awaitingReplay = false;
    this.pendingReplay = null;
    this.kickoff(this.pendingKickoffTeam || "home");
  }

  onShot(p) {
    if (p.team === "home") this.shotsHome++; else this.shotsAway++;
    this.pushLog(`🎯 Shot by ${p.name}`);
  }

  onPass(p, mate) { /* quiet — too frequent to log every pass */ }

  onSave(gk, shooter) {
    this.pushLog(`🧤 SAVE! ${gk.name} denies ${shooter.name}`);
  }

  onTackle(winner, loser) {
    this.pushLog(`🛡️ ${winner.name} wins the ball off ${loser.name}`);
  }

  onPossessionChange(p) { /* used by AI; no log needed for routine pickups */ }

  finish() {
    this.finished = true;
    this.pushLog(`🏁 Full time: ${this.scoreHome} - ${this.scoreAway}`);
  }

  pushLog(text) {
    this.log.push(text);
    if (this.log.length > 60) this.log.shift();
  }

  possessionPct() {
    const total = this.possHome + this.possAway || 1;
    return { home: Math.round((this.possHome / total) * 100), away: Math.round((this.possAway / total) * 100) };
  }

  // ---------------------------------------------------------------- render
  draw(ctx) {
    Match.drawPitch(ctx);
    Match.drawBallTrail(ctx, this.ball.trail, this.ball.radius);
    [...this.home, ...this.away].forEach(p => {
      const color = p.team === "home" ? this.homeClub.color : this.awayClub.color;
      Match.drawPlayerDot(ctx, p.x, p.y, p.radius, color, p.role, p.name, this.ball.holder === p, p.stamina);
    });
    Match.drawBall(ctx, this.ball.x, this.ball.y, this.ball.radius);
  }

  // Draws one recorded replay frame (no live Player objects involved) —
  // shared static helpers below keep this visually identical to a live frame.
  static drawReplayFrame(ctx, snap, homeColor, awayColor) {
    Match.drawPitch(ctx);
    snap.players.forEach(p => {
      const color = p.team === "home" ? homeColor : awayColor;
      Match.drawPlayerDot(ctx, p.x, p.y, 13, color, p.role, p.name, p.hasBall, 100);
    });
    Match.drawBall(ctx, snap.ball.x, snap.ball.y, 7);
  }

  static drawPitch(ctx) {
    const W = PITCH.W, H = PITCH.H;
    ctx.clearRect(0, 0, W, H);

    const stripeW = 45;
    for (let x = 0; x < W; x += stripeW) {
      ctx.fillStyle = (Math.floor(x / stripeW) % 2 === 0) ? "#12331f" : "#0f2c1b";
      ctx.fillRect(x, 0, stripeW, H);
    }

    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 2;
    ctx.strokeRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    ctx.beginPath(); ctx.moveTo(PITCH.midX, PITCH.top); ctx.lineTo(PITCH.midX, PITCH.bottom); ctx.stroke();
    ctx.beginPath(); ctx.arc(PITCH.midX, PITCH.midY, 55, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeRect(PITCH.left, PITCH.goalTop - 40, 90, (PITCH.goalBottom - PITCH.goalTop) + 80);
    ctx.strokeRect(PITCH.right - 90, PITCH.goalTop - 40, 90, (PITCH.goalBottom - PITCH.goalTop) + 80);

    ctx.save();
    ctx.shadowBlur = 18; ctx.shadowColor = "#ffb454";
    ctx.strokeStyle = "#ffd9a0"; ctx.lineWidth = 3;
    ctx.strokeRect(PITCH.left - 8, PITCH.goalTop, 8, PITCH.goalBottom - PITCH.goalTop);
    ctx.strokeRect(PITCH.right, PITCH.goalTop, 8, PITCH.goalBottom - PITCH.goalTop);
    ctx.restore();
  }

  static drawBallTrail(ctx, trail, radius) {
    trail.forEach((pos, i) => {
      ctx.globalAlpha = (i / trail.length) * 0.35;
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(pos.x, pos.y, radius * 0.75, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  static drawBall(ctx, x, y, radius) {
    ctx.beginPath();
    ctx.fillStyle = "#f4f4f4";
    ctx.shadowBlur = 8; ctx.shadowColor = "#fff";
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // A clearly readable stamina ring (a depleting arc, colour-coded green →
  // amber → red) around every player, plus their role letter and name —
  // this is the main visual tell for fatigue and squad management.
  static drawPlayerDot(ctx, x, y, radius, color, role, name, hasBall, stamina) {
    const ringR = radius + 6;

    // Background track (what's "used up").
    ctx.beginPath();
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 3;
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Depleting stamina arc, drawn clockwise from the top.
    const pct = Vec.clamp((stamina != null ? stamina : 100) / 100, 0, 1);
    const staminaColor = pct > 0.55 ? "#59d98e" : (pct > 0.28 ? "#ffd166" : "#ff6b6b");
    ctx.beginPath();
    ctx.strokeStyle = staminaColor;
    ctx.lineWidth = 3;
    ctx.arc(x, y, ringR, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
    ctx.stroke();

    // Body.
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    if (hasBall) {
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, radius + 3, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.fillStyle = "#0a1120";
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(GAME_DATA.ROLE_LETTER[role] || "?", x, y + 3);

    // Player name above the dot — single token, so it never crowds neighbours.
    ctx.fillStyle = "#eef1f6";
    ctx.font = "9px sans-serif";
    ctx.fillText(name, x, y - radius - 9);
  }
}

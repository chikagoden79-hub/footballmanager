// All decision-making for the 10 outfield agents + 2 goalkeepers lives here.
// Deliberately simple and readable: weighted scoring instead of a trained model,
// so it is easy to tune, debug and extend (a real project's actual first draft).
//
// Two multipliers shape how "sharp" a team looks, on top of individual
// attributes:
//  - match.aiQuality (0.5..1): during a club's rookie first season, this
//    starts low and climbs match by match toward 1 as the season progresses —
//    visible, gradual improvement instead of the team playing at full
//    strength from kickoff one of season one. From season 2 onward it's
//    always 1 (fully trained).
//  - club.chemistry (0..1): squad continuity. The same back line and midfield
//    playing together match after match reads passing lanes better and
//    holds a tighter shape; swapping the starting XI resets a chunk of it.
const AI = {

  DECISION_INTERVAL: 22, // frames between a ball-carrier's action reconsiderations
  TACKLE_RANGE: 30,
  PICKUP_RANGE: 18,

  step(match) {
    const { home, away, ball } = match;
    const all = [...home, ...away];

    all.forEach(p => p.tickCooldown());

    this.handlePossessionContests(match);

    all.forEach(p => {
      if (p.role === "GK") { this.driveGoalkeeper(p, match); return; }
      if (ball.holder === p) { this.driveCarrier(p, match); return; }
      this.driveOffBall(p, match);
    });

    resolvePlayerCollisions(all);
  },

  attackDir(team) { return team === "home" ? 1 : -1; },
  goalX(team) { return team === "home" ? PITCH.right : PITCH.left; },
  ownGoalX(team) { return team === "home" ? PITCH.left : PITCH.right; },

  // A team's combined "sharpness" this instant: how far past its rookie
  // season it is, multiplied by how well-drilled its current XI is.
  teamSkill(team, match) {
    const club = team === "home" ? match.homeClub : match.awayClub;
    const chem = club && club.chemistry != null ? club.chemistry : 0.3;
    const quality = match.aiQuality != null ? match.aiQuality : 1;
    return Vec.clamp(quality * (0.75 + chem * 0.25), 0.35, 1);
  },

  // --- Loose-ball pickups and tackling ---------------------------------
  handlePossessionContests(match) {
    const { home, away, ball } = match;
    const all = [...home, ...away];

    if (ball.noPickupFrames > 0) ball.noPickupFrames--;

    if (!ball.holder) {
      let best = null, bestDist = Infinity;
      all.forEach(p => {
        if (p.hasBallCooldown > 0) return;
        if (p === ball.noPickupFor && ball.noPickupFrames > 0) return; // this shot already beat the keeper
        const d = Vec.dist(p.x, p.y, ball.x, ball.y);
        if (d < this.PICKUP_RANGE && d < bestDist) { best = p; bestDist = d; }
      });
      if (best) {
        ball.holder = best;
        ball.lastToucher = best;
        match.onPossessionChange(best);
      }
      return;
    }

    // Tackling: opponents near the current holder can contest the ball.
    const holder = ball.holder;
    if (holder.hasBallCooldown > 0) return;
    const opponents = holder.team === "home" ? away : home;
    let challenger = null, bestDist = Infinity;
    opponents.forEach(o => {
      if (o.hasBallCooldown > 0) return;
      const d = Vec.dist(o.x, o.y, holder.x, holder.y);
      if (d < this.TACKLE_RANGE && d < bestDist) { challenger = o; bestDist = d; }
    });
    if (!challenger) return;

    const holderRoll = Math.random() * (0.6 + holder.control);
    const challengerRoll = Math.random() * (0.5 + challenger.control);
    if (challengerRoll > holderRoll) {
      holder.hasBallCooldown = 25;
      challenger.hasBallCooldown = 15;
      ball.holder = challenger;
      ball.lastToucher = challenger;
      match.onTackle(challenger, holder);
    }
  },

  // --- Goalkeeper ---------------------------------------------------------
  driveGoalkeeper(gk, match) {
    const { ball } = match;
    const ownX = this.ownGoalX(gk.team);
    const boxDepth = 90;
    const inOwnBox = (gk.team === "home" && ball.x < PITCH.left + boxDepth) ||
                      (gk.team === "away" && ball.x > PITCH.right - boxDepth);

    if (!ball.holder && inOwnBox) {
      // Come off the line to collect a loose ball in the box.
      gk.moveToward(ball.x, ball.y, 0.9);
    } else if (ball.holder === gk) {
      // Immediately release: find the least-marked teammate to start the move.
      this.driveCarrier(gk, match, true);
    } else {
      const targetY = Vec.clamp(ball.y, PITCH.goalTop + 12, PITCH.goalBottom - 12);
      const targetX = gk.team === "home" ? PITCH.left + 10 : PITCH.right - 10;
      gk.moveToward(targetX, targetY, 0.6);
    }
    gk.clampToPitch();
  },

  // --- Ball carrier decision loop ------------------------------------------
  driveCarrier(p, match, forcePass = false) {
    p._decisionClock = (p._decisionClock || 0) + 1;
    const dir = this.attackDir(p.team);
    const goalX = this.goalX(p.team);
    const goalY = PITCH.goalMouthY;
    const distToGoal = Vec.dist(p.x, p.y, goalX, goalY);
    const skill = this.teamSkill(p.team, match);

    // A rookie/low-chemistry team takes a little longer to make up its mind —
    // sharper teams react faster. This alone reads as "still learning" early
    // in a first season, without any special-cased dialogue or banners.
    const effectiveInterval = Math.round(this.DECISION_INTERVAL * (1.6 - 0.6 * skill));
    const readyToDecide = forcePass || p._decisionClock >= effectiveInterval;

    if (readyToDecide) {
      p._decisionClock = 0;
      const opponents = p.team === "home" ? match.away : match.home;
      const teammates = (p.team === "home" ? match.home : match.away).filter(t => t !== p && t.role !== "GK");
      const ownGK = (p.team === "home" ? match.home : match.away).find(t => t.role === "GK");

      const shotBlockers = opponents.filter(o => o.role !== "GK"); // the keeper standing in goal shouldn't itself deter a shot
      const laneBlocked = this.isLaneBlocked(p.x, p.y, goalX, goalY, shotBlockers, 40);
      const shotScore = forcePass ? -1 : (distToGoal < 320 ? (1 - distToGoal / 320) * (0.7 + p.shot) * (laneBlocked ? 0.4 : 1) * (0.6 + skill * 0.4) : 0);

      let bestMate = null, bestMateScore = -1;
      teammates.forEach(t => {
        const progresses = (t.x - p.x) * dir; // positive if teammate is further upfield
        if (progresses < -40) return; // don't consider backward passes unless desperate
        const laneClear = !this.isLaneBlocked(p.x, p.y, t.x, t.y, opponents, 34);
        const dist = Vec.dist(p.x, p.y, t.x, t.y);
        if (dist < 40 || dist > 420) return;
        let score = (0.4 + progresses / 500) * (laneClear ? 1 : 0.35) * (0.5 + p.pass) * (0.7 + skill * 0.3);
        if (score > bestMateScore) { bestMateScore = score; bestMate = t; }
      });

      // Professional touch: under real pressure with nothing safe ahead, a
      // team plays it back to its own keeper to reset, instead of forcing a
      // hopeless ball forward — real teams recycle possession like this all
      // the time. Only kicks in when actually pressed and only for a genuine
      // outfield player (the keeper already has its own release logic).
      let backpassScore = -1;
      if (ownGK && p.role !== "GK" && !forcePass) {
        const nearestOppDist = Math.min(...opponents.map(o => Vec.dist(o.x, o.y, p.x, p.y)));
        const underPressure = nearestOppDist < 55;
        const noGoodOptions = bestMateScore < 0.32 && shotScore < 0.15;
        if (underPressure && noGoodOptions) {
          backpassScore = 0.5 + skill * 0.2;
        }
      }

      const passScore = forcePass ? (bestMate ? 999 : 0) : bestMateScore;
      const dribbleScore = forcePass ? -1 : 0.35 + Math.random() * 0.3;

      if (shotScore > passScore && shotScore > dribbleScore && shotScore > backpassScore && shotScore > 0.15) {
        this.takeShot(p, match, goalX, goalY);
        return;
      }
      if (backpassScore > passScore && backpassScore > dribbleScore) {
        this.makePass(p, match, ownGK, skill);
        return;
      }
      if (passScore > dribbleScore && bestMate) {
        this.makePass(p, match, bestMate, skill);
        return;
      }
      // else: fall through to dribble movement below
    }

    this.dribble(p, match, goalX, goalY);
  },

  isLaneBlocked(x1, y1, x2, y2, opponents, corridor) {
    const lineLen = Vec.dist(x1, y1, x2, y2) || 1;
    return opponents.some(o => {
      const t = Vec.clamp(((o.x - x1) * (x2 - x1) + (o.y - y1) * (y2 - y1)) / (lineLen * lineLen), 0, 1);
      const px = x1 + t * (x2 - x1), py = y1 + t * (y2 - y1);
      return Vec.dist(o.x, o.y, px, py) < corridor;
    });
  },

  dribble(p, match, goalX, goalY) {
    const opponents = p.team === "home" ? match.away : match.home;
    let nearestOpp = null, nearestDist = Infinity;
    opponents.forEach(o => {
      const d = Vec.dist(p.x, p.y, o.x, o.y);
      if (d < nearestDist) { nearestDist = d; nearestOpp = o; }
    });

    let targetX = goalX, targetY = goalY;
    if (nearestOpp && nearestDist < 80) {
      // Sidestep the nearest defender rather than running straight into them.
      const away = p.y - nearestOpp.y;
      targetY = p.y + (away >= 0 ? 1 : -1) * 60;
      targetY = Vec.clamp(targetY, PITCH.top + 10, PITCH.bottom - 10);
    }
    p.moveToward(targetX, targetY);
    p.clampToPitch();
  },

  takeShot(p, match, goalX, goalY) {
    const skill = this.teamSkill(p.team, match);
    const inaccuracy = (1 - p.shot) * 70 * (1.5 - 0.5 * skill);
    const targetY = Vec.clamp(goalY + Vec.rand(-inaccuracy, inaccuracy), PITCH.goalTop + 6, PITCH.goalBottom - 6);
    const power = 9 + p.shot * 6;
    const ang = Vec.angleTo(p.x, p.y, goalX, targetY);
    const ball = match.ball;
    ball.kick(Math.cos(ang) * power, Math.sin(ang) * power);
    p.hasBallCooldown = 18;
    p.shots++;
    match.onShot(p);

    // Resolve the keeper's chance to save right here, instead of letting
    // proximity-based pickup decide it (a stationed keeper would catch almost
    // everything, since they already sit a few steps from the goal line).
    const defenders = p.team === "home" ? match.away : match.home;
    const gk = defenders.find(d => d.role === "GK");
    if (!gk) return;

    const gkSkill = this.teamSkill(gk.team, match);
    const cornerness = Vec.clamp(Math.abs(targetY - PITCH.goalMouthY) / ((PITCH.goalBottom - PITCH.goalTop) / 2), 0, 1);
    const distFactor = Vec.clamp(1 - Vec.dist(p.x, p.y, goalX, goalY) / 340, 0, 1); // closer shots are harder to react to
    const saveChance = Vec.clamp(0.52 + gk.control * 0.3 * (0.6 + gkSkill * 0.4) - cornerness * 0.55 - distFactor * 0.25 - p.shot * 0.15, 0.05, 0.85);

    if (Math.random() < saveChance) {
      ball.holder = gk;
      ball.lastToucher = gk;
      ball.vx = 0; ball.vy = 0;
      gk.hasBallCooldown = 14;
      match.onSave(gk, p);
    } else {
      ball.noPickupFor = gk;
      ball.noPickupFrames = 45; // long enough for the shot to cross the line unmolested by the keeper
    }
  },

  makePass(p, match, mate, skillOverride) {
    const skill = skillOverride != null ? skillOverride : this.teamSkill(p.team, match);
    const dist = Vec.dist(p.x, p.y, mate.x, mate.y);
    const inaccuracy = (1 - p.pass) * 40 * (1.5 - 0.5 * skill);
    const targetX = mate.x + Vec.rand(-inaccuracy, inaccuracy);
    const targetY = mate.y + Vec.rand(-inaccuracy, inaccuracy);
    const power = Vec.clamp(dist / 16, 4, 11);
    const ang = Vec.angleTo(p.x, p.y, targetX, targetY);
    match.ball.kick(Math.cos(ang) * power, Math.sin(ang) * power);
    p.hasBallCooldown = 12;
    match.onPass(p, mate);
  },

  // --- Off-ball movement ----------------------------------------------------
  driveOffBall(p, match) {
    const { ball } = match;
    const anchor = p.anchor(match);
    const teamHasBall = ball.holder && ball.holder.team === p.team;
    const oppHasBall = ball.holder && ball.holder.team !== p.team;
    const dir = this.attackDir(p.team);
    const skill = this.teamSkill(p.team, match);

    // A constant, per-player "breathing" jog: even a player who is exactly on
    // target keeps drifting in a small loop instead of freezing solid. This
    // alone is what turns a static-looking off-ball shape into something
    // that reads as eleven live players rather than eleven parked cones.
    // Lower-skill teams jitter a bit more (less disciplined shape), which
    // also doubles as a visible "still finding their feet" tell early in a
    // rookie season.
    const phase = (p.id ? this.hashPhase(p.id) : 0) + match.frame * 0.02;
    const jitterMag = 14 + (1 - skill) * 16;
    const jitterX = Math.cos(phase) * jitterMag;
    const jitterY = Math.sin(phase * 1.3) * jitterMag;

    let targetX = anchor.x, targetY = anchor.y;
    let speedBoost = 0.9;

    if (teamHasBall) {
      // Push forward from the anchor and spread away from the ball-carrier's
      // line — bigger push so attacking phases visibly stretch the team
      // upfield instead of everyone idling near their anchor. Better
      // chemistry/skill means a cleaner, more coordinated spread.
      const push = (120 + skill * 40) * dir;
      targetX = anchor.x + push;
      const spread = (p.y < ball.y ? -1 : 1) * (30 + skill * 14);
      targetY = Vec.lerp(anchor.y, ball.y + spread, 0.35);

      // The single most advanced outfield teammate makes an extra forward
      // run beyond the line, to create a runner threatening in behind.
      if (this.mostAdvancedOffBall(p.team, match) === p) {
        targetX += (50 + skill * 30) * dir;
        speedBoost = 1.05;
      }
      targetX += jitterX * 0.5;
      targetY += jitterY * 0.5;
    } else if (oppHasBall) {
      // Two nearest teammates press the carrier together (not just one),
      // so the ball-carrier actually feels chased. Everyone else holds a
      // compact defensive shape a bit tighter than before.
      const pressers = this.nearestDefenders(p.team, match, 2);
      if (pressers.includes(p)) {
        targetX = Vec.lerp(p.x, ball.holder.x, 0.55);
        targetY = Vec.lerp(p.y, ball.holder.y, 0.55);
        speedBoost = 1.05;
      } else {
        targetX = anchor.x - 40 * dir;
        targetY = anchor.y;
        targetX += jitterX * 0.6;
        targetY += jitterY * 0.6;
      }
    } else {
      // Loose ball: the closest chaser sprints for it, everyone else jogs
      // toward a supporting position instead of standing dead still.
      const chaser = this.nearestChaser(p.team, match);
      if (chaser === p) {
        targetX = ball.x; targetY = ball.y; speedBoost = 1.05;
      } else {
        targetX = Vec.lerp(anchor.x, ball.x, 0.2) + jitterX;
        targetY = Vec.lerp(anchor.y, ball.y, 0.2) + jitterY;
      }
    }

    targetX = Vec.clamp(targetX, PITCH.left + 15, PITCH.right - 15);
    targetY = Vec.clamp(targetY, PITCH.top + 5, PITCH.bottom - 5);
    p.moveToward(targetX, targetY, speedBoost);
    p.clampToPitch();
  },

  // Cheap deterministic 0..2π phase from a player id, so each player's idle
  // jog is out of sync with everyone else's instead of the whole team
  // bobbing in unison.
  hashPhase(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return (h % 1000) / 1000 * Math.PI * 2;
  },

  mostAdvancedOffBall(team, match) {
    const mates = (team === "home" ? match.home : match.away).filter(t => t.role !== "GK" && t !== match.ball.holder);
    const dir = this.attackDir(team);
    let best = null, bestX = -Infinity * dir;
    mates.forEach(t => {
      const adv = t.x * dir;
      if (best === null || adv > bestX) { bestX = adv; best = t; }
    });
    return best;
  },

  nearestDefenders(team, match, n) {
    const teammates = (team === "home" ? match.home : match.away).filter(t => t.role !== "GK");
    return teammates
      .slice()
      .sort((a, b) => Vec.dist(a.x, a.y, match.ball.x, match.ball.y) - Vec.dist(b.x, b.y, match.ball.x, match.ball.y))
      .slice(0, n);
  },

  nearestChaser(team, match) {
    const teammates = (team === "home" ? match.home : match.away).filter(t => t.role !== "GK");
    let best = null, bestDist = Infinity;
    teammates.forEach(t => {
      const d = Vec.dist(t.x, t.y, match.ball.x, match.ball.y);
      if (d < bestDist) { bestDist = d; best = t; }
    });
    return best;
  }
};

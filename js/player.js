class Player {
  constructor(attrs, team, role, slotKey) {
    this.id = attrs.id;
    this.name = attrs.name;
    this.pace = attrs.pace;
    this.pass = attrs.pass;
    this.shot = attrs.shot;
    this.control = attrs.control;
    this.role = role;
    this.slotKey = slotKey; // which formation anchor this player fills (GK / DEF / DEF2 / MID / FWD)

    this.team = team;       // 'home' | 'away'
    this.radius = 13;
    this.x = 0; this.y = 0;
    this.facing = 0;
    this.stamina = 100;

    this.hasBallCooldown = 0; // frames until this player may next take/win the ball
    this.goals = 0;
    this.shots = 0;
  }

  anchor(match) {
    const f = GAME_DATA.FORMATION[this.slotKey];
    if (this.team === "home") return { x: f.x, y: f.y };
    return { x: PITCH.W - f.x, y: f.y };
  }

  // Moves the player one physics step toward (tx, ty), capped by pace and stamina.
  moveToward(tx, ty, maxSpeedBoost = 1) {
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) return;
    this.facing = Math.atan2(dy, dx);
    const staminaFactor = 0.55 + 0.45 * (this.stamina / 100);
    const speed = (1.6 + this.pace * 1.8) * staminaFactor * maxSpeedBoost;
    const step = Math.min(speed, d);
    this.x += (dx / d) * step;
    this.y += (dy / d) * step;
    this.stamina = Math.max(15, this.stamina - 0.014 * (speed / 2));
  }

  clampToPitch() {
    this.x = Vec.clamp(this.x, PITCH.left + this.radius / 2, PITCH.right - this.radius / 2);
    this.y = Vec.clamp(this.y, PITCH.top, PITCH.bottom);
  }

  tickCooldown() { if (this.hasBallCooldown > 0) this.hasBallCooldown--; }
}

// Resolves circle-circle overlap between all players so bodies don't stack.
function resolvePlayerCollisions(players) {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius;
      if (dist < minDist) {
        if (dist === 0) { dx = Vec.rand(-1, 1); dy = Vec.rand(-1, 1); dist = 0.01; }
        const overlap = (minDist - dist) / 2;
        const nx = dx / dist, ny = dy / dist;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        a.clampToPitch(); b.clampToPitch();
      }
    }
  }
}

// Pitch geometry, shared by ball, players and the renderer.
const PITCH = {
  W: 900, H: 560,
  MARGIN: 40,
  get left() { return this.MARGIN; },
  get right() { return this.W - this.MARGIN; },
  get top() { return this.MARGIN; },
  get bottom() { return this.H - this.MARGIN; },
  get midX() { return this.W / 2; },
  get midY() { return this.H / 2; },
  goalTop: 230,
  goalBottom: 330,
  get goalMouthY() { return (this.goalTop + this.goalBottom) / 2; },
};

class Ball {
  constructor() {
    this.radius = 7;
    this.friction = 0.985;
    this.holder = null;      // Player currently in control, or null when loose
    this.lastToucher = null; // Last player who touched it (for possession stats / interceptions)
    this.trail = [];
    this.reset();
  }

  reset(x = PITCH.midX, y = PITCH.midY) {
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.holder = null;
    this.trail = [];
    this.noPickupFor = null;
    this.noPickupFrames = 0;
  }

  kick(vx, vy) {
    this.vx = vx; this.vy = vy;
    this.holder = null;
  }

  update() {
    if (this.holder) {
      // Ball glued slightly ahead of its holder in their facing direction.
      const dir = this.holder.facing || 0;
      this.x = this.holder.x + Math.cos(dir) * (this.holder.radius + this.radius + 2);
      this.y = this.holder.y + Math.sin(dir) * (this.holder.radius + this.radius + 2);
      this.vx = 0; this.vy = 0;
    } else {
      this.x += this.vx;
      this.y += this.vy;
      this.vx *= this.friction;
      this.vy *= this.friction;
      if (Math.hypot(this.vx, this.vy) < 0.05) { this.vx = 0; this.vy = 0; }

      // Touchlines (top/bottom): bounce back into play, softened.
      if (this.y <= PITCH.top && this.vy < 0) { this.y = PITCH.top; this.vy *= -0.6; }
      if (this.y >= PITCH.bottom && this.vy > 0) { this.y = PITCH.bottom; this.vy *= -0.6; }
    }

    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 7) this.trail.shift();
  }

  // Returns 'goal-home' | 'goal-away' | 'out' | null when the ball crosses a goal line.
  checkGoalLine() {
    if (this.x - this.radius <= PITCH.left) {
      if (this.y > PITCH.goalTop && this.y < PITCH.goalBottom) return "goal-away"; // ball entered left goal -> away team scores
      return "out-left";
    }
    if (this.x + this.radius >= PITCH.right) {
      if (this.y > PITCH.goalTop && this.y < PITCH.goalBottom) return "goal-home";
      return "out-right";
    }
    return null;
  }
}

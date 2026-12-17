// Demo-tilstandens bevægelsesmodel (bruges kun uden PLC).
// Kører en lineær bane fra nuværende position til målet med trapez-profil
// (accelerer, kør med max hastighed, brems), ligesom en interpoleret flytning.

export class DemoAxes {
  constructor(opts, start) {
    this.speed = opts.hastighed;      // mm/s
    this.accel = opts.acceleration;   // mm/s²
    this.pos = { ...start };
    this.target = { ...start };
    this.v = 0;
    this.moving = false;
    this.onPos = true;
  }

  startMove(t) {
    this.target = { x: t.x, y: t.y, z: t.z };
    this.from = { ...this.pos };
    const dx = t.x - this.pos.x, dy = t.y - this.pos.y, dz = t.z - this.pos.z;
    this.L = Math.hypot(dx, dy, dz);
    this.s = 0;
    if (this.L < 1e-6) {
      this.moving = false;
      this.onPos = true;
      return;
    }
    this.dir = { x: dx / this.L, y: dy / this.L, z: dz / this.L };
    this.moving = true;
    this.onPos = false;
  }

  update(dt) {
    if (!this.moving) { this.v = 0; return; }
    const remaining = this.L - this.s;
    const vBrake = Math.sqrt(2 * this.accel * Math.max(remaining, 0));
    this.v = Math.min(this.v + this.accel * dt, this.speed, vBrake);
    this.s += this.v * dt;
    if (this.s >= this.L - 1e-4) {
      this.s = this.L;
      this.pos = { ...this.target };
      this.v = 0;
      this.moving = false;
      this.onPos = true;
      return;
    }
    this.pos = {
      x: this.from.x + this.dir.x * this.s,
      y: this.from.y + this.dir.y * this.s,
      z: this.from.z + this.dir.z * this.s,
    };
  }
}

// "Blæk" på pladen: et lærred i maskinens koordinater (mm), som både 3D og 2D viser.

// Området lærredet dækker, i maskinens koordinater (mm). Hele åbningen i rammen.
export const INK_AREA = { x0: -80, y0: -40, w: 520, h: 520 };

export class Ink {
  constructor(cfg, pxPerMm = 3) {
    this.k = pxPerMm;
    this.area = INK_AREA;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(this.area.w * this.k);
    this.canvas.height = Math.round(this.area.h * this.k);
    this.ctx = this.canvas.getContext('2d');
    this.lineWidth = cfg.maskine.stregBredde;
    this.color = cfg.maskine.stregFarve;
    this.last = null;
    this.lastDown = false;
    this.dirty = true;
    this.length = 0; // tegnet længde i mm
  }

  px(x, y) {
    return [(x - this.area.x0) * this.k, (this.area.y0 + this.area.h - y) * this.k];
  }

  // Kaldes hver cyklus med pennens position, og om den er nede.
  add(x, y, down) {
    if (down) {
      const ctx = this.ctx;
      ctx.strokeStyle = this.color;
      ctx.fillStyle = this.color;
      ctx.lineWidth = this.lineWidth * this.k;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const [px, py] = this.px(x, y);
      if (this.lastDown && this.last) {
        const [lx, ly] = this.px(this.last.x, this.last.y);
        if (lx !== px || ly !== py) {
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(px, py);
          ctx.stroke();
          this.length += Math.hypot(x - this.last.x, y - this.last.y);
          this.dirty = true;
        }
      } else {
        ctx.beginPath();
        ctx.arc(px, py, this.lineWidth * this.k / 2, 0, Math.PI * 2);
        ctx.fill();
        this.dirty = true;
      }
    }
    this.lastDown = down;
    this.last = { x, y };
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.length = 0;
    this.lastDown = false;
    this.dirty = true;
  }
}

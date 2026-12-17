// Pladen set lige ovenfra, uden maskinen. Forsiden (PLC-siden) er nederst.

export class Plate2D {
  constructor(canvas, readout, cfg, ink) {
    this.canvas = canvas;
    this.readout = readout;
    this.cfg = cfg;
    this.ink = ink;
    this.ctx = canvas.getContext('2d');
    this.view = null;
    canvas.addEventListener('mousemove', e => this.onMove(e));
    canvas.addEventListener('mouseleave', () => (this.readout.textContent = ''));
  }

  onMove(e) {
    if (!this.view) return;
    const r = this.canvas.getBoundingClientRect();
    const { s, ox, oy, x0, y1 } = this.view;
    const x = (e.clientX - r.left - ox) / s + x0;
    const y = y1 - (e.clientY - r.top - oy) / s;
    this.readout.textContent = `X ${x.toFixed(1)}   Y ${y.toFixed(1)} mm`;
  }

  draw(st) {
    const c = this.canvas, ctx = this.ctx;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const a = this.ink.area;
    const m = this.cfg.maskine;
    const pad = 40;
    const x0 = a.x0, x1 = a.x0 + a.w, y0 = a.y0, y1 = a.y0 + a.h;
    const s = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
    const ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
    this.view = { s, ox, oy, x0, y1 };
    const X = x => ox + (x - x0) * s;
    const Y = y => oy + (y1 - y) * s;

    ctx.fillStyle = '#23272d';
    ctx.fillRect(0, 0, W, H);

    // Åbningen i rammen (blæk-området) og selve pladen
    ctx.fillStyle = '#e4e7ea';
    ctx.fillRect(X(x0), Y(y1), (x1 - x0) * s, (y1 - y0) * s);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(X(m.offsetX), Y(m.offsetY + m.pladeDybde), m.pladeBredde * s, m.pladeDybde * s);

    // Gitter: 10 mm tyndt, 50 mm tydeligere
    ctx.lineWidth = 1;
    for (const [step, color] of [[10, 'rgba(0,0,0,0.05)'], [50, 'rgba(0,0,0,0.12)']]) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { ctx.moveTo(X(x) + 0.5, Y(y0)); ctx.lineTo(X(x) + 0.5, Y(y1)); }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { ctx.moveTo(X(x0), Y(y) + 0.5); ctx.lineTo(X(x1), Y(y) + 0.5); }
      ctx.stroke();
    }

    // Pladens kant
    ctx.strokeStyle = '#9aa4ad';
    ctx.strokeRect(X(m.offsetX), Y(m.offsetY + m.pladeDybde), m.pladeBredde * s, m.pladeDybde * s);

    // Arbejdsfelt
    ctx.strokeStyle = '#2f80ed';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(X(0), Y(m.maxY), m.maxX * s, m.maxY * s);
    ctx.setLineDash([]);

    // Blæk
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.ink.canvas, X(x0), Y(y1), a.w * s, a.h * s);

    // Akser ved 0,0
    const arrow = (x, y, dx, dy, color, label) => {
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
      const L = 40 * s, ex = X(x) + dx * L, ey = Y(y) - dy * L;
      ctx.beginPath(); ctx.moveTo(X(x), Y(y)); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex + dx * 7, ey - dy * 7);
      ctx.lineTo(ex - dy * 4, ey - dx * 4);
      ctx.lineTo(ex + dy * 4, ey + dx * 4);
      ctx.fill();
      ctx.font = 'bold 12px Segoe UI, Arial';
      ctx.fillText(label, ex + dx * 10 - 4 + dy * 6, ey - dy * 10 + 4);
    };
    arrow(0, 0, 1, 0, '#d63031', 'X');
    arrow(0, 0, 0, 1, '#1e9e57', 'Y');
    ctx.fillStyle = '#2f80ed';
    ctx.beginPath(); ctx.arc(X(0), Y(0), 3.5, 0, Math.PI * 2); ctx.fill();

    // Lineal-tal
    ctx.fillStyle = '#9aa3ad';
    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'center';
    for (let x = 0; x <= m.maxX; x += 50) ctx.fillText(String(x), X(x), Y(y0) + 14);
    ctx.textAlign = 'right';
    for (let y = 0; y <= m.maxY; y += 50) ctx.fillText(String(y), X(x0) - 5, Y(y) + 4);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c8cdd3';
    ctx.font = '12px Segoe UI, Arial';
    ctx.fillText('FORAN  (PLC-siden)', X((x0 + x1) / 2), Y(y0) + 30);
    ctx.textAlign = 'left';

    // Mål
    if (st.target) {
      const tx = X(st.target.x), ty = Y(st.target.y);
      ctx.strokeStyle = '#f0a020'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tx - 6, ty - 6); ctx.lineTo(tx + 6, ty + 6);
      ctx.moveTo(tx + 6, ty - 6); ctx.lineTo(tx - 6, ty + 6);
      ctx.stroke();
    }

    // Tuschen
    const px = X(st.pos.x), py = Y(st.pos.y);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = st.penDown ? '#d42030' : '#3b4450';
    ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px - 12, py); ctx.lineTo(px - 4, py);
    ctx.moveTo(px + 4, py); ctx.lineTo(px + 12, py);
    ctx.moveTo(px, py - 12); ctx.lineTo(px, py - 4);
    ctx.moveTo(px, py + 4); ctx.lineTo(px, py + 12);
    ctx.stroke();
    if (st.penDown) {
      ctx.fillStyle = '#d42030';
      ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}

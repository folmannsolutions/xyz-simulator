// Henter tilstand fra broen (/api/plc), som læser PLCSIM Advanced.
// Broen sender alle punkter pennen har været i siden sidst, så stregen bliver præcis.

const sleep = ms => new Promise(r => setTimeout(r, ms));

export class PlcClient {
  constructor() {
    this.seq = 0;
    this.state = null;
    this.error = null;
    this.running = false;
    this.onPoint = null; // (x, y, z) for hvert nyt punkt
    this.onReset = null; // (pos) når der startes forfra
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.seq = 0;
    this.loop();
  }

  stop() {
    this.running = false;
  }

  async loop() {
    while (this.running) {
      try {
        const res = await fetch('/api/plc?since=' + this.seq, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const s = await res.json();
        if (!this.running) break;
        if (s.nulstil) {
          if (this.onReset) this.onReset(s.pos);
        } else if (this.onPoint) {
          for (const p of s.punkter) this.onPoint(p[0], p[1], p[2]);
        }
        this.seq = s.seq;
        this.state = s;
        this.error = null;
        await sleep(15);
      } catch (err) {
        this.error = 'Ingen forbindelse til broen. Kører start.bat stadig?';
        this.state = null;
        this.seq = 0;
        await sleep(1000);
      }
    }
  }

  // Skriv til PLC'en. tag kan være en streng eller en liste. puls = ms før den sættes tilbage til false.
  async write(tag, vaerdi, puls = 0) {
    try {
      const res = await fetch('/api/skriv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag, vaerdi, puls }),
      });
      const r = await res.json();
      if (!r.ok) this.error = r.fejl;
    } catch (err) {
      this.error = 'Kunne ikke skrive til PLC: ' + err.message;
    }
  }
}

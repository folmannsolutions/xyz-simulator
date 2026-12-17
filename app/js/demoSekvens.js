// Demo-tilstandens testbane: samme trin som et FB1 "Program" fra klassen, genskrevet i JavaScript,
// så 3D og tegning kan testes uden PLC. FB1 selv bliver ikke rørt.
// Når simulatoren kører mod PLCSIM Advanced, bruges denne fil ikke; så er det PLC'en, der styrer.

export const TRIN_NAVNE = {
  10: 'Klar', 15: 'Beregn figur', 20: 'Kør til start', 21: 'Vent',
  30: 'Kør til punkt', 31: 'Vent og tæl', 40: 'Pen op', 41: 'Vent',
  50: 'Næste figur', 60: 'Kør hjem', 61: 'Vent', 70: 'Stop, pen op',
  71: 'Vent', 72: 'Vent på reset', 99: 'Fejl',
};

export class DemoSekvens {
  constructor(cfg) {
    this.MaxX = cfg.maskine.maxX;
    this.MaxY = cfg.maskine.maxY;
    this.Oppe = cfg.maskine.penOppeZ;
    this.RAD = 57.29578;
    this.setFigur(cfg.demo.figur);
    this.Afstand = cfg.demo.afstand;

    this.Trin = 10;
    this.n = 1;
    this.Kol = 0; this.Rk = 0;
    this.AntalKol = 0; this.AntalRk = 0;
    this.B = 0; this.H = 0;
    this.OffsetX = 0; this.OffsetY = 0;
    this.SkalaFinal = 1;
    this.Fejl = true;
    this.PktCounter = 1;
    this.MaalX = 0; this.MaalY = 0; this.MaalZ = this.Oppe;
    this.KoerKommando = false;
  }

  setFigur(points) {
    this.Punkt = points.map(([x, y, z]) => ({ x, y, z }));
    this.AntalPunkter = this.Punkt.length;
    this.RotPunkt = this.Punkt.map(p => ({ ...p }));
  }

  P(i) { return this.RotPunkt[i - 1]; } // 1-baseret som i SCL

  // Én PLC-cyklus. inp = { Start, Stop, Pause, Reset, On_Pos, Vinkel, Skala }
  cycle(inp) {
    if (inp.Stop && this.Trin >= 15 && this.Trin <= 50) this.Trin = 70;

    switch (this.Trin) {
      case 10: // KLAR
        if (inp.Start) this.Trin = 15;
        break;

      case 15: { // BEREGN ROTATION OG STØRRELSE
        const norm = (inp.Skala - 100) / (200 - 100);   // NORM_X(100, Skala, 200)
        this.SkalaFinal = 1.0 + norm * (2.0 - 1.0);    // SCALE_X(1.0, …, 2.0)
        const CosV = Math.cos(inp.Vinkel / this.RAD);
        const SinV = Math.sin(inp.Vinkel / this.RAD);

        for (let i = 0; i < this.AntalPunkter; i++) {
          const p = this.Punkt[i];
          this.RotPunkt[i] = { x: p.x * CosV - p.y * SinV, y: p.x * SinV + p.y * CosV, z: p.z };
        }
        let minX = this.RotPunkt[0].x, maxX = minX, minY = this.RotPunkt[0].y, maxY = minY;
        for (const p of this.RotPunkt) {
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        }
        for (const p of this.RotPunkt) { p.x -= minX; p.y -= minY; }

        const Bredde = maxX - minX, Hoejde = maxY - minY;
        this.B = Bredde * this.SkalaFinal + this.Afstand;
        this.H = Hoejde * this.SkalaFinal + this.Afstand;
        this.AntalKol = Math.floor(this.MaxX / this.B);
        this.AntalRk = Math.floor(this.MaxY / this.H);

        if (this.AntalKol === 0 || this.AntalRk === 0) {
          this.Trin = 99;
        } else {
          this.Kol = 0; this.Rk = 0; this.n = 1;
          this.Trin = 20;
        }
        break;
      }

      case 20: // KØR TIL FIGURENS START (pen oppe)
        this.OffsetX = this.Kol * this.B + this.Afstand;
        this.OffsetY = this.Rk * this.H + this.Afstand;
        this.MaalX = this.P(1).x * this.SkalaFinal + this.OffsetX;
        this.MaalY = this.P(1).y * this.SkalaFinal + this.OffsetY;
        this.MaalZ = this.Oppe;
        if (this.MaalX > this.MaxX || this.MaalY > this.MaxY) this.Trin = 99;
        else if (!inp.Pause) { this.KoerKommando = true; this.Trin = 21; }
        break;

      case 21: // VENT
        this.KoerKommando = false;
        if (inp.On_Pos) this.Trin = 30;
        break;

      case 30: // KØR TIL PUNKT n
        this.MaalX = this.P(this.n).x * this.SkalaFinal + this.OffsetX;
        this.MaalY = this.P(this.n).y * this.SkalaFinal + this.OffsetY;
        this.MaalZ = this.P(this.n).z;
        if (this.MaalX > this.MaxX || this.MaalY > this.MaxY) this.Trin = 99;
        else if (!inp.Pause) { this.KoerKommando = true; this.Trin = 31; }
        break;

      case 31: // VENT OG TÆL
        this.KoerKommando = false;
        if (inp.On_Pos) {
          this.n += 1;
          this.Trin = this.n > this.AntalPunkter ? 40 : 30;
        }
        break;

      case 40: // PEN OP
        this.MaalZ = this.Oppe;
        if (!inp.Pause) { this.KoerKommando = true; this.Trin = 41; }
        break;

      case 41: // VENT
        this.KoerKommando = false;
        if (inp.On_Pos) this.Trin = 50;
        break;

      case 50: // NÆSTE FIGUR
        this.Kol += 1;
        if (this.Kol >= this.AntalKol) {
          this.Kol = 0;
          this.Rk += 1;
          if (this.Rk >= this.AntalRk) this.Trin = 60;
          else { this.n = 1; this.Trin = 20; }
        } else {
          this.n = 1; this.Trin = 20;
        }
        break;

      case 60: // KØR HJEM
        this.MaalX = 0; this.MaalY = 0; this.MaalZ = this.Oppe;
        this.KoerKommando = true;
        this.Trin = 61;
        break;

      case 61: // VENT
        this.KoerKommando = false;
        if (inp.On_Pos) this.Trin = 10;
        break;

      case 70: // PEN OPPE
        this.MaalZ = this.Oppe;
        this.KoerKommando = true;
        this.Trin = 71;
        break;

      case 71: // VENT
        this.KoerKommando = false;
        if (inp.On_Pos) this.Trin = 72;
        break;

      case 72: // STOPPET, VENT PÅ RESET (i FB1 står der "RESET" uden #; her læses det som #Reset)
        if (inp.Reset) {
          this.Fejl = true;
          this.n = 1; this.Kol = 0; this.Rk = 0;
          this.Trin = 60;
        }
        break;

      case 99: // FEJL
        this.KoerKommando = false;
        this.Fejl = false;
        if (inp.Reset) {
          this.Fejl = false; // som i FB1
          this.Trin = 60;
        }
        break;
    }

    this.PktCounter = this.n;
  }
}

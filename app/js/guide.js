// "Kom i gang": en trin-for-trin-guide, der selv tjekker, hvad der er klaret.
// Billeder lægges i app/guide/ (trin1.png, trin2.png ...). Mangler et billede, vises det bare ikke.

const $ = id => document.getElementById(id);
const LS = 'xyzGuide';

// check(s, ctx) -> true (klaret), false (ikke endnu), null (kan ikke ses: man sætter selv flueben)
const TRIN = [
  {
    titel: 'Har du PLCSIM Advanced?',
    tekst: `
      <p>Simulatoren taler med <b>S7-PLCSIM Advanced V8</b>. Den almindelige PLCSIM inde i TIA virker ikke.</p>
      <p>De fleste har den allerede fra undervisningen. Så er trinnet grønt af sig selv, og du kan gå videre.</p>
      <p>Er trinnet ikke grønt, så installér den:</p>
      <ol>
        <li>Find installationsfilen til <b>S7-PLCSIM Advanced</b>, som klassen har fået på Teams.</li>
        <li>Pak den ud, og kør <b>setup.exe</b>. Vælg standardvalgene.</li>
        <li>Genstart PC'en, hvis den beder om det. Kør så setup igen, hvis den ikke blev færdig.</li>
        <li>Luk simulatorens sorte vindue, og start <b>start.bat</b> igen. Først da opdager simulatoren PLCSIM Advanced.</li>
      </ol>
      <details class="gHelp">
        <summary>Bliver setup ved med at sige, at du skal genstarte?</summary>
        <p>Prøv i denne rækkefølge, og stop når det virker:</p>
        <ol>
          <li>Lav en <b>rigtig genstart</b> (Start → Tænd/sluk → <b>Genstart</b>, ikke "Luk computeren"), og kør setup igen.</li>
          <li>Hjælper det ikke: gå til <b>Indstillinger → Windows Update</b>, installér alt, og genstart. Gentag, til der ikke står noget om genstart.</li>
          <li>Hjælper det stadig ikke: tryk <b>Windows-tasten</b>, skriv <code>regedit</code>, og åbn <b>Registreringseditor</b>. Indsæt stien i adresselinjen øverst, og tryk Enter:<br><code>HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager</code></li>
          <li>Find værdien, der hedder præcis <b>PendingFileRenameOperations</b>. Højreklik → <b>Slet</b> → <b>Ja</b>. Findes den ikke med præcis det navn, så slet <b>ingenting</b>, og spørg om hjælp.</li>
          <li>Kør <b>setup.exe</b> som administrator. Når setup er helt færdig, så lav en <b>rigtig genstart</b>. Ellers starter PLCSIM's netværksdriver ikke.</li>
        </ol>
      </details>
      <details class="gHelp">
        <summary>Siger PLCSIM Advanced "Virtual switch not running"?</summary>
        <ol>
          <li>Lav en <b>rigtig genstart</b> (Start → Tænd/sluk → <b>Genstart</b>).</li>
          <li>Skriv <code>ncpa.cpl</code> i Windows-søgningen. Højreklik på dit netkort (typisk <b>Wi-Fi</b>) → <b>Egenskaber</b>. Sæt flueben i <b>S7-PLCSIM Advanced Virtual Switch</b>, og genstart.</li>
          <li>Står den ikke på listen: afinstallér PLCSIM Advanced, genstart, installér igen som administrator, og genstart.</li>
        </ol>
      </details>`,
    check: s => s ? s.fase !== 'mangler-api' && s.fase !== 'starter' : null,
    venter: 'Simulatoren kan ikke finde PLCSIM Advanced. Kør start.bat igen efter installationen.',
  },
  {
    titel: 'Lav en kopi af dit TIA-projekt',
    tekst: `
      <p>Du skal ændre en lille ting i projektet. Gør det i en <b>kopi</b>, så dit rigtige projekt (og din aflevering) ikke ændres.</p>
      <ol>
        <li>Luk TIA Portal.</li>
        <li>Find din projektmappe i Stifinder, fx <code>Dokumenter\\Automation\\MitProjekt</code>.</li>
        <li>Kopiér mappen (Ctrl+C, Ctrl+V), og giv kopien et nyt navn, fx <code>MitProjekt_SIM</code>.</li>
        <li>Åbn projektfilen i kopien.</li>
      </ol>`,
    manuel: 'Jeg har lavet en kopi og åbnet den',
  },
  {
    titel: 'Slå simulering til på akserne',
    tekst: `
      <p>Ellers leder PLC'en efter de rigtige servodrev, og akserne vil ikke tænde.</p>
      <p>Gør det for <b>PositioningAxis_X</b>, <b>PositioningAxis_Y</b> og <b>PositioningAxis_Z</b>:</p>
      <ol>
        <li>Projekttræet: <b>PLC_1 → Technology objects</b> → dobbeltklik på aksen → <b>Configuration</b>.</li>
        <li>Vælg fanen <b>Parameter view</b> øverst til højre.</li>
        <li>Klik <b>Basic parameters</b> til venstre.</li>
        <li>Sæt <b>Activate simulation</b> til <b>true</b>. (Rør ikke "Virtual axis".)</li>
      </ol>
      <p>Gem projektet. Simulatoren tjekker det selv i trin 6.</p>`,
    manuel: 'Jeg har sat Activate simulation = true på alle tre akser',
    check: (s, c) => (c.akserTaendt ? true : null),
  },
  {
    titel: 'Start PLCSIM Advanced',
    tekst: `
      <ol>
        <li>Start <b>S7-PLCSIM Advanced V8</b> fra Start-menuen. Der kommer et lille panel (også som ikon ved uret).</li>
        <li>Sæt <b>Online Access</b> til <b>PLCSIM</b>.</li>
        <li>Skriv <b>XYZ</b> i <b>Instance name</b>.</li>
        <li>Tryk <b>Start</b>, og vent, til instansen står i listen.</li>
      </ol>`,
    check: s => s ? ['intet-program', 'forbundet'].includes(s.fase) : false,
    venter: s => s && s.fase === 'ingen-plcsim' ? 'PLCSIM Advanced kører ikke endnu.'
      : s && s.fase === 'ingen-instans' ? s.tekst : 'Venter på instansen "XYZ" ...',
  },
  {
    titel: 'Download programmet fra TIA',
    tekst: `
      <ol>
        <li>I TIA: højreklik på <b>PLC_1</b> → <b>Download to device</b> → <b>Hardware and software (only changes)</b>.</li>
        <li>Vælg <b>PN/IE</b> og interface <b>PLCSIM</b>. Klik <b>Start search</b>, vælg CPU'en, og klik <b>Load</b>.</li>
        <li>Vælg <b>Start all</b> og klik <b>Finish</b>. Lampen i PLCSIM-panelet bliver grøn (RUN).</li>
      </ol>
      <p>Står der fejl i "Load preview", så skal programmet compilere uden fejl først.</p>`,
    check: s => !!(s && s.fase === 'forbundet' && s.status === 'ok' && s.cpu === 'Run'),
    venter: s => !s ? 'Venter ...'
      : s.fase === 'intet-program' ? 'Instansen kører, men der er ikke loadet noget program endnu.'
      : s.status === 'tags' ? s.tekst
      : s.fase === 'forbundet' && s.cpu !== 'Run' ? 'Programmet er loadet, men CPU\'en står i ' + (s.cpu || 'STOP').toUpperCase() + '. Tryk RUN i PLCSIM-panelet.'
      : 'Venter på programmet ...',
  },
  {
    titel: 'Tænd akserne',
    tekst: `
      <p>Tryk <b>Enable alle</b> under <b>Grundprogram</b> i højre side. Lamperne ved X, Y og Z bliver grønne.</p>
      <p>Bliver de ikke grønne efter et par sekunder, mangler <b>Activate simulation</b> nok (trin 3). Ret det, og download igen.</p>`,
    check: (s, c) => c.akserTaendt,
    venter: (s, c) => c.simMangler ? 'En akse vil ikke tænde. Er Activate simulation slået til på alle tre akser (trin 3)? Download igen bagefter.'
      : 'Tryk Enable alle.',
    knap: { tekst: 'Enable alle', handling: 'enable' },
  },
  {
    titel: 'Vælg dine egne knapper',
    tekst: `
      <p>Alle har kaldt deres variabler noget forskelligt. Derfor vælger du selv dine knapper:</p>
      <ol>
        <li>Tryk <b>+ Tilføj</b> under <b>Mit program</b>.</li>
        <li>Søg efter din startknap, fx <code>start</code>, og klik på den.</li>
        <li>Vælg <b>Trykknap</b>, og tryk <b>Tilføj</b>.</li>
        <li>Tilføj gerne også fx skala, vinkel (<b>Tal</b>) og trin (<b>Kun visning</b>).</li>
      </ol>
      <p>Simulatoren husker dine valg og genkender dit program næste gang.</p>`,
    check: (s, c) => c.mitFelter > 0,
    venter: 'Tilføj mindst én variabel fra dit program.',
    knap: { tekst: '+ Tilføj', handling: 'tilfoej' },
  },
  {
    titel: 'Kør!',
    tekst: `
      <p>Sæt dine værdier (fx skala), og tryk på din startknap under <b>Mit program</b>.</p>
      <p>Pennen bevæger sig nu ligesom på den rigtige maskine, og stregerne bliver tegnet med rødt på pladen.</p>
      <p>Går noget galt, så kig i feltet <b>Tjek</b>. Det fortæller, hvad der er galt, og hvad du skal gøre.</p>`,
    check: (s, c) => c.harKoert,
    venter: 'Tryk på din startknap.',
  },
];

export class Guide {
  constructor({ plc, mit, onEnable }) {
    this.plc = plc;
    this.mit = mit;
    this.onEnable = onEnable;
    this.i = 0;
    this.st = this.loadState();
    this.ctx = { akserTaendt: false, simMangler: false, mitFelter: 0, harKoert: false };
    this.status = TRIN.map(() => false);

    $('guideOpen').onclick = () => this.open();
    $('guideClose').onclick = () => this.close();
    $('guidePrev').onclick = () => this.go(this.i - 1);
    $('guideNext').onclick = () => (this.i === TRIN.length - 1 ? this.close() : this.go(this.i + 1));
    $('guideManuel').onchange = e => { this.st.manuel[this.i] = e.target.checked; this.saveState(); this.refresh(); };
    $('guideAction').onclick = () => {
      const k = TRIN[this.i].knap;
      if (!k) return;
      if (k.handling === 'enable') this.onEnable();
      if (k.handling === 'tilfoej') { this.close(); this.mit.openDialog(); }
    };
    this.renderList();
  }

  loadState() {
    try { return Object.assign({ set: false, manuel: {} }, JSON.parse(localStorage.getItem(LS)) || {}); }
    catch { return { set: false, manuel: {} }; }
  }
  saveState() { localStorage.setItem(LS, JSON.stringify(this.st)); }

  // Åbner af sig selv første gang i PLCSIM-tilstand
  // (venter på første svar fra broen, så den åbner på det første trin, der ikke er klaret)
  autoOpen() { if (!this.st.set) this.pendingOpen = true; }

  open(first) {
    this.evaluate(this.plc.state);
    const n = this.status.findIndex(x => !x);
    this.go(n < 0 ? TRIN.length - 1 : n);
    if (!$('guideDlg').open) $('guideDlg').show();
    if (first) { this.st.set = true; this.saveState(); }
  }
  close() { $('guideDlg').close(); }

  go(i) {
    this.i = Math.max(0, Math.min(TRIN.length - 1, i));
    const t = TRIN[this.i];
    $('guideStep').textContent = `Trin ${this.i + 1} af ${TRIN.length}`;
    $('guideTitle').textContent = t.titel;
    $('guideText').innerHTML = t.tekst;
    const img = $('guideImg');
    img.hidden = true;
    // Billede: guide/trinN.svg, ellers guide/trinN.png, ellers intet billede
    const base = `guide/trin${this.i + 1}`;
    img.onload = () => (img.hidden = false);
    img.onerror = () => {
      if (img.src.endsWith('.svg')) img.src = base + '.png';
      else img.hidden = true;
    };
    img.src = base + '.svg';
    $('guideManuelRow').hidden = !t.manuel;
    $('guideManuelText').textContent = t.manuel || '';
    $('guideAction').hidden = !t.knap;
    if (t.knap) $('guideAction').textContent = t.knap.tekst;
    $('guidePrev').disabled = this.i === 0;
    $('guideNext').textContent = this.i === TRIN.length - 1 ? 'Luk' : 'Næste →';
    this.lastKey = '';
    this.refresh();
  }

  // Kaldes jævnligt med tilstanden fra broen
  update(s) {
    if (this.pendingOpen && s) { this.pendingOpen = false; this.open(true); return; }
    this.evaluate(s);
    this.refresh();
  }

  evaluate(s) {
    const c = this.ctx;
    c.akserTaendt = !!(s && s.status === 'ok' && (s.akser || []).every(a => a.en));
    c.simMangler = !!(s && (s.tjek || []).some(t => /vil ikke tænde/.test(t.tekst)));
    c.mitFelter = this.mit.felter.length;
    if (s && s.koerer && c.akserTaendt) c.harKoert = true;
    this.status = TRIN.map((t, i) => {
      const auto = t.check ? t.check(s, c) : null;
      if (auto === true) return true;
      if (auto === null || auto === undefined) return !!this.st.manuel[i];
      return false;
    });
  }

  refresh() {
    const key = this.i + '|' + this.status.join() + '|' + JSON.stringify(this.plc.state && [this.plc.state.fase, this.plc.state.cpu, this.plc.state.status, this.ctx.simMangler]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const done = this.status.filter(Boolean).length;
    $('guideOpen').textContent = done === TRIN.length ? 'Kom i gang ✓' : `Kom i gang ${done}/${TRIN.length}`;
    this.renderList();
    const t = TRIN[this.i], ok = this.status[this.i], s = this.plc.state;
    const st = $('guideState');
    if (ok) { st.className = 'gState ok'; st.textContent = '✓ Klaret'; }
    else if (t.manuel && !t.check) { st.className = 'gState'; st.textContent = 'Sæt flueben, når du har gjort det.'; }
    else {
      const v = typeof t.venter === 'function' ? t.venter(s, this.ctx) : t.venter;
      st.className = 'gState wait' + (this.ctx.simMangler && this.i === 5 ? ' bad' : '');
      st.textContent = v || 'Venter ...';
    }
    $('guideManuel').checked = !!this.st.manuel[this.i];
  }

  renderList() {
    const ul = $('guideList');
    ul.innerHTML = '';
    TRIN.forEach((t, i) => {
      const li = document.createElement('li');
      li.className = (this.status[i] ? 'ok' : '') + (i === this.i ? ' on' : '');
      li.innerHTML = '<i></i><span></span>';
      li.children[0].textContent = this.status[i] ? '✓' : i + 1;
      li.children[1].textContent = t.titel;
      li.onclick = () => this.go(i);
      ul.appendChild(li);
    });
  }
}

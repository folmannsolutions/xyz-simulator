// "Mit program": knapper og visninger, som hver elev selv vælger fra sit eget program.
// Felterne gemmes af broen i mitprogram.json og huskes for netop det program.

const $ = id => document.getElementById(id);
const TYPER = { knap: 'Trykknap', vippe: 'Tænd/sluk', tal: 'Tal (skyder)', visning: 'Visning' };

export class MitProgram {
  constructor(plc) {
    this.plc = plc;
    this.navn = '';
    this.felter = [];
    this.ver = -1;
    this.edit = false;
    this.rows = [];
    this.tags = [];
    this.valgt = null;
    this.busy = new Set();

    $('mitAdd').onclick = () => this.openDialog();
    $('mitEdit').onclick = () => { this.edit = !this.edit; this.render(); };
    $('addSearch').oninput = () => this.renderList();
    $('addType').onchange = () => this.updateForm();
    $('addCancel').onclick = () => $('addDlg').close();
    $('addOk').onclick = () => this.addFromDialog();
    $('mitNavn').onclick = () => {
      const n = prompt('Navn på dit program:', this.navn);
      if (n && n.trim()) { this.navn = n.trim(); this.save(); }
    };
  }

  // Kaldes med hver ny tilstand fra broen
  update(s) {
    if (!s) return;
    if (s.mitVer !== this.ver) { this.ver = s.mitVer; this.load(); }
    const vals = s.vaerdier || {};
    for (const r of this.rows) this.show(r, vals[r.f.tag]);
  }

  async load() {
    try {
      const m = await (await fetch('/api/mitprogram', { cache: 'no-store' })).json();
      this.navn = m.navn;
      this.felter = m.felter || [];
      this.render();
    } catch { /* broen svarer ikke; prøves igen ved næste mitVer */ this.ver = -1; }
  }

  async save() {
    const res = await fetch('/api/mitprogram', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ navn: this.navn, felter: this.felter }),
    });
    const r = await res.json();
    if (!r.ok) alert(r.fejl);
    this.render();
  }

  render() {
    $('mitNavn').textContent = this.navn || 'Mit program';
    $('mitEdit').textContent = this.edit ? 'Færdig' : 'Rediger';
    $('mitEdit').hidden = this.felter.length === 0;
    const box = $('mitFelter');
    box.innerHTML = '';
    this.rows = [];
    const knapper = document.createElement('div');
    knapper.className = 'btnGrid';
    const andre = document.createElement('div');
    if (this.felter.length === 0) {
      const p = document.createElement('div');
      p.className = 'empty';
      p.textContent = 'Tryk "+ Tilføj" og vælg variabler fra dit eget program, fx din startknap, din skala og dit trin.';
      andre.appendChild(p);
    }
    this.felter.forEach((f, i) => {
      const r = { f, i };
      let el;
      if (f.type === 'knap' || f.type === 'vippe') {
        el = document.createElement('button');
        el.className = 'btn' + (f.tekst.length > 11 ? ' long' : '');
        el.textContent = f.tekst;
        el.title = f.tag;
        el.onclick = () => {
          if (this.edit) return;
          if (f.type === 'knap') this.plc.write(f.tag, true, f.puls || 300);
          else this.plc.write(f.tag, !el.classList.contains('latched'));
        };
        r.btn = el;
        knapper.appendChild(el);
      } else if (f.type === 'tal') {
        el = document.createElement('div');
        el.className = 'slider';
        el.innerHTML = '<label></label><input type="range"><output></output>';
        const [label, input, out] = el.children;
        label.textContent = f.tekst;
        label.title = f.tag;
        input.min = f.min ?? 0; input.max = f.max ?? 100; input.step = 1;
        const send = () => {
          this.plc.write(f.tag, Number(input.value));
          setTimeout(() => this.busy.delete(input), 400);
        };
        input.addEventListener('input', () => { this.busy.add(input); out.textContent = input.value + (f.enhed || ''); });
        input.addEventListener('change', send);
        input.addEventListener('pointerup', send);
        Object.assign(r, { input, out });
        andre.appendChild(el);
      } else {
        el = document.createElement('div');
        el.className = 'kv';
        el.innerHTML = '<span></span><b>–</b>';
        el.children[0].textContent = f.tekst;
        el.children[0].title = f.tag;
        r.val = el.children[1];
        andre.appendChild(el);
      }
      if (this.edit) {
        el.classList.add('editing');
        const x = document.createElement('span');
        x.className = 'del';
        x.textContent = '✕';
        x.title = 'Fjern ' + f.tekst;
        x.onclick = e => { e.stopPropagation(); this.felter.splice(i, 1); this.save(); };
        el.appendChild(x);
      }
      this.rows.push(r);
    });
    if (knapper.children.length) box.appendChild(knapper);
    box.appendChild(andre);
  }

  show(r, v) {
    const f = r.f;
    if (r.btn) r.btn.classList.toggle('latched', f.type === 'vippe' && v === true);
    if (r.input && !this.busy.has(r.input) && typeof v === 'number') {
      r.input.value = v;
      r.out.textContent = v + (f.enhed || '');
      const ude = v < (f.min ?? 0) || v > (f.max ?? 100);
      r.out.classList.toggle('bad', ude);
      r.out.title = ude ? `PLC'en har ${v}${f.enhed || ''}. Træk skyderen for at sætte en gyldig værdi.` : '';
    }
    if (r.val) {
      r.val.textContent = v === undefined || v === null ? '–'
        : v === true ? 'TRUE' : v === false ? 'FALSE'
        : typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) + (f.enhed || '') : String(v);
      r.val.className = v === true ? 'on' : '';
    }
  }

  // ---------- Dialog: vælg en variabel ----------
  async openDialog() {
    $('addSearch').value = '';
    this.valgt = null;
    $('addList').innerHTML = '<div class="empty">Henter variabler ...</div>';
    $('addDlg').showModal();
    $('addSearch').focus();
    try { this.tags = await (await fetch('/api/tags', { cache: 'no-store' })).json(); }
    catch { this.tags = []; }
    this.renderList();
    this.updateForm();
  }

  renderList() {
    const q = $('addSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = $('addList');
    list.innerHTML = '';
    if (this.tags.length === 0) {
      list.innerHTML = '<div class="empty">Ingen variabler. Er PLCSIM forbundet, og er der loadet et program?</div>';
      return;
    }
    const brugt = new Set(this.felter.map(f => f.tag));
    let n = 0;
    for (const [navn, type] of this.tags) {
      const l = navn.toLowerCase();
      if (q.length && !q.every(w => l.includes(w))) continue;
      if (++n > 300) break;
      const row = document.createElement('div');
      row.className = 'tagRow' + (this.valgt && this.valgt[0] === navn ? ' on' : '') + (brugt.has(navn) ? ' used' : '');
      row.innerHTML = '<span></span><em></em>';
      row.children[0].textContent = navn;
      row.children[1].textContent = type;
      row.onclick = () => { this.valgt = [navn, type]; this.renderList(); this.updateForm(true); };
      row.ondblclick = () => { this.valgt = [navn, type]; this.updateForm(true); this.addFromDialog(); };
      list.appendChild(row);
    }
    if (n === 0) list.innerHTML = '<div class="empty">Ingen variabler passer til søgningen.</div>';
    if (n > 300) list.insertAdjacentHTML('beforeend', '<div class="empty">… skriv mere i søgefeltet for at se resten</div>');
  }

  updateForm(nyValgt) {
    const v = this.valgt;
    $('addOk').disabled = !v;
    $('addChosen').textContent = v ? v[0] + '  (' + v[1] + ')' : 'Vælg en variabel i listen';
    if (v && nyValgt) {
      const kort = v[0].split('.').pop().replace(/^"|"$/g, '');
      $('addText').value = kort;
      $('addType').value = v[1] === 'Bool' ? 'knap' : /Int|Real|Word|Byte|Double|Float|Time/i.test(v[1]) ? 'tal' : 'visning';
    }
    const t = $('addType').value;
    $('addRange').hidden = t !== 'tal';
  }

  addFromDialog() {
    const v = this.valgt;
    if (!v) return;
    const f = { tekst: $('addText').value.trim() || v[0], tag: v[0], type: $('addType').value };
    if (f.type === 'tal') {
      f.min = Number($('addMin').value) || 0;
      f.max = Number($('addMax').value) || 100;
      if (f.max <= f.min) f.max = f.min + 1;
    }
    const enhed = $('addUnit').value.trim();
    if (enhed) f.enhed = enhed;
    if (f.type === 'knap') f.puls = 300;
    this.felter.push(f);
    $('addDlg').close();
    this.save();
  }
}

export { TYPER };

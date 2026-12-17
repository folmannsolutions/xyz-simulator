// Samler det hele: indstillinger, 3D, plade, DRO, demo-tilstand og PLCSIM-tilstand.

import { loadSettings } from './settings.js';
import { Ink } from './ink.js';
import { Machine3D } from './machine3d.js';
import { Plate2D } from './plate2d.js';
import { DemoAxes } from './motion.js';
import { DemoSekvens, TRIN_NAVNE } from './demoSekvens.js';
import { PlcClient } from './plcClient.js';
import { MitProgram } from './mitProgram.js';
import { Guide } from './guide.js';

const $ = id => document.getElementById(id);

const { cfg, warning } = await loadSettings();
if (warning) { $('warn').textContent = warning; $('warn').hidden = false; }

const ink = new Ink(cfg);
const machine = new Machine3D($('view3d'), cfg, ink);
const plate = new Plate2D($('plate2d'), $('coord'), cfg, ink);
const penDown = z => z >= cfg.maskine.tegnFraZ;

// ---------------- Demo-tilstand ----------------
const demo = cfg.demo;
const axes = new DemoAxes(demo, { x: 0, y: 0, z: cfg.maskine.penOppeZ });
const fb = new DemoSekvens(cfg);
const cycle = Math.max(1, demo.cyklustidMs) / 1000;

// HMI-knapper giver en kort puls (som en trykknap), Pause er en vippekontakt.
const hmi = { Start: 0, Stop: 0, Reset: 0, Pause: false, Vinkel: demo.vinkel, Skala: demo.skala };
const PULSE = 5; // cyklusser
let lastGo = false;
let goLedUntil = 0;
let simSpeed = demo.simHastighed;

function plcCycle() {
  fb.cycle({
    Start: hmi.Start > 0, Stop: hmi.Stop > 0, Reset: hmi.Reset > 0, Pause: hmi.Pause,
    On_Pos: axes.onPos, Vinkel: hmi.Vinkel, Skala: hmi.Skala,
  });
  for (const k of ['Start', 'Stop', 'Reset']) if (hmi[k] > 0) hmi[k]--;

  // "Grundprogrammet": positiv flanke på Go starter en flytning til XYZPOS
  const go = fb.KoerKommando;
  if (go && !lastGo) {
    axes.startMove({ x: fb.MaalX, y: fb.MaalY, z: fb.MaalZ });
    goLedUntil = performance.now() + 150;
  }
  lastGo = go;

  axes.update(cycle);
  ink.add(axes.pos.x, axes.pos.y, penDown(axes.pos.z));
}

// ---------------- PLCSIM-tilstand ----------------
const plc = new PlcClient();
const plcPos = { x: 0, y: 0, z: 0 };
plc.onReset = p => {
  plcPos.x = p[0]; plcPos.y = p[1]; plcPos.z = p[2];
  ink.last = { x: p[0], y: p[1] };
  ink.lastDown = false;
};
plc.onPoint = (x, y, z) => {
  plcPos.x = x; plcPos.y = y; plcPos.z = z;
  ink.add(x, y, penDown(z));
};

const mit = new MitProgram(plc);
const guide = new Guide({
  plc, mit,
  onEnable: () => {
    const k = knapper.find(x => x.tekst === 'Enable alle');
    if (k) plc.write(tagsOf(k), true);
  },
});
const conn = cfg.forbindelse;
const knapper = Array.isArray(conn.knapper) ? conn.knapper : [];
const tagsOf = k => (Array.isArray(k.tag) ? k.tag : [k.tag]);
const sliderBusy = new Set();

// Byg knapperne fra settings.json -> forbindelse.knapper
const plcButtons = [];
for (const k of knapper) {
  const tags = tagsOf(k);
  if (k.type === 'tal') {
    const row = document.createElement('div');
    row.className = 'slider';
    row.innerHTML = `<label></label><input type="range"><output></output>`;
    const [label, input, out] = row.children;
    label.textContent = k.tekst;
    input.min = k.min ?? 0; input.max = k.max ?? 100; input.step = k.step ?? 1;
    const unit = k.enhed ?? '';
    input.addEventListener('input', () => { sliderBusy.add(input); out.textContent = input.value + unit; });
    // Skriv når skyderen slippes, også hvis værdien ikke ændrede sig
    // (fx når PLC'en har en værdi uden for området, og knappen står ved kanten).
    const send = () => {
      plc.write(tags, Number(input.value));
      setTimeout(() => sliderBusy.delete(input), 400);
    };
    input.addEventListener('change', send);
    input.addEventListener('pointerup', send);
    $('plcSliders').appendChild(row);
    plcButtons.push({ k, tags, input, out, unit });
  } else {
    const b = document.createElement('button');
    b.className = 'btn' + (k.farve ? ' ' + k.farve : '') + (k.tekst.length > 11 ? ' long' : '');
    b.textContent = k.tekst;
    if (k.type === 'vippe') {
      b.onclick = () => plc.write(tags, !b.classList.contains('latched'));
    } else {
      b.onclick = () => plc.write(tags, true, k.puls ?? 300);
    }
    $('plcButtons').appendChild(b);
    plcButtons.push({ k, tags, b });
  }
}

function updatePlcPanel(s) {
  const text = $('plcText');
  if (plc.error) { text.textContent = plc.error; text.className = 'plcText bad'; }
  else if (s) { text.textContent = s.tekst; text.className = 'plcText' + (s.status === 'ok' ? '' : ' bad'); }
  $('plcInst').textContent = 'instans "' + (conn.plcsimInstans || 'XYZ') + '"';
  const cpuEl = $('plcCpu');
  cpuEl.textContent = s && s.cpu ? s.cpu.toUpperCase() : '';
  cpuEl.className = 'cpu' + (s && s.cpu === 'Run' ? ' run' : '');
  for (const el of $('plcAxes').querySelectorAll('.axis')) {
    const a = s && s.akser ? s.akser[+el.dataset.a] : null;
    el.className = 'axis' + (a ? (a.fejl ? ' fejl' : a.en ? ' en' : '') + (a.homed ? ' homed' : '') : '');
  }
  const vals = (s && s.vaerdier) || {};
  for (const pb of plcButtons) {
    const v = pb.tags.map(t => vals[t]);
    if (pb.b && pb.k.type === 'vippe') pb.b.classList.toggle('latched', v.length > 0 && v.every(x => x === true));
    if (pb.input && !sliderBusy.has(pb.input) && typeof v[0] === 'number') {
      pb.input.value = v[0];
      pb.out.textContent = v[0] + pb.unit;
      // Værdien i PLC'en ligger uden for skyderens område (fx Skala = 1 efter genstart af CPU'en)
      const ude = v[0] < Number(pb.input.min) || v[0] > Number(pb.input.max);
      pb.out.classList.toggle('bad', ude);
      pb.out.title = ude ? `PLC'en har ${v[0]}${pb.unit}. Træk skyderen for at sætte en gyldig værdi (${pb.input.min}-${pb.input.max}).` : '';
    }
  }
  mit.update(s);
  renderTjek(s);
  guide.update(s);
}

// ---------------- Tjek: hvad kan være galt? ----------------
let lastTjek = '';
function renderTjek(s) {
  let items;
  if (plc.error && !s) items = [{ niveau: 'fejl', tekst: 'Ingen forbindelse til broen', hjaelp: 'Kør start.bat og lad det sorte vindue stå åbent.' }];
  else if (!s) items = [{ niveau: 'info', tekst: 'Forbinder ...', hjaelp: '' }];
  else if (s.status !== 'ok') items = [{ niveau: s.status === 'starter' ? 'info' : 'fejl', tekst: 'PLCSIM Advanced', hjaelp: s.tekst }];
  else items = s.tjek || [];
  const fejl = items.filter(i => i.niveau === 'fejl' || i.niveau === 'advarsel').length;
  const key = JSON.stringify(items);
  if (key === lastTjek) return;
  lastTjek = key;
  const info = items.filter(i => i.niveau === 'info').length;
  $('tjekSum').textContent = fejl ? fejl + (fejl === 1 ? ' problem' : ' problemer') : info ? '' : 'alt ser fint ud';
  const list = $('tjekList');
  list.innerHTML = '';
  if (items.length === 0) items = [{ niveau: 'ok', tekst: 'Forbundet, akserne er tændt', hjaelp: '' }];
  for (const it of items) {
    const d = document.createElement('div');
    d.className = 'tjek ' + it.niveau;
    d.innerHTML = '<i></i><b></b>' + (it.hjaelp ? '<small></small>' : '');
    d.children[1].textContent = it.tekst;
    if (it.hjaelp) d.children[2].textContent = it.hjaelp;
    list.appendChild(d);
  }
}

// ---------------- Kilde: demo eller PLCSIM ----------------
let source = conn.type === 'plcsim' ? 'plcsim' : 'demo';
function setSource(src) {
  source = src;
  for (const b of $('source').querySelectorAll('button')) b.classList.toggle('on', b.dataset.src === src);
  $('demoCard').hidden = src !== 'demo';
  $('plcCard').hidden = src !== 'plcsim';
  $('tjekCard').hidden = src !== 'plcsim';
  $('mitCard').hidden = src !== 'plcsim';
  $('sekvensCard').hidden = src !== 'demo';
  $('modeBadge').textContent = src === 'demo' ? 'DEMO' : 'PLCSIM';
  ink.lastDown = false; // ingen streg mellem de to kilder
  if (src === 'plcsim') { plc.start(); guide.autoOpen(); } else plc.stop();
  $('guideOpen').hidden = src !== 'plcsim';
}
for (const b of $('source').querySelectorAll('button')) b.onclick = () => setSource(b.dataset.src);
setSource(source);

// ---------------- UI ----------------
$('bStart').onclick = () => (hmi.Start = PULSE);
$('bStop').onclick = () => (hmi.Stop = PULSE);
$('bReset').onclick = () => (hmi.Reset = PULSE);
$('bPause').onclick = () => {
  hmi.Pause = !hmi.Pause;
  $('bPause').classList.toggle('latched', hmi.Pause);
};
$('bClear').onclick = () => ink.clear();

function bindSlider(id, value, fmt, onChange) {
  const input = $('s' + id), out = $('o' + id);
  input.value = value;
  const upd = () => { const v = Number(input.value); out.textContent = fmt(v); onChange(v); };
  input.addEventListener('input', upd);
  upd();
}
bindSlider('Vinkel', hmi.Vinkel, v => v + '°', v => (hmi.Vinkel = v));
bindSlider('Skala', hmi.Skala, v => v + ' %', v => (hmi.Skala = v));
bindSlider('Speed', demo.hastighed, v => v + ' mm/s', v => (axes.speed = v));
bindSlider('Accel', demo.acceleration, v => v + '', v => (axes.accel = v));
bindSlider('Sim', simSpeed, v => '×' + v, v => (simSpeed = v));

for (const b of $('tabs').querySelectorAll('button')) {
  b.onclick = () => {
    $('tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('viewport').className = 'mode-' + b.dataset.tab;
    $('views').style.visibility = b.dataset.tab === 'plade' ? 'hidden' : '';
  };
}
for (const b of $('views').querySelectorAll('button')) b.onclick = () => machine.setView(b.dataset.view);
$('showField').onchange = e => machine.showField(e.target.checked);

const fmt = v => (Number.isFinite(v) ? (v < 0 ? '-' : ' ') + Math.abs(v).toFixed(2).padStart(6, ' ') : '   –  ');
function setLed(id, cls) {
  const el = $(id);
  el.className = 'led' + (cls ? ' on-' + cls : '');
}

// Det der vises, uanset kilde
function currentView(now) {
  if (source === 'demo') {
    return {
      pos: axes.pos, target: axes.target, v: axes.v,
      conn: ['amber', 'DEMO'], go: now < goLedUntil, onPos: axes.onPos, fejl: !fb.Fejl,
      trin: fb.Trin, pkt: fb.PktCounter,
      kolRk: fb.AntalKol && fb.Trin >= 20 && fb.Trin <= 50 ? `Kol ${fb.Kol + 1}/${fb.AntalKol} · Rk ${fb.Rk + 1}/${fb.AntalRk}` : '',
    };
  }
  const s = plc.state;
  let connLed = ['red', 'BRO?'];
  if (s) {
    if (s.status === 'ok') connLed = s.cpu === 'Run' ? ['green', 'PLCSIM'] : ['amber', (s.cpu || 'STOP').toUpperCase()];
    else if (s.status === 'venter' || s.status === 'starter') connLed = ['amber', 'VENTER'];
    else connLed = ['red', 'FEJL'];
  }
  return {
    pos: plcPos,
    target: s ? { x: s.maal[0], y: s.maal[1], z: s.maal[2] } : { x: NaN, y: NaN, z: NaN },
    v: s ? s.v : 0,
    conn: connLed, go: !!(s && s.go), onPos: !!(s && s.onPos),
    fejl: !!(s && (s.kinFejl || (s.akser || []).some(a => a.fejl))),
    trin: '–', pkt: '–', kolRk: '',
  };
}

function updatePanel(view) {
  const p = view.pos, t = view.target;
  $('droX').textContent = fmt(p.x);
  $('droY').textContent = fmt(p.y);
  $('droZ').textContent = fmt(p.z);
  $('tgtX').textContent = fmt(t.x);
  $('tgtY').textContent = fmt(t.y);
  $('tgtZ').textContent = fmt(t.z);
  $('droV').textContent = Math.round(view.v || 0) + ' mm/s';

  setLed('ledConn', view.conn[0]);
  $('connText').textContent = view.conn[1];
  setLed('ledGo', view.go ? 'blue' : '');
  setLed('ledOnPos', view.onPos ? 'green' : '');
  setLed('ledPen', penDown(p.z) ? 'red' : '');
  setLed('ledFejl', view.fejl ? 'red' : '');

  $('trin').textContent = view.trin;
  $('trinNavn').textContent = TRIN_NAVNE[view.trin] || '';
  $('pkt').textContent = view.pkt;
  $('kolRk').textContent = view.kolRk;
  $('inkLen').textContent = Math.round(ink.length) + ' mm';
  if (source === 'plcsim') updatePlcPanel(plc.state);
}

// ---------------- Foto-tilstand (til billeder i guiden og på GitHub) ----------------
// Fx index.html?foto&kilde=demo&fane=begge&kamera=iso&start&simtid=20
const foto = new URLSearchParams(location.search);
if (foto.has('foto')) {
  guide.pendingOpen = false;
  guide.autoOpen = () => {};
  const click = (sel, val) => { const b = document.querySelector(`${sel}[data-${val[0]}="${val[1]}"]`); if (b) b.click(); };
  if (foto.get('kilde')) click('#source button', ['src', foto.get('kilde')]);
  if (foto.get('fane')) click('#tabs button', ['tab', foto.get('fane')]);
  if (foto.get('kamera')) machine.setView(foto.get('kamera'));
  if (foto.get('simtid')) { simSpeed = Number(foto.get('simtid')); }
  if (foto.has('start')) hmi.Start = PULSE;
  if (foto.get('guide')) setTimeout(() => { guide.open(); guide.go(Number(foto.get('guide')) - 1); }, 1500);
  if (foto.has('tilfoej')) setTimeout(() => {
    mit.openDialog().then(() => { const i = $('addSearch'); i.value = foto.get('tilfoej') || ''; mit.renderList(); });
  }, 1500);
}

// ---------------- Hovedløkke ----------------
let last = performance.now();
let acc = 0;
let lastInkUpload = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (source === 'demo') {
    acc += dt * simSpeed;
    let n = 0;
    while (acc >= cycle && n < 4000) { plcCycle(); acc -= cycle; n++; }
  } else acc = 0;

  const view = currentView(now);
  machine.setPose(view.pos.x, view.pos.y, view.pos.z);
  if (ink.dirty && now - lastInkUpload > 60) {
    machine.markInkDirty();
    ink.dirty = false;
    lastInkUpload = now;
  }
  machine.render(dt);
  plate.draw({ pos: view.pos, target: view.target, penDown: penDown(view.pos.z) });
  updatePanel(view);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.xyz = { cfg, axes, fb, machine, ink, hmi, plc }; // til fejlsøgning i konsollen

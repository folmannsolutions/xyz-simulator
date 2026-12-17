// 3D-model af skolens XYZ-maskine. Alle mål i mm.
//
// Modellen bygges i "rammekoordinater" (W) med Z opad:
//   x: venstre → højre (set fra forsiden, hvor PLC'en står), 0 = rammens venstre yderkant
//   y: forfra → bagud, 0 = rammens forreste yderkant
//   z: op, 0 = bordet/pladen
// En rod-gruppe drejer det hele om til Three.js' Y-op-system.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ---- Hovedmål (skønnet ud fra fotos og målebånd) ----
export const LAYOUT = {
  frameW: 900, frameD: 600, frameTop: 140, prof: 40,
  dividerX: 250,              // profil mellem skab-feltet og portalen
  guideL: 320, guideR: 875,   // midten af venstre/højre Y-skinne
  guideTop: 170,
  beamZ0: 205, beamZ1: 285, beamX0: 255, beamX1: 905,
  XO: 420, YO: 70,            // maskinens 0,0 i rammekoordinater
  PEN_DY: 85,                 // tuschen sidder så langt foran bjælkens midte
};

const L = LAYOUT;

// ---- Materialer ----
function makeMaterials() {
  const std = (color, metalness, roughness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  return {
    alu: std(0xc4c8cd, 0.75, 0.35),
    aluDark: std(0x9ea3a9, 0.75, 0.4),
    black: std(0x1c1c1e, 0.1, 0.55),
    blackGloss: std(0x141416, 0.2, 0.35),
    beam: std(0x2a2b2e, 0.55, 0.4),
    stripe: std(0xb9bdc2, 0.6, 0.35),
    steel: std(0x8d949b, 0.95, 0.22),
    darkSteel: std(0x4a4f55, 0.9, 0.3),
    belt: std(0xe9e4d6, 0.0, 0.7),
    red: std(0xc0262d, 0.2, 0.4),
    zinc: std(0xb7bcc2, 0.95, 0.25),
    grey: std(0xa9adb1, 0.05, 0.6),
    greyDark: std(0x8a8e92, 0.05, 0.6),
    table: std(0xe9eae7, 0.0, 0.22),
    tableEdge: std(0xd9dbdc, 0.4, 0.4),
    plexi: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false }),
    lid: new THREE.MeshPhysicalMaterial({ color: 0xdfe6ea, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.3, depthWrite: false }),
    siemens: std(0x4a5560, 0.3, 0.5),
    siemensDark: std(0x37414a, 0.3, 0.55),
    psuRed: std(0xa3191f, 0.2, 0.5),
    penBody: std(0x5b5f66, 0.3, 0.45),
    yellow: std(0xf2c230, 0.1, 0.5),
    orange: std(0xe8742a, 0.1, 0.6),
  };
}

// ---- Små byggeklodser ----
function box(parent, mat, x0, x1, y0, y1, z0, z1) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Cylinder langs en akse. axis 'x': fra x=a0..a1 ved (y=c1, z=c2), osv.
function cyl(parent, mat, r, axis, a0, a1, c1, c2, seg = 24, r2 = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, a1 - a0, seg), mat);
  const mid = (a0 + a1) / 2;
  if (axis === 'x') { m.rotation.z = -Math.PI / 2; m.position.set(mid, c1, c2); }
  if (axis === 'y') { m.position.set(c1, mid, c2); }
  if (axis === 'z') { m.rotation.x = Math.PI / 2; m.position.set(c1, c2, mid); }
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

const profileCache = new Map();
function profileGeom(size, len) {
  const key = size + ':' + len;
  if (profileCache.has(key)) return profileCache.get(key);
  const s = size / 2, w = size * 0.2, d = size * 0.15;
  const pts = [
    [-s, -s], [-w / 2, -s], [-w / 2, -s + d], [w / 2, -s + d], [w / 2, -s],
    [s, -s], [s, -w / 2], [s - d, -w / 2], [s - d, w / 2], [s, w / 2],
    [s, s], [w / 2, s], [w / 2, s - d], [-w / 2, s - d], [-w / 2, s],
    [-s, s], [-s, w / 2], [-s + d, w / 2], [-s + d, -w / 2], [-s, -w / 2],
  ];
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  g.translate(0, 0, -len / 2);
  profileCache.set(key, g);
  return g;
}

// Aluprofil med noter. axis som i cyl().
function profile(parent, mat, axis, a0, a1, c1, c2, size = 40) {
  const m = new THREE.Mesh(profileGeom(size, a1 - a0), mat);
  const mid = (a0 + a1) / 2;
  if (axis === 'x') { m.rotation.y = Math.PI / 2; m.position.set(mid, c1, c2); }
  if (axis === 'y') { m.rotation.x = Math.PI / 2; m.position.set(c1, mid, c2); }
  if (axis === 'z') { m.position.set(c1, c2, mid); }
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function textTexture(lines, { w = 256, h = 128, bg = '#ffffff', fg = '#111111', font = 'bold 72px Arial', align = 'center' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
  ctx.fillStyle = fg;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const arr = Array.isArray(lines) ? lines : [lines];
  arr.forEach((t, i) => ctx.fillText(t, align === 'center' ? w / 2 : 12, h * (i + 1) / (arr.length + 1)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Flad mærkat. face: 'up' (+z), 'front' (-y), 'left' (-x), 'right' (+x)
function sticker(parent, tex, w, h, x, y, z, face = 'up') {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  if (face === 'front') m.rotation.x = Math.PI / 2;
  if (face === 'left') { m.rotation.x = Math.PI / 2; m.rotation.y = -Math.PI / 2; }
  if (face === 'right') { m.rotation.x = Math.PI / 2; m.rotation.y = Math.PI / 2; }
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// Servomotor: sort kasse med sølv flange. axis = retning fra flange mod motorens bagende.
function servo(parent, M, axis, x, y, z, len = 110, size = 60) {
  const g = new THREE.Group();
  const s = size / 2;
  box(g, M.alu, -s, s, -s, s, 0, 18);                 // flange
  box(g, M.blackGloss, -s + 2, s - 2, -s + 2, s - 2, 18, len); // motorhus
  box(g, M.black, -s + 6, s - 6, -s + 6, s - 6, len, len + 6);
  cyl(g, M.darkSteel, 9, 'z', len + 6, len + 22, -s + 16, 0, 16); // stik
  cyl(g, M.darkSteel, 9, 'z', len + 6, len + 22, s - 16, 0, 16);
  if (axis === '-x') g.rotation.y = -Math.PI / 2;
  if (axis === '+x') g.rotation.y = Math.PI / 2;
  if (axis === '+y') g.rotation.x = -Math.PI / 2;
  if (axis === '-y') g.rotation.x = Math.PI / 2;
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// Kløkobling (rød/sølv)
function coupling(parent, M, axis, a0, c1, c2, r = 13, len = 28) {
  cyl(parent, M.alu, r, axis, a0, a0 + len * 0.38, c1, c2);
  cyl(parent, M.red, r * 0.92, axis, a0 + len * 0.38, a0 + len * 0.62, c1, c2);
  cyl(parent, M.alu, r, axis, a0 + len * 0.62, a0 + len, c1, c2);
}

// ---- Kabelkæde ----
// Kæden ligger i et plan udspændt af a (langs kæden) og u (op). Den nederste del er fast
// fra s=0, går til buen ved s=B, vender og løber tilbage i højden 2R til det bevægelige
// endepunkt ved s=m.
class Chain {
  constructor(parent, mat, { length, R, link = 16, width = 24, thick = 12 }) {
    this.L = length; this.R = R; this.link = link;
    this.n = Math.floor(length / link);
    const g = new THREE.BoxGeometry(link * 0.9, width, thick);
    this.mesh = new THREE.InstancedMesh(g, mat, this.n);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    parent.add(this.mesh);
    this._m = new THREE.Matrix4();
    this._x = new THREE.Vector3(); this._y = new THREE.Vector3(); this._z = new THREE.Vector3(); this._p = new THREE.Vector3();
  }

  update(origin, a, u, m) {
    const { L, R } = this;
    const B = (L - Math.PI * R + m) / 2;
    for (let i = 0; i < this.n; i++) {
      const d = i * this.link + this.link / 2;
      let s, h, ts, th;
      if (d < B) { s = d; h = 0; ts = 1; th = 0; }
      else if (d < B + Math.PI * R) {
        const phi = -Math.PI / 2 + (d - B) / R;
        s = B + R * Math.cos(phi); h = R + R * Math.sin(phi);
        ts = -Math.sin(phi); th = Math.cos(phi);
      } else {
        s = B - (d - B - Math.PI * R); h = 2 * R; ts = -1; th = 0;
      }
      this._p.copy(origin).addScaledVector(a, s).addScaledVector(u, h);
      this._x.copy(a).multiplyScalar(ts).addScaledVector(u, th).normalize();
      this._z.copy(a).multiplyScalar(-th).addScaledVector(u, ts).normalize();
      this._y.crossVectors(this._z, this._x);
      this._m.makeBasis(this._x, this._y, this._z).setPosition(this._p);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ======================================================================
export class Machine3D {
  constructor(container, cfg, ink) {
    this.cfg = cfg;
    this.container = container;
    this.ink = ink;

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.85;
    container.appendChild(r.domElement);

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1d2126);
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.45;

    this.camera = new THREE.PerspectiveCamera(38, 1, 5, 30000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 120;
    this.controls.maxDistance = 6000;

    this.root = new THREE.Group();
    this.root.rotation.x = -Math.PI / 2; // Z-op → Three.js Y-op
    scene.add(this.root);

    this.addLights();
    this.M = makeMaterials();
    this.build();

    this.setPose(0, 0, cfg.maskine.penOppeZ);
    this.setView('iso', true);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  // W-koordinater → Three.js-verden
  w(x, y, z) {
    this.root.updateMatrixWorld();
    return this.root.localToWorld(new THREE.Vector3(x, y, z));
  }

  addLights() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3f45, 0.6);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.copy(this.w(150, -350, 1500));
    sun.target.position.copy(this.w(450, 300, 0));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -800; sc.right = 800; sc.top = 800; sc.bottom = -800; sc.near = 200; sc.far = 3000;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6);
    fill.position.copy(this.w(1400, -200, 600));
    this.scene.add(fill);
  }

  // ------------------------------------------------------------------
  build() {
    const M = this.M, R = this.root;
    const T = L.frameTop, P = L.prof;

    // Bord (hvid plade). Pladen tuschen tegner på er bordets overflade.
    box(R, M.table, -420, 1320, -380, 960, -25, 0).castShadow = false;
    box(R, M.tableEdge, -425, 1325, -385, -380, -27, 1).castShadow = false;
    box(R, M.tableEdge, -425, 1325, 960, 965, -27, 1).castShadow = false;
    box(R, M.tableEdge, -425, -420, -380, 960, -27, 1).castShadow = false;
    box(R, M.tableEdge, 1320, 1325, -380, 960, -27, 1).castShadow = false;

    // Blæk-lag på pladen (deler lærred med 2D-visningen)
    const a = this.ink.area;
    this.inkTex = new THREE.CanvasTexture(this.ink.canvas);
    this.inkTex.colorSpace = THREE.SRGBColorSpace;
    this.inkTex.anisotropy = 8;
    const inkMat = new THREE.MeshStandardMaterial({
      map: this.inkTex, transparent: true, roughness: 0.35, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const inkPlane = new THREE.Mesh(new THREE.PlaneGeometry(a.w, a.h), inkMat);
    inkPlane.position.set(L.XO + a.x0 + a.w / 2, L.YO + a.y0 + a.h / 2, 0.2);
    inkPlane.receiveShadow = true;
    R.add(inkPlane);

    this.buildField();
    this.buildFrame();
    this.buildYGuides();
    this.buildCabinet();
    this.buildPLC();
    this.buildGantry();

    // Kabelkæde langs Y (venstre side): fast bagerst, bevægelig ende på Y-vognen.
    this.yChain = new Chain(R, M.black, { length: 470 + Math.PI * 28, R: 28, link: 15, width: 30, thick: 10 });
    // Kabelkæde over X-bjælken: fast i venstre ende, stor bue, ende på Z-enheden.
    this.xChain = new Chain(this.yGroup, M.black, { length: 590 + Math.PI * 75, R: 75, link: 18, width: 34, thick: 14 });
  }

  buildField() {
    const { maxX, maxY, offsetX, offsetY, pladeBredde, pladeDybde } = this.cfg.maskine;
    const mk = (pts, color, dashed) => {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map(([x, y]) => new THREE.Vector3(L.XO + x, L.YO + y, 0.5)));
      const mat = dashed
        ? new THREE.LineDashedMaterial({ color, dashSize: 6, gapSize: 4 })
        : new THREE.LineBasicMaterial({ color });
      const line = new THREE.LineLoop(g, mat);
      if (dashed) line.computeLineDistances();
      this.root.add(line);
      return line;
    };
    const field = mk([[0, 0], [maxX, 0], [maxX, maxY], [0, maxY]], 0x2f80ed, true);
    const plate = mk([[offsetX, offsetY], [offsetX + pladeBredde, offsetY], [offsetX + pladeBredde, offsetY + pladeDybde], [offsetX, offsetY + pladeDybde]], 0x9aa4ad, false);
    // Lille kryds ved 0,0
    const o = new THREE.Group();
    const s = 8;
    for (const [p, q] of [[[-s, 0], [s, 0]], [[0, -s], [0, s]]]) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(L.XO + p[0], L.YO + p[1], 0.6), new THREE.Vector3(L.XO + q[0], L.YO + q[1], 0.6)]);
      o.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x2f80ed })));
    }
    this.root.add(o);
    this.fieldObjs = [field, plate, o];
  }

  showField(on) { this.fieldObjs.forEach(o => (o.visible = on)); }

  buildFrame() {
    const M = this.M, R = this.root;
    const T = L.frameTop, P = L.prof, W = L.frameW, D = L.frameD;
    const zc = T - P / 2;
    // Topramme
    profile(R, M.alu, 'x', 0, W, P / 2, zc);             // forreste
    profile(R, M.alu, 'x', 0, W, D - P / 2, zc);         // bagerste
    profile(R, M.alu, 'y', P, D - P, P / 2, zc);         // venstre
    profile(R, M.alu, 'y', P, D - P, W - P / 2, zc);     // højre
    profile(R, M.alu, 'y', P, D - P, L.dividerX + P / 2, zc); // skillevæg mod skab-feltet
    // Ben + stilfødder
    for (const [x, y] of [[P / 2, P / 2], [W - P / 2, P / 2], [P / 2, D - P / 2], [W - P / 2, D - P / 2]]) {
      profile(R, M.alu, 'z', 22, T - P, x, y);
      cyl(R, M.zinc, 7, 'z', 8, 22, x, y, 16);
      cyl(R, M.zinc, 24, 'z', 0, 9, x, y, 32, 19);
    }
    // Sorte endekapper på den forreste og bagerste profil
    for (const y of [0, D - P]) {
      box(R, M.black, -6, 0, y - 2, y + P + 2, T - P - 2, T + 2);
      box(R, M.black, W, W + 6, y - 2, y + P + 2, T - P - 2, T + 2);
    }
    // Vinkelbeslag (grå trekanter) ved benene
    for (const [x, y, dx, dy] of [[P, P, 1, 1], [W - P, P, -1, 1], [P, D - P, 1, -1], [W - P, D - P, -1, -1]]) {
      const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(55, 0), new THREE.Vector2(0, 55)]);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 6, bevelEnabled: false });
      const m = new THREE.Mesh(g, M.greyDark);
      m.rotation.x = Math.PI / 2;
      m.rotation.y = dx > 0 ? 0 : Math.PI;
      m.position.set(x, y + (dy > 0 ? -P / 2 + 3 : P / 2 + 3), T - P - 55);
      m.scale.set(1, -1, 1);
      m.castShadow = true;
      R.add(m);
    }
  }

  buildYGuides() {
    const M = this.M, R = this.root;
    const T = L.frameTop, D = L.frameD, z1 = L.guideTop;
    for (const xc of [L.guideL, L.guideR]) {
      box(R, M.aluDark, xc - 25, xc + 25, 0, D, T, z1 - 4);              // skinneprofil
      box(R, M.alu, xc - 25, xc + 25, 0, D, z1 - 4, z1);
      cyl(R, M.steel, 6, 'y', 30, D - 30, xc - 17, z1 + 6, 20);           // runde føringer
      cyl(R, M.steel, 6, 'y', 30, D - 30, xc + 17, z1 + 6, 20);
      box(R, M.belt, xc - 7, xc + 7, 30, D - 30, z1, z1 + 2.5);           // tandrem
      box(R, M.black, xc - 32, xc + 32, -4, 44, T, z1 + 38);              // forreste endeblok
      box(R, M.black, xc - 32, xc + 32, D - 48, D + 4, T, z1 + 38);       // bagerste endeblok
    }
    // Tværgående aksel bagerst med kløkoblinger
    const yS = D - 22, zS = z1 + 20;
    cyl(R, M.darkSteel, 6, 'x', L.guideL + 32, L.guideR - 32, yS, zS, 16);
    coupling(R, M, 'x', L.guideL + 34, yS, zS);
    coupling(R, M, 'x', L.guideR - 62, yS, zS);
    // Y-motor bagerst til venstre (vandret, peger mod venstre)
    coupling(R, M, 'x', L.guideL - 62, yS, zS);
    box(R, M.alu, L.guideL - 90, L.guideL - 62, yS - 30, yS + 30, zS - 30, zS + 30);
    servo(R, M, '-x', L.guideL - 90, yS, zS, 105, 58);
    const tex = textTexture('Y', { w: 128, h: 64, font: 'bold 44px Arial' });
    sticker(R, tex, 34, 17, L.guideL - 150, yS, zS + 29.6, 'up');
  }

  buildCabinet() {
    const M = this.M, R = this.root;
    // Kabelkanal under skabet
    box(R, M.grey, -40, 50, 120, 560, 0, 150);
    for (let y = 130; y < 555; y += 14) box(R, M.greyDark, -41, -39, y, y + 6, 20, 145);
    // Grå plastskab, låget (gennemsigtigt) vender ud mod venstre
    const x0 = -110, x1 = 80, y0 = 140, y1 = 540, z0 = 150, z1 = 450;
    box(R, M.grey, x0 + 14, x1, y0, y1, z0, z1);
    const lid = box(R, M.lid, x0, x0 + 14, y0 + 4, y1 - 4, z0 + 4, z1 - 4);
    lid.castShadow = false;
    for (const [y, z] of [[y0 + 14, z0 + 14], [y1 - 14, z0 + 14], [y0 + 14, z1 - 14], [y1 - 14, z1 - 14]]) {
      cyl(R, M.grey, 11, 'x', x0 - 4, x0 + 14, y, z, 20);
    }
    // Indhold bag låget: monteringsplade, PR-strømforsyning, ET200SP, klemmer
    box(R, M.zinc, x0 + 60, x0 + 64, y0 + 40, y1 - 40, z0 + 40, z1 - 40);
    box(R, M.psuRed, x0 + 30, x0 + 60, y0 + 55, y0 + 120, z0 + 120, z1 - 60);
    box(R, M.siemensDark, x0 + 34, x0 + 60, y0 + 125, y0 + 280, z0 + 150, z1 - 70);
    box(R, M.orange, x0 + 24, x0 + 30, y0 + 140, y0 + 260, z0 + 105, z0 + 112);
    box(R, M.grey, x0 + 40, x0 + 60, y0 + 290, y0 + 340, z0 + 150, z1 - 100);
    box(R, M.yellow, x0 + 40, x0 + 60, y0 + 342, y0 + 362, z0 + 150, z1 - 100);
    box(R, M.greyDark, x0 + 30, x0 + 60, y0 + 40, y1 - 40, z0 + 50, z0 + 90);
    // Aluminiumsplade mellem skab og portal
    box(R, new THREE.MeshStandardMaterial({ color: 0x9da3a9, metalness: 0.85, roughness: 0.32 }), 86, 89, 40, 600, 140, 470);
  }

  buildPLC() {
    const M = this.M;
    // Bygges opret: modulerne står med fronten mod operatøren (-y), skinnen bagved.
    // Bagefter vippes hele gruppen bagover, så fronten vender skråt op som på billedet.
    const g = new THREE.Group();
    box(g, M.zinc, 0, 380, 130, 136, 4, 150);           // DIN-skinne/plade
    box(g, M.alu, 0, 380, 136, 146, -6, 160);
    box(g, M.siemensDark, 138, 188, 0, 130, 0, 147);    // PS-modul
    box(g, M.siemens, 190, 365, 0, 130, 0, 147);        // S7-1517T
    const tex = textTexture(['SIEMENS', 'SIMATIC S7-1500'], { w: 512, h: 160, bg: '#4a5560', fg: '#e8eef3', font: 'bold 44px Arial' });
    sticker(g, tex, 72, 22, 277, -0.6, 130, 'front');
    const scr = sticker(g, null, 46, 36, 277, -0.6, 95, 'front');
    scr.material = new THREE.MeshStandardMaterial({ color: 0x9cc3d8, emissive: 0x1d4157, roughness: 0.15 });
    const keys = sticker(g, null, 44, 30, 277, -0.6, 45, 'front');
    keys.material = new THREE.MeshStandardMaterial({ color: 0x5d6873, roughness: 0.6 });
    const tilt = -1.15;
    g.rotation.x = tilt;
    g.position.set(311, -215, 130 * -Math.sin(tilt) + 18);
    this.root.add(g);
  }

  buildGantry() {
    const M = this.M;
    // ---- Y-gruppe: følger Y. Lokal y=0 er bjælkens midte. ----
    const yG = this.yGroup = new THREE.Group();
    this.root.add(yG);
    const z0 = L.beamZ0, z1 = L.beamZ1, gz = L.guideTop;
    // Y-vogne på skinnerne
    for (const xc of [L.guideL, L.guideR]) {
      box(yG, M.alu, xc - 34, xc + 34, -42, 42, gz + 6, gz + 14);
      box(yG, M.black, xc - 32, xc + 32, -40, 40, gz + 14, z0);
    }
    // X-bjælken (sort profil med lys stribe)
    box(yG, M.beam, L.beamX0, L.beamX1, -25, 25, z0, z1);
    box(yG, M.stripe, L.beamX0, L.beamX1, -25.6, -24.6, z0 + 26, z0 + 42);
    box(yG, M.stripe, L.beamX0, L.beamX1, 24.6, 25.6, z0 + 26, z0 + 42);
    box(yG, M.darkSteel, L.beamX0, L.beamX1, -6, 6, z1, z1 + 1);
    // Plexi-skærm langs bjælken
    const px = box(yG, M.plexi, L.beamX0 + 30, L.beamX1 - 10, 27, 30, z0 + 10, z1 + 60);
    px.castShadow = false;
    // Endeklodser
    box(yG, M.black, L.beamX1 - 2, L.beamX1 + 22, -34, 34, z0 - 10, z1 + 10);
    box(yG, M.black, L.beamX0 - 20, L.beamX0 + 2, -34, 34, z0 - 10, z1 + 10);
    // X-motor i venstre ende (lodret, mærket X)
    const mx = L.beamX0 + 28;
    box(yG, M.alu, mx - 30, mx + 30, -30, 30, z1, z1 + 36);
    coupling(yG, M, 'z', z1 + 36, mx, 0);
    servo(yG, M, '+z', mx, 0, z1 + 64, 100, 58);
    const tex = textTexture('X', { w: 128, h: 64, font: 'bold 44px Arial' });
    sticker(yG, tex, 36, 18, mx, 0, z1 + 64 + 122.6, 'up');
    // Fast holder til kabelkæden ved bjælkens venstre ende
    box(yG, M.black, mx + 30, mx + 70, -20, 20, z1, z1 + 6);

    // ---- X-gruppe: følger X. Lokal x=0 er tuschens midte. ----
    const xG = this.xGroup = new THREE.Group();
    yG.add(xG);
    box(xG, M.alu, -100, 30, -36, -26, z0 - 12, z1 + 10);        // vogn-plade på bjælkens front
    box(xG, M.black, -96, 26, -44, -36, z0 - 4, z1);              // sort holder
    // Lodret Z-slæde med tandrem
    const sx0 = -66, sx1 = -36;
    box(xG, M.alu, sx0, sx1, -62, -44, 95, 460);
    box(xG, M.belt, sx0 + 9, sx1 - 9, -63.5, -62, 100, 455);
    box(xG, M.black, sx0 - 10, sx1 + 10, -68, -40, 460, 476);       // topklods
    box(xG, M.black, sx0 - 6, sx1 + 6, -66, -42, 82, 95);           // bundklods
    // Z-motor (vandret, mærket Z) og plexi bag slæden
    box(xG, M.blackGloss, -150, -96, -86, -40, z0 + 8, z0 + 58);
    box(xG, M.alu, -98, -88, -82, -44, z0 + 6, z0 + 60);
    const tz = textTexture('Z', { w: 128, h: 64, font: 'bold 44px Arial' });
    sticker(xG, tz, 30, 15, -123, -86.6, z0 + 33, 'front');
    const pl = box(xG, M.plexi, -115, 25, -42, -40, z1 + 12, 440);
    pl.castShadow = false;
    // Holder til kabelkæden oven på slæden
    box(xG, M.black, sx0 - 4, sx1 + 4, -48, 14, 462, 472);

    // ---- Z-gruppe: følger Z. Lokal z=0 er tuschens spids. ----
    const zG = this.zGroup = new THREE.Group();
    xG.add(zG);
    const py = -L.PEN_DY;
    box(zG, M.black, sx0 - 4, sx1 + 4, -76, -62, 96, 140);          // slæde-vogn
    box(zG, M.black, sx1, 14, py - 12, -66, 100, 124);              // arm til tuschen
    cyl(zG, M.black, 13, 'z', 96, 128, 0, py, 28);                  // tuscheholder
    // Tusch: rød spids, grå krop med etiket, sort/rød top med gul fjeder
    cyl(zG, M.red, 1.6, 'z', 0, 5, 0, py, 12, 3.2);
    cyl(zG, M.red, 3.2, 'z', 5, 12, 0, py, 16, 7.5);
    cyl(zG, M.penBody, 7.5, 'z', 12, 96, 0, py, 24);
    cyl(zG, M.stripe, 7.7, 'z', 40, 70, 0, py, 24);
    cyl(zG, M.black, 9, 'z', 128, 146, 0, py, 24);
    cyl(zG, M.red, 6.5, 'z', 146, 156, 0, py, 20);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(9.5, 1.1, 8, 24), M.yellow);
    ring.position.set(0, py, 138);
    ring.rotation.x = Math.PI / 2 - 0.5;
    zG.add(ring);
  }

  // ------------------------------------------------------------------
  // Sæt maskinens stilling ud fra aksernes positioner (mm).
  setPose(X, Y, Z) {
    const m = this.cfg.maskine;
    const penX = L.XO + X;
    const penY = L.YO + Y;
    const beamY = penY + L.PEN_DY;
    const tip = Math.max(0, m.penNedeZ - Z);
    this.yGroup.position.set(0, beamY, 0);
    this.xGroup.position.set(penX, 0, 0);
    this.zGroup.position.set(0, 0, tip);

    // Y-kæde: fast bagerst (y=575) på rammens top ved x=272, bevægelig ende ved Y-vognen
    const yFix = 575;
    this.yChain.update(
      new THREE.Vector3(272, yFix, L.frameTop + 5),
      new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1),
      yFix - beamY,
    );
    // X-kæde: fast ved bjælkens venstre ende, bevægelig ende oven på Z-slæden
    const xFix = L.beamX0 + 78;
    this.xChain.update(
      new THREE.Vector3(xFix, 0, L.beamZ1 + 13),
      new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1),
      penX - 51 - xFix,
    );
  }

  markInkDirty() { this.inkTex.needsUpdate = true; }

  // ------------------------------------------------------------------
  static VIEWS = {
    forfra: { cam: [600, -980, 560], tgt: [580, 300, 120] },
    ovenfra: { cam: [560, 268, 1750], tgt: [560, 270, 0] },
    iso: { cam: [1450, -720, 1000], tgt: [520, 290, 110] },
    siden: { cam: [1850, 300, 430], tgt: [520, 300, 140] },
  };

  setView(name, instant = false) {
    const v = Machine3D.VIEWS[name];
    if (!v) return;
    const cam = this.w(...v.cam), tgt = this.w(...v.tgt);
    if (instant) {
      this.camera.position.copy(cam);
      this.controls.target.copy(tgt);
      this.controls.update();
      this.anim = null;
      return;
    }
    this.anim = {
      t: 0,
      fromCam: this.camera.position.clone(), fromTgt: this.controls.target.clone(),
      toCam: cam, toTgt: tgt,
    };
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(dt) {
    if (this.anim) {
      const a = this.anim;
      a.t = Math.min(1, a.t + dt / 0.6);
      const e = a.t < 0.5 ? 2 * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 2) / 2;
      this.camera.position.lerpVectors(a.fromCam, a.toCam, e);
      this.controls.target.lerpVectors(a.fromTgt, a.toTgt, e);
      if (a.t >= 1) this.anim = null;
    }
    this.controls.update();
    if (this.container.clientWidth > 0) this.renderer.render(this.scene, this.camera);
  }
}

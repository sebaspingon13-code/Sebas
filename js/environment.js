import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { getPbrMaterial, makeSignMaterial, makeTargetMaterial } from './textures.js?v=47';


// ===== BATCHING ESTÁTICO DE ESCENARIO (UNE ~350 MESHES EN ~18 DRAW CALLS -> +20 FPS EN CELULAR!) =====
function mergeStaticEnvironmentMeshes(worldGroup, skipMeshes = null) {
  const skipSet = new Set(skipMeshes || []);
  worldGroup.updateMatrixWorld(true);

  const buckets = new Map();
  const toRemove = [];

  worldGroup.traverse((obj) => {
    if (!obj.isMesh) return;
    if (skipSet.has(obj)) return;
    // No tocar cielo ni objetos dinámicos (conos/cajas físicas/barriles/blancos)
    if (obj.userData?.noMerge || obj.geometry?.type === 'SphereGeometry' && obj.geometry.parameters?.radius > 100) return;
    let p = obj.parent;
    while (p && p !== worldGroup) {
      if (skipSet.has(p) || p.userData?.noMerge) return;
      p = p.parent;
    }
    const mat = obj.material;
    if (!mat || Array.isArray(mat)) return;

    const g0 = obj.geometry;
    if (!g0 || !g0.attributes?.position) return;

    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    g.applyMatrix4(obj.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    // Conservar solo position, normal, uv para que mergeGeometries siempre sea 100% compatible
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }

    const key = mat.uuid + '|' + (obj.castShadow ? '1' : '0') + '|' + (obj.receiveShadow ? '1' : '0');
    let b = buckets.get(key);
    if (!b) {
      b = { mat, cast: !!obj.castShadow, recv: !!obj.receiveShadow, geos: [] };
      buckets.set(key, b);
    }
    b.geos.push(g);
    toRemove.push(obj);
  });

  // Quitar mallas individuales y reemplazar por lotes combinados
  for (const m of toRemove) {
    if (m.parent) m.parent.remove(m);
  }
  // Limpiar grupos vacíos que quedaron tras extraer mallas
  for (let i = worldGroup.children.length - 1; i >= 0; i--) {
    const ch = worldGroup.children[i];
    if (ch.isGroup && ch.children.length === 0 && !skipSet.has(ch)) worldGroup.remove(ch);
  }

  for (const b of buckets.values()) {
    if (!b.geos.length) continue;
    const merged = b.geos.length === 1 ? b.geos[0] : BufferGeometryUtils.mergeGeometries(b.geos, false);
    if (merged) {
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.recv;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      worldGroup.add(mesh);
    }
    if (b.geos.length > 1) for (const g of b.geos) g.dispose();
  }
}

export const SHOP_POS = { x: 0, z: 0, radius: 5.4 };

// Decals de suelo realistas (charcos reflectantes, aceite, marcas de neumáticos, sangre reseca)
function makeDecalTex(kind) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  if (kind === 'puddle') {
    const g = c.createRadialGradient(64, 64, 12, 64, 64, 58);
    g.addColorStop(0, 'rgba(30,48,68,0.75)'); g.addColorStop(0.7, 'rgba(20,34,48,0.55)'); g.addColorStop(1, 'rgba(20,34,48,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(64, 64, 58, 44, 0.4, 0, Math.PI * 2); c.fill();
  } else if (kind === 'oil') {
    const g = c.createRadialGradient(64, 64, 6, 64, 64, 54);
    g.addColorStop(0, 'rgba(12,11,14,0.88)'); g.addColorStop(0.65, 'rgba(28,22,34,0.52)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  } else {
    const g = c.createRadialGradient(64, 64, 6, 64, 64, 54);
    g.addColorStop(0, 'rgba(90,10,10,0.85)'); g.addColorStop(0.6, 'rgba(70,8,8,0.45)'); g.addColorStop(1, 'rgba(70,8,8,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _decalMats = {};
function addGroundDecal(worldGroup, kind, x, z, sx, sz, rotY = 0) {
  if (!_decalMats[kind]) {
    _decalMats[kind] = new THREE.MeshStandardMaterial({
      map: makeDecalTex(kind),
      transparent: true,
      roughness: kind === 'puddle' ? 0.06 : (kind === 'oil' ? 0.16 : 0.42),
      metalness: kind === 'puddle' ? 0.65 : 0.15,
      depthWrite: false
    });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), _decalMats[kind]);
  m.rotation.x = -Math.PI * 0.5;
  m.rotation.z = rotY;
  m.position.set(x, 0.042, z);
  worldGroup.add(m);
}

function addPortVisualStory(worldGroup) {
  const frameMat = getPbrMaterial('rusted_metal', '#343a40', 2);
  const hazardMat = new THREE.MeshStandardMaterial({ color: '#e1a51b', roughness: 0.55, metalness: 0.12 });
  const redMat = getPbrMaterial('rusted_metal', '#8f2927', 2);
  const addSign = (x, y, z, rotY, text, bg, fg) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, y, 0.08), frameMat);
    post.position.set(x, y * 0.5, z);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.58, 0.055), makeSignMaterial(text, bg, fg));
    board.position.set(x, y + 0.28, z); board.rotation.y = rotY;
    post.rotation.y = rotY; board.castShadow = true;
    worldGroup.add(post, board);
  };
  addSign(-7.0, 2.15, -10.0, 0.18, 'MUELLE 04', '#17212b', '#fbbf24');
  addSign( 8.0, 2.15,  10.0, Math.PI + 0.22, 'ZONA ROJA', '#3f1518', '#fca5a5');
  addSign(21.0, 1.9, -16.0, -Math.PI * 0.5, 'CARGA', '#17212b', '#93c5fd');

  // Barras diagonales de peligro sobre dos bloques, para romper la repetición
  // de contenedores lisos y dar escala industrial al mapa.
  [[-14, 3.16, -11, 8.0, 3.0], [15, 3.16, 11, 8.0, 3.0]].forEach(([x, y, z, w, d], idx) => {
    for (let i = -2; i <= 2; i++) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.018, d * 0.82), hazardMat);
      stripe.position.set(x + i * 1.35, y, z + (idx ? i * 0.08 : 0));
      stripe.rotation.y = idx ? -0.55 : 0.55;
      stripe.userData.noMerge = true;
      worldGroup.add(stripe);
    }
  });

  // Charcos pequeños y manchas de óxido cerca de zonas de carga: más lectura
  // de suelo sin introducir física adicional.
  [[-11.5, -10.2, 1.5, 0.8], [13.0, 9.0, 1.8, 1.0], [19.0, -12.5, 1.2, 0.7]].forEach(([x, z, sx, sz], i) => {
    addGroundDecal(worldGroup, i === 1 ? 'oil' : 'puddle', x, z, sx, sz, i * 0.6);
  });
  const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.75, 10), redMat);
  [[-20, -19], [20, -19], [-20, 19], [20, 19]].forEach(([x, z]) => {
    const b = bollard.clone(); b.position.set(x, 0.38, z); b.castShadow = true; worldGroup.add(b);
  });
}

export function createSkyDome(topHex, midHex, botHex, sunHex = '#ffe7b3') {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.00, topHex);
  g.addColorStop(0.42, midHex);
  g.addColorStop(0.54, botHex);
  g.addColorStop(1.00, botHex);
  c.fillStyle = g;
  c.fillRect(0, 0, 1024, 512);

  // Sol cálido bajo en el horizonte (luz dramática de atardecer táctico)
  const sg = c.createRadialGradient(260, 218, 10, 260, 218, 175);
  sg.addColorStop(0.0, '#fffdf0');
  sg.addColorStop(0.22, sunHex);
  sg.addColorStop(0.55, 'rgba(255,190,120,0.28)');
  sg.addColorStop(1.0, 'rgba(255,180,100,0)');
  c.fillStyle = sg;
  c.fillRect(0, 0, 1024, 360);

  for (let i = 0; i < 64; i++) {
    const x = (i * 197 + 43) % 1024;
    const y = 65 + ((i * 79) % 165);
    const rw = 50 + (i % 5) * 30;
    const rh = 11 + (i % 4) * 8;
    const cg = c.createRadialGradient(x, y, 4, x, y, rw);
    cg.addColorStop(0, y > 175 ? 'rgba(255,224,185,0.40)' : 'rgba(245,248,255,0.30)');
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    c.save(); c.translate(x, y); c.scale(1, rh / rw);
    c.fillStyle = cg; c.beginPath(); c.arc(0, 0, rw, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.SphereGeometry(180, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
}

function addDistantHorizon(worldGroup, style = 'port') {
  const bMat = new THREE.MeshStandardMaterial({ color: style === 'forest' ? '#25382a' : '#3d4a59', roughness: 0.92 });
  const bMat2 = new THREE.MeshStandardMaterial({ color: style === 'forest' ? '#314735' : '#4e5d6e', roughness: 0.92 });
  if (style === 'forest') {
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const r = 74 + (i % 3) * 14;
      const h = 15 + (i % 4) * 8;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(20 + (i % 3) * 6, h, 7), i % 2 ? bMat : bMat2);
      hill.position.set(Math.cos(a) * r, h * 0.42, Math.sin(a) * r);
      worldGroup.add(hill);
    }
  } else {
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = 68 + (i % 3) * 12;
      const w = 8 + (i % 4) * 4.5;
      const h = 12 + (i % 5) * 7.5;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), i % 2 ? bMat : bMat2);
      b.position.set(Math.cos(a) * r, h * 0.5 - 1, Math.sin(a) * r);
      worldGroup.add(b);
    }
    if (style === 'port') {
      const sea = new THREE.Mesh(
        new THREE.PlaneGeometry(360, 150),
        new THREE.MeshStandardMaterial({ color: '#1e486e', roughness: 0.22, metalness: 0.45 })
      );
      sea.rotation.x = -Math.PI * 0.5;
      sea.position.set(0, -0.35, -122);
      worldGroup.add(sea);
    }
  }
}

function addPerimeterSecurityWall(worldGroup, physics, halfW, halfD, wallH = 3.8) {
  const wallMat = getPbrMaterial('wall_weathered', '#737c86', 10);
  const colMat  = getPbrMaterial('concrete_slab', '#525b66', 2);
  const metalMat = getPbrMaterial('rusted_metal', '#3a3f46', 2);

  const addSeg = (x, z, w, d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wallMat);
    m.position.set(x, wallH * 0.5, z); m.castShadow = true; m.receiveShadow = true;
    worldGroup.add(m);
    physics.addStaticBox(x, wallH * 0.5, z, w * 0.5, wallH * 0.5, d * 0.5);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.22, d + 0.2), colMat);
    cap.position.set(x, wallH + 0.11, z); worldGroup.add(cap);
  };

  addSeg(0, -halfD, halfW * 2 + 2, 1.6);
  addSeg(0,  halfD, halfW * 2 + 2, 1.6);
  addSeg(-halfW, 0, 1.6, halfD * 2 + 2);
  addSeg( halfW, 0, 1.6, halfD * 2 + 2);

  for (let p = -halfW + 6; p <= halfW - 6; p += 14) {
    for (const sz of [-halfD, halfD]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(1.1, wallH + 0.5, 2.0), colMat);
      pil.position.set(p, (wallH + 0.5) * 0.5, sz); worldGroup.add(pil);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), metalMat);
      post.position.set(p, wallH + 0.8, sz); worldGroup.add(post);
    }
  }
  for (let p = -halfD + 6; p <= halfD - 6; p += 14) {
    for (const sx of [-halfW, halfW]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(2.0, wallH + 0.5, 1.1), colMat);
      pil.position.set(sx, (wallH + 0.5) * 0.5, p); worldGroup.add(pil);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), metalMat);
      post.position.set(sx, wallH + 0.8, p); worldGroup.add(post);
    }
  }
}

// ===== PROPS REALISTAS DE AMBIENTACIÓN (OBJETOS TIRADOS, VEHÍCULOS, MUEBLES Y DESECHOS) =====
function addPalletWithBoxes(worldGroup, physics, x, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rotY;
  const wood = getPbrMaterial('wood_crate', '#8a6640', 1);
  const card = getPbrMaterial('cardboard', '#b08b5c', 1);
  const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 1.3), wood);
  pallet.position.y = 0.08; pallet.castShadow = true; pallet.receiveShadow = true;
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.65, 0.62), card);
  b1.position.set(-0.32, 0.48, -0.22); b1.rotation.y = 0.08; b1.castShadow = true;
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.54, 0.58), card);
  b2.position.set(0.36, 0.43, 0.18); b2.rotation.y = -0.14; b2.castShadow = true;
  const b3 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 0.52), card);
  b3.position.set(-0.18, 1.04, -0.14); b3.rotation.y = 0.25; b3.castShadow = true;
  g.add(pallet, b1, b2, b3);
  worldGroup.add(g);
  physics.addStaticBox(x, 0.55, z, 0.78, 0.55, 0.68);
}

function addDumpster(worldGroup, physics, x, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rotY;
  const bodyMat = getPbrMaterial('rusted_metal', '#294c3c', 2);
  const lidMat  = getPbrMaterial('polymer_blk', '#1a1e24');
  const bagMat  = new THREE.MeshStandardMaterial({ color: '#16181d', roughness: 0.45 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.35, 1.45), bodyMat);
  body.position.y = 0.75; body.castShadow = true; body.receiveShadow = true;
  const lidL = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.10, 1.50), lidMat);
  lidL.position.set(-0.56, 1.48, 0); lidL.rotation.x = -0.18;
  const lidR = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.10, 1.50), lidMat);
  lidR.position.set(0.56, 1.62, -0.45); lidR.rotation.x = -0.95; // tapa abierta
  // Bolsas de basura al lado
  const bag1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 1), bagMat);
  bag1.scale.set(1.1, 0.85, 1.0); bag1.position.set(1.42, 0.25, 0.35); bag1.castShadow = false;
  const bag2 = bag1.clone(); bag2.scale.set(0.85, 0.7, 0.9); bag2.position.set(1.58, 0.20, -0.20);
  g.add(body, lidL, lidR, bag1, bag2);
  worldGroup.add(g);
  const hx = Math.abs(Math.sin(rotY)) > 0.5 ? 0.8 : 1.2;
  const hz = Math.abs(Math.sin(rotY)) > 0.5 ? 1.2 : 0.8;
  physics.addStaticBox(x, 0.72, z, hx, 0.72, hz);
}

function addForklift(worldGroup, physics, x, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rotY;
  const yel = getPbrMaterial('gunmetal', '#d98a16');
  const dark = getPbrMaterial('gunmetal_dark', '#20242b');
  const tire = getPbrMaterial('tire_rubber', '#181a1e');

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.95, 2.2), yel);
  body.position.set(0, 0.72, -0.2); body.castShadow = true;
  const cw = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.85, 0.65), dark);
  cw.position.set(0, 0.72, -1.45);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 0.55), dark);
  seat.position.set(0, 1.45, -0.45);
  // Jaula antivuelco + mástil + horquillas metálicas
  [[-0.6, -1.1], [0.6, -1.1], [-0.6, 0.5], [0.6, 0.5]].forEach(([px, pz]) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.35, 6), dark);
    p.position.set(px, 1.80, pz); g.add(p);
  });
  const cageTop = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 1.7), dark);
  cageTop.position.set(0, 2.48, -0.3);
  const mastL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.14), dark);
  mastL.position.set(-0.42, 1.45, 1.05);
  const mastR = mastL.clone(); mastR.position.x = 0.42;
  const forkL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 1.35), dark);
  forkL.position.set(-0.34, 0.18, 1.75);
  const forkR = forkL.clone(); forkR.position.x = 0.34;
  g.add(body, cw, seat, cageTop, mastL, mastR, forkL, forkR);

  [[-0.72, 0.65], [0.72, 0.65], [-0.72, -0.95], [0.72, -0.95]].forEach(([wx, wz]) => {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12), tire);
    wh.rotation.z = Math.PI * 0.5; wh.position.set(wx, 0.36, wz); g.add(wh);
  });
  worldGroup.add(g);
  physics.addStaticBox(x, 1.1, z, 1.0, 1.1, 1.5);
}

function addCableSpool(worldGroup, physics, x, z) {
  const wood = getPbrMaterial('wood_crate', '#8a623c', 1);
  const wire = getPbrMaterial('rusted_metal', '#282d35', 2);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const bot = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.14, 16), wood);
  bot.position.y = 0.07; bot.castShadow = true;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.92, 14), wire);
  core.position.y = 0.58; core.castShadow = true;
  const top = bot.clone(); top.position.y = 1.08;
  g.add(bot, core, top);
  worldGroup.add(g);
  physics.addStaticBox(x, 0.58, z, 0.88, 0.58, 0.88);
}

function addTireStack(worldGroup, x, z, count = 3) {
  const tireMat = getPbrMaterial('tire_rubber', '#17191d', 2);
  for (let i = 0; i < count; i++) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.14, 8, 16), tireMat);
    t.rotation.x = Math.PI * 0.5;
    t.position.set(x + (i % 2) * 0.04, 0.14 + i * 0.26, z + (i % 2 - 0.5) * 0.04);
    t.castShadow = false; t.receiveShadow = true;
    worldGroup.add(t);
  }
}

function addTrafficCone(worldGroup, physics, x, z) {
  const g = new THREE.Group();
  const org = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.45 });
  const wht = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), org);
  base.position.y = -0.32;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.66, 10), org);
  cone.castShadow = false;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 0.14, 10), wht);
  stripe.position.y = 0.05;
  g.add(base, cone, stripe);
  g.userData.noMerge = true;
  worldGroup.add(g);
  // Dinámico: puedes patearlo o dispararlo y sale volando!
  physics.addDynamicBox(g, x, 0.36, z, 0.20, 0.35, 0.20, 4);
}

function addScatteredDebris(worldGroup, physics, spots, style = 'port') {
  const cardMat = getPbrMaterial('cardboard', '#a88355', 1);
  const rockMat = getPbrMaterial('concrete_slab', '#646b73', 1);
  const drumMat = getPbrMaterial('rusted_metal', style === 'hospital' ? '#2563eb' : '#2d4e6b', 1);
  const woodMat = getPbrMaterial('wood_crate', '#7a5634', 1);

  spots.forEach(([x, z, k], idx) => {
    if (k === 'box') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.46, 0.52), cardMat);
      m.userData.noMerge = true; m.castShadow = false; m.receiveShadow = true;
      worldGroup.add(m);
      physics.addDynamicBox(m, x, 0.26, z, 0.29, 0.23, 0.26, 6);
    } else if (k === 'cone') {
      addTrafficCone(worldGroup, physics, x, z);
    } else if (k === 'drum_fallen') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.05, 12), drumMat);
      m.rotation.z = Math.PI * 0.5; m.rotation.y = idx * 1.1;
      m.position.set(x, 0.36, z); m.castShadow = true; m.receiveShadow = true;
      worldGroup.add(m);
    } else if (k === 'rubble') {
      for (let r = 0; r < 5; r++) {
        const s = 0.14 + (r % 3) * 0.10;
        const c = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat);
        c.position.set(x + Math.cos(r * 1.7) * 0.55, s * 0.55, z + Math.sin(r * 1.7) * 0.55);
        c.rotation.set(r, r * 0.7, 0); c.castShadow = false;
        worldGroup.add(c);
      }
    } else if (k === 'plank') {
      const pl = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.28), woodMat);
      pl.position.set(x, 0.04, z); pl.rotation.y = idx * 0.8; pl.castShadow = false;
      worldGroup.add(pl);
    }
  });
}

function addBurnBarrel(worldGroup, physics, x, z) {
  const mat = getPbrMaterial('rusted_metal', '#362d29', 2);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.08, 12), mat);
  m.position.set(x, 0.54, z); m.castShadow = true; m.receiveShadow = true;
  const fire = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.62, 7),
    new THREE.MeshBasicMaterial({ color: '#ff8a1f', transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending })
  );
  fire.position.set(x, 1.24, z);
  worldGroup.add(m, fire);
  physics.addStaticBox(x, 0.54, z, 0.42, 0.54, 0.42);
}

function addMedicalCartAndIV(worldGroup, x, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = rotY;
  const st = getPbrMaterial('m9_steel', '#cbd5e1');
  const binMat = getPbrMaterial('biohazard_bin', '#dc2626', 1);
  // Carro metálico de 2 bandejas
  const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 0.52), st); t1.position.y = 0.82;
  const t2 = t1.clone(); t2.position.y = 0.32;
  [[-0.38, -0.22], [0.38, -0.22], [-0.38, 0.22], [0.38, 0.22]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 6), st);
    leg.position.set(lx, 0.42, lz); g.add(leg);
  });
  // Contenedor biohazard al costado + portasueros
  const bin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.68, 0.45), binMat);
  bin.position.set(0.75, 0.34, 0.1); bin.castShadow = true;
  const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.85, 6), st);
  ivPole.position.set(-0.75, 0.92, -0.15);
  const ivBag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.05), new THREE.MeshStandardMaterial({ color: '#bae6fd', transparent: true, opacity: 0.78 }));
  ivBag.position.set(-0.66, 1.62, -0.15);
  g.add(t1, t2, bin, ivPole, ivBag);
  worldGroup.add(g);
}

function addFallenLogAndBush(worldGroup, physics, x, z, rotY = 0) {
  const bark = getPbrMaterial('bark', '#4f331c', 2);
  const leaf = getPbrMaterial('grass_ground', '#2b542f', 2);
  const log = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 4.2, 10), bark);
  log.rotation.z = Math.PI * 0.5; log.rotation.y = rotY;
  log.position.set(x, 0.28, z); log.castShadow = true; log.receiveShadow = true;
  worldGroup.add(log);
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + (i % 2) * 0.25, 1), leaf);
    b.scale.set(1.2, 0.75, 1.1);
    b.position.set(x + (i - 1) * 1.1, 0.42, z + (i % 2 ? 0.55 : -0.55));
    b.castShadow = true;
    worldGroup.add(b);
  }
  const hx = Math.abs(Math.sin(rotY)) > 0.5 ? 0.45 : 2.1;
  const hz = Math.abs(Math.sin(rotY)) > 0.5 ? 2.1 : 0.45;
  physics.addStaticBox(x, 0.35, z, hx, 0.35, hz);
}

// ===== PUESTO DE TIENDA TÁCTICA EN EL CENTRO DEL MAPA (0, 0) =====
function buildCenterShopBooth(worldGroup, physics) {
  const g = new THREE.Group();
  g.position.set(SHOP_POS.x, 0, SHOP_POS.z);

  const metalMat = getPbrMaterial('gunmetal', '#334155');
  const crateMat = getPbrMaterial('wood_crate', '#9b7245', 1);
  const roofMat  = getPbrMaterial('container_rib', '#b45309', 2);
  const bagMat   = getPbrMaterial('sandbag', '#9a8c6c', 2);
  const hazMat   = getPbrMaterial('hazard_stripe', '#eab308', 3);

  const pad = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.8, 0.08, 36), getPbrMaterial('concrete_slab', '#5a636e', 3));
  pad.position.y = 0.04; pad.receiveShadow = true;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(4.25, 4.55, 40),
    new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI * 0.5; ring.position.y = 0.095;
  g.add(pad, ring);

  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.05, 1.45), crateMat);
  counter.position.set(0, 0.56, 0); counter.castShadow = true; counter.receiveShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.16, 1.50), hazMat);
  trim.position.set(0, 0.16, 0);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.36, 0.06), new THREE.MeshStandardMaterial({ color: '#0f172a', emissive: '#38bdf8', emissiveIntensity: 0.75 }));
  screen.position.set(0, 1.30, 0); screen.rotation.x = -0.25;
  g.add(counter, trim, screen);
  physics.addStaticBox(0, 0.56, 0, 1.42, 0.56, 0.76);

  [[-1.4, -0.78], [1.4, -0.78], [-1.4, 0.78], [1.4, 0.78]].forEach(([px, pz]) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.95, 8), metalMat);
    p.position.set(px, 1.5, pz); p.castShadow = true;
    g.add(p);
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.24, 2.3), roofMat);
  roof.position.set(0, 3.04, 0); roof.castShadow = true;
  g.add(roof);

  const signMat = makeSignMaterial('TIENDA', '#111827', '#facc15');
  const signF = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 0.14), signMat);
  signF.position.set(0, 3.56, 0);
  g.add(signF);

  const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.42), getPbrMaterial('od_green', '#4d6136'));
  ammoBox.position.set(-0.85, 1.28, 0.1); ammoBox.rotation.y = 0.25;
  const ammoBox2 = ammoBox.clone(); ammoBox2.position.set(0.85, 1.28, -0.1); ammoBox2.rotation.y = -0.3;
  const bagL = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.46, 0.58), bagMat);
  bagL.position.set(-2.0, 0.26, 0.2); bagL.rotation.y = 0.4;
  const bagR = bagL.clone(); bagR.position.set(2.0, 0.26, -0.2); bagR.rotation.y = -0.4;
  g.add(ammoBox, ammoBox2, bagL, bagR);

  const lampGlow = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.35), new THREE.MeshBasicMaterial({ color: '#fef08a' }));
  lampGlow.position.set(0, 2.90, 0);
  g.add(lampGlow);

  worldGroup.add(g);
}

function addEnterableBuilding(worldGroup, physics, cx, cz, w, d, h, wallMat, roofMat, doorSide = 'south', label = null) {
  const t = 0.45;
  const doorW = 2.8;
  const trimMat = getPbrMaterial('concrete_slab', '#525b66', 2);
  const glassMat = new THREE.MeshStandardMaterial({ color: '#1b3147', metalness: 0.85, roughness: 0.15 });
  const acMat = getPbrMaterial('gunmetal', '#64748b');

  const addWall = (x, y, z, sx, sy, sz, mat = wallMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    worldGroup.add(m);
    physics.addStaticBox(x, y, z, sx * 0.5, sy * 0.5, sz * 0.5);
  };

  const fl = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.4, d - 0.4), getPbrMaterial('concrete_slab', '#767f8a', 4));
  fl.rotation.x = -Math.PI * 0.5; fl.position.set(cx, 0.03, cz); fl.receiveShadow = true;
  worldGroup.add(fl);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.36, d + 0.5), roofMat);
  roof.position.set(cx, h + 0.18, cz); roof.castShadow = true; roof.receiveShadow = true;
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.65, 0.28, d + 0.65), trimMat);
  parapet.position.set(cx, h + 0.42, cz);
  const ac1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.2), acMat);
  ac1.position.set(cx - w * 0.22, h + 0.80, cz - d * 0.18); ac1.castShadow = true;
  const ac2 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 0.95), acMat);
  ac2.position.set(cx + w * 0.24, h + 0.68, cz + d * 0.14); ac2.castShadow = true;
  worldGroup.add(roof, parapet, ac1, ac2);

  const addWindow = (wx, wy, wz, rw, rh, rotY = 0) => {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz); wg.rotation.y = rotY;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.22, rh + 0.22, 0.12), trimMat);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(rw, rh), glassMat);
    pane.position.z = 0.07;
    const sill = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.34, 0.12, 0.24), trimMat);
    sill.position.set(0, -rh * 0.5 - 0.10, 0.05);
    wg.add(frame, pane, sill);
    worldGroup.add(wg);
  };

  const sideW = (w - doorW) * 0.5;
  const sideD = (d - doorW) * 0.5;

  if (doorSide === 'north') {
    addWall(cx - (doorW + sideW) * 0.5, h * 0.5, cz - d * 0.5, sideW, h, t);
    addWall(cx + (doorW + sideW) * 0.5, h * 0.5, cz - d * 0.5, sideW, h, t);
    addWall(cx, h - 0.48, cz - d * 0.5, doorW, 0.96, t, trimMat);
  } else {
    addWall(cx, h * 0.5, cz - d * 0.5, w, h, t);
    addWindow(cx - w * 0.22, h * 0.56, cz - d * 0.5 - 0.22, 2.0, 1.35, Math.PI);
    addWindow(cx + w * 0.22, h * 0.56, cz - d * 0.5 - 0.22, 2.0, 1.35, Math.PI);
  }
  if (doorSide === 'south') {
    addWall(cx - (doorW + sideW) * 0.5, h * 0.5, cz + d * 0.5, sideW, h, t);
    addWall(cx + (doorW + sideW) * 0.5, h * 0.5, cz + d * 0.5, sideW, h, t);
    addWall(cx, h - 0.48, cz + d * 0.5, doorW, 0.96, t, trimMat);
  } else {
    addWall(cx, h * 0.5, cz + d * 0.5, w, h, t);
    addWindow(cx - w * 0.22, h * 0.56, cz + d * 0.5 + 0.22, 2.0, 1.35, 0);
    addWindow(cx + w * 0.22, h * 0.56, cz + d * 0.5 + 0.22, 2.0, 1.35, 0);
  }
  if (doorSide === 'west') {
    addWall(cx - w * 0.5, h * 0.5, cz - (doorW + sideD) * 0.5, t, h, sideD);
    addWall(cx - w * 0.5, h * 0.5, cz + (doorW + sideD) * 0.5, t, h, sideD);
    addWall(cx - w * 0.5, h - 0.48, cz, t, 0.96, doorW, trimMat);
  } else {
    addWall(cx - w * 0.5, h * 0.5, cz, t, h, d);
    addWindow(cx - w * 0.5 - 0.22, h * 0.56, cz, 2.2, 1.35, -Math.PI * 0.5);
  }
  if (doorSide === 'east') {
    addWall(cx + w * 0.5, h * 0.5, cz - (doorW + sideD) * 0.5, t, h, sideD);
    addWall(cx + w * 0.5, h * 0.5, cz + (doorW + sideD) * 0.5, t, h, sideD);
    addWall(cx + w * 0.5, h - 0.48, cz, t, 0.96, doorW, trimMat);
  } else {
    addWall(cx + w * 0.5, h * 0.5, cz, t, h, d);
    addWindow(cx + w * 0.5 + 0.22, h * 0.56, cz, 2.2, 1.35, Math.PI * 0.5);
  }

  if (label) {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.72, 0.14), makeSignMaterial(label, '#1e293b', '#f8fafc'));
    const off = doorSide === 'east' ? [w * 0.5 + 0.28, h - 0.2, 0, Math.PI * 0.5]
              : doorSide === 'west' ? [-w * 0.5 - 0.28, h - 0.2, 0, -Math.PI * 0.5]
              : doorSide === 'north' ? [0, h - 0.2, -d * 0.5 - 0.28, Math.PI]
              : [0, h - 0.2, d * 0.5 + 0.28, 0];
    sign.position.set(cx + off[0], off[1], cz + off[2]);
    sign.rotation.y = off[3];
    worldGroup.add(sign);
  }
}

function addTruck(worldGroup, physics, x, z, cabColor = '#2b4c7e', rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  const cabMat = getPbrMaterial('gunmetal', cabColor);
  const cargoMat = getPbrMaterial('container_rib', '#cfd6de', 2);
  const chassisMat = getPbrMaterial('gunmetal_dark', '#1f2329');
  const tireMat = getPbrMaterial('tire_rubber', '#15171b', 2);
  const rimMat = getPbrMaterial('m9_steel', '#94a3b8');
  const glassMat = new THREE.MeshStandardMaterial({ color: '#172e45', metalness: 0.9, roughness: 0.12 });
  const headLightMat = new THREE.MeshStandardMaterial({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 0.85 });
  const tailLightMat = new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#ef4444', emissiveIntensity: 0.65 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.42, 7.6), chassisMat);
  chassis.position.set(0, 0.72, 0.35);
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.55, 5.45), cargoMat);
  cargo.position.set(0, 2.15, -0.85); cargo.castShadow = true; cargo.receiveShadow = true;
  const rearDoor = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.25, 0.08), getPbrMaterial('industrial_door', '#94a3b8'));
  rearDoor.position.set(0, 2.10, -3.58);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.42, 2.02, 2.05), cabMat);
  cab.position.set(0, 1.82, 2.95); cab.castShadow = true;
  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.32, 1.05, 0.95), cabMat);
  hood.position.set(0, 1.35, 4.35); hood.castShadow = true;
  const wind = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.82, 0.10), glassMat);
  wind.position.set(0, 2.22, 3.98);
  const sideWinL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 1.05), glassMat);
  sideWinL.position.set(-1.22, 2.18, 3.15);
  const sideWinR = sideWinL.clone(); sideWinR.position.x = 1.22;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.62, 0.12), chassisMat);
  grille.position.set(0, 1.38, 4.82);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.34, 0.28), chassisMat);
  bumper.position.set(0, 0.76, 4.84);
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.10), headLightMat);
  hlL.position.set(-0.92, 1.18, 4.82);
  const hlR = hlL.clone(); hlR.position.x = 0.92;
  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), tailLightMat);
  tlL.position.set(-1.02, 0.84, -3.58);
  const tlR = tlL.clone(); tlR.position.x = 1.02;
  const mirL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.08), chassisMat);
  mirL.position.set(-1.38, 2.12, 3.72);
  const mirR = mirL.clone(); mirR.position.x = 1.38;

  g.add(chassis, cargo, rearDoor, cab, hood, wind, sideWinL, sideWinR, grille, bumper, hlL, hlR, tlL, tlR, mirL, mirR);

  [[-1.25, 3.6], [1.25, 3.6], [-1.25, -0.7], [1.25, -0.7], [-1.25, -2.55], [1.25, -2.55]].forEach(([wx, wz]) => {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.36, 14), tireMat);
    wh.rotation.z = Math.PI * 0.5; wh.position.set(wx, 0.55, wz);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.39, 10), rimMat);
    rim.rotation.z = Math.PI * 0.5; rim.position.set(wx, 0.55, wz);
    g.add(wh, rim);
  });

  worldGroup.add(g);
  const hx = Math.abs(Math.sin(rotY)) > 0.5 ? 4.3 : 1.48;
  const hz = Math.abs(Math.sin(rotY)) > 0.5 ? 1.48 : 4.3;
  physics.addStaticBox(x, 1.7, z, hx, 1.7, hz);
}

function addSandbagNest(worldGroup, physics, cx, cz, len = 4.2, rotY = 0) {
  const bagMat = getPbrMaterial('sandbag', '#9a8c6c', 2);
  const g = new THREE.Group();
  g.position.set(cx, 0, cz); g.rotation.y = rotY;
  const cols = Math.max(2, Math.round(len / 0.85));
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < cols; i++) {
      const bx = -len * 0.5 + 0.42 + i * (len / cols) + (row % 2) * 0.16;
      const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 4, 8), bagMat);
      bag.rotation.z = Math.PI * 0.5;
      bag.scale.set(0.85, 1.0, 1.25);
      bag.position.set(bx, 0.18 + row * 0.32, (row % 2 - 0.5) * 0.06);
      bag.castShadow = false; bag.receiveShadow = true;
      g.add(bag);
    }
  }
  worldGroup.add(g);
  const hx = Math.abs(Math.sin(rotY)) > 0.5 ? 0.5 : len * 0.52;
  const hz = Math.abs(Math.sin(rotY)) > 0.5 ? len * 0.52 : 0.5;
  physics.addStaticBox(cx, 0.56, cz, hx, 0.56, hz);
}

function addLampPost(worldGroup, x, z, withLight = false) {
  const poleMat = getPbrMaterial('gunmetal', '#475569');
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), getPbrMaterial('concrete_slab', '#64748b'));
  base.position.set(x, 0.27, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.15, 7.6, 8), poleMat);
  pole.position.set(x, 3.8, z); pole.castShadow = true;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.14), poleMat);
  arm.position.set(x + 0.7, 7.5, z);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.18, 0.42), poleMat);
  housing.position.set(x + 1.3, 7.45, z);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.30), new THREE.MeshBasicMaterial({ color: '#fef9c3' }));
  bulb.position.set(x + 1.3, 7.34, z);
  worldGroup.add(base, pole, arm, housing, bulb);
  // Sin PointLight por poste para mantener 60 FPS fluidos en gama media/baja
}

function addPineTree(worldGroup, physics, x, z, scale = 1.0) {
  const trunkMat = getPbrMaterial('bark', '#5c3a21', 1);
  const leaf1 = getPbrMaterial('grass_ground', '#244a2a', 2);
  const leaf2 = getPbrMaterial('grass_ground', '#2e5e34', 2);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * scale, 0.38 * scale, 3.4 * scale, 8), trunkMat);
  trunk.position.set(x, 1.7 * scale, z); trunk.castShadow = true; trunk.receiveShadow = true;
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(2.3 * scale, 3.4 * scale, 8), leaf1);
  c1.position.set(x, 3.8 * scale, z); c1.castShadow = true;
  const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.75 * scale, 2.9 * scale, 8), leaf2);
  c2.position.set(x, 5.6 * scale, z); c2.castShadow = true;
  const c3 = new THREE.Mesh(new THREE.ConeGeometry(1.1 * scale, 2.2 * scale, 8), leaf2);
  c3.position.set(x, 7.1 * scale, z); c3.castShadow = true;
  worldGroup.add(trunk, c1, c2, c3);
  physics.addStaticBox(x, 1.7 * scale, z, 0.42 * scale, 1.7 * scale, 0.42 * scale);
}

export function buildLobbyEnvironment(worldGroup, scene) {
  scene.background = new THREE.Color('#3b4c5e');
  scene.fog = new THREE.FogExp2('#485666', 0.022);
  worldGroup.add(createSkyDome('#1a2b3d', '#495f75', '#8f7d6a', '#ffd59c'));
  addDistantHorizon(worldGroup, 'port');

  const tarmac = new THREE.Mesh(new THREE.CircleGeometry(32, 40), getPbrMaterial('asphalt_road', '#2f353d', 10));
  tarmac.rotation.x = -Math.PI * 0.5; tarmac.receiveShadow = true;
  worldGroup.add(tarmac);

  // Plataforma táctica centrada en (0, 0, 0) para el personaje principal
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.10, 36), getPbrMaterial('concrete_slab', '#68717d', 2));
  pad.position.set(0, 0.05, 0); pad.receiveShadow = true;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.15, 2.28, 40),
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.65 })
  );
  ring.rotation.x = -Math.PI * 0.5; ring.position.set(0, 0.106, 0);
  worldGroup.add(pad, ring);

  addGroundDecal(worldGroup, 'puddle', -2.4, -1.6, 3.0, 2.0, 0.4);
  addGroundDecal(worldGroup, 'oil', 2.8, -2.0, 2.2, 1.6, 1.1);

  // Escenario bélico detrás del operador (contenedores, sacos, cajas, edificio industrial en ruinas y camión)
  const wallMat = getPbrMaterial('wall_weathered', '#666f78', 3);
  const bldgR = new THREE.Mesh(new THREE.BoxGeometry(9.5, 8.2, 7.0), wallMat);
  bldgR.position.set(7.2, 4.1, -11.5); bldgR.rotation.y = -0.22; bldgR.castShadow = true; bldgR.receiveShadow = true;
  const bldgL = new THREE.Mesh(new THREE.BoxGeometry(8.5, 6.4, 6.5), getPbrMaterial('brick_wall', '#6b4536', 3));
  bldgL.position.set(-8.6, 3.2, -13.0); bldgL.rotation.y = 0.28; bldgL.castShadow = true;
  worldGroup.add(bldgR, bldgL);

  const bgCont1 = new THREE.Mesh(new THREE.BoxGeometry(6.6, 2.9, 2.6), getPbrMaterial('container_rib', '#7d2626', 2));
  bgCont1.position.set(4.8, 1.45, -6.2); bgCont1.rotation.y = -0.38; bgCont1.castShadow = true;
  const bgCont2 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.9, 2.6), getPbrMaterial('container_rib', '#263c54', 2));
  bgCont2.position.set(-5.2, 1.45, -6.8); bgCont2.rotation.y = 0.34; bgCont2.castShadow = true;
  worldGroup.add(bgCont1, bgCont2);

  const crateMat = getPbrMaterial('wood_crate', '#8a643d', 1);
  [[-2.9, 0.50, -3.4, 1.0], [-3.8, 0.42, -2.5, 0.84], [3.2, 0.55, -3.2, 1.1], [3.0, 1.50, -3.3, 0.80]].forEach(([x, y, z, s]) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
    c.position.set(x, y, z); c.rotation.y = x * 0.35; c.castShadow = true; c.receiveShadow = true;
    worldGroup.add(c);
  });
  addTireStack(worldGroup, -4.2, -4.4, 3);
  const bagMat = getPbrMaterial('sandbag', '#8f8266', 2);
  for (let i = 0; i < 7; i++) {
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.20, 0.45, 4, 8), bagMat);
    b.rotation.z = Math.PI * 0.5;
    b.position.set(-2.4 + i * 0.80, 0.22, -4.8); b.castShadow = true;
    worldGroup.add(b);
  }
  mergeStaticEnvironmentMeshes(worldGroup);
}

export function buildGameMap(mapId, worldGroup, scene, physics) {
  const barrels = [];

  const addBox = (x, y, z, w, h, d, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    worldGroup.add(m);
    physics.addStaticBox(x, y, z, w * 0.5, h * 0.5, d * 0.5);
    return m;
  };

  // Tienda en partida eliminada: solo disponible desde el Lobby principal

  if (mapId === 'port') {
    // Atardecer portuario dramático con sombras largas y reflejos
    scene.background = new THREE.Color('#7a95b3');
    scene.fog = new THREE.FogExp2('#96a7ba', 0.0052);
    worldGroup.add(createSkyDome('#224975', '#688cb3', '#d4b496', '#ffdda6'));
    addDistantHorizon(worldGroup, 'port');

    const deck = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), getPbrMaterial('concrete_slab', '#7d8690', 22));
    deck.rotation.x = -Math.PI * 0.5; deck.receiveShadow = true;
    worldGroup.add(deck);

    const roadMat = getPbrMaterial('asphalt_road', '#343a44', 12);
    const roadNS = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 90), roadMat);
    roadNS.rotation.x = -Math.PI * 0.5; roadNS.position.set(0, 0.02, 0); roadNS.receiveShadow = true;
    const roadEW = new THREE.Mesh(new THREE.PlaneGeometry(90, 11.5), roadMat);
    roadEW.rotation.x = -Math.PI * 0.5; roadEW.position.set(0, 0.025, 0); roadEW.receiveShadow = true;
    worldGroup.add(roadNS, roadEW);

    const lineMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.7 });
    const whitePaint = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.75 });
    for (let p = -38; p <= 38; p += 6) {
      if (Math.abs(p) < 7) continue;
      const d1 = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 3.0), lineMat);
      d1.rotation.x = -Math.PI * 0.5; d1.position.set(0, 0.035, p);
      const d2 = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.28), lineMat);
      d2.rotation.x = -Math.PI * 0.5; d2.position.set(p, 0.035, 0);
      worldGroup.add(d1, d2);
    }
    for (let s = -4.2; s <= 4.2; s += 1.4) {
      const z1 = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 2.4), whitePaint);
      z1.rotation.x = -Math.PI * 0.5; z1.position.set(s, 0.036, 7.6);
      const z2 = z1.clone(); z2.position.set(s, 0.036, -7.6);
      worldGroup.add(z1, z2);
    }

    // Charcos reflectantes, aceite y manchas de sangre por el puerto
    [[-5.5, 11, 'puddle', 3.4, 2.5], [11, -5, 'puddle', 4.0, 2.8], [-19, -8, 'oil', 3.2, 2.4], [6, 17, 'blood', 2.2, 1.8], [-3, -15, 'oil', 2.8, 2.2], [19, 4, 'puddle', 3.6, 2.2]].forEach(([x, z, k, sx, sz], i) => {
      addGroundDecal(worldGroup, k, x, z, sx, sz, i * 0.7);
    });

    addPerimeterSecurityWall(worldGroup, physics, 46, 46, 4.0);

    const wallMat = getPbrMaterial('wall_weathered', '#7c858f', 3);
    const brickMat = getPbrMaterial('brick_wall', '#8f523b', 3);
    const roofMat = getPbrMaterial('container_rib', '#475569', 3);

    addEnterableBuilding(worldGroup, physics, -25, -25, 14, 11, 4.5, brickMat, roofMat, 'east',  'ALMACEN A');
    addEnterableBuilding(worldGroup, physics,  25,  25, 14, 11, 4.5, wallMat,  roofMat, 'west',  'CONTROL 02');
    addEnterableBuilding(worldGroup, physics, -25,  22, 10,  9, 3.8, wallMat,  roofMat, 'north', 'ADUANA');

    const craneMat = getPbrMaterial('gunmetal', '#c97b18');
    [[-12, -33], [12, -33], [-12, -21], [12, -21]].forEach(([gx, gz]) => addBox(gx, 6.2, gz, 0.9, 12.4, 0.9, craneMat));
    const beam = new THREE.Mesh(new THREE.BoxGeometry(28, 1.4, 14), craneMat);
    beam.position.set(0, 12.5, -27); beam.castShadow = true;
    worldGroup.add(beam);

    // Vehículos: 2 camiones + montacargas abandonado!
    addTruck(worldGroup, physics,  18, -22, '#264673', 0);
    addTruck(worldGroup, physics, -14,   8, '#8f2626', Math.PI * 0.5);
    addForklift(worldGroup, physics, 9.5, -16.5, -0.55);

    const cRed   = getPbrMaterial('container_rib', '#962829', 2);
    const cBlue  = getPbrMaterial('container_rib', '#264673', 2);
    const cOchre = getPbrMaterial('container_rib', '#be8126', 2);
    const cGreen = getPbrMaterial('container_rib', '#2b5740', 2);
    addBox(-14, 1.55, -11, 8.2, 3.1, 3.0, cRed);
    addBox(-14, 4.65, -11, 8.2, 3.1, 3.0, cBlue);
    addBox( 14, 1.55, -11, 3.0, 3.1, 8.2, cBlue);
    addBox( 15, 1.55,  11, 8.2, 3.1, 3.0, cGreen);
    addBox( 15, 4.65,  11, 8.2, 3.1, 3.0, cRed);
    addBox(  0, 1.55, -29, 8.8, 3.1, 3.0, cOchre);
    addBox(-33, 1.55,  -2, 3.0, 3.1, 8.2, cGreen);
    addBox( 33, 1.55,  -2, 3.0, 3.1, 8.2, cOchre);

    // Props detallados: palés con cajas, dumpsters, bobinas de cable, llantas, bidones con fuego y objetos tirados!
    addPalletWithBoxes(worldGroup, physics, -7.2, -14.8, 0.25);
    addPalletWithBoxes(worldGroup, physics, 10.5,   6.2, -0.4);
    addPalletWithBoxes(worldGroup, physics, -19.5,  1.8, 0.8);
    addDumpster(worldGroup, physics, -16.5, -23.5, Math.PI * 0.5);
    addDumpster(worldGroup, physics,  16.5,  22.0, -Math.PI * 0.5);
    addCableSpool(worldGroup, physics,  21.5,  -4.5);
    addCableSpool(worldGroup, physics, -11.5,  16.5);
    addTireStack(worldGroup, -10.8, -8.8, 4);
    addTireStack(worldGroup,  12.2, 14.5, 3);
    addBurnBarrel(worldGroup, physics, -6.5, 17.5);
    addBurnBarrel(worldGroup, physics,  8.5, -22.5);

    const jerseyMat = getPbrMaterial('concrete_slab', '#9ba3ad', 1);
    [[-8.0, -7.8], [8.0, -7.8], [-8.0, 14.0], [8.0, 14.0]].forEach(([jx, jz]) => addBox(jx, 0.55, jz, 3.4, 1.1, 0.78, jerseyMat));
    addSandbagNest(worldGroup, physics,  8.5,  3.5, 3.8, Math.PI * 0.5);
    addSandbagNest(worldGroup, physics, -8.5, -3.5, 3.8, Math.PI * 0.5);

    // Muchos objetos tirados (cajas físicas, conos pateables, bidones volcados, escombros y tablas)
    addScatteredDebris(worldGroup, physics, [
      [-4.8, 6.2, 'cone'], [4.8, 6.2, 'cone'], [-4.8, -6.2, 'cone'], [4.8, -6.2, 'cone'],
      [-8.5, 11.2, 'box'], [7.4, 9.8, 'box'], [-11.2, -6.5, 'box'], [12.5, -14.2, 'box'],
      [-6.2, -11.5, 'drum_fallen'], [14.8, 4.5, 'drum_fallen'], [-20.5, 13.5, 'drum_fallen'],
      [-3.5, 14.5, 'rubble'], [11.5, -7.5, 'rubble'], [-15.2, -16.5, 'rubble'], [19.0, 15.5, 'rubble'],
      [-2.2, -9.8, 'plank'], [6.4, 15.2, 'plank'], [-17.5, 12.2, 'plank']
    ], 'port');

    addPortVisualStory(worldGroup);

    [[-7.2, -18, true], [7.2, -18, false], [-7.2, 20, false], [7.2, 20, true], [-20, -7.2, false], [20, 7.2, false]].forEach(([lx, lz, wl]) => addLampPost(worldGroup, lx, lz, wl));

  } else if (mapId === 'hospital') {
    scene.background = new THREE.Color('#8ba3b8');
    scene.fog = new THREE.FogExp2('#9eb1c2', 0.0050);
    worldGroup.add(createSkyDome('#385c80', '#7798b5', '#cfc4b8'));
    addDistantHorizon(worldGroup, 'hospital');

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), getPbrMaterial('hospital_tile', '#d2dce4', 24));
    floor.rotation.x = -Math.PI * 0.5; floor.receiveShadow = true;
    worldGroup.add(floor);

    // Rastros de sangre y charcos en las baldosas del hospital
    [[-4.5, 8.5, 'blood', 2.4, 1.9], [6.2, -9.2, 'blood', 2.8, 2.0], [-14, 2, 'blood', 2.5, 2.1], [12, 11, 'puddle', 3.0, 2.2], [0, -18, 'blood', 2.6, 2.0]].forEach(([x, z, k, sx, sz], i) => {
      addGroundDecal(worldGroup, k, x, z, sx, sz, i * 0.9);
    });

    addPerimeterSecurityWall(worldGroup, physics, 42, 42, 4.6);

    const hWall = getPbrMaterial('hospital_wall', '#dce4ec', 2);
    const pillarMat = getPbrMaterial('concrete_slab', '#b8c4cf', 2);
    const roofMat = getPbrMaterial('concrete_slab', '#94a3b8', 4);

    addEnterableBuilding(worldGroup, physics, -22, -20, 15, 12, 4.4, hWall, roofMat, 'east', 'URGENCIAS');
    addEnterableBuilding(worldGroup, physics,  22, -20, 15, 12, 4.4, hWall, roofMat, 'west', 'QUIROFANO');
    addEnterableBuilding(worldGroup, physics, -22,  20, 15, 12, 4.4, hWall, roofMat, 'east', 'UCI');
    addEnterableBuilding(worldGroup, physics,  22,  20, 15, 12, 4.4, hWall, roofMat, 'west', 'FARMACIA');

    addTruck(worldGroup, physics, 0, -28, '#e2e8f0', Math.PI * 0.5);
    [[-8, -8], [8, -8], [-8, 8], [8, 8]].forEach(([px, pz]) => addBox(px, 2.6, pz, 1.2, 5.2, 1.2, pillarMat));

    const deskMat = getPbrMaterial('wood_walnut', '#7d5434', 1);
    const bedMat = new THREE.MeshStandardMaterial({ color: '#e2f1f8', roughness: 0.5 });
    const frameMat = getPbrMaterial('m9_steel', '#94a3b8');
    addBox(0, 0.55, -14, 5.5, 1.1, 1.2, deskMat);
    // Monitores encendidos en recepción
    const mon = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.08), new THREE.MeshStandardMaterial({ color: '#0f172a', emissive: '#22c55e', emissiveIntensity: 0.7 }));
    mon.position.set(-1.1, 1.32, -14); worldGroup.add(mon);
    const mon2 = mon.clone(); mon2.position.set(1.2, 1.32, -14); worldGroup.add(mon2);

    const emBeaconMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const em1 = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), emBeaconMat); em1.position.set(-12, 4.1, -12);
    const em2 = em1.clone(); em2.position.set(12, 4.1, 12);
    worldGroup.add(em1, em2);

    addSandbagNest(worldGroup, physics, -8.5, 0, 4.2, Math.PI * 0.5);
    addSandbagNest(worldGroup, physics,  8.5, 0, 4.2, Math.PI * 0.5);

    // Carros médicos, portasueros, contenedores biohazard, camillas y cajas tiradas
    [[-11, -11, 0.4], [11, -11, -0.6], [-11, 11, 1.2], [11, 11, -1.4], [-4, 14, 0.2]].forEach(([mx, mz, ry]) => addMedicalCartAndIV(worldGroup, mx, mz, ry));
    [[-22, -22], [-22, -18], [22, -22], [22, -18], [-22, 18], [22, 18], [6.5, 15.5], [-6.5, -17.5]].forEach(([bx, bz]) => {
      addBox(bx, 0.42, bz, 2.2, 0.45, 1.0, frameMat);
      const matt = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.92), bedMat);
      matt.position.set(bx, 0.72, bz); worldGroup.add(matt);
    });
    addDumpster(worldGroup, physics, -14, -34, 0);
    addScatteredDebris(worldGroup, physics, [
      [-5.5, 5.5, 'cone'], [5.5, 5.5, 'cone'], [-9.5, -4.5, 'box'], [9.5, 4.5, 'box'],
      [3.5, 11.5, 'box'], [-12.5, 6.5, 'rubble'], [13.2, -5.5, 'rubble'], [-2.5, -21, 'rubble'],
      [7.5, -18, 'drum_fallen'], [-8.5, 16, 'box']
    ], 'hospital');

  } else if (mapId === 'forest') {
    scene.background = new THREE.Color('#6f94b0');
    scene.fog = new THREE.FogExp2('#889fae', 0.0062);
    worldGroup.add(createSkyDome('#244c78', '#6891b3', '#cfb799', '#ffdca2'));
    addDistantHorizon(worldGroup, 'forest');

    const grass = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), getPbrMaterial('grass_ground', '#3c5930', 22));
    grass.rotation.x = -Math.PI * 0.5; grass.receiveShadow = true;
    worldGroup.add(grass);

    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 86), getPbrMaterial('sandbag', '#735c42', 8));
    dirt.rotation.x = -Math.PI * 0.5; dirt.position.y = 0.02; dirt.receiveShadow = true;
    worldGroup.add(dirt);

    [[-5, 9, 'puddle', 3.2, 2.2], [7, -11, 'puddle', 3.8, 2.4], [-11, -15, 'blood', 2.2, 1.8]].forEach(([x, z, k, sx, sz], i) => {
      addGroundDecal(worldGroup, k, x, z, sx, sz, i * 0.8);
    });

    addPerimeterSecurityWall(worldGroup, physics, 46, 46, 3.6);

    const bunkerMat = getPbrMaterial('wall_weathered', '#737a82', 3);
    const cabinMat = getPbrMaterial('wood_crate', '#7c4d2b', 2);
    const tentMat = getPbrMaterial('od_green', '#3f5932', 2);

    addEnterableBuilding(worldGroup, physics,   0, -22, 15, 11, 3.8, bunkerMat, bunkerMat, 'south', 'BUNKER 01');
    addEnterableBuilding(worldGroup, physics, -22, -12, 11,  9, 3.6, cabinMat,  cabinMat,  'east',  'CABANA');
    addEnterableBuilding(worldGroup, physics,  22, -12, 10,  8, 3.2, tentMat,   tentMat,   'west',  'MANDO');
    addEnterableBuilding(worldGroup, physics, -20,  18, 10,  8, 3.2, tentMat,   tentMat,   'east',  'BOTIQUIN');

    // Antena y plato de radar militar sobre el búnker principal
    const antMat = getPbrMaterial('gunmetal', '#475569');
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 5.2, 8), antMat);
    mast.position.set(4.5, 6.6, -22); worldGroup.add(mast);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.3, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), getPbrMaterial('concrete_slab', '#cbd5e1'));
    dish.position.set(-4.2, 5.0, -22); dish.rotation.x = 0.7; worldGroup.add(dish);

    const towerX = 20, towerZ = 16;
    [[-2, -2], [2, -2], [-2, 2], [2, 2]].forEach(([ox, oz]) => addBox(towerX + ox, 2.6, towerZ + oz, 0.35, 5.2, 0.35, cabinMat));
    addBox(towerX, 3.4, towerZ, 4.8, 0.35, 4.8, cabinMat);
    const tRoof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 2.0, 4), tentMat);
    tRoof.position.set(towerX, 6.2, towerZ); tRoof.rotation.y = Math.PI * 0.25; worldGroup.add(tRoof);

    addTruck(worldGroup, physics, 10, 22, '#3f5932', -Math.PI * 0.5);
    addSandbagNest(worldGroup, physics, -10,  4, 4.4, 0);
    addSandbagNest(worldGroup, physics,  10,  4, 4.4, 0);
    addSandbagNest(worldGroup, physics,  -6, 16, 4.4, 0);
    addSandbagNest(worldGroup, physics,   6, 16, 4.4, 0);

    // Bidones de fuego con luz cálida, troncos caídos, arbustos, palés de munición y suministros tirados!
    addBurnBarrel(worldGroup, physics, -5.8, -14.5);
    addBurnBarrel(worldGroup, physics,  6.2,  11.5);
    addFallenLogAndBush(worldGroup, physics, -14,  2, 0.35);
    addFallenLogAndBush(worldGroup, physics,  14, -4, -0.5);
    addFallenLogAndBush(worldGroup, physics,  -9, 26, 0.2);
    addPalletWithBoxes(worldGroup, physics, -3.5, -18, 0.15);
    addPalletWithBoxes(worldGroup, physics,  3.5, -18, -0.2);
    addPalletWithBoxes(worldGroup, physics, 14.5,  14, 0.6);
    addTireStack(worldGroup, 15.2, 18.5, 3);
    addScatteredDebris(worldGroup, physics, [
      [-7.5, -6.5, 'box'], [8.2, -7.2, 'box'], [-12, 10, 'rubble'], [12, 9, 'rubble'],
      [-4, 13, 'plank'], [5, -10, 'plank'], [-15, -17, 'drum_fallen'], [15, -18, 'box']
    ], 'forest');

    const rockMat = getPbrMaterial('concrete_slab', '#6e7378', 2);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const r = 27 + (i % 3) * 6.5;
      const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
      if (Math.abs(tx) < 6) continue;
      addPineTree(worldGroup, physics, tx, tz, 0.95 + (i % 3) * 0.24);
    }
    [[-12, -2], [14, -3], [-14, 11], [13, 12]].forEach(([rx, rz]) => {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), rockMat);
      rock.position.set(rx, 0.78, rz); rock.scale.set(1.3, 0.75, 1.1);
      rock.castShadow = true; rock.receiveShadow = true;
      worldGroup.add(rock);
      physics.addStaticBox(rx, 0.78, rz, 1.3, 0.85, 1.2);
    });

  } else {
    // CAMPO DE TIRO TÁCTICO DETALLADO
    scene.background = new THREE.Color('#80a8cc');
    scene.fog = new THREE.FogExp2('#9db8cf', 0.0034);
    worldGroup.add(createSkyDome('#255c96', '#6fa0cf', '#dfd0ba', '#ffe3ad'));
    addDistantHorizon(worldGroup, 'forest');

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), getPbrMaterial('concrete_slab', '#848d96', 24));
    floor.rotation.x = -Math.PI * 0.5; floor.receiveShadow = true;
    worldGroup.add(floor);

    const rangeSoil = new THREE.Mesh(new THREE.PlaneGeometry(48, 54), getPbrMaterial('sandbag', '#8a785e', 10));
    rangeSoil.rotation.x = -Math.PI * 0.5; rangeSoil.position.set(0, 0.02, -30); rangeSoil.receiveShadow = true;
    worldGroup.add(rangeSoil);

    addPerimeterSecurityWall(worldGroup, physics, 46, 52, 4.4);

    const wallMat = getPbrMaterial('wall_weathered', '#76808c', 4);
    const brickMat = getPbrMaterial('brick_wall', '#8f523b', 3);
    const woodMat = getPbrMaterial('wood_crate', '#9b7245', 1);
    const roofMat = getPbrMaterial('container_rib', '#334155', 3);

    addEnterableBuilding(worldGroup, physics, -22, 18, 14, 10, 4.0, brickMat, roofMat, 'north', 'ARMERIA');
    addEnterableBuilding(worldGroup, physics,  22, 18, 14, 10, 4.0, wallMat,  roofMat, 'north', 'DEPOSITO');

    for (let bx = -12; bx <= 12; bx += 6) {
      if (bx === 0) continue;
      addBox(bx, 1.3, -6.5, 0.25, 2.6, 2.6, woodMat);
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(26, 0.28, 3.8), roofMat);
    canopy.position.set(0, 2.9, -6.5); canopy.castShadow = true;
    worldGroup.add(canopy);

    addPalletWithBoxes(worldGroup, physics, -14.5, 5.5, 0.2);
    addPalletWithBoxes(worldGroup, physics,  14.5, 5.5, -0.3);
    addTireStack(worldGroup, -15, -14, 4);
    addTireStack(worldGroup,  15, -14, 4);
    addTireStack(worldGroup, -15, -26, 4);
    addTireStack(worldGroup,  15, -26, 4);
    addDumpster(worldGroup, physics, 30, 6, Math.PI * 0.5);
    addLampPost(worldGroup, -16, -5, true);
    addLampPost(worldGroup,  16, -5, true);
    addScatteredDebris(worldGroup, physics, [
      [-13, -7.5, 'cone'], [13, -7.5, 'cone'], [-8, 8.5, 'box'], [8, 8.5, 'box'],
      [-5, -10, 'rubble'], [6, -11, 'rubble'], [11, 12, 'plank']
    ], 'range');

    [[-18, -14, '15m'], [-18, -26, '30m'], [-18, -38, '45m'], [-18, -50, '60m']].forEach(([sx, sz, lbl]) => {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.16), makeSignMaterial(lbl));
      sign.position.set(sx, 1.8, sz); worldGroup.add(sign);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 8), wallMat);
      post.position.set(sx, 0.9, sz); worldGroup.add(post);
      addSandbagNest(worldGroup, physics, 0, sz - 1.5, 24, 0);
    });

    const tgtMat = makeTargetMaterial();
    const targetSpots = [
      [-8, -14], [0, -14], [8, -14],
      [-10, -26], [-3.5, -26], [3.5, -26], [10, -26],
      [-7, -38], [0, -38], [7, -38],
      [-5, -50], [5, -50]
    ];
    for (const [tx, tz] of targetSpots) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.75, 0.24), tgtMat);
      m.userData.noMerge = true; m.castShadow = true;
      worldGroup.add(m);
      const item = physics.addDynamicBox(m, tx, 1.0, tz, 0.52, 0.88, 0.12, 18, { kind: 'target', mesh: m });
      barrels.push(item);
    }
  }

  // Barriles explosivos
  const barrelMat = getPbrMaterial('hazard_barrel', '#dc2626', 1);
  [[-9, -9], [9, -9], [-11, 10], [11, 10], [0, -16]].forEach(([bx, bz]) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.25, 12), barrelMat);
    m.userData.noMerge = true; m.castShadow = true; m.receiveShadow = true;
    worldGroup.add(m);
    const ent = { kind: 'barrel', hp: 40, mesh: m, exploded: false };
    ent.phys = physics.addDynamicBox(m, bx, 0.7, bz, 0.45, 0.62, 0.45, 30, ent);
    barrels.push(ent);
  });

  mergeStaticEnvironmentMeshes(worldGroup);
  return barrels;
}

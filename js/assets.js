import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { WEAPON_DB, SWAT_SKINS, getWeapon3PStance } from './config.js?v=47';
import { getPbrMaterial, makeZombieFaceMaterial } from './textures.js?v=47';

let _contactShadowGeo = null;
let _contactShadowMat = null;
function createContactShadow(radius = 0.56) {
  if (!_contactShadowGeo) {
    _contactShadowGeo = new THREE.PlaneGeometry(1, 1);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(8,10,14,0.52)');
    g.addColorStop(0.6, 'rgba(8,10,14,0.22)');
    g.addColorStop(1.0, 'rgba(8,10,14,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    _contactShadowMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  }
  const m = new THREE.Mesh(_contactShadowGeo, _contactShadowMat);
  m.rotation.x = -Math.PI * 0.5;
  m.scale.set(radius * 2, radius * 2, 1);
  m.position.y = 0.032;
  return m;
}

const loader = new FBXLoader();
const weaponProtos = new Map();
const processedWeaponGeos = new WeakMap();
let swatProto = null;

// Volumen adicional de equipo táctico: placa, portacargadores, radio,
// hombreras y rodilleras. Son piezas ligeras montadas en huesos, de modo que
// hacen visible la silueta del operador sin añadir un segundo personaje.
function addOperatorGearDetails(root, bones, skinCfg) {
  const polymer = new THREE.MeshStandardMaterial({ color: skinCfg.vestHex, roughness: 0.62, metalness: 0.12 });
  const dark = new THREE.MeshStandardMaterial({ color: skinCfg.metalHex, roughness: 0.38, metalness: 0.58 });
  const accent = new THREE.MeshStandardMaterial({ color: skinCfg.badge, emissive: skinCfg.badge, emissiveIntensity: 0.22, roughness: 0.42 });
  const addBox = (parent, size, pos, mat, rot = null) => {
    if (!parent) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    m.receiveShadow = true;
    parent.add(m);
  };
  const addPad = (parent, pos, scale, mat) => {
    if (!parent) return;
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scale[0], scale[1], scale[2]);
    m.receiveShadow = true;
    parent.add(m);
  };
  const spine = bones.Spine1 || bones.Spine;
  addBox(spine, [0.24, 0.30, 0.045], [0, 0.015, -0.205], polymer, [0.05, 0, 0]);
  addBox(spine, [0.072, 0.16, 0.055], [-0.105, -0.025, -0.235], dark, [0, 0.05, -0.04]);
  addBox(spine, [0.072, 0.16, 0.055], [ 0.105, -0.025, -0.235], dark, [0, -0.05, 0.04]);
  addBox(spine, [0.025, 0.16, 0.025], [0, 0.025, -0.238], accent);
  addBox(spine, [0.035, 0.19, 0.035], [0.17, 0.12, -0.13], dark, [0.15, 0.1, 0]);
  addPad(bones.LeftArm, [0, 0.02, -0.005], [0.105, 0.075, 0.07], polymer);
  addPad(bones.RightArm, [0, 0.02, -0.005], [0.105, 0.075, 0.07], polymer);
  addPad(bones.LeftLeg, [0, 0.02, -0.025], [0.078, 0.055, 0.045], dark);
  addPad(bones.RightLeg, [0, 0.02, -0.025], [0.078, 0.055, 0.045], dark);
  root.userData.operatorGear = true;
}

const _qTmp = new THREE.Quaternion();
const _qTmp2 = new THREE.Quaternion();
const _eTmp = new THREE.Euler(0, 0, 0, 'XYZ');
const _vS = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vW = new THREE.Vector3();
const _vT = new THREE.Vector3();
const _vP = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPerp = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vDes = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vPosLerp = new THREE.Vector3();
const _qIdle = new THREE.Quaternion();
const _qAim  = new THREE.Quaternion();

// ===== SUBDIVISIÓN LOOP CON PRESERVACIÓN DE ARISTAS + AUTO-SMOOTH 42° (4x POLÍGONOS REALISTAS EN ARMAS!) =====
function subdivideWeaponGeometry(srcGeo, creaseDeg = 42) {
  if (!srcGeo || !srcGeo.attributes?.position) return srcGeo;
  const geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const vCount = pos.count;
  const triCount = Math.floor(vCount / 3);
  // Las armas grandes ya traen suficiente densidad; subdividirlas durante el
  // boot dispara el coste de CPU y deja al jugador atrapado en el loader.
  // Las piezas pequeñas sí reciben el pase high-poly completo.
  if (triCount <= 0 || triCount > 900) {
    return autoSmoothNormals(geo, creaseDeg);
  }

  const keyMap = new Map();
  const v2u = new Int32Array(vCount);
  const uPos = [];
  for (let i = 0; i < vCount; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
    let uid = keyMap.get(k);
    if (uid === undefined) {
      uid = uPos.length / 3;
      keyMap.set(k, uid);
      uPos.push(x, y, z);
    }
    v2u[i] = uid;
  }
  const uCount = uPos.length / 3;

  const fnX = new Float32Array(triCount);
  const fnY = new Float32Array(triCount);
  const fnZ = new Float32Array(triCount);
  const edgeMap = new Map();

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const a = v2u[i0], b = v2u[i0 + 1], c = v2u[i0 + 2];
    const ax = uPos[a * 3], ay = uPos[a * 3 + 1], az = uPos[a * 3 + 2];
    const bx = uPos[b * 3], by = uPos[b * 3 + 1], bz = uPos[b * 3 + 2];
    const cx = uPos[c * 3], cy = uPos[c * 3 + 1], cz = uPos[c * 3 + 2];
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const ln = Math.hypot(nx, ny, nz);
    if (ln > 1e-8) { nx /= ln; ny /= ln; nz /= ln; } else { nx = 0; ny = 1; nz = 0; }
    fnX[t] = nx; fnY[t] = ny; fnZ[t] = nz;

    const pairs = [[a, b, c], [b, c, a], [c, a, b]];
    for (let k = 0; k < 3; k++) {
      const p0 = pairs[k][0], p1 = pairs[k][1], opp = pairs[k][2];
      const lo = p0 < p1 ? p0 : p1, hi = p0 < p1 ? p1 : p0;
      const ek = lo * 100000 + hi;
      let ed = edgeMap.get(ek);
      if (!ed) {
        ed = { a: lo, b: hi, f0: t, opp0: opp, f1: -1, opp1: -1, count: 1, smooth: false, mx: 0, my: 0, mz: 0 };
        edgeMap.set(ek, ed);
      } else if (ed.count === 1) {
        ed.f1 = t; ed.opp1 = opp; ed.count = 2;
      } else {
        ed.count++;
      }
    }
  }

  const cosThr = Math.cos((creaseDeg * Math.PI) / 180);
  const smoothNbrs = Array.from({ length: uCount }, () => []);
  const creaseNbrs = Array.from({ length: uCount }, () => []);

  for (const ed of edgeMap.values()) {
    const ax = uPos[ed.a * 3], ay = uPos[ed.a * 3 + 1], az = uPos[ed.a * 3 + 2];
    const bx = uPos[ed.b * 3], by = uPos[ed.b * 3 + 1], bz = uPos[ed.b * 3 + 2];
    if (ed.count === 2) {
      const dot = fnX[ed.f0] * fnX[ed.f1] + fnY[ed.f0] * fnY[ed.f1] + fnZ[ed.f0] * fnZ[ed.f1];
      ed.smooth = dot >= cosThr;
    }
    if (ed.smooth) {
      const o0 = ed.opp0 * 3, o1 = ed.opp1 * 3;
      ed.mx = 0.41 * (ax + bx) + 0.09 * (uPos[o0] + uPos[o1]);
      ed.my = 0.41 * (ay + by) + 0.09 * (uPos[o0 + 1] + uPos[o1 + 1]);
      ed.mz = 0.41 * (az + bz) + 0.09 * (uPos[o0 + 2] + uPos[o1 + 2]);
      smoothNbrs[ed.a].push(ed.b);
      smoothNbrs[ed.b].push(ed.a);
    } else {
      ed.mx = 0.5 * (ax + bx);
      ed.my = 0.5 * (ay + by);
      ed.mz = 0.5 * (az + bz);
      creaseNbrs[ed.a].push(ed.b);
      creaseNbrs[ed.b].push(ed.a);
    }
  }

  const newUPos = new Float32Array(uPos);
  for (let u = 0; u < uCount; u++) {
    const cr = creaseNbrs[u];
    const sm = smoothNbrs[u];
    const px = uPos[u * 3], py = uPos[u * 3 + 1], pz = uPos[u * 3 + 2];
    if (cr.length === 0 && sm.length >= 3) {
      const n = sm.length;
      const beta = (n === 3 ? 0.14 : 0.28 / n);
      let sx = 0, sy = 0, sz = 0;
      for (let k = 0; k < n; k++) {
        const nb = sm[k] * 3;
        sx += uPos[nb]; sy += uPos[nb + 1]; sz += uPos[nb + 2];
      }
      const w0 = 1 - n * beta;
      newUPos[u * 3]     = w0 * px + beta * sx;
      newUPos[u * 3 + 1] = w0 * py + beta * sy;
      newUPos[u * 3 + 2] = w0 * pz + beta * sz;
    } else if (cr.length === 2) {
      const c0 = cr[0] * 3, c1 = cr[1] * 3;
      const v1x = uPos[c0] - px, v1y = uPos[c0 + 1] - py, v1z = uPos[c0 + 2] - pz;
      const v2x = uPos[c1] - px, v2y = uPos[c1 + 1] - py, v2z = uPos[c1 + 2] - pz;
      const l1 = Math.hypot(v1x, v1y, v1z), l2 = Math.hypot(v2x, v2y, v2z);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const cosAng = (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2);
        if (cosAng < -0.58) {
          newUPos[u * 3]     = 0.80 * px + 0.10 * (uPos[c0] + uPos[c1]);
          newUPos[u * 3 + 1] = 0.80 * py + 0.10 * (uPos[c0 + 1] + uPos[c1 + 1]);
          newUPos[u * 3 + 2] = 0.80 * pz + 0.10 * (uPos[c0 + 2] + uPos[c1 + 2]);
        }
      }
    }
  }

  const outVerts = triCount * 12;
  const outPos = new Float32Array(outVerts * 3);
  const outUv  = uv ? new Float32Array(outVerts * 2) : null;

  const getEdge = (uA, uB) => edgeMap.get((uA < uB ? uA : uB) * 100000 + (uA < uB ? uB : uA));
  let wp = 0, wu = 0;
  const emitV = (x, y, z, uCoord, vCoord) => {
    outPos[wp++] = x; outPos[wp++] = y; outPos[wp++] = z;
    if (outUv) { outUv[wu++] = uCoord; outUv[wu++] = vCoord; }
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
    const a = v2u[i0], b = v2u[i1], c = v2u[i2];
    const ax = newUPos[a * 3], ay = newUPos[a * 3 + 1], az = newUPos[a * 3 + 2];
    const bx = newUPos[b * 3], by = newUPos[b * 3 + 1], bz = newUPos[b * 3 + 2];
    const cx = newUPos[c * 3], cy = newUPos[c * 3 + 1], cz = newUPos[c * 3 + 2];
    const e01 = getEdge(a, b), e12 = getEdge(b, c), e20 = getEdge(c, a);

    const u0 = uv ? uv.getX(i0) : 0, v0 = uv ? uv.getY(i0) : 0;
    const u1 = uv ? uv.getX(i1) : 0, v1 = uv ? uv.getY(i1) : 0;
    const u2 = uv ? uv.getX(i2) : 0, v2 = uv ? uv.getY(i2) : 0;
    const u01 = 0.5 * (u0 + u1), v01 = 0.5 * (v0 + v1);
    const u12 = 0.5 * (u1 + u2), v12 = 0.5 * (v1 + v2);
    const u20 = 0.5 * (u2 + u0), v20 = 0.5 * (v2 + v0);

    emitV(ax, ay, az, u0, v0);             emitV(e01.mx, e01.my, e01.mz, u01, v01); emitV(e20.mx, e20.my, e20.mz, u20, v20);
    emitV(e01.mx, e01.my, e01.mz, u01, v01); emitV(bx, by, bz, u1, v1);             emitV(e12.mx, e12.my, e12.mz, u12, v12);
    emitV(e20.mx, e20.my, e20.mz, u20, v20); emitV(e12.mx, e12.my, e12.mz, u12, v12); emitV(cx, cy, cz, u2, v2);
    emitV(e01.mx, e01.my, e01.mz, u01, v01); emitV(e12.mx, e12.my, e12.mz, u12, v12); emitV(e20.mx, e20.my, e20.mz, u20, v20);
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (outUv) outGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (geo.groups && geo.groups.length > 0) {
    for (const gr of geo.groups) {
      outGeo.addGroup(gr.start * 4, gr.count * 4, gr.materialIndex);
    }
  }
  return autoSmoothNormals(outGeo, creaseDeg);
}

function autoSmoothNormals(geo, creaseDeg = 42) {
  const pos = geo.attributes.position;
  const vCount = pos.count;
  const triCount = Math.floor(vCount / 3);
  const cosThr = Math.cos((creaseDeg * Math.PI) / 180);

  const fnX = new Float32Array(triCount);
  const fnY = new Float32Array(triCount);
  const fnZ = new Float32Array(triCount);
  const vKeyToTris = new Map();
  const vKeys = new Array(vCount);

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
    const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
    const bx = pos.getX(i1), by = pos.getY(i1), bz = pos.getZ(i1);
    const cx = pos.getX(i2), cy = pos.getY(i2), cz = pos.getZ(i2);
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const ln = Math.hypot(nx, ny, nz);
    if (ln > 1e-8) { nx /= ln; ny /= ln; nz /= ln; } else { nx = 0; ny = 1; nz = 0; }
    fnX[t] = nx; fnY[t] = ny; fnZ[t] = nz;

    for (let k = 0; k < 3; k++) {
      const vi = i0 + k;
      const vk = `${Math.round(pos.getX(vi) * 1500)},${Math.round(pos.getY(vi) * 1500)},${Math.round(pos.getZ(vi) * 1500)}`;
      vKeys[vi] = vk;
      let arr = vKeyToTris.get(vk);
      if (!arr) { arr = []; vKeyToTris.set(vk, arr); }
      arr.push(t);
    }
  }

  const norms = new Float32Array(vCount * 3);
  for (let t = 0; t < triCount; t++) {
    const tnx = fnX[t], tny = fnY[t], tnz = fnZ[t];
    for (let k = 0; k < 3; k++) {
      const vi = t * 3 + k;
      const list = vKeyToTris.get(vKeys[vi]);
      let sx = 0, sy = 0, sz = 0;
      for (let j = 0; j < list.length; j++) {
        const ot = list[j];
        if (tnx * fnX[ot] + tny * fnY[ot] + tnz * fnZ[ot] >= cosThr) {
          sx += fnX[ot]; sy += fnY[ot]; sz += fnZ[ot];
        }
      }
      const ln = Math.hypot(sx, sy, sz) || 1;
      norms[vi * 3] = sx / ln; norms[vi * 3 + 1] = sy / ln; norms[vi * 3 + 2] = sz / ln;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function applyWeaponPbr(mesh, matList) {
  if (!mesh.isMesh) return;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const makeMat = (idx) => {
    const entry = matList[idx % matList.length] || ['#383d45', 'gunmetal_dark'];
    const p = entry[1];
    const rep = p === 'scope_glass' ? 1
              : (p.startsWith('wood') || p === 'm9_steel' || p === 'brass') ? 3
              : (p === 'polymer_blk' || p === 'tan_poly' || p === 'od_green') ? 4.5
              : 3.5;
    return getPbrMaterial(p, entry[0], rep);
  };
  if (Array.isArray(mesh.material)) {
    mesh.material = mesh.material.map((_, i) => makeMat(i));
  } else {
    mesh.material = makeMat(0);
  }
}

export function buildMuzzleFlashMesh(scale = 1.0) {
  const g = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({
    color: '#fffbeb', transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#ff9d2e', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  for (let i = 0; i < 3; i++) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.16 * scale, 0.045 * scale), flameMat);
    plane.rotation.z = (i * Math.PI) / 3;
    g.add(plane);
  }
  const cone1 = new THREE.Mesh(new THREE.ConeGeometry(0.048 * scale, 0.24 * scale, 6, 1, true), flameMat);
  cone1.rotation.x = -Math.PI * 0.5;
  cone1.position.z = -0.11 * scale;
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.036 * scale, 8, 8), coreMat);
  core.scale.set(1, 1, 1.8);
  core.position.z = -0.02 * scale;
  g.add(cone1, core);
  g.visible = false;
  return g;
}

// =========================================================================
// SEPARACIÓN AUTOMÁTICA DE LAS 10 PIEZAS DEL SWAT (UNIFORME, CHALECO, MOCHILA, BOTAS, GUANTES, CASCO, BALACLAVA, AURICULARES, NVG, LENTES)
// =========================================================================
// Categorías: 0:uniform, 1:vest, 2:backpack, 3:boots, 4:gloves, 5:helmet, 6:balaclava, 7:headset, 8:metal_nvg, 9:nvg_lens
function splitSwatGeometryIntoGearGroups(skinnedMesh) {
  const src = skinnedMesh.geometry;
  if (!src || src.userData?.gearSplitDone) return;

  const geo = src.index ? src.toNonIndexed() : src;
  const pos = geo.attributes.position;
  const vCount = pos.count;
  const triCount = Math.floor(vCount / 3);
  if (triCount <= 0) return;

  // Mapear cada triángulo a su material original del FBX (0=Body, 1=HeadGear, 2=Eyelashes)
  const triOrigMat = new Uint8Array(triCount);
  for (const gr of (geo.groups || [])) {
    const t0 = Math.floor(gr.start / 3);
    const t1 = Math.min(triCount, Math.floor((gr.start + gr.count) / 3));
    const mi = gr.materialIndex || 0;
    for (let t = t0; t < t1; t++) triOrigMat[t] = mi;
  }

  // Union-Find por vértices 3D cuantizados (conecta islas físicas de cada prenda/accesorio en ~15ms!)
  const keyToId = new Map();
  const vIds = new Int32Array(vCount);
  let uniqueN = 0;
  for (let i = 0; i < vCount; i++) {
    const k = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    let id = keyToId.get(k);
    if (id === undefined) { id = uniqueN++; keyToId.set(k, id); }
    vIds[i] = id;
  }

  const parent = new Int32Array(uniqueN);
  for (let i = 0; i < uniqueN; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const unite = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const a = vIds[i0], b = vIds[i0 + 1], c = vIds[i0 + 2];
    unite(a, b); unite(a, c);
  }

  // Calcular bounding box de cada isla conectada + material original
  const compStats = new Map();
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const mid = triOrigMat[t];
    const root = find(vIds[i0]);
    const ck = mid * 1000000 + root;
    let st = compStats.get(ck);
    if (!st) {
      st = { mid, minX: 9e9, maxX: -9e9, minY: 9e9, maxY: -9e9, minZ: 9e9, maxZ: -9e9 };
      compStats.set(ck, st);
    }
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(i0 + k), y = pos.getY(i0 + k), z = pos.getZ(i0 + k);
      if (x < st.minX) st.minX = x; if (x > st.maxX) st.maxX = x;
      if (y < st.minY) st.minY = y; if (y > st.maxY) st.maxY = y;
      if (z < st.minZ) st.minZ = z; if (z > st.maxZ) st.maxZ = z;
    }
  }

  // Clasificar cada isla 3D en 12 categorías exactas (incluyendo ROSTRO PIEL, OJOS, CABEZA, CASCO y NVG separados!):
  // 0:uniform, 1:vest, 2:backpack, 3:boots, 4:gloves,
  // 5:head_base (cuello/cabeza), 6:face_skin (rostro piel!), 7:eyeballs (ojos!),
  // 8:helmet (casco + ComTac + micro), 9:nvg_body (montura y tubos NVG), 10:nvg_lens (lentes NVG), 11:body_metal (hebillas)
  const compCat = new Map();
  for (const [ck, st] of compStats.entries()) {
    const cx = (st.minX + st.maxX) * 0.5;
    const sx = st.maxX - st.minX;
    const sy = st.maxY - st.minY;
    const sz = st.maxZ - st.minZ;
    const maxDim = Math.max(sx, sy, sz);
    let cat = 0;

    if (st.mid === 2) {
      cat = -1; // pestañas invisibles -> descartar
    } else if (st.mid === 1) {
      if (st.maxY < -0.265 && sx < 0.08) cat = 10;                                                          // 4 lentes NVG
      else if (st.minZ < 1.95 && st.maxZ > 2.20 && st.maxY > 0.05) cat = 5;                                 // cabeza y cuello completos!
      else if (sx > 0.14 && sx < 0.20 && st.minY > -0.20 && st.maxY < -0.08 && st.minZ > 2.00 && st.maxZ < 2.20) cat = 6; // ROSTRO PIEL!
      else if (sx > 0.03 && sx < 0.055 && sy < 0.04 && st.minY > -0.165 && st.maxY < -0.115 && st.minZ > 2.085 && st.maxZ < 2.145) cat = 7; // OJOS!
      else if (maxDim < 0.035) cat = -1;                                                                    // micro-tornillos invisibles
      else if (st.minY < -0.195 && st.maxY < -0.08 && st.minZ > 2.06) cat = 9;                              // cuerpo y montura NVG (polímero)!
      else if (sx > 0.20 && st.maxZ > 2.24) cat = 8;                                                        // funda superior de tela táctica del casco!
      else cat = 12;                                                                                        // partes de polímero del casco (rieles ARC, ComTac, micro, broches)!
    } else {
      if (Math.abs(cx) > 0.72 && st.minZ > 1.40) cat = 4;                // guantes
      else if (st.maxZ < 0.44) cat = 3;                                  // botas
      else if (sx > 1.2 && st.maxZ > 1.80) cat = 0;                      // camisa + mangas
      else if (st.minZ < 0.30 && st.maxZ > 1.05 && sz > 0.85) cat = 0;   // pantalones
      else if (st.minY > 0.10 && st.minZ > 1.15 && st.maxZ < 1.65) cat = 2; // mochila trasera
      else if (sx < 0.09 && sz < 0.12 && sy < 0.09) cat = 11;            // hebillas/clips metálicos
      else cat = 1;                                                      // chaleco balístico MOLLE
    }
    compCat.set(ck, cat);
  }

  const buckets = Array.from({ length: 14 }, () => []);
  for (let t = 0; t < triCount; t++) {
    const ck = triOrigMat[t] * 1000000 + find(vIds[t * 3]);
    let cId = compCat.get(ck) ?? 0;
    const i0 = t * 3;
    const cx = (pos.getX(i0) + pos.getX(i0 + 1) + pos.getX(i0 + 2)) / 3;
    const cy = (pos.getY(i0) + pos.getY(i0 + 1) + pos.getY(i0 + 2)) / 3;
    const cz = (pos.getZ(i0) + pos.getZ(i0 + 1) + pos.getZ(i0 + 2)) / 3;
    // Algunas islas FBX mezclan cara y casco en un mismo componente. Reetiqueta los
    // triángulos frontales del rostro por posición para que no hereden el material del pasamontañas.
    if (triOrigMat[t] === 1 && cy < -0.118 && cy > -0.218 && cz > 2.035 && cz < 2.185 && Math.abs(cx) < 0.115) {
      const eyeCx = cx >= 0 ? 0.0305 : -0.0380;
      const eyeR = Math.hypot((cx - eyeCx) / 0.0135, (cz - 2.1150) / 0.0080);
      if (eyeR < 1.0 && cy < -0.137) cId = 7;
      else if (Math.abs(cx) < 0.102) cId = 6;
    }
    if (cId === 0) {
      const avgAx = Math.abs(cx);
      const avgZ  = cz;
      if (avgAx > 0.25 && avgZ > 1.35) cId = 13;
    }
    if (cId >= 0) buckets[cId].push(t);
  }

  // Reconstrucción indexada en 6 grupos modulares (permite encender/apagar Casco y NVG al instante sin clonar mallas!):
  // G0 (mat 0): uniforme camo
  // G1 (mat 1): equipamiento corporal (chaleco, mochila, botas, guantes, hebillas)
  // G2 (mat 1): cabeza, rostro piel y ojos (SIEMPRE visible en 3ª persona!)
  // G3 (mat 1): casco + auriculares ComTac + micro (visible en helmet_nvg y helmet)
  // G4 (mat 1): tubos y montura NVG (visible SOLO en helmet_nvg)
  // G5 (mat 2): lentes NVG brillantes (visible SOLO en helmet_nvg)
  const attrNames = Object.keys(geo.attributes);
  const normAttr = geo.attributes.normal;
  const uvAttr = geo.attributes.uv;
  const vertKeyMap = new Map();
  const keptOrigIndices = [];
  const keptOrigCats = [];
  const keptOrigPosX = [];
  const keptOrigPosZ = [];
  const keptOrigPosY = [];
  const finalIndices = new Uint32Array(vCount);
  const newGeo = new THREE.BufferGeometry();
  let writeIdx = 0;

  const groupSpecs = [
    { key: 'uniform',     matIdx: 0, cats: [0] },          // Uniforme torso/pantalones camo
    { key: 'fpSleeves',   matIdx: 0, cats: [13] },         // Mangas de brazos camo (3ªP y 1ªP!)
    { key: 'backpackCloth', matIdx: 1, cats: [2] },       // Mochila: conserva su acabado textil independiente
    { key: 'vestCloth',     matIdx: 7, cats: [1] },       // ÚNICO chaleco MOLLE: camuflaje independiente del uniforme
    { key: 'bodyPoly',    matIdx: 2, cats: [3, 11] },      // Botas y hebillas -> polímero táctico
    { key: 'gloves',      matIdx: 2, cats: [4] },          // Guantes tácticos (3ªP y 1ªP!)
    { key: 'headCover',   matIdx: 3, cats: [5] },         // Cuello / cobertura de cabeza
    { key: 'faceSkin',    matIdx: 6, cats: [6] },         // Piel facial con microtextura propia
    { key: 'eyes',        matIdx: 4, cats: [7] },          // Ojos humanos
    { key: 'helmetCloth', matIdx: 1, cats: [8] },          // Funda superior del casco -> TELA TÁCTICA CAMUFLAJE!
    { key: 'helmetPoly',  matIdx: 2, cats: [12] },         // Partes rígidas del casco (rieles, ComTac, micro) -> POLÍMERO!
    { key: 'nvgBody',     matIdx: 2, cats: [9] },          // Tubos y montura NVG -> POLÍMERO!
    { key: 'nvgLens',     matIdx: 5, cats: [10] }          // Lentes NVG brillantes
  ];
  const namedGroups = {};

  for (const gs of groupSpecs) {
    const startIdx = writeIdx;
    for (const cat of gs.cats) {
      const list = buckets[cat];
      for (let bi = 0; bi < list.length; bi++) {
        const baseV = list[bi] * 3;
        for (let k = 0; k < 3; k++) {
          const vi = baseV + k;
          const pId = vIds[vi];
          const nx = normAttr ? Math.round(normAttr.getX(vi) * 20) : 0;
          const ny = normAttr ? Math.round(normAttr.getY(vi) * 20) : 0;
          const nz = normAttr ? Math.round(normAttr.getZ(vi) * 20) : 0;
          const uq = uvAttr ? Math.round(uvAttr.getX(vi) * 200) : 0;
          const vq = uvAttr ? Math.round(uvAttr.getY(vi) * 200) : 0;
          const vk = `${cat}|${pId}|${nx},${ny},${nz}|${uq},${vq}`;
          let mapped = vertKeyMap.get(vk);
          if (mapped === undefined) {
            mapped = keptOrigIndices.length;
            vertKeyMap.set(vk, mapped);
            keptOrigIndices.push(vi);
            keptOrigCats.push(cat);
            keptOrigPosX.push(pos.getX(vi));
            keptOrigPosZ.push(pos.getZ(vi));
            keptOrigPosY.push(pos.getY(vi));
          }
          finalIndices[writeIdx++] = mapped;
        }
      }
    }
    const cnt = writeIdx - startIdx;
    namedGroups[gs.key] = { start: startIdx, count: cnt, materialIndex: gs.matIdx };
    if (cnt > 0) newGeo.addGroup(startIdx, cnt, gs.matIdx);
  }

  const outVCount = keptOrigIndices.length;
  for (const name of attrNames) {
    const a = geo.attributes[name];
    const isz = a.itemSize;
    const ArrCtor = a.array.constructor;
    const dst = new ArrCtor(outVCount * isz);
    const srcArr = a.array;
    for (let i = 0; i < outVCount; i++) {
      const sOff = keptOrigIndices[i] * isz;
      const dOff = i * isz;
      for (let j = 0; j < isz; j++) dst[dOff + j] = srcArr[sOff + j];
    }
    newGeo.setAttribute(name, new THREE.BufferAttribute(dst, isz, a.normalized));
  }
  const idxArr = outVCount <= 65535 ? new Uint16Array(finalIndices.subarray(0, writeIdx)) : finalIndices.subarray(0, writeIdx);
  newGeo.setIndex(new THREE.BufferAttribute(idxArr, 1));
  newGeo.computeBoundingBox();
  newGeo.computeBoundingSphere();
  newGeo.userData.gearSplitDone = true;
  newGeo.userData.vertCats = new Uint8Array(keptOrigCats);
  newGeo.userData.vertBindX = new Float32Array(keptOrigPosX);
  newGeo.userData.vertBindZ = new Float32Array(keptOrigPosZ);
  newGeo.userData.vertBindY = new Float32Array(keptOrigPosY);
  newGeo.userData.namedGroups = namedGroups;
  skinnedMesh.geometry = newGeo;
}

export async function loadAllAssets(onProgress) {
  onProgress?.(0.45);
  const weaponsRoot = await loader.loadAsync('./assets/weapons.fbx');

  for (const [id, spec] of Object.entries(WEAPON_DB)) {
    const src = weaponsRoot.getObjectByName(spec.fbx);
    if (!src) continue;

    const clone = src.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.set(1, 1, 1);

    let mainBodyObj = null;
    clone.traverse((ch) => {
      if (!ch.isMesh) return;
      if (ch.geometry) {
        // El FBX reutiliza mallas entre variantes. Durante el boot usamos la
        // geometría original (ya suficientemente densa) y solo calculamos
        // normales si faltan; evita congelar el loader con subdivisiones.
        const sourceGeo = ch.geometry;
        let processedGeo = processedWeaponGeos.get(sourceGeo);
        if (!processedGeo) {
          processedGeo = sourceGeo;
          if (!processedGeo.attributes?.normal) processedGeo.computeVertexNormals();
          processedWeaponGeos.set(sourceGeo, processedGeo);
        }
        ch.geometry = processedGeo;
      }
      if (spec.magFbx && ch.name === spec.magFbx) {
        applyWeaponPbr(ch, [spec.magMat || ['#2d3138', 'gunmetal_dark']]);
      } else if (spec.barrelFbx && ch.name === spec.barrelFbx && spec.barrelMat) {
        applyWeaponPbr(ch, [spec.barrelMat]);
      } else {
        if (ch.name === spec.fbx || !mainBodyObj) mainBodyObj = ch;
        applyWeaponPbr(ch, spec.mats);
      }
    });

    clone.updateMatrixWorld(true);
    const fullBox = new THREE.Box3().setFromObject(clone);
    const size = fullBox.getSize(new THREE.Vector3());
    const center = fullBox.getCenter(new THREE.Vector3());
    if (mainBodyObj) {
      const bodyBox = new THREE.Box3().setFromObject(mainBodyObj);
      center.x = (bodyBox.min.x + bodyBox.max.x) * 0.5;
    }
    const maxAxis = Math.max(size.x, size.y, size.z, 0.001);
    const s = spec.targetLen / maxAxis;

    const holder = new THREE.Group();
    holder.name = 'weapon_' + id;

    const inner = new THREE.Group();
    inner.add(clone);
    clone.position.copy(center).multiplyScalar(-1);
    inner.scale.setScalar(s);
    inner.rotation.y = Math.PI;
    holder.add(inner);

    holder.userData = { id, normScale: s };
    weaponProtos.set(id, holder);
  }

  onProgress?.(0.78);
  swatProto = await loader.loadAsync('./assets/swat_operator.fbx');

  const topGun = swatProto.getObjectByName('topGun_low');
  if (topGun && topGun.parent) topGun.parent.remove(topGun);

  // Separar sol_8_low en sus 10 grupos reales de equipamiento una sola vez
  swatProto.traverse((o) => {
    if (o.isSkinnedMesh && o.name === 'sol_8_low') {
      splitSwatGeometryIntoGearGroups(o);
    }
  });
}

export function createWeaponMesh(id) {
  const spec = WEAPON_DB[id] || WEAPON_DB.ak47;
  const proto = weaponProtos.get(spec.id) || weaponProtos.values().next().value;
  if (!proto) return new THREE.Group();
  const clone = proto.clone(true);
  const magMesh    = spec.magFbx    ? clone.getObjectByName(spec.magFbx)    : null;
  const topMesh    = spec.topFbx    ? clone.getObjectByName(spec.topFbx)    : null;
  const barrelMesh = spec.barrelFbx ? clone.getObjectByName(spec.barrelFbx) : null;

  const gripNode = new THREE.Object3D();
  gripNode.position.set(spec.grip[0], spec.grip[1], spec.grip[2]);
  const foreNode = new THREE.Object3D();
  const clampedForeZ = Math.max(spec.grip[2] - 0.42, spec.fore[2]);
  foreNode.position.set(spec.fore[0], spec.fore[1], clampedForeZ);
  const muzzleNode = new THREE.Object3D();
  const mp = spec.muzzlePos || [0, 0.02, -0.42];
  muzzleNode.position.set(mp[0], mp[1], mp[2] - 0.02);

  const flashMesh = buildMuzzleFlashMesh(spec.slot === 2 ? 1.15 : (spec.id === 'barrett' || spec.pellets ? 1.85 : 1.48));
  muzzleNode.add(flashMesh);
  clone.add(gripNode, foreNode, muzzleNode);

  // Cinta de balas de latón 3D para M249 y M60 (se levanta la tapa y se ve la cinta restante al sacarla y meter la nueva!)
  let beltMesh = null;
  if (spec.reloadStyle === 'lmg_belt') {
    beltMesh = new THREE.Group();
    const brassMat = getPbrMaterial('brass', '#d8ae48', 2);
    const tipMat   = getPbrMaterial('brass', '#b86832', 2);
    const linkMat  = getPbrMaterial('gunmetal_dark', '#1f2329', 2);
    for (let bi = 0; bi < 8; bi++) {
      const round = new THREE.Group();
      const bx = -0.055 + bi * 0.0155;
      const by = Math.sin((bi / 7) * Math.PI) * 0.014 - (bi < 2 ? (2 - bi) * 0.018 : 0);
      round.position.set(bx, by, 0);
      round.rotation.z = bi < 2 ? 0.55 : 0;
      const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0050, 0.040, 7), brassMat);
      casing.rotation.x = Math.PI * 0.5;
      const bullet = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.018, 7), tipMat);
      bullet.rotation.x = -Math.PI * 0.5; bullet.position.z = -0.028;
      const link = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.004, 0.012), linkMat);
      link.position.z = 0.002;
      round.add(casing, bullet, link);
      beltMesh.add(round);
    }
    // Posición sobre la bandeja de alimentación debajo de la tapa superior
    beltMesh.position.set(-0.012, spec.id === 'm249' ? 0.068 : 0.036, spec.id === 'm249' ? 0.045 : 0.135);
    clone.add(beltMesh);
  }

  // Palanca de cerrojo 3D en el lado derecho del francotirador AWP para animar el amartillado tras cada disparo!
  let boltHandle = null;
  if (spec.isBoltAction) {
    boltHandle = new THREE.Group();
    const bMat = getPbrMaterial('gunmetal', '#48515e', 2);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.042, 8), bMat);
    stem.rotation.z = -Math.PI * 0.5; stem.position.x = 0.020;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), bMat);
    knob.position.set(0.042, -0.008, 0.006);
    boltHandle.add(stem, knob);
    boltHandle.position.set(0.018, 0.008, 0.145);
    clone.add(boltHandle);
  }

  // Nodo de eyección de casquillos (costado derecho del cajón)
  const ejectNode = new THREE.Object3D();
  ejectNode.position.set(0.028, spec.slot === 2 ? 0.032 : 0.035, spec.slot === 2 ? -0.01 : 0.05);
  clone.add(ejectNode);

  clone.userData = {
    id: spec.id,
    normScale: proto.userData.normScale || 0.01,
    magMesh,
    magRestPos: magMesh ? magMesh.position.clone() : null,
    magRestRot: magMesh ? magMesh.rotation.clone() : null,
    topMesh,
    topRestRot: topMesh ? topMesh.rotation.clone() : null,
    barrelMesh,
    barrelRestRot: barrelMesh ? barrelMesh.rotation.clone() : null,
    beltMesh,
    beltRestPos: beltMesh ? beltMesh.position.clone() : null,
    beltRestRot: beltMesh ? beltMesh.rotation.clone() : null,
    boltHandle,
    boltRestPos: boltHandle ? boltHandle.position.clone() : null,
    boltRestRot: boltHandle ? boltHandle.rotation.clone() : null,
    gripNode,
    foreNode,
    muzzleNode,
    ejectNode,
    flashMesh
  };
  return clone;
}

function normalizeBoneKey(name) {
  return String(name || '').replace(/^mixamorig:?/i, '').trim();
}

const _swatSkinGeoCache = new Map();
const _swatGearMatCache = new Map();

function applySwatHeadgearGroups(geo, headgearMode = 'helmet_nvg', isFirstPerson = false) {
  const ng = geo?.userData?.namedGroups;
  if (!ng) return;
  geo.clearGroups();
  const add = (k) => { if (ng[k] && ng[k].count > 0) geo.addGroup(ng[k].start, ng[k].count, ng[k].materialIndex); };
  add('uniform');
  if (!isFirstPerson) add('fpSleeves');
  add('vestCloth');
  add('backpackCloth');
  add('bodyPoly');
  if (!isFirstPerson) add('gloves');
  if (!isFirstPerson) {
    add('headCover');
    add('faceSkin');
    add('eyes');
    if (headgearMode === 'helmet_nvg' || headgearMode === 'helmet') {
      add('helmetCloth');
      add('helmetPoly');
    }
    if (headgearMode === 'helmet_nvg') {
      add('nvgBody');
      add('nvgLens');
    }
  }
}

const VEST_CAMO_PRESETS = Object.freeze({
  woodland: 'armor_camo_woodland',
  multicam: 'armor_camo_multicam',
  urban: 'armor_camo_urban',
  blackops: 'armor_camo_blackops'
});

function getVestCamoMaterial(vestCamo = 'blackops') {
  const preset = VEST_CAMO_PRESETS[vestCamo] || VEST_CAMO_PRESETS.blackops;
  let mat = _swatGearMatCache.get(`vest_${preset}`);
  if (!mat) {
    mat = getPbrMaterial(preset, '#ffffff', 5).clone();
    mat.vertexColors = true;
    mat.needsUpdate = true;
    _swatGearMatCache.set(`vest_${preset}`, mat);
  }
  return mat;
}

function createHumanSkinDetailMaps() {
  if (typeof document === 'undefined') return { color: null, bump: null };
  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = size;
  bumpCanvas.width = bumpCanvas.height = size;
  const colorCtx = colorCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  if (!colorCtx || !bumpCtx) return { color: null, bump: null };

  colorCtx.fillStyle = '#fffaf5';
  colorCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = '#888888';
  bumpCtx.fillRect(0, 0, size, size);

  // Manchas microscópicas de pigmentación y variación térmica, de baja amplitud.
  for (let i = 0; i < 300; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 2 + Math.random() * 16;
    const alpha = 0.018 + Math.random() * 0.032;
    colorCtx.fillStyle = i % 3 === 0 ? `rgba(165,83,67,${alpha})` : `rgba(128,92,72,${alpha * 0.72})`;
    colorCtx.beginPath(); colorCtx.ellipse(x, y, r * (1.2 + Math.random() * 0.8), r, Math.random() * Math.PI, 0, Math.PI * 2); colorCtx.fill();
  }
  // Poros con relieve muy suave: se distribuyen en grupos para evitar ruido uniforme de plástico.
  for (let i = 0; i < 11000; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 0.45 + Math.random() * 1.1;
    const shade = 95 + Math.floor(Math.random() * 75);
    colorCtx.fillStyle = Math.random() > 0.48 ? `rgba(116,78,63,${0.055 + Math.random() * 0.075})` : `rgba(255,255,255,${0.09 + Math.random() * 0.11})`;
    colorCtx.beginPath(); colorCtx.arc(x, y, r, 0, Math.PI * 2); colorCtx.fill();
    bumpCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    bumpCtx.beginPath(); bumpCtx.arc(x, y, r * 0.9, 0, Math.PI * 2); bumpCtx.fill();
  }
  // Trazos casi imperceptibles que rompen la superficie plana en zonas de pliegue.
  for (let i = 0; i < 95; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    colorCtx.strokeStyle = 'rgba(156,105,86,0.025)';
    colorCtx.lineWidth = 0.35 + Math.random() * 0.45;
    colorCtx.beginPath(); colorCtx.moveTo(x, y); colorCtx.quadraticCurveTo(x + Math.random() * 5, y + Math.random() * 3, x + 2 + Math.random() * 8, y + Math.random() * 5); colorCtx.stroke();
    bumpCtx.strokeStyle = 'rgba(104,104,104,0.45)';
    bumpCtx.lineWidth = 0.35;
    bumpCtx.beginPath(); bumpCtx.moveTo(x, y); bumpCtx.lineTo(x + 3 + Math.random() * 5, y + Math.random() * 2); bumpCtx.stroke();
  }

  const color = new THREE.CanvasTexture(colorCanvas);
  color.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  for (const tex of [color, bump]) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.35, 1.15);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
  }
  return { color, bump };
}
const _humanSkinMaps = createHumanSkinDetailMaps();

function applySwat3GroupSkin(skinnedMesh, skinCfg, headgearMode = 'helmet_nvg', vestCamo = 'blackops') {
  const baseGeo = skinnedMesh.geometry;
  const bareHead = (headgearMode === 'none');
  const cacheKey = `${skinCfg.id}|${bareHead ? 'bare' : 'cov'}`;
  let coloredGeo = _swatSkinGeoCache.get(cacheKey);
  if (!coloredGeo && baseGeo?.userData?.vertCats) {
    coloredGeo = baseGeo.clone();
    coloredGeo.userData = { ...baseGeo.userData };
    const vCats = baseGeo.userData.vertCats;
    const vX = baseGeo.userData.vertBindX;
    const vY = baseGeo.userData.vertBindY;
    const vZ = baseGeo.userData.vertBindZ;
    const cols = new Float32Array(vCats.length * 3);

    const colSkin      = new THREE.Color('#dba88b'); // Piel humana cálida, con variación natural
    const colSkinShade = new THREE.Color('#bd856a'); // Sombra suave en cuello/bajo mandíbula
    const colBrow      = new THREE.Color('#2b211b'); // Cejas sutiles
    const colHair      = new THREE.Color('#201a16'); // Cabello corto oscuro al ir sin casco
    const colSclera    = new THREE.Color('#eee9e2'); // Esclerótica cálida, no blanco puro
    const colIris      = new THREE.Color('#5b3825'); // Iris marrón con borde limbal
    const colPupil     = new THREE.Color('#08090b'); // Pupila profunda

    const palette = [
      new THREE.Color('#ffffff'),             // 0: uniform (camo)
      new THREE.Color('#f4f4f2'),             // 1: chaleco/armadura (usa mapa de tela táctica camuflaje!)
      new THREE.Color('#dcdcd6'),             // 2: mochila (tela táctica camuflaje ligeramente más oscura)
      new THREE.Color(skinCfg.bootsHex),      // 3: botas (polímero/cuero)
      new THREE.Color(skinCfg.glovesHex),     // 4: guantes (polímero)
      new THREE.Color(skinCfg.balaclavaHex),  // 5: cabeza/cuello
      colSkin,                                // 6: rostro piel lisa
      colSclera,                              // 7: ojos
      new THREE.Color('#eaeae6'),             // 8: funda superior del casco (tela táctica camuflaje!)
      new THREE.Color(skinCfg.metalHex),      // 9: tubos NVG (polímero oscuro)
      new THREE.Color('#ffffff'),             // 10: lentes NVG
      new THREE.Color(skinCfg.metalHex),      // 11: hebillas (polímero/metal)
      new THREE.Color(skinCfg.headsetHex),    // 12: partes de polímero del casco (rieles ARC, ComTac, micro!)
      new THREE.Color('#ffffff')              // 13: mangas de brazos camo (3ªP y 1ªP!)
    ];

    for (let i = 0; i < vCats.length; i++) {
      const cat = vCats[i];
      let c = palette[cat] || palette[1];
      const vx = vX ? vX[i] : 0;
      const vy = vY ? vY[i] : 0;
      const vz = vZ ? vZ[i] : 0;

      if (cat === 7) {
        const eyeCx = vx >= 0 ? 0.0300 : -0.0377;
        const eyeCz = 2.1152;
        if (vy < -0.142) {
          const rEye = Math.hypot(vx - eyeCx, vz - eyeCz);
          const dxEye = vx - eyeCx;
          const dzEye = vz - eyeCz;
          if (rEye < 0.0029) c = colPupil;
          else if (rEye < 0.0038) c = new THREE.Color('#21170f'); // Anillo limbal oscuro
          else if (rEye < 0.0080) {
            const ang = Math.atan2(dzEye, dxEye);
            const fibers = 0.5 + 0.5 * Math.sin(ang * 37 + rEye * 2350);
            c = colIris.clone().lerp(new THREE.Color('#ad7950'), fibers * 0.32);
            // Reflejo húmedo pequeño, separado del centro de la pupila.
            if (dxEye < -0.0020 && dzEye > 0.0020 && rEye < 0.0058) c.lerp(new THREE.Color('#fff1d8'), 0.34);
          }
          else c = colSclera;
        } else {
          c = colSclera;
        }
      } else if (cat === 6) {
        const eyeCx = vx >= 0 ? 0.0315 : -0.0385;
        const eyeCz = 2.1145;
        const dxE = vx - eyeCx;
        const dzE = vz - eyeCz;
        const almond = (dxE * dxE) / (0.0175 * 0.0175) + (dzE * dzE) / (0.0085 * 0.0085);
        const upperLid = (dxE * dxE) / (0.0195 * 0.0195) + ((dzE - 0.0055) * (dzE - 0.0055)) / (0.0042 * 0.0042);
        const isBrow = vy < -0.140 && vz > 2.132 && vz < 2.147 && Math.abs(vx) > 0.011 && Math.abs(vx) < 0.062;
        if (vy < -0.145 && almond <= 1.0) {
          const rIris = Math.hypot(dxE, dzE);
          if (rIris < 0.0038) c = colPupil;
          else if (rIris < 0.0046) c = new THREE.Color('#21170f');
          else if (rIris < 0.0082) c = colIris;
          else c = colSclera;
        } else if (vy < -0.145 && upperLid <= 1.0 && dzE > 0.003) {
          c = colBrow;
        } else if (isBrow) {
          c = colBrow;
        } else {
          // Diferencia labios, puente nasal, pómulos y zona periocular sin pintar la cara como una máscara.
          const ax = Math.abs(vx);
          const mouth = vy < -0.148 && vz > 2.075 && vz < 2.092 && ax < 0.030;
          const noseBridge = vy < -0.148 && vz > 2.096 && vz < 2.122 && ax < 0.012;
          const cheek = vy < -0.148 && vz > 2.085 && vz < 2.118 && ax > 0.035 && ax < 0.060;
          const underEye = vy < -0.148 && vz > 2.103 && vz < 2.119 && ax > 0.018 && ax < 0.056;
          if (mouth) c = new THREE.Color('#aa776a');
          else if (noseBridge) c = new THREE.Color('#e5b79a');
          else if (cheek) c = new THREE.Color('#dfaa91');
          else if (underEye) c = new THREE.Color('#d3a18a');
          else c = colSkin;
        }
      } else if (cat === 5) {
        if (bareHead) {
          const isHair = (vz > 2.155) || (vy > -0.052 && vz > 2.022);
          c = isHair ? colHair : (vz < 1.98 ? colSkinShade : colSkin);
        } else {
          if (vy < -0.115 && vz > 2.062 && vz < 2.165) c = colSkin;
        }
      }
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    coloredGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    _swatSkinGeoCache.set(cacheKey, coloredGeo);
  }
  if (coloredGeo) {
    const instGeo = coloredGeo.clone();
    instGeo.userData = coloredGeo.userData;
    applySwatHeadgearGroups(instGeo, headgearMode, false);
    skinnedMesh.geometry = instGeo;
  }

  // Material 1: TELA TÁCTICA CAMUFLAJE para mochila y funda de casco; el chaleco se asigna por separado en material 7.
  const armorPreset = 'armor_' + (skinCfg.uniformPreset || 'camo_blackops');
  let armorClothMat = _swatGearMatCache.get(armorPreset);
  if (!armorClothMat) {
    const base = getPbrMaterial(armorPreset, skinCfg.uniformHex, 5);
    armorClothMat = base.clone();
    armorClothMat.vertexColors = true;
    armorClothMat.needsUpdate = true;
    _swatGearMatCache.set(armorPreset, armorClothMat);
  }
  // Material 2: POLÍMERO BALÍSTICO MATE para piezas rígidas del casco, guantes, hebillas y botas.
  let polyMat = _swatGearMatCache.get('helmet_polymer_mat');
  if (!polyMat) {
    const base = getPbrMaterial('helmet_polymer', '#ffffff', 4);
    polyMat = base.clone();
    polyMat.vertexColors = true;
    polyMat.needsUpdate = true;
    _swatGearMatCache.set('helmet_polymer_mat', polyMat);
  }
  // Material 3: cobertura de cabeza/cuello (pasamontañas y zonas de piel cubiertas).
  let headCoverMat = _swatGearMatCache.get('head_cover_mat');
  if (!headCoverMat) {
    headCoverMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.82, metalness: 0.0 });
    _swatGearMatCache.set('head_cover_mat', headCoverMat);
  }
  // Material 4: ojos con brillo húmedo moderado y reflejos definidos.
  let eyeMat = _swatGearMatCache.get('human_eye_mat');
  if (!eyeMat) {
    eyeMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.16, metalness: 0.0, clearcoat: 0.66, clearcoatRoughness: 0.075 });
    _swatGearMatCache.set('human_eye_mat', eyeMat);
  }
  // Material 6: piel facial independiente, con microtextura y poros muy sutiles.
  let faceSkinMat = _swatGearMatCache.get('human_face_skin_mat');
  if (!faceSkinMat) {
    faceSkinMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff', vertexColors: true, map: _humanSkinMaps.color || null,
      bumpMap: _humanSkinMaps.bump || null, bumpScale: _humanSkinMaps.bump ? 0.020 : 0,
      roughness: 0.72, metalness: 0.0, clearcoat: 0.022, clearcoatRoughness: 0.68
    });
    _swatGearMatCache.set('human_face_skin_mat', faceSkinMat);
  }
  // Material 7: el chaleco MOLLE usa SIEMPRE el camuflaje elegido para el chaleco, no el del uniforme.
  const vestCamoMat = getVestCamoMaterial(vestCamo);
  // Material 5: Lentes NVG
  const nvgLensMat = new THREE.MeshStandardMaterial({
    color: skinCfg.lensHex, emissive: skinCfg.lensHex, emissiveIntensity: 0.72, metalness: 0.92, roughness: 0.08
  });

  skinnedMesh.material = [
    getPbrMaterial(skinCfg.uniformPreset, skinCfg.uniformHex, 8), // 0: Uniforme camo
    armorClothMat,                                                // 1: Mochila y funda de casco
    polyMat,                                                      // 2: Polímero táctico
    headCoverMat,                                                 // 3: Cabeza/cuello cubiertos
    eyeMat,                                                       // 4: Ojos
    nvgLensMat,                                                   // 5: Lentes NVG
    faceSkinMat,                                                  // 6: Piel facial detallada
    vestCamoMat                                                   // 7: Chaleco MOLLE independiente
  ];
}

export function createSwatCharacter(skinId = 'sas_black', badgeHex = null, headgearMode = 'helmet_nvg', vestCamo = 'blackops') {
  const skinCfg = SWAT_SKINS[skinId] || SWAT_SKINS.sas_black;
  const root = new THREE.Group();
  if (!swatProto) return root;

  const model = SkeletonUtils.clone(swatProto);
  if (swatProto.animations && swatProto.animations.length > 0) {
    const mixer = new THREE.AnimationMixer(model);
    const act = mixer.clipAction(swatProto.animations[0]);
    act.play();
    mixer.update(0.01);
    mixer.stopAllAction();
  }

  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const h = Math.max(0.1, box.max.y - box.min.y);
  const sc = 1.82 / h;
  model.scale.multiplyScalar(sc);
  model.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(model);
  const offsetY = -box2.min.y;
  model.position.y += offsetY;

  const contactShadow = createContactShadow(0.56);
  root.add(model, contactShadow);
  root.updateMatrixWorld(true);

  const bones = {};
  const restQuats = {};
  let skinnedMesh = null;
  model.traverse((o) => {
    if (o.isSkinnedMesh) {
      skinnedMesh = o;
      o.frustumCulled = false;
      o.castShadow = false; // Evita renderizar 200,000 tris en el mapa de sombras -> +15 FPS en móvil!
      o.receiveShadow = true;
    }
    if (o.isBone) {
      const k = normalizeBoneKey(o.name);
      bones[k] = o;
      restQuats[k] = o.quaternion.clone();
    }
  });
  if (skinnedMesh && skinnedMesh.skeleton) {
    for (const b of skinnedMesh.skeleton.bones) {
      const k = normalizeBoneKey(b.name);
      if (!bones[k]) {
        bones[k] = b;
        restQuats[k] = b.quaternion.clone();
      }
    }
    applySwat3GroupSkin(skinnedMesh, skinCfg, headgearMode, vestCamo);
  }
  addOperatorGearDetails(root, bones, skinCfg);

  // Piernas paralelas y naturales
  const fixStance = (bn, rz) => {
    if (!bones[bn] || !restQuats[bn]) return;
    _eTmp.set(0, 0, rz, 'XYZ');
    _qTmp.setFromEuler(_eTmp);
    restQuats[bn].multiply(_qTmp);
    bones[bn].quaternion.copy(restQuats[bn]);
  };
  fixStance('LeftUpLeg',  -0.105);
  fixStance('RightUpLeg', +0.130);

  // Guardar la pose anatómica relajada para poder abrir/cerrar los dedos durante recargas e inspecciones.
  const fingerBoneNames = [
    'RightHandIndex1','RightHandIndex2','RightHandIndex3',
    'RightHandMiddle1','RightHandMiddle2','RightHandMiddle3',
    'RightHandRing1','RightHandRing2','RightHandRing3',
    'RightHandPinky1','RightHandPinky2','RightHandPinky3',
    'RightHandThumb1','RightHandThumb2','RightHandThumb3',
    'LeftHandIndex1','LeftHandIndex2','LeftHandIndex3',
    'LeftHandMiddle1','LeftHandMiddle2','LeftHandMiddle3',
    'LeftHandRing1','LeftHandRing2','LeftHandRing3',
    'LeftHandPinky1','LeftHandPinky2','LeftHandPinky3',
    'LeftHandThumb1','LeftHandThumb2','LeftHandThumb3'
  ];
  const fingerNeutralQuats = {};
  for (const bn of fingerBoneNames) if (bones[bn]) fingerNeutralQuats[bn] = bones[bn].quaternion.clone();

  // Flexión anatómica moderada: el índice queda más extendido para el disparador y los demás dedos cierran alrededor del agarre.
  const curlFinger = (bn, rx, ry = 0, rz = 0) => {
    if (!bones[bn] || !restQuats[bn]) return;
    _eTmp.set(rx, ry, rz, 'XYZ');
    _qTmp.setFromEuler(_eTmp);
    restQuats[bn].multiply(_qTmp);
    bones[bn].quaternion.copy(restQuats[bn]);
  };
  // Mano derecha: empuñadura firme, con índice separado para alcanzar el gatillo sin atravesar el armazón.
  curlFinger('RightHandIndex1',  0.15, 0, 0); curlFinger('RightHandIndex2',  0.27, 0, 0); curlFinger('RightHandIndex3',  0.18, 0, 0);
  curlFinger('RightHandMiddle1', 0.48, 0, 0); curlFinger('RightHandMiddle2', 0.66, 0, 0); curlFinger('RightHandMiddle3', 0.40, 0, 0);
  curlFinger('RightHandRing1',   0.52, 0, 0); curlFinger('RightHandRing2',   0.69, 0, 0); curlFinger('RightHandRing3',   0.42, 0, 0);
  curlFinger('RightHandPinky1',  0.50, 0, 0); curlFinger('RightHandPinky2',  0.66, 0, 0); curlFinger('RightHandPinky3',  0.40, 0, 0);
  curlFinger('RightHandThumb1',  0.19, 0.23, -0.22); curlFinger('RightHandThumb2', 0.28, 0, -0.12); curlFinger('RightHandThumb3', 0.22, 0, 0);
  // Mano izquierda: dedos envolviendo el guardamanos con menor compresión de las falanges.
  curlFinger('LeftHandIndex1',   0.40, 0, 0); curlFinger('LeftHandIndex2',   0.55, 0, 0); curlFinger('LeftHandIndex3',   0.34, 0, 0);
  curlFinger('LeftHandMiddle1',  0.46, 0, 0); curlFinger('LeftHandMiddle2',  0.60, 0, 0); curlFinger('LeftHandMiddle3',  0.38, 0, 0);
  curlFinger('LeftHandRing1',    0.49, 0, 0); curlFinger('LeftHandRing2',    0.62, 0, 0); curlFinger('LeftHandRing3',    0.40, 0, 0);
  curlFinger('LeftHandPinky1',   0.46, 0, 0); curlFinger('LeftHandPinky2',   0.60, 0, 0); curlFinger('LeftHandPinky3',   0.38, 0, 0);
  curlFinger('LeftHandThumb1',   0.20, -0.23, 0.22); curlFinger('LeftHandThumb2', 0.28, 0, 0.12); curlFinger('LeftHandThumb3', 0.22, 0, 0);

  const fingerGripQuats = {};
  const fingerTriggerQuats = {};
  const triggerFingerDelta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.16);
  for (const bn of fingerBoneNames) {
    if (!bones[bn]) continue;
    fingerGripQuats[bn] = bones[bn].quaternion.clone();
    if (bn.startsWith('RightHandIndex')) fingerTriggerQuats[bn] = bones[bn].quaternion.clone().multiply(triggerFingerDelta);
  }

  const badgeCol = badgeHex || skinCfg.badge;
  const badge = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.04, 0.032),
    new THREE.MeshStandardMaterial({ color: badgeCol, emissive: badgeCol, emissiveIntensity: 0.6 })
  );
  badge.position.set(0, 1.46, -0.18);
  root.add(badge);
  if (bones.Spine1) bones.Spine1.attach(badge);

  const handSocket = new THREE.Group();
  handSocket.name = 'weaponSocket';
  handSocket.position.set(-0.17, 1.17, 0.19);
  root.add(handSocket);

  const flashLight = null;

  root.updateMatrixWorld(true);
  const handLocalBasisInv = createHandLocalBasisInverses(bones);

  root.userData = {
    model,
    skinnedMesh,
    contactShadow,
    skinId: skinCfg.id,
    vestCamo: VEST_CAMO_PRESETS[vestCamo] ? vestCamo : 'blackops',
    headgearMode,
    baseModelY: model.position.y,
    bones,
    restQuats,
    fingerBoneNames,
    fingerNeutralQuats,
    fingerGripQuats,
    fingerTriggerQuats,
    handLocalBasisInv,
    handSocket,
    idleSocketPos: new THREE.Vector3(),
    idleSocketQuat: new THREE.Quaternion(),
    aimSocketPos: new THREE.Vector3(),
    aimSocketQuat: new THREE.Quaternion(),
    flashLight,
    flashTimer: 0,
    aimHoldTimer: 0,
    aimBlend: 0,
    badge,
    currentWep: null,
    currentSpec: null,
    stanceCfg: null,
    animPhase: Math.random() * Math.PI * 2,
    idlePhase: Math.random() * Math.PI * 2,
    moveBlend: 0,
    recoilKick: 0,
    fpBodyOnly: false
  };
  return root;
}


export function setCharacterVestCamo(charRoot, vestCamo = 'blackops') {
  const ud = charRoot?.userData;
  const mesh = ud?.skinnedMesh;
  if (!mesh || !Array.isArray(mesh.material)) return;
  const valid = VEST_CAMO_PRESETS[vestCamo] ? vestCamo : 'blackops';
  const material = getVestCamoMaterial(valid);
  mesh.material[7] = material;
  mesh.material = [...mesh.material];
  ud.vestCamo = valid;
}

export function setCharacterFirstPersonBody(charRoot, isFirstPerson) {
  const ud = charRoot?.userData;
  if (!ud || !ud.bones) return;
  ud.fpBodyOnly = isFirstPerson;
  const hideScale = isFirstPerson ? 0.0001 : 1.0;
  // Ocultar desde Spine1 (pecho/hombros/cuello/cabeza) en 1ª persona -> al mirar abajo ves SOLO piernas, rodillas y botas, NUNCA el interior del torso!
  ['Spine1', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder'].forEach((bn) => {
    if (ud.bones[bn]) ud.bones[bn].scale.setScalar(hideScale);
  });
  if (ud.skinnedMesh?.geometry) {
    applySwatHeadgearGroups(ud.skinnedMesh.geometry, ud.headgearMode || 'helmet_nvg', isFirstPerson);
  }
  if (ud.handSocket) ud.handSocket.visible = !isFirstPerson;
  if (ud.badge) ud.badge.visible = !isFirstPerson;
}

function setBoneOffset(ud, name, rx, ry, rz) {
  const b = ud.bones?.[name];
  const rq = ud.restQuats?.[name];
  if (!b || !rq) return;
  _eTmp.set(rx, ry, rz, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  b.quaternion.copy(rq).multiply(_qTmp);
}

// ===== SOLVER ANALÍTICO 2-BONE IK PARA AMBOS BRAZOS EN 3ª PERSONA =====
function rotateBoneWorldDir(bone, curDirWorld, targetDirWorld) {
  _qTmp.setFromUnitVectors(curDirWorld, targetDirWorld);
  bone.getWorldQuaternion(_qTmp2);
  _qTmp2.premultiply(_qTmp);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qTmp);
    _qTmp.invert();
    bone.quaternion.copy(_qTmp).multiply(_qTmp2);
  } else {
    bone.quaternion.copy(_qTmp2);
  }
  bone.updateMatrix();
  if (bone.parent) bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
  else bone.matrixWorld.copy(bone.matrix);
}

const _mBasis = new THREE.Matrix4();
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _wepRightDir = new THREE.Vector3();
const _wepLeftDir  = new THREE.Vector3();
const _wepUpVec    = new THREE.Vector3();
const _qHandWorld  = new THREE.Quaternion();
const _qParentInv  = new THREE.Quaternion();
const _qHandLocalInvTmp = new THREE.Quaternion();

function createHandLocalBasisInverses(bones) {
  const result = {};
  for (const side of ['Right', 'Left']) {
    const hand = bones?.[side + 'Hand'];
    const middle = bones?.[side + 'HandMiddle1'];
    const thumb = bones?.[side + 'HandThumb1'];
    if (!hand || !middle || !thumb) continue;
    hand.updateWorldMatrix(true, true);
    const middleWorld = middle.getWorldPosition(new THREE.Vector3());
    const thumbWorld = thumb.getWorldPosition(new THREE.Vector3());
    const fingerLocal = hand.worldToLocal(middleWorld).normalize();
    const thumbLocal = hand.worldToLocal(thumbWorld).projectOnPlane(fingerLocal).normalize();
    if (fingerLocal.lengthSq() < 1e-5 || thumbLocal.lengthSq() < 1e-5) continue;
    const palmLocal = new THREE.Vector3().crossVectors(thumbLocal, fingerLocal).normalize();
    if (palmLocal.lengthSq() < 1e-5) continue;
    const basis = new THREE.Matrix4().makeBasis(thumbLocal, fingerLocal, palmLocal);
    result[hand.name] = new THREE.Quaternion().setFromRotationMatrix(basis).invert();
  }
  return result;
}

function setBoneWorldQuaternion(bone, worldQuat) {
  if (!bone) return;
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParentInv).invert();
    bone.quaternion.copy(_qParentInv).multiply(worldQuat);
  } else {
    bone.quaternion.copy(worldQuat);
  }
  bone.updateMatrix();
  if (bone.parent) bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
  else bone.matrixWorld.copy(bone.matrix);
}

// Solver 2-Bone IK + Orientación Completa de Palma (3 ejes ortonormales exactos sobre Mixamo Hand!)
// handX/handY/handZ definen hacia dónde apuntan los ejes locales de la mano (+Y=dedos, +Z=palma, ±X=pulgar)
function solveTwoBoneArmIKFull(charRoot, upperBone, foreBone, handBone, midBone, targetWorld, handX, handY, handZ, poleLocal) {
  if (!upperBone || !foreBone || !handBone) return;
  upperBone.getWorldPosition(_vS);
  foreBone.getWorldPosition(_vE);
  handBone.getWorldPosition(_vW);

  const L1 = _vS.distanceTo(_vE);
  const L2 = _vE.distanceTo(_vW);
  if (L1 < 0.01 || L2 < 0.01) return;

  // Base ortonormal estable: proyectar el eje del pulgar fuera del eje de los dedos evita torsiones y muñecas invertidas.
  _vY.copy(handY).normalize();
  _vX.copy(handX).addScaledVector(_vY, -handX.dot(_vY));
  if (_vX.lengthSq() < 1e-5) _vX.crossVectors(_vY, handZ);
  _vX.normalize();
  _vZ.crossVectors(_vX, _vY).normalize();
  // El eje Z debe coincidir con la cara de la palma indicada por cada arma/mano.
  if (_vZ.dot(handZ) < 0) { _vX.negate(); _vZ.negate(); }
  _mBasis.makeBasis(_vX, _vY, _vZ);
  _qHandWorld.setFromRotationMatrix(_mBasis);
  const localHandCorrection = charRoot?.userData?.handLocalBasisInv?.[handBone.name];
  if (localHandCorrection) _qHandWorld.multiply(localHandCorrection);

  // El nodo del arma representa el centro de agarre; desplazar solo media palma evita que la muñeca se aleje o estire.
  let palmLen = 0.038;
  if (midBone) {
    midBone.getWorldPosition(_vCur);
    palmLen = Math.min(0.054, Math.max(0.032, _vW.distanceTo(_vCur) * 0.66));
  }
  _vT.copy(targetWorld).addScaledVector(_vY, -palmLen).addScaledVector(_vZ, -0.010);

  const distRaw = _vS.distanceTo(_vT);
  const maxReach = (L1 + L2) * 0.985;
  const minReach = Math.abs(L1 - L2) + 0.025;
  const d = Math.max(minReach, Math.min(maxReach, distRaw));

  _vDir.subVectors(_vT, _vS).normalize();

  _vP.copy(poleLocal).applyMatrix4(charRoot.matrixWorld);
  _vPerp.subVectors(_vP, _vS);
  _vPerp.addScaledVector(_vDir, -_vPerp.dot(_vDir));
  if (_vPerp.lengthSq() < 1e-5) _vPerp.set(0, -1, 0);
  _vPerp.normalize();

  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _vElbow.copy(_vS).addScaledVector(_vDir, cosA * L1).addScaledVector(_vPerp, sinA * L1);

  // 1) Brazo superior
  _vCur.subVectors(_vE, _vS).normalize();
  _vDes.subVectors(_vElbow, _vS).normalize();
  rotateBoneWorldDir(upperBone, _vCur, _vDes);
  foreBone.updateMatrix(); foreBone.matrixWorld.multiplyMatrices(upperBone.matrixWorld, foreBone.matrix);
  handBone.updateMatrix(); handBone.matrixWorld.multiplyMatrices(foreBone.matrixWorld, handBone.matrix);

  // 2) Antebrazo
  foreBone.getWorldPosition(_vE);
  handBone.getWorldPosition(_vW);
  _vCur.subVectors(_vW, _vE).normalize();
  _vDes.subVectors(_vT, _vE).normalize();
  rotateBoneWorldDir(foreBone, _vCur, _vDes);

  handBone.updateMatrix(); handBone.matrixWorld.multiplyMatrices(foreBone.matrixWorld, handBone.matrix);
  // 3) Fijar rotación exacta de 3 ejes de la mano (palma + pulgar + dedos abrazando el arma!)
  setBoneWorldQuaternion(handBone, _qHandWorld);
}

// Polos de codo diferenciados: relajados junto al cuerpo en reposo -> postura táctica firme al apuntar
const _poleIdleR    = new THREE.Vector3(-0.66, 0.90, -0.22);
const _poleIdleL    = new THREE.Vector3( 0.86, 0.96,  0.24);
const _poleSmgIdleL = new THREE.Vector3( 0.96, 1.00,  0.34);
const _poleAimR     = new THREE.Vector3(-0.74, 1.06, -0.16);
const _poleAimL     = new THREE.Vector3( 0.66, 0.92,  0.18);
const _polePistolL  = new THREE.Vector3( 0.56, 0.94,  0.12);
const _poleMinigunL = new THREE.Vector3( 0.68, 1.38,  0.16);
const _poleBlendR   = new THREE.Vector3();
const _poleBlendL   = new THREE.Vector3();
const _gripWorld    = new THREE.Vector3();

function animationBlend(dt, rate) {
  return 1 - Math.exp(-Math.max(0, Math.min(0.1, dt || 0)) * rate);
}
function smooth01(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}
function reloadFingerOpen(progress) {
  const p = Math.max(0, Math.min(1, progress || 0));
  if (p < 0.26) return 0.78 * smooth01(p / 0.26);
  if (p < 0.44) return 0.78;
  if (p < 0.72) return 0.78 - 0.48 * smooth01((p - 0.44) / 0.28);
  if (p < 0.92) return 0.30;
  return 0.30 * (1 - smooth01((p - 0.92) / 0.08));
}
function applyCharacterHandPose(ud, rightOpen = 0, leftOpen = 0, trigger = 0) {
  if (!ud?.fingerGripQuats || !ud?.fingerNeutralQuats) return;
  const r = Math.max(0, Math.min(1, rightOpen));
  const l = Math.max(0, Math.min(1, leftOpen));
  const trig = Math.max(0, Math.min(1, trigger));
  for (const name of (ud.fingerBoneNames || [])) {
    const gripQ = ud.fingerGripQuats[name];
    if (!gripQ) continue;
    const bone = ud.bones?.[name];
    const neutralQ = ud.fingerNeutralQuats[name];
    if (!bone || !neutralQ) continue;
    const open = name.startsWith('Right') ? r : l;
    bone.quaternion.copy(gripQ).slerp(neutralQ, open);
    const triggerQ = ud.fingerTriggerQuats?.[name];
    if (triggerQ && trig > 0) bone.quaternion.slerp(triggerQ, trig * (1 - open * 0.45));
  }
}
const _foreWorld    = new THREE.Vector3();
const _muzWorld     = new THREE.Vector3();
const _wepFwdDir    = new THREE.Vector3();
const _hxR = new THREE.Vector3();
const _hyR = new THREE.Vector3();
const _hzR = new THREE.Vector3();
const _hxL = new THREE.Vector3();
const _hyL = new THREE.Vector3();
const _hzL = new THREE.Vector3();
const _rTarget = new THREE.Vector3();
const _lTarget = new THREE.Vector3();
const _magWorld = new THREE.Vector3();
const _pouchWorld = new THREE.Vector3();
const _cockWorld = new THREE.Vector3();
const _boltWorld = new THREE.Vector3();

export function triggerCharacterMuzzleFlash(charRoot) {
  const ud = charRoot?.userData;
  if (!ud) return;
  ud.flashTimer = 0.055;
  ud.recoilKick = 1.0;
  ud.aimHoldTimer = 0.95; // Mantiene postura de disparo y regresa suave a reposo al terminar
}

export function getCharacterMuzzleWorldPos(charRoot, outVec) {
  const muz = charRoot?.userData?.currentWep?.userData?.muzzleNode;
  if (muz) {
    charRoot.updateMatrixWorld(true);
    return muz.getWorldPosition(outVec);
  }
  return outVec.copy(charRoot.position).add(new THREE.Vector3(0, 1.35, 0));
}

// Helper interno: actualiza las piezas 3D del arma (cargador, tapa LMG, cinta, cañón recortada, tambor) y devuelve target de mano izq para 2-Bone IK en 3ª persona!
function apply3PWeaponReloadParts(charRoot, ud, wUd, spec, rp) {
  const invS = 1 / Math.max(0.0001, wUd.normScale || 0.01);
  const magMesh = wUd.magMesh, magRest = wUd.magRestPos;
  const topMesh = wUd.topMesh, topRest = wUd.topRestRot;
  const beltMesh = wUd.beltMesh, beltRest = wUd.beltRestPos;
  const barrelMesh = wUd.barrelMesh, barrelRest = wUd.barrelRestRot;

  if (rp <= 0 || rp >= 1) {
    if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); magMesh.rotation.copy(wUd.magRestRot); }
    if (topMesh && topRest) topMesh.rotation.copy(topRest);
    if (beltMesh && beltRest) { beltMesh.position.copy(beltRest); beltMesh.rotation.copy(wUd.beltRestRot); beltMesh.visible = true; }
    if (barrelMesh && barrelRest && spec?.reloadStyle === 'break_action') barrelMesh.rotation.copy(barrelRest);
    return null;
  }

  const style = spec?.reloadStyle || 'rifle_mag';
  // Puntos clave en espacio mundial del arma y del cinturón/chaleco del operador
  charRoot.updateMatrixWorld(true);
  _pouchWorld.set(0.16, 1.02 - (ud.lastCrouch || 0) * 0.28, 0.14).applyMatrix4(charRoot.matrixWorld);
  _magWorld.copy(_gripWorld).addScaledVector(_wepFwdDir, spec?.slot === 2 ? -0.01 : 0.09).addScaledVector(_wepUpVec, -0.06);
  _cockWorld.copy(_gripWorld).addScaledVector(_wepFwdDir, spec?.slot === 2 ? 0.02 : 0.08).addScaledVector(_wepUpVec, 0.065);

  if (style === 'lmg_belt') {
    let coverOpen = 0;
    if (rp < 0.16) {
      coverOpen = rp / 0.16;
      _lTarget.lerpVectors(_foreWorld, _cockWorld, coverOpen);
    } else if (rp < 0.34) {
      coverOpen = 1;
      const k = (rp - 0.16) / 0.18;
      _lTarget.copy(_cockWorld).addScaledVector(_wepLeftDir, k * 0.16);
      if (beltMesh && beltRest) { beltMesh.visible = k < 0.85; beltMesh.position.set(beltRest.x + k * 0.14, beltRest.y + 0.04, beltRest.z); }
    } else if (rp < 0.64) {
      coverOpen = 1;
      if (beltMesh) beltMesh.visible = false;
      const k = (rp - 0.34) / 0.30;
      const drop = Math.sin(k * Math.PI);
      if (magMesh && magRest) magMesh.position.y = magRest.y - drop * 0.22 * invS;
      _lTarget.lerpVectors(_magWorld, _pouchWorld, drop);
    } else if (rp < 0.80) {
      coverOpen = 1;
      if (magMesh && magRest) magMesh.position.copy(magRest);
      const k = (rp - 0.64) / 0.16;
      if (beltMesh && beltRest) { beltMesh.visible = true; beltMesh.position.set(beltRest.x + (1 - k) * 0.12, beltRest.y, beltRest.z); }
      _lTarget.lerpVectors(_pouchWorld, _cockWorld, k);
    } else {
      if (beltMesh && beltRest) { beltMesh.visible = true; beltMesh.position.copy(beltRest); }
      const k = (rp - 0.80) / 0.20;
      coverOpen = Math.max(0, 1 - k * 2.2);
      _lTarget.lerpVectors(_cockWorld, _foreWorld, k);
    }
    if (topMesh && topRest) topMesh.rotation.x = topRest.x + coverOpen * 1.25;
    return _lTarget;
  }

  if (style === 'break_action') {
    const open = rp < 0.22 ? rp / 0.22 : (rp < 0.78 ? 1 : (1 - rp) / 0.22);
    if (barrelMesh && barrelRest) barrelMesh.rotation.x = barrelRest.x + open * 0.72;
    const wave = (rp > 0.22 && rp < 0.78) ? Math.sin(((rp - 0.22) / 0.56) * Math.PI * 2) * 0.5 + 0.5 : 0;
    _lTarget.lerpVectors(_pouchWorld, _cockWorld, wave);
    return _lTarget;
  }

  if (style === 'pump_shell') {
    // SPAS-12 uno-a-uno: mano izq va del cinturón al puerto de carga inferior repetidamente!
    const wave = Math.sin(rp * Math.PI);
    _lTarget.lerpVectors(_pouchWorld, _magWorld, wave);
    return _lTarget;
  }

  if (style === 'p90_top') {
    const lift = Math.sin(rp * Math.PI);
    if (magMesh && magRest) magMesh.position.y = magRest.y + lift * 0.14 * invS;
    _lTarget.copy(_cockWorld).addScaledVector(_wepUpVec, lift * 0.12);
    return _lTarget;
  }

  if (style === 'revolver') {
    const open = rp < 0.22 ? rp / 0.22 : (rp < 0.78 ? 1 : (1 - rp) / 0.22);
    if (magMesh && magRest) magMesh.position.x = magRest.x + open * 0.035 * invS;
    const wave = (rp > 0.22 && rp < 0.78) ? Math.sin(((rp - 0.22) / 0.56) * Math.PI) : 0;
    _lTarget.lerpVectors(_pouchWorld, _cockWorld, wave);
    return _lTarget;
  }

  // RIFLES, SMG y PISTOLAS en 3ª persona:
  // 1) Agarra cargador y lo suelta al suelo (cae el cargador 3D real!) ->
  // 2) Mano baja al portacargador del chaleco/bolsillo y saca uno NUEVO ->
  // 3) Sube el cargador nuevo al arma y lo encaja -> 4) Amartilla arriba y vuelve!
  if (rp < 0.26) {
    const k = rp / 0.26;
    const drop = Math.max(0, (k - 0.30) / 0.70);
    if (magMesh && magRest) {
      magMesh.visible = k < 0.62;
      magMesh.position.y = magRest.y - drop * 0.16 * invS;
    }
    _lTarget.lerpVectors(_foreWorld, _magWorld, Math.min(1, k * 2.2));
  } else if (rp < 0.44) {
    // Mano baja vacía al portacargador del chaleco/bolsillo para sacar el cargador nuevo
    const k = (rp - 0.26) / 0.18;
    if (magMesh) magMesh.visible = false;
    _lTarget.lerpVectors(_magWorld, _pouchWorld, k);
  } else if (rp < 0.72) {
    // Saca el cargador nuevo desde el bolsillo/portacargador y lo inserta directo en el arma!
    const k = (rp - 0.44) / 0.28;
    const seat = Math.min(1, k * 1.12);
    if (magMesh && magRest) {
      magMesh.visible = k > 0.08;
      magMesh.position.y = magRest.y - (1 - seat) * 0.26 * invS;
    }
    _lTarget.lerpVectors(_pouchWorld, _magWorld, seat);
  } else if (rp < 0.92) {
    if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); }
    const k = (rp - 0.72) / 0.20;
    const pull = Math.sin(k * Math.PI) * 0.065;
    _lTarget.copy(_cockWorld).addScaledVector(_wepFwdDir, -pull);
  } else {
    if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); }
    const k = (rp - 0.92) / 0.08;
    _lTarget.lerpVectors(_cockWorld, _foreWorld, k);
  }
  return _lTarget;
}


// ===== MUÑECO DE TRAPO (RAGDOLL) PARA JUGADORES CAÍDOS (SIN DESAPARECER AL MORIR!) =====
export function triggerSwatRagdoll(charRoot, impulseDir = null) {
  const ud = charRoot?.userData;
  if (!ud || ud.ragdoll) return;
  const sideSign = Math.random() < 0.5 ? -1 : 1;
  const fallBack = Math.random() < 0.55; // 55% cae de espaldas, 45% boca abajo
  const dx = impulseDir?.x || (Math.random() - 0.5) * 0.6;
  const dz = impulseDir?.z || (Math.random() - 0.5) * 0.6;
  const dLen = Math.hypot(dx, dz) || 1;
  ud.ragdoll = {
    active: true,
    t: 0,
    vx: (dx / dLen) * (1.8 + Math.random() * 1.4),
    vy: 1.9 + Math.random() * 1.1,
    vz: (dz / dLen) * (1.8 + Math.random() * 1.4),
    fallBack,
    targetPitch: fallBack ? -1.48 : 1.46,
    targetRoll: sideSign * (0.14 + Math.random() * 0.28),
    curPitch: ud.model ? ud.model.rotation.x : 0,
    curRoll: 0,
    pitchVel: fallBack ? -3.4 : 3.4,
    rollVel: sideSign * (1.2 + Math.random() * 1.2),
    bounceCount: 0,
    settled: false,
    seed: Math.random() * 10,
    limbSplay: {
      headY: sideSign * (0.45 + Math.random() * 0.42),
      headX: fallBack ? -0.28 : 0.35,
      armLX: fallBack ? (-0.35 - Math.random() * 0.55) : (-1.65 - Math.random() * 0.55),
      armLZ: -(0.55 + Math.random() * 0.65),
      armRX: fallBack ? (-0.25 - Math.random() * 0.65) : (-1.45 - Math.random() * 0.55),
      armRZ:  (0.55 + Math.random() * 0.65),
      foreL: -(0.35 + Math.random() * 0.65),
      foreR: -(0.35 + Math.random() * 0.65),
      legLZ: -(0.14 + Math.random() * 0.22),
      legRZ:  (0.14 + Math.random() * 0.22),
      kneeL: -(0.15 + Math.random() * 0.45),
      kneeR: -(0.15 + Math.random() * 0.45)
    }
  };
  applyCharacterHandPose(ud, 0.48, 0.56, 0);
  if (ud.handSocket) ud.handSocket.visible = false;
  if (ud.contactShadow) ud.contactShadow.scale.setScalar(1.35);
}

export function clearSwatRagdoll(charRoot) {
  const ud = charRoot?.userData;
  if (!ud) return;
  ud.ragdoll = null;
  ud.downedBlend = 0;
  if (ud.model) {
    ud.model.rotation.set(0, 0, 0);
    ud.model.position.set(0, ud.baseModelY, 0);
  }
  if (ud.contactShadow) ud.contactShadow.scale.setScalar(1.0);
  if (ud.handSocket && !ud.fpBodyOnly) ud.handSocket.visible = true;
}

export function updateSwatRagdoll(charRoot, dt, physics = null) {
  const ud = charRoot?.userData;
  const rg = ud?.ragdoll;
  if (!rg || !ud.model) return;
  rg.t += dt;

  // Física traslacional (gravedad, rebote y colisión con muros)
  if (!rg.settled) {
    rg.vy -= 22.0 * dt;
    charRoot.position.x += rg.vx * dt;
    charRoot.position.y += rg.vy * dt;
    charRoot.position.z += rg.vz * dt;
    if (charRoot.position.y <= 0) {
      charRoot.position.y = 0;
      if (rg.vy < -1.4 && rg.bounceCount < 2) {
        rg.vy = -rg.vy * 0.24;
        rg.pitchVel += (rg.fallBack ? -1.4 : 1.4);
        rg.bounceCount++;
      } else {
        rg.vy = 0;
      }
      rg.vx *= Math.exp(-7.5 * dt);
      rg.vz *= Math.exp(-7.5 * dt);
    } else {
      rg.vx *= Math.exp(-1.2 * dt);
      rg.vz *= Math.exp(-1.2 * dt);
    }

    if (physics?.resolveCircleStatic) {
      const tmp = { x: charRoot.position.x, z: charRoot.position.z };
      physics.resolveCircleStatic(tmp, 0.48);
      charRoot.position.x = tmp.x;
      charRoot.position.z = tmp.z;
    }

    // Dinámica angular resorte-amortiguador al caer al piso (impacto + rebote flácido!)
    const kSpring = 26.0, kDamp = 6.2;
    rg.pitchVel += ((rg.targetPitch - rg.curPitch) * kSpring - rg.pitchVel * kDamp) * dt;
    rg.rollVel  += ((rg.targetRoll  - rg.curRoll)  * kSpring - rg.rollVel  * kDamp) * dt;
    rg.curPitch += rg.pitchVel * dt;
    rg.curRoll  += rg.rollVel * dt;

    if (rg.t > 2.4 && Math.abs(rg.vx) < 0.04 && Math.abs(rg.vz) < 0.04 && Math.abs(rg.pitchVel) < 0.05) {
      rg.settled = true;
    }
  }

  const dropFrac = Math.min(1, Math.abs(rg.curPitch) / 1.45);
  ud.model.rotation.set(rg.curPitch, 0, rg.curRoll);
  ud.model.position.set(0, ud.baseModelY * (1 - dropFrac) + 0.14 * dropFrac, (rg.fallBack ? 0.34 : -0.34) * dropFrac);

  // Extremidades y cabeza flácidas con ligero rebote elástico al golpear el piso
  const flop = Math.exp(-rg.t * 2.8) * Math.sin(rg.t * 11.5 + rg.seed) * 0.24;
  const s = rg.limbSplay;
  setBoneOffset(ud, 'Hips',   0, 0, rg.curRoll * 0.3);
  setBoneOffset(ud, 'Spine',  (rg.fallBack ? -0.14 : 0.12) + flop * 0.3, s.headY * 0.15, 0);
  setBoneOffset(ud, 'Spine1', (rg.fallBack ? -0.12 : 0.14) + flop * 0.3, s.headY * 0.20, 0);
  setBoneOffset(ud, 'Neck',   s.headX * 0.5 + flop * 0.5, s.headY * 0.55, s.headY * 0.25);
  setBoneOffset(ud, 'Head',   s.headX * 0.6 + flop * 0.6, s.headY * 0.55, s.headY * 0.35);

  setBoneOffset(ud, 'LeftArm',      s.armLX + flop, 0, s.armLZ);
  setBoneOffset(ud, 'LeftForeArm',  s.foreL + flop * 0.6, 0, 0);
  setBoneOffset(ud, 'RightArm',     s.armRX - flop, 0, s.armRZ);
  setBoneOffset(ud, 'RightForeArm', s.foreR - flop * 0.6, 0, 0);

  setBoneOffset(ud, 'LeftUpLeg',  (rg.fallBack ? 0.12 : -0.08) + flop * 0.35, 0, s.legLZ);
  setBoneOffset(ud, 'LeftLeg',    s.kneeL, 0, 0);
  setBoneOffset(ud, 'LeftFoot',   0.24, 0, 0);
  setBoneOffset(ud, 'RightUpLeg', (rg.fallBack ? 0.08 : -0.12) - flop * 0.35, 0, s.legRZ);
  setBoneOffset(ud, 'RightLeg',   s.kneeR, 0, 0);
  setBoneOffset(ud, 'RightFoot',  0.24, 0, 0);

  if (ud.handSocket) ud.handSocket.visible = false;
}

export function animateSwatCharacter(charRoot, speedNorm, dt, grounded = true, firing = false, aiming = false, aimPitch = 0, fwdNorm = 1, strafeNorm = 0, crouchBlend = 0, skipIK = false, reloadProg = 0, inspectProg = 0, boltProg = 0, turnRate = 0, downed = false) {
  const ud = charRoot?.userData;
  if (!ud || !ud.bones || !ud.restQuats) return;

  ud.idlePhase += dt * 2.1;
  // Detectar aterrizaje tras salto para compresión natural de rodillas y cadera
  if (ud.wasGrounded === false && grounded) ud.landDip = 1.0;
  ud.wasGrounded = grounded;
  ud.landDip = Math.max(0, (ud.landDip || 0) - dt * 5.5);
  const landComp = ud.landDip * ud.landDip;

  const targetBlend = grounded ? Math.min(1, speedNorm * 1.12) : 0;
  ud.moveBlend += (targetBlend - ud.moveBlend) * animationBlend(dt, 11);
  ud.turnSmooth = (ud.turnSmooth || 0) + (Math.max(-1, Math.min(1, turnRate || 0)) - (ud.turnSmooth || 0)) * animationBlend(dt, 9);
  if (firing) triggerCharacterMuzzleFlash(charRoot);
  ud.recoilKick = (ud.recoilKick || 0) * Math.exp(-Math.max(0, dt) * 10.0);
  ud.flashTimer = Math.max(0, (ud.flashTimer || 0) - dt);
  ud.aimHoldTimer = Math.max(0, (ud.aimHoldTimer || 0) - dt);

  const isReloading = reloadProg > 0 && reloadProg < 1;
  const isInspecting = !isReloading && inspectProg > 0 && inspectProg < 1;
  const isBolting = !isReloading && !isInspecting && boltProg > 0 && boltProg < 1;

  const wantAim = (!isReloading && !isInspecting && (aiming || ud.aimHoldTimer > 0)) ? 1.0 : 0.0;
  const aimRate = wantAim > ud.aimBlend ? 12.0 : 4.8;
  ud.aimBlend += (wantAim - ud.aimBlend) * animationBlend(dt, aimRate);

  const a = ud.aimBlend;
  const c = Math.max(0, Math.min(1, crouchBlend || 0));

  // ===== ANIMACIÓN TÁCTICA MEJORADA DE ARRASTRE AL ESTAR DERRIBADO (SOLO PISTOLA EN MANO DERECHA) =====
  if (ud.ragdoll) return;
  ud.downedBlend = (ud.downedBlend || 0) + ((downed ? 1 : 0) - (ud.downedBlend || 0)) * animationBlend(dt, 8.5);
  ud.triggerPulse = firing ? 1 : Math.max(0, (ud.triggerPulse || 0) - dt * 7.5);
  const reloadOpen = isReloading ? reloadFingerOpen(reloadProg) : 0;
  const inspectOpen = isInspecting ? Math.sin(inspectProg * Math.PI) : 0;
  const boltOpen = (isBolting && ud.currentSpec?.isBoltAction)
    ? 0.42 * smooth01((boltProg - 0.12) / 0.18) * (1 - smooth01((boltProg - 0.68) / 0.18)) : 0;
  applyCharacterHandPose(
    ud,
    Math.max(inspectOpen * 0.22, boltOpen, ud.downedBlend * 0.12),
    Math.max(reloadOpen, inspectOpen * 0.46, ud.downedBlend * 0.08),
    ud.triggerPulse * 0.9
  );
  if (ud.downedBlend > 0.04) {
    const db = ud.downedBlend;
    const crawlMove = Math.min(1, speedNorm * 2.4);
    if (downed && crawlMove > 0.06) ud.animPhase += dt * (4.2 + crawlMove * 2.8);
    const cp = ud.animPhase;
    const sC = Math.sin(cp), cC = Math.cos(cp);
    const breathC = Math.sin(ud.idlePhase * 1.4);

    if (ud.model) {
      ud.model.rotation.x = db * 1.36;
      ud.model.rotation.z = db * (0.14 + sC * 0.06 * crawlMove); // Apoyo natural sobre costado/antebrazo izquierdo
      ud.model.position.y = ud.baseModelY * (1 - db) + (0.17 + Math.abs(cC) * 0.025 * crawlMove) * db;
      ud.model.position.z = -0.34 * db;
    }
    if (downed) {
      // Cadera y columna con torsión orgánica de arrastre + torso levemente erguido mirando al frente
      setBoneOffset(ud, 'Hips',   0.04, sC * 0.16 * crawlMove, sC * 0.09 * crawlMove);
      setBoneOffset(ud, 'Spine', -0.26 - breathC * 0.025, -sC * 0.14 * crawlMove, -0.08);
      setBoneOffset(ud, 'Spine1', -0.30 - breathC * 0.02, -0.10 - sC * 0.08 * crawlMove, -0.06);
      const pLook = Math.max(-0.45, Math.min(0.45, -(aimPitch || 0) * 0.45));
      setBoneOffset(ud, 'Neck',  -0.46 + pLook * 0.5, 0.06, 0);
      setBoneOffset(ud, 'Head',  -0.36 + pLook * 0.5, 0.06 + Math.sin(ud.idlePhase * 0.7) * 0.08, 0);

      // Piernas con empuje alternado real de rodilla y bota contra el suelo
      const pullL = Math.max(0, sC) * crawlMove;
      const pullR = Math.max(0, -sC) * crawlMove;
      setBoneOffset(ud, 'LeftUpLeg',  0.22 + pullL * 0.52, -0.10, -0.18 - pullL * 0.16);
      setBoneOffset(ud, 'LeftLeg',   -0.28 - pullL * 0.78, 0, 0);
      setBoneOffset(ud, 'LeftFoot',   0.38 + pullL * 0.25, 0, 0);
      setBoneOffset(ud, 'RightUpLeg', 0.22 + pullR * 0.52,  0.10,  0.18 + pullR * 0.16);
      setBoneOffset(ud, 'RightLeg',  -0.28 - pullR * 0.78, 0, 0);
      setBoneOffset(ud, 'RightFoot',  0.38 + pullR * 0.25, 0, 0);

      // Brazo izquierdo apoyado adelante jalando el cuerpo en ciclos fluidos
      setBoneOffset(ud, 'LeftArm',     -1.78 + sC * 0.48 * crawlMove, 0.18, -0.32 - Math.max(0, cC) * 0.14 * crawlMove);
      setBoneOffset(ud, 'LeftForeArm', -0.92 - Math.max(0, -cC) * 0.48 * crawlMove, 0.25, 0);
      setBoneOffset(ud, 'LeftHand',     0.20, 0, 0);

      // Mano derecha sostiene la PISTOLA apuntando al frente con IK 2-Bone!
      const showPistol = !ud.fpBodyOnly && ud.currentWep && ud.currentSpec?.slot === 2;
      if (ud.handSocket) {
        ud.handSocket.visible = !!showPistol;
        if (showPistol) {
          const recZ = (ud.recoilKick || 0) * 0.032;
          const recX = (ud.recoilKick || 0) * 0.14;
          ud.handSocket.position.set(-0.15 + sC * 0.015 * crawlMove, 0.36 + breathC * 0.01, 0.48 - recZ);
          _eTmp.set(Math.max(-0.55, Math.min(0.45, -(aimPitch || 0))) - recX, 0.04, 0, 'XYZ');
          ud.handSocket.quaternion.setFromEuler(_eTmp);

          ['RightArm', 'RightForeArm', 'RightHand'].forEach((bn) => {
            if (ud.bones[bn] && ud.restQuats[bn]) ud.bones[bn].quaternion.copy(ud.restQuats[bn]);
          });
          charRoot.updateMatrixWorld(true);
          const wUd = ud.currentWep.userData;
          if (wUd?.gripNode && wUd?.muzzleNode) {
            wUd.gripNode.getWorldPosition(_gripWorld);
            wUd.muzzleNode.getWorldPosition(_muzWorld);
            _wepFwdDir.subVectors(_muzWorld, _gripWorld).normalize();
            _wepUpVec.set(0, 1, 0).applyQuaternion(ud.handSocket.getWorldQuaternion(_qTmp)).normalize();
            _wepLeftDir.crossVectors(_wepUpVec, _wepFwdDir).normalize();
            _wepRightDir.copy(_wepLeftDir).negate();
            _wepUpVec.crossVectors(_wepFwdDir, _wepLeftDir).normalize();
            _hxR.copy(_wepUpVec); _hyR.copy(_wepFwdDir); _hzR.copy(_wepLeftDir);
            _rTarget.copy(_gripWorld).addScaledVector(_wepRightDir, 0.008);
            _poleBlendR.set(-0.62, 0.26, 0.14);
            solveTwoBoneArmIKFull(charRoot, ud.bones.RightArm, ud.bones.RightForeArm, ud.bones.RightHand, ud.bones.RightHandMiddle1, _rTarget, _hxR, _hyR, _hzR, _poleBlendR);
          }
        }
      }
      if (!showPistol) {
        setBoneOffset(ud, 'RightArm',     -1.65 - sC * 0.40 * crawlMove, -0.15, 0.30);
        setBoneOffset(ud, 'RightForeArm', -0.82 - Math.max(0, cC) * 0.42 * crawlMove, -0.20, 0);
      }
      return;
    }
  } else if (ud.model) {
    ud.model.rotation.set(0, 0, 0);
    ud.model.position.z = 0;
  }
  if (ud.handSocket && !ud.fpBodyOnly) ud.handSocket.visible = true;
  ud.lastCrouch = c;
  const st = ud.stanceCfg || getWeapon3PStance(ud.currentSpec);

  const flashMesh = ud.currentWep?.userData?.flashMesh;
  if (flashMesh) {
    const showF = ud.flashTimer > 0 && !ud.fpBodyOnly;
    flashMesh.visible = showF;
    if (showF) {
      flashMesh.rotation.z += dt * 48;
      flashMesh.scale.setScalar(0.85 + Math.random() * 0.45);
    }
  }

  const barrel3p = ud.currentWep?.userData?.barrelMesh;
  if (barrel3p && ud.currentSpec?.id === 'minigun' && (firing || ud.recoilKick > 0.1)) {
    barrel3p.rotation.z += dt * 26;
  }

  const dirSign = fwdNorm < -0.18 ? -1 : 1;
  const cycleRate = (5.8 + Math.min(1.5, speedNorm) * 4.2) * (1 - c * 0.18);
  if (speedNorm > 0.04 && grounded) {
    ud.animPhase += dt * cycleRate * dirSign;
  }
  ud.strafeSmooth = (ud.strafeSmooth || 0) + (Math.max(-1, Math.min(1, strafeNorm)) - (ud.strafeSmooth || 0)) * animationBlend(dt, 8);
  const strf = ud.strafeSmooth;

  const m = ud.moveBlend;
  const ph = ud.animPhase;
  const sL = Math.sin(ph);
  const sR = Math.sin(ph + Math.PI);
  const cL = Math.cos(ph);
  const cR = Math.cos(ph + Math.PI);
  const breath = Math.sin(ud.idlePhase);
  const isSprint = Math.max(0, speedNorm - 1.05) * (1 - c);

  const stride = (0.36 + Math.min(0.24, Math.max(0, speedNorm - 0.65) * 0.26)) * (dirSign < 0 ? 0.78 : 1.0) * (1 - c * 0.22);
  // Rango vertical completo (-1.34 rad mirando directo a tus pies hasta +1.12 rad arriba) — SIEMPRE activo para que los demás te vean bajar/subir el arma!
  const pitchClamped = Math.max(-1.34, Math.min(1.12, aimPitch || 0));

  const torsoBladeY = THREE.MathUtils.lerp(st.idleBladeY ?? -0.14, st.aimBladeY ?? -0.48, a) * (isInspecting ? 0.2 : 1.0);
  const torsoLeanX  = THREE.MathUtils.lerp(0.02, st.aimLeanX ?? 0.10, a) + c * 0.18;

  let bodyBobY = 0;
  if (!grounded) {
    bodyBobY = 0.04;
    ud.model.position.y = ud.baseModelY + bodyBobY;
    setBoneOffset(ud, 'LeftUpLeg',   0.46, 0, 0);
    setBoneOffset(ud, 'LeftLeg',    -0.72, 0, 0);
    setBoneOffset(ud, 'LeftFoot',   -0.18, 0, 0);
    setBoneOffset(ud, 'RightUpLeg', -0.12, 0, 0);
    setBoneOffset(ud, 'RightLeg',   -0.48, 0, 0);
    setBoneOffset(ud, 'RightFoot',  -0.22, 0, 0);
    setBoneOffset(ud, 'Hips',        0.03, torsoBladeY * 0.22, 0);
    setBoneOffset(ud, 'Spine',       0.06 + torsoLeanX * 0.45, torsoBladeY * 0.38, 0);
    setBoneOffset(ud, 'Spine1',      0.03 + torsoLeanX * 0.45 - ud.recoilKick * 0.08, torsoBladeY * 0.34, 0);
  } else {
    // AGACHADO PERFECTO: quieto = escalonado firme; caminando = paso sigiloso fluido y parejo sin hundirse en el piso!
    const crouchDrop = -0.225 * c * (1 - m * 0.14) - 0.095 * landComp;
    const bobAmp = (0.025 + isSprint * 0.022) * (1 - c * 0.25);
    bodyBobY = Math.abs(Math.sin(ph)) * bobAmp * m + breath * 0.005 * (1 - m) + crouchDrop;
    ud.model.position.y = ud.baseModelY + bodyBobY;

    const rawSwL = Math.max(0, -cL);
    const rawSwR = Math.max(0, -cR);
    const lSwing = rawSwL * rawSwL * (3 - 2 * rawSwL);
    const rSwing = rawSwR * rawSwR * (3 - 2 * rawSwR);

    // Transición limpia de agachado quieto (escalonado) a caminata agachada simétrica y fluida
    const cStill = c * (1 - m);
    const cWalk  = c * m;
    const cThighLX =  0.94 * cStill + 0.66 * cWalk, cThighLY =  0.05 * c, cThighLZ = +0.04 * c;
    const cThighRX =  0.42 * cStill + 0.78 * cWalk, cThighRY = -0.05 * c, cThighRZ = -0.04 * c;
    const cKneeLX  = -1.12 * cStill - 1.12 * cWalk;
    const cKneeRX  = -1.52 * cStill - 1.26 * cWalk;
    const cAnkleLX =  0.18 * cStill + 0.44 * cWalk, cAnkleLZ = -0.04 * c;
    const cAnkleRX =  0.85 * cStill + 0.48 * cWalk, cAnkleRZ = +0.04 * c;

    // Sin desplazamiento de piernas al apuntar quieto parado (ambas piernas firmes en su sitio!)
    const standWalkL = (sL * stride + lSwing * 0.09 - 0.03) * m * (1 - c);
    const standWalkR = (sR * stride + rSwing * 0.09 + 0.06) * m * (1 - c);
    const crouchWalkL = (sL * 0.36 + lSwing * 0.14) * cWalk;
    const crouchWalkR = (sR * 0.36 + rSwing * 0.14) * cWalk;

    const lThigh = cThighLX + standWalkL + crouchWalkL;
    const rThigh = cThighRX + standWalkR + crouchWalkR;
    const lKnee  = cKneeLX  - (lSwing * (0.56 + isSprint * 0.30) + Math.max(0, sL) * 0.10 + 0.05) * m * (1 - c)
                            + (-lSwing * 0.34 + Math.max(0, sL) * 0.16) * cWalk;
    const rKnee  = cKneeRX  - (rSwing * (0.56 + isSprint * 0.30) + Math.max(0, sR) * 0.10 + 0.05) * m * (1 - c)
                            + (-rSwing * 0.34 + Math.max(0, sR) * 0.16) * cWalk;
    const lAnkle = cAnkleLX + (cL * 0.22 - lSwing * 0.14) * m * (1 - c) + (cL * 0.18 - lSwing * 0.14) * cWalk;
    const rAnkle = cAnkleRX + (cR * 0.22 - rSwing * 0.14) * m * (1 - c) + (cR * 0.18 - rSwing * 0.14) * cWalk;
    const strfLeg = strf * 0.08 * m;

    setBoneOffset(ud, 'LeftUpLeg',  lThigh, cThighLY + strf * 0.09 * m, cThighLZ - 0.015 * m + strfLeg * sL);
    setBoneOffset(ud, 'LeftLeg',    lKnee,  0, 0);
    setBoneOffset(ud, 'LeftFoot',   lAnkle, 0, cAnkleLZ);
    setBoneOffset(ud, 'RightUpLeg', rThigh, cThighRY + strf * 0.09 * m, cThighRZ + 0.015 * m + strfLeg * sR);
    setBoneOffset(ud, 'RightLeg',   rKnee,  0, 0);
    setBoneOffset(ud, 'RightFoot',  rAnkle, 0, cAnkleRZ);

    // COLUMNA SIN DOBLEZ EXAGERADA HACIA ATRÁS:
    // - En 1ª persona (fpBodyOnly): columna siempre erguida para no ver nunca el interior del torso!
    // - En reposo (a=0): apenas un gesto sutil (máx ±0.08 rad), el cuello y cabeza miran arriba/abajo!
    // - Al apuntar (a=1): al mirar ARRIBA tope suave (-0.12/-0.14 rad, NUNCA limbo!); al mirar ABAJO inclina limpio hacia tus pies (+0.28/+0.30 rad)!
    let spinePitch = 0, spine1Pitch = 0;
    if (!ud.fpBodyOnly) {
      const aimFactor = 0.20 + 0.80 * a;
      const rawP = -pitchClamped * aimFactor;
      spinePitch  = rawP < 0 ? Math.max(-0.11, rawP * 0.16) : Math.min(0.28, rawP * 0.26);
      spine1Pitch = rawP < 0 ? Math.max(-0.13, rawP * 0.18) : Math.min(0.30, rawP * 0.28);
    }
    const runLean = (0.045 + isSprint * 0.13) * m * dirSign + landComp * 0.10;
    const strafeBank = -strf * 0.055 * m + ud.turnSmooth * 0.05 * m;
    setBoneOffset(ud, 'Hips',   0.025 * m + 0.05 * c + landComp * 0.06, sL * 0.072 * m - strf * 0.10 * m, -sL * 0.024 * m + strafeBank * 0.4);
    setBoneOffset(ud, 'Spine',  runLean * 0.55 + torsoLeanX * 0.55 + breath * 0.014 + spinePitch, -sL * 0.055 * m + torsoBladeY * 0.44 + strf * 0.06 * m + ud.turnSmooth * 0.05, strafeBank);
    setBoneOffset(ud, 'Spine1', runLean * 0.45 + torsoLeanX * 0.45 + breath * 0.010 - ud.recoilKick * 0.08 + spine1Pitch, -sL * 0.040 * m + torsoBladeY * 0.38 + ud.turnSmooth * 0.04, strafeBank * 0.4);
  }

  if (!ud.fpBodyOnly && ud.currentWep) {
    const nAim = st.neckAim || [0.14, 0.28, 0.18];
    const hAim = st.headAim || [0.03, 0.22, 0.05];
    const idleLook = Math.sin(ud.idlePhase * 0.55) * 0.05 * (1 - m) * (1 - a);
    const idleNeckY = -torsoBladeY * 0.50 * (1 - a);
    const idleHeadY = -torsoBladeY * 0.45 * (1 - a);
    const crouchHeadComp = -0.18 * c;
    // Al recargar o inspeccionar en 3P, la cabeza baja levemente mirando el arma!
    const relLookDown = isReloading ? Math.sin(reloadProg * Math.PI) * 0.22 : 0;
    const insLookDown = isInspecting ? Math.sin(inspectProg * Math.PI) * 0.18 : 0;
    const insLookSide = isInspecting ? Math.sin(inspectProg * Math.PI * 2) * 0.14 : 0;

    setBoneOffset(
      ud, 'Neck',
      (nAim[0] * a) + crouchHeadComp * 0.65 + relLookDown * 0.6 + insLookDown * 0.5 + Math.max(-0.32, Math.min(0.32, -pitchClamped * 0.30)),
      idleNeckY + (nAim[1] * a) + idleLook * 0.4 + insLookSide * 0.5,
      nAim[2] * a
    );
    setBoneOffset(
      ud, 'Head',
      -0.025 * m - breath * 0.01 + (hAim[0] * a) + crouchHeadComp * 0.35 + relLookDown * 0.5 + insLookDown * 0.5 + Math.max(-0.34, Math.min(0.32, -pitchClamped * 0.32)),
      idleHeadY + (hAim[1] * a) + idleLook * 0.6 + insLookSide * 0.5,
      hAim[2] * a
    );

    if (ud.handSocket) {
      ud.handSocket.position.lerpVectors(ud.idleSocketPos, ud.aimSocketPos, a);
      ud.handSocket.position.y += bodyBobY;
      ud.handSocket.position.z += c * 0.05;
      const sprPump = isSprint * (1 - a) * (isReloading || isInspecting ? 0 : 1);
      ud.handSocket.position.x += sL * (0.006 + sprPump * 0.022) * m * (1 - a * 0.6);
      ud.handSocket.position.y -= sprPump * 0.032 - Math.abs(cL) * sprPump * 0.016;
      ud.handSocket.position.z += sprPump * 0.025;
      ud.handSocket.quaternion.slerpQuaternions(ud.idleSocketQuat, ud.aimSocketQuat, a);
      if (sprPump > 0.02) {
        ud.handSocket.rotateY(sprPump * 0.16 + sL * sprPump * 0.08);
        ud.handSocket.rotateX(sprPump * 0.10);
      }

      // ANIMACIÓN 3ª PERSONA: INSPECCIÓN DE ARMA (levanta y gira ambos lados frente al pecho!)
      if (isInspecting) {
        const wv = Math.sin(inspectProg * Math.PI);
        const sideTwist = Math.sin(inspectProg * Math.PI * 2);
        ud.handSocket.position.x += 0.09 * wv;
        ud.handSocket.position.y += 0.14 * wv;
        ud.handSocket.position.z += 0.09 * wv;
        ud.handSocket.rotateY(0.32 * wv + sideTwist * 0.45);
        ud.handSocket.rotateX(-0.28 * wv);
        ud.handSocket.rotateZ(-0.52 * wv - sideTwist * 0.32);
      }

      // ANIMACIÓN 3ª PERSONA: RECARGA (inclina el arma frente al pecho para que se vea claro el cambio de cargador/tapa!)
      if (isReloading) {
        const rw = Math.sin(reloadProg * Math.PI);
        ud.handSocket.position.y += 0.06 * rw;
        ud.handSocket.position.z += 0.04 * rw;
        ud.handSocket.rotateX(-0.22 * rw);
        ud.handSocket.rotateZ(-0.42 * rw);
      }

      // En REPOSO (a=0) el arma apenas acompaña suavemente (máx ±12°); al APUNTAR/DISPARAR (a=1) pivotea 100% sobre la axila hacia arriba o tus pies!
      if (Math.abs(pitchClamped) > 0.002) {
        const pv = st.pivot || [-0.155, 1.29, 0.02];
        const pvX = pv[0], pvY = pv[1] + bodyBobY, pvZ = pv[2] + c * 0.05;
        const idleP = Math.max(-0.22, Math.min(0.22, -pitchClamped * 0.18));
        const aimP  = -pitchClamped;
        const pAng  = THREE.MathUtils.lerp(idleP, aimP, a);
        const dy = ud.handSocket.position.y - pvY;
        const dz = ud.handSocket.position.z - pvZ;
        const cp = Math.cos(pAng), sp = Math.sin(pAng);
        ud.handSocket.position.set(pvX + (ud.handSocket.position.x - pvX), pvY + dy * cp - dz * sp, pvZ + dy * sp + dz * cp);
        ud.handSocket.rotateX(pAng);
      }
      if (ud.recoilKick > 0.01) {
        ud.handSocket.translateZ(-ud.recoilKick * 0.040);
        ud.handSocket.rotateX(-ud.recoilKick * 0.12);
      }
    }

    if (skipIK && !isReloading && !isInspecting && !isBolting) return;

    ['RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm', 'LeftHand'].forEach((bn) => {
      if (ud.bones[bn] && ud.restQuats[bn]) ud.bones[bn].quaternion.copy(ud.restQuats[bn]);
    });
    charRoot.updateMatrixWorld(true);

    const wUd = ud.currentWep.userData;
    const wSpec = ud.currentSpec;
    if (wUd?.gripNode && wUd?.foreNode && wUd?.muzzleNode) {
      wUd.gripNode.getWorldPosition(_gripWorld);
      wUd.foreNode.getWorldPosition(_foreWorld);
      wUd.muzzleNode.getWorldPosition(_muzWorld);

      _wepFwdDir.subVectors(_muzWorld, _gripWorld).normalize();
      _wepUpVec.set(0, 1, 0).applyQuaternion(ud.handSocket.getWorldQuaternion(_qTmp)).normalize();
      _wepLeftDir.crossVectors(_wepUpVec, _wepFwdDir).normalize();
      _wepRightDir.copy(_wepLeftDir).negate();
      _wepUpVec.crossVectors(_wepFwdDir, _wepLeftDir).normalize();

      _poleBlendR.lerpVectors(_poleIdleR, _poleAimR, a);
      _poleBlendL.lerpVectors(st.isSmg ? _poleSmgIdleL : _poleIdleL, _poleAimL, a);

      // Piezas 3D y target de mano izquierda durante RECARGA en 3ª persona!
      const reloadLeftTarget = apply3PWeaponReloadParts(charRoot, ud, wUd, wSpec, isReloading ? reloadProg : 0);

      // MANO DERECHA (o subiendo al cerrojo del AWP en 3ª persona!)
      _hxR.copy(_wepUpVec);
      _hyR.copy(_wepFwdDir);
      _hzR.copy(_wepLeftDir);
      if (isBolting && wSpec?.isBoltAction) {
        const pull = (boltProg > 0.2 && boltProg < 0.78) ? Math.sin(((boltProg - 0.2) / 0.58) * Math.PI) * 0.08 : 0;
        const lift = Math.sin(boltProg * Math.PI) * 0.06;
        _rTarget.copy(_gripWorld).addScaledVector(_wepRightDir, 0.045).addScaledVector(_wepUpVec, 0.04 + lift).addScaledVector(_wepFwdDir, 0.02 - pull);
      } else {
        _rTarget.copy(_gripWorld).addScaledVector(_wepRightDir, 0.006).addScaledVector(_wepFwdDir, 0.006);
      }
      solveTwoBoneArmIKFull(charRoot, ud.bones.RightArm, ud.bones.RightForeArm, ud.bones.RightHand, ud.bones.RightHandMiddle1, _rTarget, _hxR, _hyR, _hzR, _poleBlendR);

      // MANO IZQUIERDA (sigue la trayectoria real de recarga si isReloading, o sujeta el arma!)
      if (reloadLeftTarget) {
        _hxL.copy(_wepUpVec).negate();
        _hyL.copy(_wepFwdDir);
        _hzL.copy(_wepRightDir);
        solveTwoBoneArmIKFull(charRoot, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1, reloadLeftTarget, _hxL, _hyL, _hzL, _poleIdleL);
      } else if (wSpec?.slot === 2) {
        _lTarget.copy(_gripWorld).addScaledVector(_wepLeftDir, 0.018).addScaledVector(_wepFwdDir, 0.014).addScaledVector(_wepUpVec, -0.008);
        _hxL.copy(_wepUpVec).negate();
        _hyL.copy(_wepFwdDir);
        _hzL.copy(_wepRightDir);
        solveTwoBoneArmIKFull(charRoot, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1, _lTarget, _hxL, _hyL, _hzL, _polePistolL);
      } else if (wSpec?.id === 'minigun') {
        _lTarget.copy(_foreWorld).addScaledVector(_wepUpVec, 0.014);
        _hxL.copy(_wepFwdDir);
        _hyL.copy(_wepRightDir);
        _hzL.copy(_wepUpVec).negate();
        solveTwoBoneArmIKFull(charRoot, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1, _lTarget, _hxL, _hyL, _hzL, _poleMinigunL);
      } else if (wSpec?.lStyle === 'vertgrip') {
        _lTarget.copy(_foreWorld).addScaledVector(_wepLeftDir, 0.015);
        _hxL.copy(_wepUpVec).negate();
        _hyL.copy(_wepFwdDir);
        _hzL.copy(_wepRightDir);
        solveTwoBoneArmIKFull(charRoot, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1, _lTarget, _hxL, _hyL, _hzL, _poleBlendL);
      } else {
        _lTarget.copy(_foreWorld).addScaledVector(_wepUpVec, -0.018).addScaledVector(_wepLeftDir, 0.004);
        _hxL.copy(_wepFwdDir).negate();
        _hyL.copy(_wepRightDir);
        _hzL.copy(_wepUpVec);
        solveTwoBoneArmIKFull(charRoot, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1, _lTarget, _hxL, _hyL, _hzL, _poleBlendL);
      }
    }
  }
}

export function equipCharacterWeapon(charRoot, weaponId) {
  const ud = charRoot?.userData;
  const socket = ud?.handSocket;
  if (!socket) return;
  for (let i = socket.children.length - 1; i >= 0; i--) {
    if (socket.children[i] !== ud.flashLight) socket.remove(socket.children[i]);
  }

  const spec = WEAPON_DB[weaponId] || WEAPON_DB.ak47;
  const stance = getWeapon3PStance(spec);
  const wep = createWeaponMesh(weaponId);

  const holder = new THREE.Group();
  wep.rotation.y = Math.PI;
  wep.position.set(0, -spec.grip[1], spec.grip[2]);
  holder.add(wep);

  // Guardar poses IDLE y AIM directamente en espacio de charRoot (independiente del giro del torso!)
  ud.idleSocketPos.set(stance.idle.pos[0], stance.idle.pos[1], stance.idle.pos[2]);
  _eTmp.set(stance.idle.rot[0], stance.idle.rot[1], stance.idle.rot[2], 'XYZ');
  ud.idleSocketQuat.setFromEuler(_eTmp);

  ud.aimSocketPos.set(stance.aim.pos[0], stance.aim.pos[1], stance.aim.pos[2]);
  _eTmp.set(stance.aim.rot[0], stance.aim.rot[1], stance.aim.rot[2], 'XYZ');
  ud.aimSocketQuat.setFromEuler(_eTmp);

  ud.stanceCfg = stance;
  ud.aimBlend = 0;
  ud.aimHoldTimer = 0;

  socket.position.copy(ud.idleSocketPos);
  socket.quaternion.copy(ud.idleSocketQuat);
  socket.add(holder);

  ud.currentWep = wep;
  ud.currentSpec = spec;
  if (ud.flashLight && wep.userData.muzzleNode) {
    ud.flashLight.position.copy(wep.userData.muzzleNode.position);
  }
  animateSwatCharacter(charRoot, 0, 0.016, true, false, false, 0);
}

// =========================================================================
// ZOMBIES HIGH-POLY ESCULPIDOS (LATHE + MALLAS ORGÁNICAS) + 13 PARTES DESTRUIBLES
// =========================================================================
let _zombieGeoCache = null;

function makeLatheProfile(points, segs = 20, scaleX = 1.0, scaleZ = 1.0, bendZ = 0) {
  const vecs = points.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  const geo = new THREE.LatheGeometry(vecs, segs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * scaleX;
    let y = pos.getY(i);
    let z = pos.getZ(i) * scaleZ;
    if (bendZ !== 0) z += Math.sin((y + 0.25) * 6.0) * bendZ;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Esculpe una cabeza anatómica HIGH-POLY (38x28 = ~2,100 tris) con cuencas profundas, arco superciliar, pómulos, mejillas hundidas, nariz y mandíbula!
function makeSculptedZombieHeadGeo() {
  const geo = new THREE.SphereGeometry(0.128, 38, 28);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, y, z) || 0.128;
    const nx = x / r, ny = y / r, nz = z / r;

    x *= 1.04;
    y *= 1.18;
    z *= 0.89;

    if (nx > 0.12) {
      // Arco superciliar prominente + entrecejo fruncido
      const brow = Math.exp(-Math.pow((ny - 0.22) / 0.11, 2)) * Math.exp(-Math.pow(nz / 0.56, 2));
      x += brow * 0.017;

      // Cuencas oculares profundamente esculpidas
      const eyeL = Math.exp(-Math.pow((ny - 0.06) / 0.10, 2) - Math.pow((nz - 0.30) / 0.14, 2));
      const eyeR = Math.exp(-Math.pow((ny - 0.06) / 0.10, 2) - Math.pow((nz + 0.30) / 0.14, 2));
      x -= (eyeL + eyeR) * 0.021;

      // Sienes hundidas
      const tmpL = Math.exp(-Math.pow((ny - 0.18) / 0.16, 2) - Math.pow((nz - 0.68) / 0.18, 2));
      const tmpR = Math.exp(-Math.pow((ny - 0.18) / 0.16, 2) - Math.pow((nz + 0.68) / 0.18, 2));
      z *= 1.0 - (tmpL + tmpR) * 0.10;

      // Puente nasal afilado + punta de nariz
      const nose = Math.exp(-Math.pow((ny + 0.06) / 0.14, 2) - Math.pow(nz / 0.10, 2));
      x += nose * 0.021;

      // Pómulos marcados y mejillas cadavéricas hundidas
      const cheekL = Math.exp(-Math.pow((ny + 0.09) / 0.11, 2) - Math.pow((nz - 0.48) / 0.17, 2));
      const cheekR = Math.exp(-Math.pow((ny + 0.09) / 0.11, 2) - Math.pow((nz + 0.48) / 0.17, 2));
      x += (cheekL + cheekR) * 0.014;

      const hollowL = Math.exp(-Math.pow((ny + 0.33) / 0.15, 2) - Math.pow((nz - 0.40) / 0.17, 2));
      const hollowR = Math.exp(-Math.pow((ny + 0.33) / 0.15, 2) - Math.pow((nz + 0.40) / 0.17, 2));
      x -= (hollowL + hollowR) * 0.019;
      z *= 1.0 - (hollowL + hollowR) * 0.14;

      // Labios/boca entreabierta y mandíbula angulosa
      const mouthGap = Math.exp(-Math.pow((ny + 0.44) / 0.09, 2) - Math.pow(nz / 0.28, 2));
      x -= mouthGap * 0.012;
      if (ny < -0.25) {
        const jawK = Math.min(1, (-ny - 0.25) / 0.55);
        z *= (1.0 - jawK * 0.25);
        x += jawK * 0.014;
      }
    } else if (nx < -0.22) {
      if (ny < -0.15) x += (-ny - 0.15) * 0.028;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Esculpe un torso anatómico HIGH-POLY (32 segs x 18 cortes) con pectorales, clavículas, costillas, abdominales, omóplatos y columna vertebral!
function makeSculptedTorsoGeo(bloated = false) {
  const profile = bloated ? [
    [0.09, -0.28], [0.185, -0.24], [0.235, -0.17], [0.268, -0.09],
    [0.275, -0.01], [0.258, 0.07], [0.238, 0.14], [0.230, 0.21],
    [0.210, 0.27], [0.162, 0.31], [0.095, 0.34], [0.068, 0.35]
  ] : [
    [0.075, -0.27], [0.142, -0.24], [0.164, -0.19], [0.158, -0.14],
    [0.148, -0.09], [0.142, -0.04], [0.152, 0.01], [0.168, 0.06],
    [0.186, 0.11], [0.204, 0.16], [0.212, 0.21], [0.204, 0.26],
    [0.174, 0.295], [0.135, 0.32], [0.088, 0.34], [0.064, 0.355]
  ];
  const geo = makeLatheProfile(profile, 32, bloated ? 1.18 : 1.14, bloated ? 1.06 : 0.75, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (bloated) {
      // Abdomen distendido irregular con bultos orgánicos asimétricos (Exploder / Toxic)
      if (z > 0.0 && y > -0.20 && y < 0.18) {
        const belly = Math.exp(-Math.pow(x / 0.18, 2)) * Math.exp(-Math.pow((y + 0.04) / 0.16, 2));
        z += belly * 0.095;
      }
      const lump = Math.sin(x * 26 + y * 19) * Math.cos(z * 22 - y * 14) * 0.012;
      x += lump; z += lump;
    } else {
      // Pectorales definidos + depresión del esternón
      if (z > 0.02 && y > 0.07 && y < 0.27) {
        const pec = Math.exp(-Math.pow((Math.abs(x) - 0.095) / 0.062, 2)) * Math.exp(-Math.pow((y - 0.165) / 0.068, 2));
        z += pec * 0.026;
        const stern = Math.exp(-Math.pow(x / 0.024, 2));
        z -= stern * 0.010;
      }
      // Clavículas marcadas en la parte superior del pecho
      if (z > 0.02 && y > 0.24 && y < 0.31) {
        const clav = Math.exp(-Math.pow((y - 0.275) / 0.020, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.085) / 0.075, 2));
        z += clav * 0.012;
      }
      // Costillas esculpidas a los costados y bajo el pecho
      if (y > -0.06 && y < 0.11 && Math.abs(x) > 0.05) {
        const ribWave = Math.sin(y * 125) * 0.0055 * Math.exp(-Math.pow((y - 0.02) / 0.08, 2));
        x += Math.sign(x) * ribWave;
        z += ribWave * 0.6;
      }
      // Abdomen hundido demacrado
      if (z > 0.01 && y > -0.18 && y < 0.02) {
        const hollow = Math.exp(-Math.pow(x / 0.11, 2)) * Math.exp(-Math.pow((y + 0.08) / 0.09, 2));
        z -= hollow * 0.016;
      }
      // Surco dorsal, columna vertebral y omóplatos atrás
      if (z < -0.02 && y > -0.14 && y < 0.29) {
        const spineDip = Math.exp(-Math.pow(x / 0.030, 2));
        const vertebrae = Math.sin(y * 105) * 0.005 * Math.exp(-Math.pow(x / 0.022, 2));
        z += spineDip * 0.020 - vertebrae;
        const scap = Math.exp(-Math.pow((Math.abs(x) - 0.105) / 0.065, 2)) * Math.exp(-Math.pow((y - 0.17) / 0.085, 2));
        z -= scap * 0.020;
      }
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

let _zSharedMats = null;
function getZombieSharedMats() {
  if (_zSharedMats) return _zSharedMats;
  _zSharedMats = {
    blood:    new THREE.MeshStandardMaterial({ color: '#4f0707', roughness: 0.24, metalness: 0.16 }),
    bone:     new THREE.MeshStandardMaterial({ color: '#cfc5ae', roughness: 0.56 }),
    flesh:    new THREE.MeshStandardMaterial({ color: '#6b1c1c', roughness: 0.34, metalness: 0.08 }),
    sole:     new THREE.MeshStandardMaterial({ color: '#141312', roughness: 0.92 }),
    metal:    getPbrMaterial('rusted_metal', '#3a3d42', 2),
    armor:    getPbrMaterial('helmet_polymer', '#252a30', 3),
    toxicGlow:new THREE.MeshStandardMaterial({ color: '#84cc16', emissive: '#65a30d', emissiveIntensity: 0.95, roughness: 0.22, metalness: 0.08 }),
    expGlow:  new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#dc2626', emissiveIntensity: 1.05, roughness: 0.24, metalness: 0.06 }),
    clawMat:  new THREE.MeshStandardMaterial({ color: '#271a18', roughness: 0.38, metalness: 0.22 })
  };
  return _zSharedMats;
}

// Geometrías anatómicas HIGH-POLY de zombies (cacheadas 1 sola vez -> mucho más detalle con 60+ FPS!)
function getZombieGeos() {
  if (_zombieGeoCache) return _zombieGeoCache;

  const jacketGeo = makeLatheProfile([
    [0.168, -0.17], [0.160, -0.08], [0.174, 0.01], [0.194, 0.10],
    [0.218, 0.18], [0.210, 0.26], [0.166, 0.31], [0.098, 0.34]
  ], 28, 1.14, 0.79);
  {
    const pos = jacketGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y < -0.10) y += Math.sin(x * 42 + z * 28) * 0.032;
      if (z < -0.02 && y > 0.08) {
        const scap = Math.exp(-Math.pow((Math.abs(x) - 0.10) / 0.06, 2)) * Math.exp(-Math.pow((y - 0.20) / 0.08, 2));
        z -= scap * 0.020;
      }
      const wrinkle = Math.sin(y * 55 + x * 20) * 0.004;
      pos.setXYZ(i, x + wrinkle, y, z + wrinkle);
    }
    jacketGeo.computeVertexNormals();
  }

  const ribArc = new THREE.TorusGeometry(0.112, 0.012, 8, 16, Math.PI * 0.74);
  ribArc.rotateX(Math.PI * 0.5);

  _zombieGeoCache = {
    head: makeSculptedZombieHeadGeo(),
    torso: makeSculptedTorsoGeo(false),
    bloatedTorso: makeSculptedTorsoGeo(true),
    jacket: jacketGeo,
    ribArc,
    pelvis: makeLatheProfile([
      [0.06, -0.115], [0.154, -0.065], [0.180, -0.01], [0.175, 0.05], [0.152, 0.10]
    ], 24, 1.09, 0.79),
    upperArm: makeLatheProfile([
      [0.042, -0.155], [0.047, -0.11], [0.058, -0.04], [0.068, 0.02],
      [0.072, 0.07], [0.080, 0.115], [0.070, 0.148], [0.034, 0.162]
    ], 22, 1.0, 1.10),
    foreArm: makeLatheProfile([
      [0.028, -0.138], [0.032, -0.095], [0.040, -0.035], [0.050, 0.025],
      [0.057, 0.070], [0.052, 0.115], [0.042, 0.138]
    ], 22, 1.0, 1.08),
    thigh: makeLatheProfile([
      [0.056, -0.215], [0.066, -0.16], [0.078, -0.09], [0.092, -0.01],
      [0.102, 0.07], [0.104, 0.14], [0.088, 0.195], [0.048, 0.22]
    ], 24, 0.96, 1.10),
    calf: makeLatheProfile([
      [0.039, -0.205], [0.042, -0.15], [0.050, -0.09], [0.066, -0.02],
      [0.078, 0.055], [0.072, 0.125], [0.068, 0.185], [0.046, 0.21]
    ], 24, 0.96, 1.12),
    bootToe: makeLatheProfile([
      [0.02, -0.048], [0.058, -0.044], [0.064, -0.01], [0.056, 0.03], [0.050, 0.052]
    ], 18, 0.96, 1.95),
    belt:        new THREE.CylinderGeometry(0.180, 0.180, 0.052, 20),
    collar:      new THREE.TorusGeometry(0.088, 0.024, 10, 20),
    wound:       new THREE.SphereGeometry(0.096, 14, 12),
    neck:        new THREE.CylinderGeometry(0.052, 0.072, 0.125, 18),
    jaw:         new THREE.CapsuleGeometry(0.048, 0.048, 8, 12),
    helm:        new THREE.SphereGeometry(0.148, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    shoulderPad: new THREE.SphereGeometry(0.088, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.68),
    armorPlate:  new THREE.BoxGeometry(0.32, 0.34, 0.07),
    pustule:     new THREE.SphereGeometry(1, 14, 12),
    spineSpike:  new THREE.ConeGeometry(0.024, 0.085, 8),
    palm:        new THREE.BoxGeometry(0.052, 0.078, 0.026),
    finger:      new THREE.CapsuleGeometry(0.0056, 0.048, 6, 8),
    claw:        new THREE.ConeGeometry(0.008, 0.095, 7),
    kneeTear:    new THREE.SphereGeometry(0.064, 12, 10),
    bootTop:     new THREE.CylinderGeometry(0.060, 0.055, 0.135, 18),
    bootSole:    new THREE.BoxGeometry(0.118, 0.026, 0.252),
    stumpFlesh:  new THREE.SphereGeometry(1, 10, 8),
    stumpBone:   new THREE.CylinderGeometry(0.26, 0.30, 1.35, 8)
  };
  return _zombieGeoCache;
}

export function createHumanoidZombie(variant = 'walker') {
  const isBrute    = variant === 'brute';
  const isRunner   = variant === 'runner';
  const isToxic    = variant === 'toxic';
  const isLeaper   = variant === 'leaper';
  const isExploder = variant === 'exploder';
  const s = isBrute ? 1.22 : (isExploder ? 1.12 : (isToxic ? 1.06 : (isLeaper ? 0.94 : (isRunner ? 0.96 : 1.0))));
  const G = getZombieGeos();
  const SM = getZombieSharedMats();

  const skinPal = {
    walker:   '#8a857b', runner:   '#9c9286', brute:    '#7b746a',
    toxic:    '#6c7e62', leaper:   '#5d565b', exploder: '#8f6f66'
  };
  const shirtPal = {
    walker:   '#4a5248', runner:   '#524940', brute:    '#2a2222',
    toxic:    '#4b5a28', leaper:   '#282529', exploder: '#4d2b24'
  };
  const jacketPal = {
    walker:   '#2f3530', runner:   '#3d342c', brute:    '#1f242b',
    toxic:    '#787424', leaper:   '#1e1c22', exploder: '#332420'
  };
  const pantsPal = {
    walker:   '#29303b', runner:   '#36322e', brute:    '#1e2228',
    toxic:    '#383d28', leaper:   '#1f2026', exploder: '#2c2524'
  };

  const faceMat   = makeZombieFaceMaterial(variant);
  const skinMat   = getPbrMaterial('zombie_skin',  skinPal[variant] || '#8a857b', 2);
  const shirtMat  = getPbrMaterial('zombie_cloth', shirtPal[variant] || '#4a5248', 2);
  const jacketMat = getPbrMaterial(isBrute ? 'helmet_polymer' : 'zombie_cloth', jacketPal[variant] || '#2f3530', 2);
  const pantsMat  = getPbrMaterial('zombie_cloth', pantsPal[variant] || '#29303b', 2);
  const bootMat   = getPbrMaterial('leather_boot', '#1e1915', 2);

  const makeStump = (r) => {
    const g = new THREE.Group();
    const flesh = new THREE.Mesh(G.stumpFlesh, isToxic ? SM.toxicGlow : SM.blood);
    flesh.scale.set(r, r * 0.58, r);
    const bone = new THREE.Mesh(G.stumpBone, SM.bone);
    bone.scale.setScalar(r);
    bone.position.y = -r * 0.45;
    g.add(flesh, bone);
    g.visible = false;
    return g;
  };

  const root = new THREE.Group();
  const zShadow = createContactShadow(0.52 * s);
  const hips = new THREE.Group();
  hips.position.y = 0.94 * s;
  root.add(zShadow, hips);

  // 1. TORSO ANATÓMICO HIGH-POLY (+ mutaciones de infectados especiales!)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.04 * s;
  hips.add(torsoPivot);

  const torsoPart = new THREE.Group();
  torsoPart.position.y = 0.25 * s;
  torsoPivot.add(torsoPart);

  const useBloated = isExploder || isToxic;
  const torsoMesh = new THREE.Mesh(useBloated ? G.bloatedTorso : G.torso, (isRunner || isLeaper || isExploder) ? skinMat : shirtMat);
  torsoMesh.scale.set(isLeaper ? s * 0.88 : s, s, isLeaper ? s * 0.90 : s);
  torsoMesh.castShadow = false; torsoMesh.receiveShadow = true;
  torsoPart.add(torsoMesh);

  if (!isExploder && !isLeaper) {
    const jacketMesh = new THREE.Mesh(G.jacket, jacketMat);
    jacketMesh.scale.set(s * (isToxic ? 1.10 : 1.03), s * 0.96, s * (isToxic ? 1.24 : 1.04));
    jacketMesh.position.y = 0.01 * s; jacketMesh.receiveShadow = true;
    const collar = new THREE.Mesh(G.collar, jacketMat);
    collar.rotation.x = Math.PI * 0.5; collar.scale.setScalar(s); collar.position.set(0, 0.33 * s, 0.01 * s);
    torsoPart.add(jacketMesh, collar);
  }

  const pelvisMesh = new THREE.Mesh(G.pelvis, pantsMat);
  pelvisMesh.scale.setScalar(s); pelvisMesh.position.y = -0.22 * s;
  const belt = new THREE.Mesh(G.belt, bootMat);
  belt.scale.set(1.08 * s, s, 0.78 * s); belt.position.y = -0.155 * s;
  torsoPart.add(pelvisMesh, belt);

  // Herida torácica + costillas 3D expuestas (o placa balística en Brute / pústulas tóxicas / sacos volátiles!)
  const specialSacs = [];
  if (isBrute) {
    const plateF = new THREE.Mesh(G.armorPlate, SM.armor);
    plateF.scale.setScalar(s); plateF.position.set(0, 0.11 * s, 0.145 * s);
    const plateB = plateF.clone(); plateB.position.z = -0.140 * s;
    torsoPart.add(plateF, plateB);
  } else if (isToxic) {
    // Pústulas ácidas verde-luminosas en hombros, pecho y espalda
    const toxicPts = [
      [ 0.14, 0.24,  0.09, 0.072], [-0.15, 0.22, -0.06, 0.068], [0.06, 0.08, 0.21, 0.082],
      [-0.08, -0.03, 0.22, 0.075], [ 0.02, 0.21, -0.16, 0.088], [-0.10, 0.10, -0.15, 0.064]
    ];
    for (const [px, py, pz, pr] of toxicPts) {
      const m = new THREE.Mesh(G.pustule, SM.toxicGlow);
      m.position.set(px * s, py * s, pz * s);
      m.scale.set(pr * s * 1.1, pr * s * 0.92, pr * s);
      torsoPart.add(m);
      specialSacs.push({ mesh: m, base: pr * s });
    }
  } else if (isExploder) {
    // Sacos volátiles naranja-rojo incandescentes que laten en abdomen y pecho!
    const expPts = [
      [ 0.00, -0.04, 0.24, 0.135], [ 0.12, 0.08, 0.19, 0.092], [-0.13, 0.06, 0.18, 0.090],
      [ 0.05,  0.19, 0.14, 0.072], [-0.08, 0.22, -0.13, 0.085], [ 0.10, 0.12, -0.15, 0.080]
    ];
    for (const [px, py, pz, pr] of expPts) {
      const m = new THREE.Mesh(G.pustule, SM.expGlow);
      m.position.set(px * s, py * s, pz * s);
      m.scale.set(pr * s * 1.15, pr * s * 0.95, pr * s);
      torsoPart.add(m);
      specialSacs.push({ mesh: m, base: pr * s });
    }
  } else {
    const wound = new THREE.Mesh(G.wound, SM.flesh);
    wound.scale.set(1.25 * s, 0.95 * s, 0.30 * s); wound.position.set(0.05 * s, 0.12 * s, 0.145 * s);
    const rib1 = new THREE.Mesh(G.ribArc, SM.bone);
    rib1.scale.setScalar(0.84 * s); rib1.position.set(0.03 * s, 0.145 * s, 0.098 * s);
    const rib2 = rib1.clone(); rib2.position.y = 0.098 * s;
    const rib3 = rib1.clone(); rib3.position.y = 0.054 * s;
    torsoPart.add(wound, rib1, rib2, rib3);
    if (isLeaper) {
      // Cresta dorsal ósea a lo largo de la espalda del Saltador
      for (let k = 0; k < 4; k++) {
        const sp = new THREE.Mesh(G.spineSpike, SM.bone);
        sp.scale.setScalar(s);
        sp.position.set(0, (0.24 - k * 0.09) * s, -0.13 * s);
        sp.rotation.x = -1.25;
        torsoPart.add(sp);
      }
    }
  }

  const stumps = {};
  stumps.head   = makeStump(0.072 * s); stumps.head.position.set(0, 0.34 * s, 0.02 * s); stumps.head.rotation.x = Math.PI;
  stumps.armL_u = makeStump(0.066 * s); stumps.armL_u.position.set(-0.24 * s, 0.22 * s, 0); stumps.armL_u.rotation.z = -Math.PI * 0.4;
  stumps.armR_u = makeStump(0.066 * s); stumps.armR_u.position.set( 0.24 * s, 0.22 * s, 0); stumps.armR_u.rotation.z =  Math.PI * 0.4;
  stumps.legL_u = makeStump(0.080 * s); stumps.legL_u.position.set(-0.112 * s, -0.04 * s, 0);
  stumps.legR_u = makeStump(0.080 * s); stumps.legR_u.position.set( 0.112 * s, -0.04 * s, 0);
  torsoPart.add(stumps.head, stumps.armL_u, stumps.armR_u);
  hips.add(stumps.legL_u, stumps.legR_u);

  // 2. CABEZA ANATÓMICA HIGH-POLY + MANDÍBULA DESCOLGADA + CASCO/PÚSTULAS
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.35 * s, 0.02 * s);
  torsoPart.add(headPivot);

  const headPart = new THREE.Group();
  headPart.position.y = 0.13 * s;
  headPivot.add(headPart);

  const neck = new THREE.Mesh(G.neck, skinMat);
  neck.scale.setScalar(s); neck.position.y = -0.095 * s;
  const headMesh = new THREE.Mesh(G.head, faceMat);
  headMesh.rotation.y = -Math.PI * 0.5;
  headMesh.scale.setScalar(s); headMesh.position.y = 0.018 * s;
  const jawMesh = new THREE.Mesh(G.jaw, skinMat);
  jawMesh.scale.set(1.02 * s, 0.85 * s, 1.05 * s); jawMesh.position.set(0, -0.072 * s, 0.034 * s);
  headPart.add(neck, headMesh, jawMesh);
  if (isBrute) {
    const helm = new THREE.Mesh(G.helm, SM.armor);
    helm.scale.setScalar(s); helm.position.y = 0.036 * s;
    headPart.add(helm);
  } else if (isToxic) {
    const jBoil = new THREE.Mesh(G.pustule, SM.toxicGlow);
    jBoil.scale.setScalar(0.046 * s); jBoil.position.set(0.068 * s, -0.032 * s, 0.055 * s);
    headPart.add(jBoil);
    specialSacs.push({ mesh: jBoil, base: 0.046 * s });
  }

  // 3-8. BRAZOS ANATÓMICOS HIGH-POLY + MANOS DE 5 DEDOS (+ GARRAS LARGAS EN SALTADOR!)
  function makeZArm(side, sideTag) {
    const sh = new THREE.Group();
    sh.position.set(side * (isExploder ? 0.275 : 0.245) * s, 0.22 * s, 0.0);
    sh.rotation.set(0.06, 0, side * 0.11);
    torsoPart.add(sh);

    const upperPart = new THREE.Group();
    upperPart.position.y = -0.15 * s;
    sh.add(upperPart);
    const upMesh = new THREE.Mesh(G.upperArm, (isLeaper || isExploder) ? skinMat : jacketMat);
    upMesh.scale.set(s * (isBrute ? 1.15 : 1.0), s, s * (isBrute ? 1.15 : 1.0));
    const shCap = new THREE.Mesh(G.shoulderPad, isBrute ? SM.armor : ((isLeaper || isExploder) ? skinMat : jacketMat));
    shCap.scale.setScalar(s * (isBrute ? 1.24 : 1.0)); shCap.position.y = 0.11 * s;
    const elbowStump = makeStump(0.048 * s);
    elbowStump.position.y = -0.145 * s;
    stumps[`arm${sideTag}_l`] = elbowStump;
    upperPart.add(upMesh, shCap, elbowStump);

    const elbow = new THREE.Group();
    elbow.position.y = -0.15 * s;
    elbow.rotation.x = -0.28;
    upperPart.add(elbow);

    const lowerPart = new THREE.Group();
    lowerPart.position.y = -0.135 * s;
    elbow.add(lowerPart);
    const loMesh = new THREE.Mesh(G.foreArm, skinMat);
    loMesh.scale.set(s, s * (isLeaper ? 1.12 : 1.0), s);
    const wristStump = makeStump(0.036 * s);
    wristStump.position.y = -0.132 * s;
    stumps[`hand${sideTag}`] = wristStump;
    lowerPart.add(loMesh, wristStump);

    const wrist = new THREE.Group();
    wrist.position.y = -0.135 * s * (isLeaper ? 1.12 : 1.0);
    lowerPart.add(wrist);

    const handPart = new THREE.Group();
    handPart.position.y = -0.055 * s;
    wrist.add(handPart);
    const palm = new THREE.Mesh(G.palm, skinMat);
    palm.scale.setScalar(s); palm.position.y = 0.012 * s;
    handPart.add(palm);

    // 4 dedos completos + pulgar (y garras afiladas extra largas en Saltador!)
    [-0.019, -0.006, 0.007, 0.019].forEach((fx) => {
      const fg = new THREE.Mesh(G.finger, skinMat);
      fg.scale.setScalar(s); fg.position.set(fx * s, -0.040 * s, 0.010 * s); fg.rotation.x = -0.38;
      handPart.add(fg);
      if (isLeaper) {
        const cl = new THREE.Mesh(G.claw, SM.clawMat);
        cl.scale.setScalar(s); cl.position.set(fx * s, -0.095 * s, 0.030 * s); cl.rotation.x = Math.PI + 0.42;
        handPart.add(cl);
      }
    });
    const th = new THREE.Mesh(G.finger, skinMat);
    th.scale.set(1.1 * s, 0.78 * s, 1.1 * s); th.position.set(-side * 0.027 * s, 0.002 * s, 0.015 * s);
    th.rotation.set(-0.25, 0, side * 0.45);
    handPart.add(th);

    return { sh, elbow, wrist, upperPart, lowerPart, handPart };
  }
  const armL = makeZArm(-1, 'L');
  const armR = makeZArm(+1, 'R');

  // 9-14. MUSLOS + RODILLAS ESCULPIDAS + PANTORRILLAS HIGH-POLY + BOTAS CON SUELA
  function makeZLeg(side, sideTag) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.112 * s, -0.02 * s, 0);
    hips.add(hip);

    const upperPart = new THREE.Group();
    upperPart.position.y = -0.21 * s;
    hip.add(upperPart);
    const thMesh = new THREE.Mesh(G.thigh, pantsMat);
    thMesh.scale.setScalar(s);
    const kneeDetail = new THREE.Mesh(G.kneeTear, isBrute ? SM.armor : skinMat);
    kneeDetail.scale.set(0.86 * s, 0.94 * s, 0.48 * s); kneeDetail.position.set(0, -0.18 * s, 0.056 * s);
    const kneeStump = makeStump(0.064 * s);
    kneeStump.position.y = -0.205 * s;
    stumps[`leg${sideTag}_l`] = kneeStump;
    upperPart.add(thMesh, kneeDetail, kneeStump);

    const knee = new THREE.Group();
    knee.position.y = -0.21 * s;
    upperPart.add(knee);

    const lowerPart = new THREE.Group();
    lowerPart.position.y = -0.20 * s;
    knee.add(lowerPart);
    const caMesh = new THREE.Mesh(G.calf, pantsMat);
    caMesh.scale.setScalar(s);
    const bootTop = new THREE.Mesh(G.bootTop, bootMat);
    bootTop.scale.setScalar(s); bootTop.position.y = -0.140 * s;
    const ankleStump = makeStump(0.048 * s);
    ankleStump.position.y = -0.195 * s;
    stumps[`foot${sideTag}`] = ankleStump;
    lowerPart.add(caMesh, bootTop, ankleStump);

    const ankle = new THREE.Group();
    ankle.position.y = -0.20 * s;
    lowerPart.add(ankle);

    const footPart = new THREE.Group();
    footPart.position.set(0, -0.048 * s, 0.045 * s);
    ankle.add(footPart);
    const bootMain = new THREE.Mesh(G.bootToe, bootMat);
    bootMain.scale.setScalar(s);
    const sole = new THREE.Mesh(G.bootSole, SM.sole);
    sole.scale.setScalar(s); sole.position.set(0, -0.042 * s, 0.005 * s);
    footPart.add(bootMain, sole);

    return { hip, knee, ankle, upperPart, lowerPart, footPart };
  }
  const legL = makeZLeg(-1, 'L');
  const legR = makeZLeg(+1, 'R');

  const ragdollParts = [
    { name: 'torso',  limbKey: 'torso',  mesh: torsoPart,      halfH: 0.22 * s, rad: 0.17 * s,  mass: 32 },
    { name: 'head',   limbKey: 'head',   mesh: headPart,       halfH: 0.05 * s, rad: 0.13 * s,  mass: 5  },
    { name: 'armL_u', limbKey: 'armL_u', mesh: armL.upperPart, halfH: 0.11 * s, rad: 0.058 * s, mass: 4  },
    { name: 'armL_l', limbKey: 'armL_l', mesh: armL.lowerPart, halfH: 0.10 * s, rad: 0.046 * s, mass: 3  },
    { name: 'handL',  limbKey: 'handL',  mesh: armL.handPart,  halfH: 0.03 * s, rad: 0.036 * s, mass: 1.5 },
    { name: 'armR_u', limbKey: 'armR_u', mesh: armR.upperPart, halfH: 0.11 * s, rad: 0.058 * s, mass: 4  },
    { name: 'armR_l', limbKey: 'armR_l', mesh: armR.lowerPart, halfH: 0.10 * s, rad: 0.046 * s, mass: 3  },
    { name: 'handR',  limbKey: 'handR',  mesh: armR.handPart,  halfH: 0.03 * s, rad: 0.036 * s, mass: 1.5 },
    { name: 'legL_u', limbKey: 'legL_u', mesh: legL.upperPart, halfH: 0.15 * s, rad: 0.078 * s, mass: 8  },
    { name: 'legL_l', limbKey: 'legL_l', mesh: legL.lowerPart, halfH: 0.15 * s, rad: 0.062 * s, mass: 6  },
    { name: 'footL',  limbKey: 'footL',  mesh: legL.footPart,  halfH: 0.04 * s, rad: 0.055 * s, mass: 2.5 },
    { name: 'legR_u', limbKey: 'legR_u', mesh: legR.upperPart, halfH: 0.15 * s, rad: 0.078 * s, mass: 8  },
    { name: 'legR_l', limbKey: 'legR_l', mesh: legR.lowerPart, halfH: 0.15 * s, rad: 0.062 * s, mass: 6  },
    { name: 'footR',  limbKey: 'footR',  mesh: legR.footPart,  halfH: 0.04 * s, rad: 0.055 * s, mass: 2.5 }
  ];

  const ragdollJoints = [
    { parent: 'torso',  child: 'head',   a1: [0,  0.35 * s, 0.02 * s],  a2: [0, -0.13 * s, 0] },
    { parent: 'torso',  child: 'armL_u', a1: [-0.245 * s, 0.22 * s, 0], a2: [0,  0.15 * s, 0] },
    { parent: 'armL_u', child: 'armL_l', a1: [0, -0.15 * s, 0],         a2: [0,  0.135 * s, 0] },
    { parent: 'armL_l', child: 'handL',  a1: [0, -0.135 * s, 0],        a2: [0,  0.055 * s, 0] },
    { parent: 'torso',  child: 'armR_u', a1: [ 0.245 * s, 0.22 * s, 0], a2: [0,  0.15 * s, 0] },
    { parent: 'armR_u', child: 'armR_l', a1: [0, -0.15 * s, 0],         a2: [0,  0.135 * s, 0] },
    { parent: 'armR_l', child: 'handR',  a1: [0, -0.135 * s, 0],        a2: [0,  0.055 * s, 0] },
    { parent: 'torso',  child: 'legL_u', a1: [-0.112 * s, -0.26 * s, 0], a2: [0, 0.21 * s, 0] },
    { parent: 'legL_u', child: 'legL_l', a1: [0, -0.21 * s, 0],          a2: [0, 0.20 * s, 0] },
    { parent: 'legL_l', child: 'footL',  a1: [0, -0.20 * s, 0],          a2: [0, 0.048 * s, -0.045 * s] },
    { parent: 'torso',  child: 'legR_u', a1: [ 0.112 * s, -0.26 * s, 0], a2: [0, 0.21 * s, 0] },
    { parent: 'legR_u', child: 'legR_l', a1: [0, -0.21 * s, 0],          a2: [0, 0.20 * s, 0] },
    { parent: 'legR_l', child: 'footR',  a1: [0, -0.20 * s, 0],          a2: [0, 0.048 * s, -0.045 * s] }
  ];

  root.userData = {
    scale: s, variant,
    hips, baseHipY: 0.94 * s, torsoPivot, torsoPart, headPivot, headPart,
    armL, armR, legL, legR,
    isBrute, isRunner, isToxic, isLeaper, isExploder,
    specialSacs, pulseT: Math.random() * 6,
    stumps,
    severedParts: new Set(),
    ragdollParts, ragdollJoints,
    flinch: { head: 0, torso: 0, armL: 0, armR: 0, legL: 0, legR: 0 }
  };
  return root;
}

export function animateHumanoidZombie(zMesh, walkT, speedNorm, dt, strikeProg = 0, crawling = false, leapProg = 0) {
  const ud = zMesh?.userData;
  if (!ud || !ud.legL) return;

  const fl = ud.flinch;
  for (const k of Object.keys(fl)) fl[k] *= Math.exp(-9.5 * dt);

  // Latido orgánico en los sacos tóxicos / volátiles de infectados especiales
  if (ud.specialSacs && ud.specialSacs.length) {
    ud.pulseT = (ud.pulseT || 0) + dt * (ud.isExploder ? 7.5 : 4.2);
    const pWave = 1 + Math.sin(ud.pulseT) * (ud.isExploder ? 0.14 : 0.08);
    for (let i = 0; i < ud.specialSacs.length; i++) {
      const sc = ud.specialSacs[i];
      sc.mesh.scale.set(sc.base * 1.12 * pWave, sc.base * 0.94 * pWave, sc.base * pWave);
    }
  }

  const sL = Math.sin(walkT);
  const sR = Math.sin(walkT + Math.PI);
  const cL = Math.cos(walkT);
  const cR = Math.cos(walkT + Math.PI);
  const moving = Math.min(1, speedNorm);
  ud.breathT = (ud.breathT || 0) + dt * (1.55 + moving * 0.8);
  const breath = Math.sin(ud.breathT) * 0.012 * (1 - moving * 0.55);

  if (crawling) {
    ud.hips.position.y = 0.21 * ud.scale;
    ud.hips.rotation.x = Math.PI * 0.45;
    ud.hips.rotation.z = sL * 0.15 * moving;
    ud.hips.rotation.y = 0;
    ud.torsoPivot.rotation.x = -0.20 - fl.torso * 0.35;
    ud.torsoPivot.rotation.z = -sL * 0.12 * moving;
    ud.headPivot.rotation.x = -0.78 - fl.head * 0.55;
    const sw = strikeProg > 0 ? Math.sin(strikeProg * Math.PI) * 0.85 : 0;
    ud.armL.sh.rotation.x = -1.65 + sL * 0.65 * moving - sw - fl.armL * 0.5;
    ud.armR.sh.rotation.x = -1.65 + sR * 0.65 * moving - sw * 0.5 - fl.armR * 0.5;
    ud.armL.elbow.rotation.x = -0.55;
    ud.armR.elbow.rotation.x = -0.55;
    ud.legL.hip.rotation.x = 0.12; ud.legL.knee.rotation.x = 0.15;
    ud.legR.hip.rotation.x = 0.12; ud.legR.knee.rotation.x = 0.15;
    return;
  }

  // Pose aérea de salto depredador del Saltador (Leaper)!
  if (leapProg > 0) {
    ud.hips.position.y = ud.baseHipY + 0.08 * ud.scale;
    ud.hips.rotation.set(0.55, 0, 0);
    ud.torsoPivot.rotation.set(0.28, 0, 0);
    ud.headPivot.rotation.set(-0.55, 0, 0);
    ud.armL.sh.rotation.set(-2.15, 0, -0.28);
    ud.armR.sh.rotation.set(-2.15, 0,  0.28);
    ud.armL.elbow.rotation.x = -0.45;
    ud.armR.elbow.rotation.x = -0.45;
    ud.legL.hip.rotation.x = 0.72; ud.legL.knee.rotation.x = 1.10;
    ud.legR.hip.rotation.x = 0.48; ud.legR.knee.rotation.x = 0.95;
    return;
  }

  const stride = Math.min(0.82, (ud.isLeaper ? 0.62 : 0.48) + speedNorm * 0.18) * moving;
  const hunchBase = ud.isLeaper ? 0.34 : (ud.isToxic ? 0.26 : (ud.isRunner ? 0.22 : (ud.isExploder ? 0.10 : 0.13)));
  ud.hips.position.y = ud.baseHipY * (ud.isLeaper ? 0.91 : 1.0) + Math.abs(sL) * 0.048 * moving - 0.025 - (fl.legL + fl.legR) * 0.09;
  ud.hips.rotation.x = 0;
  ud.hips.rotation.z = sL * (ud.isExploder ? 0.09 : 0.055) * moving + (fl.legR - fl.legL) * 0.22;
  ud.hips.rotation.y = sL * 0.10 * moving + (fl.armR - fl.armL) * 0.42;

  ud.legL.hip.rotation.x  = -sL * stride + fl.legL * 0.65;
  ud.legL.knee.rotation.x = (Math.max(0, -cL) * 0.92 + (ud.isLeaper ? 0.28 : 0.10)) * moving + fl.legL * 0.55;
  ud.legR.hip.rotation.x  = -sR * stride + fl.legR * 0.65;
  ud.legR.knee.rotation.x = (Math.max(0, -cR) * 0.92 + (ud.isLeaper ? 0.28 : 0.10)) * moving + fl.legR * 0.55;

  let lungeX = 0, twistY = 0;
  let rArmX = (ud.isLeaper ? -0.52 : 0.06) + sL * 0.42 * moving;
  let rElbow = (ud.isLeaper ? -0.95 : -0.26) - Math.max(0, -sL) * 0.32 * moving;
  let lArmX = (ud.isLeaper ? -0.52 : 0.06) + sR * 0.42 * moving;
  let lElbow = (ud.isLeaper ? -0.95 : -0.26) - Math.max(0, -sR) * 0.32 * moving;

  if (strikeProg > 0 && strikeProg < 1) {
    if (ud.isToxic) {
      // Escupitajo ácido: echa la cabeza atrás y la proyecta adelante!
      lungeX = strikeProg < 0.45 ? -0.35 * (strikeProg / 0.45) : THREE.MathUtils.lerp(-0.35, 0.32, (strikeProg - 0.45) / 0.55);
      rArmX = -0.35; lArmX = -0.35;
    } else if (strikeProg < 0.34) {
      const k = strikeProg / 0.34;
      lungeX = -0.10 * k;
      twistY = -0.34 * k;
      rArmX  = THREE.MathUtils.lerp(0.06, -0.55, k);
      rElbow = THREE.MathUtils.lerp(-0.26, -1.25, k);
    } else if (strikeProg < 0.66) {
      const k = (strikeProg - 0.34) / 0.32;
      lungeX = THREE.MathUtils.lerp(-0.10, 0.26, k);
      twistY = THREE.MathUtils.lerp(-0.34, 0.38, k);
      rArmX  = THREE.MathUtils.lerp(-0.55, -1.65, k);
      rElbow = THREE.MathUtils.lerp(-1.25, -0.35, k);
      lArmX  = THREE.MathUtils.lerp(0.06, -0.65, k);
    } else {
      const k = (strikeProg - 0.66) / 0.34;
      lungeX = THREE.MathUtils.lerp(0.26, 0, k);
      twistY = THREE.MathUtils.lerp(0.38, 0, k);
      rArmX  = THREE.MathUtils.lerp(-1.65, 0.06, k);
      rElbow = THREE.MathUtils.lerp(-0.35, -0.26, k);
      lArmX  = THREE.MathUtils.lerp(-0.65, 0.06, k);
    }
  }

  ud.torsoPivot.rotation.x = hunchBase + Math.abs(sL) * 0.05 * moving + lungeX - fl.torso * 0.45 - fl.head * 0.16;
  ud.torsoPivot.rotation.y = twistY;
  ud.torsoPivot.rotation.z = -sL * 0.06 * moving + (fl.armL - fl.armR) * 0.26;
  ud.headPivot.rotation.x  = -0.10 - (ud.isLeaper ? 0.18 : 0) + (ud.isToxic && strikeProg > 0 ? lungeX * 0.9 : 0) + Math.sin(walkT * 2) * 0.04 * moving - fl.head * 0.72;
  ud.headPivot.rotation.y  = Math.sin(ud.breathT * 0.63 + zMesh.id) * 0.025 * (1 - moving * 0.35);
  ud.headPivot.rotation.z  = Math.sin(walkT * 0.5) * 0.10 + (fl.head * 0.25);
  ud.torsoPart.scale.set(1 + breath * 0.55, 1 + breath, 1 + breath * 0.75);

  ud.armL.sh.rotation.x = lArmX + fl.armL * 0.95;
  ud.armR.sh.rotation.x = rArmX + fl.armR * 0.95;
  ud.armL.sh.rotation.z = -0.11 - (ud.isExploder ? 0.14 : 0) - Math.abs(sR) * 0.04 * moving - fl.armL * 0.55;
  ud.armR.sh.rotation.z =  0.11 + (ud.isExploder ? 0.14 : 0) + Math.abs(sL) * 0.04 * moving + fl.armR * 0.55;
  ud.armL.elbow.rotation.x = lElbow - fl.armL * 0.40;
  ud.armR.elbow.rotation.x = rElbow - fl.armR * 0.40;
}

// =========================================================================
// BRAZOS Y MANOS 1ª PERSONA ARTICULADOS CON MANGA DEL UNIFORME Y GUANTES DEL SKIN
// =========================================================================
function getHandMaterials(skinId = 'sas_black') {
  const sk = SWAT_SKINS[skinId] || SWAT_SKINS.sas_black;
  return {
    glove:  getPbrMaterial('polymer_blk', sk.glovesHex, 3),
    finger: getPbrMaterial('polymer_blk', '#2c323b', 3),
    pad:    new THREE.MeshStandardMaterial({ color: '#14181f', roughness: 0.40, metalness: 0.38 }),
    cuff:   getPbrMaterial('polymer_blk', '#1b2027', 3),
    sleeve: getPbrMaterial(sk.uniformPreset, sk.uniformHex, 3)
  };
}

function makeArticulatedArmChain(wristPos, elbowOffset, shoulderOffset, mats) {
  const g = new THREE.Group();
  const w = new THREE.Vector3(...wristPos);
  const e = w.clone().add(new THREE.Vector3(...elbowOffset));
  const sh = e.clone().add(new THREE.Vector3(...shoulderOffset));

  const addSeg = (a, b, rA, rB, mat) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rB, rA, len, 12), mat);
    cyl.position.copy(a).addScaledVector(dir, 0.5);
    cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(cyl);
  };

  const cuffDir = new THREE.Vector3().subVectors(e, w).normalize();
  const cuffEnd = w.clone().addScaledVector(cuffDir, 0.042);
  addSeg(w, cuffEnd, 0.029, 0.032, mats.cuff);
  addSeg(cuffEnd, e, 0.032, 0.040, mats.sleeve);
  const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.040, 10, 10), mats.sleeve);
  elbowJoint.position.copy(e);
  g.add(elbowJoint);
  addSeg(e, sh, 0.041, 0.049, mats.sleeve);
  return g;
}

function makeTacticalFinger(origin, l1, l2, r, rot1, rot2, mats) {
  const base = new THREE.Group();
  base.position.set(origin[0], origin[1], origin[2]);
  base.rotation.set(rot1[0], rot1[1], rot1[2]);

  const j1 = new THREE.Mesh(new THREE.SphereGeometry(r * 1.02, 8, 8), mats.pad);
  const c1 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r, l1, 8), mats.glove);
  c1.rotation.x = Math.PI * 0.5;
  c1.position.z = -l1 * 0.5;
  base.add(j1, c1);

  const piv = new THREE.Group();
  piv.position.z = -l1;
  piv.rotation.set(rot2[0], rot2[1], rot2[2]);
  const j2 = new THREE.Mesh(new THREE.SphereGeometry(r * 0.88, 8, 8), mats.pad);
  const c2 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.74, r * 0.86, l2, 8), mats.finger);
  c2.rotation.x = Math.PI * 0.5;
  c2.position.z = -l2 * 0.5;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(r * 0.74, 8, 8), mats.finger);
  tip.position.z = -l2;
  piv.add(j2, c2, tip);
  base.add(piv);
  return base;
}

function buildRightGripHand(gripHx = 0.017, skinId = 'sas_black') {
  const mats = getHandMaterials(skinId);
  const root = new THREE.Group();
  const rx = gripHx + 0.008;

  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.062, 0.054), mats.glove);
  palm.position.set(rx, 0.002, 0.010);
  const web = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), mats.glove);
  web.scale.set(1.05, 0.95, 0.95);
  web.position.set(gripHx * 0.30, 0.016, 0.021);
  const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.058, 0.015), mats.pad);
  knuck.position.set(rx + 0.008, 0.002, -0.014);
  root.add(palm, web, knuck);

  root.add(makeTacticalFinger([rx, 0.020, -0.015], 0.029, 0.020, 0.0070, [0.04, 0.22, 0], [0, 0.62, 0], mats));
  root.add(makeTacticalFinger([rx,  0.006, -0.015], 0.027, 0.021, 0.0074, [0, 0.92, 0], [0, 1.15, 0], mats));
  root.add(makeTacticalFinger([rx, -0.008, -0.013], 0.025, 0.020, 0.0070, [0, 0.96, 0], [0, 1.18, 0], mats));
  root.add(makeTacticalFinger([rx - 0.002, -0.022, -0.011], 0.021, 0.016, 0.0062, [0, 1.00, 0], [0, 1.20, 0], mats));
  root.add(makeTacticalFinger([-gripHx * 0.55, 0.020, 0.017], 0.024, 0.018, 0.0080, [-0.12, -0.32, 0], [-0.14, -0.44, 0], mats));

  root.add(makeArticulatedArmChain([rx, -0.012, 0.034], [0.095, -0.135, 0.195], [0.05, 0.02, 0.22], mats));
  return root;
}

function buildLeftSupportHand(style = 'underbarrel', foreHx = 0.022, skinId = 'sas_black') {
  const mats = getHandMaterials(skinId);
  const root = new THREE.Group();

  if (style === 'underbarrel') {
    const spanW = Math.max(0.042, foreHx * 2 + 0.015);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(spanW, 0.018, 0.062), mats.glove);
    palm.position.set(-0.003, -0.013, 0.004);
    const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.011, 0.058), mats.pad);
    knuck.position.set(foreHx + 0.006, -0.011, 0.002);
    const sidePalm = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.026, 0.054), mats.glove);
    sidePalm.position.set(-(foreHx + 0.006), -0.002, 0.006);
    root.add(palm, knuck, sidePalm);

    [-0.020, -0.007, 0.007, 0.020].forEach((fz, i) => {
      const l1 = i === 3 ? 0.021 : 0.027;
      const l2 = i === 3 ? 0.015 : 0.020;
      const f = new THREE.Group();
      f.position.set(foreHx + 0.006, -0.010, fz);
      f.rotation.set(0, 0, 0.10);
      const j1 = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 8, 8), mats.pad);
      const c1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0070, l1, 8), mats.glove);
      c1.position.y = l1 * 0.5;
      const piv = new THREE.Group();
      piv.position.y = l1;
      piv.rotation.z = 1.02;
      const j2 = new THREE.Mesh(new THREE.SphereGeometry(0.0060, 8, 8), mats.pad);
      const c2 = new THREE.Mesh(new THREE.CylinderGeometry(0.0054, 0.0062, l2, 8), mats.finger);
      c2.position.y = l2 * 0.5;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0054, 8, 8), mats.finger);
      tip.position.y = l2;
      piv.add(j2, c2, tip);
      f.add(j1, c1, piv);
      root.add(f);
    });

    root.add(makeTacticalFinger([-(foreHx + 0.007), 0.011, 0.014], 0.027, 0.021, 0.0080, [0.22, -0.22, 0], [-0.16, -0.35, 0], mats));
    root.add(makeArticulatedArmChain([-(foreHx + 0.011), -0.017, 0.030], [-0.145, -0.145, 0.215], [-0.07, 0.02, 0.24], mats));
  } else if (style === 'vertgrip') {
    const lx = -(foreHx + 0.008);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.062, 0.054), mats.glove);
    palm.position.set(lx, 0.0, 0.010);
    const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.058, 0.015), mats.pad);
    knuck.position.set(lx - 0.008, 0.0, -0.014);
    root.add(palm, knuck);

    [0.019, 0.006, -0.008, -0.021].forEach((fy, i) => {
      root.add(makeTacticalFinger([lx, fy, -0.014], i === 3 ? 0.022 : 0.027, 0.019, 0.0070, [0, -0.92, 0], [0, -1.15, 0], mats));
    });
    root.add(makeTacticalFinger([foreHx * 0.45, 0.020, 0.015], 0.024, 0.018, 0.0080, [-0.14, 0.34, 0], [-0.14, 0.42, 0], mats));
    root.add(makeArticulatedArmChain([lx - 0.006, -0.014, 0.032], [-0.14, -0.13, 0.20], [-0.06, 0.02, 0.22], mats));
  } else if (style === 'pistolSupport') {
    const lx = -(foreHx + 0.010);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.060, 0.054), mats.glove);
    palm.position.set(lx, -0.004, 0.006);
    const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.056, 0.015), mats.pad);
    knuck.position.set(lx - 0.008, -0.004, -0.016);
    root.add(palm, knuck);

    [0.011, -0.003, -0.016, -0.029].forEach((fy, i) => {
      root.add(makeTacticalFinger([lx, fy, -0.019], i === 3 ? 0.022 : 0.028, 0.020, 0.0068, [0, -0.96, 0], [0, -1.05, 0], mats));
    });
    root.add(makeTacticalFinger([lx + 0.002, 0.020, -0.008], 0.027, 0.020, 0.0080, [0.05, -0.06, 0], [0, 0, 0], mats));
    root.add(makeArticulatedArmChain([lx - 0.008, -0.016, 0.030], [-0.12, -0.13, 0.19], [-0.06, 0.02, 0.22], mats));
  } else {
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.018, 0.056), mats.glove);
    palm.position.set(0, 0.018, 0.004);
    const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.011, 0.015), mats.pad);
    knuck.position.set(0, 0.026, -0.016);
    root.add(palm, knuck);

    [-0.020, -0.007, 0.007, 0.020].forEach((fx, i) => {
      root.add(makeTacticalFinger([fx, 0.015, -0.017], i === 3 ? 0.022 : 0.028, 0.020, 0.0072, [-0.96, 0, 0], [-1.20, 0, 0], mats));
    });
    root.add(makeTacticalFinger([0.027, 0.008, 0.014], 0.025, 0.018, 0.0080, [-0.55, 0.45, 0], [-0.45, 0, 0], mats));
    root.add(makeArticulatedArmChain([-0.022, 0.020, 0.032], [-0.15, -0.10, 0.20], [-0.08, -0.04, 0.24], mats));
  }
  return root;
}

export function createSwatFirstPersonArms(skinId = 'sas_black') {
  const armsRoot = createSwatCharacter(skinId, null, 'none');
  const ud = armsRoot.userData;
  if (ud?.contactShadow) ud.contactShadow.visible = false;
  if (ud?.badge) ud.badge.visible = false;
  if (ud?.handSocket) ud.handSocket.visible = false;

  // Mostrar ÚNICAMENTE las mangas de tela camo y los guantes tácticos reales del FBX (EXACTAMENTE las mismas manos que ven los demás!)
  const geo = ud?.skinnedMesh?.geometry;
  const ng = geo?.userData?.namedGroups;
  if (geo && ng) {
    geo.clearGroups();
    if (ng.fpSleeves && ng.fpSleeves.count > 0) geo.addGroup(ng.fpSleeves.start, ng.fpSleeves.count, ng.fpSleeves.materialIndex);
    if (ng.gloves    && ng.gloves.count    > 0) geo.addGroup(ng.gloves.start,    ng.gloves.count,    ng.gloves.materialIndex);
  }
  if (ud?.skinnedMesh) ud.skinnedMesh.frustumCulled = false;

  armsRoot.scale.setScalar(1.15);
  armsRoot.rotation.set(0, Math.PI - 0.38, 0);
  armsRoot.position.set(0.08, -1.66, -0.18);
  return armsRoot;
}

const _fpPoleR = new THREE.Vector3(-0.72, 1.02, 0.16);
const _fpPoleL = new THREE.Vector3( 0.72, 1.00, 0.22);
const _fpPolePistolL = new THREE.Vector3(0.58, 0.98, 0.18);
const _fpPoleMinigunL = new THREE.Vector3(0.68, 1.40, 0.22);
const _fpRotDelta = new THREE.Quaternion();
const _fpRestInv = new THREE.Quaternion();
const _fpWepQuat = new THREE.Quaternion();
const _fpWepQuatInv = new THREE.Quaternion();
const _fpHandRotWorld = new THREE.Quaternion();

export function updateFirstPersonArms(fpRig, fpArms, spec, reloadProg = 0, downed = false) {
  const ud = fpArms?.userData;
  const rUd = fpRig?.userData;
  if (!ud || !ud.bones || !ud.restQuats || !rUd || !rUd.rHand || !rUd.lHand) return;

  // Anclar los hombros dinámicamente detrás del arma actual -> 100% de alcance natural en las 22 armas (incluyendo M249 y M60!)
  const fpScale = 1.15;
  fpArms.scale.setScalar(fpScale);
  fpArms.rotation.set(0, Math.PI - 0.38, 0);
  fpArms.position.set(
    fpRig.position.x - 0.08,
    fpRig.position.y - 1.46 * fpScale + 0.02,
    fpRig.position.z + 0.22
  );

  // Abrir/cerrar los dedos de forma sincronizada con la recarga: la mano suelta el guardamanos, toma el cargador y vuelve a cerrar.
  const fpReloadActive = reloadProg > 0 && reloadProg < 1;
  applyCharacterHandPose(
    ud,
    downed ? 0.18 : 0,
    downed ? 0.68 : (fpReloadActive ? reloadFingerOpen(reloadProg) : 0),
    0
  );

  // Restaurar pose neutra de brazos antes del 2-Bone IK
  ['RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm', 'LeftHand'].forEach((bn) => {
    if (ud.bones[bn] && ud.restQuats[bn]) ud.bones[bn].quaternion.copy(ud.restQuats[bn]);
  });
  if (fpArms.parent) fpArms.parent.updateMatrixWorld(true);
  fpArms.updateMatrixWorld(true);
  fpRig.updateMatrixWorld(true);

  const wUd = rUd.weapon?.userData;
  if (!wUd?.gripNode || !wUd?.muzzleNode) return;

  wUd.gripNode.getWorldPosition(_gripWorld);
  wUd.muzzleNode.getWorldPosition(_muzWorld);
  _wepFwdDir.subVectors(_muzWorld, _gripWorld).normalize();
  fpRig.getWorldQuaternion(_fpWepQuat);
  _wepUpVec.set(0, 1, 0).applyQuaternion(_fpWepQuat).normalize();
  _wepLeftDir.crossVectors(_wepUpVec, _wepFwdDir).normalize();
  _wepRightDir.copy(_wepLeftDir).negate();
  _wepUpVec.crossVectors(_wepFwdDir, _wepLeftDir).normalize();

  // 1) MANO DERECHA REAL FBX -> empuñadura o cerrojo
  rUd.rHand.getWorldPosition(_rTarget);
  _rTarget.addScaledVector(_wepRightDir, 0.008).addScaledVector(_wepFwdDir, 0.005);
  _hxR.copy(_wepUpVec);
  _hyR.copy(_wepFwdDir);
  _hzR.copy(_wepLeftDir);
  solveTwoBoneArmIKFull(
    fpArms, ud.bones.RightArm, ud.bones.RightForeArm, ud.bones.RightHand, ud.bones.RightHandMiddle1,
    _rTarget, _hxR, _hyR, _hzR, _fpPoleR
  );

  // 2) MANO IZQUIERDA REAL FBX -> guardamanos, cargador, corredera o baja al estar derribado
  if (downed && reloadProg <= 0) {
    _lTarget.set(0.32, 0.92, 0.20).applyMatrix4(fpArms.matrixWorld);
    _hxL.copy(_wepUpVec).negate();
    _hyL.copy(_wepFwdDir);
    _hzL.copy(_wepRightDir);
    solveTwoBoneArmIKFull(
      fpArms, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1,
      _lTarget, _hxL, _hyL, _hzL, _fpPoleL
    );
    return;
  }

  rUd.lHand.getWorldPosition(_lTarget);
  const isReloading = fpReloadActive;

  if (isReloading) {
    _hxL.copy(_wepUpVec).negate();
    _hyL.copy(_wepFwdDir);
    _hzL.copy(_wepRightDir);
    if (rUd.lHandRestRot) {
      _fpRestInv.setFromEuler(rUd.lHandRestRot).invert();
      _fpRotDelta.setFromEuler(rUd.lHand.rotation).multiply(_fpRestInv);
      _fpWepQuatInv.copy(_fpWepQuat).invert();
      _fpHandRotWorld.copy(_fpWepQuat).multiply(_fpRotDelta).multiply(_fpWepQuatInv);
      _hxL.applyQuaternion(_fpHandRotWorld);
      _hyL.applyQuaternion(_fpHandRotWorld);
      _hzL.applyQuaternion(_fpHandRotWorld);
    }
    solveTwoBoneArmIKFull(
      fpArms, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1,
      _lTarget, _hxL, _hyL, _hzL, _fpPoleL
    );
  } else if (spec?.slot === 2) {
    _lTarget.addScaledVector(_wepLeftDir, 0.016).addScaledVector(_wepFwdDir, 0.012).addScaledVector(_wepUpVec, -0.008);
    _hxL.copy(_wepUpVec).negate();
    _hyL.copy(_wepFwdDir);
    _hzL.copy(_wepRightDir);
    solveTwoBoneArmIKFull(
      fpArms, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1,
      _lTarget, _hxL, _hyL, _hzL, _fpPolePistolL
    );
  } else if (spec?.id === 'minigun') {
    _lTarget.addScaledVector(_wepUpVec, 0.012);
    _hxL.copy(_wepFwdDir);
    _hyL.copy(_wepRightDir);
    _hzL.copy(_wepUpVec).negate();
    solveTwoBoneArmIKFull(
      fpArms, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1,
      _lTarget, _hxL, _hyL, _hzL, _fpPoleMinigunL
    );
  } else if (spec?.lStyle === 'vertgrip') {
    _lTarget.addScaledVector(_wepLeftDir, 0.014);
    _hxL.copy(_wepUpVec).negate();
    _hyL.copy(_wepFwdDir);
    _hzL.copy(_wepRightDir);
    solveTwoBoneArmIKFull(
      fpArms, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1,
      _lTarget, _hxL, _hyL, _hzL, _fpPoleL
    );
  } else {
    _lTarget.addScaledVector(_wepUpVec, -0.014).addScaledVector(_wepLeftDir, 0.004);
    _hxL.copy(_wepFwdDir).negate();
    _hyL.copy(_wepRightDir);
    _hzL.copy(_wepUpVec);
    solveTwoBoneArmIKFull(
      fpArms, ud.bones.LeftArm, ud.bones.LeftForeArm, ud.bones.LeftHand, ud.bones.LeftHandMiddle1,
      _lTarget, _hxL, _hyL, _hzL, _fpPoleL
    );
  }
}

export function buildFirstPersonRig(weaponId, skinId = 'sas_black') {
  const spec = WEAPON_DB[weaponId] || WEAPON_DB.ak47;
  const rig = new THREE.Group();
  const wep = createWeaponMesh(weaponId);
  rig.add(wep);

  const isPistol = spec.slot === 2;

  const rHand = new THREE.Group();
  rHand.position.set(spec.grip[0], spec.grip[1], spec.grip[2]);
  rHand.rotation.set(spec.id === 'minigun' ? 0.04 : (isPistol ? 0.18 : 0.12), 0, 0);

  const lHand = new THREE.Group();
  lHand.position.set(spec.fore[0], spec.fore[1], spec.fore[2]);
  if (isPistol) {
    lHand.position.set(spec.grip[0] - 0.004, spec.grip[1] - 0.004, spec.grip[2] - 0.006);
    lHand.rotation.set(0.16, 0.06, 0);
  }

  let shellMesh = null;
  if (spec.reloadStyle === 'pump_shell') {
    shellMesh = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.052, 8), new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.45 }));
    hull.rotation.x = Math.PI * 0.5;
    const brass = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.016, 8), getPbrMaterial('brass', '#d4a843'));
    brass.rotation.x = Math.PI * 0.5; brass.position.z = 0.030;
    shellMesh.add(hull, brass);
    shellMesh.position.set(0.018, 0.020, -0.022);
    shellMesh.visible = false;
    lHand.add(shellMesh);
  }

  rig.add(rHand, lHand);
  rig.userData = {
    weapon: wep,
    flashMesh: wep.userData.flashMesh,
    muzzleNode: wep.userData.muzzleNode,
    ejectNode: wep.userData.ejectNode,
    shellMesh,
    rHand,
    rHandRest: rHand.position.clone(),
    rHandRestRot: rHand.rotation.clone(),
    lHand,
    lHandRest: lHand.position.clone(),
    lHandRestRot: lHand.rotation.clone(),
    spec
  };
  return rig;
}

export function createPlayerNameplate(tag = 'AMIGO') {
  const cv = document.createElement('canvas');
  cv.width = 320; cv.height = 84;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(1.45, 0.38, 1);
  sp.position.set(0, 2.15, 0);
  sp.renderOrder = 20;
  sp.userData = { cv, tex, lastKey: '' };
  updatePlayerNameplate(sp, tag, 100, false, false, 0);
  return sp;
}

export function updatePlayerNameplate(sp, tag, hp = 100, downed = false, dead = false, bleedT = 0) {
  if (!sp?.userData?.cv) return;
  const key = `${tag}|${Math.round(hp / 5)}|${downed ? 1 : 0}|${dead ? 1 : 0}|${Math.ceil(bleedT)}`;
  if (sp.userData.lastKey === key) return;
  sp.userData.lastKey = key;

  const cv = sp.userData.cv;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);

  // Fondo redondeado semitransparente
  c.fillStyle = downed ? 'rgba(153, 27, 27, 0.90)' : (dead ? 'rgba(30, 41, 59, 0.85)' : 'rgba(10, 18, 28, 0.80)');
  c.strokeStyle = downed ? '#fca5a5' : (dead ? '#94a3b8' : '#34d399');
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(14, 10, 292, 64, 14);
  c.fill(); c.stroke();

  c.font = '700 24px "Chakra Petch", sans-serif';
  c.textAlign = 'center';
  c.fillStyle = '#ffffff';
  c.fillText(String(tag || 'AMIGO').slice(0, 16), 160, 38);

  if (dead) {
    c.font = '700 18px "Chakra Petch", sans-serif';
    c.fillStyle = '#cbd5e1';
    c.fillText('☠️ CAÍDO', 160, 64);
  } else if (downed) {
    c.font = '700 19px "Chakra Petch", sans-serif';
    c.fillStyle = '#fef08a';
    c.fillText(`✚ REVIVIR (${Math.max(0, Math.ceil(bleedT))}s)`, 160, 64);
  } else {
    // Barra de vida verde del compañero
    const pct = Math.max(0, Math.min(1, hp / 100));
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.fillRect(46, 52, 228, 12);
    c.fillStyle = pct > 0.35 ? '#22c55e' : '#ef4444';
    c.fillRect(46, 52, 228 * pct, 12);
  }
  sp.userData.tex.needsUpdate = true;
}

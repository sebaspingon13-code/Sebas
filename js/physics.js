import * as THREE from 'three';

const RAGDOLL_GROUPS = (0x0002 << 16) | 0xFFFD;
let maxActiveRagdolls = 3;
export function setMaxRagdolls(n) { maxActiveRagdolls = Math.max(1, Math.min(6, n | 0)); }

let RAPIER = null;

async function loadRapierWithFallback() {
  if (RAPIER) return RAPIER;
  const urls = [
    'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/+esm',
    'https://esm.sh/@dimforge/rapier3d-compat@0.14.0'
  ];
  for (const url of urls) {
    try {
      const mod = await Promise.race([
        import(url),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5500))
      ]);
      const lib = mod?.default || mod;
      if (lib && typeof lib.init === 'function') {
        await Promise.race([
          lib.init(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('init timeout')), 5500))
        ]);
        RAPIER = lib;
        return RAPIER;
      }
    } catch {
      // Intenta siguiente CDN o cae al motor físico JS integrado
    }
  }
  return null;
}

// Cuerpo rígido liviano de respaldo en JS puro (usado solo si el navegador/red bloquea Rapier WASM)
class JsBody {
  constructor(x, y, z, dynamic = false, hx = 0.4, hy = 0.5, hz = 0.4, mass = 20) {
    this.x = x; this.y = y; this.z = z;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.qx = 0; this.qy = 0; this.qz = 0; this.qw = 1;
    this.avx = 0; this.avy = 0; this.avz = 0;
    this.dynamic = dynamic;
    this.hx = hx; this.hy = hy; this.hz = hz;
    this.mass = Math.max(1, mass);
    this.sleeping = false;
  }
  translation() { return { x: this.x, y: this.y, z: this.z }; }
  rotation() { return { x: this.qx, y: this.qy, z: this.qz, w: this.qw }; }
  setNextKinematicTranslation(p) { this.x = p.x; this.y = p.y; this.z = p.z; }
  applyImpulse(imp) {
    this.sleeping = false;
    const invM = 1 / this.mass;
    this.vx += imp.x * invM; this.vy += imp.y * invM; this.vz += imp.z * invM;
  }
  applyTorqueImpulse(t) {
    this.sleeping = false;
    this.avx += t.x * 0.25; this.avy += t.y * 0.25; this.avz += t.z * 0.25;
  }
  sleep() { this.sleeping = true; this.vx = this.vy = this.vz = this.avx = this.avy = this.avz = 0; }
  wakeUp() { this.sleeping = false; }
}

const _qStep = new THREE.Quaternion();
const _qAng = new THREE.Quaternion();
const _eAng = new THREE.Euler();

export class PhysicsWorld {
  constructor() {
    this.useRapier = false;
    this.world = null;
    this.playerBody = null;
    this.playerCollider = null;
    this.controller = null;
    this.dynamicBodies = [];
    this.ragdolls = [];
    this.staticBoxes = [];
    this.staticRayBoxes = [];
    this.colliderToEntity = new Map();
    this._nextHandle = 1;
  }

  async init() {
    const lib = await loadRapierWithFallback();
    this.useRapier = !!lib;
    this.reset();
  }

  reset() {
    if (this.useRapier && this.world) {
      try { this.world.free(); } catch {}
    }
    this.dynamicBodies = [];
    this.ragdolls = [];
    this.staticBoxes = [];
    this.staticRayBoxes = [];
    this.colliderToEntity.clear();
    this._nextHandle = 1;

    if (this.useRapier && RAPIER) {
      this.world = new RAPIER.World({ x: 0, y: -22.0, z: 0 });
      const groundDesc = RAPIER.ColliderDesc.cuboid(120, 0.5, 120).setTranslation(0, -0.5, 0);
      this.world.createCollider(groundDesc);

      const pDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 1.05, 8);
      this.playerBody = this.world.createRigidBody(pDesc);
      const cDesc = RAPIER.ColliderDesc.capsule(0.55, 0.36);
      this.playerCollider = this.world.createCollider(cDesc, this.playerBody);

      this.controller = this.world.createCharacterController(0.06);
      this.controller.enableAutostep(0.42, 0.25, true);
      this.controller.enableSnapToGround(0.25);
      this.controller.setMaxSlopeClimbAngle(48 * Math.PI / 180);
    } else {
      this.world = null;
      this.playerBody = new JsBody(0, 1.05, 8, false, 0.38, 0.91, 0.38, 80);
      this.playerCollider = null;
      this.controller = null;
    }
  }

  addStaticBox(x, y, z, hx, hy, hz, entity = null) {
    const boxObj = { minX: x - hx, maxX: x + hx, minY: y - hy, maxY: y + hy, minZ: z - hz, maxZ: z + hz, entity };
    this.staticRayBoxes.push(boxObj);
    if (y - hy < 2.2) {
      this.staticBoxes.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, maxY: y + hy });
    }
    if (this.useRapier && this.world) {
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
      );
      if (entity) this.colliderToEntity.set(col.handle, entity);
      return col;
    }
    const handle = this._nextHandle++;
    if (entity) this.colliderToEntity.set(handle, entity);
    return { handle };
  }

  addDynamicBox(mesh, x, y, z, hx, hy, hz, mass = 18, entity = null) {
    if (this.useRapier && this.world) {
      const rb = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinearDamping(0.6).setAngularDamping(0.8)
      );
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setMass(mass).setRestitution(0.25),
        rb
      );
      if (entity) this.colliderToEntity.set(col.handle, entity);
      const item = { body: rb, collider: col, mesh, life: Infinity, removed: false, hx, hy, hz, entity };
      this.dynamicBodies.push(item);
      return item;
    }
    const rb = new JsBody(x, y, z, true, hx, hy, hz, mass);
    const handle = this._nextHandle++;
    if (entity) this.colliderToEntity.set(handle, entity);
    const item = { body: rb, collider: { handle }, mesh, life: Infinity, removed: false, hx, hy, hz, entity };
    this.dynamicBodies.push(item);
    return item;
  }

  removeDynamicBody(item, scene = null) {
    if (!item || item.removed) return;
    item.removed = true;
    const idx = this.dynamicBodies.indexOf(item);
    if (idx >= 0) this.dynamicBodies.splice(idx, 1);
    if (item.collider) this.colliderToEntity.delete(item.collider.handle);
    if (scene && item.mesh && item.mesh.parent) item.mesh.parent.remove(item.mesh);
    if (this.useRapier && this.world) {
      try { if (item.body) this.world.removeRigidBody(item.body); } catch {}
    }
    item.body = null;
    item.collider = null;
  }

  isPointBlocked(x, z, radius = 0.52) {
    for (let i = 0; i < this.staticBoxes.length; i++) {
      const b = this.staticBoxes[i];
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  resolveCircleStatic(ent, radius = 0.44) {
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (let i = 0; i < this.staticBoxes.length; i++) {
        const b = this.staticBoxes[i];
        const cx = Math.max(b.minX, Math.min(ent.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(ent.z, b.maxZ));
        const dx = ent.x - cx;
        const dz = ent.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const push = radius - d + 0.002;
          ent.x += (dx / d) * push;
          ent.z += (dz / d) * push;
        } else {
          const left = Math.abs(ent.x - b.minX);
          const right = Math.abs(b.maxX - ent.x);
          const front = Math.abs(ent.z - b.minZ);
          const back = Math.abs(b.maxZ - ent.z);
          const minEdge = Math.min(left, right, front, back);
          if (minEdge === left) ent.x = b.minX - radius - 0.002;
          else if (minEdge === right) ent.x = b.maxX + radius + 0.002;
          else if (minEdge === front) ent.z = b.minZ - radius - 0.002;
          else ent.z = b.maxZ + radius + 0.002;
        }
        changed = true;
      }
      if (!changed) break;
    }
  }

  spawnArticulatedRagdoll(zombieRoot, worldGroup, impulse, headshot = false) {
    while (this.ragdolls.length >= maxActiveRagdolls) {
      this.removeRagdoll(this.ragdolls[0], worldGroup);
    }

    const ud = zombieRoot.userData;
    const partsSpec = ud?.ragdollParts;
    if (!partsSpec || !partsSpec.length) return null;

    zombieRoot.updateMatrixWorld(true);
    const bodyMap = {};
    const ragParts = [];
    const joints = [];
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const severedSet = zombieRoot.userData?.severedParts || new Set();

    for (const def of partsSpec) {
      if (severedSet.has(def.limbKey) || !def.mesh || !def.mesh.visible) continue;
      const grp = def.mesh;
      grp.getWorldPosition(wp);
      grp.getWorldQuaternion(wq);
      worldGroup.attach(grp);

      if (this.useRapier && this.world) {
        const rb = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(wp.x, Math.max(def.rad + 0.05, wp.y), wp.z)
            .setRotation({ x: wq.x, y: wq.y, z: wq.z, w: wq.w })
            .setLinearDamping(0.55)
            .setAngularDamping(2.4)
        );
        const col = this.world.createCollider(
          RAPIER.ColliderDesc.capsule(def.halfH, def.rad)
            .setMass(def.mass)
            .setFriction(0.85)
            .setRestitution(0.08)
            .setCollisionGroups(RAGDOLL_GROUPS),
          rb
        );
        bodyMap[def.name] = rb;
        ragParts.push({ name: def.name, limbKey: def.limbKey, rad: def.rad, halfH: def.halfH, body: rb, collider: col, mesh: grp });
      } else {
        const rb = new JsBody(wp.x, Math.max(def.rad + 0.05, wp.y), wp.z, true, def.rad, def.halfH + def.rad, def.rad, def.mass);
        rb.qx = wq.x; rb.qy = wq.y; rb.qz = wq.z; rb.qw = wq.w;
        bodyMap[def.name] = rb;
        ragParts.push({ name: def.name, limbKey: def.limbKey, rad: def.rad, halfH: def.halfH, body: rb, collider: null, mesh: grp });
      }
    }

    if (zombieRoot.parent) zombieRoot.parent.remove(zombieRoot);

    if (this.useRapier && this.world) {
      for (const jDef of (ud.ragdollJoints || [])) {
        const bA = bodyMap[jDef.parent];
        const bB = bodyMap[jDef.child];
        if (!bA || !bB) continue;
        try {
          const jd = RAPIER.JointData.spherical(
            { x: jDef.a1[0], y: jDef.a1[1], z: jDef.a1[2] },
            { x: jDef.a2[0], y: jDef.a2[1], z: jDef.a2[2] }
          );
          const j = this.world.createImpulseJoint(jd, bA, bB, false);
          joints.push({ handle: j, parent: jDef.parent, child: jDef.child, broken: false });
        } catch {}
      }
    } else {
      for (const jDef of (ud.ragdollJoints || [])) {
        if (bodyMap[jDef.parent] && bodyMap[jDef.child]) {
          joints.push({ handle: null, parent: jDef.parent, child: jDef.child, broken: false, bA: bodyMap[jDef.parent], bB: bodyMap[jDef.child], restDist: Math.hypot(jDef.a1[0]-jDef.a2[0], jDef.a1[1]-jDef.a2[1], jDef.a1[2]-jDef.a2[2]) + 0.12 });
        }
      }
    }

    const torsoRb = bodyMap.torso;
    const headRb = bodyMap.head;
    if (torsoRb) {
      torsoRb.applyImpulse({ x: impulse.x * 0.45, y: Math.min(7, impulse.y * 0.35), z: impulse.z * 0.45 }, true);
      torsoRb.applyTorqueImpulse({ x: (Math.random() - 0.5) * 4, y: (Math.random() - 0.5) * 5, z: (Math.random() - 0.5) * 4 }, true);
    }
    if (headshot && headRb) {
      headRb.applyImpulse({ x: impulse.x * 0.30, y: 2.5, z: impulse.z * 0.30 }, true);
    }

    const ragObj = {
      parts: ragParts,
      torsoBody: torsoRb || (ragParts[0]?.body || null),
      joints,
      jointDefs: ud.ragdollJoints || [],
      stumps: ud.stumps || {},
      severedParts: new Set(ud.severedParts || []),
      limbHp: {
        head: 30,
        armL_u: 38, armL_l: 30, handL: 22,
        armR_u: 38, armR_l: 30, handR: 22,
        legL_u: 44, legL_l: 34, footL: 24,
        legR_u: 44, legR_l: 34, footR: 24
      },
      life: 14.0,
      age: 0,
      poolSpawned: false,
      sleeping: false,
      removed: false
    };
    this.ragdolls.push(ragObj);
    return ragObj;
  }

  removeRagdoll(rag, scene) {
    if (!rag || rag.removed) return;
    rag.removed = true;
    const idx = this.ragdolls.indexOf(rag);
    if (idx >= 0) this.ragdolls.splice(idx, 1);

    if (this.useRapier && this.world) {
      for (const j of rag.joints) {
        if (!j.broken) { try { this.world.removeImpulseJoint(j.handle, false); } catch {} }
      }
    }
    for (const p of rag.parts) {
      if (scene && p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
      if (this.useRapier && this.world) {
        try { if (p.body) this.world.removeRigidBody(p.body); } catch {}
      }
    }
    rag.joints.length = 0;
    rag.parts.length = 0;
  }

  spawnSeveredLimb(mesh, worldGroup, impulse, halfH = 0.16, rad = 0.06, mass = 5) {
    if (!mesh) return;
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    mesh.getWorldPosition(wp);
    mesh.getWorldQuaternion(wq);
    worldGroup.attach(mesh);

    if (this.useRapier && this.world) {
      const rb = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(wp.x, Math.max(rad + 0.08, wp.y), wp.z)
          .setRotation({ x: wq.x, y: wq.y, z: wq.z, w: wq.w })
          .setLinearDamping(0.35)
          .setAngularDamping(0.65)
      );
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.capsule(halfH, rad)
          .setMass(mass)
          .setFriction(0.75)
          .setRestitution(0.22)
          .setCollisionGroups(RAGDOLL_GROUPS),
        rb
      );
      rb.applyImpulse(impulse, true);
      rb.applyTorqueImpulse({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 }, true);
      this.dynamicBodies.push({ body: rb, collider: col, mesh, life: 10, removed: false, hx: rad, hy: halfH + rad, hz: rad });
    } else {
      const rb = new JsBody(wp.x, Math.max(rad + 0.08, wp.y), wp.z, true, rad, halfH + rad, rad, mass);
      rb.qx = wq.x; rb.qy = wq.y; rb.qz = wq.z; rb.qw = wq.w;
      rb.applyImpulse(impulse);
      rb.applyTorqueImpulse({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 });
      this.dynamicBodies.push({ body: rb, collider: null, mesh, life: 10, removed: false, hx: rad, hy: halfH + rad, hz: rad });
    }
  }

  raycastRagdolls(origin, dir, maxDist = 135) {
    let best = null;
    let bestDist = maxDist;
    const wp = new THREE.Vector3();
    const to = new THREE.Vector3();
    const cl = new THREE.Vector3();

    for (const rag of this.ragdolls) {
      if (rag.removed) continue;
      for (const p of rag.parts) {
        if (!p.body || !p.mesh) continue;
        const t = p.body.translation();
        wp.set(t.x, t.y, t.z);
        to.subVectors(wp, origin);
        const proj = to.dot(dir);
        if (proj < 0 || proj > bestDist) continue;
        cl.copy(origin).addScaledVector(dir, proj);
        const hitR = Math.max(0.16, p.rad + p.halfH * 0.72);
        if (cl.distanceToSquared(wp) <= hitR * hitR) {
          bestDist = proj;
          best = { rag, part: p, dist: proj, point: cl.clone() };
        }
      }
    }
    return best;
  }

  damageRagdollCorpse(rag, part, dmg, dir, kb) {
    if (!rag || rag.removed || !part || !part.body) return false;
    const imp = Math.max(4.5, kb * 0.65);
    part.body.applyImpulse({ x: dir.x * imp, y: 1.8 + Math.random() * 1.4, z: dir.z * imp }, true);
    part.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * 4.5, y: (Math.random() - 0.5) * 4.5, z: (Math.random() - 0.5) * 4.5 }, true);
    rag.sleeping = false; rag.age = 0;
    for (const rp of rag.parts) { try { rp.body.wakeUp(); } catch {} }
    rag.life = Math.max(rag.life, 8.0);

    const lk = part.limbKey;
    if (lk && lk !== 'torso' && !rag.severedParts.has(lk) && rag.limbHp[lk] !== undefined) {
      rag.limbHp[lk] -= dmg;
      if (rag.limbHp[lk] <= 0) {
        rag.severedParts.add(lk);
        if (rag.stumps?.[lk]) rag.stumps[lk].visible = true;
        for (const j of rag.joints) {
          if (!j.broken && j.child === part.name) {
            j.broken = true;
            if (this.useRapier && this.world && j.handle) {
              try { this.world.removeImpulseJoint(j.handle, true); } catch {}
            }
          }
        }
        part.body.applyImpulse({
          x: dir.x * (imp * 1.45) + (Math.random() - 0.5) * 3.5,
          y: 3.8 + Math.random() * 2.4,
          z: dir.z * (imp * 1.45) + (Math.random() - 0.5) * 3.5
        }, true);
        return true;
      }
    }
    return false;
  }

  applyRadialExplosion(cx, cy, cz, radius, strength) {
    const pushBody = (rb, mul = 1) => {
      if (!rb) return;
      const t = rb.translation();
      const dx = t.x - cx, dy = (t.y - cy) + 0.6, dz = t.z - cz;
      const d = Math.hypot(dx, dy, dz);
      if (d < radius && d > 0.05) {
        const falloff = (1 - d / radius) * strength * mul;
        rb.applyImpulse({ x: (dx / d) * falloff, y: Math.max(3, (dy / d) * falloff * 0.8), z: (dz / d) * falloff }, true);
      }
    };
    for (const d of this.dynamicBodies) if (!d.removed) pushBody(d.body, 1.0);
    for (const rag of this.ragdolls) {
      if (rag.removed) continue;
      rag.sleeping = false; rag.age = 0;
      for (const p of rag.parts) {
        if (!p.body) continue;
        const t = p.body.translation();
        const dist = Math.hypot(t.x - cx, t.z - cz);
        pushBody(p.body, 0.42);
        if (dist < radius * 0.48 && p.limbKey !== 'torso' && !rag.severedParts.has(p.limbKey) && Math.random() < 0.55) {
          const dir = new THREE.Vector3(t.x - cx, 0.45, t.z - cz).normalize();
          this.damageRagdollCorpse(rag, p, 999, dir, 28);
        }
      }
    }
  }

  movePlayer(dx, dy, dz) {
    if (this.useRapier && this.controller) {
      this.controller.computeColliderMovement(this.playerCollider, { x: dx, y: dy, z: dz });
      const mv = this.controller.computedMovement();
      const cur = this.playerBody.translation();
      this.playerBody.setNextKinematicTranslation({ x: cur.x + mv.x, y: cur.y + mv.y, z: cur.z + mv.z });
      return {
        pos: { x: cur.x + mv.x, y: cur.y + mv.y, z: cur.z + mv.z },
        grounded: this.controller.computedGrounded()
      };
    }
    const p = this.playerBody;
    p.x += dx; p.z += dz; p.y += dy;
    let grounded = false;
    if (p.y <= 0.91) { p.y = 0.91; grounded = true; }
    this.resolveCircleStatic(p, 0.42);
    return { pos: { x: p.x, y: p.y, z: p.z }, grounded };
  }

  _rayAabb(origin, dir, minX, maxX, minY, maxY, minZ, maxZ, maxDist) {
    let tmin = 0, tmax = maxDist;
    const axes = [
      [origin.x, dir.x, minX, maxX],
      [origin.y, dir.y, minY, maxY],
      [origin.z, dir.z, minZ, maxZ]
    ];
    for (let i = 0; i < 3; i++) {
      const o = axes[i][0], d = axes[i][1], lo = axes[i][2], hi = axes[i][3];
      if (Math.abs(d) < 1e-7) {
        if (o < lo || o > hi) return -1;
      } else {
        let t1 = (lo - o) / d, t2 = (hi - o) / d;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return -1;
      }
    }
    return tmin >= 0 ? tmin : -1;
  }

  raycast(origin, dir, maxDist = 140) {
    if (this.useRapier && this.world) {
      const ray = new RAPIER.Ray(origin, dir);
      const hit = this.world.castRay(ray, maxDist, true, undefined, undefined, this.playerCollider);
      if (!hit) return null;
      const pt = ray.pointAt(hit.timeOfImpact);
      return {
        dist: hit.timeOfImpact,
        point: pt,
        entity: this.colliderToEntity.get(hit.collider.handle) || null,
        collider: hit.collider
      };
    }
    let bestT = maxDist;
    let bestEntity = null;
    if (dir.y < -1e-5) {
      const tg = -origin.y / dir.y;
      if (tg > 0 && tg < bestT) bestT = tg;
    }
    for (let i = 0; i < this.staticRayBoxes.length; i++) {
      const b = this.staticRayBoxes[i];
      const t = this._rayAabb(origin, dir, b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, bestT);
      if (t >= 0 && t < bestT) { bestT = t; bestEntity = b.entity || null; }
    }
    for (let i = 0; i < this.dynamicBodies.length; i++) {
      const d = this.dynamicBodies[i];
      if (d.removed || !d.body) continue;
      const b = d.body;
      const t = this._rayAabb(origin, dir, b.x - d.hx, b.x + d.hx, b.y - d.hy, b.y + d.hy, b.z - d.hz, b.z + d.hz, bestT);
      if (t >= 0 && t < bestT) { bestT = t; bestEntity = d.entity || null; }
    }
    if (bestT >= maxDist) return null;
    return {
      dist: bestT,
      point: { x: origin.x + dir.x * bestT, y: origin.y + dir.y * bestT, z: origin.z + dir.z * bestT },
      entity: bestEntity,
      collider: null
    };
  }

  _stepJsBody(b, dt) {
    if (!b || b.sleeping) return;
    b.vy -= 22.0 * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    const minY = Math.max(0.08, b.hy * 0.65);
    if (b.y < minY) {
      b.y = minY;
      if (b.vy < -1.2) b.vy = -b.vy * 0.22; else b.vy = 0;
      b.vx *= Math.exp(-6.5 * dt); b.vz *= Math.exp(-6.5 * dt);
      b.avx *= Math.exp(-6.0 * dt); b.avy *= Math.exp(-6.0 * dt); b.avz *= Math.exp(-6.0 * dt);
    } else {
      b.vx *= Math.exp(-0.8 * dt); b.vz *= Math.exp(-0.8 * dt);
    }
    this.resolveCircleStatic(b, Math.max(0.12, b.hx));
    if (Math.abs(b.avx) + Math.abs(b.avy) + Math.abs(b.avz) > 0.01) {
      _qStep.set(b.qx, b.qy, b.qz, b.qw);
      _eAng.set(b.avx * dt, b.avy * dt, b.avz * dt);
      _qAng.setFromEuler(_eAng);
      _qStep.premultiply(_qAng).normalize();
      b.qx = _qStep.x; b.qy = _qStep.y; b.qz = _qStep.z; b.qw = _qStep.w;
    }
  }

  step(dt, scene) {
    const stepDt = Math.min(dt, 1 / 30);
    if (this.useRapier && this.world) {
      this.world.timestep = stepDt;
      this.world.step();
    } else {
      for (let i = 0; i < this.dynamicBodies.length; i++) {
        const d = this.dynamicBodies[i];
        if (!d.removed && d.body) this._stepJsBody(d.body, stepDt);
      }
      for (let i = 0; i < this.ragdolls.length; i++) {
        const rag = this.ragdolls[i];
        if (rag.removed || rag.sleeping) continue;
        for (const p of rag.parts) this._stepJsBody(p.body, stepDt);
        // Restricción elástica simple de articulaciones en modo fallback
        for (const j of rag.joints) {
          if (j.broken || !j.bA || !j.bB) continue;
          const dx = j.bB.x - j.bA.x, dy = j.bB.y - j.bA.y, dz = j.bB.z - j.bA.z;
          const dist = Math.hypot(dx, dy, dz) || 0.001;
          if (dist > j.restDist) {
            const pull = (dist - j.restDist) * 0.42;
            const nx = dx / dist, ny = dy / dist, nz = dz / dist;
            j.bB.x -= nx * pull; j.bB.y -= ny * pull; j.bB.z -= nz * pull;
          }
        }
      }
    }

    for (let i = this.dynamicBodies.length - 1; i >= 0; i--) {
      const d = this.dynamicBodies[i];
      if (d.removed || !d.body) { this.dynamicBodies.splice(i, 1); continue; }
      const t = d.body.translation();
      const r = d.body.rotation();
      d.mesh.position.set(t.x, t.y, t.z);
      d.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      if (Number.isFinite(d.life)) {
        d.life -= dt;
        if (d.life <= 0) this.removeDynamicBody(d, scene);
      }
    }

    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const rag = this.ragdolls[i];
      if (rag.removed) { this.ragdolls.splice(i, 1); continue; }
      rag.age += dt;
      if (!rag.sleeping) {
        for (const p of rag.parts) {
          const t = p.body.translation();
          const r = p.body.rotation();
          p.mesh.position.set(t.x, t.y, t.z);
          p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
        }
        if (rag.age > 3.2) {
          rag.sleeping = true;
          for (const p of rag.parts) { try { p.body.sleep(); } catch {} }
        }
      }
      rag.life -= dt;
      if (rag.life <= 0) this.removeRagdoll(rag, scene);
    }
  }
}

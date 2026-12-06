import * as THREE from 'three';

const matCache = new Map();
const texCache = new Map();
const _isMobileDev = (typeof window !== 'undefined') && (('ontouchstart' in window) || (navigator.maxTouchPoints > 0));
function normalizeTexLevel(lv) {
  if (lv === 'basic' || lv === 'low' || lv === 'ultra120') return 'basic';
  if (lv === 'med' || lv === 'high') return lv;
  return _isMobileDev ? 'med' : 'high';
}
let currentGfxQuality = normalizeTexLevel(localStorage.getItem('nxs3d_gfx'));
const trackedMats = [];

export function getTextureQuality() { return currentGfxQuality; }

export function setTextureQuality(level) {
  currentGfxQuality = normalizeTexLevel(level);
  localStorage.setItem('nxs3d_gfx', currentGfxQuality);
  const aniso = currentGfxQuality === 'basic' ? 1 : (currentGfxQuality === 'med' ? 2 : 4);

  for (const entry of trackedMats) {
    const m = entry.mat;
    if (m.map) { m.map.anisotropy = aniso; m.map.needsUpdate = true; }
    if (currentGfxQuality === 'basic') {
      m.normalMap = null;
      m.roughnessMap = null;
      m.roughness = entry.baseRough;
      m.envMapIntensity = 0.28;
    } else if (currentGfxQuality === 'med') {
      if (!entry.normalMap && entry.srcCanvas) {
        let nm = buildNormalMapFromCanvas(entry.srcCanvas, entry.baseKey, entry.nStr);
        if (entry.repeat !== 1) { nm = nm.clone(); nm.repeat.set(entry.repeat, entry.repeat); nm.needsUpdate = true; }
        entry.normalMap = nm;
      }
      m.normalMap = entry.normalMap;
      m.normalScale?.set(entry.nScale * 0.65, entry.nScale * 0.65);
      m.roughnessMap = null;
      m.roughness = entry.baseRough;
      m.envMapIntensity = entry.envInt * 0.85;
    } else {
      if (!entry.normalMap && entry.srcCanvas) {
        let nm = buildNormalMapFromCanvas(entry.srcCanvas, entry.baseKey, entry.nStr);
        if (entry.repeat !== 1) { nm = nm.clone(); nm.repeat.set(entry.repeat, entry.repeat); nm.needsUpdate = true; }
        entry.normalMap = nm;
      }
      if (!entry.roughnessMap && entry.srcCanvas) {
        let rm = buildRoughnessMapFromCanvas(entry.srcCanvas, entry.baseKey, entry.baseRough, entry.rCont);
        if (entry.repeat !== 1) { rm = rm.clone(); rm.repeat.set(entry.repeat, entry.repeat); rm.needsUpdate = true; }
        entry.roughnessMap = rm;
      }
      m.normalMap = entry.normalMap;
      m.normalScale?.set(entry.nScale, entry.nScale);
      m.roughnessMap = entry.roughnessMap;
      m.roughness = 1.0;
      m.envMapIntensity = entry.envInt;
    }
    m.needsUpdate = true;
  }
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const cl = (v) => Math.max(0, Math.min(255, v));
  return `rgb(${cl((n >> 16) + amt)},${cl(((n >> 8) & 255) + amt)},${cl((n & 255) + amt)})`;
}

// Patrón militar táctico realista: tonos desaturados de bajo contraste y micro-trama fina (NADA de manchas gigantes)
function drawMilitaryCamo(c, size, rnd, palette, mode = 'multicam') {
  c.fillStyle = palette[0];
  c.fillRect(0, 0, size, size);

  if (mode === 'digital') {
    // Camo digital MARPAT/UCP fino y sutil
    const cell = 8;
    for (let ci = 1; ci < palette.length; ci++) {
      c.fillStyle = palette[ci];
      const clusters = 55;
      for (let i = 0; i < clusters; i++) {
        let gx = Math.floor(rnd() * (size / cell));
        let gy = Math.floor(rnd() * (size / cell));
        const steps = 6 + Math.floor(rnd() * 10);
        for (let s = 0; s < steps; s++) {
          const px = ((gx % (size / cell)) + (size / cell)) % (size / cell) * cell;
          const py = ((gy % (size / cell)) + (size / cell)) % (size / cell) * cell;
          c.fillRect(px, py, cell, cell);
          gx += Math.floor(rnd() * 3) - 1;
          gy += Math.floor(rnd() * 3) - 1;
        }
      }
    }
  } else {
    // Camo MultiCam / Selva moderno: formas finas orgánicas con transición sutil
    for (let ci = 1; ci < palette.length; ci++) {
      c.fillStyle = palette[ci];
      const count = ci === palette.length - 1 ? 38 : 54;
      for (let i = 0; i < count; i++) {
        const cx = rnd() * size;
        const cy = rnd() * size;
        const rx = 10 + rnd() * 24;
        const ry = 6 + rnd() * 14;
        const rot = rnd() * Math.PI;
        const drawShape = (ox, oy) => {
          c.save();
          c.translate(cx + ox, cy + oy);
          c.rotate(rot);
          c.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const rad = 0.72 + ((k * 29 + i * 17) % 9) * 0.05;
            const px = Math.cos(a) * rx * rad;
            const py = Math.sin(a) * ry * rad;
            if (k === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.closePath();
          c.fill();
          c.restore();
        };
        drawShape(0, 0);
        if (cx < 40) drawShape(size, 0);
        if (cx > size - 40) drawShape(-size, 0);
        if (cy < 40) drawShape(0, size);
        if (cy > size - 40) drawShape(0, -size);
      }
    }
  }

  // Micro-tejido ripstop + grano de tela sutil que unifica los tonos
  c.strokeStyle = 'rgba(0,0,0,0.05)';
  c.lineWidth = 1;
  for (let p = 0; p < size; p += 6) {
    c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
    c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
  }
  for (let i = 0; i < 2200; i++) {
    c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
    c.fillRect(rnd() * size, rnd() * size, 2, 2);
  }
}

function buildCanvasTex(preset, hex, size = 512) {
  const key = `${preset}|${hex}|${size}`;
  if (texCache.has(key)) return texCache.get(key);

  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  const rnd = seededRand(preset.length * 997 + parseInt(hex.slice(1), 16));

  c.fillStyle = hex;
  c.fillRect(0, 0, size, size);

  // ===== CAMUFLAJES MILITARES REALISTAS (DESATURADOS, FINOS Y COHESIVOS) =====
  if (preset === 'camo_woodland') {
    drawMilitaryCamo(c, size, rnd, ['#434f39', '#343f2c', '#53493a', '#262b22'], 'multicam');
  } else if (preset === 'camo_multicam') {
    drawMilitaryCamo(c, size, rnd, ['#9e8d71', '#87765b', '#6d6952', '#5b4d3c'], 'multicam');
  } else if (preset === 'camo_urban') {
    drawMilitaryCamo(c, size, rnd, ['#49515a', '#5c6570', '#383f47', '#292e35'], 'digital');
  } else if (preset === 'camo_blackops') {
    drawMilitaryCamo(c, size, rnd, ['#242930', '#1d2127', '#2d333c', '#16191e'], 'digital');
  }
  // ===== TEXTURAS METÁLICAS LISAS Y LIMPIAS DE ARMAS (ACERO FRESADO REAL — CERO ASPECTO DE PIEDRA!) =====
  else if (preset === 'gunmetal' || preset === 'gunmetal_dark' || preset === 'tan_metal') {
    // Acero pavonado / anodizado satinado súper limpio con micro-cepillado longitudinal fino
    const brushA = preset === 'gunmetal' ? 0.024 : 0.018;
    for (let y = 0; y < size; y++) {
      const al = (rnd() - 0.5) * brushA * 2;
      c.fillStyle = al > 0 ? `rgba(235,245,255,${al})` : `rgba(0,0,0,${-al * 1.15})`;
      c.fillRect(0, y, size, 1);
    }
    // Reflejo anisotrópico sutil + rayones finos metálicos (sin puntos ni manchas de piedra!)
    c.lineWidth = 1.0;
    for (let i = 0; i < 28; i++) {
      const x = rnd() * size, y = rnd() * size;
      const len = 18 + rnd() * 55;
      c.strokeStyle = `rgba(220,232,245,${0.04 + rnd() * 0.05})`;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + len, y + (rnd() - 0.5) * 1.5); c.stroke();
    }
  } else if (preset === 'm9_steel' || preset === 'brass') {
    // Acero inoxidable / cromo cepillado fino y latón pulido
    const a = preset === 'm9_steel' ? 0.032 : 0.024;
    for (let y = 0; y < size; y++) {
      const al = (rnd() - 0.5) * a * 2;
      c.fillStyle = al > 0 ? `rgba(255,255,255,${al})` : `rgba(0,0,0,${-al * 1.05})`;
      c.fillRect(0, y, size, 1);
    }
    for (let i = 0; i < 36; i++) {
      const x = rnd() * size, y = rnd() * size;
      c.strokeStyle = preset === 'm9_steel' ? 'rgba(255,255,255,0.08)' : 'rgba(255,238,185,0.08)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 28 + rnd() * 75, y); c.stroke();
    }
  } else if (preset === 'polymer_blk' || preset === 'tan_poly' || preset === 'od_green') {
    // Polímero táctico mate liso con micro-grano fino uniforme (elegante, cero piedra!)
    for (let i = 0; i < 2400; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.034)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
    for (let y = 0; y < size; y += 8) {
      c.fillStyle = 'rgba(0,0,0,0.025)';
      c.fillRect(0, y, size, 1);
    }
  } else if (preset === 'wood_ak' || preset === 'wood_walnut') {
    // Madera barnizada lisa con vetas continuas y brillo satinado natural
    for (let y = 0; y < size; y += 2) {
      const t = (y / size) * Math.PI * 2;
      const ring = Math.sin(t * 2.0) * 0.45 + Math.sin(t * 5.0 + 1.1) * 0.35 + Math.sin(t * 11.0 + 0.4) * 0.20;
      const darkA = 0.04 + (ring + 1) * 0.075;
      c.fillStyle = `rgba(24,8,2,${darkA})`;
      c.fillRect(0, y, size, 2);
      if (ring > 0.5) {
        c.fillStyle = 'rgba(255,205,135,0.055)';
        c.fillRect(0, y, size, 1.5);
      }
    }
    for (let i = 0; i < 140; i++) {
      const x = rnd() * size, y = rnd() * size, w = 32 + rnd() * 120;
      c.fillStyle = rnd() > 0.4 ? 'rgba(24,8,2,0.11)' : 'rgba(255,215,155,0.06)';
      c.fillRect(x, y, w, 1.2);
    }
  } else if (preset === 'swat_fabric') {
    for (let i = 0; i < 1200; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
  } else if (preset === 'zombie_skin') {
    // Piel necrótica realista (pálida cadavérica con hematomas violáceos, venas oscuras, poros y sangre coagulada!)
    for (let i = 0; i < 240; i++) {
      const r = 8 + rnd() * 34;
      const pick = rnd();
      c.fillStyle = pick < 0.30 ? 'rgba(62,48,68,0.14)'
                  : pick < 0.58 ? 'rgba(42,46,36,0.13)'
                  : pick < 0.80 ? 'rgba(182,174,160,0.10)'
                  : 'rgba(84,12,12,0.18)';
      c.beginPath(); c.arc(rnd() * size, rnd() * size, r, 0, Math.PI * 2); c.fill();
    }
    // Venas oscuras ramificadas bajo la piel
    c.strokeStyle = 'rgba(45,32,52,0.34)';
    c.lineWidth = 1.6;
    for (let v = 0; v < 22; v++) {
      let vx = rnd() * size, vy = rnd() * size;
      c.beginPath(); c.moveTo(vx, vy);
      for (let s = 0; s < 6; s++) { vx += (rnd() - 0.5) * 32; vy += (rnd() - 0.5) * 32; c.lineTo(vx, vy); }
      c.stroke();
    }
    // Heridas y rasguños finos con sangre seca
    for (let i = 0; i < 16; i++) {
      const sx = rnd() * size, sy = rnd() * size;
      c.strokeStyle = 'rgba(92,10,10,0.52)'; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + (rnd() - 0.5) * 42, sy + (rnd() - 0.5) * 28); c.stroke();
    }
    // Micro-poros y suciedad
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(18,16,14,0.07)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
  } else if (preset === 'asphalt_road') {
    for (let i = 0; i < 420; i++) {
      const x = rnd() * size, y = rnd() * size, r = 12 + rnd() * 38;
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.024)' : 'rgba(0,0,0,0.042)';
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    for (let i = 0; i < 2400; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.09)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
    c.strokeStyle = 'rgba(15,18,22,0.28)'; c.lineWidth = 1.4;
    for (let k = 0; k < 4; k++) {
      let cx = rnd() * size, cy = rnd() * size;
      c.beginPath(); c.moveTo(cx, cy);
      for (let j = 0; j < 8; j++) { cx += (rnd() - 0.5) * 44; cy += (rnd() - 0.5) * 44; c.lineTo(cx, cy); }
      c.stroke();
    }
  } else if (preset === 'concrete_slab') {
    for (let i = 0; i < 240; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.035)';
      c.beginPath(); c.arc(rnd() * size, rnd() * size, 18 + rnd() * 44, 0, Math.PI * 2); c.fill();
    }
    const step = size / 2;
    c.strokeStyle = 'rgba(20,24,30,0.34)'; c.lineWidth = 3;
    for (let p = 0; p <= size; p += step) {
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
    }
    c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 1.5;
    for (let p = 0; p < size; p += step) {
      c.strokeRect(p + 3, 3, step - 6, step - 6);
      c.strokeRect(p + 3, step + 3, step - 6, step - 6);
    }
  } else if (preset === 'brick_wall') {
    c.fillStyle = '#9ca3af'; c.fillRect(0, 0, size, size);
    const bh = 32, bw = 64;
    for (let row = 0; row < size / bh; row++) {
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col <= size / bw + 1; col++) {
        c.fillStyle = shadeHex(hex, Math.round((rnd() - 0.5) * 26));
        c.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
  } else if (preset === 'container_rib') {
    const ribW = 24;
    for (let x = 0; x < size; x += ribW) {
      const g = c.createLinearGradient(x, 0, x + ribW, 0);
      g.addColorStop(0.00, shadeHex(hex, -32));
      g.addColorStop(0.25, shadeHex(hex, 24));
      g.addColorStop(0.55, hex);
      g.addColorStop(0.85, shadeHex(hex, -26));
      g.addColorStop(1.00, shadeHex(hex, -36));
      c.fillStyle = g;
      c.fillRect(x, 0, ribW, size);
    }
    c.fillStyle = shadeHex(hex, -20);
    c.fillRect(0, 0, size, 28); c.fillRect(0, size - 28, size, 28);
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 3;
    c.strokeRect(2, 2, size - 4, size - 4);
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.font = 'bold 26px monospace';
    c.fillText('NXS-4082', 36, 86);
  } else if (preset === 'wood_crate') {
    for (let y = 0; y < size; y += 64) {
      c.fillStyle = shadeHex(hex, Math.round((rnd() - 0.5) * 18));
      c.fillRect(0, y, size, 62);
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, y + 62, size, 2);
    }
    c.strokeStyle = shadeHex(hex, -22); c.lineWidth = 34;
    c.strokeRect(17, 17, size - 34, size - 34);
    c.beginPath(); c.moveTo(34, 34); c.lineTo(size - 34, size - 34); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.32)'; c.lineWidth = 3;
    c.strokeRect(34, 34, size - 68, size - 68);
  } else if (preset === 'grass_ground') {
    for (let i = 0; i < 360; i++) {
      const x = rnd() * size, y = rnd() * size, r = 18 + rnd() * 54;
      c.fillStyle = rnd() > 0.45 ? 'rgba(130,175,70,0.08)' : 'rgba(35,58,24,0.11)';
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    for (let i = 0; i < 1600; i++) {
      const x = rnd() * size, y = rnd() * size;
      c.strokeStyle = rnd() > 0.5 ? 'rgba(145,190,85,0.22)' : 'rgba(28,48,20,0.25)';
      c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - 0.5) * 8, y - 5 - rnd() * 8); c.stroke();
    }
  } else if (preset === 'hospital_tile') {
    const s = 64;
    for (let y = 0; y < size; y += s) {
      for (let x = 0; x < size; x += s) {
        const alt = ((x + y) / s) % 2 === 0;
        c.fillStyle = alt ? '#d8e1e8' : '#c6d2dc';
        c.fillRect(x, y, s - 2, s - 2);
      }
    }
  } else if (preset === 'hospital_wall') {
    c.fillStyle = '#dce4ec'; c.fillRect(0, 0, size, size * 0.58);
    c.fillStyle = '#3b8296'; c.fillRect(0, size * 0.58, size, size * 0.42);
    c.fillStyle = '#1e5b6e'; c.fillRect(0, size * 0.56, size, 14);
    c.fillStyle = '#dc2626'; c.fillRect(size * 0.46, size * 0.16, 36, 108); c.fillRect(size * 0.39, size * 0.23, 108, 36);
  } else if (preset === 'hazard_barrel') {
    const g = c.createLinearGradient(0, 0, size, 0);
    g.addColorStop(0, '#7f1d1d'); g.addColorStop(0.5, '#dc2626'); g.addColorStop(1, '#7f1d1d');
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    c.fillStyle = '#facc15'; c.fillRect(0, size * 0.38, size, size * 0.22);
    c.fillStyle = '#111827';
    for (let x = -size; x < size * 2; x += 44) {
      c.beginPath();
      c.moveTo(x, size * 0.38); c.lineTo(x + 22, size * 0.38);
      c.lineTo(x - 18, size * 0.60); c.lineTo(x - 40, size * 0.60);
      c.closePath(); c.fill();
    }
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fillRect(0, size * 0.26, size, 10); c.fillRect(0, size * 0.72, size, 10);
  } else if (preset === 'bark') {
    for (let x = 0; x < size; x += 10) {
      c.fillStyle = shadeHex(hex, Math.round((rnd() - 0.5) * 28));
      c.fillRect(x, 0, 9, size);
      c.fillStyle = 'rgba(15,8,3,0.35)';
      c.fillRect(x + 8, 0, 2, size);
    }
  } else if (preset === 'leather_boot') {
    // Cuero táctico oscuro con pliegues finos
    for (let i = 0; i < 1800; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.08)';
      c.fillRect(rnd() * size, rnd() * size, 3, 2);
    }
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 1.5;
    for (let y = 32; y < size; y += 48) {
      c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(size*0.3, y+6, size*0.7, y-6, size, y); c.stroke();
    }
  } else if (preset === 'armor_camo_woodland' || preset === 'armor_camo_multicam' || preset === 'armor_camo_urban' || preset === 'armor_camo_blackops') {
    // Tela táctica camuflada (Cordura 1000D + tejido ripstop cruzado + costuras tácticas sutiles)
    const palMap = {
      armor_camo_woodland: ['#3d4a34', '#2e3826', '#544737', '#22271e'],
      armor_camo_multicam: ['#8f7e62', '#75644b', '#625e48', '#4c3f30'],
      armor_camo_urban:    ['#434b54', '#555e69', '#323840', '#23282e'],
      armor_camo_blackops: ['#21262d', '#191d23', '#2b313a', '#14171c']
    };
    const mode = (preset === 'armor_camo_urban' || preset === 'armor_camo_blackops') ? 'digital' : 'multicam';
    drawMilitaryCamo(c, size, rnd, palMap[preset], mode);
    // Trama de tela Cordura balística (hilos cruzados visibles a corta distancia)
    c.strokeStyle = 'rgba(0,0,0,0.14)'; c.lineWidth = 1;
    for (let p = 0; p < size; p += 4) {
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
    }
    // Bandas horizontales finas de cincha táctica cosida (suave y realista)
    for (let y = 0; y < size; y += 44) {
      c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(0, y, size, 2.5);
      c.fillStyle = 'rgba(255,255,255,0.045)'; c.fillRect(0, y + 2.5, size, 1.5);
      for (let x = 0; x < size; x += 52) {
        c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(x, y + 2, 2, 18);
      }
    }
  } else if (preset === 'helmet_polymer') {
    // Polímero balístico moldeado mate (para rieles del casco, auriculares ComTac, montura NVG y piezas rígidas!)
    for (let i = 0; i < 45; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.022)';
      c.beginPath(); c.arc(rnd() * size, rnd() * size, 20 + rnd() * 48, 0, Math.PI * 2); c.fill();
    }
    for (let i = 0; i < 2800; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.024)' : 'rgba(0,0,0,0.036)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
  } else if (preset === 'smooth_armor') {
    // Armadura y casco tácticos lisos y realistas (acabado mate cerámico/polímero balístico limpio, sin rejilla exagerada!)
    for (let i = 0; i < 60; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.016)' : 'rgba(0,0,0,0.022)';
      c.beginPath(); c.arc(rnd() * size, rnd() * size, 24 + rnd() * 58, 0, Math.PI * 2); c.fill();
    }
    for (let i = 0; i < 1600; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.024)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
  } else if (preset === 'nylon_vest') {
    // Nylon Cordura 1000D con franjas MOLLE horizontales sutiles
    for (let y = 0; y < size; y += 28) {
      c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(0, y, size, 3);
      c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(0, y + 3, size, 2);
      for (let x = 0; x < size; x += 36) {
        c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(x, y + 3, 2, 22);
      }
    }
    for (let i = 0; i < 2000; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      c.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
  } else if (preset === 'zombie_cloth') {
    // Tela desgarrada realista: trama de algodón/mezclilla, pliegues profundos, barro, costuras y sangre reseca oscura
    c.strokeStyle = 'rgba(0,0,0,0.07)'; c.lineWidth = 1;
    for (let p = 0; p < size; p += 4) {
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
    }
    // Pliegues con luz y sombra (el Normal Map los vuelve relieve real 3D!)
    for (let i = 0; i < 26; i++) {
      const y = rnd() * size;
      const dy = (rnd() - 0.5) * 42;
      c.strokeStyle = 'rgba(0,0,0,0.34)'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(0, y); c.quadraticCurveTo(size * 0.5, y + dy, size, y + dy * 0.4); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(0, y - 3); c.quadraticCurveTo(size * 0.5, y + dy - 3, size, y + dy * 0.4 - 3); c.stroke();
    }
    // Costuras y bolsillos sutiles
    c.strokeStyle = 'rgba(0,0,0,0.42)'; c.lineWidth = 2; c.setLineDash([6, 4]);
    c.beginPath(); c.moveTo(size * 0.5, 0); c.lineTo(size * 0.5, size); c.stroke();
    c.setLineDash([]);
    // Manchas de lodo y salpicaduras de sangre arterial seca
    for (let i = 0; i < 36; i++) {
      const isBlood = i < 14;
      c.fillStyle = isBlood ? 'rgba(82,8,8,0.52)' : 'rgba(26,22,17,0.34)';
      c.beginPath();
      c.ellipse(rnd() * size, rnd() * size, 10 + rnd() * 38, 6 + rnd() * 22, rnd() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
    // Desgarros oscuros mostrando carne necrótica debajo
    for (let i = 0; i < 6; i++) {
      const rx = rnd() * size, ry = rnd() * size;
      c.fillStyle = 'rgba(85,18,18,0.68)';
      c.beginPath(); c.ellipse(rx, ry, 8 + rnd() * 14, 3 + rnd() * 6, rnd() * Math.PI, 0, Math.PI * 2); c.fill();
    }
  } else if (preset === 'wall_weathered') {
    // Muro industrial con paneles de hormigón, juntas y suciedad oscura en la base
    const g = c.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0.00, shadeHex(hex, 12));
    g.addColorStop(0.68, hex);
    g.addColorStop(0.90, shadeHex(hex, -28));
    g.addColorStop(1.00, shadeHex(hex, -44));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    for (let i = 0; i < 280; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      c.beginPath(); c.arc(rnd() * size, rnd() * size, 14 + rnd() * 36, 0, Math.PI * 2); c.fill();
    }
    // Escurrimientos verticales desde la cornisa
    for (let i = 0; i < 26; i++) {
      const x = rnd() * size, h = 40 + rnd() * 170;
      const sg = c.createLinearGradient(x, 0, x, h);
      sg.addColorStop(0, 'rgba(18,22,26,0.32)'); sg.addColorStop(1, 'rgba(18,22,26,0)');
      c.fillStyle = sg; c.fillRect(x, 0, 4 + rnd() * 10, h);
    }
    c.strokeStyle = 'rgba(18,22,26,0.32)'; c.lineWidth = 3;
    for (let x = 0; x <= size; x += 128) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, size); c.stroke(); }
    c.fillStyle = shadeHex(hex, -30); c.fillRect(0, 0, size, 16);
  } else if (preset === 'industrial_door') {
    // Puerta metálica enrollable de almacén
    for (let y = 0; y < size; y += 22) {
      const g = c.createLinearGradient(0, y, 0, y + 22);
      g.addColorStop(0, shadeHex(hex, 20)); g.addColorStop(0.5, hex); g.addColorStop(1, shadeHex(hex, -28));
      c.fillStyle = g; c.fillRect(0, y, size, 22);
    }
    c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 14; c.strokeRect(7, 7, size - 14, size - 14);
  } else if (preset === 'hazard_stripe') {
    c.fillStyle = '#eab308'; c.fillRect(0, 0, size, size);
    c.fillStyle = '#181a1f';
    for (let x = -size; x < size * 2; x += 64) {
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 32, 0); c.lineTo(x - 48, size); c.lineTo(x - 80, size); c.closePath(); c.fill();
    }
  } else if (preset === 'cardboard') {
    const g = c.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, shadeHex(hex, 12)); g.addColorStop(1, shadeHex(hex, -14));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    for (let i = 0; i < 1600; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(40,20,5,0.06)';
      c.fillRect(rnd() * size, rnd() * size, 3, 2);
    }
    // Cinta de embalaje en el centro
    c.fillStyle = 'rgba(215,185,135,0.55)';
    c.fillRect(size * 0.44, 0, size * 0.12, size);
    c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 4; c.strokeRect(4, 4, size - 8, size - 8);
  } else if (preset === 'rusted_metal') {
    for (let i = 0; i < 240; i++) {
      const isRust = rnd() > 0.45;
      c.fillStyle = isRust ? 'rgba(135,58,24,0.22)' : 'rgba(25,28,32,0.18)';
      c.beginPath(); c.arc(rnd() * size, rnd() * size, 8 + rnd() * 34, 0, Math.PI * 2); c.fill();
    }
    for (let y = 0; y < size; y += 3) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      c.fillRect(0, y, size, 2);
    }
  } else if (preset === 'biohazard_bin') {
    c.fillStyle = hex; c.fillRect(0, 0, size, size);
    c.fillStyle = '#111827'; c.fillRect(0, 0, size, 48);
    c.fillStyle = '#facc15'; c.fillRect(0, size * 0.36, size, size * 0.24);
    c.fillStyle = '#111827'; c.font = 'bold 54px sans-serif'; c.textAlign = 'center';
    c.fillText('BIOHAZARD', size * 0.5, size * 0.51);
  } else if (preset === 'tire_rubber') {
    c.fillStyle = '#181a1e'; c.fillRect(0, 0, size, size);
    c.fillStyle = '#252930';
    for (let y = 0; y < size; y += 26) {
      for (let x = 0; x < size; x += 32) {
        c.fillRect(x + ((y / 26) % 2) * 14, y, 18, 16);
      }
    }
  } else if (preset === 'sandbag') {
    for (let y = 0; y < size; y += 6) {
      c.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.10)';
      c.fillRect(0, y, size, 3);
    }
    for (let x = 0; x < size; x += 8) {
      c.fillStyle = 'rgba(0,0,0,0.06)';
      c.fillRect(x, 0, 2, size);
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = currentGfxQuality === 'basic' ? 1 : (currentGfxQuality === 'med' ? 2 : 4);
  texCache.set(key, tex);
  return tex;
}


const normalCache = new Map();
const roughCache = new Map();

// Genera un Normal Map RGB en espacio tangente (filtro Sobel 3x3) a partir de la textura para relieve realista bajo la luz!
function buildNormalMapFromCanvas(srcCanvas, key, strength = 2.0) {
  const nk = `${key}|n|${strength}`;
  if (normalCache.has(nk)) return normalCache.get(nk);

  const lim = _isMobileDev ? 128 : 256;
  const w = Math.min(lim, srcCanvas.width);
  const h = Math.min(lim, srcCanvas.height);
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const tc = tmp.getContext('2d');
  tc.drawImage(srcCanvas, 0, 0, w, h);
  const src = tc.getImageData(0, 0, w, h).data;

  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    gray[i] = (src[o] * 0.299 + src[o + 1] * 0.587 + src[o + 2] * 0.114) / 255.0;
  }

  const out = tc.createImageData(w, h);
  const dst = out.data;
  const at = (x, y) => gray[((y + h) % h) * w + ((x + w) % w)];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l  = at(x - 1, y),                        r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br - tl - 2 * l - bl) * strength;
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) * strength;
      let nx = -dx, ny = -dy, nz = 1.0;
      const inv = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = (y * w + x) * 4;
      dst[o]     = Math.round((nx * 0.5 + 0.5) * 255);
      dst[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[o + 3] = 255;
    }
  }
  tc.putImageData(out, 0, 0);
  const nTex = new THREE.CanvasTexture(tmp);
  nTex.wrapS = nTex.wrapT = THREE.RepeatWrapping;
  nTex.anisotropy = 4;
  normalCache.set(nk, nTex);
  return nTex;
}

// Genera Roughness Map para micro-contraste especular realista (zonas desgastadas más brillantes, poros más mates)
function buildRoughnessMapFromCanvas(srcCanvas, key, baseRough, contrast = 0.22) {
  const rk = `${key}|r|${baseRough}|${contrast}`;
  if (roughCache.has(rk)) return roughCache.get(rk);

  const lim = _isMobileDev ? 128 : 256;
  const w = Math.min(lim, srcCanvas.width);
  const h = Math.min(lim, srcCanvas.height);
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const tc = tmp.getContext('2d');
  tc.drawImage(srcCanvas, 0, 0, w, h);
  const data = tc.getImageData(0, 0, w, h);
  const d = data.data;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const lum = (d[o] * 0.299 + d[o + 1] * 0.587 + d[o + 2] * 0.114) / 255.0;
    const rv = Math.max(0.08, Math.min(0.98, baseRough + (0.5 - lum) * contrast));
    const byte = Math.round(rv * 255);
    d[o] = d[o + 1] = d[o + 2] = byte;
    d[o + 3] = 255;
  }
  tc.putImageData(data, 0, 0);
  const rTex = new THREE.CanvasTexture(tmp);
  rTex.wrapS = rTex.wrapT = THREE.RepeatWrapping;
  roughCache.set(rk, rTex);
  return rTex;
}

export function getPbrMaterial(preset, hex, repeat = 1) {
  const key = `${preset}|${hex}|${repeat}`;
  if (matCache.has(key)) return matCache.get(key);

  if (preset === 'scope_glass') {
    const mat = new THREE.MeshStandardMaterial({
      color: '#1d4ed8', emissive: '#0c2754', emissiveIntensity: 0.45, metalness: 0.96, roughness: 0.05
    });
    matCache.set(key, mat);
    return mat;
  }

  const baseSz = currentGfxQuality === 'basic' ? 128 : (currentGfxQuality === 'med' ? 256 : (_isMobileDev ? 256 : 512));
  const tex = buildCanvasTex(preset, hex, baseSz);
  let map = tex;
  if (repeat !== 1) {
    map = tex.clone();
    map.repeat.set(repeat, repeat);
    map.needsUpdate = true;
  }

  const cfg = {
    gunmetal:       { metalness: 0.90, roughness: 0.22, nStr: 0.9, nScale: 0.12, rCont: 0.12 },
    gunmetal_dark:  { metalness: 0.86, roughness: 0.27, nStr: 0.9, nScale: 0.12, rCont: 0.12 },
    m9_steel:       { metalness: 0.96, roughness: 0.15, nStr: 0.7, nScale: 0.09, rCont: 0.10 },
    tan_metal:      { metalness: 0.64, roughness: 0.30, nStr: 0.8, nScale: 0.11, rCont: 0.12 },
    brass:          { metalness: 0.93, roughness: 0.18, nStr: 0.7, nScale: 0.10, rCont: 0.10 },
    polymer_blk:    { metalness: 0.10, roughness: 0.58, nStr: 1.4, nScale: 0.20, rCont: 0.12 },
    tan_poly:       { metalness: 0.08, roughness: 0.62, nStr: 1.3, nScale: 0.18, rCont: 0.10 },
    od_green:       { metalness: 0.08, roughness: 0.62, nStr: 1.3, nScale: 0.18, rCont: 0.10 },
    wood_ak:        { metalness: 0.05, roughness: 0.34, nStr: 1.4, nScale: 0.22, rCont: 0.14 },
    wood_walnut:    { metalness: 0.05, roughness: 0.32, nStr: 1.4, nScale: 0.22, rCont: 0.14 },
    camo_woodland:  { metalness: 0.04, roughness: 0.82, nStr: 2.2, nScale: 0.45, rCont: 0.16 },
    camo_multicam:  { metalness: 0.04, roughness: 0.82, nStr: 2.2, nScale: 0.45, rCont: 0.16 },
    camo_urban:     { metalness: 0.05, roughness: 0.80, nStr: 2.2, nScale: 0.45, rCont: 0.16 },
    camo_blackops:  { metalness: 0.08, roughness: 0.76, nStr: 2.2, nScale: 0.45, rCont: 0.16 },
    armor_camo_woodland: { metalness: 0.05, roughness: 0.84, nStr: 2.6, nScale: 0.52, rCont: 0.18 },
    armor_camo_multicam: { metalness: 0.05, roughness: 0.84, nStr: 2.6, nScale: 0.52, rCont: 0.18 },
    armor_camo_urban:    { metalness: 0.06, roughness: 0.82, nStr: 2.6, nScale: 0.52, rCont: 0.18 },
    armor_camo_blackops: { metalness: 0.08, roughness: 0.78, nStr: 2.6, nScale: 0.52, rCont: 0.18 },
    helmet_polymer:      { metalness: 0.14, roughness: 0.40, nStr: 1.3, nScale: 0.18, rCont: 0.14 },
    smooth_armor:        { metalness: 0.16, roughness: 0.48, nStr: 0.8, nScale: 0.10, rCont: 0.10 },
    nylon_vest:     { metalness: 0.08, roughness: 0.72, nStr: 3.4, nScale: 0.75, rCont: 0.20 },
    leather_boot:   { metalness: 0.14, roughness: 0.52, nStr: 2.8, nScale: 0.58, rCont: 0.24 },
    swat_fabric:    { metalness: 0.05, roughness: 0.80, nStr: 2.0, nScale: 0.40, rCont: 0.14 },
    zombie_skin:    { metalness: 0.03, roughness: 0.72, nStr: 3.2, nScale: 0.65, rCont: 0.24 },
    zombie_cloth:   { metalness: 0.03, roughness: 0.86, nStr: 3.0, nScale: 0.62, rCont: 0.22 },
    asphalt_road:   { metalness: 0.04, roughness: 0.88, nStr: 2.8, nScale: 0.60, rCont: 0.18 },
    concrete_slab:  { metalness: 0.04, roughness: 0.84, nStr: 2.6, nScale: 0.55, rCont: 0.16 },
    wall_weathered: { metalness: 0.05, roughness: 0.86, nStr: 2.8, nScale: 0.60, rCont: 0.18 },
    brick_wall:     { metalness: 0.04, roughness: 0.86, nStr: 3.6, nScale: 0.80, rCont: 0.18 },
    container_rib:  { metalness: 0.48, roughness: 0.46, nStr: 3.8, nScale: 0.85, rCont: 0.24 },
    wood_crate:     { metalness: 0.04, roughness: 0.78, nStr: 3.0, nScale: 0.65, rCont: 0.18 },
    grass_ground:   { metalness: 0.02, roughness: 0.94, nStr: 2.4, nScale: 0.50, rCont: 0.12 },
    hospital_tile:  { metalness: 0.14, roughness: 0.30, nStr: 1.6, nScale: 0.28, rCont: 0.16 },
    hospital_wall:  { metalness: 0.04, roughness: 0.64, nStr: 1.4, nScale: 0.25, rCont: 0.12 },
    hazard_barrel:  { metalness: 0.58, roughness: 0.38, nStr: 2.4, nScale: 0.50, rCont: 0.22 },
    industrial_door:{ metalness: 0.58, roughness: 0.40, nStr: 3.0, nScale: 0.68, rCont: 0.20 },
    hazard_stripe:  { metalness: 0.06, roughness: 0.68, nStr: 1.4, nScale: 0.25, rCont: 0.12 },
    bark:           { metalness: 0.02, roughness: 0.92, nStr: 3.8, nScale: 0.85, rCont: 0.16 },
    cardboard:      { metalness: 0.02, roughness: 0.92, nStr: 2.0, nScale: 0.45, rCont: 0.14 },
    rusted_metal:   { metalness: 0.62, roughness: 0.62, nStr: 3.4, nScale: 0.78, rCont: 0.26 },
    biohazard_bin:  { metalness: 0.10, roughness: 0.52, nStr: 1.6, nScale: 0.30, rCont: 0.14 },
    tire_rubber:    { metalness: 0.04, roughness: 0.88, nStr: 3.8, nScale: 0.85, rCont: 0.14 },
    sandbag:        { metalness: 0.02, roughness: 0.94, nStr: 2.8, nScale: 0.60, rCont: 0.14 }
  }[preset] || { metalness: 0.25, roughness: 0.7, nStr: 2.0, nScale: 0.4, rCont: 0.15 };

  const baseKey = `${preset}|${hex}`;
  const isLow = currentGfxQuality === 'basic';
  const isMed = currentGfxQuality === 'med';
  let nMap = null;
  let rMap = null;
  if (!isLow) {
    nMap = buildNormalMapFromCanvas(tex.image, baseKey, cfg.nStr);
    if (repeat !== 1) { nMap = nMap.clone(); nMap.repeat.set(repeat, repeat); nMap.needsUpdate = true; }
  }
  if (!isLow && !isMed) {
    rMap = buildRoughnessMapFromCanvas(tex.image, baseKey, cfg.roughness, cfg.rCont);
    if (repeat !== 1) { rMap = rMap.clone(); rMap.repeat.set(repeat, repeat); rMap.needsUpdate = true; }
  }

  const envInt = cfg.metalness > 0.5 ? 1.55 : 0.85;
  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: nMap,
    normalScale: new THREE.Vector2(isMed ? cfg.nScale * 0.65 : cfg.nScale, isMed ? cfg.nScale * 0.65 : cfg.nScale),
    roughnessMap: rMap,
    metalness: cfg.metalness,
    roughness: rMap ? 1.0 : cfg.roughness,
    envMapIntensity: isLow ? 0.28 : (isMed ? envInt * 0.85 : envInt)
  });
  trackedMats.push({
    mat, normalMap: nMap, roughnessMap: rMap, srcCanvas: tex.image,
    baseKey, repeat, nStr: cfg.nStr, nScale: cfg.nScale, baseRough: cfg.roughness, rCont: cfg.rCont, envInt
  });
  matCache.set(key, mat);
  return mat;
}

export function makeSignMaterial(text, bg = '#1e293b', fg = '#facc15') {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 160;
  const c = cv.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, 512, 160);
  c.strokeStyle = fg; c.lineWidth = 10; c.strokeRect(8, 8, 496, 144);
  c.fillStyle = fg; c.font = 'bold 64px sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 256, 82);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, emissive: fg, emissiveIntensity: 0.18, roughness: 0.55 });
}

export function makeTargetMaterial() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 384;
  const c = cv.getContext('2d');
  c.fillStyle = '#e8dfd1'; c.fillRect(0, 0, 256, 384);
  c.strokeStyle = '#334155'; c.lineWidth = 8; c.strokeRect(8, 8, 240, 368);
  c.fillStyle = '#1e293b';
  c.beginPath(); c.arc(128, 82, 38, 0, Math.PI * 2); c.fill();
  c.fillRect(62, 130, 132, 210);
  [54, 34, 14].forEach((r, idx) => {
    c.beginPath(); c.arc(128, 215, r, 0, Math.PI * 2);
    c.strokeStyle = idx === 2 ? '#ef4444' : '#f8fafc';
    c.lineWidth = idx === 2 ? 12 : 4;
    c.stroke();
  });
  c.beginPath(); c.arc(128, 82, 12, 0, Math.PI * 2);
  c.fillStyle = '#ef4444'; c.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 });
}


const zombieFaceCache = new Map();
export function makeZombieFaceMaterial(variant = 'walker') {
  if (zombieFaceCache.has(variant)) return zombieFaceCache.get(variant);
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const c = cv.getContext('2d');
  const seedMap = { walker: 113, runner: 207, brute: 401, toxic: 523, leaper: 641, exploder: 773 };
  const rnd = seededRand(seedMap[variant] || 113);

  const skinMap = {
    walker:   '#8a857b',
    runner:   '#9c9286',
    brute:    '#7b746a',
    toxic:    '#6c7e62',
    leaper:   '#5d565b',
    exploder: '#8f6f66'
  };
  c.fillStyle = skinMap[variant] || '#8a857b';
  c.fillRect(0, 0, 512, 256);

  // Sombras anatómicas, manchas livor mortis, venas bio-tóxicas o inflamación según infectado
  for (let i = 0; i < 300; i++) {
    const x = rnd() * 512, y = rnd() * 256, r = 4 + rnd() * 22;
    const p = rnd();
    if (variant === 'toxic' && p < 0.34) c.fillStyle = 'rgba(132, 204, 22, 0.24)';
    else if (variant === 'exploder' && p < 0.36) c.fillStyle = 'rgba(234, 88, 12, 0.24)';
    else if (p < 0.30) c.fillStyle = 'rgba(65,45,62,0.20)';
    else if (p < 0.58) c.fillStyle = 'rgba(95,18,18,0.18)';
    else if (p < 0.82) c.fillStyle = 'rgba(34,32,28,0.18)';
    else c.fillStyle = 'rgba(185,178,165,0.12)';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }

  // Cabello sucio y raído (en toxic/exploder es más calvo con venas marcadas)
  if (variant !== 'toxic' && variant !== 'exploder') {
    const hairG = c.createLinearGradient(0, 0, 0, 86);
    hairG.addColorStop(0, '#14110f'); hairG.addColorStop(0.62, '#211c18'); hairG.addColorStop(1, 'rgba(30,25,20,0)');
    c.fillStyle = hairG; c.fillRect(0, 0, 512, 86);
    c.fillStyle = 'rgba(22,18,15,0.82)';
    c.fillRect(0, 42, 108, 125); c.fillRect(404, 42, 108, 125);
    c.strokeStyle = '#181410'; c.lineWidth = 4;
    for (let hx = 140; hx <= 372; hx += 12) {
      c.beginPath(); c.moveTo(hx, 64); c.lineTo(hx + (rnd() - 0.5) * 14, 86 + rnd() * 14); c.stroke();
    }
  } else {
    // Venas bio-luminosas en el cráneo para toxic y exploder
    c.strokeStyle = variant === 'toxic' ? 'rgba(163,230,53,0.58)' : 'rgba(251,146,60,0.62)';
    c.lineWidth = 2.6;
    for (let v = 0; v < 16; v++) {
      let vx = 130 + rnd() * 252, vy = 25 + rnd() * 165;
      c.beginPath(); c.moveTo(vx, vy);
      for (let s = 0; s < 5; s++) { vx += (rnd() - 0.5) * 28; vy += (rnd() - 0.5) * 24; c.lineTo(vx, vy); }
      c.stroke();
    }
  }

  // Cuencas oculares profundas + iris distintivo por especie
  const irisMap = {
    walker:   '#b8c4b4',
    runner:   '#c9a66b',
    brute:    '#8f1d1d',
    toxic:    '#a3e635',
    leaper:   '#ef4444',
    exploder: '#fb923c'
  };
  const drawSocket = (ex, ey) => {
    const sg = c.createRadialGradient(ex, ey, 4, ex, ey, 27);
    sg.addColorStop(0.0, '#070506');
    sg.addColorStop(0.50, 'rgba(34,18,22,0.92)');
    sg.addColorStop(0.80, 'rgba(58,38,44,0.48)');
    sg.addColorStop(1.0, 'rgba(40,25,30,0)');
    c.fillStyle = sg; c.beginPath(); c.arc(ex, ey, 27, 0, Math.PI * 2); c.fill();
    c.fillStyle = variant === 'leaper' ? '#3a0c0c' : '#b89488';
    c.beginPath(); c.ellipse(ex, ey, 10.0, 5.6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = irisMap[variant] || '#b8c4b4';
    c.beginPath(); c.arc(ex, ey, 4.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0c0a0a'; c.beginPath(); c.arc(ex, ey, 1.9, 0, Math.PI * 2); c.fill();
  };
  drawSocket(224, 122);
  drawSocket(288, 122);

  c.strokeStyle = 'rgba(28,22,20,0.72)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(248, 102); c.lineTo(248, 120); c.moveTo(264, 102); c.lineTo(264, 120); c.stroke();
  c.strokeStyle = variant === 'toxic' ? 'rgba(132,204,22,0.78)' : 'rgba(85,10,10,0.82)'; c.lineWidth = 3.5;
  c.beginPath(); c.moveTo(286, 138); c.lineTo(318, 174); c.stroke();

  c.fillStyle = 'rgba(18,12,12,0.85)';
  c.beginPath(); c.ellipse(250, 148, 5, 3.5, -0.35, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(262, 148, 5, 3.5,  0.35, 0, Math.PI * 2); c.fill();

  c.fillStyle = 'rgba(26,22,22,0.56)';
  c.beginPath(); c.ellipse(198, 164, 16, 28,  0.28, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(314, 164, 16, 28, -0.28, 0, Math.PI * 2); c.fill();

  // Boca desgarrada con dientes irregulares + bilis ácida en toxic
  c.fillStyle = variant === 'toxic' ? '#2c4a08' : '#3b0606';
  c.beginPath(); c.ellipse(256, 183, 31, 16, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#120202';
  c.beginPath(); c.ellipse(256, 184, 24, 11, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = variant === 'leaper' ? '#e5dec4' : '#c8be9c';
  for (let tx = 234; tx <= 276; tx += 5.2) {
    c.fillRect(tx, 173, 4.0, (variant === 'leaper' ? 7.5 : 5.5) + (tx % 3));
    c.fillRect(tx + 0.8, 186, 3.6, 5.2);
  }
  c.fillStyle = variant === 'toxic' ? 'rgba(132,204,22,0.72)' : 'rgba(78,8,8,0.68)';
  for (let k = 0; k < 9; k++) {
    const bx = 230 + k * 6.5;
    c.fillRect(bx, 192, 4.5, 16 + ((k * 7) % 5) * 10);
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const nMap = currentGfxQuality === 'basic' ? null : buildNormalMapFromCanvas(cv, 'zface_' + variant, 4.2);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap: nMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: variant === 'toxic' ? 0.42 : 0.64,
    metalness: 0.04
  });
  zombieFaceCache.set(variant, mat);
  return mat;
}

let _bloodDecalBank = null;

function makeBloodCanvasMat(kind, seed) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  const rnd = seededRand(seed);

  if (kind === 'pool') {
    // Charco denso y brillante de muerte con lóbulos orgánicos y núcleo arterial muy oscuro
    const cx = 128, cy = 128;
    // Capa exterior oscura coagulada
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
      const dist = 14 + rnd() * 44;
      const rx = 28 + rnd() * 38;
      const ry = 22 + rnd() * 34;
      const bx = cx + Math.cos(ang) * dist;
      const by = cy + Math.sin(ang) * dist;
      const g = c.createRadialGradient(bx, by, 4, bx, by, Math.max(rx, ry));
      g.addColorStop(0.0, 'rgba(68, 4, 6, 0.96)');
      g.addColorStop(0.68, 'rgba(92, 8, 10, 0.90)');
      g.addColorStop(0.92, 'rgba(54, 4, 6, 0.55)');
      g.addColorStop(1.0, 'rgba(40, 2, 4, 0)');
      c.save(); c.translate(bx, by); c.rotate(ang);
      c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    // Núcleo central profundo
    const cg = c.createRadialGradient(cx, cy, 8, cx, cy, 68);
    cg.addColorStop(0.0, 'rgba(42, 2, 4, 0.98)');
    cg.addColorStop(0.55, 'rgba(78, 6, 8, 0.94)');
    cg.addColorStop(1.0, 'rgba(78, 6, 8, 0)');
    c.fillStyle = cg; c.beginPath(); c.arc(cx, cy, 68, 0, Math.PI * 2); c.fill();
    // Gotas satélite alrededor del charco
    for (let s = 0; s < 18; s++) {
      const a = rnd() * Math.PI * 2;
      const d = 72 + rnd() * 44;
      const r = 2.5 + rnd() * 6.5;
      c.fillStyle = `rgba(74, 6, 8, ${0.65 + rnd() * 0.3})`;
      c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2); c.fill();
    }
  } else if (kind === 'smear') {
    // Rastro alargado de sangre arrastrada (zombies sin pierna arrastrándose o cayendo!)
    const g = c.createLinearGradient(28, 128, 228, 128);
    g.addColorStop(0.0, 'rgba(72, 5, 7, 0)');
    g.addColorStop(0.25, 'rgba(84, 7, 9, 0.84)');
    g.addColorStop(0.75, 'rgba(66, 5, 7, 0.78)');
    g.addColorStop(1.0, 'rgba(66, 5, 7, 0)');
    c.fillStyle = g;
    for (let k = 0; k < 5; k++) {
      const y = 96 + k * 15 + (rnd() - 0.5) * 10;
      const h = 10 + rnd() * 14;
      c.beginPath(); c.ellipse(128 + (rnd() - 0.5) * 24, y, 86 + rnd() * 22, h, (rnd() - 0.5) * 0.14, 0, Math.PI * 2); c.fill();
    }
    for (let s = 0; s < 14; s++) {
      c.fillStyle = 'rgba(78, 6, 8, 0.75)';
      c.beginPath(); c.arc(38 + rnd() * 180, 74 + rnd() * 108, 2 + rnd() * 6, 0, Math.PI * 2); c.fill();
    }
  } else {
    // Gotas y salpicaduras orgánicas de rastro al caminar herido
    const blobs = 5 + Math.floor(rnd() * 5);
    for (let i = 0; i < blobs; i++) {
      const bx = 76 + rnd() * 104;
      const by = 76 + rnd() * 104;
      const rx = 10 + rnd() * 24;
      const ry = 8 + rnd() * 18;
      const g = c.createRadialGradient(bx, by, 2, bx, by, Math.max(rx, ry));
      g.addColorStop(0.0, 'rgba(74, 5, 7, 0.94)');
      g.addColorStop(0.72, 'rgba(98, 10, 12, 0.85)');
      g.addColorStop(1.0, 'rgba(74, 5, 7, 0)');
      c.save(); c.translate(bx, by); c.rotate(rnd() * Math.PI);
      c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    for (let s = 0; s < 16; s++) {
      const a = rnd() * Math.PI * 2, d = 24 + rnd() * 78;
      c.fillStyle = `rgba(82, 7, 9, ${0.60 + rnd() * 0.35})`;
      c.beginPath(); c.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 2 + rnd() * 5.5, 0, Math.PI * 2); c.fill();
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    opacity: kind === 'pool' ? 0.96 : 0.90,
    roughness: kind === 'pool' ? 0.14 : 0.24,
    metalness: kind === 'pool' ? 0.14 : 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });
}

export function getBloodDecalBank() {
  if (_bloodDecalBank) return _bloodDecalBank;
  _bloodDecalBank = {
    drops: [
      makeBloodCanvasMat('drop', 9101),
      makeBloodCanvasMat('drop', 9207),
      makeBloodCanvasMat('drop', 9313)
    ],
    smears: [
      makeBloodCanvasMat('smear', 9409),
      makeBloodCanvasMat('smear', 9511)
    ],
    pools: [
      makeBloodCanvasMat('pool', 9601),
      makeBloodCanvasMat('pool', 9719)
    ]
  };
  return _bloodDecalBank;
}


let _acidPuddleMat = null;
export function getAcidPuddleMaterial() {
  if (_acidPuddleMat) return _acidPuddleMat;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  const rnd = seededRand(8821);
  const cx = 128, cy = 128;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const d = 14 + rnd() * 44;
    const rx = 28 + rnd() * 34, ry = 22 + rnd() * 30;
    const bx = cx + Math.cos(a) * d, by = cy + Math.sin(a) * d;
    const g = c.createRadialGradient(bx, by, 4, bx, by, Math.max(rx, ry));
    g.addColorStop(0.0, 'rgba(163, 230, 53, 0.92)');
    g.addColorStop(0.62, 'rgba(77, 124, 15, 0.84)');
    g.addColorStop(1.0, 'rgba(54, 83, 20, 0)');
    c.save(); c.translate(bx, by); c.rotate(a);
    c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  const cg = c.createRadialGradient(cx, cy, 8, cx, cy, 70);
  cg.addColorStop(0.0, 'rgba(217, 249, 157, 0.95)');
  cg.addColorStop(0.50, 'rgba(132, 204, 22, 0.85)');
  cg.addColorStop(1.0, 'rgba(77, 124, 15, 0)');
  c.fillStyle = cg; c.beginPath(); c.arc(cx, cy, 70, 0, Math.PI * 2); c.fill();
  for (let b = 0; b < 22; b++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 76, r = 3 + rnd() * 7;
    c.strokeStyle = 'rgba(236, 252, 203, 0.72)'; c.lineWidth = 1.6;
    c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2); c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  _acidPuddleMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3
  });
  return _acidPuddleMat;
}

// Extrae únicamente las 22 armas de nuestro juego desde las 3 hojas de iconos en assets/icons/
// con fondo transparente limpio y orientación uniforme hacia la derecha.
const ICON_SHEETS = {
  s1: './assets/icons/sheet1.avif',
  s2: './assets/icons/sheet2.avif',
  s3: './assets/icons/sheet3.webp'
};

// [sheetKey, x0, y0, x1, y1, flipHorizontal] (coordenadas normalizadas 0..1)
const WEAPON_ICON_MAP = {
  ak47:     ['s2', 0.595, 0.790, 0.990, 0.960, true],
  m16a4:    ['s2', 0.555, 0.480, 0.990, 0.665, true],
  scarh:    ['s2', 0.185, 0.045, 0.545, 0.275, true],
  famas:    ['s1', 0.050, 0.015, 0.398, 0.160, false],
  mp5:      ['s2', 0.648, 0.085, 0.915, 0.285, true],
  vector:   ['s1', 0.652, 0.812, 0.968, 0.958, false],
  p90:      ['s3', 0.600, 0.583, 0.900, 0.700, true],
  uzi:      ['s3', 0.487, 0.843, 0.775, 1.000, false],
  spas12:   ['s3', 0.480, 0.497, 0.973, 0.653, true],
  aa12:     ['s1', 0.050, 0.168, 0.415, 0.265, false],
  sawedoff: ['s2', 0.012, 0.425, 0.462, 0.538, true],
  vss:      ['s2', 0.012, 0.770, 0.528, 0.955, true],
  awp:      ['s2', 0.012, 0.588, 0.535, 0.742, true],
  barrett:  ['s3', 0.027, 0.143, 0.793, 0.303, false],
  m249:     ['s3', 0.027, 0.767, 0.603, 1.000, false],
  m60:      ['s3', 0.027, 0.575, 0.603, 0.793, false],
  minigun:  ['s1', 0.050, 0.360, 0.585, 0.532, false],
  glock18:  ['s2', 0.015, 0.055, 0.155, 0.218, true],
  m1911:    ['s1', 0.830, 0.335, 0.968, 0.425, false],
  usp:      ['s1', 0.620, 0.698, 0.725, 0.780, false],
  deagle:   ['s2', 0.015, 0.232, 0.172, 0.388, true],
  magnum:   ['s1', 0.758, 0.212, 0.968, 0.314, false]
};

const iconUrlCache = new Map();
let _iconsLoaded = false;

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function cropWeaponIconFromSheet(img, x0, y0, x1, y1, flip) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return null;

  const sx = Math.max(0, Math.floor(x0 * iw));
  const sy = Math.max(0, Math.floor(y0 * ih));
  const sw = Math.max(4, Math.min(iw - sx, Math.ceil((x1 - x0) * iw)));
  const sh = Math.max(4, Math.min(ih - sy, Math.ceil((y1 - y0) * ih)));

  const cv = document.createElement('canvas');
  cv.width = sw;
  cv.height = sh;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (flip) {
    ctx.translate(sw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

  // Quitar fondo blanco a transparente con suavizado limpio en bordes + auto-recorte exacto
  const imgData = ctx.getImageData(0, 0, sw, sh);
  const d = imgData.data;
  let minX = sw, maxX = 0, minY = sh, maxY = 0;

  for (let py = 0; py < sh; py++) {
    for (let px = 0; px < sw; px++) {
      const idx = (py * sw + px) * 4;
      const r = d[idx], g = d[idx + 1], b = d[idx + 2];
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      const sat = maxC - minC;
      if (minC > 240 && sat < 18) {
        d[idx + 3] = 0;
      } else if (minC > 218 && sat < 24) {
        const fade = Math.max(0, Math.min(1, (240 - minC) / 22));
        d[idx + 3] = Math.round(d[idx + 3] * fade);
      }
      if (d[idx + 3] > 24) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  if (maxX <= minX || maxY <= minY) return null;
  const pad = 3;
  const cx0 = Math.max(0, minX - pad), cy0 = Math.max(0, minY - pad);
  const cw = Math.min(sw - cx0, (maxX - minX + 1) + pad * 2);
  const ch = Math.min(sh - cy0, (maxY - minY + 1) + pad * 2);

  // Normalizar a un tamaño ligero (máx 180px ancho) para render ultrarrápido en HUD y tienda
  const scale = Math.min(1, 180 / Math.max(cw, ch));
  const out = document.createElement('canvas');
  out.width = Math.max(16, Math.round(cw * scale));
  out.height = Math.max(12, Math.round(ch * scale));
  const octx = out.getContext('2d');
  octx.drawImage(cv, cx0, cy0, cw, ch, 0, 0, out.width, out.height);
  try {
    return out.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function preloadWeaponIcons(onReady) {
  if (_iconsLoaded) { onReady?.(); return; }
  const entries = Object.entries(ICON_SHEETS);
  const imgs = {};
  await Promise.all(entries.map(async ([k, src]) => {
    imgs[k] = await loadImage(src);
  }));
  for (const [wid, def] of Object.entries(WEAPON_ICON_MAP)) {
    const img = imgs[def[0]];
    if (!img) continue;
    const url = cropWeaponIconFromSheet(img, def[1], def[2], def[3], def[4], def[5]);
    if (url) iconUrlCache.set(wid, url);
  }
  _iconsLoaded = true;
  onReady?.();
}

export function getWeaponIconUrl(weaponId) {
  return iconUrlCache.get(weaponId) || null;
}

export function getWeaponIconImgHtml(weaponId, cls = 'wep-ic-img', fallbackSvg = '') {
  const url = iconUrlCache.get(weaponId);
  if (url) return `<img src="${url}" class="${cls}" alt="" draggable="false" />`;
  return fallbackSvg;
}

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WEAPON_DB, WEAPON_LIST, SWAT_SKINS, SWAT_SKIN_LIST, HEADGEAR_MODES, HEADGEAR_LIST, ACHIEVEMENTS_DB, DIFFICULTIES, BOT_SQUAD_DEFS, calcZoomFov } from './config.js?v=47';
import { getPbrMaterial, setTextureQuality, getTextureQuality, getBloodDecalBank, getAcidPuddleMaterial } from './textures.js?v=47';
import { loadAllAssets, createSwatCharacter, createWeaponMesh, setCharacterVestCamo, setCharacterFirstPersonBody, animateSwatCharacter, equipCharacterWeapon, buildFirstPersonRig, createHumanoidZombie, animateHumanoidZombie, triggerCharacterMuzzleFlash, getCharacterMuzzleWorldPos, createPlayerNameplate, updatePlayerNameplate, triggerSwatRagdoll, updateSwatRagdoll, clearSwatRagdoll, createSwatFirstPersonArms, updateFirstPersonArms } from './assets.js?v=47';
import { profile, getMyAccountId, onlineFriendIds, saveProfileLocal, initSupabaseSession, saveCloudProfile, loginWithGoogle, logoutGoogle, checkAndUnlockAchievements, refreshFriendsFromCloud, searchPlayersByQuery, fetchPlayerFullProfile, sendFriendRequest, acceptFriendRequest, declineOrCancelFriendRequest, removeFriend, sendDirectFriendInvite, mp, createMultiplayerRoom, joinMultiplayerRoom, leaveMultiplayerRoom, broadcastMatchStart, broadcastMatchSnapshot, broadcastPlayerState, broadcastPlayerShot, broadcastZombieHit, broadcastZombieSync, broadcastZombieSever, broadcastZombieKill, broadcastZombieFx, broadcastPlayerRevive, broadcastSquadWipe, broadcastBotSync, broadcastBotShot, broadcastReturnToLobby, updateMyPresenceLoadout } from './online.js?v=47';
import { PhysicsWorld, setMaxRagdolls } from './physics.js?v=47';
import { buildLobbyEnvironment, buildGameMap } from './environment.js?v=47';

// ===== RENDERER OPTIMIZADO PARA MÓVIL (4GB/8GB RAM) Y PC =====
const isNativeTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
const canvas = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !isNativeTouch,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance'
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true; // Más veloz que PCFSoftShadowMap en GPUs móviles Adreno/Mali
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const defaultRes = isNativeTouch ? 0.85 : 1.0;
const prefs = {
  sens: parseFloat(localStorage.getItem('nxs3d_sens') || '1.0') || 1.0,
  vol: parseFloat(localStorage.getItem('nxs3d_vol') || '1.0'),
  bright: parseFloat(localStorage.getItem('nxs3d_bright') || '1.15') || 1.15,
  gfx: getTextureQuality(),
  resScale: parseFloat(localStorage.getItem('nxs3d_res') || String(defaultRes)) || defaultRes,
  fpsCap: parseInt(localStorage.getItem('nxs3d_fps') || '60', 10) || 60,
  filter: localStorage.getItem('nxs3d_filter') || 'normal',
  playerName: profile.tag,
  forceTouch: localStorage.getItem('nxs3d_force_touch') === '1'
};
if (!Number.isFinite(prefs.vol)) prefs.vol = 1.0;
renderer.toneMappingExposure = prefs.bright;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const _roomEnv = new RoomEnvironment();
const _envMapTex = pmrem.fromScene(_roomEnv, 0.04).texture;
scene.environment = _envMapTex;
_roomEnv.dispose();
pmrem.dispose();
scene.background = new THREE.Color('#6f8eb0');
scene.fog = new THREE.FogExp2('#6f8eb0', 0.0055);

const BASE_FOV = 72;
const camPersp = new THREE.PerspectiveCamera(BASE_FOV, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), 0.05, 175);
const aspectInit = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
const camOrtho = new THREE.OrthographicCamera(-16 * aspectInit, 16 * aspectInit, 16, -16, 0.1, 120);
scene.add(camPersp);

// Sincronización exacta del viewport (ARREGLA el zoom extremo y estiramiento al rotar o poner pantalla completa!)
let lastVpW = 0, lastVpH = 0, lastVpScale = 0;
function syncViewportSize(force = false) {
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  const w = Math.max(1, canvas.clientWidth || window.innerWidth);
  const h = Math.max(1, canvas.clientHeight || window.innerHeight);
  if (!force && w === lastVpW && h === lastVpH && prefs.resScale === lastVpScale) return;
  lastVpW = w; lastVpH = h; lastVpScale = prefs.resScale;
  const maxDpr = isNativeTouch ? 1.25 : 1.5;
  const baseDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  renderer.setPixelRatio(Math.max(0.4, baseDpr * prefs.resScale));
  renderer.setSize(w, h, false);
  const a = w / h;
  camPersp.aspect = a;
  camPersp.updateProjectionMatrix();
  camOrtho.left = -16 * a; camOrtho.right = 16 * a;
  camOrtho.top = 16; camOrtho.bottom = -16;
  camOrtho.updateProjectionMatrix();
}

function applyResolutionScale(scale) {
  prefs.resScale = Math.max(0.45, Math.min(1.4, scale || 1.0));
  localStorage.setItem('nxs3d_res', String(prefs.resScale));
  syncViewportSize(true);
}
syncViewportSize(true);

const VISUAL_FILTERS = {
  normal:      { css: 'none', ov: '' },
  cine:        { css: 'contrast(1.12) saturate(1.16) brightness(0.97) sepia(0.08)', ov: 'f-cine' },
  realista:    { css: 'contrast(1.16) saturate(0.76) brightness(0.96)', ov: 'f-realista' },
  vivido:      { css: 'contrast(1.08) saturate(1.40) brightness(1.04)', ov: '' },
  apocalipsis: { css: 'contrast(1.14) sepia(0.38) saturate(1.12) hue-rotate(-10deg) brightness(0.95)', ov: 'f-apocalipsis' },
  nocturno:    { css: 'contrast(1.18) brightness(0.70) saturate(0.68)', ov: 'f-nocturno' }
};

function applyVisualFilter(fltId) {
  const key = VISUAL_FILTERS[fltId] ? fltId : 'normal';
  prefs.filter = key;
  localStorage.setItem('nxs3d_filter', key);
  const cfg = VISUAL_FILTERS[key];
  canvas.style.filter = cfg.css;
  const ov = document.getElementById('filterOverlay');
  if (ov) ov.className = cfg.ov;
}
applyVisualFilter(prefs.filter);

// Siluetas SVG compactas por tipo de arma para el HUD inferior minimalista (icono + balas!)
function getWeaponIconSvg(spec) {
  const id = spec?.id || 'ak47';
  if (id === 'minigun') {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><rect x="4" y="8" width="14" height="10" rx="2"/><rect x="18" y="6" width="12" height="14" rx="2"/><rect x="30" y="7" width="30" height="2.4"/><rect x="30" y="11.8" width="30" height="2.4"/><rect x="30" y="16.6" width="30" height="2.4"/><rect x="44" y="6" width="3" height="14"/><path d="M12 6h14v2H12z"/></svg>';
  }
  if (id === 'magnum') {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M16 14l-4 9h6l3-7h10v-5H18l-2 3z"/><rect x="27" y="7" width="10" height="7" rx="1.5"/><rect x="37" y="8" width="21" height="3.8" rx="1"/><rect x="53" y="6" width="2.5" height="2.2"/></svg>';
  }
  if (spec?.slot === 2) {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M16 7h28v6H29l-3 10h-7l2-10h-5V7z"/><rect x="44" y="8.2" width="12" height="3.2" rx="1" opacity="' + (id === 'usp' ? '1' : '0') + '"/><rect x="29" y="13" width="6" height="3.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  }
  if (spec?.scopeType) {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M2 13l12-2h22v4H26l-2 7h-4l1-7H11l-7 4H2v-6z"/><rect x="36" y="11.2" width="25" height="2.4"/><rect x="59" y="10.2" width="3.5" height="4.4" rx="0.6"/><rect x="17" y="6.2" width="20" height="3.2" rx="1"/><rect x="21" y="9.4" width="2" height="2"/><rect x="31" y="9.4" width="2" height="2"/><rect x="28" y="15" width="5" height="6" rx="0.8"/></svg>';
  }
  if (id === 'm249' || id === 'm60') {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M2 11h12l2-2h22v7H24l-2 6h-5l1-6H11l-7 3H2v-8z"/><rect x="38" y="10.5" width="22" height="3.2"/><rect x="25" y="16" width="11" height="7" rx="1.2"/><rect x="19" y="6.5" width="14" height="2.2"/></svg>';
  }
  if (id === 'spas12' || id === 'aa12' || id === 'sawedoff') {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M3 13l12-3h25v5H25l-4 7h-5l3-7H11l-6 4H3v-6z"/><rect x="40" y="10.2" width="20" height="2.6"/><rect x="36" y="13.5" width="16" height="2.4" rx="1"/><rect x="26" y="15" width="7" height="6" rx="1" opacity="' + (id === 'aa12' ? '1' : '0') + '"/></svg>';
  }
  if (id === 'p90' || id === 'famas') {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M8 10h34l4 3v5H36l-3 5h-6l2-5H10l-2-8z"/><rect x="42" y="11" width="16" height="2.8"/><rect x="16" y="7" width="22" height="2.6" rx="1"/></svg>';
  }
  if (id === 'mp5' || id === 'uzi' || id === 'vector') {
    return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M10 10h30v6H26l-2 7h-5l1-7H10v-6z"/><rect x="40" y="11.2" width="14" height="2.8"/><path d="M30 16h4l2 8h-4l-2-8z"/></svg>';
  }
  return '<svg viewBox="0 0 64 26" fill="currentColor"><path d="M3 13l12-3h24v5H24l-2 7h-5l1-7H11l-6 4H3v-6z"/><rect x="39" y="10.8" width="21" height="2.6"/><path d="M29 15h4.5l3 8h-4.5l-3-8z"/><rect x="18" y="8" width="14" height="2"/></svg>';
}


// Iluminación dramática de tarde con mapa de sombras 2048x2048 que sigue al jugador
const hemi = new THREE.HemisphereLight('#ddeeff', '#54473a', 0.96);
const sun = new THREE.DirectionalLight('#ffdfb0', 2.65);
sun.position.set(34, 30, 22);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
sun.shadow.camera.near = 2; sun.shadow.camera.far = 130;
sun.shadow.camera.left = -48; sun.shadow.camera.right = 48;
sun.shadow.camera.top = 48; sun.shadow.camera.bottom = -48;
const sunTarget = new THREE.Object3D();
sun.target = sunTarget;
const fillLight = new THREE.DirectionalLight('#8ab4dc', 0.74);
fillLight.position.set(-28, 18, -24);
let expLightT = 0;
scene.add(hemi, sun, sunTarget, fillLight);

// ===== DETECCIÓN REAL DE HARDWARE Y TASA DE REFRESCO (BLOQUEA OPCIONES NO SOPORTADAS) =====
const deviceCaps = {
  detectedHz: 60,
  hzProbed: false,
  memGB: (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory > 0) ? navigator.deviceMemory : null,
  cores: navigator.hardwareConcurrency || 4,
  isWebGL2: renderer.capabilities.isWebGL2,
  maxTex: renderer.capabilities.maxTextureSize || 2048,
  maxRb: (() => {
    try { return renderer.getContext().getParameter(renderer.getContext().MAX_RENDERBUFFER_SIZE) || 2048; }
    catch { return 2048; }
  })(),
  fps: { 30: true, 60: true, 120: false },
  res: { '0.5': true, '0.75': true, '1.0': true, '1.4': true },
  gfx: { basic: true, med: true, high: true }
};

function evaluateHardwareSupport() {
  const mem = deviceCaps.memGB;
  const maxTex = deviceCaps.maxTex;
  const maxRb = deviceCaps.maxRb;
  const wgl2 = deviceCaps.isWebGL2;

  // 1) Soporte de FPS según frecuencia real medida de la pantalla (Hz)
  deviceCaps.fps[30]  = true;
  deviceCaps.fps[60]  = deviceCaps.detectedHz >= 48;
  deviceCaps.fps[120] = deviceCaps.detectedHz >= 105;

  // 2) Soporte de Resolución 3D según VRAM / RAM / Renderbuffer
  deviceCaps.res['0.5']  = true;
  deviceCaps.res['0.75'] = true;
  deviceCaps.res['1.0']  = maxRb >= 2048 && (mem === null || mem >= 3);
  deviceCaps.res['1.4']  = wgl2 && maxRb >= 4096 && maxTex >= 4096 && (!isNativeTouch || (mem !== null ? mem >= 6 : deviceCaps.cores >= 6));

  // 3) Soporte de Texturas 3D (Básico / Medio / Alto)
  deviceCaps.gfx.basic = true;
  deviceCaps.gfx.med   = maxTex >= 2048 && (mem === null || mem >= 3);
  deviceCaps.gfx.high  = wgl2 && maxTex >= 4096 && (!isNativeTouch || (mem !== null ? mem >= 6 : deviceCaps.cores >= 6));

  // Si una opción guardada previamente NO es soportada, ajustarla automáticamente al máximo soportado
  if (!deviceCaps.fps[prefs.fpsCap]) {
    prefs.fpsCap = deviceCaps.fps[60] ? 60 : 30;
    localStorage.setItem('nxs3d_fps', String(prefs.fpsCap));
  }
  const resKey = String(prefs.resScale);
  if (deviceCaps.res[resKey] === false) {
    applyResolutionScale(deviceCaps.res['1.0'] ? 1.0 : 0.75);
  }
  if (!deviceCaps.gfx[prefs.gfx]) {
    applyGraphicsQuality(deviceCaps.gfx.med ? 'med' : 'basic');
  }
}

function syncSettingsButtonsUI() {
  const infoEl = document.getElementById('deviceCapsInfo');
  if (infoEl) {
    const hzTxt = deviceCaps.hzProbed ? `${deviceCaps.detectedHz} Hz` : 'midiendo Hz...';
    const memTxt = deviceCaps.memGB ? `${deviceCaps.memGB} GB RAM` : `${deviceCaps.cores} núcleos`;
    const maxFpsTxt = deviceCaps.fps[120] ? 'hasta 120 FPS' : (deviceCaps.fps[60] ? 'máx. 60 FPS' : 'máx. 30 FPS');
    infoEl.textContent = `📱 Pantalla: ${hzTxt} (${maxFpsTxt}) · ${memTxt} · WebGL${deviceCaps.isWebGL2 ? '2' : '1'} (${deviceCaps.maxTex}px)`;
  }

  document.querySelectorAll('#setFpsPick .hbtn').forEach((btn) => {
    const v = parseInt(btn.dataset.fps, 10);
    const ok = !!deviceCaps.fps[v];
    const lbl = btn.dataset.label || String(v);
    btn.classList.toggle('locked', !ok);
    btn.textContent = ok ? lbl : ('🔒 ' + lbl);
    btn.style.borderColor = (ok && v === prefs.fpsCap) ? '#10b981' : '';
  });

  document.querySelectorAll('#setResPick .hbtn').forEach((btn) => {
    const rk = btn.dataset.res;
    const ok = deviceCaps.res[rk] !== false;
    const lbl = btn.dataset.label || rk;
    btn.classList.toggle('locked', !ok);
    btn.textContent = ok ? lbl : ('🔒 ' + lbl);
    btn.style.borderColor = (ok && Math.abs(parseFloat(rk) - prefs.resScale) < 0.06) ? '#10b981' : '';
  });

  const nmIn = document.getElementById('playerNameInput');
  if (nmIn && document.activeElement !== nmIn) nmIn.value = prefs.playerName;
  document.querySelectorAll('#setFilterPick .hbtn').forEach((btn) => {
    btn.style.borderColor = btn.dataset.flt === prefs.filter ? '#10b981' : '';
    btn.style.background = btn.dataset.flt === prefs.filter ? 'rgba(16,185,129,0.28)' : '';
  });
  document.querySelectorAll('#setGfxPick .hbtn').forEach((btn) => {
    const gk = btn.dataset.gfx;
    const ok = !!deviceCaps.gfx[gk];
    const lbl = btn.dataset.label || gk;
    btn.classList.toggle('locked', !ok);
    btn.textContent = ok ? lbl : ('🔒 ' + lbl);
    btn.style.borderColor = (ok && gk === prefs.gfx) ? '#10b981' : '';
  });
}

// Mide la tasa real de refresco (Hz) de la pantalla mediante requestAnimationFrame
let _hzProbeRunning = false;
function probeDisplayRefreshRate() {
  if (_hzProbeRunning) return;
  _hzProbeRunning = true;
  const deltas = [];
  let prev = 0;
  function sample(ts) {
    if (prev > 0) {
      const d = ts - prev;
      if (d > 2.5 && d < 45) deltas.push(d);
    }
    prev = ts;
    if (deltas.length < 24) {
      requestAnimationFrame(sample);
      return;
    }
    deltas.sort((a, b) => a - b);
    // Percentil 25 para ignorar pausas ocasionales de carga y captar la frecuencia nativa real del panel
    const p25 = deltas[Math.floor(deltas.length * 0.25)];
    if (p25 <= 10.2) deviceCaps.detectedHz = 120;
    else if (p25 <= 12.6) deviceCaps.detectedHz = 90;
    else if (p25 <= 22.0) deviceCaps.detectedHz = 60;
    else deviceCaps.detectedHz = 30;
    deviceCaps.hzProbed = true;
    _hzProbeRunning = false;
    evaluateHardwareSupport();
    syncSettingsButtonsUI();
  }
  requestAnimationFrame(sample);
}

function applyGraphicsQuality(level) {
  const norm = (level === 'basic' || level === 'low' || level === 'ultra120') ? 'basic' : ((level === 'med' || level === 'high') ? level : 'med');
  prefs.gfx = norm;
  setTextureQuality(prefs.gfx);
  if (prefs.gfx === 'basic') {
    scene.environment = null;
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
    setMaxRagdolls(2);
  } else if (prefs.gfx === 'med') {
    scene.environment = _envMapTex;
    renderer.shadowMap.enabled = true;
    sun.castShadow = true;
    sun.shadow.mapSize.set(512, 512);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    renderer.shadowMap.needsUpdate = true;
    setMaxRagdolls(3);
  } else {
    scene.environment = _envMapTex;
    renderer.shadowMap.enabled = true;
    sun.castShadow = true;
    sun.shadow.mapSize.set(isNativeTouch ? 1024 : 2048, isNativeTouch ? 1024 : 2048);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    renderer.shadowMap.needsUpdate = true;
    setMaxRagdolls(5);
  }
}

evaluateHardwareSupport();
applyGraphicsQuality(prefs.gfx);
probeDisplayRefreshRate();


// Cero PointLights en escena -> shaders PBR ~25% más rápidos para 60 FPS estables en móvil!

function syncTouchVisibility() {
  document.body.classList.toggle('touch-on', isNativeTouch || prefs.forceTouch);
}
syncTouchVisibility();

// ===== LAYOUT DE BOTONES TÁCTILES EDITABLES =====
const LAYOUT_KEY = 'nxs3d_touch_layout_v1';
const DEFAULT_TOUCH_LAYOUT = {
  moveStick: { x: 0.11, y: 0.78, scale: 1.0, opacity: 0.90 },
  tFire:     { x: 0.90, y: 0.80, scale: 1.0, opacity: 0.92 },
  tAds:      { x: 0.78, y: 0.76, scale: 1.0, opacity: 0.90 },
  tReload:   { x: 0.90, y: 0.57, scale: 1.0, opacity: 0.88 },
  tJump:     { x: 0.80, y: 0.54, scale: 1.0, opacity: 0.88 },
  tCrouch:   { x: 0.80, y: 0.88, scale: 1.0, opacity: 0.88 },
  tSwitch:   { x: 0.68, y: 0.82, scale: 1.0, opacity: 0.88 },
  tInspect:  { x: 0.70, y: 0.60, scale: 1.0, opacity: 0.85 },
  tSprint:   { x: 0.11, y: 0.36, scale: 0.95, opacity: 0.88 },
  tFrontCam: { x: 0.62, y: 0.42, scale: 0.92, opacity: 0.88 },
  tShove:    { x: 0.24, y: 0.82, scale: 1.0, opacity: 0.85 }
};
let touchLayout = {};
function loadTouchLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
    touchLayout = {};
    for (const k of Object.keys(DEFAULT_TOUCH_LAYOUT)) {
      touchLayout[k] = Object.assign({}, DEFAULT_TOUCH_LAYOUT[k], saved?.[k] || {});
    }
    if (saved?.tSprint && (Math.abs(saved.tSprint.y - 0.56) < 0.02 || Math.abs(saved.tSprint.y - 0.46) < 0.02) && Math.abs(saved.tSprint.x - 0.11) < 0.02) {
      touchLayout.tSprint.y = DEFAULT_TOUCH_LAYOUT.tSprint.y;
    }
  } catch {
    touchLayout = JSON.parse(JSON.stringify(DEFAULT_TOUCH_LAYOUT));
  }
}
function applyTouchLayout() {
  const vw = window.innerWidth, vh = window.innerHeight;
  document.querySelectorAll('#touchUI .t-item').forEach((el) => {
    const id = el.dataset.ctrl;
    const cfg = touchLayout[id] || DEFAULT_TOUCH_LAYOUT[id];
    if (!cfg) return;
    const w = el.offsetWidth || (id === 'moveStick' ? 112 : id === 'tFire' ? 76 : 56);
    const h = el.offsetHeight || w;
    const left = Math.max(4, Math.min(vw - w - 4, cfg.x * vw - w * 0.5));
    const top  = Math.max(4, Math.min(vh - h - 4, cfg.y * vh - h * 0.5));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = `scale(${cfg.scale})`;
    el.style.opacity = String(cfg.opacity);
  });
}
loadTouchLayout();

let isEditingControls = false;
let edSelectedId = 'tFire';
let edReturnState = 'lobby';
let edDrag = null;

function selectEditorControl(id) {
  edSelectedId = id;
  document.querySelectorAll('#touchUI .t-item').forEach((el) => {
    el.classList.toggle('ed-sel', el.dataset.ctrl === id);
  });
  const el = document.querySelector(`#touchUI .t-item[data-ctrl="${id}"]`);
  const cfg = touchLayout[id] || DEFAULT_TOUCH_LAYOUT[id];
  if (el && cfg) {
    document.getElementById('edSelName').textContent = '🎛️ ' + (el.dataset.name || id);
    document.getElementById('edScaleSlider').value = cfg.scale;
    document.getElementById('edOpSlider').value = cfg.opacity;
  }
}

function openControlsEditor() {
  edReturnState = (state === 'settings') ? settingsPrevState : state;
  document.getElementById('settingsModal').classList.add('hidden');
  isEditingControls = true;
  document.body.classList.add('editing-controls');
  applyTouchLayout();
  selectEditorControl(edSelectedId);
}

function closeControlsEditor(save = false) {
  if (save) localStorage.setItem(LAYOUT_KEY, JSON.stringify(touchLayout));
  else loadTouchLayout();
  isEditingControls = false;
  document.body.classList.remove('editing-controls');
  applyTouchLayout();
  state = edReturnState;
  if (state === 'playing') document.body.classList.add('in-game');
}

document.querySelectorAll('#touchUI .t-item').forEach((el) => {
  el.addEventListener('pointerdown', (e) => {
    if (!isEditingControls) return;
    e.preventDefault(); e.stopPropagation();
    const id = el.dataset.ctrl;
    selectEditorControl(id);
    edDrag = { id, pid: e.pointerId };
    el.setPointerCapture?.(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!isEditingControls || !edDrag || edDrag.id !== el.dataset.ctrl || edDrag.pid !== e.pointerId) return;
    e.preventDefault();
    const vw = window.innerWidth, vh = window.innerHeight;
    touchLayout[edDrag.id].x = Math.max(0.04, Math.min(0.96, e.clientX / vw));
    touchLayout[edDrag.id].y = Math.max(0.08, Math.min(0.94, e.clientY / vh));
    applyTouchLayout();
  });
  el.addEventListener('pointerup', (e) => { if (edDrag && edDrag.pid === e.pointerId) edDrag = null; });
  el.addEventListener('pointercancel', () => { edDrag = null; });
});

document.getElementById('edScaleSlider').addEventListener('input', (e) => {
  if (!touchLayout[edSelectedId]) return;
  touchLayout[edSelectedId].scale = parseFloat(e.target.value);
  applyTouchLayout();
});
document.getElementById('edOpSlider').addEventListener('input', (e) => {
  if (!touchLayout[edSelectedId]) return;
  touchLayout[edSelectedId].opacity = parseFloat(e.target.value);
  applyTouchLayout();
});
document.getElementById('edSaveBtn').onclick = () => closeControlsEditor(true);
document.getElementById('edResetBtn').onclick = () => {
  touchLayout = JSON.parse(JSON.stringify(DEFAULT_TOUCH_LAYOUT));
  applyTouchLayout();
  selectEditorControl(edSelectedId);
};
document.getElementById('edExitBtn').onclick = () => closeControlsEditor(false);

// ===== AUDIO =====
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playShotSfx(wep) {
  if (prefs.vol <= 0.01) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = wep.pellets ? 'sawtooth' : 'triangle';
  osc.frequency.setValueAtTime(wep.slot === 2 ? 240 : 155, now);
  osc.frequency.exponentialRampToValueAtTime(34, now + 0.12);
  g.gain.setValueAtTime(0.22 * prefs.vol, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(now); osc.stop(now + 0.14);
}

function playExplosionSfx() {
  if (prefs.vol <= 0.01) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const now = audioCtx.currentTime;
  const vol = prefs.vol;

  // 1) Sub-bass punch profundo
  const sub = audioCtx.createOscillator();
  const subG = audioCtx.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(115, now);
  sub.frequency.exponentialRampToValueAtTime(24, now + 0.65);
  subG.gain.setValueAtTime(0.55 * vol, now);
  subG.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
  sub.connect(subG); subG.connect(audioCtx.destination);
  sub.start(now); sub.stop(now + 0.74);

  // 2) Onda expansiva de ruido blanco filtrado + cola de escombros
  const len = Math.floor(audioCtx.sampleRate * 0.95);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.28));
  }
  const noise = audioCtx.createBufferSource();
  noise.buffer = buf;
  const flt = audioCtx.createBiquadFilter();
  flt.type = 'lowpass';
  flt.frequency.setValueAtTime(1400, now);
  flt.frequency.exponentialRampToValueAtTime(160, now + 0.85);
  const nG = audioCtx.createGain();
  nG.gain.setValueAtTime(0.45 * vol, now);
  nG.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
  noise.connect(flt); flt.connect(nG); nG.connect(audioCtx.destination);
  noise.start(now);
}

function playShellClickSfx(isPump = false) {
  if (prefs.vol <= 0.01) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(isPump ? 190 : 520, now);
  osc.frequency.exponentialRampToValueAtTime(isPump ? 95 : 220, now + 0.06);
  g.gain.setValueAtTime(0.14 * prefs.vol, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(now); osc.stop(now + 0.08);
}

function playMechSfx(freq1, freq2, dur = 0.08, gain = 0.16) {
  if (prefs.vol <= 0.01) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq1, now);
  osc.frequency.exponentialRampToValueAtTime(freq2, now + dur);
  g.gain.setValueAtTime(gain * prefs.vol, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.015);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(now); osc.stop(now + dur + 0.02);
}

// ===== PANTALLA COMPLETA =====
function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
function syncFullscreenBtns() {
  const on = isFullscreen();
  const lb = document.getElementById('lobbyFsBtn');
  const hb = document.getElementById('hudFsBtn');
  const sb = document.getElementById('setFsBtn');
  if (lb) lb.innerHTML = on
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6m10-10h-6V4m0 6 7-7M3 21l7-7"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
  if (hb) hb.innerHTML = on
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6m10-10h-6V4m0 6 7-7M3 21l7-7"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
  if (sb) sb.textContent = on ? '⛶ SALIR DE PANTALLA COMPLETA' : '⛶ ACTIVAR PANTALLA COMPLETA';
  setTimeout(() => { syncViewportSize(true); applyTouchLayout(); probeDisplayRefreshRate(); }, 250);
}
function toggleFullscreen() {
  const el = document.documentElement;
  if (isFullscreen()) {
    (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    try { screen.orientation?.unlock?.(); } catch {}
  } else {
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      Promise.resolve(req.call(el)).then(() => {
        if (isNativeTouch) screen.orientation?.lock?.('landscape').catch(() => {});
      }).catch(() => {});
    }
  }
}
document.addEventListener('fullscreenchange', syncFullscreenBtns);
document.addEventListener('webkitfullscreenchange', syncFullscreenBtns);

// ===== RETÍCULAS NATIVAS DE FRANCOTIRADORES (SOLO VSS 4x, AWP 8x, BARRETT 8x) =====
function renderScopeReticleSvg(scopeType) {
  const svg = document.getElementById('scopeSvg');
  const tag = document.getElementById('scopeZoomTag');
  if (scopeType === 'pso4x') {
    tag.textContent = 'PSO-1 · 4.0x (VSS)';
    svg.innerHTML = `
      <circle cx="200" cy="200" r="188" fill="none" stroke="#111827" stroke-width="14"/>
      <line x1="20" y1="200" x2="178" y2="200" stroke="#0b0f17" stroke-width="2.2"/>
      <line x1="222" y1="200" x2="380" y2="200" stroke="#0b0f17" stroke-width="2.2"/>
      <line x1="200" y1="214" x2="200" y2="380" stroke="#0b0f17" stroke-width="2.2"/>
      <polyline points="189,212 200,198 211,212" fill="none" stroke="#ef4444" stroke-width="3.2" stroke-linejoin="round"/>
      <polyline points="193,238 200,228 207,238" fill="none" stroke="#0b0f17" stroke-width="2.0" stroke-linejoin="round"/>
      <polyline points="194,264 200,256 206,264" fill="none" stroke="#0b0f17" stroke-width="1.8" stroke-linejoin="round"/>
    `;
  } else {
    tag.textContent = 'ÓPTICA FRANCOTIRADOR · 8.0x MIL-DOT';
    let dots = '';
    for (let d = 24; d <= 120; d += 24) {
      dots += `<circle cx="${200 - d}" cy="200" r="2.2" fill="#0b0f17"/>`;
      dots += `<circle cx="${200 + d}" cy="200" r="2.2" fill="#0b0f17"/>`;
      dots += `<circle cx="200" cy="${200 - d}" r="2.2" fill="#0b0f17"/>`;
      dots += `<circle cx="200" cy="${200 + d}" r="2.2" fill="#0b0f17"/>`;
    }
    svg.innerHTML = `
      <circle cx="200" cy="200" r="188" fill="none" stroke="#070a10" stroke-width="18"/>
      <line x1="14" y1="200" x2="108" y2="200" stroke="#0b0f17" stroke-width="4.2"/>
      <line x1="292" y1="200" x2="386" y2="200" stroke="#0b0f17" stroke-width="4.2"/>
      <line x1="200" y1="292" x2="200" y2="386" stroke="#0b0f17" stroke-width="4.2"/>
      <line x1="108" y1="200" x2="292" y2="200" stroke="#0b0f17" stroke-width="1.1"/>
      <line x1="200" y1="16" x2="200" y2="292" stroke="#0b0f17" stroke-width="1.1"/>
      ${dots}
      <circle cx="200" cy="200" r="2.2" fill="#22c55e"/>
    `;
  }
}

// ===== ESTADO PRINCIPAL =====
const physics = new PhysicsWorld();
let state = 'lobby';
let settingsPrevState = 'lobby';
let selectedMap = 'port';
let selectedDiff = 'normal';
let includeBots = true;
let viewMode = '1p';
let socialTab = 'friends';
let lastSearchResults = [];
let viewingPlayerCard = null;
let lobbySubScreen = 'main'; // 'main' | 'map' | 'squad' | 'armory' | 'shop' | 'inventory'
let lobbyPreviewId = profile.primary;
let selectedSkin = profile.skin;
let selectedHeadgear = profile.headgear;
let armorySlot = 'primary';
let armorySelectedWep = profile.primary;
let lobbyShopTab = 'weapons';
let lobbyShopSelectedId = 'm16a4';
let lobbyVestPreviewCamo = profile.vestCamo || 'blackops';
let invFilter = 'all';
let weaponStudioGroup = null;
let weaponStudioDrag = { active: false, x: 0, y: 0, rotY: 0.55, rotX: 0.08 };
const remotePlayers = new Map();
let mpStateSendAccum = 0;
let mpZombieSyncAccum = 0;
let mpBotSyncAccum = 0;
let nextZombieId = 1;
let acidSpits = [];
let acidPools = [];
let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

const worldGroup = new THREE.Group();
scene.add(worldGroup);

const player = {
  hp: 100, maxHp: 100, coins: 400, kills: 0, wave: 1,
  downed: false, dead: false, downedBlend: 0, bleedT: 30, maxBleedT: 30,
  revivingPeerId: null, reviveProg: 0, reviveHeld: false,
  beingRevivedProg: 0, beingRevivedBy: '', beingRevivedTimer: 0,
  squadWipeT: 0,
  yaw: 0, prevYaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true, crouched: false, crouchBlend: 0, sprintToggle: false, autoRunLocked: false, sprinting: false, frontView3P: false, frontOrbitYaw: 0,
  slots: [null, null], activeSlot: 0,
  fireCd: 0, reloading: 0, reloadStageSfx: 0, shellReload: null, boltCycle: 0, boltSfxDone: 0, pumpT: 0, inspectT: 0, flashT: 0, ads: 0, recoil: 0, bob: 0,
  char3d: null, fpRig: null, fpArms: null
};

const keys = {};
const mouse = { down: false, right: false };
const touchMove = { x: 0, y: 0 };
const lobbyDrag = { active: false, x: 0, rotY: -0.32 };
let bots = [], zombies = [], barrels = [], tracers = [], fxParticles = [], explosionFX = [];
let nextSquadBotId = 1;
let camShake = 0;
let zombiesToSpawn = 0, spawnTimer = 0;
let lobbySquadGroup = null, lobbyMembers = [], lobbyTestAim = false;

function makeSlotWep(id) {
  const d = WEAPON_DB[id];
  return { id, mag: d.mag, res: d.res };
}

function buildMap(mapId) {
  while (worldGroup.children.length) worldGroup.remove(worldGroup.children[0]);
  physics.reset();
  zombies = []; bots = []; nextSquadBotId = 1; tracers = []; shotTrails = []; fxParticles = []; explosionFX = []; bloodDrops = []; bloodPools = []; acidSpits = []; acidPools = []; nextZombieId = 1; camShake = 0;
  barrels = buildGameMap(mapId, worldGroup, scene, physics);
  renderer.shadowMap.needsUpdate = true;
}

function equipActiveWeapon() {
  const cur = player.slots[player.activeSlot];
  if (!cur) return;
  const spec = WEAPON_DB[cur.id];
  player.reloading = 0;
  player.reloadStageSfx = 0;
  player.shellReload = null;
  player.boltCycle = 0;
  player.boltSfxDone = 0;
  player.pumpT = 0;
  if (spec.canAds === false) {
    mouse.right = false;
    player.ads = 0;
    document.getElementById('tAds')?.classList.remove('active');
  }
  const _adsB = document.getElementById('tAds');
  if (_adsB) _adsB.classList.toggle('no-ads', spec.canAds === false);
  player.inspectT = 0;
  if (player.fpRig) camPersp.remove(player.fpRig);
  player.fpRig = buildFirstPersonRig(cur.id, selectedSkin);
  player.fpRig.visible = (viewMode === '1p' && !player.dead);
  camPersp.add(player.fpRig);
  if (!player.fpArms || player.fpArms.userData?.skinId !== selectedSkin) {
    if (player.fpArms) camPersp.remove(player.fpArms);
    player.fpArms = createSwatFirstPersonArms(selectedSkin);
    camPersp.add(player.fpArms);
  }
  player.fpArms.visible = (viewMode === '1p' && !player.dead);
  if (player.char3d) {
    equipCharacterWeapon(player.char3d, cur.id);
    setCharacterFirstPersonBody(player.char3d, viewMode === '1p');
  }
  if (spec.scopeType) renderScopeReticleSvg(spec.scopeType);
  updateHud();
}

function spawnBots() {
  if (!includeBots && !mp.active) return;
  if (mp.active && !mp.isHost) return;

  const humanIds = mp.active && Array.isArray(mp.members) && mp.members.length > 0
    ? mp.members.map((m) => m.id).filter(Boolean)
    : [mp.sessionId];
  const humanCount = Math.max(1, humanIds.length);
  // En cooperativo siempre hay cuatro puestos: los bots rellenan los huecos vacíos.
  const desiredBots = Math.max(0, Math.min(BOT_SQUAD_DEFS.length, 4 - humanCount));

  while (bots.length > desiredBots) {
    const removed = bots.pop();
    if (removed?.mesh?.parent) removed.mesh.parent.remove(removed.mesh);
  }

  while (bots.length < desiredBots) {
    const usedDefs = new Set(bots.map((b) => b.defIndex));
    let defIndex = BOT_SQUAD_DEFS.findIndex((_, idx) => !usedDefs.has(idx));
    if (defIndex < 0) defIndex = bots.length % BOT_SQUAD_DEFS.length;
    const d = BOT_SQUAD_DEFS[defIndex];
    const followId = humanIds[Math.floor(Math.random() * humanIds.length)] || mp.sessionId;
    const mesh = createSwatCharacter(d.skin, d.color, d.headgear || 'helmet');
    const nameplate = createPlayerNameplate(d.name);
    mesh.add(nameplate);
    mesh.position.set(d.spawnPos[0], 0, d.spawnPos[1]);
    equipCharacterWeapon(mesh, d.wep);
    worldGroup.add(mesh);
    const wSpec = WEAPON_DB[d.wep] || WEAPON_DB.m16a4;
    bots.push({
      ...d, id: nextSquadBotId++, defIndex, mesh, nameplate, followId,
      x: d.spawnPos[0], z: d.spawnPos[1], tx: d.spawnPos[0], tz: d.spawnPos[1],
      yaw: 0, tyaw: 0, hp: 100, fireCd: 0.4, mag: wSpec.mag, reloadT: 0,
      remoteAim: false, remoteRel: 0
    });
  }

  for (const bot of bots) {
    if (!humanIds.includes(bot.followId)) bot.followId = humanIds[Math.floor(Math.random() * humanIds.length)] || mp.sessionId;
  }
}


const ZOMBIE_VARIANTS = ['walker', 'runner', 'brute', 'toxic', 'leaper', 'exploder'];
const LIMB_BIT_KEYS = ['head', 'armL_u', 'armL_l', 'handL', 'armR_u', 'armR_l', 'handR', 'legL_u', 'legL_l', 'footL', 'legR_u', 'legR_l', 'footR'];

function encodeSeveredMask(severedSet) {
  let mask = 0;
  if (!severedSet) return 0;
  for (let i = 0; i < LIMB_BIT_KEYS.length; i++) {
    if (severedSet.has(LIMB_BIT_KEYS[i])) mask |= (1 << i);
  }
  return mask;
}

function getZombieRewardNaes(variant) {
  if (variant === 'brute') return 110;
  if (variant === 'exploder') return 75;
  if (variant === 'toxic') return 70;
  if (variant === 'leaper') return 65;
  if (variant === 'runner') return 44;
  return 38;
}

function pickWaveVariant() {
  const r = Math.random();
  if (player.wave >= 3) {
    if (r < 0.13) return 'brute';
    if (r < 0.26) return 'toxic';
    if (r < 0.38) return 'leaper';
    if (r < 0.49) return 'exploder';
    if (r < 0.72) return 'runner';
    return 'walker';
  }
  if (player.wave === 2) {
    if (r < 0.12) return 'brute';
    if (r < 0.24) return 'toxic';
    if (r < 0.35) return 'leaper';
    if (r < 0.44) return 'exploder';
    if (r < 0.68) return 'runner';
    return 'walker';
  }
  if (r < 0.10) return 'toxic';
  if (r < 0.20) return 'leaper';
  if (r < 0.27) return 'exploder';
  if (r < 0.56) return 'runner';
  return 'walker';
}

function spawnZombie(forcedVariant = null, forcedId = null, forcedX = null, forcedZ = null) {
  const diff = DIFFICULTIES[selectedDiff];
  const variant = forcedVariant || pickWaveVariant();
  const isBrute    = variant === 'brute';
  const isRunner   = variant === 'runner';
  const isToxic    = variant === 'toxic';
  const isLeaper   = variant === 'leaper';
  const isExploder = variant === 'exploder';

  const a = Math.random() * Math.PI * 2;
  const r = 26 + Math.random() * 14;
  const x = forcedX !== null ? forcedX : Math.cos(a) * r;
  const z = forcedZ !== null ? forcedZ : Math.sin(a) * r;
  const mesh = createHumanoidZombie(variant);
  mesh.position.set(x, 0, z);
  worldGroup.add(mesh);

  const hpTable  = { walker: 92, runner: 68, brute: 250, toxic: 105, leaper: 78, exploder: 95 };
  const spdTable = { walker: 4.1, runner: 5.8, brute: 3.1, toxic: 3.6, leaper: 5.4, exploder: 4.9 };
  const dmgTable = { walker: 10, runner: 10, brute: 20, toxic: 11, leaper: 15, exploder: 14 };
  const baseHp   = hpTable[variant] || 92;
  const baseSpd  = spdTable[variant] || 4.1;
  const zid      = forcedId !== null ? forcedId : (nextZombieId++);

  const zObj = {
    id: zid,
    mesh, variant, isBrute, isRunner, isToxic, isLeaper, isExploder,
    x, y: 0, z, tx: x, ty: 0, tz: z, yaw: 0, tyaw: 0,
    vx: 0, vy: 0, vz: 0,
    hp: baseHp * diff.hp * (1 + (player.wave - 1) * 0.18),
    spd: baseSpd * diff.spd,
    dmg: (dmgTable[variant] || 10) * diff.dmg,
    atkCd: 0, specialCd: 1.5 + Math.random() * 2.0,
    strikeT: 0, strikeDur: isToxic ? 0.70 : 0.54, strikeHitDone: false,
    leapT: 0, walkT: Math.random() * 6, crawling: false,
    targetId: null,
    bleedTimer: 0, bleedCd: 0, lastBloodX: x, lastBloodZ: z,
    remoteStrikeProg: 0, remoteLeaping: false,
    limbHp: {
      head:   (isBrute ? 105 : 44) * diff.hp,
      armL_u: (isBrute ? 95 : 48) * diff.hp, armL_l: (isBrute ? 70 : 36) * diff.hp, handL: (isBrute ? 45 : 24) * diff.hp,
      armR_u: (isBrute ? 95 : 48) * diff.hp, armR_l: (isBrute ? 70 : 36) * diff.hp, handR: (isBrute ? 45 : 24) * diff.hp,
      legL_u: (isBrute ? 110 : 56) * diff.hp, legL_l: (isBrute ? 80 : 42) * diff.hp, footL: (isBrute ? 52 : 28) * diff.hp,
      legR_u: (isBrute ? 110 : 56) * diff.hp, legR_l: (isBrute ? 80 : 42) * diff.hp, footR: (isBrute ? 52 : 28) * diff.hp
    }
  };
  zombies.push(zObj);
  return zObj;
}

const _acidGlobGeo = new THREE.SphereGeometry(0.13, 10, 8);
const _acidGlobMat = new THREE.MeshBasicMaterial({ color: '#a3e635' });
const _acidPoolGeo = new THREE.PlaneGeometry(1, 1);

function spawnAcidPool(x, z, radius = 2.35, dur = 8.5) {
  if (acidPools.length >= 10) {
    const old = acidPools.shift();
    if (old?.mesh?.parent) old.mesh.parent.remove(old.mesh);
  }
  const m = new THREE.Mesh(_acidPoolGeo, getAcidPuddleMaterial());
  m.rotation.x = -Math.PI * 0.5;
  m.rotation.z = Math.random() * Math.PI * 2;
  m.position.set(x, 0.052 + (acidPools.length % 10) * 0.001, z);
  m.scale.set(0.35, 0.35, 1);
  worldGroup.add(m);
  acidPools.push({ mesh: m, x, z, radius, t: 0, dur, dmgCd: 0 });
}

function spawnAcidSpit(fromPos, targetPos) {
  const m = new THREE.Mesh(_acidGlobGeo, _acidGlobMat);
  m.position.copy(fromPos);
  worldGroup.add(m);
  const dx = targetPos.x - fromPos.x, dz = targetPos.z - fromPos.z;
  const dist = Math.max(1.5, Math.hypot(dx, dz));
  const flightT = Math.min(1.15, Math.max(0.32, dist / 15.5));
  const vx = dx / flightT;
  const vz = dz / flightT;
  const vy = ((targetPos.y - fromPos.y) + 0.5 * 14.0 * flightT * flightT) / flightT;
  acidSpits.push({ mesh: m, vx, vy, vz, life: 2.2 });
}

function triggerSquadWipe(fromNet = false, waveNum = null) {
  if (state !== 'playing' || player.squadWipeT > 0) return;
  player.squadWipeT = 2.4;
  mouse.down = false; mouse.right = false;
  if (!fromNet && mp.active) {
    broadcastSquadWipe({ wave: player.wave });
  }
  const ov = document.getElementById('squadWipeOverlay');
  const sub = document.getElementById('squadWipeSub');
  if (sub) sub.textContent = `Ronda ${waveNum ?? player.wave} · ${player.kills} bajas · Volviendo al lobby...`;
  if (ov) ov.classList.remove('hidden');
  document.getElementById('downedBanner')?.classList.add('hidden');
  document.getElementById('reviveNearBtn')?.classList.add('hidden');
}

function enterDownedState() {
  if (player.downed || player.dead) return;
  player.downed = true;
  player.hp = 0;
  player.bleedT = player.maxBleedT = 30.0;
  player.beingRevivedProg = 0;
  player.beingRevivedBy = '';
  player.beingRevivedTimer = 0;
  player.revivingPeerId = null;
  player.reviveProg = 0;
  player.reviveHeld = false;
  player.sprintToggle = false;
  player.autoRunLocked = false;
  player.sprinting = false;
  mouse.right = false;
  player.ads = 0;
  if (player.crouched) toggleCrouch(false);
  syncSprintBtnUI();

  // Al ser derribado: SOLO se permite usar pistolas (cambia automáticamente a tu pistola secundaria!)
  if (!player.slots[1] || WEAPON_DB[player.slots[1].id]?.slot !== 2) {
    player.slots[1] = makeSlotWep(profile.secondary || 'glock18');
  }
  if (player.activeSlot !== 1) {
    player.activeSlot = 1;
    equipActiveWeapon();
  }

  document.getElementById('downedVignette')?.classList.remove('hidden');
  document.getElementById('downedBanner')?.classList.remove('hidden');
  showToast('🩸 ¡ESTÁS DERRIBADO! Solo pistola — arrástrate a un compañero');
  updateHud();
}

function enterDeadState(hitDir = null) {
  if (player.dead) return;
  player.downed = false;
  player.dead = true;
  player.hp = 0;
  mouse.down = false;
  mouse.right = false;
  player.ads = 0;
  document.body.classList.add('spectating');
  document.getElementById('downedBanner')?.classList.add('hidden');
  document.getElementById('downedVignette')?.classList.add('hidden');
  document.getElementById('reviveNearBtn')?.classList.add('hidden');
  if (player.fpRig) player.fpRig.visible = false;
  if (player.fpArms) player.fpArms.visible = false;

  // Convertir mi cuerpo en MUÑECO DE TRAPO (ragdoll) visible en el suelo con charco de sangre!
  if (player.char3d) {
    const pNow = physics.playerBody.translation();
    player.char3d.visible = true;
    player.char3d.position.set(pNow.x, Math.max(0, pNow.y - 0.91), pNow.z);
    setCharacterFirstPersonBody(player.char3d, false);
    triggerSwatRagdoll(player.char3d, hitDir);
    spawnDeathBloodPool(pNow.x, pNow.z, 1.95);
  }
  showToast('☠️ Caíste. Espectando al escuadrón...');
  updateHud();
}

function reviveLocalPlayer(rescuerName = 'COMPAÑERO') {
  if (!player.downed && !player.dead) return;
  const wasDead = player.dead;
  player.downed = false;
  player.dead = false;
  player.hp = 65;
  player.bleedT = player.maxBleedT;
  player.beingRevivedProg = 0;
  player.beingRevivedBy = '';
  player.beingRevivedTimer = 0;
  document.body.classList.remove('spectating');
  document.getElementById('downedVignette')?.classList.add('hidden');
  document.getElementById('downedBanner')?.classList.add('hidden');
  document.getElementById('spectatorBanner')?.classList.add('hidden');
  if (player.char3d) {
    clearSwatRagdoll(player.char3d);
    setCharacterFirstPersonBody(player.char3d, viewMode === '1p');
    if (wasDead) {
      let rx = 0, rz = 8;
      for (const rp of remotePlayers.values()) {
        if (!rp.dead) { rx = rp.x + 1.4; rz = rp.z; break; }
      }
      try { physics.playerBody.setNextKinematicTranslation({ x: rx, y: 1.05, z: rz }); } catch {}
    }
  }
  if (player.fpRig) player.fpRig.visible = (viewMode === '1p');
  if (player.fpArms) player.fpArms.visible = (viewMode === '1p');
  playMechSfx(520, 880, 0.12, 0.24);
  showToast(`❤️ ¡${rescuerName} te ha revivido!`);
  updateHud();
}

function applyLocalPlayerDamage(dmg, shake = 0.26, msg = null) {
  if (state !== 'playing' || player.dead || player.squadWipeT > 0) return;
  camShake = Math.min(0.85, camShake + shake);
  if (msg) showToast(msg);

  if (player.downed) {
    player.bleedT = Math.max(0, player.bleedT - Math.max(2.2, dmg * 0.22));
    if (player.bleedT <= 0) {
      enterDeadState();
    }
    updateHud();
    return;
  }

  player.hp -= dmg;
  if (player.hp <= 0) {
    enterDownedState();
  } else {
    updateHud();
  }
}

function triggerExploderBlast(x, y, z, broadcast = false) {
  const pos = new THREE.Vector3(x, Math.max(0.6, y), z);
  spawnRealisticExplosion(pos);
  spawnImpactFx(pos, true, 24);
  spawnDeathBloodPool(x, z, 2.35);
  physics.applyRadialExplosion(x, pos.y, z, 8.5, 42);

  const pPos = physics.playerBody.translation();
  const dMe = Math.hypot(pPos.x - x, pPos.z - z);
  if (dMe < 5.6) {
    applyLocalPlayerDamage(Math.round(38 * (1 - dMe / 6.2)), 0.55, '💥 ¡Un Volátil explotó cerca de ti!');
  }

  if (!mp.active || mp.isHost) {
    for (let i = zombies.length - 1; i >= 0; i--) {
      const oz = zombies[i];
      const dz = Math.hypot(oz.x - x, oz.z - z);
      if (dz < 5.2 && dz > 0.1) {
        const dir = new THREE.Vector3(oz.x - x, 0.3, oz.z - z).normalize();
        oz.vx += dir.x * 14; oz.vz += dir.z * 14;
        oz.hp -= 120 * (1 - dz / 5.5);
        if (oz.hp <= 0) killZombie(i, dir, 14, false, null, false);
      }
    }
    if (mp.active && mp.isHost && broadcast) {
      broadcastZombieFx({ kind: 'explode', x, y: pos.y, z });
    }
  }
}

function awardLocalZombieKill(variant) {
  player.kills++;
  const naesEarned = Math.round(getZombieRewardNaes(variant) * DIFFICULTIES[selectedDiff].coins);
  player.coins += naesEarned;
  profile.naes = player.coins;
  profile.bajas_totales++;
  if (variant === 'brute') profile.jefes_derrotados++;
  checkAndUnlockAchievements((ach) => {
    player.coins = profile.naes;
    showToast(`🏆 Logro: ${ach.name} (+${ach.reward} Naes)`);
  });
  saveCloudProfile(false);
  updateHud();
}

function killZombie(idx, hitDir, kb, headshot = false, killerId = 'LOCAL', fromNet = false) {
  const z = zombies[idx];
  if (!z) return;
  zombies.splice(idx, 1);

  const dirVec = hitDir && typeof hitDir.x === 'number' ? hitDir : new THREE.Vector3(0, 0.2, 1);
  spawnImpactFx(new THREE.Vector3(z.x, z.crawling ? 0.35 : 1.15, z.z), true, headshot ? 26 : 18);
  spawnBloodTrailMark(z.x, z.z, 'drop', z.isBrute ? 1.25 : 0.98);
  for (let kbI = 0; kbI < 3; kbI++) {
    spawnBloodTrailMark(
      z.x + dirVec.x * (0.4 + kbI * 0.45) + (Math.random() - 0.5) * 0.45,
      z.z + dirVec.z * (0.4 + kbI * 0.45) + (Math.random() - 0.5) * 0.45,
      'drop', 0.58 + Math.random() * 0.34
    );
  }
  const rag = physics.spawnArticulatedRagdoll(z.mesh, worldGroup, {
    x: dirVec.x * kb * 4.5,
    y: 2.2 + Math.min(4.5, kb * 0.16),
    z: dirVec.z * kb * 4.5
  }, headshot);
  if (rag) rag.poolSize = z.isBrute ? 2.35 : 1.85;

  if (z.isToxic) {
    spawnAcidPool(z.x, z.z, 2.5, 9.0);
  } else if (z.isExploder && !headshot && !fromNet) {
    triggerExploderBlast(z.x, z.y + 0.9, z.z, true);
  }

  const myId = mp.sessionId;
  const resolvedKiller = (killerId === 'LOCAL' || killerId === getMyAccountId()) ? myId : killerId;

  if (!fromNet && mp.active && mp.isHost) {
    broadcastZombieKill({
      zid: z.id,
      dir: [dirVec.x, dirVec.y, dirVec.z],
      kb,
      hs: !!headshot,
      killerId: resolvedKiller,
      variant: z.variant,
      x: z.x,
      z: z.z
    });
  }

  if (resolvedKiller === myId) {
    awardLocalZombieKill(z.variant);
  } else {
    updateHud();
  }
}

const _scorchCanvas = document.createElement('canvas');
_scorchCanvas.width = _scorchCanvas.height = 128;
{
  const sc = _scorchCanvas.getContext('2d');
  const g = sc.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(10,8,6,0.92)');
  g.addColorStop(0.55, 'rgba(22,16,12,0.65)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  sc.fillStyle = g; sc.fillRect(0, 0, 128, 128);
}
const _scorchMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(_scorchCanvas), transparent: true, depthWrite: false });

// ===== SISTEMA DE RASTRO DE SANGRE (HERIDOS) Y CHARCOS EXPANSIVOS (AL MORIR) — 0 CAÍDA DE FPS =====
const _bloodPlaneGeo = new THREE.PlaneGeometry(1, 1);
let bloodDrops = [];  // ring-buffer de gotas/arrastres
let bloodPools = [];  // charcos expansivos debajo de cadáveres
let _bloodLayerSeq = 0;

function getBloodCaps() {
  if (prefs.gfx === 'basic') return { drops: 55, pools: 12 };
  if (prefs.gfx === 'med')   return { drops: 110, pools: 22 };
  return { drops: 165, pools: 32 };
}

function spawnBloodTrailMark(x, z, kind = 'drop', scale = 0.42, rotY = null) {
  const bank = getBloodDecalBank();
  const caps = getBloodCaps();
  const mats = kind === 'smear' ? bank.smears : bank.drops;
  const mat = mats[Math.floor(Math.random() * mats.length)];

  let mesh;
  if (bloodDrops.length >= caps.drops) {
    mesh = bloodDrops.shift();
    mesh.material = mat;
  } else {
    mesh = new THREE.Mesh(_bloodPlaneGeo, mat);
    mesh.rotation.x = -Math.PI * 0.5;
    worldGroup.add(mesh);
  }
  _bloodLayerSeq = (_bloodLayerSeq + 1) % 30;
  mesh.position.set(x, 0.038 + _bloodLayerSeq * 0.0004, z);
  mesh.rotation.z = rotY !== null ? rotY : (Math.random() * Math.PI * 2);
  if (kind === 'smear') {
    mesh.scale.set(scale * (1.25 + Math.random() * 0.45), scale * (0.58 + Math.random() * 0.25), 1);
  } else {
    mesh.scale.set(scale * (0.82 + Math.random() * 0.42), scale * (0.82 + Math.random() * 0.42), 1);
  }
  bloodDrops.push(mesh);
}

function spawnDeathBloodPool(x, z, targetSize = 1.35) {
  const bank = getBloodDecalBank();
  const caps = getBloodCaps();
  const mat = bank.pools[Math.floor(Math.random() * bank.pools.length)];

  let entry;
  if (bloodPools.length >= caps.pools) {
    entry = bloodPools.shift();
    entry.mesh.material = mat;
  } else {
    const mesh = new THREE.Mesh(_bloodPlaneGeo, mat);
    mesh.rotation.x = -Math.PI * 0.5;
    worldGroup.add(mesh);
    entry = { mesh, t: 0, dur: 2.2, s0: 0.24, s1: targetSize };
  }
  _bloodLayerSeq = (_bloodLayerSeq + 1) % 30;
  entry.mesh.position.set(x, 0.041 + _bloodLayerSeq * 0.0004, z);
  entry.mesh.rotation.z = Math.random() * Math.PI * 2;
  entry.t = 0;
  entry.dur = 1.9 + Math.random() * 0.8;
  entry.s0 = 0.22;
  entry.s1 = targetSize * (0.88 + Math.random() * 0.28);
  entry.mesh.scale.set(entry.s0, entry.s0, 1);
  bloodPools.push(entry);
}


const _expCoreGeo   = new THREE.SphereGeometry(0.9, 10, 8);
const _expFireGeo   = new THREE.DodecahedronGeometry(0.85, 0);
const _expRingGeo   = new THREE.RingGeometry(0.6, 1.05, 20);
const _expSmokeGeo  = new THREE.DodecahedronGeometry(0.75, 0);
const _expDebrisGeo = new THREE.BoxGeometry(0.11, 0.06, 0.14);
const _expDebrisMat = new THREE.MeshStandardMaterial({ color: '#26211e', roughness: 0.8 });
const _scorchGeo    = new THREE.PlaneGeometry(5.6, 5.6);

function spawnRealisticExplosion(p) {
  playExplosionSfx();

  const playerP = physics.playerBody?.translation();
  if (playerP) {
    const dPlayer = Math.hypot(playerP.x - p.x, playerP.z - p.z);
    if (dPlayer < 26) camShake = Math.min(1.0, camShake + (1 - dPlayer / 26) * 0.85);
  }

  // 1) Marca de quemadura en el piso (geometría compartida)
  const scorch = new THREE.Mesh(_scorchGeo, _scorchMat);
  scorch.rotation.x = -Math.PI * 0.5;
  scorch.position.set(p.x, 0.045, p.z);
  worldGroup.add(scorch);

  expLightT = 0.40;

  // Limitar FX simultáneos para mantener FPS estables incluso en reacciones en cadena
  const isLow = prefs.gfx === 'basic';
  while (explosionFX.length > 14) {
    const old = explosionFX.shift();
    if (old?.obj) { worldGroup.remove(old.obj); old.obj.material?.dispose?.(); }
  }

  // 3) Núcleo incandescente + bolas de fuego
  const core = new THREE.Mesh(
    _expCoreGeo,
    new THREE.MeshBasicMaterial({ color: '#fff8d6', transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  core.position.set(p.x, p.y + 0.5, p.z);
  worldGroup.add(core);
  explosionFX.push({ kind: 'fire', obj: core, t: 0, dur: 0.28, s0: 0.6, s1: 3.5, vy: 1.8 });

  const fireN = isLow ? 2 : 4;
  for (let i = 0; i < fireN; i++) {
    const fb = new THREE.Mesh(
      _expFireGeo,
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#ff6a00' : '#ffae2b', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    fb.position.set(p.x + (Math.random() - 0.5) * 1.2, p.y + 0.4 + Math.random() * 0.6, p.z + (Math.random() - 0.5) * 1.2);
    worldGroup.add(fb);
    explosionFX.push({ kind: 'fire', obj: fb, t: 0, dur: 0.40 + Math.random() * 0.20, s0: 0.5, s1: 2.5 + Math.random() * 1.2, vy: 2.5 + Math.random() * 2.0 });
  }

  // 4) Anillo de onda expansiva
  const ring = new THREE.Mesh(
    _expRingGeo,
    new THREE.MeshBasicMaterial({ color: '#fed7aa', transparent: true, opacity: 0.75, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ring.rotation.x = -Math.PI * 0.5;
  ring.position.set(p.x, 0.12, p.z);
  worldGroup.add(ring);
  explosionFX.push({ kind: 'ring', obj: ring, t: 0, dur: 0.34, s0: 0.8, s1: 11.0 });

  // 5) Nubes de humo oscuro (MeshBasicMaterial ahorra lighting PBR por píxel en humo!)
  const smokeN = isLow ? 3 : 6;
  for (let i = 0; i < smokeN; i++) {
    const sm = new THREE.Mesh(
      _expSmokeGeo,
      new THREE.MeshBasicMaterial({ color: i < 2 ? '#3b332d' : '#242221', transparent: true, opacity: 0.74, depthWrite: false })
    );
    sm.position.set(p.x + (Math.random() - 0.5) * 2.0, p.y + 0.5 + Math.random() * 1.0, p.z + (Math.random() - 0.5) * 2.0);
    worldGroup.add(sm);
    explosionFX.push({
      kind: 'smoke', obj: sm, t: 0, dur: 1.45 + Math.random() * 0.7,
      s0: 0.7, s1: 3.2 + Math.random() * 1.4,
      vx: (Math.random() - 0.5) * 1.6, vy: 2.1 + Math.random() * 2.1, vz: (Math.random() - 0.5) * 1.6
    });
  }

  // 6) Brasas y escombros volando (tope máximo de partículas para 0 lag!)
  const partN = isLow ? 10 : 18;
  for (let i = 0; i < partN; i++) {
    if (fxParticles.length >= 42) break;
    const isDebris = i < Math.floor(partN * 0.35);
    const m = new THREE.Mesh(isDebris ? _expDebrisGeo : _sparkGeo, isDebris ? _expDebrisMat : _sparkMat);
    if (!isDebris) m.scale.setScalar(0.9 + Math.random() * 1.1);
    m.position.set(p.x, p.y + 0.6, p.z);
    worldGroup.add(m);
    const ang = Math.random() * Math.PI * 2;
    const spd = 6 + Math.random() * 13;
    fxParticles.push({
      mesh: m,
      vx: Math.cos(ang) * spd,
      vy: 4.5 + Math.random() * 9.5,
      vz: Math.sin(ang) * spd,
      life: isDebris ? (0.7 + Math.random() * 0.5) : (0.32 + Math.random() * 0.40),
      bounce: isDebris
    });
  }
}

function explodeBarrel(b) {
  if (!b || b.exploded) return;
  b.exploded = true;
  const p = b.mesh.position.clone();

  if (b.phys) {
    physics.removeDynamicBody(b.phys, worldGroup);
    b.phys = null;
  } else if (b.mesh && b.mesh.parent) {
    b.mesh.parent.remove(b.mesh);
  }

  spawnRealisticExplosion(p);
  renderer.shadowMap.needsUpdate = true;

  // Onda expansiva física sobre objetos dinámicos y cadáveres ragdoll
  physics.applyRadialExplosion(p.x, p.y, p.z, 13.5, 320);

  // Interacción realista con ZOMBIES en 3 zonas de distancia (desmembramiento cercano, vuelo físico medio, derribo/metralla lejano!)
  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    const dx = z.x - p.x, dz = z.z - p.z;
    const dist = Math.hypot(dx, dz) || 0.01;
    const dir = new THREE.Vector3(dx / dist, 0.42, dz / dist).normalize();

    if (dist < 4.8) {
      // Zona letal directa: desmembramiento violento (1 a 3 extremidades arrancadas volando aparte!) + ragdoll lanzado!
      const blastLimbs = ['armL_u', 'armR_u', 'legL_l', 'legR_l', 'handL', 'footR', 'head'];
      const sevCount = 1 + Math.floor(Math.random() * 3);
      for (let k = 0; k < sevCount; k++) {
        const lk = blastLimbs[Math.floor(Math.random() * blastLimbs.length)];
        severZombieLimb(z, lk, dir, 36);
      }
      spawnImpactFx(new THREE.Vector3(z.x, 1.0, z.z), true, 14);
      killZombie(i, dir, 42, true);
    } else if (dist < 9.5) {
      // Zona media: daño fatal al pecho por onda expansiva + desmembramiento probable + vuelo ragdoll realista!
      if (Math.random() < 0.65) {
        const lk = ['legL_l', 'legR_l', 'armL_l', 'armR_l', 'footL', 'handR'][Math.floor(Math.random() * 6)];
        severZombieLimb(z, lk, dir, 26);
      }
      z.hp -= 240 * (1 - (dist - 4.8) / 5.5);
      if (z.hp <= 0) {
        killZombie(i, dir, 34, false);
      } else {
        z.vx += dir.x * 24; z.vz += dir.z * 24; z.vy = 4.2;
        if (z.mesh.userData?.flinch) z.mesh.userData.flinch.torso = 1.5;
      }
    } else if (dist < 15.0) {
      // Zona exterior: onda de choque y metralla (sacude y puede volar un pie o mano, pero sobrevive!)
      const push = (1 - (dist - 9.5) / 5.5) * 18;
      z.vx += dir.x * push;
      z.vz += dir.z * push;
      z.vy = Math.max(z.vy || 0, 2.2);
      if (z.mesh.userData?.flinch) {
        z.mesh.userData.flinch.torso = 1.25;
        z.mesh.userData.flinch.head = 0.9;
      }
      if (Math.random() < 0.35) {
        const shrapLimb = ['footL', 'footR', 'handL', 'handR'][Math.floor(Math.random() * 4)];
        severZombieLimb(z, shrapLimb, dir, 14);
      }
    }
  }

  // Reacción en cadena con otros tanques de gasolina cercanos
  for (const other of barrels) {
    if (other && other.kind === 'barrel' && !other.exploded && other.mesh) {
      if (other.mesh.position.distanceTo(p) < 8.5) {
        setTimeout(() => explodeBarrel(other), 150);
      }
    }
  }
}

// ===== BALÍSTICA REALISTA DE ALTA VISIBILIDAD (TRAZADORA DORADA + ESTELA DE HUMO + CHISPAS + DESTELLO DE IMPACTO) =====
const _bulletCoreGeo = new THREE.CylinderGeometry(0.017, 0.008, 2.8, 6);
_bulletCoreGeo.rotateX(Math.PI * 0.5);
const _bulletGlowGeo = new THREE.CylinderGeometry(0.044, 0.016, 3.0, 6);
_bulletGlowGeo.rotateX(Math.PI * 0.5);
const _bulletCoreMat = new THREE.MeshBasicMaterial({
  color: '#fffbeb', transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false
});
const _bulletGlowMat = new THREE.MeshBasicMaterial({
  color: '#ff9e2c', transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false
});
const _sparkGeo = new THREE.SphereGeometry(0.036, 5, 5);
const _sparkMat = new THREE.MeshBasicMaterial({ color: '#ffbe3b', blending: THREE.AdditiveBlending, depthWrite: false });
const _bloodMat = new THREE.MeshStandardMaterial({ color: '#4d0606', roughness: 0.25, metalness: 0.12 });
const _smokePuffGeo = new THREE.DodecahedronGeometry(0.08, 0);

let shotTrails = [];

function addBallisticTracer(startPos, endPos) {
  const dist = startPos.distanceTo(endPos);
  if (dist < 0.5) return;
  const dir = new THREE.Vector3().subVectors(endPos, startPos).normalize();

  // 1) Proyectil trazador luminoso de doble capa (núcleo blanco-dorado + halo naranja cálido)
  const bolt = new THREE.Group();
  bolt.add(new THREE.Mesh(_bulletCoreGeo, _bulletCoreMat), new THREE.Mesh(_bulletGlowGeo, _bulletGlowMat));
  bolt.position.copy(startPos).addScaledVector(dir, Math.min(1.3, dist * 0.35));
  bolt.lookAt(endPos);
  worldGroup.add(bolt);
  tracers.push({ mesh: bolt, dir, remaining: Math.max(0.2, dist - 1.2), speed: 112 });

  // 2) Estela sutil de vapor/aire balístico que se desvanece en 0.13s (hace cada disparo 100% legible a plena luz!)
  const trailGeo = new THREE.BufferGeometry().setFromPoints([
    startPos.clone().addScaledVector(dir, 0.25),
    endPos.clone()
  ]);
  const trailMat = new THREE.LineBasicMaterial({ color: '#ffefc2', transparent: true, opacity: 0.52, depthWrite: false });
  const trailLine = new THREE.Line(trailGeo, trailMat);
  worldGroup.add(trailLine);
  shotTrails.push({ line: trailLine, mat: trailMat, life: 0.13, maxLife: 0.13 });
}

function spawnMuzzleSmoke(pos) {
  if (prefs.gfx === 'basic') return;
  const mat = new THREE.MeshBasicMaterial({ color: '#e5e7eb', transparent: true, opacity: 0.32, depthWrite: false });
  const m = new THREE.Mesh(_smokePuffGeo, mat);
  m.position.copy(pos);
  worldGroup.add(m);
  explosionFX.push({ kind: 'smoke', obj: m, t: 0, dur: 0.26, s0: 0.6, s1: 2.6, vx: (Math.random() - 0.5) * 0.4, vy: 0.9, vz: (Math.random() - 0.5) * 0.4 });
}

function spawnImpactFx(pos, isBlood = false, count = 7) {
  const mat = isBlood ? _bloodMat : _sparkMat;
  if (!isBlood) {
    // Breve destello brillante al chocar la bala contra metal/pared
    const hitFlash = new THREE.Mesh(
      _sparkGeo,
      new THREE.MeshBasicMaterial({ color: '#ffe49e', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    hitFlash.position.copy(pos);
    worldGroup.add(hitFlash);
    explosionFX.push({ kind: 'fire', obj: hitFlash, t: 0, dur: 0.09, s0: 0.6, s1: 2.0, vy: 0.1 });
  }
  const n = prefs.gfx === 'basic' ? Math.max(4, Math.floor(count * 0.6)) : count;
  for (let i = 0; i < n; i++) {
    if (fxParticles.length >= 76) {
      const oldP = fxParticles.shift();
      if (oldP?.mesh) worldGroup.remove(oldP.mesh);
    }
    const m = new THREE.Mesh(_sparkGeo, mat);
    if (isBlood) { m.scale.set(0.85 + Math.random() * 1.15, 0.55 + Math.random() * 0.95, 0.95 + Math.random() * 1.25); }
    else { m.scale.setScalar(0.65 + Math.random() * 0.85); }
    m.position.copy(pos);
    worldGroup.add(m);
    fxParticles.push({
      mesh: m,
      vx: (Math.random() - 0.5) * (isBlood ? 6.8 : 7.5),
      vy: (isBlood ? 2.1 : 2.5) + Math.random() * (isBlood ? 5.2 : 4.2),
      vz: (Math.random() - 0.5) * (isBlood ? 6.8 : 7.5),
      life: isBlood ? (0.48 + Math.random() * 0.30) : (0.16 + Math.random() * 0.14)
    });
  }
}

const _brassGeo = new THREE.CylinderGeometry(0.0055, 0.006, 0.026, 6);
const _brassMat = new THREE.MeshStandardMaterial({ color: '#e2b857', metalness: 0.9, roughness: 0.22 });
const _shotShellGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.044, 6);
const _shotShellMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.45 });

function ejectShellCasing(isShotgun = false) {
  if (!player.fpRig?.userData?.ejectNode || viewMode !== '1p') return;
  player.fpRig.updateMatrixWorld(true);
  const pos = new THREE.Vector3();
  player.fpRig.userData.ejectNode.getWorldPosition(pos);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camPersp.quaternion);
  const up    = new THREE.Vector3(0, 1, 0).applyQuaternion(camPersp.quaternion);
  const m = new THREE.Mesh(isShotgun ? _shotShellGeo : _brassGeo, isShotgun ? _shotShellMat : _brassMat);
  m.position.copy(pos);
  m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  worldGroup.add(m);
  const spd = 2.0 + Math.random() * 1.4;
  fxParticles.push({
    mesh: m,
    vx: right.x * spd + (Math.random() - 0.5) * 0.4,
    vy: up.y * (1.6 + Math.random() * 0.9) + 1.1,
    vz: right.z * spd + (Math.random() - 0.5) * 0.4,
    life: 1.4,
    bounce: true
  });
}

// Mapa jerárquico de extremidades: cortar un hueso superior también se lleva sus partes hijas!
const LIMB_CHILDREN = {
  armL_u: ['armL_u', 'armL_l', 'handL'],
  armL_l: ['armL_l', 'handL'],
  handL:  ['handL'],
  armR_u: ['armR_u', 'armR_l', 'handR'],
  armR_l: ['armR_l', 'handR'],
  handR:  ['handR'],
  legL_u: ['legL_u', 'legL_l', 'footL'],
  legL_l: ['legL_l', 'footL'],
  footL:  ['footL'],
  legR_u: ['legR_u', 'legR_l', 'footR'],
  legR_l: ['legR_l', 'footR'],
  footR:  ['footR'],
  head:   ['head']
};

function limbFlinchGroup(k) {
  if (k === 'head' || k === 'torso') return k;
  if (k.startsWith('armL') || k === 'handL') return 'armL';
  if (k.startsWith('armR') || k === 'handR') return 'armR';
  if (k.startsWith('legL') || k === 'footL') return 'legL';
  if (k.startsWith('legR') || k === 'footR') return 'legR';
  return 'torso';
}

const _limbWp = new THREE.Vector3();
const _limbTo = new THREE.Vector3();
const _limbCl = new THREE.Vector3();

function raycastZombieLimbs(origin, dir, maxDist) {
  let best = null;
  let bestDist = maxDist;

  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    const ud = z.mesh.userData;
    const s = ud.scale || 1.0;

    // Descarte rápido en 3D REAL
    const dx = z.x - origin.x;
    const dy = (z.y + (z.crawling ? 0.35 : 0.95) * s) - origin.y;
    const dz = z.z - origin.z;
    const proj3 = dx * dir.x + dy * dir.y + dz * dir.z;
    if (proj3 < -1.2 || proj3 > bestDist + 1.5) continue;
    const rx = dx - dir.x * proj3, ry = dy - dir.y * proj3, rz = dz - dir.z * proj3;
    if (rx * rx + ry * ry + rz * rz > 2.65) continue;

    z.mesh.updateMatrixWorld(true);
    // Evaluamos primero cabeza y pecho/abdomen; si un disparo atraviesa el pecho y apenas roza un brazo al frente,
    // cuenta como impacto en pecho (evita que los brazos bloqueen el daño vital al disparar de frente!)
    const checks = [
      { key: 'head',   node: ud.headPart,       r: 0.21 * s,  vital: true },
      { key: 'torso',  node: ud.torsoPart,      r: 0.30 * s,  vital: true },
      { key: 'torso',  node: ud.hips,           r: 0.24 * s,  vital: true },
      { key: 'handL',  node: ud.armL.handPart,  r: 0.115 * s, vital: false },
      { key: 'armL_l', node: ud.armL.lowerPart, r: 0.125 * s, vital: false },
      { key: 'armL_u', node: ud.armL.upperPart, r: 0.135 * s, vital: false },
      { key: 'handR',  node: ud.armR.handPart,  r: 0.115 * s, vital: false },
      { key: 'armR_l', node: ud.armR.lowerPart, r: 0.125 * s, vital: false },
      { key: 'armR_u', node: ud.armR.upperPart, r: 0.135 * s, vital: false },
      { key: 'footL',  node: ud.legL.footPart,  r: 0.145 * s, vital: false },
      { key: 'legL_l', node: ud.legL.lowerPart, r: 0.155 * s, vital: false },
      { key: 'legL_u', node: ud.legL.upperPart, r: 0.170 * s, vital: false },
      { key: 'footR',  node: ud.legR.footPart,  r: 0.145 * s, vital: false },
      { key: 'legR_l', node: ud.legR.lowerPart, r: 0.155 * s, vital: false },
      { key: 'legR_u', node: ud.legR.upperPart, r: 0.170 * s, vital: false }
    ];

    let zBest = null;
    for (const c of checks) {
      if (ud.severedParts.has(c.key) || !c.node || !c.node.visible) continue;
      c.node.getWorldPosition(_limbWp);
      _limbTo.subVectors(_limbWp, origin);
      const t = _limbTo.dot(dir);
      if (t < 0 || t > bestDist) continue;
      _limbCl.copy(origin).addScaledVector(dir, t);
      if (_limbCl.distanceToSquared(_limbWp) <= c.r * c.r) {
        // Si ya pegamos en cabeza/pecho de este zombie, no dejar que un brazo cercano robe el impacto vital!
        if (zBest && zBest.vital && !c.vital && Math.abs(t - zBest.dist) < 0.35) continue;
        if (!zBest || t < zBest.dist || (c.vital && !zBest.vital && Math.abs(t - zBest.dist) < 0.35)) {
          zBest = { idx: i, limb: c.key, dist: t, vital: c.vital, point: _limbCl.clone() };
        }
      }
    }
    if (zBest && zBest.dist < bestDist) {
      bestDist = zBest.dist;
      best = zBest;
    }
  }
  return best;
}

function severZombieLimb(z, limbKey, hitDir, kb, fromNet = false) {
  const ud = z.mesh.userData;
  if (!ud || ud.severedParts.has(limbKey)) return;

  // Marcar esta extremidad y todas sus sub-partes hijas como cercenadas
  const chain = LIMB_CHILDREN[limbKey] || [limbKey];
  for (const ck of chain) ud.severedParts.add(ck);

  // Mostrar el muñón sangrante exacto de ESTA articulación (muñeca, codo, hombro, tobillo, rodilla, cadera o cuello)
  if (ud.stumps?.[limbKey]) ud.stumps[limbKey].visible = true;

  const s = ud.scale || 1.0;
  const imp = {
    x: hitDir.x * (5 + kb * 0.45) + (Math.random() - 0.5) * 3.2,
    y: 3.4 + Math.random() * 2.6,
    z: hitDir.z * (5 + kb * 0.45) + (Math.random() - 0.5) * 3.2
  };

  const partNodeMap = {
    head:   [ud.headPart,       0.06 * s, 0.11 * s, 3.5],
    armL_u: [ud.armL.upperPart, 0.22 * s, 0.056 * s, 4.5],
    armL_l: [ud.armL.lowerPart, 0.14 * s, 0.046 * s, 3.0],
    handL:  [ud.armL.handPart,  0.04 * s, 0.036 * s, 1.5],
    armR_u: [ud.armR.upperPart, 0.22 * s, 0.056 * s, 4.5],
    armR_l: [ud.armR.lowerPart, 0.14 * s, 0.046 * s, 3.0],
    handR:  [ud.armR.handPart,  0.04 * s, 0.036 * s, 1.5],
    legL_u: [ud.legL.upperPart, 0.28 * s, 0.072 * s, 6.5],
    legL_l: [ud.legL.lowerPart, 0.18 * s, 0.060 * s, 4.5],
    footL:  [ud.legL.footPart,  0.05 * s, 0.055 * s, 2.2],
    legR_u: [ud.legR.upperPart, 0.28 * s, 0.072 * s, 6.5],
    legR_l: [ud.legR.lowerPart, 0.18 * s, 0.060 * s, 4.5],
    footR:  [ud.legR.footPart,  0.05 * s, 0.055 * s, 2.2]
  };

  const info = partNodeMap[limbKey];
  if (info && info[0]) {
    const wp = new THREE.Vector3();
    info[0].getWorldPosition(wp);
    spawnImpactFx(wp, true, limbKey === 'head' ? 28 : 22);
    spawnDeathBloodPool(z.x + (Math.random() - 0.5) * 0.30, z.z + (Math.random() - 0.5) * 0.30, limbKey === 'head' ? 1.55 : 1.05);
    for (let sb = 0; sb < 4; sb++) {
      const ang = Math.random() * Math.PI * 2, d = 0.45 + Math.random() * 0.85;
      spawnBloodTrailMark(z.x + Math.cos(ang) * d, z.z + Math.sin(ang) * d, 'drop', 0.58 + Math.random() * 0.35);
    }
    z.bleedTimer = Math.max(z.bleedTimer || 0, 32.0); // Sangrado arterial abundante tras desmembramiento!
    physics.spawnSeveredLimb(info[0], worldGroup, imp, info[1], info[2], info[3]);
  }

  if (!fromNet && mp.active && mp.isHost) {
    broadcastZombieSever({ zid: z.id, limb: limbKey, dir: [hitDir.x, hitDir.y, hitDir.z], kb });
  }
  // Perder CUALQUIER parte de pierna (muslo, rodilla/pantorrilla o pie) tumba al zombie a arrastrarse!
  if (limbKey.startsWith('leg') || limbKey.startsWith('foot')) {
    z.crawling = true;
    z.spd = Math.min(z.spd, 1.75);
  }
  // Si perdió ambas manos/brazos, su ataque de mordida hace menos daño pero sigue vivo hasta dispararle al pecho o cabeza!
  const noLeftHand  = ud.severedParts.has('handL');
  const noRightHand = ud.severedParts.has('handR');
  if (noLeftHand && noRightHand) {
    z.dmg = Math.max(4, z.dmg * 0.6);
    if (z.crawling) z.spd = Math.min(z.spd, 0.75);
  }
}

function damageZombieLimb(idx, limbKey, rawDmg, hitDir, kb, hitPoint, killerId = 'LOCAL') {
  const z = zombies[idx];
  if (!z) return;
  const ud = z.mesh.userData;

  // Sacudón físico inmediato en la extremidad golpeada + salpicadura de sangre
  const fg = limbFlinchGroup(limbKey);
  if (ud?.flinch && fg in ud.flinch) {
    ud.flinch[fg] = Math.min(1.6, ud.flinch[fg] + 1.15);
  }
  if (fg !== 'torso' && ud?.flinch) ud.flinch.torso = Math.min(1.0, ud.flinch.torso + 0.32);
  spawnImpactFx(hitPoint, true, limbKey === 'head' ? 16 : 11);
  // El zombie herido deja abundante rastro de sangre + salpicaduras direccionales tras el impacto!
  z.bleedTimer = Math.max(z.bleedTimer || 0, limbKey === 'torso' || limbKey === 'head' ? 14.0 : 11.0);
  spawnBloodTrailMark(z.x + (Math.random() - 0.5) * 0.40, z.z + (Math.random() - 0.5) * 0.40, 'drop', limbKey === 'head' ? 0.84 : 0.62);
  spawnBloodTrailMark(z.x + hitDir.x * (0.55 + Math.random() * 0.65), z.z + hitDir.z * (0.55 + Math.random() * 0.65), 'drop', 0.56 + Math.random() * 0.30);

  const isLegLike = limbKey.startsWith('leg') || limbKey.startsWith('foot');
  z.vx += hitDir.x * kb * (isLegLike ? 1.25 : 0.85);
  z.vz += hitDir.z * kb * (isLegLike ? 1.25 : 0.85);

  // REGLA VITAL ESTRICTA:
  // SOLO el daño al PECHO (torso) o a la CABEZA (head) reduce z.hp y puede matar al zombie!
  // Disparar a manos, antebrazos, brazos, pies, rodillas o piernas NO baja z.hp (solo las daña y desprende!)
  if (limbKey === 'head') {
    z.hp -= rawDmg * 2.3;
    if (z.limbHp && !ud.severedParts.has('head')) {
      z.limbHp.head -= rawDmg;
      if (z.limbHp.head <= 0) {
        severZombieLimb(z, 'head', hitDir, kb);
        z.hp = 0; // Decapitación = muerte instantánea!
      }
    }
  } else if (limbKey === 'torso') {
    z.hp -= rawDmg;
  } else {
    // Extremidad: NO afecta z.hp -> solo daña y destruye/desprende esa pieza específica!
    if (z.limbHp && limbKey in z.limbHp && !ud.severedParts.has(limbKey)) {
      z.limbHp[limbKey] -= rawDmg;
      if (z.limbHp[limbKey] <= 0) {
        severZombieLimb(z, limbKey, hitDir, kb);
      }
    }
  }

  if (z.hp <= 0) {
    killZombie(idx, hitDir, kb, limbKey === 'head', killerId, false);
  }
}

function toggleCrouch(forceState = null) {
  player.crouched = forceState !== null ? !!forceState : !player.crouched;
  if (player.crouched && (player.autoRunLocked || player.sprintToggle)) { player.autoRunLocked = false; player.sprintToggle = false; syncSprintBtnUI(); }
  document.getElementById('tCrouch')?.classList.toggle('active', player.crouched);
}

function syncSprintBtnUI() {
  const b = document.getElementById('tSprint');
  if (!b) return;
  b.classList.toggle('active', player.sprintToggle || player.sprinting || player.autoRunLocked);
  b.classList.toggle('locked-run', player.autoRunLocked);
}
function toggleSprint(forceState = null) {
  if (player.autoRunLocked && forceState === null) {
    player.autoRunLocked = false;
    player.sprintToggle = false;
  } else {
    player.sprintToggle = forceState !== null ? !!forceState : !player.sprintToggle;
    if (!player.sprintToggle) player.autoRunLocked = false;
  }
  if (player.sprintToggle && player.crouched) toggleCrouch(false);
  syncSprintBtnUI();
}

function toggleFrontView3P(forceState = null) {
  if (viewMode !== '3p') {
    player.frontView3P = false;
  } else {
    player.frontView3P = forceState !== null ? !!forceState : !player.frontView3P;
    if (player.frontView3P) player.frontOrbitYaw = 0;
  }
  const fHud = document.getElementById('frontCamBtn');
  const fTouch = document.getElementById('tFrontCam');
  if (fHud) fHud.style.background = player.frontView3P ? 'rgba(124,58,237,0.65)' : '';
  if (fTouch) fTouch.classList.toggle('active', player.frontView3P);
}

function doShove() {
  const p = physics.playerBody.translation();
  for (const z of zombies) {
    const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz);
    if (d < 3.8) { z.vx += (dx / (d || 1)) * 18; z.vz += (dz / (d || 1)) * 18; }
  }
}

function fireWeapon() {
  if (player.dead || player.squadWipeT > 0) return;
  if (player.downed && WEAPON_DB[player.slots[player.activeSlot]?.id]?.slot !== 2) { player.activeSlot = 1; equipActiveWeapon(); }
  if (player.reviveHeld) { player.reviveHeld = false; player.reviveProg = 0; }
  const cur = player.slots[player.activeSlot];
  if (!cur || player.fireCd > 0 || player.boltCycle > 0) return;
  const spec = WEAPON_DB[cur.id];
  // En escopeta uno-a-uno: si disparas con al menos 1 cartucho cargado, interrumpe la recarga al instante!
  if (player.shellReload) {
    if (cur.mag > 0) { player.shellReload = null; player.reloading = 0; updateHud(); }
    else return;
  } else if (player.reloading > 0) {
    return;
  }
  if (cur.mag <= 0) { startReload(); return; }
  if (player.frontView3P) toggleFrontView3P(false);

  cur.mag--;
  player.inspectT = 0;
  player.fireCd = spec.rate;
  player.flashT = 0.045;
  if (spec.id === 'spas12') { player.pumpT = 0.36; setTimeout(() => { playShellClickSfx(true); ejectShellCasing(true); }, 150); }
  else if (spec.isBoltAction) {
    // Rifle de cerrojo (AWP): tras cada disparo debe amartillar el cerrojo para avanzar la siguiente bala!
    if (cur.mag > 0) {
      player.boltCycle = spec.boltCycleTime || 0.92;
      player.boltSfxDone = 0;
    }
  } else if (spec.id !== 'sawedoff' && spec.id !== 'magnum') {
    ejectShellCasing(spec.id === 'aa12');
  }
  player.recoil = Math.min(1, player.recoil + spec.recoil * 7);
  const crouchRecMul = 1 - player.crouchBlend * 0.28;
  player.pitch = Math.min(1.38, player.pitch + spec.recoil * (player.ads > 0.5 ? 0.24 : 0.48) * crouchRecMul);
  playShotSfx(spec);

  const pPos = physics.playerBody.translation();
  if (player.char3d) triggerCharacterMuzzleFlash(player.char3d);

  // Origen visual real de la bala = boca del cañón 1P o 3P
  const muzzleStart = new THREE.Vector3();
  if (viewMode === '1p' && player.fpRig?.userData?.muzzleNode && player.fpRig.visible) {
    player.fpRig.updateMatrixWorld(true);
    player.fpRig.userData.muzzleNode.getWorldPosition(muzzleStart);
  } else if (player.char3d) {
    getCharacterMuzzleWorldPos(player.char3d, muzzleStart);
  } else {
    muzzleStart.set(pPos.x, pPos.y + 0.45 - player.crouchBlend * 0.42, pPos.z);
  }

  // En 1P disparamos desde la cámara; en 3P calculamos primero el punto exacto bajo la mira de cámara
  // para que incluso al mirar abajo sobre tus pies la bala impacte EXACTAMENTE en tus pies!
  camPersp.updateMatrixWorld(true);
  const camOrigin = camPersp.getWorldPosition(new THREE.Vector3());
  const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camPersp.quaternion).normalize();
  let origin = camOrigin;
  let baseAimDir = camFwd;

  if (viewMode === '2d') {
    origin = new THREE.Vector3(pPos.x, pPos.y + 0.42 - player.crouchBlend * 0.35, pPos.z);
    baseAimDir = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  } else if (viewMode === '3p') {
    let aimDist = 135;
    let aimPt = camOrigin.clone().addScaledVector(camFwd, aimDist);
    const cWorld = physics.raycast(camOrigin, camFwd, aimDist);
    if (cWorld) { aimDist = cWorld.dist; aimPt.set(cWorld.point.x, cWorld.point.y, cWorld.point.z); }
    const cZ = raycastZombieLimbs(camOrigin, camFwd, aimDist);
    if (cZ) { aimDist = cZ.dist; aimPt.copy(cZ.point); }
    else {
      const cR = physics.raycastRagdolls(camOrigin, camFwd, aimDist);
      if (cR) { aimDist = cR.dist; aimPt.copy(cR.point); }
    }
    // Iniciar el rayo desde el hombro/pecho en 3ªP para que zombies pegados al cañón SIEMPRE reciban el impacto!
    origin = new THREE.Vector3(pPos.x, pPos.y + 0.42 - player.crouchBlend * 0.36, pPos.z);
    baseAimDir = aimPt.sub(origin);
    if (baseAimDir.lengthSq() < 1e-4) baseAimDir.copy(camFwd);
    else baseAimDir.normalize();
  }

  const pellets = spec.pellets || 1;
  let hitAny = false;
  const clientHitBatch = (mp.active && !mp.isHost) ? new Map() : null;

  for (let p = 0; p < pellets; p++) {
    const dir = baseAimDir.clone();
    const adsAccuracy = Math.max(0.12, 1 - player.ads * (spec.scopeType ? 0.88 : 0.65));
    const sp = spec.spread * adsAccuracy * (1 - player.crouchBlend * 0.28);
    dir.x += (Math.random() - 0.5) * sp;
    dir.y += (Math.random() - 0.5) * sp;
    dir.z += (Math.random() - 0.5) * sp;
    dir.normalize();

    let bestDist = 135;
    let endPt = origin.clone().addScaledVector(dir, bestDist);
    let hitWorldSurf = false;

    const physHit = physics.raycast(origin, dir, bestDist);
    if (physHit) {
      bestDist = physHit.dist;
      endPt.set(physHit.point.x, physHit.point.y, physHit.point.z);
      hitWorldSurf = true;
      if (physHit.entity?.kind === 'barrel') {
        physHit.entity.hp -= spec.dmg;
        if (physHit.entity.hp <= 0) explodeBarrel(physHit.entity);
      }
    }

    const zHit = raycastZombieLimbs(origin, dir, bestDist);
    if (zHit) {
      hitAny = true;
      endPt.copy(zHit.point);
      const hitZ = zombies[zHit.idx];
      if (clientHitBatch && hitZ) {
        spawnImpactFx(zHit.point, true, zHit.limb === 'head' ? 14 : 9);
        const fg = limbFlinchGroup(zHit.limb);
        if (hitZ.mesh?.userData?.flinch && fg in hitZ.mesh.userData.flinch) {
          hitZ.mesh.userData.flinch[fg] = Math.min(1.6, hitZ.mesh.userData.flinch[fg] + 1.0);
        }
        const prev = clientHitBatch.get(hitZ.id);
        if (prev) {
          prev.dmg += spec.dmg;
          if (zHit.limb === 'head' || (zHit.limb === 'torso' && prev.limb !== 'head')) prev.limb = zHit.limb;
        } else {
          clientHitBatch.set(hitZ.id, {
            zid: hitZ.id,
            limb: zHit.limb,
            dmg: spec.dmg,
            dir: [dir.x, dir.y, dir.z],
            kb: spec.kb,
            pt: [zHit.point.x, zHit.point.y, zHit.point.z],
            shooterId: mp.sessionId
          });
        }
      } else {
        damageZombieLimb(zHit.idx, zHit.limb, spec.dmg, dir, spec.kb, zHit.point, mp.sessionId);
      }
    } else {
      const cHit = physics.raycastRagdolls(origin, dir, bestDist);
      if (cHit) {
        hitAny = true;
        endPt.copy(cHit.point);
        const dism = physics.damageRagdollCorpse(cHit.rag, cHit.part, spec.dmg, dir, spec.kb);
        spawnImpactFx(cHit.point, true, dism ? 22 : 12);
        spawnBloodTrailMark(cHit.point.x + (Math.random() - 0.5) * 0.35, cHit.point.z + (Math.random() - 0.5) * 0.35, 'drop', dism ? 0.96 : 0.60);
      } else if (hitWorldSurf) {
        spawnImpactFx(endPt, false, 4);
      }
    }

    addBallisticTracer(muzzleStart, endPt);
  }
  if (clientHitBatch && clientHitBatch.size > 0) {
    for (const hitMsg of clientHitBatch.values()) broadcastZombieHit(hitMsg);
  }
  spawnMuzzleSmoke(muzzleStart);
  if (mp.active) {
    broadcastPlayerShot({ id: mp.sessionId, from: [muzzleStart.x, muzzleStart.y, muzzleStart.z], dir: [baseAimDir.x, baseAimDir.y, baseAimDir.z] });
  }

  if (hitAny) {
    const ch = document.getElementById('crosshair');
    ch.classList.add('hit');
    setTimeout(() => ch.classList.remove('hit'), 90);
  }
  updateHud();
}

function startReload() {
  const cur = player.slots[player.activeSlot];
  if (!cur || player.reloading > 0 || player.shellReload) return;
  const spec = WEAPON_DB[cur.id];
  if (cur.mag >= spec.mag || cur.res <= 0) return;
  player.inspectT = 0;
  player.reloadStageSfx = 0;
  if (spec.reloadStyle === 'pump_shell') {
    player.shellReload = { stage: 'shell', t: 0, dur: 0.46 };
    player.reloading = 0.46;
  } else {
    player.reloading = spec.reload;
  }
  updateHud();
}

function setView(m) {
  viewMode = m;
  
  document.querySelectorAll('#setViewPick .hbtn').forEach(x => x.style.borderColor = x.dataset.sview === m ? '#10b981' : '');
  const vSvg = m === '1p'
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
    : m === '3p'
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="3.5"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21 3 6"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>';
  document.getElementById('viewBtn').innerHTML = vSvg;
  document.getElementById('crosshair').classList.toggle('hidden', state !== 'playing' || m === '2d');
  if (m !== '1p') document.getElementById('scopeOverlay').classList.remove('show');
  document.body.classList.toggle('view-3p', m === '3p');
  const fBtn = document.getElementById('frontCamBtn');
  if (fBtn) fBtn.classList.toggle('hidden', m !== '3p');
  if (m !== '3p' && player.frontView3P) toggleFrontView3P(false);
  if (player.char3d) {
    player.char3d.visible = true; // Siempre visible! En 1ª persona muestra tu torso, piernas y pies al mirar abajo
    setCharacterFirstPersonBody(player.char3d, m === '1p');
  }
  if (player.fpRig) player.fpRig.visible = (m === '1p' && !player.dead);
  if (player.fpArms) player.fpArms.visible = (m === '1p' && !player.dead);
  if (state === 'lobby') { syncLobbyMetaUI(); positionLobbyCamera(); }
}

const MAP_LABELS = { port: 'ZONA PORTUARIA', hospital: 'HOSPITAL', forest: 'BÚNKER BOSQUE', range: 'CAMPO DE TIRO' };
const DIFF_LABELS = { easy: 'FÁCIL', normal: 'NORMAL', veteran: 'VETERANO' };

function fmtNaes(n) { return Math.floor(Number(n) || 0).toLocaleString('es-PE'); }

function syncProfileToLocals() {
  prefs.playerName = profile.tag;
  selectedSkin = profile.skin;
  selectedHeadgear = profile.headgear;
  lobbyPreviewId = profile.primary;
}

function syncAllNaesBadges() {
  const txt = fmtNaes(profile.naes);
  ['lobbyCoinVal', 'mapScreenNaes', 'lshopNaesVal', 'invNaesVal', 'profNaesVal'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  });
}

const _DEFAULT_AVATAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>';
function renderAvatarBox(el, url) {
  if (!el) return;
  if (url) {
    el.innerHTML = '';
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { el.innerHTML = _DEFAULT_AVATAR_SVG; };
    el.appendChild(img);
  } else {
    el.innerHTML = _DEFAULT_AVATAR_SVG;
  }
}

function syncLobbyMetaUI() {
  syncProfileToLocals();
  syncAllNaesBadges();
  const nEl = document.getElementById('lobbyPlayerName');
  const bEl = document.getElementById('lobbyCloudBadge');
  const wEl = document.getElementById('metaWepName');
  const hEl = document.getElementById('metaHeadName');
  if (nEl) nEl.textContent = profile.tag;
  if (bEl) bEl.textContent = `ID: ${profile.playerCode}${profile.isGoogle ? ' · ☁️' : ''}`;
  renderAvatarBox(document.getElementById('lobbyAvatarBox'), profile.avatarUrl);
  if (wEl) wEl.textContent = WEAPON_DB[profile.primary]?.name || 'AK-47';
  if (hEl) hEl.textContent = HEADGEAR_MODES[profile.headgear]?.name || 'Sin Casco';
  const sqBan = document.getElementById('sqMapBanner');
  if (sqBan) sqBan.textContent = `${MAP_LABELS[selectedMap] || 'ZONA PORTUARIA'} · ${DIFF_LABELS[selectedDiff] || 'NORMAL'}`;
  const retTeamBtn = document.getElementById('lobbyReturnTeamBtn');
  if (retTeamBtn) {
    retTeamBtn.classList.toggle('hidden', !mp.active);
    if (mp.active) retTeamBtn.textContent = `👥 VOLVER AL EQUIPO (${Math.max(1, mp.members?.length || 1)}/4)`;
  }
  const reqCnt = (profile.incomingRequests || []).length;
  const badgeEl = document.getElementById('friendsReqBadge');
  if (badgeEl) { badgeEl.textContent = String(reqCnt); badgeEl.classList.toggle('hidden', reqCnt <= 0); }
}

function clearWeaponStudio() {
  if (weaponStudioGroup) {
    scene.remove(weaponStudioGroup);
    weaponStudioGroup = null;
  }
}

function showWeaponIn3DStudio(weaponId) {
  clearWeaponStudio();
  if (lobbySquadGroup) lobbySquadGroup.visible = false;
  weaponStudioGroup = new THREE.Group();
  weaponStudioGroup.position.set(0, 1.32, 0.25);

  const wep = createWeaponMesh(weaponId);
  const spec = WEAPON_DB[weaponId] || WEAPON_DB.ak47;
  const studioScale = spec.slot === 2 ? 2.45 : (spec.targetLen < 0.65 ? 1.55 : 1.18);
  wep.scale.setScalar(studioScale);
  weaponStudioGroup.add(wep);

  weaponStudioDrag.rotY = 0.55;
  weaponStudioDrag.rotX = 0.08;
  weaponStudioGroup.rotation.set(weaponStudioDrag.rotX, weaponStudioDrag.rotY, 0);
  scene.add(weaponStudioGroup);

  const aspect = Math.max(0.6, window.innerWidth / Math.max(1, window.innerHeight));
  camPersp.fov = aspect < 1.25 ? 40 : 34;
  camPersp.updateProjectionMatrix();
  camPersp.position.set(0.10, 1.38, aspect < 1.25 ? 1.55 : 1.35);
  camPersp.lookAt(0.05, 1.32, 0.25);
}

function positionLobbyCamera() {
  if (lobbySubScreen === 'armory' || (lobbySubScreen === 'shop' && lobbyShopTab === 'weapons')) {
    const wid = lobbySubScreen === 'armory' ? armorySelectedWep : lobbyShopSelectedId;
    if (WEAPON_DB[wid]) showWeaponIn3DStudio(wid);
    return;
  }
  clearWeaponStudio();
  if (lobbySquadGroup) lobbySquadGroup.visible = true;

  const aspect = Math.max(0.6, window.innerWidth / Math.max(1, window.innerHeight));
  const isSquad = (lobbySubScreen === 'squad');
  if (isSquad) {
    const dist = aspect < 1.25 ? 4.95 : 4.45;
    camPersp.fov = aspect < 1.25 ? 46 : 42;
    camPersp.updateProjectionMatrix();
    camPersp.position.set(0.95, 1.44, dist);
    camPersp.lookAt(0.95, 1.06, 0);
  } else {
    // En PC subimos la cámara y el foco para encuadrar más arriba el arma y el torso heroico!
    const dist = aspect < 1.25 ? 2.15 : 1.98;
    const camY = aspect < 1.25 ? 1.42 : 1.50;
    const lookY = aspect < 1.25 ? 1.24 : 1.32;
    camPersp.fov = aspect < 1.25 ? 41 : 36;
    camPersp.updateProjectionMatrix();
    camPersp.position.set(0, camY, dist);
    camPersp.lookAt(0, lookY, 0);
  }
}

function setLobbySubScreen(sub) {
  lobbySubScreen = sub;
  document.getElementById('lobby').classList.toggle('hidden', sub !== 'main');
  document.getElementById('mapSelectScreen').classList.toggle('hidden', sub !== 'map');
  document.getElementById('squadLobbyScreen').classList.toggle('hidden', sub !== 'squad');
  document.getElementById('armoryOverlay').classList.toggle('hidden', sub !== 'armory');
  document.getElementById('lobbyShopOverlay').classList.toggle('hidden', sub !== 'shop');
  document.getElementById('inventoryOverlay').classList.toggle('hidden', sub !== 'inventory');

  if (sub === 'armory') {
    armorySelectedWep = armorySlot === 'primary' ? profile.primary : profile.secondary;
    renderArmoryUI();
  } else if (sub === 'shop') {
    renderLobbyShopUI();
  } else if (sub === 'inventory') {
    renderInventoryUI();
    rebuildLobbySquad(false);
  } else if (sub === 'squad') {
    rebuildLobbySquad(true);
    renderSquadLobbyUI();
  } else if (sub === 'main') {
    rebuildLobbySquad(false);
  }
  syncLobbyMetaUI();
  positionLobbyCamera();
}

function rebuildLobbySquad(showTeammates = false, previewOverride = null) {
  if (lobbySquadGroup) { scene.remove(lobbySquadGroup); lobbySquadGroup = null; }
  lobbySquadGroup = new THREE.Group();
  lobbySquadGroup.position.set(0, 0.10, 0);

  // En el Lobby Principal SOLO apareces tú; los compañeros alineados salen únicamente en el Lobby de Equipo!
  const showLineup = !!showTeammates;
  lobbySquadGroup.rotation.y = showLineup ? 0 : lobbyDrag.rotY;
  lobbyMembers = [];

  const mySkin = previewOverride?.skin || profile.skin;
  const myHg   = previewOverride?.headgear || profile.headgear;
  const myWep  = previewOverride?.wep || profile.primary;
  const myVest = previewOverride?.vestCamo || profile.vestCamo || 'blackops';

  if (!showLineup) {
    const me = createSwatCharacter(mySkin, (SWAT_SKINS[mySkin] || SWAT_SKINS.sas_black).badge, myHg, myVest);
    me.position.set(0, 0, 0);
    equipCharacterWeapon(me, myWep);
    lobbySquadGroup.add(me);
    lobbyMembers.push(me);
  } else {
    const lineup = [{ skin: mySkin, badge: (SWAT_SKINS[mySkin] || SWAT_SKINS.sas_black).badge, hg: myHg, wep: myWep, vestCamo: myVest }];
    if (mp.active) {
      const myId = mp.sessionId;
      for (const m of mp.members) {
        if (m.id === myId || lineup.length >= 4) continue;
        lineup.push({ skin: m.skin || 'woodland', badge: '#34d399', hg: m.headgear || 'helmet', wep: m.wep || 'm16a4', vestCamo: m.vestCamo || 'blackops' });
      }
    }
    if (showTeammates && includeBots) {
      for (const d of BOT_SQUAD_DEFS) {
        if (lineup.length >= 4) break;
        lineup.push({ skin: d.skin, badge: d.color, hg: d.headgear || 'helmet', wep: d.wep, vestCamo: 'blackops' });
      }
    }
    const count = lineup.length;
    const spacing = 1.06;
    const startX = -((count - 1) * spacing) * 0.5;
    for (let i = 0; i < count; i++) {
      const it = lineup[i];
      const ch = createSwatCharacter(it.skin, it.badge, it.hg, it.vestCamo || 'blackops');
      ch.position.set(startX + i * spacing, 0, 0);
      equipCharacterWeapon(ch, it.wep);
      lobbySquadGroup.add(ch);
      lobbyMembers.push(ch);
    }
  }

  scene.add(lobbySquadGroup);
  syncLobbyMetaUI();
  positionLobbyCamera();
}

function openProfileModal() {
  renderProfileModal();
  document.getElementById('profileModal').classList.remove('hidden');
}

const LEGACY_LOGRO_NAMES = {
  k1: { name: 'Primera Sangre', desc: 'Logro de versión anterior', icon: '🩸' },
  k10: { name: 'Cazador (10 bajas)', desc: 'Logro de versión anterior', icon: '🎯' },
  k25: { name: 'Exterminador (25 bajas)', desc: 'Logro de versión anterior', icon: '💀' },
  k50: { name: 'Aniquilador (50 bajas)', desc: 'Logro de versión anterior', icon: '💀' },
  k100: { name: 'Centurión (100 bajas)', desc: 'Logro de versión anterior', icon: '👑' },
  k500: { name: 'Leyenda (500 bajas)', desc: 'Logro de versión anterior', icon: '👑' },
  r3: { name: 'Ronda 3', desc: 'Logro de versión anterior', icon: '🔥' },
  r5: { name: 'Ronda 5', desc: 'Logro de versión anterior', icon: '🔥' },
  r10: { name: 'Ronda 10', desc: 'Logro de versión anterior', icon: '🏆' },
  r15: { name: 'Ronda 15', desc: 'Logro de versión anterior', icon: '🏆' },
  r20: { name: 'Ronda 20', desc: 'Logro de versión anterior', icon: '🏆' },
  boss1: { name: 'Matador de Jefes', desc: 'Logro de versión anterior', icon: '🛡️' },
  jefe1: { name: 'Matador de Jefes', desc: 'Logro de versión anterior', icon: '🛡️' },
  primera_sangre: { name: 'Primera Sangre', desc: 'Logro de versión anterior', icon: '🩸' },
  primera_baja: { name: 'Primera Baja', desc: 'Logro de versión anterior', icon: '🩸' },
  superviviente: { name: 'Superviviente', desc: 'Logro de versión anterior', icon: '🔥' },
  medico: { name: 'Médico de Combate', desc: 'Logro de versión anterior', icon: '💉' },
  reanimador: { name: 'Ángel Guardián', desc: 'Logro de versión anterior', icon: '❤️' },
  arsenal: { name: 'Arsenal Completo', desc: 'Logro de versión anterior', icon: '🔫' },
  headshot: { name: 'Tiro a la Cabeza', desc: 'Logro de versión anterior', icon: '🎯' },
  multijugador: { name: 'Escuadrón Online', desc: 'Logro de versión anterior', icon: '🌐' }
};

function renderProfileModal() {
  syncAllNaesBadges();
  renderAvatarBox(document.getElementById('profAvatarBox'), profile.avatarUrl);
  document.getElementById('profTagTitle').textContent = profile.tag;
  const idChip = document.getElementById('profIdChip');
  if (idChip) idChip.textContent = `ID: ${profile.playerCode} 📋`;
  document.getElementById('profEmailTxt').textContent = profile.isGoogle
    ? `☁️ ${profile.email}`
    : 'Modo Invitado (inicia con Google para cargar tu cuenta Supabase)';
  document.getElementById('googleLoginBtn').classList.toggle('hidden', profile.isGoogle);
  document.getElementById('googleLogoutBtn').classList.toggle('hidden', !profile.isGoogle);

  document.getElementById('profKills').textContent = String(profile.bajas_totales);
  document.getElementById('profBosses').textContent = String(profile.jefes_derrotados);
  document.getElementById('profMaxWave').textContent = String(profile.ronda_maxima);
  document.getElementById('profMatches').textContent = String(profile.partidas_jugadas);

  document.getElementById('profSavedSkin').textContent = SWAT_SKINS[profile.skin]?.name || 'S.A.S. Negro';
  document.getElementById('profSavedHg').textContent = HEADGEAR_MODES[profile.headgear]?.name || 'Sin Casco';
  document.getElementById('profSavedPrim').textContent = WEAPON_DB[profile.primary]?.name || 'AK-47';
  document.getElementById('profSavedSec').textContent = WEAPON_DB[profile.secondary]?.name || 'Glock 17';

  // Combinar los 12 logros actuales + TODOS los logros heredados de versiones anteriores!
  const knownIds = new Set(ACHIEVEMENTS_DB.map((a) => a.id));
  const legacyItems = (profile.logros || [])
    .filter((id) => !knownIds.has(id))
    .map((id) => {
      const m = profile.legacyLogroMeta?.[id] || LEGACY_LOGRO_NAMES[id];
      return {
        id,
        name: m?.name || String(id).replace(/[_-]+/g, ' ').toUpperCase(),
        desc: m?.desc || 'Logro heredado de tu cuenta anterior',
        reward: 0,
        icon: m?.icon || '🏅'
      };
    });
  const allAchs = [...ACHIEVEMENTS_DB, ...legacyItems];
  const unlockedCount = allAchs.filter((a) => profile.logros.includes(a.id)).length;
  document.getElementById('profAchCount').textContent = `${unlockedCount} / ${allAchs.length}`;

  document.getElementById('profAchGrid').innerHTML = allAchs.map((a) => {
    const done = profile.logros.includes(a.id);
    return `<div class="ach-item ${done ? 'done' : ''}">
      <div class="ach-ico">${a.icon}</div>
      <div>
        <div class="ach-name">${a.name} ${done ? '✔' : ''}</div>
        <div class="ach-desc">${a.desc}</div>
        ${a.reward > 0 ? `<div class="ach-rew">${done ? 'RECLAMADO' : '+' + a.reward + ' Naes'}</div>` : '<div class="ach-rew">HISTÓRICO ✔</div>'}
      </div>
    </div>`;
  }).join('');
}

function renderArmoryUI() {
  const slotNum = armorySlot === 'primary' ? 1 : 2;
  document.querySelectorAll('#armorySlotPick .hbtn').forEach((b) => {
    b.style.borderColor = b.dataset.aslot === armorySlot ? '#10b981' : '';
  });

  const ownedInSlot = profile.ownedWeapons.filter((id) => WEAPON_DB[id] && WEAPON_DB[id].slot === slotNum);
  if (!ownedInSlot.includes(armorySelectedWep)) armorySelectedWep = ownedInSlot[0] || (slotNum === 1 ? 'ak47' : 'glock18');

  const spec = WEAPON_DB[armorySelectedWep];
  document.getElementById('armWepName').textContent = spec.name;
  document.getElementById('armWepCat').textContent = spec.cat + (spec.scopeType ? ` · Óptica ${spec.adsZoom}x` : '');
  const dmgTot = spec.dmg * (spec.pellets || 1);
  const rpm = Math.round(60 / Math.max(0.03, spec.rate));
  const acc = Math.round(Math.max(15, Math.min(99, (1 - spec.spread * 6.5) * 100)));
  document.getElementById('armStatDmg').textContent = spec.pellets ? `${spec.dmg}x${spec.pellets}` : String(spec.dmg);
  document.getElementById('armBarDmg').style.width = `${Math.min(100, (dmgTot / 260) * 100)}%`;
  document.getElementById('armStatRate').textContent = `${rpm} RPM`;
  document.getElementById('armBarRate').style.width = `${Math.min(100, (rpm / 1200) * 100)}%`;
  document.getElementById('armStatAcc').textContent = `${acc}%`;
  document.getElementById('armBarAcc').style.width = `${acc}%`;
  document.getElementById('armStatMag').textContent = `${spec.mag} / ${spec.res}`;
  document.getElementById('armBarMag').style.width = `${Math.min(100, (spec.mag / 100) * 100)}%`;

  const isEq = (armorySlot === 'primary' ? profile.primary : profile.secondary) === armorySelectedWep;
  const eqBtn = document.getElementById('armEquipBtn');
  eqBtn.textContent = isEq
    ? `✔ EQUIPADA COMO ${armorySlot === 'primary' ? 'PRINCIPAL' : 'SECUNDARIA'}`
    : `EQUIPAR COMO ${armorySlot === 'primary' ? 'PRINCIPAL' : 'SECUNDARIA'}`;
  eqBtn.style.opacity = isEq ? '0.68' : '1';

  document.getElementById('armoryWepStrip').innerHTML = ownedInSlot.map((id) => {
    const w = WEAPON_DB[id];
    const on = id === armorySelectedWep;
    const eq = (armorySlot === 'primary' ? profile.primary : profile.secondary) === id;
    return `<button type="button" class="st-card ${on ? 'on' : ''} ${eq ? 'owned' : ''}" data-armwep="${id}">
      <div class="sc-n">${w.name}</div>
      <div class="sc-p">${eq ? '✔ EQUIPADA' : w.cat}</div>
    </button>`;
  }).join('');

  showWeaponIn3DStudio(armorySelectedWep);
}

function renderLobbyShopUI() {
  syncAllNaesBadges();
  document.querySelectorAll('#lshopTabPick .hbtn').forEach((b) => {
    b.style.borderColor = b.dataset.lstab === lobbyShopTab ? '#f59e0b' : '';
  });

  const stripEl = document.getElementById('lshopStrip');
  const statsBox = document.getElementById('lsWepStatsBox');
  const buyBtn = document.getElementById('lsBuyOrEquipBtn');

  if (lobbyShopTab === 'weapons') {
    if (!WEAPON_DB[lobbyShopSelectedId]) lobbyShopSelectedId = 'm16a4';
    const w = WEAPON_DB[lobbyShopSelectedId];
    const owned = profile.ownedWeapons.includes(w.id);
    statsBox.classList.remove('hidden');
    document.getElementById('lsItemName').textContent = w.name;
    document.getElementById('lsItemCat').textContent = `${w.cat} · ${w.slot === 1 ? 'Principal' : 'Secundaria'}`;
    document.getElementById('lsItemDesc').textContent = w.scopeType ? `Incluye mira telescópica ${w.adsZoom}x de precisión.` : 'Arma 3D original de alto detalle lista para tu almacén.';
    const dmgTot = w.dmg * (w.pellets || 1);
    const rpm = Math.round(60 / Math.max(0.03, w.rate));
    document.getElementById('lsStatDmg').textContent = w.pellets ? `${w.dmg}x${w.pellets}` : String(w.dmg);
    document.getElementById('lsBarDmg').style.width = `${Math.min(100, (dmgTot / 260) * 100)}%`;
    document.getElementById('lsStatRate').textContent = `${rpm} RPM`;
    document.getElementById('lsBarRate').style.width = `${Math.min(100, (rpm / 1200) * 100)}%`;
    document.getElementById('lsStatMag').textContent = `${w.mag} / ${w.res}`;
    document.getElementById('lsBarMag').style.width = `${Math.min(100, (w.mag / 100) * 100)}%`;

    buyBtn.textContent = owned ? '✔ EN ALMACÉN · EQUIPAR AHORA' : `COMPRAR · ${fmtNaes(w.price)} Naes`;
    buyBtn.style.background = owned ? 'linear-gradient(135deg,#059669,#047857)' : 'linear-gradient(135deg,#ea580c,#b91c1c)';

    stripEl.innerHTML = WEAPON_LIST.map((id) => {
      const it = WEAPON_DB[id];
      const own = profile.ownedWeapons.includes(id);
      return `<button type="button" class="st-card ${id === lobbyShopSelectedId ? 'on' : ''} ${own ? 'owned' : ''}" data-lsitem="${id}">
        <div class="sc-n">${it.name}</div>
        <div class="sc-p">${own ? '✔ EN ALMACÉN' : fmtNaes(it.price) + ' Naes'}</div>
      </button>`;
    }).join('');
    showWeaponIn3DStudio(w.id);

  } else if (lobbyShopTab === 'headgear') {
    if (!HEADGEAR_MODES[lobbyShopSelectedId]) lobbyShopSelectedId = 'helmet';
    const hg = HEADGEAR_MODES[lobbyShopSelectedId];
    const owned = profile.ownedHeadgear.includes(hg.id);
    statsBox.classList.add('hidden');
    document.getElementById('lsItemName').textContent = hg.name;
    document.getElementById('lsItemCat').textContent = 'Equipamiento de Cabeza';
    document.getElementById('lsItemDesc').textContent = hg.desc;
    buyBtn.textContent = owned ? '✔ EN ALMACÉN · EQUIPAR AHORA' : `COMPRAR · ${fmtNaes(hg.price)} Naes`;
    buyBtn.style.background = owned ? 'linear-gradient(135deg,#059669,#047857)' : 'linear-gradient(135deg,#ea580c,#b91c1c)';

    stripEl.innerHTML = HEADGEAR_LIST.map((id) => {
      const it = HEADGEAR_MODES[id];
      const own = profile.ownedHeadgear.includes(id);
      return `<button type="button" class="st-card ${id === lobbyShopSelectedId ? 'on' : ''} ${own ? 'owned' : ''}" data-lsitem="${id}">
        <div class="sc-n">${it.name}</div>
        <div class="sc-p">${own ? '✔ EN ALMACÉN' : fmtNaes(it.price) + ' Naes'}</div>
      </button>`;
    }).join('');
    clearWeaponStudio();
    rebuildLobbySquad(false, { headgear: hg.id });

  } else if (lobbyShopTab === 'vest') {
    const camoNames = {
      blackops: { name: 'Black Ops', swatch: '#252a32', desc: 'Negro táctico de baja visibilidad' },
      woodland: { name: 'Woodland', swatch: '#526044', desc: 'Verde bosque y tierra' },
      multicam: { name: 'Multicam', swatch: '#998365', desc: 'Tonos arena y vegetación seca' },
      urban: { name: 'Urbano', swatch: '#59616b', desc: 'Gris urbano de baja visibilidad' }
    };
    if (!camoNames[lobbyVestPreviewCamo]) lobbyVestPreviewCamo = profile.vestCamo || 'blackops';
    const selected = camoNames[lobbyVestPreviewCamo];
    statsBox.classList.add('hidden');
    document.getElementById('lsItemName').textContent = 'PORTAPLACAS MOLLE';
    document.getElementById('lsItemCat').textContent = 'MODELO ÚNICO · CHALECO TÁCTICO';
    document.getElementById('lsItemDesc').textContent = 'Un solo modelo de chaleco para todos los operadores. El camuflaje se configura aquí y permanece independiente del uniforme.';
    buyBtn.textContent = `APLICAR CAMUFLAJE · ${selected.name.toUpperCase()}`;
    buyBtn.style.background = 'linear-gradient(135deg,#059669,#047857)';
    stripEl.innerHTML = `
      <div class="st-card owned on" style="min-width:190px;cursor:default;">
        <div class="sc-n">🛡️ PORTAPLACAS MOLLE</div>
        <div class="sc-p">ÚNICO MODELO DISPONIBLE</div>
      </div>
      <div class="vest-camo-picker">
        <div class="vest-camo-title">ELIGE EL CAMUFLAJE DEL CHALECO</div>
        ${Object.entries(camoNames).map(([id, item]) => `
          <button type="button" class="vest-camo-option ${id === lobbyVestPreviewCamo ? 'selected' : ''}" data-vest-camo="${id}">
            <span class="vest-camo-swatch" style="background:${item.swatch}"></span>
            <span><b>${item.name}</b><small>${item.desc}</small></span>
            <span class="vest-camo-check">${id === lobbyVestPreviewCamo ? '✓' : ''}</span>
          </button>`).join('')}
      </div>`;
    clearWeaponStudio();
    rebuildLobbySquad(false, { vestCamo: lobbyVestPreviewCamo });

  } else {
    if (!SWAT_SKINS[lobbyShopSelectedId]) lobbyShopSelectedId = 'woodland';
    const sk = SWAT_SKINS[lobbyShopSelectedId];
    const owned = profile.ownedSkins.includes(sk.id);
    statsBox.classList.add('hidden');
    document.getElementById('lsItemName').textContent = sk.name;
    document.getElementById('lsItemCat').textContent = 'Uniforme Militar Táctico';
    document.getElementById('lsItemDesc').textContent = 'Camuflaje completo de operador y mangas en 1ª persona.';
    buyBtn.textContent = owned ? '✔ EN ALMACÉN · EQUIPAR AHORA' : `COMPRAR · ${fmtNaes(sk.price)} Naes`;
    buyBtn.style.background = owned ? 'linear-gradient(135deg,#059669,#047857)' : 'linear-gradient(135deg,#ea580c,#b91c1c)';

    stripEl.innerHTML = SWAT_SKIN_LIST.map((id) => {
      const it = SWAT_SKINS[id];
      const own = profile.ownedSkins.includes(id);
      return `<button type="button" class="st-card ${id === lobbyShopSelectedId ? 'on' : ''} ${own ? 'owned' : ''}" data-lsitem="${id}">
        <div class="sc-n"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.swatch};margin-right:5px;"></span>${it.name}</div>
        <div class="sc-p">${own ? '✔ EN ALMACÉN' : fmtNaes(it.price) + ' Naes'}</div>
      </button>`;
    }).join('');
    clearWeaponStudio();
    rebuildLobbySquad(false, { skin: sk.id });
  }
}

function handleLobbyShopAction() {
  if (lobbyShopTab === 'weapons') {
    const w = WEAPON_DB[lobbyShopSelectedId];
    if (!w) return;
    if (!profile.ownedWeapons.includes(w.id)) {
      if (profile.naes < w.price) { showToast(`⚠️ Necesitas ${fmtNaes(w.price)} Naes`); return; }
      profile.naes -= w.price;
      profile.ownedWeapons.push(w.id);
      playMechSfx(680, 960, 0.08, 0.22);
      showToast(`✔ Compraste ${w.name} (-${fmtNaes(w.price)} Naes)`);
    }
    if (w.slot === 1) profile.primary = w.id; else profile.secondary = w.id;
  } else if (lobbyShopTab === 'headgear') {
    const hg = HEADGEAR_MODES[lobbyShopSelectedId];
    if (!hg) return;
    if (!profile.ownedHeadgear.includes(hg.id)) {
      if (profile.naes < hg.price) { showToast(`⚠️ Necesitas ${fmtNaes(hg.price)} Naes`); return; }
      profile.naes -= hg.price;
      profile.ownedHeadgear.push(hg.id);
      playMechSfx(680, 960, 0.08, 0.22);
      showToast(`✔ Compraste ${hg.name} (-${fmtNaes(hg.price)} Naes)`);
    }
    profile.headgear = hg.id;
  } else if (lobbyShopTab === 'vest') {
    const valid = ['blackops', 'woodland', 'multicam', 'urban'];
    const chosen = valid.includes(lobbyVestPreviewCamo) ? lobbyVestPreviewCamo : 'blackops';
    profile.vestCamo = chosen;
    saveProfileLocal();
    showToast(`🛡️ Camuflaje del chaleco aplicado: ${chosen.toUpperCase()}`);
  } else {
    const sk = SWAT_SKINS[lobbyShopSelectedId];
    if (!sk) return;
    if (!profile.ownedSkins.includes(sk.id)) {
      if (profile.naes < sk.price) { showToast(`⚠️ Necesitas ${fmtNaes(sk.price)} Naes`); return; }
      profile.naes -= sk.price;
      profile.ownedSkins.push(sk.id);
      playMechSfx(680, 960, 0.08, 0.22);
      showToast(`✔ Compraste ${sk.name} (-${fmtNaes(sk.price)} Naes)`);
    }
    profile.skin = sk.id;
  }
  syncProfileToLocals();
  checkAndUnlockAchievements((ach) => showToast(`🏆 Logro: ${ach.name} (+${ach.reward} Naes)`));
  saveCloudProfile(true);
  updateMyPresenceLoadout();
  renderLobbyShopUI();
}

function equipWarehouseItem(kind, id, targetSlot = null) {
  if (kind === 'headgear' && profile.ownedHeadgear.includes(id)) {
    if (targetSlot && targetSlot !== 'headgear') return false;
    profile.headgear = id;
    showToast(`🪖 Equipado: ${HEADGEAR_MODES[id].name}`);
  } else if (kind === 'skin' && profile.ownedSkins.includes(id)) {
    if (targetSlot && targetSlot !== 'skin') return false;
    profile.skin = id;
    showToast(`🎖️ Uniforme: ${SWAT_SKINS[id].name}`);
  } else if (kind === 'weapon' && profile.ownedWeapons.includes(id)) {
    const w = WEAPON_DB[id];
    if (!w) return false;
    const reqSlot = w.slot === 1 ? 'primary' : 'secondary';
    if (targetSlot && targetSlot !== reqSlot) {
      showToast(`⚠️ Esta arma va en ${reqSlot === 'primary' ? 'ARMA PRINCIPAL' : 'ARMA SECUNDARIA'}`);
      return false;
    }
    if (w.slot === 1) profile.primary = id; else profile.secondary = id;
    showToast(`🔫 Equipada: ${w.name}`);
  } else {
    return false;
  }
  syncProfileToLocals();
  saveCloudProfile(true);
  updateMyPresenceLoadout();
  renderInventoryUI();
  rebuildLobbySquad(false);
  return true;
}

function renderInventoryUI() {
  syncAllNaesBadges();
  document.getElementById('eqHeadgearName').textContent = HEADGEAR_MODES[profile.headgear]?.name || 'Sin Casco';
  document.getElementById('eqSkinName').textContent = SWAT_SKINS[profile.skin]?.name || 'S.A.S. Negro';
  document.getElementById('eqPrimaryName').textContent = WEAPON_DB[profile.primary]?.name || 'AK-47';
  document.getElementById('eqSecondaryName').textContent = WEAPON_DB[profile.secondary]?.name || 'Glock 17';

  document.querySelectorAll('#invFilterPick .hbtn').forEach((b) => {
    b.style.borderColor = b.dataset.iflt === invFilter ? '#10b981' : '';
  });

  const items = [];
  if (invFilter === 'all' || invFilter === 'headgear') {
    for (const id of profile.ownedHeadgear) {
      const hg = HEADGEAR_MODES[id]; if (!hg) continue;
      items.push({ kind: 'headgear', slot: 'headgear', id, name: hg.name, tag: 'CASCO', eq: profile.headgear === id });
    }
  }
  if (invFilter === 'all' || invFilter === 'skin') {
    for (const id of profile.ownedSkins) {
      const sk = SWAT_SKINS[id]; if (!sk) continue;
      items.push({ kind: 'skin', slot: 'skin', id, name: sk.name, tag: 'UNIFORME', eq: profile.skin === id });
    }
  }
  if (invFilter === 'all' || invFilter === 'weapon') {
    for (const id of profile.ownedWeapons) {
      const w = WEAPON_DB[id]; if (!w) continue;
      const sl = w.slot === 1 ? 'primary' : 'secondary';
      const eq = (w.slot === 1 ? profile.primary : profile.secondary) === id;
      items.push({ kind: 'weapon', slot: sl, id, name: w.name, tag: w.slot === 1 ? 'PRINCIPAL' : 'SECUNDARIA', eq });
    }
  }

  document.getElementById('warehouseGrid').innerHTML = items.map((it) => `
    <div class="wh-item ${it.eq ? 'equipped' : ''}" draggable="true" data-kind="${it.kind}" data-id="${it.id}" data-slot="${it.slot}" data-label="${it.name}">
      <div class="wi-tag">${it.tag} ${it.eq ? '· ✔' : ''}</div>
      <div class="wi-name">${it.name}</div>
      <div class="wi-hint">Arrastra o toca</div>
    </div>
  `).join('');
}

function makeFriendAvatarHtml(f) {
  return f?.avatarUrl
    ? `<img src="${f.avatarUrl}" referrerpolicy="no-referrer" alt="" />`
    : (f?.tag || 'O').slice(0, 1).toUpperCase();
}

function renderFriendsListUI() {
  const box = document.getElementById('friendsListBox');
  if (!box) return;
  if (!profile.friends || profile.friends.length === 0) {
    box.innerHTML = `<div style="font-size:10.5px;color:#94a3b8;padding:10px 8px;text-align:center;border:1px dashed rgba(255,255,255,0.16);border-radius:8px;">
      ${profile.rlsWarning ? `<div style="color:#fbbf24;margin-bottom:4px;">⚠️ ${profile.rlsWarning}</div>` : ''}
      No tienes amigos agregados aún.<br>Usa <b style="color:#34d399;">🔍 BUSCAR ID</b> para buscar personas y agregarlas.<br>
      <span style="font-size:9.5px;color:#fbbf24;">Tu ID: ${profile.playerCode}</span>
    </div>`;
    return;
  }
  const inRoomIds = new Set((mp.members || []).flatMap((m) => [m.id, m.accountId, String(m.playerCode || '')]).filter(Boolean));
  box.innerHTML = profile.friends.map((f) => {
    const isOnline = onlineFriendIds.has(f.id) || onlineFriendIds.has(String(f.playerCode));
    const inSquad = inRoomIds.has(f.id);
    return `<div class="fr-row">
      <div style="display:flex;align-items:center;gap:8px;min-width:0;cursor:pointer;" data-viewplayer="${f.id}">
        <div class="fr-av">${makeFriendAvatarHtml(f)}</div>
        <div style="min-width:0;">
          <div style="font-family:'Chakra Petch';font-size:11.5px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${f.tag}</div>
          <div style="font-size:9.5px;color:#94a3b8;"><span class="fr-dot ${isOnline ? 'on' : 'off'}"></span>ID: ${f.playerCode}</div>
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0;">
        <button type="button" class="hbtn" data-viewplayer="${f.id}" title="Ver perfil" style="padding:4px 7px;font-size:10px;">👁️</button>
        <button type="button" class="hbtn" data-invfriend="${f.id}" style="padding:4px 8px;font-size:10px;border-color:${inSquad ? '#64748b' : '#10b981'};" ${inSquad ? 'disabled' : ''}>${inSquad ? 'EN EQUIPO' : '＋ INVITAR'}</button>
      </div>
    </div>`;
  }).join('');
}

function renderSquadLobbyUI() {
  syncLobbyMetaUI();
  const isGuestInRoom = mp.active && !mp.isHost;
  const botsChk = document.getElementById('sqBotsToggle');
  if (botsChk) botsChk.checked = includeBots;
  const botsRow = document.getElementById('sqBotsRow');
  if (botsRow) botsRow.classList.toggle('hidden', isGuestInRoom);

  const backBtn = document.getElementById('sqBackToMapBtn');
  if (backBtn) backBtn.textContent = isGuestInRoom ? '← VOLVER AL LOBBY' : '← CAMBIAR MAPA';

  const leaveBtn = document.getElementById('sqLeaveTeamBtn');
  if (leaveBtn) leaveBtn.classList.toggle('hidden', !mp.active);

  const slots = [];
  const otherFriendsCount = mp.active ? (mp.members || []).filter((m) => m.id !== mp.sessionId).length : 0;
  slots.push({ name: profile.tag, role: mp.active ? (mp.isHost ? 'LÍDER' : 'MIEMBRO') : 'TÚ', wep: WEAPON_DB[profile.primary]?.name || 'AK-47', cls: 'filled', id: null });

  if (mp.active) {
    const myId = mp.sessionId;
    for (const m of mp.members) {
      if (m.id === myId || slots.length >= 4) continue;
      slots.push({ name: m.tag || 'Amigo', role: m.isHost ? 'LÍDER' : 'AMIGO', wep: WEAPON_DB[m.wep]?.name || 'M16A4', cls: 'filled', id: m.id });
    }
  }
  if (includeBots) {
    for (const d of BOT_SQUAD_DEFS) {
      if (slots.length >= 4) break;
      slots.push({ name: d.name, role: 'BOT IA', wep: WEAPON_DB[d.wep]?.name || 'M16A4', cls: 'bot', id: null });
    }
  }
  while (slots.length < 4) {
    slots.push({ name: 'Espacio libre', role: 'INVITA UN AMIGO', wep: '—', cls: 'empty', id: null });
  }

  // Etiqueta automática implícita (sin selector de modo!)
  const modeLbl = document.getElementById('sqAutoModeLabel');
  if (modeLbl) {
    if (mp.active && otherFriendsCount > 0) {
      modeLbl.textContent = includeBots ? `EQUIPO (${otherFriendsCount + 1} JUG. + BOTS)` : `EQUIPO MULTIJUGADOR (${otherFriendsCount + 1}/4)`;
    } else if (mp.active) {
      modeLbl.textContent = includeBots ? 'EQUIPO CREADO · CON BOTS' : 'EQUIPO CREADO · ESPERANDO AMIGOS';
    } else if (includeBots) {
      modeLbl.textContent = 'SOLITARIO + BOTS IA';
    } else {
      modeLbl.textContent = 'SOLITARIO';
    }
  }

  document.getElementById('sqSlotsList').innerHTML = slots.map((s) => `
    <div class="sq-slot ${s.cls}" ${s.id ? `style="cursor:pointer;" data-viewplayer="${s.id}"` : ''}>
      <div><b>${s.name}</b> <span style="font-size:9px;color:#94a3b8;">· ${s.role}</span></div>
      <span style="color:#fbbf24;font-size:10px;">${s.wep}</span>
    </div>
  `).join('');

  renderFriendsListUI();

  const deployBtn = document.getElementById('deployMatchBtn');
  if (mp.active && !mp.isHost) {
    deployBtn.textContent = 'ESPERANDO AL LÍDER...';
    deployBtn.disabled = true;
  } else {
    deployBtn.textContent = 'DESPLEGAR';
    deployBtn.disabled = false;
  }
}

// ===== MODAL SOCIAL EN EL LOBBY PRINCIPAL (AMIGOS / BUSCAR POR ID / SOLICITUDES) =====
function openFriendsModal(tab = 'friends') {
  socialTab = tab;
  document.getElementById('friendsModal').classList.remove('hidden');
  renderSocialModal();
  refreshFriendsFromCloud().then(() => {
    syncLobbyMetaUI();
    renderSocialModal();
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
  });
}

function renderSocialModal() {
  const idChip = document.getElementById('socialMyIdChip');
  if (idChip) idChip.textContent = `Tu ID: ${profile.playerCode} 📋`;
  document.getElementById('stabFriendsCnt').textContent = String((profile.friends || []).length);
  document.getElementById('stabReqsCnt').textContent = String((profile.incomingRequests || []).length);

  document.querySelectorAll('#socialTabs .hbtn').forEach((b) => {
    b.classList.toggle('on', b.dataset.stab === socialTab);
  });
  document.getElementById('stabPanelFriends').classList.toggle('hidden', socialTab !== 'friends');
  document.getElementById('stabPanelSearch').classList.toggle('hidden', socialTab !== 'search');
  document.getElementById('stabPanelRequests').classList.toggle('hidden', socialTab !== 'requests');

  // 1) Panel MIS AMIGOS
  const fPanel = document.getElementById('stabPanelFriends');
  if (!profile.friends || profile.friends.length === 0) {
    fPanel.innerHTML = `<div style="font-size:11.5px;color:#94a3b8;padding:24px 12px;text-align:center;border:1px dashed rgba(255,255,255,0.16);border-radius:10px;">
      ${profile.isGoogle ? 'No tienes amigos en tu lista todavía.' : 'Inicia sesión con Google en PERFIL para cargar tus amigos guardados.'}<br>
      Usa la pestaña <b style="color:#34d399;">🔍 BUSCAR POR ID</b> para encontrar personas y enviarles solicitud.
    </div>`;
  } else {
    const inRoomIds = new Set((mp.members || []).flatMap((m) => [m.id, m.accountId, String(m.playerCode || '')]).filter(Boolean));
    fPanel.innerHTML = profile.friends.map((f) => {
      const isOnline = onlineFriendIds.has(f.id) || onlineFriendIds.has(String(f.playerCode));
      const inSquad = inRoomIds.has(f.id);
      return `<div class="fr-row">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer;" data-viewplayer="${f.id}">
          <div class="fr-av">${makeFriendAvatarHtml(f)}</div>
          <div style="min-width:0;">
            <div style="font-family:'Chakra Petch';font-size:12.5px;font-weight:700;color:#f8fafc;">${f.tag}</div>
            <div style="font-size:10px;color:#94a3b8;"><span class="fr-dot ${isOnline ? 'on' : 'off'}"></span>${isOnline ? 'En línea' : 'Desconectado'} · ID: ${f.playerCode}</div>
          </div>
        </div>
        <div style="display:flex;gap:5px;flex-shrink:0;">
          <button type="button" class="hbtn" data-viewplayer="${f.id}" style="padding:5px 9px;font-size:10.5px;">👁️ PERFIL</button>
          <button type="button" class="hbtn" data-invfriend="${f.id}" style="padding:5px 9px;font-size:10.5px;border-color:${inSquad ? '#64748b' : '#10b981'};" ${inSquad ? 'disabled' : ''}>${inSquad ? 'EN EQUIPO' : '📨 INVITAR'}</button>
        </div>
      </div>`;
    }).join('');
  }

  // 2) Panel SOLICITUDES (recibidas + enviadas)
  const rPanel = document.getElementById('stabPanelRequests');
  const inc = profile.incomingRequests || [];
  const out = profile.outgoingRequests || [];
  if (inc.length === 0 && out.length === 0) {
    rPanel.innerHTML = `<div style="font-size:11.5px;color:#94a3b8;padding:24px 12px;text-align:center;border:1px dashed rgba(255,255,255,0.16);border-radius:10px;">
      No tienes solicitudes de amistad pendientes.
    </div>`;
  } else {
    let htmlStr = '';
    if (inc.length > 0) {
      htmlStr += `<div class="lbl" style="margin:2px 0;color:#34d399;">SOLICITUDES RECIBIDAS (${inc.length})</div>`;
      htmlStr += inc.map((f) => `<div class="fr-row">
        <div style="display:flex;align-items:center;gap:9px;cursor:pointer;" data-viewplayer="${f.id}">
          <div class="fr-av">${makeFriendAvatarHtml(f)}</div>
          <div>
            <div style="font-family:'Chakra Petch';font-size:12px;font-weight:700;color:#f8fafc;">${f.tag}</div>
            <div style="font-size:10px;color:#94a3b8;">ID: ${f.playerCode}</div>
          </div>
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="hbtn" data-viewplayer="${f.id}" style="padding:4px 7px;font-size:10px;">👁️</button>
          <button type="button" class="hbtn" data-accfreq="${f.id}" style="padding:4px 9px;font-size:10px;border-color:#10b981;background:rgba(16,185,129,0.24);">✔ ACEPTAR</button>
          <button type="button" class="hbtn" data-decfreq="${f.id}" style="padding:4px 8px;font-size:10px;border-color:#ef4444;color:#fecaca;">✕</button>
        </div>
      </div>`).join('');
    }
    if (out.length > 0) {
      htmlStr += `<div class="lbl" style="margin:6px 0 2px;color:#fbbf24;">ENVIADAS PENDIENTES (${out.length})</div>`;
      htmlStr += out.map((f) => `<div class="fr-row">
        <div style="display:flex;align-items:center;gap:9px;cursor:pointer;" data-viewplayer="${f.id}">
          <div class="fr-av">${makeFriendAvatarHtml(f)}</div>
          <div>
            <div style="font-family:'Chakra Petch';font-size:12px;font-weight:700;color:#f8fafc;">${f.tag}</div>
            <div style="font-size:10px;color:#94a3b8;">ID: ${f.playerCode} · Pendiente</div>
          </div>
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="hbtn" data-viewplayer="${f.id}" style="padding:4px 7px;font-size:10px;">👁️</button>
          <button type="button" class="hbtn" data-decfreq="${f.id}" style="padding:4px 8px;font-size:10px;border-color:#ef4444;color:#fecaca;">CANCELAR</button>
        </div>
      </div>`).join('');
    }
    rPanel.innerHTML = htmlStr;
  }

  if (socialTab === 'search' && lastSearchResults.length > 0) {
    renderSocialSearchResults(lastSearchResults);
  }
}

function renderSocialSearchResults(list) {
  const box = document.getElementById('socialSearchResults');
  if (!box) return;
  if (!list || list.length === 0) {
    box.innerHTML = `<div style="font-size:11px;color:#fbbf24;padding:14px 10px;text-align:center;border:1px dashed rgba(251,191,36,0.35);border-radius:8px;">
      No se encontraron jugadores con ese ID o nombre.<br>
      <span style="font-size:9.5px;color:#94a3b8;">Si el ID existe en Supabase, asegúrate de que la política SELECT de <b>perfiles</b> permita ver otros jugadores.</span>
    </div>`;
    return;
  }
  const friendSet = new Set(profile.friends.map((f) => f.id));
  const incSet = new Set(profile.incomingRequests.map((f) => f.id));
  const outSet = new Set(profile.outgoingRequests.map((f) => f.id));

  box.innerHTML = list.map((p) => {
    const isSelf = p.isSelf || p.relation === 'self' || p.id === getMyAccountId() || String(p.playerCode) === String(profile.playerCode);
    const rel = isSelf ? 'self' : (friendSet.has(p.id) ? 'friend' : (incSet.has(p.id) ? 'incoming' : (outSet.has(p.id) ? 'outgoing' : 'none')));
    const isOnline = isSelf || onlineFriendIds.has(p.id) || onlineFriendIds.has(String(p.playerCode));
    let actBtn = `<button type="button" class="hbtn" data-sendfreq="${p.id}" style="padding:5px 9px;font-size:10px;border-color:#10b981;">＋ AMISTAD</button>`;
    if (rel === 'self') actBtn = `<span class="id-chip" style="padding:4px 9px;font-size:10px;cursor:default;">★ TÚ</span>`;
    else if (rel === 'friend') actBtn = `<button type="button" class="hbtn" data-invfriend="${p.id}" style="padding:5px 9px;font-size:10px;border-color:#34d399;">📨 INVITAR</button>`;
    else if (rel === 'incoming') actBtn = `<button type="button" class="hbtn" data-accfreq="${p.id}" style="padding:5px 9px;font-size:10px;border-color:#10b981;background:rgba(16,185,129,0.24);">✔ ACEPTAR</button>`;
    else if (rel === 'outgoing') actBtn = `<button type="button" class="hbtn" disabled style="padding:5px 9px;font-size:10px;opacity:0.6;">⏳ PENDIENTE</button>`;

    return `<div class="fr-row">
      <div style="display:flex;align-items:center;gap:9px;cursor:pointer;" data-viewplayer="${p.id}">
        <div class="fr-av">${makeFriendAvatarHtml(p)}</div>
        <div>
          <div style="font-family:'Chakra Petch';font-size:12.5px;font-weight:700;color:#f8fafc;">${p.tag}</div>
          <div style="font-size:10px;color:#94a3b8;"><span class="fr-dot ${isOnline ? 'on' : 'off'}"></span>ID: ${p.playerCode} · ${p.bajas_totales || 0} bajas</div>
        </div>
      </div>
      <div style="display:flex;gap:5px;">
        <button type="button" class="hbtn" data-viewplayer="${p.id}" style="padding:5px 9px;font-size:10px;">👁️ PERFIL</button>
        ${actBtn}
      </div>
    </div>`;
  }).join('');
}

// ===== VER PERFIL COMPLETO DE CUALQUIER AMIGO O JUGADOR BUSCADO =====
async function openViewPlayerModal(targetId) {
  if (!targetId) return;
  const cached = [...profile.friends, ...profile.incomingRequests, ...profile.outgoingRequests, ...lastSearchResults]
    .find((x) => x.id === targetId || String(x.playerCode) === String(targetId));

  document.getElementById('viewPlayerModal').classList.remove('hidden');
  document.getElementById('vpTagTitle').textContent = cached?.tag || 'Cargando perfil...';
  document.getElementById('vpIdChip').textContent = `ID: ${cached?.playerCode || '...'}`;

  const full = await fetchPlayerFullProfile(targetId, cached);
  if (!full) { showToast('⚠️ No se pudo cargar el perfil'); document.getElementById('viewPlayerModal').classList.add('hidden'); return; }
  viewingPlayerCard = full;
  renderViewPlayerModal(full);
}

function renderViewPlayerModal(p) {
  renderAvatarBox(document.getElementById('vpAvatarBox'), p.avatarUrl);
  document.getElementById('vpTagTitle').textContent = p.tag;
  document.getElementById('vpIdChip').textContent = `ID: ${p.playerCode}`;
  const isOnline = p.isSelf || p.relation === 'self' || onlineFriendIds.has(p.id) || onlineFriendIds.has(String(p.playerCode));
  const onEl = document.getElementById('vpOnlineTxt');
  if (onEl) {
    onEl.innerHTML = `<span class="fr-dot ${isOnline ? 'on' : 'off'}"></span>${isOnline ? 'En línea' : 'Desconectado'}`;
  }

  document.getElementById('vpKills').textContent = String(p.bajas_totales || 0);
  document.getElementById('vpBosses').textContent = String(p.jefes_derrotados || 0);
  document.getElementById('vpMaxWave').textContent = String(p.ronda_maxima || 0);
  document.getElementById('vpMatches').textContent = String(p.partidas_jugadas || 0);

  document.getElementById('vpSkin').textContent = SWAT_SKINS[p.skin]?.name || 'S.A.S. Negro';
  document.getElementById('vpHg').textContent = HEADGEAR_MODES[p.headgear]?.name || 'Sin Casco';
  document.getElementById('vpPrim').textContent = WEAPON_DB[p.wep]?.name || 'AK-47';
  document.getElementById('vpSec').textContent = WEAPON_DB[p.secondary]?.name || 'Glock 17';

  const actRow = document.getElementById('vpActionsRow');
  const inSquad = (mp.members || []).some((m) => m.id === p.id);
  if (p.relation === 'self' || p.isSelf) {
    actRow.innerHTML = `
      <button type="button" class="hbtn" data-vp-action="myprofile" style="flex:1;padding:7px;border-color:#34d399;background:rgba(16,185,129,0.22);">★ ES TU PERFIL · ABRIR COMPLETO</button>
    `;
  } else if (p.relation === 'friend') {
    actRow.innerHTML = `
      <button type="button" class="hbtn" data-vp-action="invite" style="flex:1;padding:7px;border-color:#10b981;background:rgba(16,185,129,0.22);" ${inSquad ? 'disabled' : ''}>${inSquad ? '✔ YA EN TU EQUIPO' : '📨 INVITAR AL EQUIPO'}</button>
      <button type="button" class="hbtn" data-vp-action="remove" style="padding:7px 10px;border-color:#ef4444;color:#fecaca;">ELIMINAR</button>
    `;
  } else if (p.relation === 'incoming') {
    actRow.innerHTML = `
      <button type="button" class="hbtn" data-vp-action="accept" style="flex:1;padding:7px;border-color:#10b981;background:rgba(16,185,129,0.26);">✔ ACEPTAR AMISTAD</button>
      <button type="button" class="hbtn" data-vp-action="decline" style="padding:7px 10px;border-color:#ef4444;color:#fecaca;">RECHAZAR</button>
    `;
  } else if (p.relation === 'outgoing') {
    actRow.innerHTML = `
      <button type="button" class="hbtn" disabled style="flex:1;padding:7px;opacity:0.65;">⏳ SOLICITUD ENVIADA</button>
      <button type="button" class="hbtn" data-vp-action="decline" style="padding:7px 10px;border-color:#ef4444;color:#fecaca;">CANCELAR</button>
    `;
  } else {
    actRow.innerHTML = `
      <button type="button" class="hbtn" data-vp-action="add" style="flex:1;padding:7px;border-color:#10b981;background:rgba(16,185,129,0.24);">＋ ENVIAR SOLICITUD DE AMISTAD</button>
    `;
  }

  const pLogros = Array.isArray(p.logros) ? p.logros : [];
  const knownIds = new Set(ACHIEVEMENTS_DB.map((a) => a.id));
  const legacyItems = pLogros
    .filter((id) => !knownIds.has(id))
    .map((id) => {
      const m = LEGACY_LOGRO_NAMES[id];
      return { id, name: m?.name || String(id).replace(/[_-]+/g, ' ').toUpperCase(), desc: m?.desc || 'Logro desbloqueado', icon: m?.icon || '🏅' };
    });
  const unlockedList = [...ACHIEVEMENTS_DB.filter((a) => pLogros.includes(a.id)), ...legacyItems];
  document.getElementById('vpAchCount').textContent = `${unlockedList.length} desbloqueados`;
  document.getElementById('vpAchGrid').innerHTML = unlockedList.length === 0
    ? `<div style="font-size:11px;color:#94a3b8;grid-column:1/-1;padding:8px;">Este jugador aún no tiene logros registrados.</div>`
    : unlockedList.map((a) => `<div class="ach-item done">
        <div class="ach-ico">${a.icon}</div>
        <div><div class="ach-name">${a.name} ✔</div><div class="ach-desc">${a.desc}</div></div>
      </div>`).join('');
}

async function inviteFriendAutoTeam(friend) {
  if (!friend) return;
  showToast(`${mp.active && state === 'playing' ? '📨 Invitando a la partida a' : '📨 Invitando a'} ${friend.tag}...`);
  const res = await sendDirectFriendInvite(friend, { map: selectedMap, diff: selectedDiff, fillBots: includeBots });
  if (res.error) { showToast('⚠️ ' + res.error); return; }
  const link = `${window.location.origin}${window.location.pathname}?room=${res.roomCode}`;
  if (navigator.clipboard) { try { await navigator.clipboard.writeText(link); } catch {} }
  showToast(`✔ Invitación enviada a ${friend.tag}${state === 'playing' ? ' · podrá entrar a esta partida' : ''}`);
  rebuildLobbySquad(lobbySubScreen === 'squad');
  if (lobbySubScreen === 'squad') renderSquadLobbyUI();
  if (!document.getElementById('friendsModal').classList.contains('hidden')) renderSocialModal();
}

function clearRemotePlayers() {
  for (const rp of remotePlayers.values()) {
    if (rp.mesh && rp.mesh.parent) rp.mesh.parent.remove(rp.mesh);
  }
  remotePlayers.clear();
}

function syncRemotePlayersWithMembers(members = mp.members) {
  if (state !== 'playing' || !mp.active || !Array.isArray(members)) return;
  const liveIds = new Set(members.map((m) => m.id).filter((id) => id && id !== mp.sessionId));
  const count = Math.max(1, members.length);
  members.forEach((member, index) => {
    if (!member?.id || member.id === mp.sessionId) return;
    const sx = (index - (count - 1) * 0.5) * 1.9;
    upsertRemotePlayer({
      id: member.id, tag: member.tag, skin: member.skin, vestCamo: member.vestCamo,
      headgear: member.headgear, wep: member.wep,
      x: sx, y: 0, z: 8, yaw: 0, hp: 100, downed: false, dead: false, bleedT: 30
    });
  });
  for (const [id, rp] of remotePlayers.entries()) {
    if (!liveIds.has(id)) {
      if (rp.mesh?.parent) rp.mesh.parent.remove(rp.mesh);
      remotePlayers.delete(id);
    }
  }
}

function packCurrentBotState() {
  return bots.map((b, index) => [
    b.id, Number.isInteger(b.defIndex) ? b.defIndex : index,
    +b.x.toFixed(2), +b.z.toFixed(2), +b.yaw.toFixed(2),
    b.lastAim ? 1 : 0, +(b.lastRel || 0).toFixed(2)
  ]);
}

function packCurrentZombieState() {
  return zombies.map((z) => {
    const vIdx = Math.max(0, ZOMBIE_VARIANTS.indexOf(z.variant));
    const sProg = z.strikeT > 0 ? +(1 - z.strikeT / (z.strikeDur || 0.54)).toFixed(2) : 0;
    return [z.id, vIdx, +z.x.toFixed(2), +z.y.toFixed(2), +z.z.toFixed(2), +z.yaw.toFixed(2), z.crawling ? 1 : 0, sProg, z.leapT > 0 ? 1 : 0, encodeSeveredMask(z.mesh?.userData?.severedParts)];
  });
}

function upsertRemotePlayer(data) {
  if (!data || !data.id || data.id === mp.sessionId) return;
  let rp = remotePlayers.get(data.id);
  if (!rp) {
    const mesh = createSwatCharacter(data.skin || 'woodland', '#34d399', data.headgear || 'helmet', data.vestCamo || 'blackops');
    equipCharacterWeapon(mesh, data.wep || 'm16a4');
    const nameplate = createPlayerNameplate(data.tag || 'AMIGO');
    mesh.add(nameplate);
    const sx = Number.isFinite(data.x) ? data.x : 0;
    const sy = Number.isFinite(data.y) ? data.y : 0;
    const sz = Number.isFinite(data.z) ? data.z : 8;
    mesh.position.set(sx, sy, sz);
    worldGroup.add(mesh);
    rp = {
      mesh, nameplate, id: data.id, tag: data.tag || 'AMIGO',
      x: sx, y: sy, z: sz, tx: sx, ty: sy, tz: sz,
      yaw: data.yaw || 0, tyaw: data.yaw || 0, pitch: 0, crouch: 0, aim: false, gnd: true,
      rel: 0, ins: 0, blt: 0, magDropped: false,
      hp: data.hp ?? 100, downed: !!data.downed, dead: !!data.dead, bleedT: data.bleedT ?? 30,
      wep: data.wep || 'm16a4', skin: data.skin || 'woodland', headgear: data.headgear || 'helmet',
      vestCamo: data.vestCamo || 'blackops',
      lastSeen: performance.now()
    };
    remotePlayers.set(data.id, rp);
  }
  if (rp.mesh.parent !== worldGroup) worldGroup.add(rp.mesh);
  if (data.tag) rp.tag = data.tag;
  if (data.vestCamo && data.vestCamo !== rp.vestCamo) {
    rp.vestCamo = data.vestCamo;
    setCharacterVestCamo(rp.mesh, rp.vestCamo);
  }
  if (data.wep && data.wep !== rp.wep) {
    rp.wep = data.wep;
    equipCharacterWeapon(rp.mesh, rp.wep);
  }
  if (Number.isFinite(data.x)) rp.tx = data.x;
  if (Number.isFinite(data.y)) rp.ty = data.y;
  if (Number.isFinite(data.z)) rp.tz = data.z;
  if (Number.isFinite(data.yaw)) rp.tyaw = data.yaw;
  rp.pitch = data.pitch ?? rp.pitch;
  rp.crouch = data.crouch ?? 0;
  rp.aim = !!data.aim;
  rp.gnd = data.gnd !== false;
  if (typeof data.rel === 'number') {
    if (data.rel <= 0.02) rp.magDropped = false;
    else if (data.rel > 0.18 && !rp.magDropped) {
      rp.magDropped = true;
      const rSpec = WEAPON_DB[rp.wep];
      if (rSpec?.magFbx) {
        dropEmptyMag(rSpec, rp.mesh?.userData?.currentWep?.userData?.magMesh || null);
      }
    }
    rp.rel = data.rel;
  }
  if (typeof data.ins === 'number') rp.ins = data.ins;
  if (typeof data.blt === 'number') rp.blt = data.blt;
  if (typeof data.hp === 'number') rp.hp = data.hp;
  if (typeof data.downed === 'boolean') rp.downed = data.downed;
  if (typeof data.dead === 'boolean') rp.dead = data.dead;
  if (typeof data.bleedT === 'number') rp.bleedT = data.bleedT;
  rp.lastSeen = performance.now();
  if (rp.nameplate) {
    rp.nameplate.position.y = rp.downed ? 0.95 : 2.15;
    updatePlayerNameplate(rp.nameplate, rp.tag, rp.hp, rp.downed, rp.dead, rp.bleedT);
  }
}

function startMatch(fromRemoteStart = false) {
  syncProfileToLocals();
  if (!fromRemoteStart && mp.active && mp.isHost) {
    broadcastMatchStart({ map: selectedMap, diff: selectedDiff, fillBots: true });
  }

  state = 'playing';
  clearWeaponStudio();
  clearRemotePlayers();
  document.body.classList.remove('spectating');
  document.body.classList.add('in-game');
  ['lobby', 'mapSelectScreen', 'squadLobbyScreen', 'armoryOverlay', 'lobbyShopOverlay', 'inventoryOverlay', 'profileModal', 'friendsModal', 'viewPlayerModal', 'settingsModal'].forEach((id) => {
    document.getElementById(id)?.classList.add('hidden');
  });
  document.getElementById('hud').classList.remove('hidden');
  if (lobbySquadGroup) { scene.remove(lobbySquadGroup); lobbySquadGroup = null; lobbyMembers = []; }

  buildMap(selectedMap);
  player.hp = player.maxHp = 100;
  player.downed = false; player.dead = false; player.downedBlend = 0;
  player.bleedT = player.maxBleedT = 30.0;
  player.revivingPeerId = null; player.reviveProg = 0; player.reviveHeld = false;
  player.beingRevivedProg = 0; player.beingRevivedBy = ''; player.beingRevivedTimer = 0;
  player.squadWipeT = 0;
  ['downedVignette', 'downedBanner', 'reviveNearBtn', 'squadWipeOverlay', 'spectatorBanner'].forEach((id) => {
    document.getElementById(id)?.classList.add('hidden');
  });
  player.coins = profile.naes;
  player.kills = 0; player.wave = 1;
  profile.partidas_jugadas++;
  if (1 > profile.ronda_maxima) profile.ronda_maxima = 1;
  saveCloudProfile(false);

  player.yaw = 0; player.pitch = 0; player.vy = 0; player.crouched = false; player.crouchBlend = 0;
  player.sprintToggle = false; player.autoRunLocked = false; player.sprinting = false;
  player.vx = 0; player.vz = 0; player.prevYaw = 0;
  player.frontView3P = false; player.frontOrbitYaw = 0;
  document.getElementById('tSprint')?.classList.remove('locked-run', 'active');
  document.getElementById('tCrouch')?.classList.remove('active');
  document.getElementById('tFrontCam')?.classList.remove('active');

  player.slots = [makeSlotWep(profile.primary), makeSlotWep(profile.secondary)];
  player.activeSlot = 0;

  player.char3d = createSwatCharacter(profile.skin, (SWAT_SKINS[profile.skin] || SWAT_SKINS.sas_black).badge, profile.headgear, profile.vestCamo);
  worldGroup.add(player.char3d);
  equipActiveWeapon();
  spawnBots();

  // En multijugador: separa el punto inicial de cada jugador y crea de inmediato a todos los compañeros reales!
  if (mp.active && Array.isArray(mp.members) && mp.members.length > 0) {
    const myId = mp.sessionId;
    const count = mp.members.length;
    const myIdx = Math.max(0, mp.members.findIndex((m) => m.id === myId));
    const mySpawnX = (myIdx - (count - 1) * 0.5) * 1.9;
    try { physics.playerBody.setNextKinematicTranslation({ x: mySpawnX, y: 1.05, z: 8 }); } catch {}
    for (let i = 0; i < count; i++) {
      const m = mp.members[i];
      if (!m || m.id === myId) continue;
      const sx = (i - (count - 1) * 0.5) * 1.9;
      upsertRemotePlayer({
        id: m.id, tag: m.tag, skin: m.skin, vestCamo: m.vestCamo, headgear: m.headgear, wep: m.wep,
        x: sx, y: 0, z: 8, yaw: 0, hp: 100, downed: false, dead: false, bleedT: 30
      });
    }
    mpStateSendAccum = 0.1; // Enviar mi posición real en el primer frame!
  }
  zombiesToSpawn = (selectedMap === 'range' || (mp.active && !mp.isHost)) ? 0 : Math.round(10 * DIFFICULTIES[selectedDiff].count);
  setView(viewMode);
  applyTouchLayout();
  updateHud();
}

function enterLobby() {
  state = 'lobby';
  mouse.down = false; mouse.right = false;
  clearWeaponStudio();
  clearRemotePlayers();
  document.body.classList.remove('in-game', 'spectating');
  document.exitPointerLock?.();
  player.downed = false; player.dead = false; player.squadWipeT = 0;
  ['hud', 'settingsModal', 'profileModal', 'friendsModal', 'viewPlayerModal', 'crosshair', 'frontCamBtn', 'downedVignette', 'downedBanner', 'reviveNearBtn', 'squadWipeOverlay', 'spectatorBanner'].forEach((id) => {
    document.getElementById(id)?.classList.add('hidden');
  });
  document.getElementById('scopeOverlay').classList.remove('show');
  document.body.classList.remove('view-3p');
  if (player.fpRig) { camPersp.remove(player.fpRig); player.fpRig = null; }
  if (player.fpArms) { camPersp.remove(player.fpArms); player.fpArms = null; }
  while (worldGroup.children.length) worldGroup.remove(worldGroup.children[0]);

  expLightT = 0;
  sun.position.set(14, 18, 22);
  sunTarget.position.set(0, 1.1, 0);
  sunTarget.updateMatrixWorld();
  buildLobbyEnvironment(worldGroup, scene);
  renderer.shadowMap.needsUpdate = true;

  saveCloudProfile(true);
  setLobbySubScreen(mp.active ? 'squad' : 'main');
}

function updateHud() {
  const cur = player.slots[player.activeSlot];
  const spec = cur ? WEAPON_DB[cur.id] : WEAPON_DB.ak47;
  const nameEl = document.getElementById('playerNameHud');
  if (nameEl) nameEl.textContent = prefs.playerName;
  document.getElementById('hpFill').style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
  document.getElementById('waveVal').textContent = player.wave;
  document.getElementById('zedVal').textContent = zombies.length + zombiesToSpawn;
  document.getElementById('killVal').textContent = player.kills;
  document.getElementById('coinVal').textContent = fmtNaes(player.coins) + ' N';
  const icoEl = document.getElementById('wepIcon');
  if (icoEl) icoEl.innerHTML = getWeaponIconSvg(spec);
  document.getElementById('wepAmmo').innerHTML = `${cur ? cur.mag : 0} <span>/ ${cur ? cur.res : 0}</span>`;
}

// ===== CARGADORES VACÍOS 3D REALES (CLONA EL CARGADOR EXACTO DEL ARMA, CAE AL SUELO, REBOTA Y DESAPARECE!) =====
const _droppedMagGeoRifle  = new THREE.BoxGeometry(0.032, 0.16, 0.068);
const _droppedMagGeoPistol = new THREE.BoxGeometry(0.022, 0.11, 0.034);
const _droppedMagGeoBox    = new THREE.BoxGeometry(0.11, 0.13, 0.08);
const _droppedMagMatDark   = new THREE.MeshStandardMaterial({ color: '#22262d', metalness: 0.65, roughness: 0.45 });
const _droppedMagMatBox    = new THREE.MeshStandardMaterial({ color: '#42542e', roughness: 0.72 });

function dropEmptyMag(spec, srcMagMesh = null) {
  // Asegurar espacio en fxParticles (si está lleno, quita la partícula más vieja para que el cargador siempre caiga!)
  if (fxParticles.length >= 76) {
    const oldP = fxParticles.shift();
    if (oldP?.mesh) worldGroup.remove(oldP.mesh);
  }

  let m = null;
  const wp = new THREE.Vector3();
  const wq = new THREE.Quaternion();
  const ws = new THREE.Vector3(1, 1, 1);

  // Si tenemos el magMesh 3D real (1ªP o 3ªP), clonamos literalmente ESE cargador en su posición y rotación exactas!
  if (srcMagMesh) {
    srcMagMesh.updateWorldMatrix(true, false);
    srcMagMesh.getWorldPosition(wp);
    srcMagMesh.getWorldQuaternion(wq);
    srcMagMesh.getWorldScale(ws);
    m = srcMagMesh.clone(true);
    m.visible = true;
    m.position.copy(wp);
    m.quaternion.copy(wq);
    m.scale.copy(ws);
  } else {
    const isLmg = spec.reloadStyle === 'lmg_belt';
    const isPistol = spec.slot === 2;
    const geo = isLmg ? _droppedMagGeoBox : (isPistol ? _droppedMagGeoPistol : _droppedMagGeoRifle);
    const mat = isLmg ? _droppedMagMatBox : _droppedMagMatDark;
    m = new THREE.Mesh(geo, mat);
    if (player.fpRig && viewMode === '1p') {
      player.fpRig.updateMatrixWorld(true);
      player.fpRig.getWorldPosition(wp);
      wq.copy(camPersp.quaternion);
    } else if (player.char3d) {
      wp.copy(player.char3d.position).add(new THREE.Vector3(0, 1.15, 0));
      wq.copy(player.char3d.quaternion);
    }
    m.position.copy(wp);
    m.quaternion.copy(wq);
  }

  worldGroup.add(m);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camPersp.quaternion);
  fxParticles.push({
    mesh: m,
    vx: right.x * (-0.35 + Math.random() * 0.75) + (player.vx || 0) * 0.22,
    vy: -0.45 + Math.random() * 0.35,
    vz: right.z * (-0.35 + Math.random() * 0.75) + (player.vz || 0) * 0.22,
    life: 5.5,
    maxLife: 5.5,
    bounce: true,
    isMag: true
  });
}

function _ss(t) { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); }
function _easeOut(t) { const x = Math.max(0, Math.min(1, t)); return 1 - (1 - x) * (1 - x) * (1 - x); }
function _jolt(t, center, width) {
  const u = (t - center) / width;
  if (u <= 0 || u >= 1) return 0;
  return Math.sin(u * Math.PI) * (1 - u * 0.45);
}

function applyWeaponSpecificReload(fpRig, spec, p, dt) {
  const wData = fpRig.userData.weapon?.userData || {};
  const lHand = fpRig.userData.lHand;
  const lRest = fpRig.userData.lHandRest;
  const lRestR = fpRig.userData.lHandRestRot;
  const rHand = fpRig.userData.rHand;
  const rRest = fpRig.userData.rHandRest;
  const rRestR = fpRig.userData.rHandRestRot;
  const magMesh = wData.magMesh;
  const magRest = wData.magRestPos;
  const topMesh = wData.topMesh;
  const topRest = wData.topRestRot;
  const beltMesh = wData.beltMesh;
  const beltRest = wData.beltRestPos;
  const barrelMesh = wData.barrelMesh;
  const barrelRest = wData.barrelRestRot;
  const boltHandle = wData.boltHandle;
  const boltRestP = wData.boltRestPos;
  const boltRestR = wData.boltRestRot;
  const invS = 1 / Math.max(0.0001, wData.normScale || 0.01);

  if (p <= 0 || p >= 1) {
    if (fpRig.userData.shellMesh) fpRig.userData.shellMesh.visible = false;
    lHand.position.copy(lRest);
    if (lRestR) lHand.rotation.copy(lRestR);
    if (rRest) rHand.position.copy(rRest);
    if (rRestR) rHand.rotation.copy(rRestR);
    if (magMesh && magRest) { magMesh.position.copy(magRest); magMesh.rotation.copy(wData.magRestRot); magMesh.visible = true; }
    if (topMesh && topRest) topMesh.rotation.copy(topRest);
    if (beltMesh && beltRest) { beltMesh.position.copy(beltRest); beltMesh.rotation.copy(wData.beltRestRot); beltMesh.visible = true; }
    if (barrelMesh && barrelRest && spec.reloadStyle === 'break_action') barrelMesh.rotation.copy(barrelRest);
    if (boltHandle && boltRestP && player.boltCycle <= 0) { boltHandle.position.copy(boltRestP); boltHandle.rotation.copy(boltRestR); }
    return { pos: [0, 0, 0], rot: [0, 0, 0] };
  }

  const style = spec.reloadStyle || 'rifle_mag';
  const mp = spec.magPos || [0, -0.07, 0];
  let wPos = [0, 0, 0], wRot = [0, 0, 0];
  if (lRestR) lHand.rotation.copy(lRestR);
  if (rRestR) rHand.rotation.copy(rRestR);

  if (style === 'rifle_mag' || style === 'bullpup_mag') {
    const isRock = (spec.id === 'ak47' || spec.id === 'vss');
    const isBull = (style === 'bullpup_mag');
    const env = _ss(Math.min(1, p / 0.12)) * _ss(Math.min(1, (1 - p) / 0.12));
    const slapJolt = _jolt(p, 0.64, 0.09);
    const boltJolt = _jolt(p, 0.84, 0.09);
    const pouchPos = new THREE.Vector3(-0.11, -0.34, 0.14); // Portacargador del chaleco / cinturón

    wPos = [
      -0.028 * env + boltJolt * 0.008,
      -0.036 * env + slapJolt * 0.022 - boltJolt * 0.008,
       0.032 * env - slapJolt * 0.010 + boltJolt * 0.026
    ];
    wRot = [
      -0.16 * env + slapJolt * 0.11 + boltJolt * 0.09,
       0.16 * env - boltJolt * 0.05,
      (isBull ? -0.38 : 0.34) * env + slapJolt * 0.06
    ];

    if (p < 0.26) {
      // 1) Mano izq agarra el cargador vacío, lo extrae y lo SUELTA AL SUELO (cae el modelo 3D real!)
      const k = p / 0.26;
      const reach = _ss(Math.min(1, k / 0.45));
      const pull  = _easeOut(Math.max(0, (k - 0.40) / 0.60));
      const drop  = pull * 0.14;
      lHand.position.set(
        THREE.MathUtils.lerp(lRest.x, mp[0] + 0.014, reach),
        THREE.MathUtils.lerp(lRest.y, mp[1] - drop, reach),
        THREE.MathUtils.lerp(lRest.z, mp[2] - (isRock ? pull * 0.03 : 0), reach)
      );
      lHand.rotation.set(reach * 0.35, -reach * 0.28, reach * 0.45);
      if (magMesh && magRest) {
        magMesh.position.y = magRest.y - drop * invS;
        if (isRock) magMesh.rotation.x = wData.magRestRot.x - pull * 0.45;
        if (k > 0.72 && player.reloadStageSfx < 1) {
          player.reloadStageSfx = 1;
          playMechSfx(370, 165, 0.07, 0.18);
          dropEmptyMag(spec, magMesh); // Suelta LITERALMENTE este cargador 3D en su posición actual!
        }
        magMesh.visible = player.reloadStageSfx < 1;
      }
    } else if (p < 0.44) {
      // 2) Mano izq baja vacía al bolsillo / portacargador del chaleco para sacar un cargador nuevo!
      const k = _ss((p - 0.26) / 0.18);
      if (magMesh) magMesh.visible = false;
      if (k > 0.65 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playMechSfx(260, 190, 0.05, 0.12); }
      lHand.position.lerpVectors(new THREE.Vector3(mp[0] + 0.014, mp[1] - 0.14, mp[2]), pouchPos, k);
      lHand.rotation.set(0.35 + k * 0.25, -0.28 - k * 0.20, 0.45);
    } else if (p < 0.70) {
      // 3) Saca el cargador NUEVO desde el bolsillo/portacargador, lo sube al pozo y lo encaja con golpe seco!
      const k = (p - 0.44) / 0.26;
      const up = _easeOut(Math.min(1, k / 0.78));
      const slap = k > 0.78 ? Math.sin(((k - 0.78) / 0.22) * Math.PI) : 0;
      if (k > 0.74 && player.reloadStageSfx < 3) {
        player.reloadStageSfx = 3;
        playMechSfx(490, 210, 0.09, 0.24);
      }
      const magTarget = new THREE.Vector3(mp[0] + 0.014, mp[1] + slap * 0.018, mp[2]);
      lHand.position.lerpVectors(pouchPos, magTarget, up);
      lHand.rotation.set(0.55 - up * 0.22, -0.42 + up * 0.14, 0.45);
      if (magMesh && magRest) {
        magMesh.visible = true;
        const dropY = (1 - up) * 0.30;
        const offX  = (1 - up) * (pouchPos.x - mp[0]);
        const offZ  = (1 - up) * (pouchPos.z - mp[2]);
        magMesh.position.set(magRest.x + offX * invS, magRest.y - dropY * invS, magRest.z - offZ * invS);
        if (isRock) magMesh.rotation.x = wData.magRestRot.x - (1 - up) * 0.45;
      }
    } else {
      // 4) Amartillado enérgico de la palanca de carga y regreso al guardamanos!
      if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); magMesh.rotation.copy(wData.magRestRot); }
      const k = (p - 0.70) / 0.30;
      if (k > 0.20 && player.reloadStageSfx < 4) { player.reloadStageSfx = 4; playMechSfx(680, 290, 0.07, 0.20); }
      if (k > 0.56 && player.reloadStageSfx < 5) { player.reloadStageSfx = 5; playMechSfx(840, 390, 0.06, 0.24); }
      const boltX = isRock ? 0.032 : -0.036;
      const boltY = 0.052;
      const boltZ = isBull ? -0.04 : 0.018;
      if (k < 0.24) {
        const u = _ss(k / 0.24);
        lHand.position.lerpVectors(new THREE.Vector3(mp[0] + 0.014, mp[1], mp[2]), new THREE.Vector3(boltX, boltY, boltZ), u);
        lHand.rotation.set(0.25, -0.35 * u, 0.55 * u);
      } else if (k < 0.68) {
        const u = (k - 0.24) / 0.44;
        const pull = u < 0.65 ? _easeOut(u / 0.65) : (1 - _easeOut((u - 0.65) / 0.35));
        lHand.position.set(boltX, boltY, boltZ + pull * 0.088);
        lHand.rotation.set(0.20 + pull * 0.18, -0.35, 0.55);
      } else {
        const u = _ss((k - 0.68) / 0.32);
        lHand.position.lerpVectors(new THREE.Vector3(boltX, boltY, boltZ), lRest, u);
        if (lRestR) lHand.rotation.set(THREE.MathUtils.lerp(0.20, lRestR.x, u), THREE.MathUtils.lerp(-0.35, lRestR.y, u), THREE.MathUtils.lerp(0.55, lRestR.z, u));
      }
    }

  } else if (style === 'lmg_belt') {
    // AMETRALLADORAS LIGERAS (M249 / M60):
    // 1) Levanta tapa superior -> 2) Barre cinta restante -> 3) Suelta caja vacía al suelo y golpea caja nueva ->
    // 4) Tiende cinta nueva -> 5) Cierra tapa de golpe (slam!) -> 6) Amartilla el cerrojo!
    const env = _ss(Math.min(1, p / 0.10)) * _ss(Math.min(1, (1 - p) / 0.10));
    const boxBump   = _jolt(p, 0.55, 0.08);
    const slamBump  = _jolt(p, 0.80, 0.08);
    const cockBump  = _jolt(p, 0.90, 0.07);
    wPos = [-0.022 * env, -0.042 * env + boxBump * 0.022 - slamBump * 0.026, 0.035 * env + cockBump * 0.022];
    wRot = [-0.14 * env + boxBump * 0.08 - slamBump * 0.14, 0.12 * env, 0.18 * env - slamBump * 0.06];
    let coverOpen = 0;

    if (p < 0.14) {
      const k = _ss(p / 0.14);
      coverOpen = k;
      if (k > 0.45 && player.reloadStageSfx < 1) { player.reloadStageSfx = 1; playMechSfx(440, 210, 0.09, 0.20); }
      lHand.position.lerpVectors(lRest, new THREE.Vector3(-0.02, 0.11 + k * 0.08, 0.09), k);
      lHand.rotation.set(-0.35 * k, 0.20 * k, 0.35 * k);
    } else if (p < 0.30) {
      coverOpen = 1.0;
      const k = _easeOut((p - 0.14) / 0.16);
      if (k > 0.30 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playMechSfx(560, 310, 0.08, 0.16); }
      lHand.position.set(-0.02 - k * 0.18, 0.11 + Math.sin(k * Math.PI) * 0.06 - k * 0.08, 0.07);
      lHand.rotation.set(-0.20, 0.35, 0.55 * k);
      if (beltMesh && beltRest) {
        beltMesh.visible = k < 0.85;
        beltMesh.position.set(beltRest.x - k * 0.20, beltRest.y + Math.sin(k * Math.PI) * 0.07 - k * 0.10, beltRest.z);
        beltMesh.rotation.z = k * 0.95;
      }
    } else if (p < 0.59) {
      coverOpen = 1.0;
      if (beltMesh) beltMesh.visible = false;
      const k = (p - 0.30) / 0.29;
      if (k > 0.22 && player.reloadStageSfx < 3) {
        player.reloadStageSfx = 3;
        playMechSfx(240, 115, 0.09, 0.20);
        dropEmptyMag(spec, magMesh);
      }
      if (k > 0.82 && player.reloadStageSfx < 4) { player.reloadStageSfx = 4; playMechSfx(390, 180, 0.10, 0.26); }
      const drop = k < 0.45 ? _easeOut(k / 0.45) * 0.24 : (1 - _easeOut((k - 0.45) / 0.55)) * 0.24;
      lHand.position.set(mp[0] - 0.02, mp[1] - drop, mp[2]);
      lHand.rotation.set(0.32, -0.25, 0.40);
      if (magMesh && magRest) {
        magMesh.visible = !(k > 0.38 && k < 0.54);
        magMesh.position.y = magRest.y - drop * invS;
      }
    } else if (p < 0.74) {
      coverOpen = 1.0;
      if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); }
      const k = _ss((p - 0.59) / 0.15);
      if (k > 0.45 && player.reloadStageSfx < 5) { player.reloadStageSfx = 5; playMechSfx(640, 410, 0.07, 0.17); }
      lHand.position.set(-0.14 + k * 0.13, 0.04 + k * 0.06, 0.07);
      lHand.rotation.set(-0.15, 0.25, 0.30 * (1 - k));
      if (beltMesh && beltRest) {
        beltMesh.visible = true;
        beltMesh.position.set(beltRest.x - (1 - k) * 0.15, beltRest.y - (1 - k) * 0.06, beltRest.z);
        beltMesh.rotation.z = (1 - k) * -0.55;
      }
    } else if (p < 0.86) {
      if (beltMesh && beltRest) { beltMesh.visible = true; beltMesh.position.copy(beltRest); beltMesh.rotation.copy(wData.beltRestRot); }
      const k = (p - 0.74) / 0.12;
      coverOpen = Math.max(0, 1 - _easeOut(k * 1.4));
      if (k > 0.45 && player.reloadStageSfx < 6) { player.reloadStageSfx = 6; playMechSfx(210, 88, 0.12, 0.28); }
      lHand.position.set(-0.01, 0.18 - _easeOut(k) * 0.09, 0.08);
      lHand.rotation.set(-0.28 * (1 - k), 0.15, 0.15);
    } else {
      // Amartillado final de LMG y regreso al guardamanos
      coverOpen = 0;
      const k = (p - 0.86) / 0.14;
      if (k > 0.25 && player.reloadStageSfx < 7) { player.reloadStageSfx = 7; playMechSfx(720, 340, 0.08, 0.22); }
      const pull = Math.sin(k * Math.PI) * 0.07;
      lHand.position.lerpVectors(new THREE.Vector3(-0.03, 0.04, 0.05 + pull), lRest, _ss(k));
    }
    if (topMesh && topRest) topMesh.rotation.x = topRest.x + coverOpen * 1.28;

  } else if (style === 'pistol_mag') {
    // PISTOLAS: 1) Suelta cargador real al piso -> 2) Mano izq baja al portacargador del cinturón ->
    // 3) Saca cargador NUEVO desde el bolsillo y lo mete en la empuñadura -> 4) Amartilla la corredera por encima!
    const slideY = (spec.slideTopY || 0.072) + 0.012;
    const slideZ = spec.grip[2] - 0.008;
    const magHeelX = spec.grip[0] + 0.006;
    const magHeelY = spec.grip[1] - 0.052;
    const magHeelZ = spec.grip[2] + 0.012;
    const pouchPos = new THREE.Vector3(-0.10, -0.32, 0.14);
    const slapBump = _jolt(p, 0.62, 0.09);
    const snapBump = _jolt(p, 0.85, 0.09);

    if (p < 0.24) {
      const k = p / 0.24;
      const tilt = _ss(Math.min(1, k / 0.50));
      const drop = _easeOut(Math.max(0, (k - 0.25) / 0.75)) * 0.11;
      wRot = [0.22 * tilt, -0.18 * tilt, 0.44 * tilt];
      wPos = [-0.018 * tilt, 0.018 * tilt, 0.022 * tilt];
      lHand.position.lerpVectors(lRest, new THREE.Vector3(-0.06, -0.18, 0.08), tilt);
      lHand.rotation.set(0.18 + tilt * 0.30, -tilt * 0.25, tilt * 0.35);
      if (magMesh && magRest) {
        magMesh.position.y = magRest.y - drop * invS;
        magMesh.position.z = magRest.z - drop * 0.28 * invS;
        if (k > 0.60 && player.reloadStageSfx < 1) {
          player.reloadStageSfx = 1;
          playMechSfx(450, 195, 0.06, 0.18);
          dropEmptyMag(spec, magMesh); // Cae el cargador 3D real de la pistola al suelo!
        }
        magMesh.visible = player.reloadStageSfx < 1;
      }
    } else if (p < 0.42) {
      // Mano izquierda baja al bolsillo/portacargador del cinturón a buscar uno nuevo
      const k = _ss((p - 0.24) / 0.18);
      wRot = [0.22, -0.18, 0.44];
      wPos = [-0.018, 0.018, 0.022];
      if (magMesh) magMesh.visible = false;
      if (k > 0.65 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playMechSfx(270, 190, 0.05, 0.12); }
      lHand.position.lerpVectors(new THREE.Vector3(-0.06, -0.18, 0.08), pouchPos, k);
      lHand.rotation.set(0.48, -0.35, 0.42);
    } else if (p < 0.68) {
      // Saca el cargador nuevo del bolsillo y lo empuja firme dentro del mango de la pistola!
      const k = (p - 0.42) / 0.26;
      const seat = _easeOut(Math.min(1, k / 0.78));
      if (k > 0.74 && player.reloadStageSfx < 3) { player.reloadStageSfx = 3; playMechSfx(570, 260, 0.07, 0.24); }
      wRot = [0.22 + slapBump * 0.11, -0.18, 0.44 + slapBump * 0.06];
      wPos = [-0.018, 0.018 + slapBump * 0.022, 0.022 - slapBump * 0.008];
      const heelPos = new THREE.Vector3(magHeelX + 0.012, magHeelY + slapBump * 0.015, magHeelZ);
      lHand.position.lerpVectors(pouchPos, heelPos, seat);
      lHand.rotation.set(0.46 - slapBump * 0.12, -0.25, 0.42);
      if (magMesh && magRest) {
        magMesh.visible = true;
        const drop = (1 - seat) * 0.24;
        const offX = (1 - seat) * (pouchPos.x - magHeelX);
        magMesh.position.set(magRest.x + offX * invS, magRest.y - drop * invS, magRest.z - drop * 0.28 * invS);
      }
    } else if (p < 0.92) {
      if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); }
      const k = (p - 0.68) / 0.24;
      const rackPos = new THREE.Vector3(0.006, slideY, slideZ);
      if (k < 0.26) {
        const u = _ss(k / 0.26);
        wRot = [THREE.MathUtils.lerp(0.22, 0.06, u), THREE.MathUtils.lerp(-0.18, 0.10, u), THREE.MathUtils.lerp(0.44, 0.26, u)];
        wPos = [THREE.MathUtils.lerp(-0.018, -0.010, u), THREE.MathUtils.lerp(0.018, 0.006, u), THREE.MathUtils.lerp(0.022, 0.012, u)];
        lHand.position.lerpVectors(new THREE.Vector3(magHeelX + 0.012, magHeelY, magHeelZ), rackPos, u);
        lHand.rotation.set(THREE.MathUtils.lerp(0.46, -0.28, u), THREE.MathUtils.lerp(-0.25, 0.28, u), THREE.MathUtils.lerp(0.42, 1.38, u));
      } else if (k < 0.72) {
        const u = _easeOut((k - 0.26) / 0.46);
        if (u > 0.14 && player.reloadStageSfx < 4) { player.reloadStageSfx = 4; playMechSfx(810, 410, 0.055, 0.20); }
        const pull = u * 0.028;
        wRot = [0.06 + u * 0.07, 0.10, 0.26];
        wPos = [-0.010, 0.006, 0.012 + pull * 0.45];
        lHand.position.set(0.006, slideY, slideZ + pull);
        lHand.rotation.set(-0.28 + u * 0.12, 0.28, 1.38);
      } else {
        const u = _easeOut((k - 0.72) / 0.28);
        if (u > 0.08 && player.reloadStageSfx < 5) { player.reloadStageSfx = 5; playMechSfx(960, 450, 0.055, 0.25); }
        const snap = (1 - u) * 0.028;
        wRot = [0.06 + snap * 2.2 - snapBump * 0.07, 0.10 * (1 - u), 0.26 * (1 - u * 0.5)];
        wPos = [-0.010 * (1 - u), 0.006 * (1 - u) + snapBump * 0.006, 0.012 * (1 - u) - snapBump * 0.016];
        lHand.position.set(0.006, slideY + u * 0.008, slideZ + snap);
        lHand.rotation.set(-0.16, 0.28 * (1 - u), THREE.MathUtils.lerp(1.38, 0.65, u));
      }
    } else {
      if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); }
      const k = _ss((p - 0.92) / 0.08);
      wRot = [0.02 * (1 - k), 0, 0.12 * (1 - k)];
      wPos = [0, 0, 0];
      lHand.position.lerpVectors(new THREE.Vector3(0.006, slideY, slideZ), lRest, k);
      if (lRestR) lHand.rotation.set(THREE.MathUtils.lerp(-0.16, lRestR.x, k), THREE.MathUtils.lerp(0, lRestR.y, k), THREE.MathUtils.lerp(0.65, lRestR.z, k));
    }

  } else if (style === 'p90_top') {
    const env = _ss(Math.min(1, p / 0.14)) * _ss(Math.min(1, (1 - p) / 0.14));
    const slapBump = _jolt(p, 0.68, 0.10);
    wRot = [-0.14 * env - slapBump * 0.09, 0.18 * env, -0.28 * env];
    wPos = [-0.02 * env, -0.05 * env - slapBump * 0.022, 0.03 * env];
    if (p < 0.34) {
      const k = _easeOut(p / 0.34);
      if (k > 0.35 && player.reloadStageSfx < 1) { player.reloadStageSfx = 1; playMechSfx(390, 195, 0.07, 0.18); dropEmptyMag(spec, magMesh); }
      lHand.position.set(THREE.MathUtils.lerp(lRest.x, -0.02, k), THREE.MathUtils.lerp(lRest.y, 0.08 + k * 0.11, k), THREE.MathUtils.lerp(lRest.z, -0.02, k));
      lHand.rotation.set(-0.28 * k, 0.22 * k, 0.40 * k);
      if (magMesh && magRest) {
        magMesh.visible = k < 0.85;
        magMesh.position.y = magRest.y + Math.max(0, (k - 0.25) / 0.75) * 0.16 * invS;
      }
    } else if (p < 0.74) {
      const k = _easeOut((p - 0.34) / 0.40);
      const lift = (1 - Math.min(1, k * 1.15)) * 0.16;
      if (k > 0.82 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playMechSfx(520, 240, 0.09, 0.24); }
      lHand.position.set(-0.02, 0.08 + lift - slapBump * 0.018, -0.02);
      lHand.rotation.set(-0.22, 0.18, 0.35);
      if (magMesh && magRest) {
        magMesh.visible = k > 0.12;
        magMesh.position.y = magRest.y + lift * invS;
      }
    } else {
      const k = (p - 0.74) / 0.26;
      if (magMesh && magRest) { magMesh.visible = true; magMesh.position.copy(magRest); }
      if (k > 0.28 && player.reloadStageSfx < 3) { player.reloadStageSfx = 3; playMechSfx(690, 340, 0.06, 0.20); }
      const pull = Math.sin(k * Math.PI) * 0.06;
      lHand.position.lerpVectors(new THREE.Vector3(-0.02, 0.06, -0.02 + pull), lRest, _ss(k));
    }

  } else if (style === 'pump_shell') {
    const shMesh = fpRig.userData.shellMesh;
    const sr = player.shellReload;
    if (sr && sr.stage === 'pump') {
      const k = Math.min(1, sr.t / sr.dur);
      const pump = Math.sin(k * Math.PI) * 0.105;
      if (shMesh) shMesh.visible = false;
      wRot = [0.10 * (1 - k) + pump * 0.5, 0.05 * (1 - k), -0.25 * (1 - k)];
      wPos = [0, 0, pump * 0.22];
      lHand.position.set(lRest.x, lRest.y, lRest.z + pump);
    } else {
      const k = sr ? Math.min(1, sr.t / sr.dur) : p;
      const push = _easeOut(k < 0.65 ? k / 0.65 : (1 - (k - 0.65) / 0.35));
      const bump = _jolt(k, 0.62, 0.22);
      if (shMesh) shMesh.visible = k < 0.68;
      wRot = [0.24 + bump * 0.06, 0.10, -0.62 - bump * 0.05];
      wPos = [-0.03, -0.035 + bump * 0.012, 0.045];
      lHand.position.set(-0.025, -0.145 + push * 0.115, 0.055 - push * 0.025);
      lHand.rotation.set(0.35 * push, -0.28, 0.42);
    }

  } else if (style === 'break_action') {
    let openAng = 0;
    if (p < 0.20) {
      openAng = _easeOut(p / 0.20);
      if (p > 0.12 && player.reloadStageSfx < 1) {
        player.reloadStageSfx = 1;
        playMechSfx(420, 180, 0.08, 0.20);
        ejectShellCasing(true); ejectShellCasing(true);
      }
    } else if (p < 0.78) {
      openAng = 1.0;
      if (p > 0.42 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playShellClickSfx(false); }
      if (p > 0.65 && player.reloadStageSfx < 3) { player.reloadStageSfx = 3; playShellClickSfx(false); }
    } else {
      openAng = 1 - _easeOut((p - 0.78) / 0.22);
      if (p > 0.88 && player.reloadStageSfx < 4) { player.reloadStageSfx = 4; playMechSfx(280, 120, 0.10, 0.26); }
    }
    const snapClose = _jolt(p, 0.90, 0.10);
    if (barrelMesh && barrelRest) barrelMesh.rotation.x = barrelRest.x + openAng * 0.78;
    wRot = [0.16 * openAng - snapClose * 0.14, 0.10 * openAng, -0.24 * openAng];
    const insert = (p > 0.22 && p < 0.76) ? Math.sin(((p - 0.22) / 0.54) * Math.PI * 2) * 0.065 : 0;
    lHand.position.set(lRest.x - 0.03 * openAng, lRest.y + 0.04 * openAng + insert, lRest.z + 0.08 * openAng);
    lHand.rotation.set(0.28 * openAng, -0.22 * openAng, 0.35 * openAng);

  } else if (style === 'revolver') {
    let cylOpen = 0;
    if (p < 0.20) {
      cylOpen = _easeOut(p / 0.20);
      if (p > 0.12 && player.reloadStageSfx < 1) {
        player.reloadStageSfx = 1;
        playMechSfx(580, 310, 0.07, 0.18);
        ejectShellCasing(false); ejectShellCasing(false);
      }
    } else if (p < 0.78) {
      cylOpen = 1.0;
      if (p > 0.52 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playMechSfx(740, 420, 0.07, 0.20); }
    } else {
      cylOpen = 1 - _easeOut((p - 0.78) / 0.22);
      if (p > 0.86 && player.reloadStageSfx < 3) { player.reloadStageSfx = 3; playMechSfx(620, 260, 0.08, 0.24); }
    }
    const snapCyl = _jolt(p, 0.88, 0.10);
    wRot = [0.18 * cylOpen, -0.12 * cylOpen, -0.58 * cylOpen + snapCyl * 0.18];
    if (magMesh && magRest) {
      magMesh.position.x = magRest.x + cylOpen * 0.035 * invS;
      magMesh.rotation.z = wData.magRestRot.z + (p > 0.45 && p < 0.78 ? (p - 0.45) * 18 : 0);
    }
    const loadWave = (p > 0.22 && p < 0.74) ? Math.sin(((p - 0.22) / 0.52) * Math.PI) : 0;
    lHand.position.set(lRest.x - 0.06 * cylOpen, lRest.y + 0.055 * loadWave, lRest.z - 0.03 * cylOpen);
    lHand.rotation.set(0.25 * cylOpen, -0.30 * cylOpen, 0.45 * cylOpen);

  } else if (style === 'minigun_drum') {
    const tilt = Math.sin(p * Math.PI);
    const bump = _jolt(p, 0.62, 0.10);
    if (p > 0.24 && player.reloadStageSfx < 1) { player.reloadStageSfx = 1; playMechSfx(240, 110, 0.10, 0.22); }
    if (p > 0.62 && player.reloadStageSfx < 2) { player.reloadStageSfx = 2; playMechSfx(360, 160, 0.11, 0.26); }
    wRot = [-0.14 * tilt + bump * 0.08, 0.10 * tilt, 0.22 * tilt];
    wPos = [0, bump * 0.02, 0];
    lHand.position.set(lRest.x - 0.05 * tilt, lRest.y - 0.19 * tilt, lRest.z + 0.04 * tilt);
    if (barrelMesh && p > 0.68) barrelMesh.rotation.z += dt * 24;
  }

  return { pos: wPos, rot: wRot };
}

// ===== ANIMACIÓN DE CERROJO (BOLT-ACTION) PARA FRANCOTIRADOR AWP TRAS CADA DISPARO =====
function applyBoltCycleAnim(fpRig, spec, bcProg) {
  const wData = fpRig.userData.weapon?.userData || {};
  const rHand = fpRig.userData.rHand;
  const rRest = fpRig.userData.rHandRest;
  const boltHandle = wData.boltHandle;
  const boltRestP = wData.boltRestPos;
  const boltRestR = wData.boltRestRot;

  if (bcProg <= 0 || bcProg >= 1 || !rRest) {
    if (rRest) rHand.position.copy(rRest);
    if (boltHandle && boltRestP) { boltHandle.position.copy(boltRestP); boltHandle.rotation.copy(boltRestR); }
    return { pos: [0, 0, 0], rot: [0, 0, 0] };
  }

  // bcProg 0..1: 0..0.20 sube mano y levanta cerrojo -> 0.20..0.52 jala atrás (expulsa casquillo!) -> 0.52..0.82 empuja adelante y bloquea -> 0.82..1.0 vuelve al gatillo
  let lift = 0, pull = 0;
  if (bcProg < 0.22) {
    lift = bcProg / 0.22;
    if (bcProg > 0.14 && player.boltSfxDone < 1) { player.boltSfxDone = 1; playMechSfx(680, 420, 0.06, 0.18); }
  } else if (bcProg < 0.50) {
    lift = 1.0;
    pull = (bcProg - 0.22) / 0.28;
    if (bcProg > 0.42 && player.boltSfxDone < 2) {
      player.boltSfxDone = 2;
      playMechSfx(520, 260, 0.07, 0.20);
      ejectShellCasing(false); // Expulsa casquillo .338 de latón!
    }
  } else if (bcProg < 0.78) {
    const k = (bcProg - 0.50) / 0.28;
    lift = 1.0 - Math.max(0, (k - 0.65) / 0.35);
    pull = 1.0 - Math.min(1, k / 0.70);
    if (bcProg > 0.70 && player.boltSfxDone < 3) { player.boltSfxDone = 3; playMechSfx(760, 380, 0.08, 0.22); }
  } else {
    lift = 0; pull = 0;
  }

  const tilt = Math.sin(bcProg * Math.PI);
  const boltTarget = new THREE.Vector3(0.042, 0.014 + lift * 0.025, 0.145 + pull * 0.095);
  if (bcProg < 0.14) {
    rHand.position.lerpVectors(rRest, boltTarget, bcProg / 0.14);
  } else if (bcProg > 0.80) {
    rHand.position.lerpVectors(boltTarget, rRest, (bcProg - 0.80) / 0.20);
  } else {
    rHand.position.copy(boltTarget);
  }

  if (boltHandle && boltRestP) {
    boltHandle.rotation.z = boltRestR.z + lift * 1.15;
    boltHandle.position.z = boltRestP.z + pull * 0.095;
  }

  return {
    pos: [-0.015 * tilt, -0.012 * tilt, 0.02 * pull],
    rot: [0.06 * tilt, 0.05 * tilt, 0.20 * tilt]
  };
}

// ===== TIENDA Y AJUSTES =====
function toggleSettings() {
  const modal = document.getElementById('settingsModal');
  if (state === 'settings') {
    modal.classList.add('hidden');
    state = settingsPrevState;
    if (state === 'playing') document.body.classList.add('in-game');
    return;
  }
  settingsPrevState = state;
  state = 'settings';
  mouse.down = false; mouse.right = false;
  document.body.classList.remove('in-game');
  document.getElementById('scopeOverlay').classList.remove('show');
  document.exitPointerLock?.();

  document.getElementById('sensSlider').value = prefs.sens;
  document.getElementById('sensVal').textContent = prefs.sens.toFixed(1) + 'x';
  document.getElementById('volSlider').value = prefs.vol;
  document.getElementById('volVal').textContent = Math.round(prefs.vol * 100) + '%';
  document.getElementById('brightSlider').value = prefs.bright;
  document.getElementById('brightVal').textContent = Math.round(prefs.bright * 100) + '%';
  document.getElementById('forceTouchChk').checked = prefs.forceTouch;
  document.querySelectorAll('#setViewPick .hbtn').forEach(x => x.style.borderColor = x.dataset.sview === viewMode ? '#10b981' : '');
  syncSettingsButtonsUI();
  syncFullscreenBtns();
  modal.classList.remove('hidden');
}

document.getElementById('sensSlider').addEventListener('input', (e) => {
  prefs.sens = parseFloat(e.target.value);
  localStorage.setItem('nxs3d_sens', String(prefs.sens));
  document.getElementById('sensVal').textContent = prefs.sens.toFixed(1) + 'x';
});
document.getElementById('volSlider').addEventListener('input', (e) => {
  prefs.vol = parseFloat(e.target.value);
  localStorage.setItem('nxs3d_vol', String(prefs.vol));
  document.getElementById('volVal').textContent = Math.round(prefs.vol * 100) + '%';
});
document.getElementById('brightSlider').addEventListener('input', (e) => {
  prefs.bright = parseFloat(e.target.value);
  localStorage.setItem('nxs3d_bright', String(prefs.bright));
  renderer.toneMappingExposure = prefs.bright;
  document.getElementById('brightVal').textContent = Math.round(prefs.bright * 100) + '%';
});
document.getElementById('forceTouchChk').addEventListener('change', (e) => {
  prefs.forceTouch = e.target.checked;
  localStorage.setItem('nxs3d_force_touch', prefs.forceTouch ? '1' : '0');
  syncTouchVisibility();
  applyTouchLayout();
});
document.getElementById('setViewPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sview]'); if (!b) return;
  setView(b.dataset.sview);
});
document.getElementById('setFpsPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fps]'); if (!b) return;
  const target = parseInt(b.dataset.fps, 10) || 60;
  if (!deviceCaps.fps[target]) {
    probeDisplayRefreshRate();
    showToast(`🔒 No soportado: tu pantalla corre a ${deviceCaps.detectedHz} Hz (máx. ${deviceCaps.fps[60] ? 60 : 30} FPS)`);
    return;
  }
  prefs.fpsCap = target;
  localStorage.setItem('nxs3d_fps', String(prefs.fpsCap));
  syncSettingsButtonsUI();
  showToast('⚡ FPS máximos: ' + target + ' FPS');
});
document.getElementById('setResPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-res]'); if (!b) return;
  const rk = b.dataset.res;
  if (deviceCaps.res[rk] === false) {
    showToast('🔒 Resolución ' + (b.dataset.label || rk) + ' bloqueada: tu dispositivo no la soporta');
    return;
  }
  applyResolutionScale(parseFloat(rk));
  syncSettingsButtonsUI();
  showToast('📺 Resolución 3D: ' + (b.dataset.label || rk));
});
document.getElementById('setGfxPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-gfx]'); if (!b) return;
  const gk = b.dataset.gfx;
  if (!deviceCaps.gfx[gk]) {
    showToast('🔒 Texturas ' + (b.dataset.label || gk) + ' bloqueadas: requiere más RAM / GPU WebGL2');
    return;
  }
  applyGraphicsQuality(gk);
  syncSettingsButtonsUI();
  showToast('🖼️ Texturas 3D: ' + (b.dataset.label || gk));
});
document.getElementById('playerNameInput').addEventListener('input', (e) => {
  const val = e.target.value.trim().slice(0, 16) || 'OPERADOR';
  prefs.playerName = val;
  profile.tag = val;
  saveCloudProfile(false);
  const el = document.getElementById('playerNameHud');
  if (el) el.textContent = val;
  const ln = document.getElementById('lobbyPlayerName');
  if (ln) ln.textContent = val;
});
document.getElementById('setFilterPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-flt]'); if (!b) return;
  applyVisualFilter(b.dataset.flt);
  syncSettingsButtonsUI();
  showToast('🎨 Filtro: ' + b.textContent);
});
document.getElementById('openEditorBtn').onclick = openControlsEditor;
document.getElementById('setFsBtn').onclick = toggleFullscreen;
document.getElementById('closeSettingsBtn').onclick = toggleSettings;

window.addEventListener('resize', () => {
  syncViewportSize(true);
  applyTouchLayout();
  if (state === 'lobby') positionLobbyCamera();
});
window.addEventListener('orientationchange', () => {
  setTimeout(() => { syncViewportSize(true); applyTouchLayout(); }, 240);
});

window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (isEditingControls) { if (e.code === 'Escape') closeControlsEditor(false); return; }
  if (e.code === 'KeyP') { toggleSettings(); return; }
  if (state !== 'playing') return;
  if (e.code === 'KeyE') { if (player.revivingPeerId || !document.getElementById('reviveNearBtn')?.classList.contains('hidden')) { player.reviveHeld = true; } return; }
  if (state !== 'playing') return;
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyI' || e.code === 'KeyY') { if (player.reloading <= 0) player.inspectT = 2.6; }
  if (e.code === 'Digit1' && player.slots[0]) {
    if (player.downed || player.dead) { if (player.downed) showToast('🔫 Solo puedes usar pistola estando derribado'); }
    else { player.activeSlot = 0; equipActiveWeapon(); }
  }
  if (e.code === 'Digit2' && player.slots[1] && !player.dead) { player.activeSlot = 1; equipActiveWeapon(); }
  if (e.code === 'KeyQ') {
    if (player.downed || player.dead) { if (player.downed) showToast('🔫 Solo puedes usar pistola estando derribado'); }
    else { player.activeSlot = player.activeSlot === 0 ? 1 : 0; equipActiveWeapon(); }
  }
  if (e.code === 'F5' || e.code === 'Tab') { e.preventDefault(); setView(viewMode === '1p' ? '3p' : viewMode === '3p' ? '2d' : '1p'); }
  if (e.code === 'KeyV') doShove();
  if (e.code === 'KeyC' || e.code === 'ControlLeft') { if (!e.repeat) toggleCrouch(); }
  if (e.code === 'KeyF' && viewMode === '3p') { if (!e.repeat) toggleFrontView3P(); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

function getLookSensScale() {
  const cur = player.slots[player.activeSlot];
  const spec = cur ? WEAPON_DB[cur.id] : WEAPON_DB.ak47;
  return prefs.sens / (1 + player.ads * ((spec.adsZoom || 1.3) - 1) * 0.72);
}

canvas.addEventListener('mousedown', (e) => {
  if (isEditingControls) return;
  if (state === 'lobby') {
    if (weaponStudioGroup) { weaponStudioDrag.active = true; weaponStudioDrag.x = e.clientX; weaponStudioDrag.y = e.clientY; }
    else { lobbyDrag.active = true; lobbyDrag.x = e.clientX; }
    return;
  }
  if (state !== 'playing') return;
  if (viewMode !== '2d' && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
  if (e.button === 0) { mouse.down = true; fireWeapon(); }
  if (e.button === 2) mouse.right = true;
});
window.addEventListener('mouseup', (e) => {
  lobbyDrag.active = false; weaponStudioDrag.active = false;
  if (e.button === 0) mouse.down = false;
  if (e.button === 2) mouse.right = false;
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (isEditingControls) return;
  if (state === 'lobby') {
    if (weaponStudioDrag.active && weaponStudioGroup) {
      weaponStudioDrag.rotY += (e.clientX - weaponStudioDrag.x) * 0.011;
      weaponStudioDrag.rotX = Math.max(-0.55, Math.min(0.55, weaponStudioDrag.rotX + (e.clientY - weaponStudioDrag.y) * 0.008));
      weaponStudioDrag.x = e.clientX; weaponStudioDrag.y = e.clientY;
      return;
    }
    if (lobbyDrag.active) {
      lobbyDrag.rotY += (e.clientX - lobbyDrag.x) * 0.01;
      lobbyDrag.x = e.clientX;
      return;
    }
  }
  if (state !== 'playing' || viewMode === '2d') return;
  if (document.pointerLockElement === canvas) {
    const s = 0.0022 * getLookSensScale();
    if (viewMode === '3p' && player.frontView3P) {
      player.frontOrbitYaw -= e.movementX * s * 1.4;
    } else {
      player.yaw -= e.movementX * s;
    }
    player.pitch = Math.max(-1.48, Math.min(1.38, player.pitch - e.movementY * s));
  }
});

// ===== CONTROLES TÁCTILES MULTI-TOUCH (PERMITE MOVER CÁMARA Y CONTROLAR RETROCESO MIENTRAS DISPARAS!) =====
const stick = document.getElementById('moveStick');
const knob = document.getElementById('moveKnob');
const fireBtn = document.getElementById('tFire');
const adsBtn = document.getElementById('tAds');
let sid = null, lookId = null, lx = 0, ly = 0;
let fireTouchId = null, flx = 0, fly = 0;

function applyTouchLookDelta(dx, dy) {
  if (state === 'lobby') {
    if (weaponStudioGroup) {
      weaponStudioDrag.rotY += dx * 0.014;
      weaponStudioDrag.rotX = Math.max(-0.55, Math.min(0.55, weaponStudioDrag.rotX + dy * 0.010));
    } else {
      lobbyDrag.rotY += dx * 0.012;
    }
  } else if (state === 'playing' && viewMode !== '2d') {
    const sc = getLookSensScale();
    if (viewMode === '3p' && player.frontView3P) {
      player.frontOrbitYaw -= dx * 0.0075;
    } else {
      player.yaw -= dx * 0.0054 * sc;
    }
    player.pitch = Math.max(-1.46, Math.min(1.30, player.pitch - dy * 0.0046 * sc));
  }
}

const sprintBtnEl = document.getElementById('tSprint');
stick.addEventListener('touchstart', (e) => {
  if (isEditingControls) return;
  e.preventDefault();
  // Al tocar el joystick de nuevo, se desactiva la carrera fija automática!
  if (player.autoRunLocked) {
    player.autoRunLocked = false;
    player.sprintToggle = false;
    syncSprintBtnUI();
  }
  sid = e.changedTouches[0].identifier;
}, { passive: false });
stick.addEventListener('touchmove', (e) => {
  if (isEditingControls) return;
  e.preventDefault();
  for (const t of e.changedTouches) if (t.identifier === sid) {
    const r = stick.getBoundingClientRect();
    const dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    const maxR = r.width * 0.36;
    const len = Math.min(maxR, Math.hypot(dx, dy)), a = Math.atan2(dy, dx);
    knob.style.transform = `translate(${Math.cos(a) * len}px, ${Math.sin(a) * len}px)`;
    touchMove.x = (Math.cos(a) * len) / maxR;
    touchMove.y = (Math.sin(a) * len) / maxR;

    // SOLO bloquea carrera automática si tu DEDO entra deliberadamente dentro del botón #tSprint (NUNCA al tocar el borde superior del joystick!)
    if (sprintBtnEl) {
      const sr = sprintBtnEl.getBoundingClientRect();
      const scx = sr.left + sr.width * 0.5, scy = sr.top + sr.height * 0.5;
      const hitR = sr.width * 0.50;
      if (Math.hypot(t.clientX - scx, t.clientY - scy) <= hitR && !player.autoRunLocked) {
        player.autoRunLocked = true;
        player.sprintToggle = false;
        if (player.crouched) toggleCrouch(false);
        syncSprintBtnUI();
      }
    }
  }
}, { passive: false });
stick.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) if (t.identifier === sid) {
    sid = null; touchMove.x = touchMove.y = 0; knob.style.transform = '';
  }
});
stick.addEventListener('touchcancel', () => { sid = null; touchMove.x = touchMove.y = 0; knob.style.transform = ''; });

// Multi-touch cámara en cualquier zona libre de la pantalla (incluso con otro dedo presionando DISPARAR!)
canvas.addEventListener('touchstart', (e) => {
  if (isEditingControls) return;

  for (const t of e.changedTouches) {
    if (lookId === null && t.identifier !== sid && t.identifier !== fireTouchId) {
      lookId = t.identifier; lx = t.clientX; ly = t.clientY;
    }
  }
});
canvas.addEventListener('touchmove', (e) => {
  if (isEditingControls) return;
  for (const t of e.changedTouches) {
    if (t.identifier === lookId) {
      applyTouchLookDelta(t.clientX - lx, t.clientY - ly);
      lx = t.clientX; ly = t.clientY;
    }
  }
});
canvas.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null;
});
canvas.addEventListener('touchcancel', () => { lookId = null; });

// Botón DISPARAR con arrastre de cámara integrado (bajas el dedo sobre DISPARAR para controlar el retroceso!)
fireBtn.addEventListener('touchstart', (e) => {
  if (isEditingControls) return;
  e.preventDefault();
  const t = e.changedTouches[0];
  fireTouchId = t.identifier;
  flx = t.clientX; fly = t.clientY;
  mouse.down = true;
  fireWeapon();
}, { passive: false });
fireBtn.addEventListener('touchmove', (e) => {
  if (isEditingControls) return;
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === fireTouchId) {
      applyTouchLookDelta(t.clientX - flx, t.clientY - fly);
      flx = t.clientX; fly = t.clientY;
    }
  }
}, { passive: false });
const endFireTouch = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === fireTouchId) {
      fireTouchId = null;
      mouse.down = false;
    }
  }
};
fireBtn.addEventListener('touchend', endFireTouch);
fireBtn.addEventListener('touchcancel', endFireTouch);

adsBtn.addEventListener('touchstart', (e) => {
  if (isEditingControls) return;
  e.preventDefault();
  const c = player.slots[player.activeSlot];
  if (c && WEAPON_DB[c.id]?.canAds === false) {
    showToast('🚫 Esta arma solo dispara desde la cadera');
    mouse.right = false; adsBtn.classList.remove('active'); return;
  }
  mouse.right = !mouse.right;
  if (mouse.right && player.frontView3P) toggleFrontView3P(false);
  adsBtn.classList.toggle('active', mouse.right);
}, { passive: false });
document.getElementById('tReload').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); startReload(); }, { passive: false });
document.getElementById('tJump').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); if (player.crouched) { toggleCrouch(false); return; } if (player.grounded) player.vy = 8.4; }, { passive: false });
document.getElementById('tCrouch').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); toggleCrouch(); }, { passive: false });
document.getElementById('tSprint').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); toggleSprint(); }, { passive: false });
document.getElementById('tFrontCam').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); toggleFrontView3P(); }, { passive: false });
document.getElementById('tSwitch').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); if (player.downed || player.dead) { if (player.downed) showToast('🔫 Solo puedes usar pistola estando derribado'); return; } player.activeSlot = player.activeSlot === 0 ? 1 : 0; equipActiveWeapon(); }, { passive: false });
document.getElementById('tInspect').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); if (player.reloading <= 0 && !player.shellReload) player.inspectT = 2.6; }, { passive: false });
document.getElementById('tShove').addEventListener('touchstart', (e) => { if (isEditingControls) return; e.preventDefault(); doShove(); }, { passive: false });

function bindTap(id, fn) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
}

bindTap('lobbyFsBtn', toggleFullscreen);
bindTap('hudFsBtn', toggleFullscreen);
bindTap('lobbySettingsBtn', toggleSettings);
bindTap('hudSettingsBtn', toggleSettings);
bindTap('viewBtn', () => setView(viewMode === '1p' ? '3p' : viewMode === '3p' ? '2d' : '1p'));
bindTap('frontCamBtn', () => toggleFrontView3P());
const reviveNearBtnEl = document.getElementById('reviveNearBtn');
if (reviveNearBtnEl) {
  const startRev = (e) => { e.preventDefault(); player.reviveHeld = true; };
  reviveNearBtnEl.addEventListener('touchstart', startRev, { passive: false });
  reviveNearBtnEl.addEventListener('mousedown', startRev);
  reviveNearBtnEl.addEventListener('click', (e) => { e.preventDefault(); player.reviveHeld = true; });
}

// Si el HOST sale de la partida al lobby -> TODOS regresan al lobby de equipo para esperar al Host!
bindTap('lobbyBtn', async () => {
  if (state === 'playing' && mp.active && mp.isHost) {
    await broadcastReturnToLobby({ by: profile.tag });
  }
  enterLobby();
});
bindTap('wepTapBox', startReload);

bindTap('playBtn', () => {
  if (mp.active && !mp.isHost) setLobbySubScreen('squad');
  else setLobbySubScreen('map');
});
bindTap('lobbyReturnTeamBtn', () => setLobbySubScreen('squad'));
bindTap('mapBackBtn', () => setLobbySubScreen('main'));
bindTap('mapContinueBtn', () => setLobbySubScreen('squad'));
// Volver al Lobby Principal YA NO te saca del grupo (puedes cambiarte ropa/armas tranquilo!)
bindTap('sqBackToMapBtn', () => {
  if (mp.active && !mp.isHost) {
    setLobbySubScreen('main');
    showToast('Sigues en el equipo — cámbiate y toca 👥 VOLVER AL EQUIPO');
  } else {
    setLobbySubScreen('map');
  }
});
bindTap('deployMatchBtn', () => startMatch(false));

bindTap('lobbyProfileCard', openProfileModal);
bindTap('openProfileBtn', openProfileModal);
bindTap('closeProfileBtn', () => document.getElementById('profileModal').classList.add('hidden'));
bindTap('googleLoginBtn', async () => {
  showToast('🔵 Redirigiendo a Google...');
  const res = await loginWithGoogle();
  if (res?.error) showToast('⚠️ ' + res.error);
});
bindTap('googleLogoutBtn', async () => {
  const result = await logoutGoogle();
  renderProfileModal();
  syncLobbyMetaUI();
  showToast(result?.error ? ('⚠️ ' + result.error) : 'Sesión cerrada · Modo invitado');
});

bindTap('lobbyPoseToggle', () => {
  lobbyTestAim = !lobbyTestAim;
  showToast(lobbyTestAim ? '🎯 Vista apuntando' : '🧍 Vista en reposo');
});

bindTap('openArmoryBtn', () => setLobbySubScreen('armory'));
bindTap('armoryBackBtn', () => setLobbySubScreen('main'));
document.getElementById('armorySlotPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aslot]'); if (!b) return;
  armorySlot = b.dataset.aslot;
  renderArmoryUI();
});
document.getElementById('armoryWepStrip').addEventListener('click', (e) => {
  const c = e.target.closest('[data-armwep]'); if (!c) return;
  armorySelectedWep = c.dataset.armwep;
  renderArmoryUI();
});
bindTap('armEquipBtn', () => {
  if (armorySlot === 'primary') profile.primary = armorySelectedWep;
  else profile.secondary = armorySelectedWep;
  syncProfileToLocals();
  saveCloudProfile(true);
  updateMyPresenceLoadout();
  renderArmoryUI();
  showToast(`🔫 Equipada: ${WEAPON_DB[armorySelectedWep]?.name || ''}`);
});

bindTap('openLobbyShopBtn', () => setLobbySubScreen('shop'));
bindTap('lshopBackBtn', () => setLobbySubScreen('main'));
document.getElementById('lshopTabPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lstab]'); if (!b) return;
  lobbyShopTab = b.dataset.lstab;
  lobbyShopSelectedId = lobbyShopTab === 'weapons' ? 'm16a4' : (lobbyShopTab === 'headgear' ? 'helmet' : (lobbyShopTab === 'vest' ? 'molle_vest' : 'woodland'));
  if (lobbyShopTab === 'vest') lobbyVestPreviewCamo = profile.vestCamo || 'blackops';
  renderLobbyShopUI();
});
document.getElementById('lshopStrip').addEventListener('click', (e) => {
  const vestChoice = e.target.closest('[data-vest-camo]');
  if (vestChoice) {
    lobbyVestPreviewCamo = vestChoice.dataset.vestCamo;
    renderLobbyShopUI();
    return;
  }
  const c = e.target.closest('[data-lsitem]'); if (!c) return;
  lobbyShopSelectedId = c.dataset.lsitem;
  renderLobbyShopUI();
});
bindTap('lsBuyOrEquipBtn', handleLobbyShopAction);

bindTap('openInventoryBtn', () => setLobbySubScreen('inventory'));
bindTap('invBackBtn', () => setLobbySubScreen('main'));
bindTap('invGoShopBtn', () => setLobbySubScreen('shop'));
document.getElementById('invFilterPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-iflt]'); if (!b) return;
  invFilter = b.dataset.iflt;
  renderInventoryUI();
});

let invDragPayload = null;
const dragGhostEl = document.getElementById('dragGhost');
const whGridEl = document.getElementById('warehouseGrid');

function highlightDropSlot(slotKey, on) {
  document.querySelectorAll('.eq-slot').forEach((el) => {
    el.classList.toggle('drop-ready', on && el.dataset.dropSlot === slotKey);
  });
}

whGridEl.addEventListener('dragstart', (e) => {
  const item = e.target.closest('.wh-item'); if (!item) return;
  invDragPayload = { kind: item.dataset.kind, id: item.dataset.id, slot: item.dataset.slot };
  e.dataTransfer?.setData('text/plain', JSON.stringify(invDragPayload));
  highlightDropSlot(invDragPayload.slot, true);
});
whGridEl.addEventListener('dragend', () => {
  highlightDropSlot(null, false);
  invDragPayload = null;
});
whGridEl.addEventListener('click', (e) => {
  const item = e.target.closest('.wh-item'); if (!item) return;
  equipWarehouseItem(item.dataset.kind, item.dataset.id, item.dataset.slot);
});
document.querySelectorAll('.eq-slot').forEach((slotEl) => {
  slotEl.addEventListener('dragover', (e) => { e.preventDefault(); });
  slotEl.addEventListener('drop', (e) => {
    e.preventDefault();
    highlightDropSlot(null, false);
    let data = invDragPayload;
    if (!data) {
      try { data = JSON.parse(e.dataTransfer.getData('text/plain')); } catch {}
    }
    if (data) equipWarehouseItem(data.kind, data.id, slotEl.dataset.dropSlot);
    invDragPayload = null;
  });
});

let touchInvDrag = null;
whGridEl.addEventListener('touchstart', (e) => {
  const item = e.target.closest('.wh-item'); if (!item) return;
  const t = e.changedTouches[0];
  touchInvDrag = {
    tid: t.identifier, kind: item.dataset.kind, id: item.dataset.id, slot: item.dataset.slot,
    label: item.dataset.label, sx: t.clientX, sy: t.clientY, moved: false
  };
}, { passive: true });
window.addEventListener('touchmove', (e) => {
  if (!touchInvDrag) return;
  for (const t of e.changedTouches) {
    if (t.identifier !== touchInvDrag.tid) continue;
    if (!touchInvDrag.moved && Math.hypot(t.clientX - touchInvDrag.sx, t.clientY - touchInvDrag.sy) > 10) {
      touchInvDrag.moved = true;
      dragGhostEl.textContent = touchInvDrag.label;
      dragGhostEl.style.display = 'block';
      highlightDropSlot(touchInvDrag.slot, true);
    }
    if (touchInvDrag.moved) {
      dragGhostEl.style.left = t.clientX + 'px';
      dragGhostEl.style.top = t.clientY + 'px';
    }
  }
}, { passive: true });
window.addEventListener('touchend', (e) => {
  if (!touchInvDrag) return;
  for (const t of e.changedTouches) {
    if (t.identifier !== touchInvDrag.tid) continue;
    if (touchInvDrag.moved) {
      dragGhostEl.style.display = 'none';
      highlightDropSlot(null, false);
      const dropEl = document.elementFromPoint(t.clientX, t.clientY)?.closest('.eq-slot');
      if (dropEl) equipWarehouseItem(touchInvDrag.kind, touchInvDrag.id, dropEl.dataset.dropSlot);
    }
    touchInvDrag = null;
  }
});

document.getElementById('mapPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-map]'); if (!b) return;
  selectedMap = b.dataset.map;
  document.querySelectorAll('#mapPick .map-card-lg').forEach((x) => x.classList.toggle('on', x === b));
  syncLobbyMetaUI();
});
document.getElementById('diffPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-diff]'); if (!b) return;
  selectedDiff = b.dataset.diff;
  document.querySelectorAll('#diffPick .hbtn').forEach((x) => x.style.borderColor = x === b ? '#10b981' : '');
  syncLobbyMetaUI();
});
bindTap('profIdChip', async () => {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(profile.playerCode);
    showToast(`📋 ID copiado: ${profile.playerCode}`);
  } catch {
    showToast(`Tu ID: ${profile.playerCode}`);
  }
});

// ===== LOBBY PRINCIPAL: ICONO DE AMIGOS + MODAL SOCIAL (AMIGOS / BUSCAR POR ID / SOLICITUDES) =====
bindTap('lobbyFriendsBtn', () => openFriendsModal('friends'));
bindTap('hudFriendsBtn', () => openFriendsModal('friends'));
bindTap('sqOpenSearchBtn', () => openFriendsModal('search'));
bindTap('closeFriendsModalBtn', () => document.getElementById('friendsModal').classList.add('hidden'));
bindTap('closeViewPlayerBtn', () => document.getElementById('viewPlayerModal').classList.add('hidden'));
bindTap('socialRefreshBtn', async () => {
  showToast('↻ Actualizando amigos...');
  await refreshFriendsFromCloud();
  syncLobbyMetaUI();
  renderSocialModal();
  if (lobbySubScreen === 'squad') renderSquadLobbyUI();
});
bindTap('socialMyIdChip', async () => {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(profile.playerCode);
    showToast(`📋 Tu ID copiado: ${profile.playerCode}`);
  } catch {
    showToast(`Tu ID: ${profile.playerCode}`);
  }
});

document.getElementById('socialTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-stab]'); if (!b) return;
  socialTab = b.dataset.stab;
  renderSocialModal();
  if (socialTab === 'search') document.getElementById('socialSearchInput')?.focus();
});

async function runSocialSearch() {
  const q = document.getElementById('socialSearchInput')?.value || '';
  const box = document.getElementById('socialSearchResults');
  if (box) box.textContent = 'Buscando jugador en Supabase...';
  const res = await searchPlayersByQuery(q);
  if (res.error) { if (box) box.textContent = '⚠️ ' + res.error; return; }
  lastSearchResults = res.results || [];
  renderSocialSearchResults(lastSearchResults);
}
bindTap('socialSearchBtn', runSocialSearch);
document.getElementById('socialSearchInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runSocialSearch();
});

// Delegación global para botones dentro de #friendsModal, #friendsListBox y #sqSlotsList!
async function handleSocialClick(e) {
  const viewEl = e.target.closest('[data-viewplayer]');
  const invEl  = e.target.closest('[data-invfriend]');
  const sendEl = e.target.closest('[data-sendfreq]');
  const accEl  = e.target.closest('[data-accfreq]');
  const decEl  = e.target.closest('[data-decfreq]');

  if (invEl) {
    const f = profile.friends.find((x) => x.id === invEl.dataset.invfriend) || lastSearchResults.find((x) => x.id === invEl.dataset.invfriend);
    if (f) await inviteFriendAutoTeam(f);
    return;
  }
  if (sendEl) {
    const target = lastSearchResults.find((x) => x.id === sendEl.dataset.sendfreq);
    if (!target) return;
    const res = await sendFriendRequest(target);
    if (res.error) { showToast('⚠️ ' + res.error); return; }
    showToast(res.status === 'accepted' ? `✔ ¡Ahora eres amigo de ${target.tag}!` : `📩 Solicitud enviada a ${target.tag}`);
    syncLobbyMetaUI();
    renderSocialModal();
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
    return;
  }
  if (accEl) {
    const res = await acceptFriendRequest(accEl.dataset.accfreq);
    if (res.error) { showToast('⚠️ ' + res.error); return; }
    showToast('✔ Solicitud de amistad aceptada');
    syncLobbyMetaUI();
    renderSocialModal();
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
    return;
  }
  if (decEl) {
    const res = await declineOrCancelFriendRequest(decEl.dataset.decfreq);
    if (res.error) { showToast('⚠️ ' + res.error); return; }
    showToast('Solicitud eliminada');
    syncLobbyMetaUI();
    renderSocialModal();
    return;
  }
  if (viewEl) {
    openViewPlayerModal(viewEl.dataset.viewplayer);
  }
}

document.getElementById('friendsModal').addEventListener('click', handleSocialClick);
document.getElementById('friendsListBox').addEventListener('click', handleSocialClick);
document.getElementById('sqSlotsList').addEventListener('click', handleSocialClick);

// Acciones dentro del modal de Ver Perfil de otro jugador
document.getElementById('vpActionsRow').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-vp-action]'); if (!b || !viewingPlayerCard) return;
  const act = b.dataset.vpAction;
  const p = viewingPlayerCard;
  if (act === 'myprofile') {
    document.getElementById('viewPlayerModal').classList.add('hidden');
    document.getElementById('friendsModal').classList.add('hidden');
    openProfileModal();
  } else if (act === 'invite') {
    await inviteFriendAutoTeam(p);
    document.getElementById('viewPlayerModal').classList.add('hidden');
  } else if (act === 'add') {
    const res = await sendFriendRequest(p);
    if (res.error) { showToast('⚠️ ' + res.error); return; }
    showToast(res.status === 'accepted' ? `✔ ¡Ahora eres amigo de ${p.tag}!` : `📩 Solicitud enviada a ${p.tag}`);
    p.relation = res.status === 'accepted' ? 'friend' : 'outgoing';
    renderViewPlayerModal(p);
    syncLobbyMetaUI();
    renderSocialModal();
  } else if (act === 'accept') {
    const res = await acceptFriendRequest(p.id);
    if (res.error) { showToast('⚠️ ' + res.error); return; }
    showToast(`✔ Ahora eres amigo de ${p.tag}`);
    p.relation = 'friend';
    renderViewPlayerModal(p);
    syncLobbyMetaUI();
    renderSocialModal();
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
  } else if (act === 'decline') {
    await declineOrCancelFriendRequest(p.id);
    showToast('Solicitud cancelada');
    p.relation = 'none';
    renderViewPlayerModal(p);
    syncLobbyMetaUI();
    renderSocialModal();
  } else if (act === 'remove') {
    await removeFriend(p.id);
    showToast(`Eliminaste a ${p.tag} de tus amigos`);
    p.relation = 'none';
    renderViewPlayerModal(p);
    syncLobbyMetaUI();
    renderSocialModal();
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
  }
});

// ===== LOBBY DE EQUIPO IMPLÍCITO: BOTS OPCIONAL + SALIR DEL EQUIPO =====
document.getElementById('sqBotsToggle').addEventListener('change', (e) => {
  includeBots = !!e.target.checked;
  rebuildLobbySquad(true);
  renderSquadLobbyUI();
});

bindTap('sqLeaveTeamBtn', async () => {
  const wasGuest = mp.active && !mp.isHost;
  await leaveMultiplayerRoom();
  showToast('Saliste del equipo');
  if (wasGuest) {
    setLobbySubScreen('main');
  } else {
    rebuildLobbySquad(lobbySubScreen === 'squad');
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
  }
});

async function handleJoinRoomCode(code) {
  showToast('🌐 Uniéndote al equipo...');
  const res = await joinMultiplayerRoom(code);
  if (res.error) { showToast('⚠️ ' + res.error); return; }
  if (res.info?.mapa) selectedMap = res.info.mapa;
  if (res.info?.dificultad) selectedDiff = res.info.dificultad;
  includeBots = true;
  showToast('✔ Te uniste al equipo');
  rebuildLobbySquad(lobbySubScreen === 'squad');
  if (lobbySubScreen === 'squad') renderSquadLobbyUI();
}

let pendingInvite = null;
let expectMatchSnapshot = false;
mp.onIncomingInvite = (payload) => {
  if (!payload || !payload.roomCode) return;
  pendingInvite = payload;
  document.getElementById('invitePopupText').textContent = `${payload.fromTag || 'Tu amigo'} te invitó a ${MAP_LABELS[payload.map] || 'jugar'}`;
  document.getElementById('invitePopup').classList.remove('hidden');
};
bindTap('acceptInviteBtn', async () => {
  const inv = pendingInvite;
  pendingInvite = null;
  document.getElementById('invitePopup').classList.add('hidden');
  if (!inv) return;
  if (inv.map) selectedMap = inv.map;
  if (inv.diff) selectedDiff = inv.diff;
  const acceptingDuringMatch = state === 'playing';
  if (acceptingDuringMatch) expectMatchSnapshot = true;
  else setLobbySubScreen('squad');
  await handleJoinRoomCode(inv.roomCode);
});
bindTap('declineInviteBtn', () => {
  pendingInvite = null;
  document.getElementById('invitePopup').classList.add('hidden');
});

mp.onFriendOnlineChanged = () => {
  if (state === 'lobby' && lobbySubScreen === 'squad') renderFriendsListUI();
  if (!document.getElementById('friendsModal').classList.contains('hidden')) renderSocialModal();
};
mp.onSocialUpdated = (toastMsg) => {
  if (toastMsg) showToast(toastMsg);
  syncLobbyMetaUI();
  if (!document.getElementById('friendsModal').classList.contains('hidden')) renderSocialModal();
  if (state === 'lobby' && lobbySubScreen === 'squad') renderSquadLobbyUI();
};
mp.onMembersChanged = (members) => {
  if (state === 'playing' && mp.active) {
    syncRemotePlayersWithMembers(members);
    if (mp.isHost) {
      spawnBots();
      broadcastBotSync({ b: packCurrentBotState() });
    }
  } else if (state === 'lobby') {
    rebuildLobbySquad(lobbySubScreen === 'squad');
    if (lobbySubScreen === 'squad') renderSquadLobbyUI();
    if (!document.getElementById('friendsModal').classList.contains('hidden')) renderSocialModal();
  }
};
mp.onHostChanged = (leader, previousLeader) => {
  if (state === 'playing' && mp.isHost) {
    spawnBots();
    broadcastBotSync({ b: packCurrentBotState() });
    showToast('👑 Nuevo líder del equipo: tú');
  } else if (leader?.tag) {
    showToast(`👑 ${leader.tag} ahora dirige el equipo`);
  }
};
mp.onLateJoinRequest = (payload) => {
  if (!mp.active || !mp.isHost || state !== 'playing' || !payload?.fromId) return;
  broadcastMatchSnapshot({
    toId: payload.fromId,
    map: selectedMap,
    diff: selectedDiff,
    fillBots: true,
    wave: player.wave,
    rem: zombiesToSpawn,
    z: packCurrentZombieState(),
    b: packCurrentBotState()
  });
};
mp.onMatchSnapshot = (payload) => {
  if (!payload || (payload.toId && payload.toId !== mp.sessionId)) return;
  if (mp.isHost) return;
  if (payload.map) selectedMap = payload.map;
  if (payload.diff) selectedDiff = payload.diff;
  includeBots = true;
  if (expectMatchSnapshot || state !== 'playing') {
    expectMatchSnapshot = false;
    startMatch(true);
  }
  mp.onZombieSync?.({ w: Number(payload.wave) || 1, rem: Number(payload.rem) || 0, z: Array.isArray(payload.z) ? payload.z : [] });
  mp.onBotSync?.({ b: Array.isArray(payload.b) ? payload.b : [] });
  showToast('✔ Te uniste a la partida en curso');
};
mp.onStartMatch = (payload) => {
  if (payload?.map) selectedMap = payload.map;
  if (payload?.diff) selectedDiff = payload.diff;
  includeBots = true;
  if (Array.isArray(payload?.members) && payload.members.length > 0 && mp.members.length < payload.members.length) {
    mp.members = payload.members;
  }
  if (state !== 'playing') startMatch(true);
};

mp.onPeerState = (payload) => {
  if (state === 'playing') upsertRemotePlayer(payload);
};
mp.onPeerShot = (payload) => {
  if (state !== 'playing' || !payload) return;
  const rp = remotePlayers.get(payload.id);
  if (rp) triggerCharacterMuzzleFlash(rp.mesh);
  if (payload.from && payload.dir) {
    const a = new THREE.Vector3(...payload.from);
    const b = a.clone().addScaledVector(new THREE.Vector3(...payload.dir).normalize(), 28);
    addBallisticTracer(a, b);
  }
};
mp.onPeerRevive = (payload) => {
  if (state !== 'playing' || !payload) return;
  if (payload.targetId === mp.sessionId || payload.targetId === getMyAccountId()) {
    if (payload.done) {
      reviveLocalPlayer(payload.fromTag || 'Tu compañero');
    } else if (player.downed) {
      player.beingRevivedProg = Math.max(0, Math.min(1, Number(payload.prog) || 0));
      player.beingRevivedBy = payload.fromTag || 'Tu compañero';
      player.beingRevivedTimer = 0.65;
    }
  } else if (payload.done) {
    const rp = remotePlayers.get(payload.targetId);
    if (rp) {
      rp.downed = false; rp.dead = false; rp.hp = 65;
      if (rp.nameplate) updatePlayerNameplate(rp.nameplate, rp.tag, rp.hp, false, false, 30);
    }
  }
};
mp.onReturnToLobby = (payload) => {
  if (state === 'playing') {
    showToast(`👥 ${payload?.by || 'El líder'} volvió al lobby de equipo`);
    enterLobby();
  }
};

mp.onBotSync = (payload) => {
  if (state !== 'playing' || !mp.active || mp.isHost || !payload) return;
  const list = Array.isArray(payload.b) ? payload.b : [];
  const aliveIds = new Set();

  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const bid = row[0];
    aliveIds.add(bid);
    let b = bots.find((o) => o.id === bid);
    if (!b) {
      const d = BOT_SQUAD_DEFS[row[1]] || BOT_SQUAD_DEFS[0];
      const mesh = createSwatCharacter(d.skin, d.color, d.headgear || 'helmet');
      const nameplate = createPlayerNameplate(d.name);
      mesh.add(nameplate);
      mesh.position.set(row[2], 0, row[3]);
      equipCharacterWeapon(mesh, d.wep);
      worldGroup.add(mesh);
      b = {
        ...d, id: bid, defIndex: row[1] || 0, mesh, nameplate,
        x: row[2], z: row[3], tx: row[2], tz: row[3],
        yaw: row[4] || 0, tyaw: row[4] || 0,
        remoteAim: !!row[5], remoteRel: row[6] || 0
      };
      bots.push(b);
    }
    b.tx = row[2]; b.tz = row[3]; b.tyaw = row[4] || 0;
    b.remoteAim = !!row[5]; b.remoteRel = row[6] || 0;
  }

  for (let i = bots.length - 1; i >= 0; i--) {
    if (!aliveIds.has(bots[i].id)) {
      if (bots[i].mesh?.parent) bots[i].mesh.parent.remove(bots[i].mesh);
      bots.splice(i, 1);
    }
  }
};

mp.onBotShot = (payload) => {
  if (state !== 'playing' || !mp.active || mp.isHost || !payload) return;
  const b = bots.find((o) => o.id === payload.bid);
  if (b?.mesh) triggerCharacterMuzzleFlash(b.mesh);
  if (payload.from && payload.to) {
    addBallisticTracer(new THREE.Vector3(...payload.from), new THREE.Vector3(...payload.to));
  }
};

mp.onSquadWipe = (payload) => {
  if (state === 'playing') triggerSquadWipe(true, payload?.wave);
};

mp.onPeerZombieHit = (payload) => {
  if (state !== 'playing' || !mp.active || !mp.isHost || !payload) return;
  let idx = zombies.findIndex((z) => z.id === payload.zid);
  if (idx < 0 && Array.isArray(payload.pt)) {
    let bestD = 2.4;
    for (let i = 0; i < zombies.length; i++) {
      const d = Math.hypot(zombies[i].x - payload.pt[0], zombies[i].z - payload.pt[2]);
      if (d < bestD) { bestD = d; idx = i; }
    }
  }
  if (idx < 0) return;
  const dir = new THREE.Vector3(...(payload.dir || [0, 0, 1])).normalize();
  const pt  = new THREE.Vector3(...(payload.pt  || [zombies[idx].x, 1.1, zombies[idx].z]));
  damageZombieLimb(idx, payload.limb || 'torso', Number(payload.dmg) || 25, dir, Number(payload.kb) || 6, pt, payload.shooterId || null);
};

mp.onZombieSync = (payload) => {
  if (state !== 'playing' || !mp.active || mp.isHost || !payload) return;
  if (typeof payload.w === 'number' && payload.w !== player.wave) {
    player.wave = payload.w;
    if (player.wave > profile.ronda_maxima) profile.ronda_maxima = player.wave;
    if (player.dead || player.downed) reviveLocalPlayer('NUEVA RONDA');
    showToast(`🔥 RONDA ${player.wave}`);
  }
  if (typeof payload.rem === 'number') zombiesToSpawn = payload.rem;

  const list = Array.isArray(payload.z) ? payload.z : [];
  const aliveIds = new Set();

  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const zid = row[0];
    aliveIds.add(zid);
    const variant = ZOMBIE_VARIANTS[row[1]] || 'walker';
    let z = zombies.find((o) => o.id === zid);
    if (!z) {
      z = spawnZombie(variant, zid, row[2], row[4]);
      z.y = row[3] || 0; z.ty = z.y;
      z.yaw = row[5] || 0; z.tyaw = z.yaw;
    }
    z.tx = row[2]; z.ty = row[3] || 0; z.tz = row[4];
    z.tyaw = row[5] || 0;
    z.crawling = !!row[6];
    z.remoteStrikeProg = row[7] || 0;
    z.remoteLeaping = !!row[8];

    const sevMask = row[9] || 0;
    if (sevMask > 0 && z.mesh?.userData?.severedParts) {
      for (let b = 0; b < LIMB_BIT_KEYS.length; b++) {
        if (sevMask & (1 << b)) {
          const lk = LIMB_BIT_KEYS[b];
          if (!z.mesh.userData.severedParts.has(lk)) {
            severZombieLimb(z, lk, new THREE.Vector3(0, 0.3, 1), 6, true);
          }
        }
      }
    }
  }

  for (let i = zombies.length - 1; i >= 0; i--) {
    if (!aliveIds.has(zombies[i].id)) {
      if (zombies[i].mesh?.parent) zombies[i].mesh.parent.remove(zombies[i].mesh);
      zombies.splice(i, 1);
    }
  }
  updateHud();
};

mp.onZombieSever = (payload) => {
  if (state !== 'playing' || !mp.active || mp.isHost || !payload) return;
  const z = zombies.find((o) => o.id === payload.zid);
  if (!z) return;
  const dir = new THREE.Vector3(...(payload.dir || [0, 0.3, 1]));
  severZombieLimb(z, payload.limb, dir, Number(payload.kb) || 6, true);
};

mp.onZombieKill = (payload) => {
  if (state !== 'playing' || !mp.active || mp.isHost || !payload) return;
  const idx = zombies.findIndex((o) => o.id === payload.zid);
  const dir = new THREE.Vector3(...(payload.dir || [0, 0.2, 1]));
  if (idx >= 0) {
    killZombie(idx, dir, Number(payload.kb) || 8, !!payload.hs, payload.killerId, true);
  } else if (payload.killerId === mp.sessionId || payload.killerId === getMyAccountId()) {
    awardLocalZombieKill(payload.variant || 'walker');
  }
};

mp.onZombieFx = (payload) => {
  if (state !== 'playing' || !mp.active || !payload) return;
  if (payload.kind === 'spit' && payload.from && payload.to) {
    spawnAcidSpit(new THREE.Vector3(...payload.from), new THREE.Vector3(...payload.to));
  } else if (payload.kind === 'explode') {
    triggerExploderBlast(payload.x, payload.y || 0.8, payload.z, false);
  } else if (payload.kind === 'pdmg' && (payload.toId === mp.sessionId || payload.toId === getMyAccountId())) {
    applyLocalPlayerDamage(Number(payload.dmg) || 10, Number(payload.shake) || 0.25, payload.msg || null);
  }
};

mp.onPeerLeft = (peerId) => {
  const rp = remotePlayers.get(peerId);
  if (rp) {
    if (rp.mesh && rp.mesh.parent) rp.mesh.parent.remove(rp.mesh);
    remotePlayers.delete(peerId);
  }
};

// ===== BUCLE PRINCIPAL =====
const _fpsValEl = document.getElementById('fpsVal');
const _scopeOverlayEl = document.getElementById('scopeOverlay');
const _crosshairEl = document.getElementById('crosshair');
const _wepRelBarEl = document.getElementById('wepRelBar');
let _lastScopeShown = false, _lastCrossAds = false;
let prevT = performance.now(), fpsFrames = 0, fpsAccum = 0, frameTick = 0, physAccum = 0;
let _lastWinW = window.innerWidth, _lastWinH = window.innerHeight;

function loop(now) {
  requestAnimationFrame(loop);
  const elapsedMs = now - prevT;
  if (prefs.fpsCap <= 30 && elapsedMs < 31.8) return;
  if (prefs.fpsCap <= 60 && elapsedMs < 15.2) return;
  const dt = Math.min(0.05, elapsedMs / 1000);
  prevT = now;
  frameTick++;

  // Comprobar tamaño sin tocar canvas.clientWidth cada frame (evita reflow DOM -> +6 FPS en Chrome Android!)
  if (window.innerWidth !== _lastWinW || window.innerHeight !== _lastWinH) {
    _lastWinW = window.innerWidth; _lastWinH = window.innerHeight;
    syncViewportSize(true);
  }

  fpsFrames++; fpsAccum += dt;
  if (fpsAccum >= 0.45) {
    if (_fpsValEl) _fpsValEl.textContent = String(Math.round(fpsFrames / fpsAccum));
    fpsFrames = 0; fpsAccum = 0;
  }

  // Flash lumínico gratuito mediante hemi.intensity (0 PointLights -> shader mucho más ligero!)
  let extraGlow = 0;
  if (expLightT > 0) {
    expLightT = Math.max(0, expLightT - dt);
    extraGlow += 0.95 * (expLightT / 0.40);
  }
  if (player.flashT > 0) extraGlow += 0.32;
  hemi.intensity = 0.96 + extraGlow;

  if (state === 'lobby') {
    if (weaponStudioGroup) {
      // En Armero 3D el arma NO gira sola (tú la rotas con el dedo o mouse); en Tienda solo gira suavemente si no la tocas
      if (lobbySubScreen !== 'armory' && !weaponStudioDrag.active) weaponStudioDrag.rotY += dt * 0.18;
      weaponStudioGroup.rotation.set(weaponStudioDrag.rotX, weaponStudioDrag.rotY, 0);
      weaponStudioGroup.position.y = 1.32 + (lobbySubScreen === 'armory' ? 0 : Math.sin(now * 0.002) * 0.012);
    } else if (lobbySquadGroup) {
      if (lobbySubScreen !== 'squad') lobbySquadGroup.rotation.y = lobbyDrag.rotY;
      for (const m of lobbyMembers) animateSwatCharacter(m, 0, dt, true, false, lobbyTestAim, 0);
    }
    renderer.render(scene, camPersp);
    return;
  }

  if (state === 'playing' && !isEditingControls) {
    const ix = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + touchMove.x;
    const iz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0) + touchMove.y;
    // Carrera: botón manual, joystick muy arriba o CARRERA FIJA (al tocar el botón de correr con el joystick -> sigue corriendo hasta tocar el joystick de nuevo!)
    const stickAutoSprint = false;
    const movingInput = Math.hypot(ix, iz) > 0.14;
    if (mouse.right && (player.sprintToggle || player.autoRunLocked)) {
      player.sprintToggle = false; player.autoRunLocked = false; syncSprintBtnUI();
    }
    const wantSprint = (keys.ShiftLeft || player.sprintToggle || player.autoRunLocked || stickAutoSprint) && !mouse.right;
    if (wantSprint && player.crouched && (movingInput || keys.ShiftLeft || stickAutoSprint || player.autoRunLocked)) toggleCrouch(false);
    const sprint = wantSprint && !player.crouched && (movingInput || player.sprintToggle || player.autoRunLocked);
    if (sprint !== player.sprinting) {
      player.sprinting = sprint;
      syncSprintBtnUI();
    }
    const effIz = ((player.autoRunLocked || player.sprintToggle) && !movingInput && !player.crouched) ? -1 : iz;
    player.crouchBlend += ((player.crouched ? 1 : 0) - player.crouchBlend) * Math.min(1, dt * 11);
    // Si el escuadrón fue eliminado, cuenta atrás y vuelve automáticamente al lobby!
    if (player.squadWipeT > 0) {
      player.squadWipeT -= dt;
      if (player.squadWipeT <= 0) { enterLobby(); return; }
      renderer.render(scene, viewMode === '2d' ? camOrtho : camPersp);
      return;
    }

    player.downedBlend += ((player.downed || player.dead ? 1 : 0) - player.downedBlend) * Math.min(1, dt * 8.5);
    const spd = player.dead ? 0 : (player.downed ? 1.65 : (player.crouched ? 3.5 : (sprint ? 9.1 : (mouse.right ? 4.0 : 6.1))));

    let mvX = 0, mvZ = 0;
    if (viewMode === '2d') {
      mvX = ix; mvZ = effIz;
      if (Math.hypot(mvX, mvZ) > 0.1) player.yaw = Math.atan2(-mvX, -mvZ);
    } else {
      const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
      mvX = (ix * cos + effIz * sin);
      mvZ = (-ix * sin + effIz * cos);
    }
    const len = Math.hypot(mvX, mvZ);
    if (len > 1) { mvX /= len; mvZ /= len; }

    // Aceleración y desaceleración suaves en el suelo (movimiento mucho más fluido y humano!)
    const targetVx = mvX * spd;
    const targetVz = mvZ * spd;
    const accelRate = player.grounded ? (len > 0.05 ? 14.5 : 16.5) : 4.2;
    const blendV = Math.min(1, dt * accelRate);
    player.vx += (targetVx - player.vx) * blendV;
    player.vz += (targetVz - player.vz) * blendV;

    if (keys.Space && player.grounded && !player.downed && !player.dead) { if (player.crouched) toggleCrouch(false); player.vy = 8.4; }
    player.vy = Math.max(-28, player.vy - 22.0 * dt);

    const prevX = physics.playerBody.translation().x;
    const prevZ = physics.playerBody.translation().z;
    const moved = physics.movePlayer(player.vx * dt, player.vy * dt, player.vz * dt);
    player.grounded = moved.grounded;
    if (player.grounded && player.vy < 0) player.vy = -0.5;
    const pPos = moved.pos;
    const realSpeed = Math.hypot(pPos.x - prevX, pPos.z - prevZ) / Math.max(dt, 0.001);
    if (sun.castShadow && (Math.abs(sunTarget.position.x - pPos.x) > 12.0 || Math.abs(sunTarget.position.z - pPos.z) > 12.0)) {
      sun.position.set(pPos.x + 34, 30, pPos.z + 22);
      sunTarget.position.set(pPos.x, 0, pPos.z);
      sunTarget.updateMatrixWorld();
      renderer.shadowMap.needsUpdate = true;
    }



    // Cuerpo 3D del jugador: en 1ª persona se desplaza 0.22m atrás para que al mirar abajo veas tus piernas y botas animadas!
    const _curW3 = player.slots[player.activeSlot];
    const _sp3 = _curW3 ? WEAPON_DB[_curW3.id] : WEAPON_DB.ak47;
    let curRel3P = 0;
    if (player.shellReload) curRel3P = Math.min(0.99, Math.max(0.01, player.shellReload.t / Math.max(0.01, player.shellReload.dur)));
    else if (player.reloading > 0) {
      curRel3P = Math.min(0.99, Math.max(0.01, 1 - player.reloading / Math.max(0.01, _sp3.reload)));
      if (viewMode !== '1p' && curRel3P > 0.18 && player.reloadStageSfx < 1 && _sp3.magFbx) {
        player.reloadStageSfx = 1;
        playMechSfx(390, 180, 0.07, 0.18);
        dropEmptyMag(_sp3, player.char3d?.userData?.currentWep?.userData?.magMesh || null);
      }
    }
    const curIns3P = player.inspectT > 0 ? Math.min(0.99, Math.max(0.01, 1 - player.inspectT / 2.6)) : 0;
    const curBlt3P = player.boltCycle > 0 ? Math.min(0.99, Math.max(0.01, 1 - player.boltCycle / Math.max(0.01, _sp3.boltCycleTime || 0.92))) : 0;

    if (player.char3d) {
      player.char3d.visible = !(viewMode === '1p' && player.downed && !player.dead);
      if (player.dead) {
        updateSwatRagdoll(player.char3d, dt, physics);
      } else {
      const backOff = viewMode === '1p' ? (0.26 + Math.max(0, -player.pitch) * 0.14) : 0;
      player.char3d.position.set(
        pPos.x + Math.sin(player.yaw) * backOff,
        pPos.y - 0.91,
        pPos.z + Math.cos(player.yaw) * backOff
      );
      player.char3d.rotation.y = player.yaw + Math.PI;
      const moveDx = pPos.x - prevX, moveDz = pPos.z - prevZ;
      const fwdDirX = -Math.sin(player.yaw), fwdDirZ = -Math.cos(player.yaw);
      const rgtDirX =  Math.cos(player.yaw), rgtDirZ = -Math.sin(player.yaw);
      const localFwd = (moveDx * fwdDirX + moveDz * fwdDirZ) / Math.max(dt * 6.0, 0.001);
      const localStr = (moveDx * rgtDirX + moveDz * rgtDirZ) / Math.max(dt * 6.0, 0.001);
      const _rel3P = curRel3P, _ins3P = curIns3P, _blt3P = curBlt3P;
      let dYaw = player.yaw - player.prevYaw;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2; if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      player.prevYaw = player.yaw;
      const turnRate = Math.max(-1, Math.min(1, (dYaw / Math.max(dt, 0.008)) * 0.22));
      animateSwatCharacter(player.char3d, realSpeed / 6.0, dt, player.grounded, player.flashT > 0, (mouse.right || mouse.down) && !player.downed, viewMode === '2d' ? 0 : player.pitch, localFwd, localStr, player.crouchBlend, false, _rel3P, _ins3P, _blt3P, turnRate, player.downed);
      }
    }

    camShake = Math.max(0, camShake - dt * 2.4);
    const shX = camShake > 0 ? (Math.random() - 0.5) * camShake * 0.14 : 0;
    const shY = camShake > 0 ? (Math.random() - 0.5) * camShake * 0.14 : 0;
    const crouchEyeDrop = player.crouchBlend * 0.46 + player.downedBlend * 1.02;
    const specBanner = document.getElementById('spectatorBanner');
    let spectatingPeer = null;
    if (player.dead && mp.active) {
      for (const rp of remotePlayers.values()) {
        if (!rp.dead) { spectatingPeer = rp; break; }
      }
    }
    if (specBanner) {
      specBanner.classList.toggle('hidden', !spectatingPeer);
      if (spectatingPeer) {
        const st = document.getElementById('spectatorText');
        if (st) st.textContent = `👁️ ESPECTANDO A ${spectatingPeer.tag}`;
      }
    }
    if (spectatingPeer) {
      if (player.fpRig) player.fpRig.visible = false;
      if (player.fpArms) player.fpArms.visible = false;
      const sy = spectatingPeer.yaw || 0;
      camPersp.position.set(
        spectatingPeer.x + Math.sin(sy) * 3.4,
        spectatingPeer.y + 2.35,
        spectatingPeer.z + Math.cos(sy) * 3.4
      );
      camPersp.lookAt(spectatingPeer.x, spectatingPeer.y + 1.15, spectatingPeer.z);
    } else if (viewMode === '1p') {
      const crawlSpdK = player.downed ? Math.min(1, Math.hypot(player.vx, player.vz) / 1.5) : 0;
      const crawlRoll = player.downedBlend * (0.09 + Math.sin(player.bob * 0.85) * 0.045 * crawlSpdK);
      const crawlBobY = player.downedBlend * Math.abs(Math.sin(player.bob * 0.85)) * 0.035 * crawlSpdK;
      const effPitch = player.downed ? Math.max(-0.36, Math.min(0.95, player.pitch)) : player.pitch;
      const eyeY = Math.max(0.46, pPos.y + 0.65 - crouchEyeDrop + crawlBobY + shY);
      camPersp.position.set(pPos.x + shX, eyeY, pPos.z);
      camPersp.rotation.order = 'YXZ';
      camPersp.rotation.set(effPitch + shY * 0.4, player.yaw + shX * 0.4, crawlRoll + shX * 0.25);
    } else if (viewMode === '3p') {
      if (player.frontView3P) {
        // Cámara frontal para vernos a nosotros mismos de frente (skin, agachado, recarga, inspección!)
        const fAng = player.yaw + player.frontOrbitYaw;
        const dist = 2.05;
        camPersp.position.set(
          pPos.x - Math.sin(fAng) * dist,
          pPos.y + 0.62 - crouchEyeDrop * 0.75 + Math.max(-0.55, Math.min(0.65, -player.pitch * 0.7)),
          pPos.z - Math.cos(fAng) * dist
        );
        camPersp.lookAt(pPos.x, pPos.y + 0.25 - crouchEyeDrop * 0.75, pPos.z);
      } else {
        // 3ª persona con órbita esférica real en pitch (puedes mirar y apuntar DIRECTO abajo sobre tus pies!)
        const dist = 2.04 - player.ads * 0.58;
        const right = 0.44 - player.ads * 0.06;
        const pivX = pPos.x + Math.cos(player.yaw) * right;
        const pivY = pPos.y + 0.62 - crouchEyeDrop * 0.88;
        const pivZ = pPos.z - Math.sin(player.yaw) * right;
        const cp = Math.cos(player.pitch), sp = Math.sin(player.pitch);
        const camX = pivX + Math.sin(player.yaw) * dist * cp;
        const camY = Math.max(0.24, pivY - dist * sp + 0.24 * cp);
        const camZ = pivZ + Math.cos(player.yaw) * dist * cp;
        camPersp.position.set(camX, camY, camZ);
        camPersp.lookAt(
          pivX - Math.sin(player.yaw) * 20 * cp,
          pivY + 20 * sp,
          pivZ - Math.cos(player.yaw) * 20 * cp
        );
      }
    } else {
      camOrtho.position.set(pPos.x, 34, pPos.z + 10);
      camOrtho.lookAt(pPos.x, 0, pPos.z);
    }

    const cur = player.slots[player.activeSlot];
    const spec = cur ? WEAPON_DB[cur.id] : WEAPON_DB.ak47;
    player.fireCd = Math.max(0, player.fireCd - dt);
    let boltProg = 0;
    if (player.boltCycle > 0) {
      const bt = spec.boltCycleTime || 0.92;
      player.boltCycle = Math.max(0, player.boltCycle - dt);
      boltProg = player.boltCycle > 0 ? (1 - player.boltCycle / bt) : 0;
    }
    player.flashT = Math.max(0, player.flashT - dt);
    player.pumpT = Math.max(0, player.pumpT - dt);
    player.inspectT = Math.max(0, player.inspectT - dt);
    player.recoil = Math.max(0, player.recoil - dt * 6.5);
    const allowAds = (spec.canAds !== false) && mouse.right && player.reloading <= 0 && !player.shellReload && player.boltCycle <= 0 && viewMode !== '2d';
    player.ads += ((allowAds ? 1 : 0) - player.ads) * Math.min(1, dt * 11);

    const targetZoom = spec.adsZoom || 1.3;
    const zoomNow = 1 + (targetZoom - 1) * player.ads;
    const baseModeFov = viewMode === '3p' ? (player.frontView3P ? 54 : 62) : BASE_FOV;
    const newFov = calcZoomFov(baseModeFov, viewMode === '1p' ? zoomNow : (player.frontView3P ? 1 : 1 + (Math.min(2.0, targetZoom) - 1) * player.ads));
    if (Math.abs(newFov - camPersp.fov) > 0.02) {
      camPersp.fov = newFov;
      camPersp.updateProjectionMatrix();
    }

    // Lente telescópica SOLO para francotiradores que ya traen mira óptica por defecto (VSS 4x, AWP 8x, Barrett 8x)
    const showScopeLens = viewMode === '1p' && !!spec.scopeType && player.ads > 0.78;
    if (showScopeLens !== _lastScopeShown) {
      _lastScopeShown = showScopeLens;
      _scopeOverlayEl.classList.toggle('show', showScopeLens);
    }
    const crossAds = player.ads > 0.35 || showScopeLens;
    if (crossAds !== _lastCrossAds) {
      _lastCrossAds = crossAds;
      _crosshairEl.classList.toggle('ads', crossAds);
    }


    let reloadProg = 0;
    if (player.shellReload) {
      const sr = player.shellReload;
      sr.t += dt;
      reloadProg = Math.min(0.99, Math.max(0.01, sr.t / sr.dur));
      if (sr.t >= sr.dur) {
        if (sr.stage === 'shell') {
          if (cur.mag < spec.mag && cur.res > 0) {
            cur.mag++; cur.res--;
            playShellClickSfx(false);
            updateHud();
          }
          if (cur.mag < spec.mag && cur.res > 0) {
            sr.t = 0; // Siguiente cartucho uno por uno!
          } else {
            sr.stage = 'pump';
            sr.t = 0;
            sr.dur = 0.30;
            playShellClickSfx(true);
          }
        } else {
          player.shellReload = null;
          player.reloading = 0;
          reloadProg = 0;
          updateHud();
        }
      }
    } else if (player.reloading > 0) {
      player.reloading -= dt;
      reloadProg = 1 - Math.max(0, player.reloading) / Math.max(0.01, spec.reload);
      if (player.reloading <= 0) {
        const need = Math.min(spec.mag - cur.mag, cur.res);
        cur.mag += need; cur.res -= need;
        player.reloading = 0;
        reloadProg = 0;
        updateHud();
      }
    } else if (mouse.down && spec.mode === 'auto') {
      fireWeapon();
    }
    if (_wepRelBarEl) _wepRelBarEl.style.width = reloadProg > 0 ? `${Math.round(reloadProg * 100)}%` : '0%';

    if (player.fpRig && viewMode === '1p') {
      const showFp = !showScopeLens && !player.dead;
      player.fpRig.visible = showFp;
      if (player.fpArms) player.fpArms.visible = showFp;
      if (len > 0.1 && player.grounded) player.bob += dt * (player.downed ? 5.2 : (sprint ? 12 : 8));
      const bobMul = (1 - player.ads * 0.85) * (1 - player.crouchBlend * 0.45);
      const bobX = Math.cos(player.bob) * (player.downed ? 0.011 : 0.006) * bobMul;
      const bobY = Math.abs(Math.sin(player.bob)) * (player.downed ? 0.012 : 0.008) * bobMul;

      const ap = spec.aimPos || [0, -(spec.sightY + 0.004), spec.slot === 2 ? -0.27 : -0.34];
      const hipX = player.downed ? 0.11 : (spec.slot === 2 ? 0.16 : 0.21);
      const hipY = player.downed ? (ap[1] - 0.055) : (ap[1] - 0.082);
      const hipZ = player.downed ? -0.34 : (spec.slot === 2 ? -0.33 : Math.min(-0.38, ap[2] - 0.08));
      const aimX = ap[0];
      const aimY = ap[1];
      const aimZ = ap[2];

      const relAnim = applyWeaponSpecificReload(player.fpRig, spec, reloadProg, dt);
      const boltAnim = applyBoltCycleAnim(player.fpRig, spec, reloadProg > 0 ? 0 : boltProg);
      const insWave = player.inspectT > 0 ? Math.sin((player.inspectT / 2.6) * Math.PI) : 0;

      if (!player.shellReload && player.reloading <= 0 && player.pumpT > 0 && spec.id === 'spas12') {
        const pk = Math.sin((player.pumpT / 0.34) * Math.PI);
        const lHand = player.fpRig.userData.lHand;
        const lRest = player.fpRig.userData.lHandRest;
        lHand.position.set(lRest.x, lRest.y, lRest.z + pk * 0.085);
      }

      const downedTiltZ = player.downed ? (0.16 * (1 - player.ads)) : 0;
      const downedTiltX = player.downed ? (-0.05 * (1 - player.ads)) : 0;
      player.fpRig.position.set(
        THREE.MathUtils.lerp(hipX, aimX, player.ads) + bobX + relAnim.pos[0] + boltAnim.pos[0] - insWave * 0.10,
        THREE.MathUtils.lerp(hipY, aimY, player.ads) - bobY + relAnim.pos[1] + boltAnim.pos[1] + insWave * 0.04,
        THREE.MathUtils.lerp(hipZ, aimZ, player.ads) + player.recoil * 0.065 + relAnim.pos[2] + boltAnim.pos[2] + insWave * 0.06
      );
      player.fpRig.rotation.set(
        player.recoil * 0.16 + downedTiltX + relAnim.rot[0] + boltAnim.rot[0] + insWave * 0.16,
        relAnim.rot[1] + boltAnim.rot[1] + insWave * 0.95,
        -downedTiltZ + relAnim.rot[2] + boltAnim.rot[2] - insWave * 0.30
      );

      // Conducir las MISMAS manos 3D FBX (mangas camo + guantes tácticos) sobre el arma en 1ª persona!
      if (showFp && player.fpArms) {
        updateFirstPersonArms(player.fpRig, player.fpArms, spec, reloadProg, player.downed);
      }

      if (player.fpRig.userData.flashMesh) {
        const fm = player.fpRig.userData.flashMesh;
        fm.visible = player.flashT > 0;
        if (fm.visible) { fm.rotation.z += dt * 55; fm.scale.setScalar(0.85 + Math.random() * 0.45); }
      }
      const barrelMesh = player.fpRig.userData.weapon?.userData?.barrelMesh;
      if (barrelMesh && spec.id === 'minigun' && (mouse.down || player.fireCd > 0)) {
        barrelMesh.rotation.z += dt * 28;
      }
    } else if (player.fpArms) {
      player.fpArms.visible = false;
    }

    const isAuthority = (!mp.active || mp.isHost);
    if (selectedMap !== 'range' && isAuthority) {
      if (zombiesToSpawn > 0) {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          const zNew = spawnZombie();
          zombiesToSpawn--;
          spawnTimer = Math.max(0.65, 1.15 - player.wave * 0.04);
          if (zNew.isBrute) showToast('⚠️ ¡BRUTO BLINDADO EN CAMINO!');
          else if (zNew.isExploder) showToast('💥 ¡INFECTADO VOLÁTIL DETECTADO!');
          else if (zNew.isToxic) showToast('☣️ ¡INFECTADO TÓXICO DETECTADO!');
          updateHud();
        }
      } else if (zombies.length === 0) {
        player.wave++;
        const waveBonus = 120 + player.wave * 40;
        player.coins += waveBonus;
        profile.naes = player.coins;
        if (player.wave > profile.ronda_maxima) profile.ronda_maxima = player.wave;
        checkAndUnlockAchievements((ach) => { player.coins = profile.naes; showToast(`🏆 Logro: ${ach.name} (+${ach.reward} Naes)`); });
        saveCloudProfile(false);
        zombiesToSpawn = Math.round((10 + player.wave * 4) * DIFFICULTIES[selectedDiff].count);
        if (player.dead || player.downed) reviveLocalPlayer('NUEVA RONDA');
        showToast(`🔥 RONDA ${player.wave} (+${waveBonus} Naes)`);
        updateHud();
      }
    }


    // ===== DERRIBO, DESANGRADO, REANIMACIÓN DE COMPAÑEROS Y FIN DE ESCUADRÓN AUTOMÁTICO =====
    if (player.downed) {
      if (player.beingRevivedTimer > 0) {
        player.beingRevivedTimer = Math.max(0, player.beingRevivedTimer - dt);
      } else {
        player.beingRevivedProg = 0;
        player.beingRevivedBy = '';
        player.bleedT = Math.max(0, player.bleedT - dt);
      }

      // Dejar rastro de sangre al arrastrarse herido
      if (Math.hypot(player.vx, player.vz) > 0.3 && Math.random() < dt * 3.5) {
        spawnBloodTrailMark(pPos.x, pPos.z, 'smear', 0.65, -player.yaw + Math.PI * 0.5);
      }

      const dBan = document.getElementById('downedBanner');
      const dTitle = document.getElementById('downedTitle');
      const dFill = document.getElementById('downedFill');
      const dSub = document.getElementById('downedSub');
      if (dBan && dTitle && dFill) {
        dBan.classList.remove('hidden');
        if (player.beingRevivedTimer > 0) {
          dBan.classList.add('reviving');
          dTitle.textContent = `❤️ ${player.beingRevivedBy || 'COMPAÑERO'} TE ESTÁ REVIVIENDO (${Math.round(player.beingRevivedProg * 100)}%)`;
          dFill.style.width = `${Math.round(player.beingRevivedProg * 100)}%`;
          if (dSub) dSub.textContent = 'Quédate quieto mientras te levantan...';
        } else {
          dBan.classList.remove('reviving');
          dTitle.textContent = `🩸 DERRIBADO — ARRÁSTRATE A UN COMPAÑERO (${Math.ceil(player.bleedT)}s)`;
          dFill.style.width = `${Math.round((player.bleedT / player.maxBleedT) * 100)}%`;
          if (dSub) dSub.textContent = (mp.active || bots.length > 0) ? 'Tus compañeros o bots pueden acercarse a revivirte' : 'Sin compañeros cerca — te desangrarás al llegar a 0s';
        }
      }

      if (player.bleedT <= 0) {
        enterDeadState();
      }
    }

    // ===== MULTIJUGADOR EN VIVO: ENVIAR MI ESTADO (CON RECARGA/INSPECCIÓN/DERRIBO) Y ANIMAR COMPAÑEROS REALES =====
    if (mp.active) {
      mpStateSendAccum += dt;
      if (mpStateSendAccum >= 0.066) {
        mpStateSendAccum = 0;
        const curS = player.slots[player.activeSlot];
        broadcastPlayerState({
          id: mp.sessionId,
          accountId: getMyAccountId(),
          tag: profile.tag,
          skin: profile.skin,
          vestCamo: profile.vestCamo,
          headgear: profile.headgear,
          wep: curS ? curS.id : profile.primary,
          x: pPos.x, y: pPos.y - 0.91, z: pPos.z,
          yaw: player.yaw, pitch: player.pitch,
          crouch: player.crouchBlend, aim: !!(mouse.right || mouse.down) && !player.downed,
          gnd: player.grounded,
          rel: +curRel3P.toFixed(3), ins: +curIns3P.toFixed(3), blt: +curBlt3P.toFixed(3),
          hp: player.hp, downed: player.downed, dead: player.dead, bleedT: +player.bleedT.toFixed(1)
        });
      }
      const nowMs = performance.now();
      for (const [pid, rp] of remotePlayers.entries()) {
        if (nowMs - rp.lastSeen > 25000) {
          if (rp.mesh.parent) rp.mesh.parent.remove(rp.mesh);
          remotePlayers.delete(pid);
          continue;
        }
        const prevRx = rp.x, prevRz = rp.z;
        const alpha = Math.min(1, dt * 13);
        rp.x += (rp.tx - rp.x) * alpha;
        rp.y += ((rp.ty ?? rp.y) - rp.y) * alpha;
        rp.z += (rp.tz - rp.z) * alpha;
        let dyaw = (rp.tyaw ?? rp.yaw) - rp.yaw;
        if (dyaw > Math.PI) dyaw -= Math.PI * 2;
        if (dyaw < -Math.PI) dyaw += Math.PI * 2;
        rp.yaw += dyaw * alpha;

        rp.mesh.visible = true;
        if (rp.dead) {
          if (!rp.ragdollTriggered) {
            rp.ragdollTriggered = true;
            rp.mesh.position.set(rp.x, Math.max(0, rp.y), rp.z);
            triggerSwatRagdoll(rp.mesh, null);
            spawnDeathBloodPool(rp.x, rp.z, 1.9);
          }
          updateSwatRagdoll(rp.mesh, dt, physics);
        } else {
          if (rp.ragdollTriggered) {
            rp.ragdollTriggered = false;
            clearSwatRagdoll(rp.mesh);
          }
          const rSpd = Math.hypot(rp.x - prevRx, rp.z - prevRz) / Math.max(dt, 0.001);
          rp.mesh.position.set(rp.x, rp.y, rp.z);
          rp.mesh.rotation.y = rp.yaw + Math.PI;
          animateSwatCharacter(
            rp.mesh, rSpd / 6.0, dt, rp.gnd !== false, false,
            rp.aim && !rp.downed && !(rp.rel > 0), rp.pitch, 1, 0, rp.crouch,
            false, rp.rel || 0, rp.ins || 0, rp.blt || 0, 0, rp.downed
          );
        }
        if (rp.nameplate) {
          rp.nameplate.position.y = rp.dead ? 0.65 : (rp.downed ? 0.95 : 2.15);
          updatePlayerNameplate(rp.nameplate, rp.tag, rp.hp, rp.downed, rp.dead, rp.bleedT);
        }
      }
    }

    // ===== REVIVIR COMPAÑERO REAL CERCANO (TÁCTIL O TECLA E) =====
    {
      let nearDowned = null, nearD = 2.85;
      if (!player.downed && !player.dead && mp.active) {
        for (const [pid, rp] of remotePlayers.entries()) {
          if (!rp.downed || rp.dead) continue;
          const d = Math.hypot(rp.x - pPos.x, rp.z - pPos.z);
          if (d < nearD) { nearD = d; nearDowned = rp; }
        }
      }
      const rvBtn = document.getElementById('reviveNearBtn');
      const rvTxt = document.getElementById('reviveNearText');
      const rvFill = document.getElementById('reviveFill');
      if (nearDowned) {
        player.revivingPeerId = nearDowned.id;
        if (rvBtn) rvBtn.classList.remove('hidden');
        const wantRev = player.reviveHeld || keys.KeyE;
        if (wantRev) {
          player.reviveProg = Math.min(1, player.reviveProg + dt / 3.0);
          if (rvTxt) rvTxt.textContent = `❤️ REVIVIENDO A ${nearDowned.tag} (${Math.round(player.reviveProg * 100)}%)`;
          if (rvFill) rvFill.style.width = `${Math.round(player.reviveProg * 100)}%`;
          if (player.reviveProg >= 1) {
            broadcastPlayerRevive({ targetId: nearDowned.id, fromId: mp.sessionId, fromTag: profile.tag, prog: 1, done: true });
            nearDowned.downed = false; nearDowned.hp = 65;
            player.reviveProg = 0; player.reviveHeld = false;
            player.coins += 50; profile.naes = player.coins; saveCloudProfile(false);
            playMechSfx(540, 920, 0.12, 0.24);
            showToast(`❤️ ¡Reviviste a ${nearDowned.tag}! (+50 Naes)`);
            updateHud();
          } else if (frameTick % 4 === 0) {
            broadcastPlayerRevive({ targetId: nearDowned.id, fromId: mp.sessionId, fromTag: profile.tag, prog: player.reviveProg, done: false });
          }
        } else {
          player.reviveProg = Math.max(0, player.reviveProg - dt * 1.5);
          if (rvTxt) rvTxt.textContent = `❤️ REVIVIR A ${nearDowned.tag} [E]`;
          if (rvFill) rvFill.style.width = `${Math.round(player.reviveProg * 100)}%`;
        }
      } else {
        player.revivingPeerId = null;
        player.reviveProg = 0;
        player.reviveHeld = false;
        if (rvBtn) rvBtn.classList.add('hidden');
      }
    }

    // ===== DERROTA TOTAL AUTOMÁTICA: SOLO SI TODOS LOS JUGADORES ESTÁN DERRIBADOS/MUERTOS =====
    if (player.squadWipeT <= 0) {
      if (mp.active) {
        if (mp.isHost) {
          const peerList = Array.from(remotePlayers.values());
          const expectedPeers = Math.max(0, (mp.members?.length || 1) - 1);
          const allPeersLoaded = peerList.length >= expectedPeers;
          const anyPeerStanding = peerList.some((rp) => !rp.downed && !rp.dead);
          const anyBotsToSave = bots.length > 0 && !player.dead;
          if ((player.downed || player.dead) && !anyPeerStanding && !anyBotsToSave) {
            if ((expectedPeers > 0 && allPeersLoaded) || (expectedPeers === 0 && player.dead)) {
              triggerSquadWipe(false, player.wave);
            }
          }
        }
      } else if (player.dead) {
        triggerSquadWipe(false, player.wave);
      }
    }

    // ===== IA TÁCTICA DE BOTS SWAT SINCRONIZADA (HOST AUTORITATIVO + ASIGNACIÓN POR JUGADOR / CLIENTE INTERPOLADO) =====
    const lerpAngle = (a, b, t) => {
      let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      return a + diff * Math.min(1, t);
    };

    if (isAuthority) {
      const allHumans = [{ id: mp.sessionId, x: pPos.x, z: pPos.z, yaw: player.yaw, downed: player.downed, dead: player.dead, isLocal: true }];
      if (mp.active) {
        for (const [pid, rp] of remotePlayers.entries()) {
          allHumans.push({ id: pid, x: rp.x, z: rp.z, yaw: rp.yaw, downed: rp.downed, dead: rp.dead, isLocal: false, rp });
        }
      }

      for (let bi = 0; bi < bots.length; bi++) {
        const b = bots[bi];
        const bSpec = WEAPON_DB[b.wep] || WEAPON_DB.m16a4;
        const bx0 = b.x, bz0 = b.z;

        let leader = allHumans.find((h) => h.id === b.followId && !h.dead);
        if (!leader) {
          leader = allHumans.find((h) => !h.dead) || allHumans[0];
          if (leader) b.followId = leader.id;
        }

        let best = null, bestScore = 30;
        let nearestZ = null, nearestZD = 999;
        for (const z of zombies) {
          const dBot = Math.hypot(z.x - b.x, z.z - b.z);
          const dLead = Math.hypot(z.x - leader.x, z.z - leader.z);
          if (dBot < nearestZD) { nearestZD = dBot; nearestZ = z; }
          const score = Math.min(dBot, dLead * 0.85 + 2.0);
          if (dBot < 28 && score < bestScore) { bestScore = score; best = z; }
        }

        const fo = b.formOffset || [0, 3.8];
        const cosY = Math.cos(leader.yaw), sinY = Math.sin(leader.yaw);
        const formX = leader.x + (fo[0] * cosY + fo[1] * sinY);
        const formZ = leader.z + (-fo[0] * sinY + fo[1] * cosY);

        const downedHuman = (leader.downed && !leader.dead) ? leader : allHumans.find((h) => h.downed && !h.dead);
        let desX = 0, desZ = 0, moveSpd = 0;
        if (downedHuman && (bi === 0 || downedHuman.id === b.followId)) {
          const dxP = downedHuman.x - b.x, dzP = downedHuman.z - b.z;
          const dP = Math.hypot(dxP, dzP);
          if (dP > 1.75) {
            desX = dxP / (dP || 1); desZ = dzP / (dP || 1);
            moveSpd = 6.8;
          } else if (downedHuman.isLocal) {
            player.beingRevivedBy = b.name || 'BOT';
            player.beingRevivedTimer = 0.55;
            player.beingRevivedProg = Math.min(1, (player.beingRevivedProg || 0) + dt / 3.2);
            if (player.beingRevivedProg >= 1) reviveLocalPlayer(b.name || 'BOT');
          } else if (mp.active) {
            b.remoteRevProg = Math.min(1, (b.remoteRevProg || 0) + dt / 3.2);
            if (b.remoteRevProg >= 1) {
              broadcastPlayerRevive({ targetId: downedHuman.id, fromId: 'bot_' + b.id, fromTag: b.name || 'BOT', prog: 1, done: true });
              if (downedHuman.rp) { downedHuman.rp.downed = false; downedHuman.rp.hp = 65; }
              b.remoteRevProg = 0;
            } else if (frameTick % 4 === 0) {
              broadcastPlayerRevive({ targetId: downedHuman.id, fromId: 'bot_' + b.id, fromTag: b.name || 'BOT', prog: b.remoteRevProg, done: false });
            }
          }
        } else {
          b.remoteRevProg = 0;
          if (nearestZ && nearestZD < 4.6) {
            const awayX = (b.x - nearestZ.x) / (nearestZD || 1);
            const awayZ = (b.z - nearestZ.z) / (nearestZD || 1);
            const sideSign = bi % 2 === 0 ? 1 : -1;
            desX = awayX * 0.82 - awayZ * 0.42 * sideSign;
            desZ = awayZ * 0.82 + awayX * 0.42 * sideSign;
            moveSpd = 5.2;
          } else {
            const dxF = formX - b.x, dzF = formZ - b.z;
            const dF = Math.hypot(dxF, dzF);
            if (dF > 1.8) {
              desX = dxF / dF;
              desZ = dzF / dF;
              moveSpd = dF > 11 ? 7.4 : (dF > 5 ? 5.6 : 4.2);
            }
          }
        }

        if (moveSpd > 0.1) {
          const dLen = Math.hypot(desX, desZ) || 1;
          desX /= dLen; desZ /= dLen;
          const probe = 1.15;
          if (physics.isPointBlocked(b.x + desX * probe, b.z + desZ * probe, 0.52)) {
            const baseAng = Math.atan2(desX, desZ);
            const tryAngles = [0.7, -0.7, 1.35, -1.35, 2.0, -2.0];
            for (const da of tryAngles) {
              const tx = Math.sin(baseAng + da), tz = Math.cos(baseAng + da);
              if (!physics.isPointBlocked(b.x + tx * probe, b.z + tz * probe, 0.52)) {
                desX = tx; desZ = tz; break;
              }
            }
          }
          b.x += desX * moveSpd * dt;
          b.z += desZ * moveSpd * dt;
        }

        for (const h of allHumans) {
          if (h.dead) continue;
          const dpx = b.x - h.x, dpz = b.z - h.z;
          const dpLen = Math.hypot(dpx, dpz);
          if (dpLen < 1.12 && dpLen > 0.001) {
            const push = 1.12 - dpLen;
            b.x += (dpx / dpLen) * push;
            b.z += (dpz / dpLen) * push;
          }
        }
        for (let bj = 0; bj < bots.length; bj++) {
          if (bi === bj) continue;
          const ob = bots[bj];
          const bdx = b.x - ob.x, bdz = b.z - ob.z;
          const bd = Math.hypot(bdx, bdz);
          if (bd < 1.18 && bd > 0.001) {
            const push = (1.18 - bd) * 0.55;
            b.x += (bdx / bd) * push;
            b.z += (bdz / bd) * push;
          }
        }
        for (const z of zombies) {
          const zdx = b.x - z.x, zdz = b.z - z.z;
          const zd = Math.hypot(zdx, zdz);
          if (zd < 0.96 && zd > 0.001) {
            const push = (0.96 - zd) * 0.6;
            b.x += (zdx / zd) * push;
            b.z += (zdz / zd) * push;
          }
        }
        physics.resolveCircleStatic(b, 0.48);
        b.mesh.position.set(b.x, 0, b.z);

        const bMoveSpd = Math.hypot(b.x - bx0, b.z - bz0) / Math.max(dt, 0.001);
        if (best) {
          const targetYaw = Math.atan2(best.x - b.x, best.z - b.z);
          b.yaw = lerpAngle(b.yaw, targetYaw, dt * 11);
        } else if (bMoveSpd > 0.4) {
          const moveYaw = Math.atan2(b.x - bx0, b.z - bz0);
          b.yaw = lerpAngle(b.yaw, moveYaw, dt * 8);
        }
        b.mesh.rotation.y = b.yaw;

        let fired = false;
        if (b.reloadT > 0) {
          b.reloadT -= dt;
          if (b.reloadT <= 0) b.mag = bSpec.mag;
        } else if (best) {
          b.fireCd -= dt;
          if (b.fireCd <= 0) {
            b.fireCd = Math.max(0.16, bSpec.rate * 2.0);
            b.mag--;
            if (b.mag <= 0) b.reloadT = 1.6;
            fired = true;
            triggerCharacterMuzzleFlash(b.mesh);
            const idx = zombies.indexOf(best);
            if (idx >= 0) {
              const bMuz = getCharacterMuzzleWorldPos(b.mesh, new THREE.Vector3());
              const limbChoices = ['torso', 'torso', 'torso', 'head', 'armL_l', 'armR_l', 'legL_l', 'legR_l'];
              const hitLimb = limbChoices[Math.floor(Math.random() * limbChoices.length)];
              const hitPos = new THREE.Vector3(best.x, best.crawling ? 0.32 : (hitLimb === 'head' ? 1.62 : 1.12), best.z);
              const shotDir = new THREE.Vector3().subVectors(hitPos, bMuz).normalize();
              addBallisticTracer(bMuz, hitPos);
              if (mp.active && mp.isHost) {
                broadcastBotShot({ bid: b.id, from: [bMuz.x, bMuz.y, bMuz.z], to: [hitPos.x, hitPos.y, hitPos.z] });
              }
              damageZombieLimb(idx, hitLimb, Math.max(22, bSpec.dmg * 0.68), shotDir, 7, hitPos, 'BOT_' + b.id);
            }
          }
        }
        const bDx = b.x - bx0, bDz = b.z - bz0;
        const bFwdX = Math.sin(b.yaw), bFwdZ = Math.cos(b.yaw);
        const bRgtX = -Math.cos(b.yaw), bRgtZ = Math.sin(b.yaw);
        const bLocalFwd = (bDx * bFwdX + bDz * bFwdZ) / Math.max(dt * 5.2, 0.001);
        const bLocalStr = (bDx * bRgtX + bDz * bRgtZ) / Math.max(dt * 5.2, 0.001);
        const botRelProg = b.reloadT > 0 ? Math.min(0.99, Math.max(0.01, 1 - b.reloadT / 1.6)) : 0;
        const distToLocal = Math.hypot(b.x - pPos.x, b.z - pPos.z);
        const skipBotIK = (!fired && botRelProg <= 0 && (distToLocal > 12 || prefs.gfx === 'basic') && ((frameTick + bi) & 1) === 1);
        b.lastAim = !!best && b.reloadT <= 0;
        b.lastRel = botRelProg;
        animateSwatCharacter(b.mesh, bMoveSpd / 5.2, dt, true, fired, b.lastAim, 0, bLocalFwd, bLocalStr, 0, skipBotIK, botRelProg, 0, 0);
      }

      if (mp.active && mp.isHost) {
        mpBotSyncAccum += dt;
        if (mpBotSyncAccum >= 0.082) {
          mpBotSyncAccum = 0;
          broadcastBotSync({ b: packCurrentBotState() });
        }
      }
    } else {
      for (let bi = 0; bi < bots.length; bi++) {
        const b = bots[bi];
        const bx0 = b.x, bz0 = b.z;
        const alpha = Math.min(1, dt * 13);
        b.x += ((b.tx ?? b.x) - b.x) * alpha;
        b.z += ((b.tz ?? b.z) - b.z) * alpha;
        b.yaw = lerpAngle(b.yaw, b.tyaw ?? b.yaw, alpha);
        b.mesh.position.set(b.x, 0, b.z);
        b.mesh.rotation.y = b.yaw;
        const bSpd = Math.hypot(b.x - bx0, b.z - bz0) / Math.max(dt, 0.001);
        animateSwatCharacter(b.mesh, bSpd / 5.2, dt, true, false, !!b.remoteAim, 0, 1, 0, 0, false, b.remoteRel || 0, 0, 0);
      }
    }

    // ===== ZOMBIES SINCRONIZADOS (HOST AUTORITATIVO CON MULTI-OBJETIVO + INFECTADOS ESPECIALES / CLIENTE INTERPOLADO) =====
    const rawTargets = [];
    if (!player.dead) rawTargets.push({ id: mp.sessionId, x: pPos.x, y: pPos.y, z: pPos.z, isLocal: true, downed: player.downed });
    if (mp.active) {
      for (const [pid, rp] of remotePlayers.entries()) {
        if (!rp.dead) rawTargets.push({ id: pid, x: rp.x, y: rp.y + 0.91, z: rp.z, isLocal: false, downed: rp.downed });
      }
    }
    const standingTargets = rawTargets.filter((t) => !t.downed);
    const allTargets = standingTargets.length > 0 ? standingTargets : (rawTargets.length > 0 ? rawTargets : [{ id: getMyAccountId(), x: pPos.x, y: pPos.y, z: pPos.z, isLocal: true, downed: true }]);

    if (isAuthority) {
      for (let zi = zombies.length - 1; zi >= 0; zi--) {
        const z = zombies[zi];
        if (!z) continue;

        let tgt = allTargets[0];
        let bestD = Infinity;
        for (let ti = 0; ti < allTargets.length; ti++) {
          const cand = allTargets[ti];
          let d = Math.hypot(cand.x - z.x, cand.z - z.z);
          if (cand.id === z.targetId) d -= 1.2;
          if (d < bestD) { bestD = d; tgt = cand; }
        }
        z.targetId = tgt.id;

        const dx = tgt.x - z.x, dz = tgt.z - z.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        const minPlayerDist = z.isBrute ? 1.06 : (z.isExploder ? 1.02 : 0.92);
        const touchAttackDist = minPlayerDist + 0.28;

        z.specialCd = Math.max(0, (z.specialCd || 0) - dt);
        if (z.leapT > 0) z.leapT = Math.max(0, z.leapT - dt);

        // 1) VOLÁTIL (Exploder): detona al acercarse a cualquier jugador
        if (z.isExploder && dist <= 1.95 && z.y < 0.4) {
          const blastX = z.x, blastY = z.y + 0.9, blastZ = z.z;
          killZombie(zi, new THREE.Vector3(0, 1, 0), 12, true, null, false);
          triggerExploderBlast(blastX, blastY, blastZ, true);
          continue;
        }

        // 2) SALTADOR (Leaper): salto depredador aéreo hacia su objetivo entre 4.2m y 11.5m
        if (z.isLeaper && !z.crawling && z.y <= 0.05 && z.specialCd <= 0 && dist > 4.2 && dist < 11.5) {
          z.vy = 7.4;
          z.vx = (dx / dist) * 12.2;
          z.vz = (dz / dist) * 12.2;
          z.leapT = 0.72;
          z.specialCd = 4.6 + Math.random() * 1.4;
          playMechSfx(520, 180, 0.14, 0.18);
        }

        // 3) TÓXICO (Spitter): escupe proyectil ácido a media distancia (5.2m - 13.5m)
        let holdForSpit = false;
        if (z.isToxic && !z.crawling && dist > 5.2 && dist < 13.5) {
          holdForSpit = true;
          if (z.specialCd <= 0 && z.strikeT <= 0) {
            z.strikeT = z.strikeDur || 0.70;
            z.strikeHitDone = false;
            z.specialCd = 4.4 + Math.random() * 1.2;
          }
        }

        let stepSpeed = 0;
        if (z.leapT > 0) {
          z.x += z.vx * dt;
          z.z += z.vz * dt;
          z.vx *= Math.exp(-1.5 * dt); z.vz *= Math.exp(-1.5 * dt);
        } else if (dist > minPlayerDist && z.strikeT <= 0 && !holdForSpit) {
          let steerX = dx / dist, steerZ = dz / dist;
          if (physics.isPointBlocked(z.x + steerX * 1.05, z.z + steerZ * 1.05, minPlayerDist * 0.58)) {
            const base = Math.atan2(steerX, steerZ);
            const options = [0.72, -0.72, 1.34, -1.34, 2.05, -2.05];
            for (const delta of options) {
              const tx = Math.sin(base + delta), tz = Math.cos(base + delta);
              if (!physics.isPointBlocked(z.x + tx * 1.05, z.z + tz * 1.05, minPlayerDist * 0.58)) {
                steerX = tx; steerZ = tz;
                break;
              }
            }
          }
          z.x += (steerX * z.spd + z.vx) * dt;
          z.z += (steerZ * z.spd + z.vz) * dt;
          stepSpeed = z.spd;
          z.vx *= Math.exp(-8 * dt); z.vz *= Math.exp(-8 * dt);
        } else {
          z.x += z.vx * dt;
          z.z += z.vz * dt;
          z.vx *= Math.exp(-8 * dt); z.vz *= Math.exp(-8 * dt);
        }

        z.vy = Math.max(-24, (z.vy || 0) - 22.0 * dt);
        z.y = Math.max(0, (z.y || 0) + z.vy * dt);
        if (z.y <= 0) { z.y = 0; z.vy = 0; }

        for (let ti = 0; ti < allTargets.length; ti++) {
          const pl = allTargets[ti];
          const ndx = z.x - pl.x, ndz = z.z - pl.z;
          const ndist = Math.hypot(ndx, ndz) || 0.001;
          if (ndist < minPlayerDist) {
            z.x = pl.x + (ndx / ndist) * minPlayerDist;
            z.z = pl.z + (ndz / ndist) * minPlayerDist;
          }
        }

        for (let zj = zi - 1; zj >= 0; zj--) {
          const oz = zombies[zj];
          const zdx = z.x - oz.x, zdz = z.z - oz.z;
          const zd = Math.hypot(zdx, zdz);
          const sep = (z.isBrute || oz.isBrute) ? 0.96 : 0.76;
          if (zd < sep && zd > 0.001) {
            const push = (sep - zd) * 0.5;
            z.x += (zdx / zd) * push; z.z += (zdz / zd) * push;
            oz.x -= (zdx / zd) * push; oz.z -= (zdz / zd) * push;
          }
        }

        physics.resolveCircleStatic(z, z.isBrute ? 0.58 : 0.45);
        z.mesh.position.set(z.x, z.y, z.z);
        z.yaw = Math.atan2(tgt.x - z.x, tgt.z - z.z);
        z.mesh.rotation.y = z.yaw;

        if (z.bleedTimer > 0 || z.crawling) {
          if (z.bleedTimer > 0) z.bleedTimer -= dt;
          z.bleedCd = Math.max(0, (z.bleedCd || 0) - dt);
          const movedB = Math.hypot(z.x - (z.lastBloodX ?? z.x), z.z - (z.lastBloodZ ?? z.z));
          if (z.bleedCd <= 0 && movedB > (z.crawling ? 0.36 : 0.58)) {
            z.lastBloodX = z.x; z.lastBloodZ = z.z;
            z.bleedCd = z.crawling ? 0.16 : 0.22;
            spawnBloodTrailMark(
              z.x + (Math.random() - 0.5) * 0.24,
              z.z + (Math.random() - 0.5) * 0.24,
              z.crawling ? 'smear' : 'drop',
              z.crawling ? 0.82 : (0.48 + Math.random() * 0.26),
              z.crawling ? -z.yaw + Math.PI * 0.5 : null
            );
          }
        }

        z.atkCd = Math.max(0, z.atkCd - dt);
        const curDistToTgt = Math.hypot(tgt.x - z.x, tgt.z - z.z);
        const curDistToLocal = Math.hypot(pPos.x - z.x, pPos.z - z.z);
        if (z.strikeT > 0) {
          const strikeDur = z.strikeDur || 0.54;
          z.strikeT = Math.max(0, z.strikeT - dt);
          const sProg = 1 - z.strikeT / strikeDur;
          if (sProg >= 0.48 && !z.strikeHitDone) {
            z.strikeHitDone = true;
            if (z.isToxic && curDistToTgt > touchAttackDist + 0.6) {
              const fromV = new THREE.Vector3(z.x, z.y + 1.48, z.z);
              const toV   = new THREE.Vector3(tgt.x, 0.35, tgt.z);
              spawnAcidSpit(fromV, toV);
              if (mp.active && mp.isHost) {
                broadcastZombieFx({ kind: 'spit', from: [fromV.x, fromV.y, fromV.z], to: [toV.x, toV.y, toV.z] });
              }
            } else if (curDistToTgt <= touchAttackDist + 0.40) {
              if (tgt.isLocal) {
                applyLocalPlayerDamage(z.dmg, z.isBrute ? 0.42 : 0.25);
                if (state !== 'playing') break;
              } else if (mp.active && mp.isHost) {
                broadcastZombieFx({ kind: 'pdmg', toId: tgt.id, dmg: z.dmg, shake: z.isBrute ? 0.42 : 0.25 });
              }
            }
          }
          animateHumanoidZombie(z.mesh, z.walkT, 0, dt, sProg, z.crawling, 0);
        } else {
          if (curDistToTgt <= touchAttackDist && z.atkCd <= 0) {
            z.strikeT = z.strikeDur || 0.54;
            z.strikeHitDone = false;
            z.atkCd = z.isLeaper ? 0.85 : 1.05;
          }
          if (stepSpeed > 0.1) z.walkT += dt * stepSpeed * 2.3;
          if (curDistToLocal < 24 || ((frameTick + zi) & 1) === 0) {
            animateHumanoidZombie(z.mesh, z.walkT, stepSpeed / 4.2, curDistToLocal < 24 ? dt : dt * 2, 0, z.crawling, z.leapT > 0 ? 1 : 0);
          }
        }
      }

      if (mp.active && mp.isHost) {
        mpZombieSyncAccum += dt;
        if (mpZombieSyncAccum >= 0.082) {
          mpZombieSyncAccum = 0;
          const packed = zombies.map((z) => {
            const vIdx = Math.max(0, ZOMBIE_VARIANTS.indexOf(z.variant));
            const sProg = z.strikeT > 0 ? +(1 - z.strikeT / (z.strikeDur || 0.54)).toFixed(2) : 0;
            return [
              z.id, vIdx,
              +z.x.toFixed(2), +z.y.toFixed(2), +z.z.toFixed(2),
              +z.yaw.toFixed(2),
              z.crawling ? 1 : 0,
              sProg,
              z.leapT > 0 ? 1 : 0,
              encodeSeveredMask(z.mesh?.userData?.severedParts)
            ];
          });
          broadcastZombieSync({ w: player.wave, rem: zombiesToSpawn, z: packed });
        }
      }
    } else {
      for (let zi = 0; zi < zombies.length; zi++) {
        const z = zombies[zi];
        const prevZx = z.x, prevZz = z.z;
        const alpha = Math.min(1, dt * 13);
        z.x += (z.tx - z.x) * alpha;
        z.y += (z.ty - z.y) * alpha;
        z.z += (z.tz - z.z) * alpha;
        let dyaw = z.tyaw - z.yaw;
        if (dyaw > Math.PI) dyaw -= Math.PI * 2;
        if (dyaw < -Math.PI) dyaw += Math.PI * 2;
        z.yaw += dyaw * alpha;

        z.mesh.position.set(z.x, z.y, z.z);
        z.mesh.rotation.y = z.yaw;

        const cSpd = Math.hypot(z.x - prevZx, z.z - prevZz) / Math.max(dt, 0.001);
        if (cSpd > 0.15) z.walkT += dt * cSpd * 2.3;
        animateHumanoidZombie(z.mesh, z.walkT, cSpd / 4.2, dt, z.remoteStrikeProg || 0, z.crawling, z.remoteLeaping ? 1 : 0);

        if (z.crawling) {
          z.bleedCd = Math.max(0, (z.bleedCd || 0) - dt);
          const movedB = Math.hypot(z.x - (z.lastBloodX ?? z.x), z.z - (z.lastBloodZ ?? z.z));
          if (z.bleedCd <= 0 && movedB > 0.42) {
            z.lastBloodX = z.x; z.lastBloodZ = z.z; z.bleedCd = 0.20;
            spawnBloodTrailMark(z.x, z.z, 'smear', 0.78, -z.yaw + Math.PI * 0.5);
          }
        }
      }
    }

    for (let i = acidSpits.length - 1; i >= 0; i--) {
      const sp = acidSpits[i];
      sp.life -= dt;
      sp.vy -= 14.0 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      const dPl = Math.hypot(sp.mesh.position.x - pPos.x, sp.mesh.position.z - pPos.z);
      const hitFloor = sp.mesh.position.y <= 0.14;
      const hitPl = dPl < 0.72 && Math.abs(sp.mesh.position.y - pPos.y) < 1.05;
      if (hitFloor || hitPl || sp.life <= 0) {
        if (hitPl) applyLocalPlayerDamage(12, 0.22, '☣️ ¡Impacto de ácido tóxico!');
        spawnAcidPool(sp.mesh.position.x, sp.mesh.position.z, 2.35, 8.5);
        worldGroup.remove(sp.mesh);
        acidSpits.splice(i, 1);
      }
    }

    for (let i = acidPools.length - 1; i >= 0; i--) {
      const ap = acidPools[i];
      ap.t += dt;
      const growK = Math.min(1, ap.t / 0.45);
      const fadeK = ap.t > ap.dur - 1.2 ? Math.max(0, (ap.dur - ap.t) / 1.2) : 1;
      const sz = ap.radius * 2 * (0.35 + 0.65 * growK) * (0.4 + 0.6 * fadeK);
      ap.mesh.scale.set(sz, sz, 1);
      ap.dmgCd = Math.max(0, ap.dmgCd - dt);
      if (ap.dmgCd <= 0 && fadeK > 0.3 && Math.hypot(pPos.x - ap.x, pPos.z - ap.z) < ap.radius * 0.85 && pPos.y < 1.35) {
        ap.dmgCd = 0.55;
        applyLocalPlayerDamage(6, 0.10);
      }
      if (ap.t >= ap.dur) {
        worldGroup.remove(ap.mesh);
        acidPools.splice(i, 1);
      }
    }

    physAccum += dt;
    if (physAccum >= 0.0155) {
      physics.step(Math.min(physAccum, 0.033), worldGroup);
      physAccum = 0;
    }

    // Spawnear charco expansivo de muerte en cuanto el cadáver toca el suelo + animar crecimiento suave del charco!
    for (let i = 0; i < physics.ragdolls.length; i++) {
      const rag = physics.ragdolls[i];
      if (!rag.removed && !rag.poolSpawned && rag.torsoBody) {
        const tp = rag.torsoBody.translation();
        if (tp.y < 0.52 || rag.age > 0.55) {
          rag.poolSpawned = true;
          spawnDeathBloodPool(tp.x, tp.z, rag.poolSize || 1.35);
        }
      }
    }
    for (let i = 0; i < bloodPools.length; i++) {
      const bp = bloodPools[i];
      if (bp.t < bp.dur) {
        bp.t = Math.min(bp.dur, bp.t + dt);
        const k = 1 - Math.pow(1 - bp.t / bp.dur, 2.4);
        const sz = bp.s0 + (bp.s1 - bp.s0) * k;
        bp.mesh.scale.set(sz, sz, 1);
      }
    }

    for (let i = shotTrails.length - 1; i >= 0; i--) {
      const st = shotTrails[i];
      st.life -= dt;
      st.mat.opacity = Math.max(0, (st.life / st.maxLife) * 0.52);
      if (st.life <= 0) { worldGroup.remove(st.line); st.line.geometry.dispose(); st.mat.dispose(); shotTrails.splice(i, 1); }
    }
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i];
      const step = tr.speed * dt;
      tr.mesh.position.addScaledVector(tr.dir, step);
      tr.remaining -= step;
      if (tr.remaining <= 0) {
        worldGroup.remove(tr.mesh);
        tracers.splice(i, 1);
      }
    }
    for (let i = fxParticles.length - 1; i >= 0; i--) {
      const p = fxParticles[i];
      p.life -= dt;
      p.vy -= 20.0 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.04) {
        p.mesh.position.y = 0.04;
        if (p.bounce) { p.vy = Math.abs(p.vy) * 0.42; p.vx *= 0.68; p.vz *= 0.68; }
        else { p.vy = 0; p.vx *= 0.5; p.vz *= 0.5; }
      }
      if (p.bounce) {
        const sp = Math.hypot(p.vx, p.vy, p.vz);
        if (sp > 0.35) { p.mesh.rotation.x += dt * (p.isMag ? 6.5 : 11); p.mesh.rotation.z += dt * (p.isMag ? 5.0 : 8); }
      }
      if (p.isMag && p.life < 0.55) {
        const scFade = Math.max(0.01, p.life / 0.55);
        p.mesh.scale.multiplyScalar(Math.pow(scFade, dt * 8));
      }
      if (p.life <= 0) {
        worldGroup.remove(p.mesh);
        fxParticles.splice(i, 1);
      }
    }
    // Animación volumétrica de explosiones (fuego, onda expansiva, humo ascendente y luz)
    for (let i = explosionFX.length - 1; i >= 0; i--) {
      const fx = explosionFX[i];
      fx.t += dt;
      const k = Math.min(1, fx.t / fx.dur);
      if (fx.kind === 'light') {
        fx.obj.intensity = 22 * Math.pow(1 - k, 2);
      } else if (fx.kind === 'fire') {
        const sc = THREE.MathUtils.lerp(fx.s0, fx.s1, 1 - Math.pow(1 - k, 2.2));
        fx.obj.scale.setScalar(sc);
        fx.obj.position.y += fx.vy * dt;
        fx.obj.rotation.y += dt * 3;
        fx.obj.material.opacity = Math.max(0, (1 - k) * 0.95);
      } else if (fx.kind === 'ring') {
        const sc = THREE.MathUtils.lerp(fx.s0, fx.s1, k);
        fx.obj.scale.setScalar(sc);
        fx.obj.material.opacity = Math.max(0, (1 - k) * 0.75);
      } else if (fx.kind === 'smoke') {
        const sc = THREE.MathUtils.lerp(fx.s0, fx.s1, Math.pow(k, 0.7));
        fx.obj.scale.setScalar(sc);
        fx.obj.position.x += fx.vx * dt;
        fx.obj.position.y += fx.vy * dt * (1 - k * 0.45);
        fx.obj.position.z += fx.vz * dt;
        fx.obj.rotation.x += dt * 0.6; fx.obj.rotation.y += dt * 0.8;
        fx.obj.material.opacity = Math.max(0, (1 - k) * 0.72);
      }
      if (fx.t >= fx.dur) {
        worldGroup.remove(fx.obj);
        if (fx.obj.material) fx.obj.material.dispose();
        explosionFX.splice(i, 1);
      }
    }
  }

  renderer.render(scene, viewMode === '2d' && state === 'playing' ? camOrtho : camPersp);
}

(async () => {
  const statusEl = document.getElementById('loadStatus');
  const barEl = document.getElementById('bootBar');
  const loaderEl = document.getElementById('bootLoader');
  const setProg = (pct) => { if (barEl) barEl.style.width = `${Math.max(10, Math.min(100, pct))}%`; };

  try {
    if (statusEl) statusEl.textContent = 'Cargando motor gráfico...';
    setProg(22);
    await physics.init();
    setProg(42);
    await loadAllAssets((frac) => {
      if (typeof frac === 'number') setProg(42 + frac * 50);
    });
    setProg(100);
    // Conectar Supabase en segundo plano (carga perfil, logros previos y Naes sin retrasar el arranque!)
    initSupabaseSession(() => {
      syncProfileToLocals();
      syncLobbyMetaUI();
      if (state === 'lobby' && lobbySubScreen === 'main') rebuildLobbySquad(false);
      if (state === 'lobby' && lobbySubScreen === 'squad') renderSquadLobbyUI();
      if (!document.getElementById('profileModal').classList.contains('hidden')) renderProfileModal();
      if (!document.getElementById('friendsModal').classList.contains('hidden')) renderSocialModal();
    });

    window.__nxsBooted = true;
    document.getElementById('playBtn').disabled = false;
    enterLobby();
    applyTouchLayout();
    requestAnimationFrame(loop);

    const inviteCode = new URLSearchParams(window.location.search).get('room');
    if (inviteCode && inviteCode.trim().length >= 4) {
      setTimeout(async () => {
        setLobbySubScreen('squad');
        await handleJoinRoomCode(inviteCode);
      }, 650);
    }
    if (loaderEl) {
      loaderEl.classList.add('fade-out');
      setTimeout(() => loaderEl.classList.add('hidden'), 380);
    }
  } catch (err) {
    if (statusEl) {
      statusEl.style.color = '#f87171';
      statusEl.textContent = 'Error del motor gráfico: ' + (err?.message || 'no se pudo inicializar');
    }
  }
})();

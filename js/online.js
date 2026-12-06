import { SUPABASE_CONFIG, WEAPON_DB, SWAT_SKINS, HEADGEAR_MODES, ACHIEVEMENTS_DB } from './config.js?v=45';

const VALID_VEST_CAMOS = new Set(['woodland', 'multicam', 'urban', 'blackops']);
const safeVestCamo = (value) => VALID_VEST_CAMOS.has(value) ? value : 'blackops';

let supabase = null;
let supabaseReady = false;
let saveDebounceTimer = null;
let inboxChannel = null;
let onlinePresenceChannel = null;
let cachedJugadorRowId = null;

function readJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function makeNumericIdFromSeed(seedStr) {
  if (!seedStr) return String(100000 + Math.floor(Math.random() * 900000));
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return String(100000 + (h % 900000));
}

function cleanNumericCode(raw, fallbackSeed) {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  return digits.length > 0 ? digits : makeNumericIdFromSeed(fallbackSeed);
}

function makeGuestPlayerCode(seed = savedPeerId) {
  const digits = makeNumericIdFromSeed(seed).slice(-6).padStart(6, '0');
  return `INV-${digits}`;
}

function extractLegacyLogros(raw, metaOut = null) {
  const ids = [];
  if (!raw) return ids;
  let val = raw;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return ids;
    try { val = JSON.parse(trimmed); }
    catch { return trimmed.split(',').map((s) => s.trim()).filter(Boolean); }
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      if (typeof item === 'string' && item.trim()) {
        ids.push(item.trim());
      } else if (item && typeof item === 'object') {
        const unlocked = (item.unlocked === undefined && item.desbloqueado === undefined && item.done === undefined)
          ? true
          : !!(item.unlocked || item.desbloqueado || item.done);
        const id = item.id || item.logro_id || item.key || item.codigo || item.nombre || item.name;
        if (unlocked && id) {
          const sid = String(id).trim();
          ids.push(sid);
          if (metaOut) {
            metaOut[sid] = {
              name: item.name || item.nombre || item.titulo || sid,
              desc: item.desc || item.descripcion || 'Logro de tu cuenta',
              icon: item.icon || item.icono || '🏅'
            };
          }
        }
      }
    }
  } else if (typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      if (!v) continue;
      if (v === true || v === 1 || v === 'true') {
        ids.push(k);
      } else if (typeof v === 'object') {
        const unlocked = (v.unlocked === undefined && v.desbloqueado === undefined) ? true : !!(v.unlocked || v.desbloqueado);
        if (unlocked) {
          ids.push(k);
          if (metaOut) {
            metaOut[k] = {
              name: v.name || v.nombre || v.titulo || k,
              desc: v.desc || v.descripcion || 'Logro de tu cuenta',
              icon: v.icon || v.icono || '🏅'
            };
          }
        }
      }
    }
  }
  return Array.from(new Set(ids));
}

function scanLocalStorageLegacyLogros(metaOut) {
  const recovered = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const kl = k.toLowerCase();
      if (kl === 'nxs3d_logros' || kl === 'nxs3d_logros_meta') continue;
      if (kl.includes('logro') || kl.includes('achiev') || (kl.includes('nxs') && (kl.includes('save') || kl.includes('perfil') || kl.includes('player') || kl.includes('data')))) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && (kl.includes('logro') || kl.includes('achiev'))) {
            recovered.push(...extractLegacyLogros(parsed, metaOut));
          } else if (parsed && typeof parsed === 'object') {
            if (parsed.logros) recovered.push(...extractLegacyLogros(parsed.logros, metaOut));
            if (parsed.achievements) recovered.push(...extractLegacyLogros(parsed.achievements, metaOut));
            if (kl.includes('logro') || kl.includes('achiev')) recovered.push(...extractLegacyLogros(parsed, metaOut));
          }
        } catch {}
      }
    }
  } catch {}
  return Array.from(new Set(recovered));
}

const savedPeerId = localStorage.getItem('nxs3d_peer_id') || ('p_' + Math.random().toString(36).slice(2, 10));
localStorage.setItem('nxs3d_peer_id', savedPeerId);
const liveSessionId = 's_' + Date.now().toString(36).slice(-4) + '_' + Math.random().toString(36).slice(2, 8);

// Los perfiles locales quedan separados: el invitado nunca debe reutilizar
// el progreso de la última cuenta Google que inició sesión en este navegador.
const GUEST_PROFILE_STORAGE_KEY = 'nxs3d_profile_v2:guest';
const USER_PROFILE_STORAGE_PREFIX = 'nxs3d_profile_v2:user:';
const PROFILE_SNAPSHOT_FIELDS = [
  'playerCode', 'tag', 'avatarUrl', 'naes', 'skin', 'vestCamo', 'headgear',
  'primary', 'secondary', 'ownedWeapons', 'ownedHeadgear', 'ownedSkins',
  'logros', 'legacyLogroMeta', 'friends', 'bajas_totales', 'jefes_derrotados',
  'ronda_maxima', 'partidas_jugadas', 'extraApariencia', 'extraEstadisticas'
];

function makeDefaultProfileData(seed = savedPeerId) {
  return {
    playerCode: makeGuestPlayerCode(seed),
    tag: 'OPERADOR',
    avatarUrl: '',
    naes: 1200,
    skin: 'sas_black',
    vestCamo: 'blackops',
    headgear: 'none',
    primary: 'ak47',
    secondary: 'glock18',
    ownedWeapons: ['glock18', 'ak47'],
    ownedHeadgear: ['none'],
    ownedSkins: ['sas_black'],
    logros: [],
    legacyLogroMeta: {},
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    rlsWarning: '',
    bajas_totales: 0,
    jefes_derrotados: 0,
    ronda_maxima: 0,
    partidas_jugadas: 0,
    extraApariencia: {},
    extraEstadisticas: {}
  };
}

function accountProfileStorageKey(userId) {
  return USER_PROFILE_STORAGE_PREFIX + encodeURIComponent(String(userId || ''));
}

function preserveLegacySharedProfile() {
  // Copia los datos antiguos a una copia de seguridad no visible en modo invitado.
  // No se borran para que el progreso antiguo pueda recuperarse si hiciera falta.
  const backupKey = 'nxs3d_profile_legacy_backup_v1';
  if (localStorage.getItem(backupKey)) return;
  const legacyKeys = [
    'nxs3d_player_code', 'nxs3d_avatar', 'nxs3d_name', 'nxs3d_naes',
    'nxs3d_skin', 'nxs3d_vest_camo', 'nxs3d_headgear', 'nxs3d_primary',
    'nxs3d_secondary', 'nxs3d_owned_weps', 'nxs3d_owned_hg',
    'nxs3d_owned_skins', 'nxs3d_logros', 'nxs3d_logros_meta',
    'nxs3d_friends', 'nxs3d_kills', 'nxs3d_bosses', 'nxs3d_maxwave',
    'nxs3d_matches'
  ];
  const backup = {};
  for (const key of legacyKeys) {
    const value = localStorage.getItem(key);
    if (value !== null) backup[key] = value;
  }
  if (Object.keys(backup).length) {
    try { localStorage.setItem(backupKey, JSON.stringify(backup)); } catch {}
  }
}
preserveLegacySharedProfile();

export const profile = {
  userId: null,
  perfilRowId: null,
  email: null,
  isGoogle: false,
  ...makeDefaultProfileData(savedPeerId)
};

function applyProfileSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return;
  for (const field of PROFILE_SNAPSHOT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(snapshot, field)) {
      const value = snapshot[field];
      try { profile[field] = value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value; }
      catch { profile[field] = value; }
    }
  }
}

function readProfileSnapshot(storageKey) {
  const snapshot = readJsonLS(storageKey, null);
  return snapshot && typeof snapshot === 'object' ? snapshot : null;
}

function resetProfileData(seed = savedPeerId) {
  Object.assign(profile, makeDefaultProfileData(seed), {
    userId: null,
    perfilRowId: null,
    email: null,
    isGoogle: false
  });
}

function sanitizeProfile() {
  if (profile.userId) {
    const accountDigits = String(profile.playerCode ?? '').replace(/\D+/g, '');
    profile.playerCode = accountDigits || 'PENDIENTE';
  } else {
    const guestRaw = String(profile.playerCode ?? '');
    profile.playerCode = /^INV-\d{6}$/.test(guestRaw) ? guestRaw : makeGuestPlayerCode(getMyAccountId());
  }
  if (!Array.isArray(profile.ownedWeapons)) profile.ownedWeapons = ['glock18', 'ak47'];
  if (!profile.ownedWeapons.includes('glock18')) profile.ownedWeapons.push('glock18');
  if (!profile.ownedWeapons.includes('ak47')) profile.ownedWeapons.push('ak47');

  if (!Array.isArray(profile.ownedHeadgear)) profile.ownedHeadgear = ['none'];
  if (!profile.ownedHeadgear.includes('none')) profile.ownedHeadgear.push('none');

  if (!Array.isArray(profile.ownedSkins)) profile.ownedSkins = ['sas_black'];
  if (!profile.ownedSkins.includes('sas_black')) profile.ownedSkins.push('sas_black');

  if (!Array.isArray(profile.logros)) profile.logros = [];
  if (!Array.isArray(profile.friends)) profile.friends = [];
  if (!Array.isArray(profile.incomingRequests)) profile.incomingRequests = [];
  if (!Array.isArray(profile.outgoingRequests)) profile.outgoingRequests = [];
  if (!profile.legacyLogroMeta || typeof profile.legacyLogroMeta !== 'object') profile.legacyLogroMeta = {};
  if (!profile.extraApariencia || typeof profile.extraApariencia !== 'object') profile.extraApariencia = {};
  if (!profile.extraEstadisticas || typeof profile.extraEstadisticas !== 'object') profile.extraEstadisticas = {};
  if (!SWAT_SKINS[profile.skin] || !profile.ownedSkins.includes(profile.skin)) profile.skin = 'sas_black';
  profile.vestCamo = safeVestCamo(profile.vestCamo);
  if (!HEADGEAR_MODES[profile.headgear] || !profile.ownedHeadgear.includes(profile.headgear)) profile.headgear = 'none';
  if (!WEAPON_DB[profile.primary] || !profile.ownedWeapons.includes(profile.primary)) profile.primary = 'ak47';
  if (!WEAPON_DB[profile.secondary] || !profile.ownedWeapons.includes(profile.secondary)) profile.secondary = 'glock18';
  if (!Number.isFinite(profile.naes) || profile.naes < 0) profile.naes = 0;
  for (const field of ['bajas_totales', 'jefes_derrotados', 'ronda_maxima', 'partidas_jugadas']) {
    const n = Number(profile[field]);
    profile[field] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }
}

// Al iniciar, se recupera SOLO el perfil invitado; jamás las antiguas claves
// compartidas, que podían contener datos de una cuenta autenticada.
applyProfileSnapshot(readProfileSnapshot(GUEST_PROFILE_STORAGE_KEY));
sanitizeProfile();

function activateGuestProfile() {
  resetProfileData(savedPeerId);
  applyProfileSnapshot(readProfileSnapshot(GUEST_PROFILE_STORAGE_KEY));
  profile.userId = null;
  profile.perfilRowId = null;
  profile.email = null;
  profile.isGoogle = false;
  profile.incomingRequests = [];
  profile.outgoingRequests = [];
  cachedJugadorRowId = null;
  if (typeof onlineFriendIds !== 'undefined') onlineFriendIds.clear();
  sanitizeProfile();
  saveProfileLocal();
}

function activateAccountProfile(user) {
  const userId = String(user?.id || '');
  resetProfileData(userId || savedPeerId);
  applyProfileSnapshot(readProfileSnapshot(accountProfileStorageKey(userId)));
  profile.userId = userId || null;
  profile.perfilRowId = userId || null;
  profile.email = user?.email || '';
  profile.isGoogle = !!userId;
  profile.incomingRequests = [];
  profile.outgoingRequests = [];
  sanitizeProfile();
}

export function getMyAccountId() {
  return profile.perfilRowId || profile.userId || savedPeerId;
}

function getAllMyCloudUuids() {
  const set = new Set();
  if (profile.userId) set.add(profile.userId);
  if (profile.perfilRowId) set.add(profile.perfilRowId);
  if (cachedJugadorRowId) set.add(cachedJugadorRowId);
  return Array.from(set);
}

export function saveProfileLocal() {
  sanitizeProfile();
  const storageKey = profile.userId
    ? accountProfileStorageKey(profile.userId)
    : GUEST_PROFILE_STORAGE_KEY;
  const snapshot = {};
  for (const field of PROFILE_SNAPSHOT_FIELDS) {
    const value = profile[field];
    try { snapshot[field] = value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value; }
    catch { snapshot[field] = value; }
  }
  try { localStorage.setItem(storageKey, JSON.stringify(snapshot)); }
  catch (e) { console.warn('No se pudo guardar el perfil local:', e?.message); }
}

// Inicializa el espacio del invitado sin leer ni sobrescribir las claves antiguas compartidas.
saveProfileLocal();

export function isSupabaseConnected() { return supabaseReady && !!supabase; }

async function ensureSupabaseClient() {
  if (supabase) return supabase;
  try {
    const mod = await Promise.race([
      import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('supabase timeout')), 6000))
    ]);
    if (mod?.createClient) {
      supabase = mod.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      supabaseReady = true;
    }
  } catch (e) {
    console.warn('Supabase offline/fallback:', e?.message);
    supabaseReady = false;
  }
  return supabase;
}

export const onlineFriendIds = new Set();

export async function initSupabaseSession(onProfileUpdated) {
  const sb = await ensureSupabaseClient();
  if (!sb) return false;

  try {
    const { data } = await sb.auth.getSession();
    if (data?.session?.user) {
      await loadCloudProfile(data.session.user);
      onProfileUpdated?.();
    } else {
      activateGuestProfile();
      onProfileUpdated?.();
    }
    await subscribePersonalInboxAndPresence();
    sb.auth.onAuthStateChange(async (_evt, session) => {
      if (session?.user) {
        await loadCloudProfile(session.user);
      } else {
        if (profile.userId) saveProfileLocal();
        activateGuestProfile();
      }
      await subscribePersonalInboxAndPresence();
      onProfileUpdated?.();
    });
    return true;
  } catch {
    return false;
  }
}

function extractGoogleAvatar(user) {
  if (!user) return '';
  const m = user.user_metadata || {};
  const id0 = Array.isArray(user.identities) && user.identities[0]?.identity_data ? user.identities[0].identity_data : {};
  return m.avatar_url || m.picture || id0.avatar_url || id0.picture || '';
}

function buildPlayerCardFromRows(fid, pRow, jRow) {
  const apP = (pRow?.apariencia && typeof pRow.apariencia === 'object') ? pRow.apariencia : {};
  const apJ = (jRow?.apariencia && typeof jRow.apariencia === 'object') ? jRow.apariencia : {};
  const ap = { ...apJ, ...apP };
  const est = (pRow?.estadisticas && typeof pRow.estadisticas === 'object') ? pRow.estadisticas : {};
  const displayTag = (pRow?.apodo_elegido && pRow?.apodo)
    ? pRow.apodo
    : (pRow?.apodo || pRow?.tag || jRow?.tag || 'OPERADOR');
  const numId = pRow?.numero != null
    ? String(pRow.numero).replace(/\D+/g, '')
    : cleanNumericCode(ap.numero ?? ap.playerCode, fid);

  return {
    id: pRow?.id || jRow?.auth_id || jRow?.id || fid,
    email: pRow?.email || jRow?.email || '',
    playerCode: numId,
    tag: String(displayTag).slice(0, 18),
    avatarUrl: pRow?.foto_url || jRow?.avatar_url || ap.avatarUrl || '',
    skin: ap.skin && SWAT_SKINS[ap.skin] ? ap.skin : 'sas_black',
    vestCamo: safeVestCamo(ap.vestCamo),
    headgear: ap.headgear && HEADGEAR_MODES[ap.headgear] ? ap.headgear : 'none',
    wep: ap.primary && WEAPON_DB[ap.primary] ? ap.primary : 'ak47',
    secondary: ap.secondary && WEAPON_DB[ap.secondary] ? ap.secondary : 'glock18',
    bajas_totales: Math.max(Number(est.bajas_totales ?? est.bajas ?? est.kills ?? 0) || 0, Number(jRow?.bajas_totales) || 0),
    jefes_derrotados: Math.max(Number(est.jefes_derrotados ?? est.jefes ?? est.bosses ?? 0) || 0, Number(jRow?.jefes_derrotados) || 0),
    ronda_maxima: Math.max(Number(est.ronda_maxima ?? est.ronda ?? est.maxWave ?? 0) || 0, Number(jRow?.ronda_maxima) || 0),
    partidas_jugadas: Math.max(Number(est.partidas_jugadas ?? est.partidas ?? est.matches ?? 0) || 0, Number(jRow?.partidas_jugadas) || 0),
    logros: Array.from(new Set([
      ...extractLegacyLogros(pRow?.logros),
      ...extractLegacyLogros(ap.logros || ap.achievements)
    ]))
  };
}

async function hydratePlayerCardsByIds(uuids) {
  const uniqueIds = Array.from(new Set((uuids || []).filter(Boolean)));
  const cardMap = new Map();
  if (!supabase || uniqueIds.length === 0) return cardMap;

  const [pRes, jByIdRes, jByAuthRes] = await Promise.all([
    supabase.from('perfiles').select('id, tag, apodo, apodo_elegido, email, numero, foto_url, apariencia, logros, estadisticas').in('id', uniqueIds),
    supabase.from('jugadores').select('id, auth_id, email, tag, avatar_url, apariencia, bajas_totales, ronda_maxima, jefes_derrotados, partidas_jugadas').in('id', uniqueIds),
    supabase.from('jugadores').select('id, auth_id, email, tag, avatar_url, apariencia, bajas_totales, ronda_maxima, jefes_derrotados, partidas_jugadas').in('auth_id', uniqueIds)
  ]);

  const pMap = new Map();
  for (const p of (pRes.data || [])) pMap.set(p.id, p);
  const jMap = new Map();
  for (const j of [...(jByIdRes.data || []), ...(jByAuthRes.data || [])]) {
    if (j.id) jMap.set(j.id, j);
    if (j.auth_id) jMap.set(j.auth_id, j);
  }

  for (const uid of uniqueIds) {
    cardMap.set(uid, buildPlayerCardFromRows(uid, pMap.get(uid) || null, jMap.get(uid) || null));
  }
  return cardMap;
}

export async function refreshFriendsFromCloud() {
  const sb = await ensureSupabaseClient();
  const myIds = getAllMyCloudUuids();
  if (!sb || myIds.length === 0) return;

  try {
    const [rDe, rPara] = await Promise.all([
      sb.from('amigos').select('de, para, estado, creado_en').in('de', myIds),
      sb.from('amigos').select('de, para, estado, creado_en').in('para', myIds)
    ]);

    if (rDe.error && rPara.error) {
      profile.rlsWarning = 'Permisos RLS de Supabase bloquean la lectura de la tabla amigos.';
      return;
    }
    profile.rlsWarning = '';

    const mySet = new Set(myIds);
    const allRels = [...(rDe.data || []), ...(rPara.data || [])];
    const acceptedIds = new Set();
    const incomingIds = new Set();
    const outgoingIds = new Set();

    for (const rel of allRels) {
      const st = String(rel.estado || '').toLowerCase();
      const iAmSender = mySet.has(rel.de);
      const otherId = iAmSender ? rel.para : rel.de;
      if (!otherId || mySet.has(otherId)) continue;

      if (st === 'aceptado' || st === 'accepted') {
        acceptedIds.add(otherId);
      } else if (st === 'pendiente' || st === 'pending') {
        if (iAmSender) outgoingIds.add(otherId);
        else incomingIds.add(otherId);
      }
    }

    // Limpiar duplicados (si ya es amigo aceptado, no aparece en pendientes)
    for (const id of acceptedIds) { incomingIds.delete(id); outgoingIds.delete(id); }

    const allOtherIds = Array.from(new Set([...acceptedIds, ...incomingIds, ...outgoingIds]));
    const cards = await hydratePlayerCardsByIds(allOtherIds);

    profile.friends = Array.from(acceptedIds).map((id) => cards.get(id)).filter(Boolean);
    profile.incomingRequests = Array.from(incomingIds).map((id) => cards.get(id)).filter(Boolean);
    profile.outgoingRequests = Array.from(outgoingIds).map((id) => cards.get(id)).filter(Boolean);
    saveProfileLocal();
  } catch (e) {
    console.warn('Error cargando amigos:', e?.message);
  }
}

export async function searchPlayersByQuery(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return { results: [], error: 'Escribe un ID numérico o nombre para buscar' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { results: [], error: 'Sin conexión con Supabase' };

  const myIds = new Set(getAllMyCloudUuids());
  const byId = new Map();
  const safeQ = q.replace(/[%_,()]/g, '');

  try {
    // 1) Buscar en public.perfiles (por numero exacto, UUID o apodo/tag)
    const pHits = [];
    if (/^\d+$/.test(q)) {
      const rNum = await sb.from('perfiles').select('id, tag, apodo, apodo_elegido, email, numero, foto_url, apariencia, logros, estadisticas').eq('numero', Number(q)).limit(8);
      if (!rNum.error && rNum.data) pHits.push(...rNum.data);
    }
    if (q.length >= 24 && q.includes('-')) {
      const rId = await sb.from('perfiles').select('id, tag, apodo, apodo_elegido, email, numero, foto_url, apariencia, logros, estadisticas').eq('id', q).limit(4);
      if (!rId.error && rId.data) pHits.push(...rId.data);
    }
    if (safeQ.length >= 2) {
      const [rAp, rTag] = await Promise.all([
        sb.from('perfiles').select('id, tag, apodo, apodo_elegido, email, numero, foto_url, apariencia, logros, estadisticas').ilike('apodo', `%${safeQ}%`).limit(10),
        sb.from('perfiles').select('id, tag, apodo, apodo_elegido, email, numero, foto_url, apariencia, logros, estadisticas').ilike('tag', `%${safeQ}%`).limit(10)
      ]);
      if (!rAp.error && rAp.data) pHits.push(...rAp.data);
      if (!rTag.error && rTag.data) pHits.push(...rTag.data);
    }

    // 2) Buscar también en public.jugadores (UNRESTRICTED — siempre accesible aunque perfiles tenga RLS!)
    const jHits = [];
    if (/^\d+$/.test(q)) {
      const rJNum = await sb.from('jugadores').select('id, auth_id, email, tag, avatar_url, apariencia, bajas_totales, ronda_maxima, jefes_derrotados, partidas_jugadas').filter('apariencia->>numero', 'eq', q).limit(6);
      if (!rJNum.error && rJNum.data) jHits.push(...rJNum.data);
    }
    if (q.length >= 24 && q.includes('-')) {
      const [rJ1, rJ2] = await Promise.all([
        sb.from('jugadores').select('id, auth_id, email, tag, avatar_url, apariencia, bajas_totales, ronda_maxima, jefes_derrotados, partidas_jugadas').eq('id', q).limit(4),
        sb.from('jugadores').select('id, auth_id, email, tag, avatar_url, apariencia, bajas_totales, ronda_maxima, jefes_derrotados, partidas_jugadas').eq('auth_id', q).limit(4)
      ]);
      if (!rJ1.error && rJ1.data) jHits.push(...rJ1.data);
      if (!rJ2.error && rJ2.data) jHits.push(...rJ2.data);
    }
    if (safeQ.length >= 2) {
      const rJTag = await sb.from('jugadores').select('id, auth_id, email, tag, avatar_url, apariencia, bajas_totales, ronda_maxima, jefes_derrotados, partidas_jugadas').ilike('tag', `%${safeQ}%`).limit(12);
      if (!rJTag.error && rJTag.data) jHits.push(...rJTag.data);
    }

    const pMap = new Map();
    for (const p of pHits) pMap.set(p.id, p);
    const jMap = new Map();
    for (const j of jHits) {
      if (j.auth_id) jMap.set(j.auth_id, j);
      if (j.id) jMap.set(j.id, j);
    }

    const allFoundIds = Array.from(new Set([...pMap.keys(), ...jHits.map((j) => j.auth_id || j.id)]));
    for (const uid of allFoundIds) {
      if (!uid) continue;
      const card = buildPlayerCardFromRows(uid, pMap.get(uid) || null, jMap.get(uid) || null);
      byId.set(card.id, card);
    }

    // Completar datos faltantes con hidratación cruzada
    if (byId.size > 0) {
      const hydrated = await hydratePlayerCardsByIds(Array.from(byId.keys()));
      for (const [uid, hCard] of hydrated.entries()) byId.set(uid, hCard);
    }

    // Si buscas tu propio ID o nombre y aún no apareció (ej. modo invitado), inclúyete directamente!
    const qLow = q.toLowerCase();
    const matchesSelf = (q === String(profile.playerCode)) || myIds.has(q) || (safeQ.length >= 2 && profile.tag.toLowerCase().includes(qLow));
    const selfAlreadyIn = Array.from(byId.values()).some((c) => myIds.has(c.id) || String(c.playerCode) === String(profile.playerCode));
    if (matchesSelf && !selfAlreadyIn) {
      const myKey = getMyAccountId();
      byId.set(myKey, {
        id: myKey,
        email: profile.email || '',
        playerCode: profile.playerCode,
        tag: profile.tag,
        avatarUrl: profile.avatarUrl || '',
        skin: profile.skin,
        vestCamo: profile.vestCamo,
        headgear: profile.headgear,
        wep: profile.primary,
        secondary: profile.secondary,
        bajas_totales: profile.bajas_totales,
        jefes_derrotados: profile.jefes_derrotados,
        ronda_maxima: profile.ronda_maxima,
        partidas_jugadas: profile.partidas_jugadas,
        logros: [...profile.logros]
      });
    }

    const friendSet = new Set(profile.friends.map((f) => f.id));
    const incSet = new Set(profile.incomingRequests.map((f) => f.id));
    const outSet = new Set(profile.outgoingRequests.map((f) => f.id));

    const results = Array.from(byId.values()).map((c) => {
      const isSelf = myIds.has(c.id) || c.id === getMyAccountId() || String(c.playerCode) === String(profile.playerCode);
      const relation = isSelf
        ? 'self'
        : (friendSet.has(c.id) ? 'friend' : (incSet.has(c.id) ? 'incoming' : (outSet.has(c.id) ? 'outgoing' : 'none')));
      return { ...c, isSelf, relation };
    });

    return { results, error: null };
  } catch (e) {
    return { results: [], error: e?.message || 'Error al buscar jugadores' };
  }
}

export async function fetchPlayerFullProfile(targetId, fallbackCard = null) {
  const sb = await ensureSupabaseClient();
  let card = fallbackCard ? { ...fallbackCard } : null;
  if (sb && targetId) {
    try {
      const map = await hydratePlayerCardsByIds([targetId]);
      const fresh = map.get(targetId);
      if (fresh) card = { ...(card || {}), ...fresh };
      if (card?.email) {
        const lr = await sb.from('logros_jugador').select('logro_id').eq('jugador_email', card.email);
        if (!lr.error && Array.isArray(lr.data)) {
          const extra = lr.data.map((r) => String(r.logro_id || '').trim()).filter(Boolean);
          card.logros = Array.from(new Set([...(card.logros || []), ...extra]));
        }
      }
    } catch {}
  }
  if (!card) return null;
  const myIdSet = new Set([...getAllMyCloudUuids(), getMyAccountId()]);
  const isSelf = myIdSet.has(card.id) || String(card.playerCode) === String(profile.playerCode);
  const friendSet = new Set(profile.friends.map((f) => f.id));
  const incSet = new Set(profile.incomingRequests.map((f) => f.id));
  const outSet = new Set(profile.outgoingRequests.map((f) => f.id));
  card.isSelf = isSelf;
  card.relation = isSelf ? 'self' : (friendSet.has(card.id) ? 'friend' : (incSet.has(card.id) ? 'incoming' : (outSet.has(card.id) ? 'outgoing' : 'none')));
  return card;
}

export async function loadCloudProfile(user) {
  if (!supabase || !user) return;
  if (profile.userId !== user.id) activateAccountProfile(user);
  profile.userId = user.id;
  profile.email = user.email || '';
  profile.isGoogle = true;
  const gAvatar = extractGoogleAvatar(user);
  if (gAvatar) profile.avatarUrl = gAvatar;

  const fallbackTag = user.user_metadata?.full_name || user.user_metadata?.name || (user.email ? user.email.split('@')[0] : 'OPERADOR');

  try {
    let perfilRow = null;
    const pr1 = await supabase.from('perfiles').select('*').eq('id', user.id).maybeSingle();
    if (!pr1.error && pr1.data) perfilRow = pr1.data;
    if (!perfilRow && user.email) {
      const pr2 = await supabase.from('perfiles').select('*').eq('email', user.email).maybeSingle();
      if (!pr2.error && pr2.data) perfilRow = pr2.data;
    }
    profile.perfilRowId = perfilRow?.id || user.id;

    let jugRow = null;
    const jr1 = await supabase.from('jugadores').select('*').eq('auth_id', user.id).maybeSingle();
    if (!jr1.error && jr1.data) jugRow = jr1.data;
    if (!jugRow) {
      const jr2 = await supabase.from('jugadores').select('*').eq('id', user.id).maybeSingle();
      if (!jr2.error && jr2.data) jugRow = jr2.data;
    }
    if (!jugRow && user.email) {
      const jr3 = await supabase.from('jugadores').select('*').eq('email', user.email).maybeSingle();
      if (!jr3.error && jr3.data) jugRow = jr3.data;
    }
    if (jugRow?.id) cachedJugadorRowId = jugRow.id;

    let logrosTablaIds = [];
    if (user.email) {
      const lr = await supabase.from('logros_jugador').select('logro_id').eq('jugador_email', user.email);
      if (!lr.error && Array.isArray(lr.data)) {
        logrosTablaIds = lr.data.map((r) => String(r.logro_id || '').trim()).filter(Boolean);
      }
    }

    if (perfilRow && perfilRow.numero != null && String(perfilRow.numero).trim() !== '') {
      profile.playerCode = String(perfilRow.numero).replace(/\D+/g, '') || 'PENDIENTE';
    } else {
      // La numeración real se asigna con una secuencia SQL; nunca se inventa en el navegador.
      profile.playerCode = 'PENDIENTE';
    }

    const cloudTag = (perfilRow?.apodo_elegido && perfilRow?.apodo)
      ? perfilRow.apodo
      : (perfilRow?.apodo || perfilRow?.tag || jugRow?.tag || '');
    if (cloudTag) profile.tag = String(cloudTag).slice(0, 18);
    else if (profile.tag === 'OPERADOR') profile.tag = String(fallbackTag).slice(0, 18);

    if (!profile.avatarUrl) {
      profile.avatarUrl = perfilRow?.foto_url || jugRow?.avatar_url || '';
    }

    const est = (perfilRow?.estadisticas && typeof perfilRow.estadisticas === 'object') ? perfilRow.estadisticas : {};
    profile.extraEstadisticas = { ...est };
    const estKills   = Number(est.bajas_totales ?? est.bajas ?? est.kills ?? 0) || 0;
    const estBosses  = Number(est.jefes_derrotados ?? est.jefes ?? est.bosses ?? 0) || 0;
    const estMaxWave = Number(est.ronda_maxima ?? est.ronda ?? est.maxWave ?? 0) || 0;
    const estMatches = Number(est.partidas_jugadas ?? est.partidas ?? est.matches ?? 0) || 0;

    profile.bajas_totales    = Math.max(profile.bajas_totales, estKills, Number(jugRow?.bajas_totales) || 0);
    profile.jefes_derrotados = Math.max(profile.jefes_derrotados, estBosses, Number(jugRow?.jefes_derrotados) || 0);
    profile.ronda_maxima     = Math.max(profile.ronda_maxima, estMaxWave, Number(jugRow?.ronda_maxima) || 0);
    profile.partidas_jugadas = Math.max(profile.partidas_jugadas, estMatches, Number(jugRow?.partidas_jugadas) || 0);

    const apP = (perfilRow?.apariencia && typeof perfilRow.apariencia === 'object') ? perfilRow.apariencia : {};
    const apJ = (jugRow?.apariencia && typeof jugRow.apariencia === 'object') ? jugRow.apariencia : {};
    const ap = { ...apJ, ...apP };
    profile.extraApariencia = { ...ap };

    const fromPerfilArr = extractLegacyLogros(perfilRow?.logros, profile.legacyLogroMeta);
    const fromAp        = extractLegacyLogros(ap.logros || ap.achievements, profile.legacyLogroMeta);
    profile.logros = Array.from(new Set([...fromPerfilArr, ...logrosTablaIds, ...fromAp, ...profile.logros]));

    if (typeof ap.naes === 'number' && Number.isFinite(ap.naes)) {
      profile.naes = Math.max(ap.naes, profile.naes);
    }
    if (Array.isArray(ap.ownedWeapons)) profile.ownedWeapons = Array.from(new Set([...ap.ownedWeapons, ...profile.ownedWeapons]));
    if (Array.isArray(ap.ownedHeadgear)) profile.ownedHeadgear = Array.from(new Set([...ap.ownedHeadgear, ...profile.ownedHeadgear]));
    if (Array.isArray(ap.ownedSkins)) profile.ownedSkins = Array.from(new Set([...ap.ownedSkins, ...profile.ownedSkins]));
    if (ap.skin && SWAT_SKINS[ap.skin]) profile.skin = ap.skin;
    profile.vestCamo = safeVestCamo(ap.vestCamo ?? profile.vestCamo);
    if (ap.headgear && HEADGEAR_MODES[ap.headgear]) profile.headgear = ap.headgear;
    if (ap.primary && WEAPON_DB[ap.primary]) profile.primary = ap.primary;
    if (ap.secondary && WEAPON_DB[ap.secondary]) profile.secondary = ap.secondary;

    await refreshFriendsFromCloud();
    checkAndUnlockAchievements(null);
    saveProfileLocal();
    await saveCloudProfile(profile.playerCode === 'PENDIENTE');
  } catch (e) {
    console.warn('Error cargando perfil Supabase:', e?.message);
  }
}

export async function saveCloudProfile(immediate = false) {
  saveProfileLocal();
  if (!supabase || !profile.userId) return;
  const doSave = async () => {
    const nowIso = new Date().toISOString();
    const mergedAp = {
      ...(profile.extraApariencia || {}),
      numero: /^\d+$/.test(String(profile.playerCode)) ? Number(profile.playerCode) : null,
      avatarUrl: profile.avatarUrl || '',
      skin: profile.skin,
      vestCamo: safeVestCamo(profile.vestCamo),
      headgear: profile.headgear,
      primary: profile.primary,
      secondary: profile.secondary,
      naes: Math.floor(profile.naes),
      ownedWeapons: profile.ownedWeapons,
      ownedHeadgear: profile.ownedHeadgear,
      ownedSkins: profile.ownedSkins
    };
    profile.extraApariencia = mergedAp;

    const mergedEst = {
      ...(profile.extraEstadisticas || {}),
      bajas_totales: profile.bajas_totales,
      jefes_derrotados: profile.jefes_derrotados,
      ronda_maxima: profile.ronda_maxima,
      partidas_jugadas: profile.partidas_jugadas
    };
    profile.extraEstadisticas = mergedEst;

    try {
      const targetPerfilId = profile.perfilRowId || profile.userId;
      const upd = await supabase.from('perfiles').update({
        tag: profile.tag,
        apodo: profile.tag,
        email: profile.email || '',
        foto_url: profile.avatarUrl || '',
        apariencia: mergedAp,
        logros: profile.logros,
        estadisticas: mergedEst,
        ultimo_acceso: nowIso
      }).eq('id', targetPerfilId).select('id, numero').maybeSingle();

      let perfilSavedRow = upd.data || null;
      if (!perfilSavedRow) {
        const ins = await supabase.from('perfiles').upsert({
          id: targetPerfilId,
          tag: profile.tag,
          apodo: profile.tag,
          apodo_elegido: true,
          email: profile.email || '',
          foto_url: profile.avatarUrl || '',
          apariencia: mergedAp,
          logros: profile.logros,
          estadisticas: mergedEst,
          ultimo_acceso: nowIso
        }, { onConflict: 'id' }).select('id, numero').maybeSingle();
        perfilSavedRow = ins.data || null;
      }
      if (perfilSavedRow?.numero != null) {
        profile.playerCode = String(perfilSavedRow.numero).replace(/\D+/g, '');
        mergedAp.numero = Number(profile.playerCode);
        profile.extraApariencia = mergedAp;
        saveProfileLocal();
        // Mantener el número asignado también dentro de apariencia.numero para clientes antiguos.
        await supabase.from('perfiles').update({ apariencia: mergedAp }).eq('id', targetPerfilId);
      }
    } catch (e) {
      console.warn('Error guardando perfiles:', e?.message);
    }

    try {
      const jPayload = {
        auth_id: profile.userId,
        email: profile.email || '',
        tag: profile.tag,
        avatar_url: profile.avatarUrl || '',
        apariencia: mergedAp,
        bajas_totales: profile.bajas_totales,
        ronda_maxima: profile.ronda_maxima,
        jefes_derrotados: profile.jefes_derrotados,
        partidas_jugadas: profile.partidas_jugadas,
        ultimo_acceso: nowIso
      };
      if (cachedJugadorRowId) {
        await supabase.from('jugadores').update(jPayload).eq('id', cachedJugadorRowId);
      } else {
        const res = await supabase.from('jugadores').upsert({ id: profile.userId, ...jPayload }, { onConflict: 'id' }).select('id').maybeSingle();
        if (res.data?.id) cachedJugadorRowId = res.data.id;
      }
    } catch {}
  };

  if (immediate) {
    clearTimeout(saveDebounceTimer);
    await doSave();
  } else {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(doSave, 1100);
  }
}

async function persistAchievementToLogrosJugador(logroId) {
  if (!supabase || !profile.email || !logroId) return;
  try {
    const ex = await supabase.from('logros_jugador').select('id').eq('jugador_email', profile.email).eq('logro_id', logroId).maybeSingle();
    if (!ex.data) {
      await supabase.from('logros_jugador').insert({
        jugador_email: profile.email,
        logro_id: logroId,
        desbloqueado_en: new Date().toISOString()
      });
    }
  } catch {}
}

export async function loginWithGoogle() {
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión con Supabase' };
  const redirectTo = window.location.origin + window.location.pathname;
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo }
  });
  return { error: error ? error.message : null };
}

export async function logoutGoogle() {
  if (!supabase) {
    activateGuestProfile();
    return { error: null };
  }
  // Conserva el perfil de la cuenta bajo su propio ID antes de cerrar sesión.
  if (profile.userId) saveProfileLocal();
  const { error } = await supabase.auth.signOut();
  if (error) return { error: error.message || 'No se pudo cerrar la sesión' };
  activateGuestProfile();
  return { error: null };
}

export function checkAndUnlockAchievements(onUnlock) {
  let unlockedAny = false;
  for (const a of ACHIEVEMENTS_DB) {
    if (!profile.logros.includes(a.id) && a.check(profile)) {
      profile.logros.push(a.id);
      profile.naes += a.reward;
      unlockedAny = true;
      persistAchievementToLogrosJugador(a.id);
      onUnlock?.(a);
    }
  }
  if (unlockedAny) saveCloudProfile(false);
  return unlockedAny;
}

// =========================================================================
// SOLICITUDES DE AMISTAD REALES EN public.amigos (ENVIAR / ACEPTAR / RECHAZAR / ELIMINAR)
// =========================================================================
export async function sendFriendRequest(targetCard) {
  if (!targetCard?.id) return { error: 'Jugador inválido' };
  if (!profile.userId) return { error: 'Inicia sesión con Google para enviar solicitudes de amistad' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión con Supabase' };

  const myId = profile.perfilRowId || profile.userId;
  const tid = targetCard.id;
  if (myId === tid || profile.userId === tid) return { error: 'No puedes agregarte a ti mismo' };

  try {
    // Si ya nos había enviado solicitud, aceptarla automáticamente!
    if (profile.incomingRequests.some((r) => r.id === tid)) {
      return await acceptFriendRequest(tid);
    }

    const [c1, c2] = await Promise.all([
      sb.from('amigos').select('de, para, estado').eq('de', myId).eq('para', tid).maybeSingle(),
      sb.from('amigos').select('de, para, estado').eq('de', tid).eq('para', myId).maybeSingle()
    ]);

    if (c1.data?.estado === 'aceptado' || c2.data?.estado === 'aceptado') {
      await refreshFriendsFromCloud();
      return { status: 'accepted', error: null };
    }
    if (c2.data) {
      await sb.from('amigos').update({ estado: 'aceptado' }).eq('de', tid).eq('para', myId);
      await refreshFriendsFromCloud();
      if (inboxChannel) inboxChannel.send({ type: 'broadcast', event: 'friend_acc', payload: { toId: tid, fromTag: profile.tag } });
      return { status: 'accepted', error: null };
    }
    if (!c1.data) {
      const ins = await sb.from('amigos').insert({
        de: myId,
        para: tid,
        estado: 'pendiente',
        creado_en: new Date().toISOString()
      });
      if (ins.error) return { error: 'No se pudo enviar la solicitud: ' + ins.error.message };
    }

    await refreshFriendsFromCloud();
    if (inboxChannel) {
      inboxChannel.send({
        type: 'broadcast',
        event: 'friend_req',
        payload: { toId: tid, toCode: targetCard.playerCode, fromId: myId, fromTag: profile.tag }
      });
    }
    return { status: 'pending', error: null };
  } catch (e) {
    return { error: e?.message || 'Error enviando solicitud' };
  }
}

export async function acceptFriendRequest(fromId) {
  if (!profile.userId || !fromId) return { error: 'Inicia sesión primero' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión' };
  const myIds = getAllMyCloudUuids();
  try {
    const upd = await sb.from('amigos').update({ estado: 'aceptado' }).eq('de', fromId).in('para', myIds);
    if (upd.error) return { error: upd.error.message };
    await refreshFriendsFromCloud();
    if (inboxChannel) inboxChannel.send({ type: 'broadcast', event: 'friend_acc', payload: { toId: fromId, fromTag: profile.tag } });
    return { status: 'accepted', error: null };
  } catch (e) {
    return { error: e?.message || 'Error aceptando solicitud' };
  }
}

export async function declineOrCancelFriendRequest(otherId) {
  if (!profile.userId || !otherId) return { error: 'Inicia sesión primero' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión' };
  const myIds = getAllMyCloudUuids();
  try {
    await Promise.all([
      sb.from('amigos').delete().eq('de', otherId).in('para', myIds),
      sb.from('amigos').delete().in('de', myIds).eq('para', otherId)
    ]);
    await refreshFriendsFromCloud();
    return { error: null };
  } catch (e) {
    return { error: e?.message || 'Error cancelando solicitud' };
  }
}

export async function removeFriend(friendId) {
  profile.friends = profile.friends.filter((f) => f.id !== friendId && f.playerCode !== friendId);
  saveProfileLocal();
  const sb = await ensureSupabaseClient();
  const myIds = getAllMyCloudUuids();
  if (sb && myIds.length > 0 && friendId) {
    try {
      await Promise.all([
        sb.from('amigos').delete().in('de', myIds).eq('para', friendId),
        sb.from('amigos').delete().eq('de', friendId).in('para', myIds)
      ]);
      await refreshFriendsFromCloud();
    } catch {}
  }
}

// =========================================================================
// MULTIJUGADOR EN TIEMPO REAL + INVITACIONES + PRESENCIA DE AMIGOS
// =========================================================================
export const mp = {
  myPeerId: savedPeerId,
  sessionId: liveSessionId,
  active: false,
  isHost: false,
  roomLeaderId: null,
  roomCode: null,
  roomInfo: null,
  members: [],
  channel: null,
  heartbeatTimer: null,
  onMembersChanged: null,
  onHostChanged: null,
  onLateJoinRequest: null,
  onMatchSnapshot: null,
  onStartMatch: null,
  onPeerState: null,
  onPeerShot: null,
  onPeerZombieHit: null,
  onZombieSync: null,
  onZombieSever: null,
  onZombieKill: null,
  onZombieFx: null,
  onPeerRevive: null,
  onSquadWipe: null,
  onBotSync: null,
  onBotShot: null,
  onReturnToLobby: null,
  onPeerLeft: null,
  onFriendOnlineChanged: null,
  onIncomingInvite: null,
  onSocialUpdated: null
};

async function subscribePersonalInboxAndPresence() {
  if (!supabase) return;
  const myId = getMyAccountId();
  const myCode = profile.playerCode;
  const myIdSet = new Set([...getAllMyCloudUuids(), myId]);

  if (inboxChannel) { try { await supabase.removeChannel(inboxChannel); } catch {} inboxChannel = null; }
  if (onlinePresenceChannel) { try { await supabase.removeChannel(onlinePresenceChannel); } catch {} onlinePresenceChannel = null; }

  const ich = supabase.channel('nxs_global_invites', { config: { broadcast: { self: false } } });
  ich.on('broadcast', { event: 'invite' }, ({ payload }) => {
    if (!payload) return;
    if (myIdSet.has(payload.toId) || (payload.toCode && String(payload.toCode) === String(myCode))) {
      mp.onIncomingInvite?.(payload);
    }
  });
  ich.on('broadcast', { event: 'friend_req' }, async ({ payload }) => {
    if (!payload) return;
    if (myIdSet.has(payload.toId) || (payload.toCode && String(payload.toCode) === String(myCode))) {
      await refreshFriendsFromCloud();
      mp.onSocialUpdated?.(`📩 ${payload.fromTag || 'Un jugador'} te envió solicitud de amistad`);
    }
  });
  ich.on('broadcast', { event: 'friend_acc' }, async ({ payload }) => {
    if (!payload) return;
    if (myIdSet.has(payload.toId)) {
      await refreshFriendsFromCloud();
      mp.onSocialUpdated?.(`✔ ${payload.fromTag || 'Tu amigo'} aceptó tu solicitud de amistad`);
    }
  });
  ich.subscribe();
  inboxChannel = ich;

  const pch = supabase.channel('nxs_online_users', { config: { presence: { key: myId } } });
  pch.on('presence', { event: 'sync' }, () => {
    onlineFriendIds.clear();
    const st = pch.presenceState();
    for (const k of Object.keys(st)) {
      onlineFriendIds.add(k);
      const arr = st[k];
      if (arr && arr[0]?.playerCode) onlineFriendIds.add(String(arr[0].playerCode));
      if (arr && arr[0]?.authId) onlineFriendIds.add(arr[0].authId);
    }
    mp.onFriendOnlineChanged?.();
  });
  pch.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      try { await pch.track({ id: myId, authId: profile.userId || myId, playerCode: myCode, tag: profile.tag }); } catch {}
    }
  });
  onlinePresenceChannel = pch;
}

export async function sendDirectFriendInvite(friend, { map, diff, fillBots = false }) {
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión a Supabase' };
  if (!mp.active || !mp.roomCode) {
    const res = await createMultiplayerRoom({ map, diff, fillBots });
    if (res.error) return res;
  }
  if (inboxChannel) {
    inboxChannel.send({
      type: 'broadcast',
      event: 'invite',
      payload: {
        toId: friend.id,
        toCode: friend.playerCode,
        fromId: getMyAccountId(),
        fromTag: profile.tag,
        fromAvatar: profile.avatarUrl || '',
        roomCode: mp.roomCode,
        map,
        diff
      }
    });
  }
  return { roomCode: mp.roomCode, error: null };
}

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function getMyMemberObj() {
  return {
    id: mp.sessionId,
    accountId: getMyAccountId(),
    playerCode: profile.playerCode,
    tag: profile.tag,
    avatarUrl: profile.avatarUrl || '',
    skin: profile.skin,
    vestCamo: safeVestCamo(profile.vestCamo),
    headgear: profile.headgear,
    wep: profile.primary,
    isHost: mp.isHost
  };
}

async function subscribeRoomChannel(code) {
  if (!supabase) return false;
  if (mp.channel) {
    try { await supabase.removeChannel(mp.channel); } catch {}
    mp.channel = null;
  }

  const ch = supabase.channel('nxs_room_' + code, {
    config: { broadcast: { self: false }, presence: { key: getMyMemberObj().id } }
  });

  ch.on('presence', { event: 'sync' }, () => {
    const pState = ch.presenceState();
    const list = [];
    for (const key of Object.keys(pState)) {
      const entries = pState[key];
      if (entries && entries.length) list.push({ ...entries[entries.length - 1], id: entries[entries.length - 1].id || key });
    }
    if (!list.length) return;

    // Todos los clientes eligen el mismo líder: se conserva el host activo; si salió,
    // se elige de forma pseudoaleatoria pero determinista entre los jugadores presentes.
    const candidates = list.filter((m) => m.isHost);
    const pool = candidates.length ? candidates : list;
    const seedText = `${mp.roomCode || code}|${list.map((m) => m.id).sort().join('|')}`;
    let seed = 2166136261 >>> 0;
    for (let i = 0; i < seedText.length; i++) { seed ^= seedText.charCodeAt(i); seed = Math.imul(seed, 16777619) >>> 0; }
    const leader = pool[seed % pool.length];
    const previousLeader = mp.roomLeaderId;
    const previousHostFlag = mp.isHost;
    mp.roomLeaderId = leader.id;
    mp.isHost = leader.id === mp.sessionId;
    const normalized = list.map((m) => ({ ...m, isHost: m.id === leader.id }));
    normalized.sort((a, b) => (a.id === leader.id ? -1 : b.id === leader.id ? 1 : String(a.id).localeCompare(String(b.id))));
    mp.members = normalized;

    if (previousLeader && previousLeader !== leader.id) mp.onHostChanged?.(leader, previousLeader);
    mp.onMembersChanged?.(normalized);

    // Actualiza la presencia propia para que todos vean el nuevo isHost.
    if (previousHostFlag !== mp.isHost) {
      ch.track(getMyMemberObj()).then(() => { if (mp.isHost) syncRoomRowMembers(); }).catch(() => {});
    } else if (mp.isHost) syncRoomRowMembers();
  });

  ch.on('presence', { event: 'leave' }, ({ key }) => { mp.onPeerLeft?.(key); });
  ch.on('broadcast', { event: 'start' }, ({ payload }) => { mp.onStartMatch?.(payload); });
  ch.on('broadcast', { event: 'pstate' }, ({ payload }) => { mp.onPeerState?.(payload); });
  ch.on('broadcast', { event: 'pshot' }, ({ payload }) => { mp.onPeerShot?.(payload); });
  ch.on('broadcast', { event: 'zhit' }, ({ payload }) => { mp.onPeerZombieHit?.(payload); });
  ch.on('broadcast', { event: 'zsync' }, ({ payload }) => { mp.onZombieSync?.(payload); });
  ch.on('broadcast', { event: 'zsev' }, ({ payload }) => { mp.onZombieSever?.(payload); });
  ch.on('broadcast', { event: 'zkill' }, ({ payload }) => { mp.onZombieKill?.(payload); });
  ch.on('broadcast', { event: 'zfx' }, ({ payload }) => { mp.onZombieFx?.(payload); });
  ch.on('broadcast', { event: 'revive' }, ({ payload }) => { mp.onPeerRevive?.(payload); });
  ch.on('broadcast', { event: 'wipe' }, ({ payload }) => { mp.onSquadWipe?.(payload); });
  ch.on('broadcast', { event: 'bsync' }, ({ payload }) => { mp.onBotSync?.(payload); });
  ch.on('broadcast', { event: 'bshot' }, ({ payload }) => { mp.onBotShot?.(payload); });
  ch.on('broadcast', { event: 'return_lobby' }, ({ payload }) => { mp.onReturnToLobby?.(payload); });
  ch.on('broadcast', { event: 'join_request' }, ({ payload }) => { mp.onLateJoinRequest?.(payload); });
  ch.on('broadcast', { event: 'match_snapshot' }, ({ payload }) => { mp.onMatchSnapshot?.(payload); });

  await new Promise((resolve) => {
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await ch.track(getMyMemberObj());
        resolve(true);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        resolve(false);
      }
    });
    setTimeout(() => resolve(false), 5500);
  });

  mp.channel = ch;
  return true;
}

async function syncRoomRowMembers() {
  if (!supabase || !mp.active || !mp.roomCode) return;
  const nowIso = new Date().toISOString();
  try {
    if (mp.isHost) {
      await supabase.from('sala_jugadores').update({ es_host: false }).eq('sala_codigo', mp.roomCode);
    }
    await supabase.from('sala_jugadores').upsert({
      sala_codigo: mp.roomCode,
      jugador_id: mp.sessionId,
      jugador_tag: profile.tag,
      jugador_email: profile.email || '',
      es_host: mp.isHost,
      ultimo_latido: nowIso
    }, { onConflict: 'sala_codigo,jugador_id' });
    if (mp.isHost) {
      await supabase.from('salas_multiplayer').update({
        host_id: mp.sessionId,
        host_tag: profile.tag,
        host_email: profile.email || '',
        num_jugadores: mp.members.length,
        ultimo_latido: nowIso
      }).eq('codigo', mp.roomCode);
    }
  } catch {}
}

export async function updateMyPresenceLoadout() {
  if (mp.channel && mp.active) {
    try { await mp.channel.track(getMyMemberObj()); } catch {}
  }
}

export async function createMultiplayerRoom({ map, diff, fillBots }) {
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión a Supabase' };
  await leaveMultiplayerRoom();

  const code = makeRoomCode();
  mp.active = true;
  mp.isHost = true;
  mp.roomLeaderId = mp.sessionId;
  mp.roomCode = code;
  const me = getMyMemberObj();
  mp.members = [me];

  const nowIso = new Date().toISOString();
  const row = {
    codigo: code,
    nombre: `Sala de ${profile.tag}`,
    mapa: map,
    dificultad: diff,
    host_id: me.id,
    host_tag: profile.tag,
    host_email: profile.email || '',
    rellenar_bots: true,
    estado: 'lobby',
    num_jugadores: 1,
    creada_en: nowIso,
    ultimo_latido: nowIso
  };
  mp.roomInfo = row;

  try {
    await sb.from('salas_multiplayer').upsert(row, { onConflict: 'codigo' });
    await sb.from('sala_jugadores').upsert({
      sala_codigo: code,
      jugador_id: me.id,
      jugador_tag: profile.tag,
      jugador_email: profile.email || '',
      es_host: true,
      ultimo_latido: nowIso
    });
  } catch {}

  await subscribeRoomChannel(code);
  clearInterval(mp.heartbeatTimer);
  mp.heartbeatTimer = setInterval(syncRoomRowMembers, 12000);
  return { code, error: null };
}

export async function joinMultiplayerRoom(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase().slice(0, 8);
  if (code.length < 4) return { error: 'Código inválido' };
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión a Supabase' };
  await leaveMultiplayerRoom();

  let info = null;
  try {
    const { data } = await sb.from('salas_multiplayer').select('*').eq('codigo', code).maybeSingle();
    info = data || null;
  } catch {}

  mp.active = true;
  mp.isHost = false;
  mp.roomLeaderId = null;
  mp.roomCode = code;
  mp.roomInfo = info || { codigo: code, mapa: 'port', dificultad: 'normal', rellenar_bots: false, host_tag: 'Amigo' };

  try {
    await sb.from('sala_jugadores').upsert({
      sala_codigo: code,
      jugador_id: mp.sessionId,
      jugador_tag: profile.tag,
      jugador_email: profile.email || '',
      es_host: false,
      ultimo_latido: new Date().toISOString()
    }, { onConflict: 'sala_codigo,jugador_id' });
  } catch {}

  await subscribeRoomChannel(code);
  clearInterval(mp.heartbeatTimer);
  mp.heartbeatTimer = setInterval(syncRoomRowMembers, 12000);
  if (String(mp.roomInfo?.estado || '').toLowerCase() === 'playing' && mp.channel) {
    try { mp.channel.send({ type: 'broadcast', event: 'join_request', payload: { fromId: mp.sessionId, tag: profile.tag } }); } catch {}
  }
  return { code, info: mp.roomInfo, error: null };
}

export async function leaveMultiplayerRoom() {
  clearInterval(mp.heartbeatTimer);
  mp.heartbeatTimer = null;
  const oldCode = mp.roomCode;
  const oldSessionId = mp.sessionId;

  if (supabase && mp.channel) {
    try { await mp.channel.untrack(); } catch {}
    try { await supabase.removeChannel(mp.channel); } catch {}
  }
  mp.channel = null;
  mp.active = false;
  mp.isHost = false;
  mp.roomLeaderId = null;
  mp.roomCode = null;
  mp.roomInfo = null;
  mp.members = [];

  if (supabase && oldCode) {
    try {
      await supabase.from('sala_jugadores').delete().eq('sala_codigo', oldCode).eq('jugador_id', oldSessionId);
      const cutoff = new Date(Date.now() - 65000).toISOString();
      await supabase.from('sala_jugadores').delete().eq('sala_codigo', oldCode).lt('ultimo_latido', cutoff);
      const remaining = await supabase.from('sala_jugadores').select('jugador_id').eq('sala_codigo', oldCode);
      const activeRows = Array.isArray(remaining.data) ? remaining.data : [];
      if (activeRows.length === 0) {
        await supabase.from('sala_jugadores').delete().eq('sala_codigo', oldCode);
        await supabase.from('salas_multiplayer').delete().eq('codigo', oldCode);
      } else {
        await supabase.from('salas_multiplayer').update({ num_jugadores: activeRows.length, ultimo_latido: new Date().toISOString() }).eq('codigo', oldCode);
      }
    } catch {}
  }
}

export async function broadcastMatchStart(payload) {
  if (!mp.active || !mp.channel) return;
  if (supabase && mp.isHost && mp.roomCode) {
    try { await supabase.from('salas_multiplayer').update({ estado: 'playing', ultimo_latido: new Date().toISOString() }).eq('codigo', mp.roomCode); } catch {}
  }
  mp.channel.send({ type: 'broadcast', event: 'start', payload: { ...payload, members: mp.members } });
}

export function broadcastMatchSnapshot(payload) {
  if (!mp.active || !mp.channel || !mp.isHost) return;
  mp.channel.send({ type: 'broadcast', event: 'match_snapshot', payload });
}

export function broadcastPlayerState(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'pstate', payload });
}

export function broadcastPlayerShot(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'pshot', payload });
}

export function broadcastZombieHit(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'zhit', payload });
}

export function broadcastZombieSync(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'zsync', payload });
}

export function broadcastZombieSever(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'zsev', payload });
}

export function broadcastZombieKill(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'zkill', payload });
}

export function broadcastZombieFx(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'zfx', payload });
}

export function broadcastPlayerRevive(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'revive', payload });
}

export function broadcastSquadWipe(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'wipe', payload });
}

export function broadcastBotSync(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'bsync', payload });
}

export function broadcastBotShot(payload) {
  if (!mp.active || !mp.channel) return;
  mp.channel.send({ type: 'broadcast', event: 'bshot', payload });
}

export async function broadcastReturnToLobby(payload = {}) {
  if (!mp.active || !mp.channel) return;
  if (supabase && mp.isHost && mp.roomCode) {
    try { await supabase.from('salas_multiplayer').update({ estado: 'lobby', ultimo_latido: new Date().toISOString() }).eq('codigo', mp.roomCode); } catch {}
  }
  mp.channel.send({ type: 'broadcast', event: 'return_lobby', payload });
}

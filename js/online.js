import { SUPABASE_CONFIG, WEAPON_DB, SWAT_SKINS, HEADGEAR_MODES, ACHIEVEMENTS_DB } from './config.js';

let supabase = null;
let supabaseReady = false;
let saveDebounceTimer = null;
let inboxChannel = null;
let onlinePresenceChannel = null;

function readJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

// Genera un ID numérico corto y determinista (NXS-XXXXXX) a partir de un UUID o semilla aleatoria
export function makePlayerCodeFromSeed(seedStr) {
  if (!seedStr) {
    const n = 100000 + Math.floor(Math.random() * 900000);
    return `NXS-${n}`;
  }
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const num = 100000 + (h % 900000);
  return `NXS-${num}`;
}

// Parseador universal para logros de versiones antiguas (array de strings, array de objetos, mapa {id:true}, o JSON string!)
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
        const id = item.id || item.key || item.codigo || item.nombre || item.name;
        if (unlocked && id) {
          const sid = String(id).trim();
          ids.push(sid);
          if (metaOut) {
            metaOut[sid] = {
              name: item.name || item.nombre || item.titulo || sid,
              desc: item.desc || item.descripcion || 'Logro heredado de versión anterior',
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
              desc: v.desc || v.descripcion || 'Logro heredado de versión anterior',
              icon: v.icon || v.icono || '🏅'
            };
          }
        }
      }
    }
  }
  return Array.from(new Set(ids));
}

// Recupera logros guardados en localStorage de versiones anteriores del juego (2D / motor ligero)
function scanLocalStorageLegacyLogros(metaOut) {
  const recovered = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const kl = k.toLowerCase();
      if (kl === 'nxs3d_logros') continue;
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

export const profile = {
  userId: null,
  email: null,
  avatarUrl: localStorage.getItem('nxs3d_avatar') || '',
  isGoogle: false,
  playerCode: localStorage.getItem('nxs3d_player_code') || makePlayerCodeFromSeed(savedPeerId),
  tag: (localStorage.getItem('nxs3d_name') || 'OPERADOR').trim() || 'OPERADOR',
  naes: Math.max(0, parseInt(localStorage.getItem('nxs3d_naes') || '1200', 10) || 1200),
  skin: localStorage.getItem('nxs3d_skin') || 'sas_black',
  headgear: localStorage.getItem('nxs3d_headgear') || 'none',
  primary: localStorage.getItem('nxs3d_primary') || 'ak47',
  secondary: localStorage.getItem('nxs3d_secondary') || 'glock18',
  ownedWeapons: readJsonLS('nxs3d_owned_weps', ['glock18', 'ak47']),
  ownedHeadgear: readJsonLS('nxs3d_owned_hg', ['none']),
  ownedSkins: readJsonLS('nxs3d_owned_skins', ['sas_black']),
  logros: readJsonLS('nxs3d_logros', []),
  legacyLogroMeta: readJsonLS('nxs3d_logros_meta', {}),
  friends: readJsonLS('nxs3d_friends', []), // [{ id, playerCode, tag, avatarUrl, skin, headgear, wep }]
  bajas_totales: parseInt(localStorage.getItem('nxs3d_kills') || '0', 10) || 0,
  jefes_derrotados: parseInt(localStorage.getItem('nxs3d_bosses') || '0', 10) || 0,
  ronda_maxima: parseInt(localStorage.getItem('nxs3d_maxwave') || '0', 10) || 0,
  partidas_jugadas: parseInt(localStorage.getItem('nxs3d_matches') || '0', 10) || 0,
  extraApariencia: {}
};

// Recuperar logros de versiones anteriores guardados localmente al arrancar
{
  const legacyLocal = scanLocalStorageLegacyLogros(profile.legacyLogroMeta);
  if (legacyLocal.length) {
    profile.logros = Array.from(new Set([...profile.logros, ...legacyLocal]));
  }
}

export function getMyAccountId() {
  return profile.userId || savedPeerId;
}

function sanitizeProfile() {
  if (!profile.playerCode) profile.playerCode = makePlayerCodeFromSeed(getMyAccountId());
  if (!Array.isArray(profile.ownedWeapons)) profile.ownedWeapons = ['glock18', 'ak47'];
  if (!profile.ownedWeapons.includes('glock18')) profile.ownedWeapons.push('glock18');
  if (!profile.ownedWeapons.includes('ak47')) profile.ownedWeapons.push('ak47');

  if (!Array.isArray(profile.ownedHeadgear)) profile.ownedHeadgear = ['none'];
  if (!profile.ownedHeadgear.includes('none')) profile.ownedHeadgear.push('none');

  if (!Array.isArray(profile.ownedSkins)) profile.ownedSkins = ['sas_black'];
  if (!profile.ownedSkins.includes('sas_black')) profile.ownedSkins.push('sas_black');

  if (!Array.isArray(profile.logros)) profile.logros = [];
  if (!Array.isArray(profile.friends)) profile.friends = [];
  if (!SWAT_SKINS[profile.skin] || !profile.ownedSkins.includes(profile.skin)) profile.skin = 'sas_black';
  if (!HEADGEAR_MODES[profile.headgear] || !profile.ownedHeadgear.includes(profile.headgear)) profile.headgear = 'none';
  if (!WEAPON_DB[profile.primary] || !profile.ownedWeapons.includes(profile.primary)) profile.primary = 'ak47';
  if (!WEAPON_DB[profile.secondary] || !profile.ownedWeapons.includes(profile.secondary)) profile.secondary = 'glock18';
  if (!Number.isFinite(profile.naes) || profile.naes < 0) profile.naes = 0;
}
sanitizeProfile();

export function saveProfileLocal() {
  sanitizeProfile();
  localStorage.setItem('nxs3d_player_code', profile.playerCode);
  localStorage.setItem('nxs3d_avatar', profile.avatarUrl || '');
  localStorage.setItem('nxs3d_name', profile.tag);
  localStorage.setItem('nxs3d_naes', String(Math.floor(profile.naes)));
  localStorage.setItem('nxs3d_skin', profile.skin);
  localStorage.setItem('nxs3d_headgear', profile.headgear);
  localStorage.setItem('nxs3d_primary', profile.primary);
  localStorage.setItem('nxs3d_secondary', profile.secondary);
  localStorage.setItem('nxs3d_owned_weps', JSON.stringify(profile.ownedWeapons));
  localStorage.setItem('nxs3d_owned_hg', JSON.stringify(profile.ownedHeadgear));
  localStorage.setItem('nxs3d_owned_skins', JSON.stringify(profile.ownedSkins));
  localStorage.setItem('nxs3d_logros', JSON.stringify(profile.logros));
  localStorage.setItem('nxs3d_logros_meta', JSON.stringify(profile.legacyLogroMeta || {}));
  localStorage.setItem('nxs3d_friends', JSON.stringify(profile.friends));
  localStorage.setItem('nxs3d_kills', String(profile.bajas_totales));
  localStorage.setItem('nxs3d_bosses', String(profile.jefes_derrotados));
  localStorage.setItem('nxs3d_maxwave', String(profile.ronda_maxima));
  localStorage.setItem('nxs3d_matches', String(profile.partidas_jugadas));
}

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
    }
    await subscribePersonalInboxAndPresence();
    sb.auth.onAuthStateChange(async (_evt, session) => {
      if (session?.user) {
        await loadCloudProfile(session.user);
      } else {
        profile.userId = null;
        profile.email = null;
        profile.avatarUrl = '';
        profile.isGoogle = false;
        saveProfileLocal();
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

export async function loadCloudProfile(user) {
  if (!supabase || !user) return;
  profile.userId = user.id;
  profile.email = user.email || '';
  profile.isGoogle = true;
  const gAvatar = extractGoogleAvatar(user);
  if (gAvatar) profile.avatarUrl = gAvatar;
  profile.playerCode = makePlayerCodeFromSeed(user.id);

  const fallbackTag = user.user_metadata?.full_name || user.user_metadata?.name || (user.email ? user.email.split('@')[0] : 'OPERADOR');

  try {
    let row = null;
    const r1 = await supabase.from('jugadores_nxs').select('*').eq('id', user.id).maybeSingle();
    if (!r1.error && r1.data) row = r1.data;

    // Respaldo por email si el registro antiguo en jugadores_nxs tenía otro UUID
    if (!row && user.email) {
      const r2 = await supabase.from('jugadores_nxs').select('*').eq('email', user.email).maybeSingle();
      if (!r2.error && r2.data) row = r2.data;
    }

    if (row) {
      if (row.tag) profile.tag = String(row.tag).slice(0, 16);
      profile.bajas_totales = Math.max(profile.bajas_totales, Number(row.bajas_totales) || 0);
      profile.jefes_derrotados = Math.max(profile.jefes_derrotados, Number(row.jefes_derrotados) || 0);
      profile.ronda_maxima = Math.max(profile.ronda_maxima, Number(row.ronda_maxima) || 0);
      profile.partidas_jugadas = Math.max(profile.partidas_jugadas, Number(row.partidas_jugadas) || 0);

      // Parsear logros en CUALQUIER formato de versiones anteriores (array, objeto, JSON string, o dentro de apariencia!)
      const cloudFromCol = extractLegacyLogros(row.logros, profile.legacyLogroMeta);
      const ap = (row.apariencia && typeof row.apariencia === 'object') ? row.apariencia : {};
      const cloudFromAp  = extractLegacyLogros(ap.logros || ap.achievements, profile.legacyLogroMeta);
      profile.logros = Array.from(new Set([...cloudFromCol, ...cloudFromAp, ...profile.logros]));

      profile.extraApariencia = { ...ap };
      if (!profile.avatarUrl && ap.avatarUrl) profile.avatarUrl = ap.avatarUrl;
      if (ap.playerCode) profile.playerCode = ap.playerCode;
      if (typeof ap.naes === 'number' && Number.isFinite(ap.naes)) {
        profile.naes = Math.max(ap.naes, profile.naes);
      }
      if (Array.isArray(ap.ownedWeapons)) profile.ownedWeapons = Array.from(new Set([...ap.ownedWeapons, ...profile.ownedWeapons]));
      if (Array.isArray(ap.ownedHeadgear)) profile.ownedHeadgear = Array.from(new Set([...ap.ownedHeadgear, ...profile.ownedHeadgear]));
      if (Array.isArray(ap.ownedSkins)) profile.ownedSkins = Array.from(new Set([...ap.ownedSkins, ...profile.ownedSkins]));
      if (Array.isArray(ap.friends)) {
        const byId = new Map();
        for (const f of [...ap.friends, ...profile.friends]) {
          if (f && (f.id || f.playerCode)) byId.set(f.id || f.playerCode, f);
        }
        profile.friends = Array.from(byId.values());
      }
      if (ap.skin && SWAT_SKINS[ap.skin]) profile.skin = ap.skin;
      if (ap.headgear && HEADGEAR_MODES[ap.headgear]) profile.headgear = ap.headgear;
      if (ap.primary && WEAPON_DB[ap.primary]) profile.primary = ap.primary;
      if (ap.secondary && WEAPON_DB[ap.secondary]) profile.secondary = ap.secondary;

      // Desbloquear automáticamente los logros que ya cumples por tus estadísticas acumuladas en la nube!
      checkAndUnlockAchievements(null);
      saveProfileLocal();
      await saveCloudProfile(false);
    } else {
      if (profile.tag === 'OPERADOR') profile.tag = String(fallbackTag).slice(0, 16);
      checkAndUnlockAchievements(null);
      saveProfileLocal();
      await saveCloudProfile(true);
    }
  } catch (e) {
    console.warn('Error leyendo jugadores_nxs:', e?.message);
  }
}

export async function saveCloudProfile(immediate = false) {
  saveProfileLocal();
  if (!supabase || !profile.userId) return;
  const doSave = async () => {
    try {
      const mergedAp = {
        ...(profile.extraApariencia || {}),
        playerCode: profile.playerCode,
        avatarUrl: profile.avatarUrl || '',
        skin: profile.skin,
        headgear: profile.headgear,
        primary: profile.primary,
        secondary: profile.secondary,
        naes: Math.floor(profile.naes),
        ownedWeapons: profile.ownedWeapons,
        ownedHeadgear: profile.ownedHeadgear,
        ownedSkins: profile.ownedSkins,
        friends: profile.friends
      };
      profile.extraApariencia = mergedAp;
      await supabase.from('jugadores_nxs').upsert({
        id: profile.userId,
        email: profile.email || '',
        tag: profile.tag,
        apariencia: mergedAp,
        logros: profile.logros,
        bajas_totales: profile.bajas_totales,
        jefes_derrotados: profile.jefes_derrotados,
        ronda_maxima: profile.ronda_maxima,
        partidas_jugadas: profile.partidas_jugadas,
        actualizado_en: new Date().toISOString()
      }, { onConflict: 'id' });
    } catch (e) {
      console.warn('Error guardando jugadores_nxs:', e?.message);
    }
  };
  if (immediate) {
    clearTimeout(saveDebounceTimer);
    await doSave();
  } else {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(doSave, 1100);
  }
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
  if (!supabase) return;
  await supabase.auth.signOut();
  profile.userId = null;
  profile.email = null;
  profile.avatarUrl = '';
  profile.isGoogle = false;
  saveProfileLocal();
}

export function checkAndUnlockAchievements(onUnlock) {
  let unlockedAny = false;
  for (const a of ACHIEVEMENTS_DB) {
    if (!profile.logros.includes(a.id) && a.check(profile)) {
      profile.logros.push(a.id);
      profile.naes += a.reward;
      unlockedAny = true;
      onUnlock?.(a);
    }
  }
  if (unlockedAny) saveCloudProfile(false);
  return unlockedAny;
}

// =========================================================================
// SISTEMA DE AMIGOS POR ID + PRESENCIA EN LÍNEA + INVITACIONES EN VIVO
// =========================================================================
export async function addFriendByIdOrTag(queryRaw) {
  const q = String(queryRaw || '').trim();
  if (q.length < 3) return { error: 'Escribe un ID válido (ej: NXS-123456)' };
  const qUp = q.toUpperCase();
  if (qUp === profile.playerCode.toUpperCase() || q === getMyAccountId()) {
    return { error: 'Ese es tu propio ID' };
  }

  let found = null;
  const sb = await ensureSupabaseClient();
  if (sb) {
    try {
      // 1) Buscar por playerCode dentro de apariencia JSONB
      const rCode = await sb.from('jugadores_nxs').select('id, tag, apariencia').filter('apariencia->>playerCode', 'eq', qUp).maybeSingle();
      if (!rCode.error && rCode.data) found = rCode.data;
      // 2) Buscar por UUID exacto si pegaron UUID
      if (!found && q.length >= 24 && q.includes('-')) {
        const rUuid = await sb.from('jugadores_nxs').select('id, tag, apariencia').eq('id', q).maybeSingle();
        if (!rUuid.error && rUuid.data) found = rUuid.data;
      }
      // 3) Buscar por tag exacto (insensible a mayúsculas)
      if (!found) {
        const rTag = await sb.from('jugadores_nxs').select('id, tag, apariencia').ilike('tag', q).limit(1).maybeSingle();
        if (!rTag.error && rTag.data) found = rTag.data;
      }
    } catch {}
  }

  let friendObj;
  if (found) {
    const ap = (found.apariencia && typeof found.apariencia === 'object') ? found.apariencia : {};
    friendObj = {
      id: found.id,
      playerCode: ap.playerCode || makePlayerCodeFromSeed(found.id),
      tag: found.tag || 'OPERADOR',
      avatarUrl: ap.avatarUrl || '',
      skin: ap.skin || 'woodland',
      headgear: ap.headgear || 'helmet',
      wep: ap.primary || 'm16a4'
    };
  } else if (/^NXS-\d{6}$/i.test(qUp)) {
    // Permite agregar también un amigo por su código NXS-XXXXXX aunque aún no haya subido su fila a la nube
    friendObj = {
      id: qUp,
      playerCode: qUp,
      tag: qUp,
      avatarUrl: '',
      skin: 'woodland',
      headgear: 'helmet',
      wep: 'm16a4'
    };
  } else {
    return { error: 'No se encontró ningún jugador con ese ID' };
  }

  const dupIdx = profile.friends.findIndex((f) => f.id === friendObj.id || f.playerCode === friendObj.playerCode);
  if (dupIdx >= 0) {
    profile.friends[dupIdx] = friendObj;
  } else {
    profile.friends.push(friendObj);
  }
  await saveCloudProfile(true);
  return { friend: friendObj, error: null };
}

export async function removeFriend(friendId) {
  profile.friends = profile.friends.filter((f) => f.id !== friendId && f.playerCode !== friendId);
  await saveCloudProfile(true);
}

// =========================================================================
// MULTIJUGADOR EN TIEMPO REAL (salas_nxs + SUPABASE REALTIME + INVITACIONES DIRECTAS)
// =========================================================================
export const mp = {
  myPeerId: savedPeerId,
  active: false,
  isHost: false,
  roomCode: null,
  roomInfo: null,
  members: [],
  channel: null,
  heartbeatTimer: null,
  onMembersChanged: null,
  onStartMatch: null,
  onPeerState: null,
  onPeerShot: null,
  onPeerZombieHit: null,
  onPeerLeft: null,
  onFriendOnlineChanged: null,
  onIncomingInvite: null
};

async function subscribePersonalInboxAndPresence() {
  if (!supabase) return;
  const myId = getMyAccountId();
  const myCode = profile.playerCode;

  if (inboxChannel) { try { await supabase.removeChannel(inboxChannel); } catch {} inboxChannel = null; }
  if (onlinePresenceChannel) { try { await supabase.removeChannel(onlinePresenceChannel); } catch {} onlinePresenceChannel = null; }

  // Canal de invitaciones directas (escucha tanto por UUID como por playerCode)
  const ich = supabase.channel('nxs_global_invites', { config: { broadcast: { self: false } } });
  ich.on('broadcast', { event: 'invite' }, ({ payload }) => {
    if (!payload) return;
    if (payload.toId === myId || payload.toCode === myCode) {
      mp.onIncomingInvite?.(payload);
    }
  });
  ich.subscribe();
  inboxChannel = ich;

  // Presencia global para mostrar punto verde "EN LÍNEA" en tu lista de amigos
  const pch = supabase.channel('nxs_online_users', { config: { presence: { key: myId } } });
  pch.on('presence', { event: 'sync' }, () => {
    onlineFriendIds.clear();
    const st = pch.presenceState();
    for (const k of Object.keys(st)) {
      onlineFriendIds.add(k);
      const arr = st[k];
      if (arr && arr[0]?.playerCode) onlineFriendIds.add(arr[0].playerCode);
    }
    mp.onFriendOnlineChanged?.();
  });
  pch.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      try { await pch.track({ id: myId, playerCode: myCode, tag: profile.tag }); } catch {}
    }
  });
  onlinePresenceChannel = pch;
}

export async function sendDirectFriendInvite(friend, { map, diff }) {
  const sb = await ensureSupabaseClient();
  if (!sb) return { error: 'Sin conexión a Supabase' };
  if (!mp.active || !mp.roomCode) {
    const res = await createMultiplayerRoom({ map, diff, fillBots: false });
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
    id: getMyAccountId(),
    playerCode: profile.playerCode,
    tag: profile.tag,
    avatarUrl: profile.avatarUrl || '',
    skin: profile.skin,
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
      if (entries && entries.length) list.push(entries[entries.length - 1]);
    }
    list.sort((a, b) => (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0));
    mp.members = list;
    mp.onMembersChanged?.(list);
    if (mp.isHost) syncRoomRowMembers();
  });

  ch.on('presence', { event: 'leave' }, ({ key }) => { mp.onPeerLeft?.(key); });
  ch.on('broadcast', { event: 'start' }, ({ payload }) => { mp.onStartMatch?.(payload); });
  ch.on('broadcast', { event: 'pstate' }, ({ payload }) => { mp.onPeerState?.(payload); });
  ch.on('broadcast', { event: 'pshot' }, ({ payload }) => { mp.onPeerShot?.(payload); });
  ch.on('broadcast', { event: 'zhit' }, ({ payload }) => { mp.onPeerZombieHit?.(payload); });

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
  if (!supabase || !mp.active || !mp.roomCode || !mp.isHost) return;
  try {
    await supabase.from('salas_nxs').update({
      jugadores: mp.members,
      jugadores_count: Math.max(1, mp.members.length),
      ultimo_latido: new Date().toISOString()
    }).eq('codigo', mp.roomCode);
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
  mp.roomCode = code;
  const me = getMyMemberObj();
  mp.members = [me];

  const row = {
    codigo: code,
    nombre: `Sala de ${profile.tag}`,
    host_id: me.id,
    host_tag: profile.tag,
    mapa: map,
    dificultad: diff,
    rellenar_bots: !!fillBots,
    estado: 'lobby',
    jugadores: [me],
    jugadores_count: 1,
    ultimo_latido: new Date().toISOString()
  };
  mp.roomInfo = row;

  try { await sb.from('salas_nxs').upsert(row, { onConflict: 'codigo' }); } catch {}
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
    const { data } = await sb.from('salas_nxs').select('*').eq('codigo', code).maybeSingle();
    info = data || null;
  } catch {}

  mp.active = true;
  mp.isHost = false;
  mp.roomCode = code;
  mp.roomInfo = info || { codigo: code, mapa: 'port', dificultad: 'normal', rellenar_bots: false, host_tag: 'Amigo' };

  await subscribeRoomChannel(code);
  return { code, info: mp.roomInfo, error: null };
}

export async function leaveMultiplayerRoom() {
  clearInterval(mp.heartbeatTimer);
  mp.heartbeatTimer = null;
  const oldCode = mp.roomCode;
  const wasHost = mp.isHost;

  if (supabase && mp.channel) {
    try { await mp.channel.untrack(); } catch {}
    try { await supabase.removeChannel(mp.channel); } catch {}
  }
  mp.channel = null;
  mp.active = false;
  mp.isHost = false;
  mp.roomCode = null;
  mp.roomInfo = null;
  mp.members = [];

  if (supabase && oldCode && wasHost) {
    try { await supabase.from('salas_nxs').delete().eq('codigo', oldCode); } catch {}
  }
}

export async function broadcastMatchStart(payload) {
  if (!mp.active || !mp.channel) return;
  if (supabase && mp.isHost && mp.roomCode) {
    try { await supabase.from('salas_nxs').update({ estado: 'playing', ultimo_latido: new Date().toISOString() }).eq('codigo', mp.roomCode); } catch {}
  }
  mp.channel.send({ type: 'broadcast', event: 'start', payload });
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

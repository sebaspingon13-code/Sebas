import { SUPABASE_CONFIG, WEAPON_DB, SWAT_SKINS, HEADGEAR_MODES, ACHIEVEMENTS_DB } from './config.js';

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

export const profile = {
  userId: null,
  email: null,
  avatarUrl: localStorage.getItem('nxs3d_avatar') || '',
  isGoogle: false,
  playerCode: cleanNumericCode(localStorage.getItem('nxs3d_player_code'), savedPeerId),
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
  friends: readJsonLS('nxs3d_friends', []),
  bajas_totales: parseInt(localStorage.getItem('nxs3d_kills') || '0', 10) || 0,
  jefes_derrotados: parseInt(localStorage.getItem('nxs3d_bosses') || '0', 10) || 0,
  ronda_maxima: parseInt(localStorage.getItem('nxs3d_maxwave') || '0', 10) || 0,
  partidas_jugadas: parseInt(localStorage.getItem('nxs3d_matches') || '0', 10) || 0,
  extraApariencia: {},
  extraEstadisticas: {}
};

{
  const legacyLocal = scanLocalStorageLegacyLogros(profile.legacyLogroMeta);
  if (legacyLocal.length) profile.logros = Array.from(new Set([...profile.logros, ...legacyLocal]));
}

export function getMyAccountId() {
  return profile.userId || savedPeerId;
}

function sanitizeProfile() {
  profile.playerCode = cleanNumericCode(profile.playerCode, getMyAccountId());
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
        cachedJugadorRowId = null;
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

async function loadRealFriendsFromTable(myUuid) {
  if (!supabase || !myUuid) return;
  try {
    const { data: rels, error } = await supabase
      .from('amigos')
      .select('de, para, estado')
      .or(`de.eq.${myUuid},para.eq.${myUuid}`)
      .eq('estado', 'aceptado');
    if (error || !Array.isArray(rels)) return;

    const friendUuids = Array.from(new Set(
      rels.map((r) => (r.de === myUuid ? r.para : r.de)).filter((id) => id && id !== myUuid)
    ));
    if (friendUuids.length === 0) {
      profile.friends = [];
      return;
    }

    const [pRes, jRes] = await Promise.all([
      supabase.from('perfiles').select('id, tag, apodo, apodo_elegido, numero, foto_url, apariencia').in('id', friendUuids),
      supabase.from('jugadores').select('id, auth_id, tag, avatar_url, apariencia').or(`id.in.(${friendUuids.join(',')}),auth_id.in.(${friendUuids.join(',')})`)
    ]);

    const perfilMap = new Map();
    for (const p of (pRes.data || [])) perfilMap.set(p.id, p);
    const jugMap = new Map();
    for (const j of (jRes.data || [])) {
      if (j.id) jugMap.set(j.id, j);
      if (j.auth_id) jugMap.set(j.auth_id, j);
    }

    profile.friends = friendUuids.map((fid) => {
      const p = perfilMap.get(fid);
      const j = jugMap.get(fid);
      const ap = (p?.apariencia && typeof p.apariencia === 'object') ? p.apariencia : ((j?.apariencia && typeof j.apariencia === 'object') ? j.apariencia : {});
      const displayTag = (p?.apodo_elegido && p?.apodo) ? p.apodo : (p?.apodo || p?.tag || j?.tag || 'OPERADOR');
      const numId = p?.numero != null ? String(p.numero) : cleanNumericCode(ap.playerCode, fid);
      return {
        id: fid,
        playerCode: numId,
        tag: String(displayTag).slice(0, 18),
        avatarUrl: p?.foto_url || j?.avatar_url || ap.avatarUrl || '',
        skin: ap.skin && SWAT_SKINS[ap.skin] ? ap.skin : 'woodland',
        headgear: ap.headgear && HEADGEAR_MODES[ap.headgear] ? ap.headgear : 'helmet',
        wep: ap.primary && WEAPON_DB[ap.primary] ? ap.primary : 'm16a4'
      };
    });
  } catch (e) {
    console.warn('Error cargando amigos:', e?.message);
  }
}

export async function loadCloudProfile(user) {
  if (!supabase || !user) return;
  profile.userId = user.id;
  profile.email = user.email || '';
  profile.isGoogle = true;
  const gAvatar = extractGoogleAvatar(user);
  if (gAvatar) profile.avatarUrl = gAvatar;

  const fallbackTag = user.user_metadata?.full_name || user.user_metadata?.name || (user.email ? user.email.split('@')[0] : 'OPERADOR');

  try {
    // 1) Cargar fila real de public.perfiles (trae numero, apodo/tag, foto_url, logros[], estadisticas, apariencia)
    let perfilRow = null;
    const pr1 = await supabase.from('perfiles').select('*').eq('id', user.id).maybeSingle();
    if (!pr1.error && pr1.data) perfilRow = pr1.data;
    if (!perfilRow && user.email) {
      const pr2 = await supabase.from('perfiles').select('*').eq('email', user.email).maybeSingle();
      if (!pr2.error && pr2.data) perfilRow = pr2.data;
    }

    // 2) Cargar fila de public.jugadores (estadísticas totales y avatar)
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

    // 3) Cargar logros históricos desde public.logros_jugador por email
    let logrosTablaIds = [];
    if (user.email) {
      const lr = await supabase.from('logros_jugador').select('logro_id').eq('jugador_email', user.email);
      if (!lr.error && Array.isArray(lr.data)) {
        logrosTablaIds = lr.data.map((r) => String(r.logro_id || '').trim()).filter(Boolean);
      }
    }

    // Aplicar ID numérico original (`perfiles.numero`) — SOLO NÚMEROS, sin letras!
    if (perfilRow && perfilRow.numero != null && String(perfilRow.numero).trim() !== '') {
      profile.playerCode = String(perfilRow.numero).replace(/\D+/g, '') || makeNumericIdFromSeed(user.id);
    } else {
      profile.playerCode = makeNumericIdFromSeed(user.id);
    }

    // Nombre / apodo original
    const cloudTag = (perfilRow?.apodo_elegido && perfilRow?.apodo)
      ? perfilRow.apodo
      : (perfilRow?.apodo || perfilRow?.tag || jugRow?.tag || '');
    if (cloudTag) profile.tag = String(cloudTag).slice(0, 18);
    else if (profile.tag === 'OPERADOR') profile.tag = String(fallbackTag).slice(0, 18);

    // Foto de perfil: prioridad Google Auth -> perfiles.foto_url -> jugadores.avatar_url
    if (!profile.avatarUrl) {
      profile.avatarUrl = perfilRow?.foto_url || jugRow?.avatar_url || '';
    }

    // Estadísticas combinadas de `perfiles.estadisticas` y `jugadores`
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

    // Logros combinados de `perfiles.logros` (ARRAY) + `logros_jugador` (por email) + `apariencia` + locales
    const apP = (perfilRow?.apariencia && typeof perfilRow.apariencia === 'object') ? perfilRow.apariencia : {};
    const apJ = (jugRow?.apariencia && typeof jugRow.apariencia === 'object') ? jugRow.apariencia : {};
    const ap = { ...apJ, ...apP };
    profile.extraApariencia = { ...ap };

    const fromPerfilArr = extractLegacyLogros(perfilRow?.logros, profile.legacyLogroMeta);
    const fromAp        = extractLegacyLogros(ap.logros || ap.achievements, profile.legacyLogroMeta);
    profile.logros = Array.from(new Set([...fromPerfilArr, ...logrosTablaIds, ...fromAp, ...profile.logros]));

    // Economía Naes y almacén guardado en apariencia
    if (typeof ap.naes === 'number' && Number.isFinite(ap.naes)) {
      profile.naes = Math.max(ap.naes, profile.naes);
    }
    if (Array.isArray(ap.ownedWeapons)) profile.ownedWeapons = Array.from(new Set([...ap.ownedWeapons, ...profile.ownedWeapons]));
    if (Array.isArray(ap.ownedHeadgear)) profile.ownedHeadgear = Array.from(new Set([...ap.ownedHeadgear, ...profile.ownedHeadgear]));
    if (Array.isArray(ap.ownedSkins)) profile.ownedSkins = Array.from(new Set([...ap.ownedSkins, ...profile.ownedSkins]));
    if (ap.skin && SWAT_SKINS[ap.skin]) profile.skin = ap.skin;
    if (ap.headgear && HEADGEAR_MODES[ap.headgear]) profile.headgear = ap.headgear;
    if (ap.primary && WEAPON_DB[ap.primary]) profile.primary = ap.primary;
    if (ap.secondary && WEAPON_DB[ap.secondary]) profile.secondary = ap.secondary;

    // 4) Cargar lista real de amigos desde public.amigos (estado = 'aceptado')
    await loadRealFriendsFromTable(user.id);

    checkAndUnlockAchievements(null);
    saveProfileLocal();
    await saveCloudProfile(false);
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
      avatarUrl: profile.avatarUrl || '',
      skin: profile.skin,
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

    // 1) Actualizar public.perfiles (respetando el `numero` original!)
    try {
      const upd = await supabase.from('perfiles').update({
        tag: profile.tag,
        apodo: profile.tag,
        email: profile.email || '',
        foto_url: profile.avatarUrl || '',
        apariencia: mergedAp,
        logros: profile.logros,
        estadisticas: mergedEst,
        ultimo_acceso: nowIso
      }).eq('id', profile.userId).select('id, numero').maybeSingle();

      if (!upd.data) {
        const ins = await supabase.from('perfiles').upsert({
          id: profile.userId,
          tag: profile.tag,
          apodo: profile.tag,
          apodo_elegido: true,
          email: profile.email || '',
          foto_url: profile.avatarUrl || '',
          apariencia: mergedAp,
          logros: profile.logros,
          estadisticas: mergedEst,
          ultimo_acceso: nowIso
        }, { onConflict: 'id' }).select('numero').maybeSingle();
        if (ins.data?.numero != null) {
          profile.playerCode = String(ins.data.numero).replace(/\D+/g, '');
          saveProfileLocal();
        }
      } else if (upd.data.numero != null) {
        profile.playerCode = String(upd.data.numero).replace(/\D+/g, '');
        saveProfileLocal();
      }
    } catch (e) {
      console.warn('Error guardando perfiles:', e?.message);
    }

    // 2) Sincronizar public.jugadores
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
  if (!supabase) return;
  await supabase.auth.signOut();
  profile.userId = null;
  profile.email = null;
  profile.avatarUrl = '';
  profile.isGoogle = false;
  cachedJugadorRowId = null;
  saveProfileLocal();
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

export async function addFriendByIdOrTag(queryRaw) {
  const q = String(queryRaw || '').trim();
  if (!q) return { error: 'Escribe el ID numérico o nombre del jugador' };
  const digitsOnly = q.replace(/\D+/g, '');
  if (q === profile.playerCode || (digitsOnly && digitsOnly === profile.playerCode && /^\d+$/.test(q)) || q === getMyAccountId()) {
    return { error: 'Ese es tu propio ID' };
  }

  let found = null;
  const sb = await ensureSupabaseClient();
  if (sb) {
    try {
      if (/^\d+$/.test(q)) {
        const rNum = await sb.from('perfiles').select('id, tag, apodo, apodo_elegido, numero, foto_url, apariencia').eq('numero', Number(q)).maybeSingle();
        if (!rNum.error && rNum.data) found = rNum.data;
      }
      if (!found && q.length >= 24 && q.includes('-')) {
        const rUuid = await sb.from('perfiles').select('id, tag, apodo, apodo_elegido, numero, foto_url, apariencia').eq('id', q).maybeSingle();
        if (!rUuid.error && rUuid.data) found = rUuid.data;
      }
      if (!found) {
        const rAp = await sb.from('perfiles').select('id, tag, apodo, apodo_elegido, numero, foto_url, apariencia').or(`apodo.ilike.${q},tag.ilike.${q}`).limit(1).maybeSingle();
        if (!rAp.error && rAp.data) found = rAp.data;
      }
    } catch {}
  }

  if (!found) {
    return { error: 'No se encontró ningún jugador con ese ID en perfiles' };
  }

  const ap = (found.apariencia && typeof found.apariencia === 'object') ? found.apariencia : {};
  const displayTag = (found.apodo_elegido && found.apodo) ? found.apodo : (found.apodo || found.tag || 'OPERADOR');
  const friendObj = {
    id: found.id,
    playerCode: found.numero != null ? String(found.numero) : cleanNumericCode(ap.playerCode, found.id),
    tag: String(displayTag).slice(0, 18),
    avatarUrl: found.foto_url || ap.avatarUrl || '',
    skin: ap.skin && SWAT_SKINS[ap.skin] ? ap.skin : 'woodland',
    headgear: ap.headgear && HEADGEAR_MODES[ap.headgear] ? ap.headgear : 'helmet',
    wep: ap.primary && WEAPON_DB[ap.primary] ? ap.primary : 'm16a4'
  };

  if (sb && profile.userId && found.id !== profile.userId) {
    try {
      const ex = await sb.from('amigos')
        .select('de, para, estado')
        .or(`and(de.eq.${profile.userId},para.eq.${found.id}),and(de.eq.${found.id},para.eq.${profile.userId})`)
        .maybeSingle();
      if (!ex.data) {
        await sb.from('amigos').insert({
          de: profile.userId,
          para: found.id,
          estado: 'aceptado',
          creado_en: new Date().toISOString()
        });
      } else if (ex.data.estado !== 'aceptado') {
        await sb.from('amigos').update({ estado: 'aceptado' }).eq('de', ex.data.de).eq('para', ex.data.para);
      }
    } catch {}
  }

  const dupIdx = profile.friends.findIndex((f) => f.id === friendObj.id || f.playerCode === friendObj.playerCode);
  if (dupIdx >= 0) profile.friends[dupIdx] = friendObj;
  else profile.friends.push(friendObj);
  saveProfileLocal();
  return { friend: friendObj, error: null };
}

export async function removeFriend(friendId) {
  profile.friends = profile.friends.filter((f) => f.id !== friendId && f.playerCode !== friendId);
  saveProfileLocal();
  if (supabase && profile.userId && friendId && friendId.includes('-')) {
    try {
      await supabase.from('amigos')
        .delete()
        .or(`and(de.eq.${profile.userId},para.eq.${friendId}),and(de.eq.${friendId},para.eq.${profile.userId})`);
    } catch {}
  }
}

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
  onZombieSync: null,
  onZombieSever: null,
  onZombieKill: null,
  onZombieFx: null,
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

  const ich = supabase.channel('nxs_global_invites', { config: { broadcast: { self: false } } });
  ich.on('broadcast', { event: 'invite' }, ({ payload }) => {
    if (!payload) return;
    if (payload.toId === myId || payload.toCode === myCode) {
      mp.onIncomingInvite?.(payload);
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
  ch.on('broadcast', { event: 'zsync' }, ({ payload }) => { mp.onZombieSync?.(payload); });
  ch.on('broadcast', { event: 'zsev' }, ({ payload }) => { mp.onZombieSever?.(payload); });
  ch.on('broadcast', { event: 'zkill' }, ({ payload }) => { mp.onZombieKill?.(payload); });
  ch.on('broadcast', { event: 'zfx' }, ({ payload }) => { mp.onZombieFx?.(payload); });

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
      await supabase.from('salas_multiplayer').update({
        num_jugadores: Math.max(1, mp.members.length),
        ultimo_latido: nowIso
      }).eq('codigo', mp.roomCode);
    }
    await supabase.from('sala_jugadores').upsert({
      sala_codigo: mp.roomCode,
      jugador_id: getMyAccountId(),
      jugador_tag: profile.tag,
      jugador_email: profile.email || '',
      es_host: mp.isHost,
      ultimo_latido: nowIso
    }, { onConflict: 'sala_codigo,jugador_id' });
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

  const nowIso = new Date().toISOString();
  const row = {
    codigo: code,
    nombre: `Sala de ${profile.tag}`,
    mapa: map,
    dificultad: diff,
    host_id: me.id,
    host_tag: profile.tag,
    host_email: profile.email || '',
    rellenar_bots: !!fillBots,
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
  mp.roomCode = code;
  mp.roomInfo = info || { codigo: code, mapa: 'port', dificultad: 'normal', rellenar_bots: false, host_tag: 'Amigo' };

  try {
    await sb.from('sala_jugadores').upsert({
      sala_codigo: code,
      jugador_id: getMyAccountId(),
      jugador_tag: profile.tag,
      jugador_email: profile.email || '',
      es_host: false,
      ultimo_latido: new Date().toISOString()
    });
  } catch {}

  await subscribeRoomChannel(code);
  clearInterval(mp.heartbeatTimer);
  mp.heartbeatTimer = setInterval(syncRoomRowMembers, 12000);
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

  if (supabase && oldCode) {
    try {
      await supabase.from('sala_jugadores').delete().eq('sala_codigo', oldCode).eq('jugador_id', getMyAccountId());
      if (wasHost) await supabase.from('salas_multiplayer').delete().eq('codigo', oldCode);
    } catch {}
  }
}

export async function broadcastMatchStart(payload) {
  if (!mp.active || !mp.channel) return;
  if (supabase && mp.isHost && mp.roomCode) {
    try { await supabase.from('salas_multiplayer').update({ estado: 'playing', ultimo_latido: new Date().toISOString() }).eq('codigo', mp.roomCode); } catch {}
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

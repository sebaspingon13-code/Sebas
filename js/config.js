export const SUPABASE_CONFIG = {
  url: 'https://fhbyyqvfzjhfjyvyzgwr.supabase.co',
  key: 'sb_publishable_TOCxaWKjwhjpBFtBXZFGsQ_zr2Pxg2u'
};

export const DIFFICULTIES = {
  easy:    { hp: 0.7,  spd: 0.78, dmg: 0.65, count: 0.75, coins: 0.9 },
  normal:  { hp: 1.0,  spd: 1.0,  dmg: 1.0,  count: 1.0,  coins: 1.0 },
  veteran: { hp: 1.45, spd: 1.22, dmg: 1.35, count: 1.35, coins: 1.25 }
};

// Paletas multi-parte (cada pieza del operador tiene su propio color/material real!)
export const HEADGEAR_MODES = {
  none:       { id: 'none',       name: 'Sin Casco',               price: 0,    desc: 'Cabeza descubierta sin protección' },
  helmet:     { id: 'helmet',     name: 'Casco Balístico FAST',    price: 1800, desc: 'Casco táctico con auriculares ComTac' },
  helmet_nvg: { id: 'helmet_nvg', name: 'Casco + Mira Nocturna',   price: 9500, desc: 'Visor nocturno cuádruple GPNVG-18 de élite' }
};
export const HEADGEAR_LIST = ['none', 'helmet', 'helmet_nvg'];

export const VEST_MODES = {
  none:          { id: 'none',          name: 'Sin Chaleco',           price: 0,    bonusHp: 0,   useCamo: false, hex: '#22272e', desc: 'Sin protección balística (100 HP base)' },
  vest_light:    { id: 'vest_light',    name: 'Chaleco Kevlar Ligero', price: 1400, bonusHp: 30,  useCamo: false, hex: '#343b46', desc: 'Chaleco antibalas ligero (+30 HP máx)' },
  vest_tactical: { id: 'vest_tactical', name: 'Chaleco Táctico MOLLE', price: 3200, bonusHp: 60,  useCamo: true,  hex: '#f4f4f2', desc: 'Chaleco camuflado MOLLE (+60 HP máx)' },
  vest_heavy:    { id: 'vest_heavy',    name: 'Chaleco Blindado Élite',price: 6800, bonusHp: 100, useCamo: false, hex: '#161a20', desc: 'Placas balísticas pesadas (+100 HP máx)' }
};
export const VEST_LIST = ['none', 'vest_light', 'vest_tactical', 'vest_heavy'];


export const ACHIEVEMENTS_DB = [
  { id: 'first_blood',    name: 'Primera Sangre',     desc: 'Elimina a tu primer zombie',                  reward: 150,  icon: '🩸', check: (p) => p.bajas_totales >= 1 },
  { id: 'hunter_25',      name: 'Cazador Urbano',     desc: 'Acumula 25 bajas de zombies',                 reward: 350,  icon: '🎯', check: (p) => p.bajas_totales >= 25 },
  { id: 'slayer_100',     name: 'Exterminador',       desc: 'Acumula 100 bajas de zombies',                reward: 900,  icon: '💀', check: (p) => p.bajas_totales >= 100 },
  { id: 'legend_500',     name: 'Leyenda NXS',        desc: 'Acumula 500 bajas de zombies',                reward: 2500, icon: '👑', check: (p) => p.bajas_totales >= 500 },
  { id: 'brute_killer',   name: 'Cazador de Brutos',  desc: 'Derrota 5 zombies brutos / jefes',            reward: 600,  icon: '🛡️', check: (p) => p.jefes_derrotados >= 5 },
  { id: 'survivor_r3',    name: 'Sobreviviente',      desc: 'Alcanza la Ronda 3 en partida',               reward: 300,  icon: '🔥', check: (p) => p.ronda_maxima >= 3 },
  { id: 'veteran_r5',     name: 'Veterano de Guerra', desc: 'Alcanza la Ronda 5 en partida',               reward: 750,  icon: '⭐', check: (p) => p.ronda_maxima >= 5 },
  { id: 'immortal_r10',   name: 'Imparable',          desc: 'Alcanza la Ronda 10 en partida',              reward: 2000, icon: '🏆', check: (p) => p.ronda_maxima >= 10 },
  { id: 'first_purchase', name: 'Bien Equipado',      desc: 'Compra un arma o casco en la Tienda',         reward: 250,  icon: '🛒', check: (p) => (p.ownedWeapons.length > 2 || p.ownedHeadgear.length > 1) },
  { id: 'arsenal_5',      name: 'Coleccionista',      desc: 'Posee 5 o más armas en tu almacén',           reward: 1000, icon: '🔫', check: (p) => p.ownedWeapons.length >= 5 },
  { id: 'nvg_owner',      name: 'Élite Nocturna',     desc: 'Adquiere el Casco con Mira Nocturna (NVG)',   reward: 1500, icon: '🪖', check: (p) => p.ownedHeadgear.includes('helmet_nvg') },
  { id: 'rich_naes',      name: 'Magnate de Naes',    desc: 'Reúne 5,000 Naes en tu cuenta',               reward: 1000, icon: '💰', check: (p) => p.naes >= 5000 }
];

export const SWAT_SKINS = {
  sas_black: {
    id: 'sas_black', name: 'S.A.S. Negro', price: 0, swatch: '#22272e',
    uniformPreset: 'camo_blackops', uniformHex: '#232931',
    vestHex: '#181c22', backpackHex: '#2b313a',
    bootsHex: '#111317', glovesHex: '#1a1e24',
    balaclavaHex: '#171a20', helmetHex: '#242a33', headsetHex: '#353c46',
    metalHex: '#1e2229', lensHex: '#38bdf8', badge: '#38bdf8'
  },
  woodland: {
    id: 'woodland', name: 'Ranger Selva', price: 1200, swatch: '#3f4d36',
    uniformPreset: 'camo_woodland', uniformHex: '#434f39',
    vestHex: '#63533d', backpackHex: '#414a32',
    bootsHex: '#3b291c', glovesHex: '#26211c',
    balaclavaHex: '#252a22', helmetHex: '#465036', headsetHex: '#736045',
    metalHex: '#21252b', lensHex: '#4ade80', badge: '#4ade80'
  },
  multicam: {
    id: 'multicam', name: 'Desierto Ops', price: 1600, swatch: '#8f7d60',
    uniformPreset: 'camo_multicam', uniformHex: '#9e8d71',
    vestHex: '#736148', backpackHex: '#594b38',
    bootsHex: '#6e583e', glovesHex: '#423628',
    balaclavaHex: '#4a4134', helmetHex: '#8a785c', headsetHex: '#2a2621',
    metalHex: '#26231f', lensHex: '#fbbf24', badge: '#fbbf24'
  },
  urban: {
    id: 'urban', name: 'Urbano Táctico', price: 2200, swatch: '#4a525c',
    uniformPreset: 'camo_urban', uniformHex: '#49515a',
    vestHex: '#22272f', backpackHex: '#383f49',
    bootsHex: '#15181d', glovesHex: '#1c2026',
    balaclavaHex: '#1a1e24', helmetHex: '#343b45', headsetHex: '#20242b',
    metalHex: '#262c34', lensHex: '#60a5fa', badge: '#60a5fa'
  }
};
export const SWAT_SKIN_LIST = Object.keys(SWAT_SKINS);

export const BOT_SQUAD_DEFS = [
  { name: 'GHOST', skin: 'woodland', headgear: 'helmet', color: '#4ade80', wep: 'm16a4', lobbyPos: [-1.15, 0, -0.85], spawnPos: [-3.8, 8.8], formOffset: [-4.2,  1.2] },
  { name: 'VIPER', skin: 'multicam', headgear: 'none', color: '#fbbf24', wep: 'scarh', lobbyPos: [ 1.20, 0, -0.85], spawnPos: [ 3.8, 8.8], formOffset: [ 4.2,  1.2] },
  { name: 'TITAN', skin: 'urban',    headgear: 'helmet_nvg', color: '#60a5fa', wep: 'm249',  lobbyPos: [ 0.05, 0, -1.70], spawnPos: [ 0.0, 12.8], formOffset: [ 0.0,  5.0] }
];

export const WEAPON_DB = {
  "ak47": {
    "id": "ak47",
    "name": "AK-47",
    "cat": "Rifle Pesado",
    "slot": 1,
    "price": 650,
    "fbx": "AK47",
    "magFbx": "AK47_Magazine_Out",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.87,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 44,
    "rate": 0.115,
    "mag": 30,
    "res": 150,
    "reload": 1.9,
    "spread": 0.026,
    "recoil": 0.052,
    "kb": 9.5,
    "grip": [
      0.0,
      -0.033,
      0.146
    ],
    "fore": [
      0.0,
      0.05,
      -0.146
    ],
    "gripHx": 0.019,
    "foreHx": 0.017,
    "magPos": [
      0.0,
      -0.032,
      -0.02
    ],
    "sightY": 0.136,
    "muzzlePos": [
      0.0,
      0.089,
      -0.45
    ],
    "scopeType": null,
    "adsZoom": 1.3,
    "mats": [
      [
        "#2a2d32",
        "gunmetal_dark"
      ],
      [
        "#3a3e45",
        "gunmetal"
      ],
      [
        "#23262b",
        "gunmetal_dark"
      ],
      [
        "#944b20",
        "wood_ak"
      ],
      [
        "#7f3e19",
        "wood_ak"
      ]
    ],
    "magMat": [
      "#32353b",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.289,
    "slideTopY": 0.132,
    "aimPos": [
      0.0,
      -0.1359,
      -0.371
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.038
  },
  "m16a4": {
    "id": "m16a4",
    "name": "M16A4",
    "cat": "Rifle de Asalto",
    "slot": 1,
    "price": 600,
    "fbx": "M16A4",
    "magFbx": "M16A4_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.995,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 36,
    "rate": 0.1,
    "mag": 30,
    "res": 150,
    "reload": 1.75,
    "spread": 0.018,
    "recoil": 0.04,
    "kb": 8.0,
    "grip": [
      0.0,
      -0.053,
      0.183
    ],
    "fore": [
      0.0,
      0.02,
      -0.183
    ],
    "gripHx": 0.013,
    "foreHx": 0.036,
    "magPos": [
      0.0,
      -0.052,
      0.069
    ],
    "sightY": 0.128,
    "muzzlePos": [
      0.0,
      0.057,
      -0.514
    ],
    "scopeType": null,
    "adsZoom": 1.35,
    "mats": [
      [
        "#26292e",
        "gunmetal_dark"
      ],
      [
        "#2f333a",
        "gunmetal"
      ],
      [
        "#1d2025",
        "polymer_blk"
      ],
      [
        "#22252a",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#373b42",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.315,
    "slideTopY": 0.124,
    "aimPos": [
      0.0,
      -0.1277,
      -0.408
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.066
  },
  "scarh": {
    "id": "scarh",
    "name": "SCAR-H",
    "cat": "Rifle de Batalla",
    "slot": 1,
    "price": 900,
    "fbx": "ScarH",
    "magFbx": "ScarH_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.89,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 54,
    "rate": 0.135,
    "mag": 20,
    "res": 120,
    "reload": 1.85,
    "spread": 0.019,
    "recoil": 0.058,
    "kb": 11.5,
    "grip": [
      0.0,
      -0.076,
      0.146
    ],
    "fore": [
      -0.007,
      0.011,
      -0.157
    ],
    "gripHx": 0.016,
    "foreHx": 0.023,
    "magPos": [
      0.0,
      -0.057,
      0.021
    ],
    "sightY": 0.136,
    "muzzlePos": [
      0.0,
      0.045,
      -0.46
    ],
    "scopeType": null,
    "adsZoom": 1.38,
    "mats": [
      [
        "#1f2227",
        "polymer_blk"
      ],
      [
        "#c2a268",
        "tan_metal"
      ],
      [
        "#22252a",
        "gunmetal_dark"
      ],
      [
        "#ceb077",
        "tan_poly"
      ],
      [
        "#1a1d21",
        "polymer_blk"
      ],
      [
        "#c6a66c",
        "tan_poly"
      ],
      [
        "#a88950",
        "tan_poly"
      ],
      [
        "#181b1f",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#a5864c",
      "tan_metal"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.299,
    "slideTopY": 0.132,
    "aimPos": [
      0.0,
      -0.1363,
      -0.371
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.064
  },
  "famas": {
    "id": "famas",
    "name": "FAMAS F1",
    "cat": "Rifle Bullpup",
    "slot": 1,
    "price": 720,
    "fbx": "Famas",
    "magFbx": "Famas_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.755,
    "lStyle": "underbarrel",
    "reloadStyle": "bullpup_mag",
    "mode": "auto",
    "dmg": 32,
    "rate": 0.082,
    "mag": 25,
    "res": 150,
    "reload": 1.75,
    "spread": 0.024,
    "recoil": 0.036,
    "kb": 7.2,
    "grip": [
      0.0,
      -0.057,
      0.024
    ],
    "fore": [
      0.0,
      0.017,
      -0.141
    ],
    "gripHx": 0.017,
    "foreHx": 0.017,
    "magPos": [
      0.0,
      -0.065,
      0.169
    ],
    "sightY": 0.148,
    "muzzlePos": [
      0.0,
      0.046,
      -0.392
    ],
    "scopeType": null,
    "adsZoom": 1.35,
    "mats": [
      [
        "#2c3037",
        "gunmetal_dark"
      ],
      [
        "#444a54",
        "gunmetal"
      ],
      [
        "#1f2227",
        "polymer_blk"
      ],
      [
        "#262a30",
        "polymer_blk"
      ],
      [
        "#1d2025",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#343840",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.354,
    "slideTopY": 0.144,
    "aimPos": [
      0.0,
      -0.1479,
      -0.249
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.057
  },
  "mp5": {
    "id": "mp5",
    "name": "MP5K",
    "cat": "Subfusil",
    "slot": 1,
    "price": 420,
    "fbx": "Mp5K",
    "magFbx": "Mp5K_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.375,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 25,
    "rate": 0.082,
    "mag": 30,
    "res": 180,
    "reload": 1.55,
    "spread": 0.03,
    "recoil": 0.028,
    "kb": 5.5,
    "grip": [
      0.0,
      -0.064,
      0.117
    ],
    "fore": [
      0.0,
      0.047,
      -0.111
    ],
    "gripHx": 0.013,
    "foreHx": 0.022,
    "magPos": [
      0.0,
      -0.043,
      -0.029
    ],
    "sightY": 0.142,
    "muzzlePos": [
      0.0,
      0.074,
      -0.198
    ],
    "scopeType": null,
    "adsZoom": 1.28,
    "mats": [
      [
        "#1e2126",
        "polymer_blk"
      ],
      [
        "#2d3138",
        "gunmetal_dark"
      ],
      [
        "#1b1e23",
        "polymer_blk"
      ],
      [
        "#434852",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#282c33",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.07,
    "slideTopY": 0.138,
    "aimPos": [
      0.0,
      -0.1417,
      -0.323
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.127
  },
  "vector": {
    "id": "vector",
    "name": "Kriss Vector",
    "cat": "Subfusil",
    "slot": 1,
    "price": 680,
    "fbx": "Kriss_Vector",
    "magFbx": "Kriss_Vector_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.615,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 21,
    "rate": 0.052,
    "mag": 33,
    "res": 198,
    "reload": 1.5,
    "spread": 0.034,
    "recoil": 0.02,
    "kb": 4.8,
    "grip": [
      0.0,
      -0.014,
      0.044
    ],
    "fore": [
      0.0,
      -0.042,
      -0.091
    ],
    "gripHx": 0.017,
    "foreHx": 0.017,
    "magPos": [
      0.0,
      -0.079,
      -0.059
    ],
    "sightY": 0.156,
    "muzzlePos": [
      0.0,
      0.064,
      -0.322
    ],
    "scopeType": null,
    "adsZoom": 1.3,
    "mats": [
      [
        "#2e333b",
        "polymer_blk"
      ],
      [
        "#1f2329",
        "polymer_blk"
      ],
      [
        "#4a515c",
        "gunmetal"
      ],
      [
        "#262a31",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#23272d",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.264,
    "slideTopY": 0.152,
    "aimPos": [
      0.0,
      -0.1563,
      -0.269
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.024
  },
  "p90": {
    "id": "p90",
    "name": "FN P90",
    "cat": "Subfusil PDW",
    "slot": 1,
    "price": 640,
    "fbx": "P90",
    "magFbx": "P90_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.5,
    "lStyle": "vertgrip",
    "reloadStyle": "p90_top",
    "mode": "auto",
    "dmg": 22,
    "rate": 0.064,
    "mag": 50,
    "res": 250,
    "reload": 1.95,
    "spread": 0.03,
    "recoil": 0.024,
    "kb": 5.0,
    "grip": [
      0.0,
      -0.061,
      0.049
    ],
    "fore": [
      0.0,
      -0.061,
      -0.085
    ],
    "gripHx": 0.017,
    "foreHx": 0.022,
    "magPos": [
      0.0,
      0.038,
      -0.027
    ],
    "sightY": 0.097,
    "muzzlePos": [
      0.0,
      0.009,
      -0.263
    ],
    "scopeType": null,
    "adsZoom": 1.32,
    "mats": [
      [
        "#2c3037",
        "polymer_blk"
      ],
      [
        "#202328",
        "polymer_blk"
      ],
      [
        "#424852",
        "gunmetal_dark"
      ],
      [
        "#323740",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#9a7736",
      "brass"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.201,
    "slideTopY": 0.093,
    "aimPos": [
      0.0,
      -0.0972,
      -0.274
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.044
  },
  "uzi": {
    "id": "uzi",
    "name": "Micro Uzi",
    "cat": "Subfusil Ligero",
    "slot": 1,
    "price": 340,
    "fbx": "Uzi",
    "magFbx": "Uzi_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.35,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 19,
    "rate": 0.06,
    "mag": 32,
    "res": 192,
    "reload": 1.45,
    "spread": 0.042,
    "recoil": 0.026,
    "kb": 4.2,
    "grip": [
      0.0,
      -0.029,
      0.051
    ],
    "fore": [
      0.0,
      0.02,
      -0.053
    ],
    "gripHx": 0.013,
    "foreHx": 0.015,
    "magPos": [
      0.0,
      -0.036,
      0.044
    ],
    "sightY": 0.085,
    "muzzlePos": [
      0.0,
      0.043,
      -0.185
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#2e3239",
        "gunmetal_dark"
      ],
      [
        "#464c56",
        "gunmetal"
      ],
      [
        "#1b1e23",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#282c32",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.124,
    "slideTopY": 0.084,
    "aimPos": [
      0.0,
      -0.0847,
      -0.276
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.059
  },
  "spas12": {
    "id": "spas12",
    "name": "SPAS-12",
    "cat": "Escopeta Táctica",
    "slot": 1,
    "price": 620,
    "fbx": "Spas_12",
    "magFbx": null,
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.92,
    "lStyle": "underbarrel",
    "reloadStyle": "pump_shell",
    "mode": "semi",
    "dmg": 22,
    "rate": 0.62,
    "mag": 8,
    "res": 48,
    "reload": 2.1,
    "spread": 0.095,
    "recoil": 0.11,
    "kb": 18.0,
    "grip": [
      0.0,
      -0.069,
      0.353
    ],
    "fore": [
      0.0,
      -0.012,
      -0.143
    ],
    "gripHx": 0.024,
    "foreHx": 0.034,
    "magPos": [
      0.0,
      -0.111,
      0.0
    ],
    "sightY": 0.136,
    "muzzlePos": [
      0.0,
      0.064,
      -0.475
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#1c1f24",
        "polymer_blk"
      ],
      [
        "#2d3138",
        "gunmetal_dark"
      ],
      [
        "#454b55",
        "gunmetal"
      ],
      [
        "#555c68",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#282c32",
      "gunmetal_dark"
    ],
    "pellets": 8,
    "canAds": false,
    "isBoltAction": false,
    "stockBack": 0.107,
    "slideTopY": 0.133,
    "aimPos": [
      -0.0,
      -0.136,
      -0.42
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.078
  },
  "aa12": {
    "id": "aa12",
    "name": "AA-12",
    "cat": "Escopeta Automática",
    "slot": 1,
    "price": 980,
    "fbx": "AA12",
    "magFbx": "AA12_Magazine_Out",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.955,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 18,
    "rate": 0.26,
    "mag": 20,
    "res": 80,
    "reload": 2.2,
    "spread": 0.1,
    "recoil": 0.075,
    "kb": 14.0,
    "grip": [
      0.0,
      -0.099,
      0.151
    ],
    "fore": [
      0.0,
      -0.002,
      -0.155
    ],
    "gripHx": 0.019,
    "foreHx": 0.028,
    "magPos": [
      0.0,
      -0.076,
      0.039
    ],
    "sightY": 0.159,
    "muzzlePos": [
      0.0,
      0.029,
      -0.493
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#2c3037",
        "polymer_blk"
      ],
      [
        "#6d7582",
        "m9_steel"
      ],
      [
        "#1e2126",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#22252b",
      "polymer_blk"
    ],
    "pellets": 6,
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.327,
    "slideTopY": 0.155,
    "aimPos": [
      0.0,
      -0.159,
      -0.376
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.118
  },
  "sawedoff": {
    "id": "sawedoff",
    "name": "Escopeta Recortada",
    "cat": "Escopeta Doble Cañón",
    "slot": 1,
    "price": 360,
    "fbx": "SawedOff",
    "magFbx": null,
    "topFbx": null,
    "barrelFbx": "SawedOff_Barrel",
    "targetLen": 0.52,
    "lStyle": "underbarrel",
    "reloadStyle": "break_action",
    "mode": "semi",
    "dmg": 26,
    "rate": 0.5,
    "mag": 2,
    "res": 32,
    "reload": 1.65,
    "spread": 0.12,
    "recoil": 0.12,
    "kb": 20.0,
    "grip": [
      0.0,
      -0.029,
      0.18
    ],
    "fore": [
      0.0,
      0.003,
      -0.054
    ],
    "gripHx": 0.02,
    "foreHx": 0.022,
    "magPos": [
      0.0,
      -0.062,
      0.0
    ],
    "sightY": 0.07,
    "muzzlePos": [
      0.0,
      0.045,
      -0.272
    ],
    "scopeType": null,
    "adsZoom": 1.22,
    "mats": [
      [
        "#85451e",
        "wood_walnut"
      ]
    ],
    "magMat": [
      "#2a2e35",
      "gunmetal_dark"
    ],
    "barrelMat": [
      "#333840",
      "gunmetal"
    ],
    "pellets": 7,
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.08,
    "slideTopY": 0.066,
    "aimPos": [
      0.0,
      -0.0699,
      -0.395
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.002
  },
  "vss": {
    "id": "vss",
    "name": "VSS Vintorez",
    "cat": "Francotirador PSO-1 4x",
    "slot": 1,
    "price": 1100,
    "fbx": "VSS_Sniper",
    "magFbx": "VSS_Sniper_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.895,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "auto",
    "dmg": 68,
    "rate": 0.12,
    "mag": 20,
    "res": 100,
    "reload": 1.9,
    "spread": 0.008,
    "recoil": 0.038,
    "kb": 12.0,
    "grip": [
      0.0,
      -0.067,
      0.164
    ],
    "fore": [
      0.0,
      -0.014,
      -0.159
    ],
    "gripHx": 0.019,
    "foreHx": 0.025,
    "magPos": [
      0.0,
      -0.051,
      -0.007
    ],
    "sightY": 0.125,
    "muzzlePos": [
      0.0,
      0.019,
      -0.462
    ],
    "scopeType": "pso4x",
    "adsZoom": 4.0,
    "mats": [
      [
        "#272b31",
        "gunmetal_dark"
      ],
      [
        "#2f353d",
        "gunmetal"
      ],
      [
        "#3b414a",
        "gunmetal"
      ],
      [
        "#8a4620",
        "wood_walnut"
      ],
      [
        "#2563eb",
        "scope_glass"
      ],
      [
        "#202429",
        "gunmetal_dark"
      ]
    ],
    "magMat": [
      "#25282e",
      "polymer_blk"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.283,
    "slideTopY": 0.121,
    "aimPos": [
      -0.0,
      -0.125,
      -0.374
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.011
  },
  "awp": {
    "id": "awp",
    "name": "L115 AWP .338",
    "cat": "Francotirador Óptica 8x",
    "slot": 1,
    "price": 1350,
    "fbx": "L115_Awp",
    "magFbx": "L115_Awp_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 1.18,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "semi",
    "dmg": 220,
    "rate": 0.25,
    "mag": 5,
    "res": 30,
    "reload": 2.25,
    "spread": 0.003,
    "recoil": 0.13,
    "kb": 24.0,
    "grip": [
      0.0,
      -0.079,
      0.247
    ],
    "fore": [
      -0.008,
      -0.036,
      -0.153
    ],
    "gripHx": 0.022,
    "foreHx": 0.024,
    "magPos": [
      0.0,
      -0.05,
      0.145
    ],
    "sightY": 0.132,
    "muzzlePos": [
      0.0,
      0.016,
      -0.606
    ],
    "scopeType": "sniper8x",
    "adsZoom": 8.0,
    "mats": [
      [
        "#2b2f36",
        "gunmetal_dark"
      ],
      [
        "#4d6136",
        "od_green"
      ],
      [
        "#2563eb",
        "scope_glass"
      ],
      [
        "#23272d",
        "gunmetal_dark"
      ],
      [
        "#1a1d21",
        "polymer_blk"
      ],
      [
        "#465830",
        "od_green"
      ]
    ],
    "magMat": [
      "#24282e",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": true,
    "boltCycleTime": 0.92,
    "stockBack": 0.343,
    "slideTopY": 0.128,
    "aimPos": [
      0.0078,
      -0.132,
      -0.42
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.019
  },
  "barrett": {
    "id": "barrett",
    "name": "Barrett M82 .50",
    "cat": "Antimaterial Óptica 8x",
    "slot": 1,
    "price": 1850,
    "fbx": "Barett",
    "magFbx": "Barett_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 1.34,
    "lStyle": "underbarrel",
    "reloadStyle": "rifle_mag",
    "mode": "semi",
    "dmg": 290,
    "rate": 1.15,
    "mag": 10,
    "res": 30,
    "reload": 2.65,
    "spread": 0.004,
    "recoil": 0.16,
    "kb": 32.0,
    "grip": [
      0.0,
      -0.075,
      0.297
    ],
    "fore": [
      0.0,
      -0.02,
      -0.06
    ],
    "gripHx": 0.017,
    "foreHx": 0.021,
    "magPos": [
      0.0,
      -0.047,
      0.164
    ],
    "sightY": 0.18,
    "muzzlePos": [
      0.0,
      0.055,
      -0.686
    ],
    "scopeType": "sniper8x",
    "adsZoom": 8.0,
    "mats": [
      [
        "#23272e",
        "gunmetal_dark"
      ],
      [
        "#3f454f",
        "gunmetal"
      ],
      [
        "#2563eb",
        "scope_glass"
      ],
      [
        "#323740",
        "gunmetal_dark"
      ],
      [
        "#292d35",
        "gunmetal_dark"
      ],
      [
        "#1e2126",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#2a2f37",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.373,
    "slideTopY": 0.176,
    "aimPos": [
      -0.0,
      -0.18,
      -0.42
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.097
  },
  "m249": {
    "id": "m249",
    "name": "M249 SAW",
    "cat": "Ametralladora Ligera",
    "slot": 1,
    "price": 1450,
    "fbx": "M249",
    "magFbx": "M249_Magazine",
    "topFbx": "M249_Top",
    "barrelFbx": null,
    "targetLen": 1.03,
    "lStyle": "underbarrel",
    "reloadStyle": "lmg_belt",
    "mode": "auto",
    "dmg": 32,
    "rate": 0.078,
    "mag": 100,
    "res": 200,
    "reload": 3.6,
    "spread": 0.04,
    "recoil": 0.044,
    "kb": 9.0,
    "grip": [
      0.028,
      -0.102,
      0.16
    ],
    "fore": [
      0.028,
      -0.022,
      -0.225
    ],
    "gripHx": 0.019,
    "foreHx": 0.028,
    "magPos": [
      0.028,
      -0.048,
      0.033
    ],
    "sightY": 0.134,
    "muzzlePos": [
      0.028,
      0.046,
      -0.53
    ],
    "scopeType": null,
    "adsZoom": 1.3,
    "mats": [
      [
        "#2d3138",
        "gunmetal_dark"
      ],
      [
        "#3a3f47",
        "gunmetal"
      ],
      [
        "#25292f",
        "gunmetal_dark"
      ],
      [
        "#1c1f24",
        "polymer_blk"
      ],
      [
        "#21252b",
        "polymer_blk"
      ],
      [
        "#4d535e",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#4c6134",
      "od_green"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.355,
    "slideTopY": 0.157,
    "aimPos": [
      -0.028,
      -0.1338,
      -0.385
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.131
  },
  "m60": {
    "id": "m60",
    "name": "M60E4",
    "cat": "Ametralladora Pesada",
    "slot": 1,
    "price": 1650,
    "fbx": "M60",
    "magFbx": "M60_Magazine",
    "topFbx": "M60_Top",
    "barrelFbx": null,
    "targetLen": 1.09,
    "lStyle": "underbarrel",
    "reloadStyle": "lmg_belt",
    "mode": "auto",
    "dmg": 46,
    "rate": 0.105,
    "mag": 100,
    "res": 200,
    "reload": 3.8,
    "spread": 0.042,
    "recoil": 0.056,
    "kb": 12.5,
    "grip": [
      0.0,
      -0.088,
      0.212
    ],
    "fore": [
      0.0,
      -0.042,
      -0.225
    ],
    "gripHx": 0.014,
    "foreHx": 0.026,
    "magPos": [
      0.0,
      -0.004,
      0.148
    ],
    "sightY": 0.132,
    "muzzlePos": [
      0.0,
      0.02,
      -0.561
    ],
    "scopeType": null,
    "adsZoom": 1.3,
    "mats": [
      [
        "#2b2f36",
        "gunmetal_dark"
      ],
      [
        "#3c424b",
        "gunmetal"
      ],
      [
        "#1e2126",
        "polymer_blk"
      ],
      [
        "#262a30",
        "polymer_blk"
      ],
      [
        "#4a505b",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#485c31",
      "od_green"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.333,
    "slideTopY": 0.128,
    "aimPos": [
      0.0,
      -0.1324,
      -0.42
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.088
  },
  "minigun": {
    "id": "minigun",
    "name": "Minigun M134",
    "cat": "Rotativa Pesada",
    "slot": 1,
    "price": 2400,
    "fbx": "Minigun",
    "magFbx": null,
    "topFbx": null,
    "barrelFbx": "Minigun_Front",
    "targetLen": 0.94,
    "lStyle": "minigunTop",
    "reloadStyle": "minigun_drum",
    "mode": "auto",
    "dmg": 26,
    "rate": 0.042,
    "mag": 200,
    "res": 400,
    "reload": 3.0,
    "spread": 0.06,
    "recoil": 0.032,
    "kb": 7.5,
    "grip": [
      0.0,
      0.105,
      0.445
    ],
    "fore": [
      0.0,
      0.146,
      0.095
    ],
    "gripHx": 0.019,
    "foreHx": 0.031,
    "magPos": [
      0.0,
      -0.055,
      0.0
    ],
    "sightY": 0.161,
    "muzzlePos": [
      0.0,
      0.065,
      -0.484
    ],
    "scopeType": null,
    "adsZoom": 1.2,
    "mats": [
      [
        "#2b2f36",
        "gunmetal_dark"
      ],
      [
        "#1e2126",
        "polymer_blk"
      ],
      [
        "#434954",
        "gunmetal"
      ],
      [
        "#24282e",
        "gunmetal_dark"
      ],
      [
        "#525965",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#282c33",
      "gunmetal_dark"
    ],
    "barrelMat": [
      "#58606d",
      "gunmetal"
    ],
    "canAds": false,
    "isBoltAction": false,
    "stockBack": 0.025,
    "slideTopY": 0.194,
    "aimPos": [
      -0.0,
      -0.161,
      -0.42
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.015
  },
  "glock18": {
    "id": "glock18",
    "name": "Glock 17",
    "cat": "Pistola Táctica",
    "slot": 2,
    "price": 0,
    "fbx": "Glock17",
    "magFbx": "Pistol_Magazine_2",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.205,
    "lStyle": "pistolSupport",
    "reloadStyle": "pistol_mag",
    "mode": "semi",
    "dmg": 30,
    "rate": 0.18,
    "mag": 17,
    "res": 102,
    "reload": 1.65,
    "spread": 0.022,
    "recoil": 0.038,
    "kb": 5.5,
    "grip": [
      0.0,
      -0.031,
      0.06
    ],
    "fore": [
      0.0,
      -0.031,
      0.06
    ],
    "gripHx": 0.017,
    "foreHx": 0.017,
    "magPos": [
      0.0,
      -0.024,
      0.069
    ],
    "sightY": 0.078,
    "muzzlePos": [
      0.0,
      0.052,
      -0.113
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#202328",
        "polymer_blk"
      ],
      [
        "#323740",
        "gunmetal_dark"
      ],
      [
        "#58606c",
        "gunmetal"
      ]
    ],
    "magMat": [
      "#1b1e23",
      "polymer_blk"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.042,
    "slideTopY": 0.074,
    "aimPos": [
      0.0,
      -0.0777,
      -0.287
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.054
  },
  "m1911": {
    "id": "m1911",
    "name": "Colt M1911 .45",
    "cat": "Pistola Clásica",
    "slot": 2,
    "price": 220,
    "fbx": "M1911",
    "magFbx": "Pistol_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.22,
    "lStyle": "pistolSupport",
    "reloadStyle": "pistol_mag",
    "mode": "semi",
    "dmg": 46,
    "rate": 0.24,
    "mag": 8,
    "res": 64,
    "reload": 1.65,
    "spread": 0.02,
    "recoil": 0.055,
    "kb": 8.5,
    "grip": [
      0.0,
      -0.033,
      0.072
    ],
    "fore": [
      0.0,
      -0.033,
      0.072
    ],
    "gripHx": 0.017,
    "foreHx": 0.017,
    "magPos": [
      0.0,
      -0.024,
      0.08
    ],
    "sightY": 0.073,
    "muzzlePos": [
      0.0,
      0.054,
      -0.121
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#5c6470",
        "m9_steel"
      ],
      [
        "#84451f",
        "wood_walnut"
      ]
    ],
    "magMat": [
      "#2a2e35",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.038,
    "slideTopY": 0.069,
    "aimPos": [
      0.0,
      -0.0734,
      -0.295
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.045
  },
  "usp": {
    "id": "usp",
    "name": "USP .45 Silenciada",
    "cat": "Pistola Silenciada",
    "slot": 2,
    "price": 320,
    "fbx": "Usp45_Silenced",
    "magFbx": "Pistol_Magazine_4",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.365,
    "lStyle": "pistolSupport",
    "reloadStyle": "pistol_mag",
    "mode": "semi",
    "dmg": 52,
    "rate": 0.22,
    "mag": 12,
    "res": 84,
    "reload": 1.65,
    "spread": 0.015,
    "recoil": 0.038,
    "kb": 8.0,
    "grip": [
      0.0,
      -0.029,
      0.142
    ],
    "fore": [
      0.0,
      -0.029,
      0.142
    ],
    "gripHx": 0.012,
    "foreHx": 0.014,
    "magPos": [
      0.0,
      -0.025,
      0.154
    ],
    "sightY": 0.079,
    "muzzlePos": [
      0.0,
      0.051,
      -0.196
    ],
    "scopeType": null,
    "adsZoom": 1.28,
    "mats": [
      [
        "#20242a",
        "polymer_blk"
      ],
      [
        "#363b44",
        "gunmetal_dark"
      ],
      [
        "#49505c",
        "gunmetal"
      ],
      [
        "#666f7d",
        "m9_steel"
      ]
    ],
    "magMat": [
      "#23272d",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.041,
    "slideTopY": 0.075,
    "aimPos": [
      0.0,
      -0.0788,
      -0.34
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.063
  },
  "deagle": {
    "id": "deagle",
    "name": "Desert Eagle .50",
    "cat": "Pistola Pesada",
    "slot": 2,
    "price": 480,
    "fbx": "Deagle",
    "magFbx": "Pistol_Magazine_3",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.275,
    "lStyle": "pistolSupport",
    "reloadStyle": "pistol_mag",
    "mode": "semi",
    "dmg": 84,
    "rate": 0.34,
    "mag": 7,
    "res": 49,
    "reload": 1.65,
    "spread": 0.018,
    "recoil": 0.095,
    "kb": 14.5,
    "grip": [
      0.0,
      -0.037,
      0.079
    ],
    "fore": [
      0.0,
      -0.037,
      0.079
    ],
    "gripHx": 0.02,
    "foreHx": 0.022,
    "magPos": [
      0.0,
      -0.037,
      0.083
    ],
    "sightY": 0.088,
    "muzzlePos": [
      0.0,
      0.062,
      -0.15
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#b5bec9",
        "m9_steel"
      ],
      [
        "#d8dfe8",
        "m9_steel"
      ],
      [
        "#262a31",
        "gunmetal_dark"
      ],
      [
        "#1a1d22",
        "polymer_blk"
      ]
    ],
    "magMat": [
      "#30353d",
      "gunmetal_dark"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.059,
    "slideTopY": 0.084,
    "aimPos": [
      0.0,
      -0.0882,
      -0.314
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.061
  },
  "magnum": {
    "id": "magnum",
    "name": "Revólver .357",
    "cat": "Revólver",
    "slot": 2,
    "price": 540,
    "fbx": "Revolver",
    "magFbx": "Revolver_Magazine",
    "topFbx": null,
    "barrelFbx": null,
    "targetLen": 0.295,
    "lStyle": "pistolSupport",
    "reloadStyle": "revolver",
    "mode": "semi",
    "dmg": 96,
    "rate": 0.4,
    "mag": 6,
    "res": 42,
    "reload": 1.85,
    "spread": 0.014,
    "recoil": 0.11,
    "kb": 16.0,
    "grip": [
      0.0,
      -0.033,
      0.108
    ],
    "fore": [
      0.0,
      -0.033,
      0.108
    ],
    "gripHx": 0.014,
    "foreHx": 0.014,
    "magPos": [
      0.0,
      0.031,
      0.048
    ],
    "sightY": 0.067,
    "muzzlePos": [
      0.0,
      0.044,
      -0.161
    ],
    "scopeType": null,
    "adsZoom": 1.25,
    "mats": [
      [
        "#cfd7e0",
        "m9_steel"
      ],
      [
        "#82421d",
        "wood_walnut"
      ]
    ],
    "magMat": [
      "#bfc8d4",
      "m9_steel"
    ],
    "canAds": true,
    "isBoltAction": false,
    "stockBack": 0.039,
    "slideTopY": 0.063,
    "aimPos": [
      0.0,
      -0.0666,
      -0.332
    ],
    "frontSightTip": null,
    "buttOffsetY": 0.011
  }
};
export const WEAPON_LIST = Object.keys(WEAPON_DB);

export function calcZoomFov(baseFov, zoom) {
  const z = Math.max(1, Math.min(8, zoom || 1));
  const half = (baseFov * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(half) / z) * 180) / Math.PI;
}

// Dos posturas por arma en 3ª persona:
// - idle: arma bien pegada y centrada sobre el pecho en guardia baja natural (sin clipear brazo izq en SMGs!)
// - aim:  culata encajada en la axila / hombro derecho ([-0.155, 1.29, +0.02]) y pivoteo completo arriba/abajo
export function getWeapon3PStance(spec) {
  const sb = spec?.stockBack ?? 0.28;
  const by = spec?.buttOffsetY ?? 0.04;
  const armpitX = -0.155;
  const armpitY = 1.290;
  const armpitZ = 0.020;

  if (!spec) {
    return {
      idle: { pos: [-0.11, 1.16, 0.18], rot: [0.22, +0.92, -0.06] },
      aim:  { pos: [armpitX, 1.25, 0.30], rot: [0.00, 0.02, 0.00] },
      pivot: [armpitX, armpitY, armpitZ],
      idleBladeY: -0.12, aimBladeY: -0.48, aimLeanX: 0.11,
      neckAim: [0.14, 0.26, 0.18], headAim: [0.03, 0.20, 0.05]
    };
  }
  if (spec.id === 'minigun') {
    return {
      idle: { pos: [-0.18, 1.03, 0.14], rot: [0.10, +0.42, -0.04] },
      aim:  { pos: [-0.20, 1.04, 0.14], rot: [0.02, +0.06,  0.00] },
      pivot: [-0.20, 1.06, 0.04],
      idleBladeY: -0.14, aimBladeY: -0.36, aimLeanX: 0.08,
      neckAim: [0.06, 0.18, 0.05], headAim: [0.02, 0.14, 0.02]
    };
  }
  if (spec.slot === 2) {
    return {
      idle: { pos: [-0.05, 1.22, 0.22], rot: [0.50, +0.18, -0.05] },
      aim:  { pos: [-0.04, 1.37, 0.37], rot: [0.00,  0.00,  0.00] },
      pivot: [-0.04, 1.37, 0.06],
      idleBladeY: -0.06, aimBladeY: -0.18, aimLeanX: 0.08,
      neckAim: [0.10, 0.11, 0.08], headAim: [0.02, 0.07, 0.03]
    };
  }

  const isLmg = (spec.id === 'm249' || spec.id === 'm60');
  const pocketY = isLmg ? 1.245 : armpitY;
  const aimY  = Math.max(1.13, Math.min(1.28, pocketY - by));
  const aimZ  = Math.max(0.22, Math.min(0.36, armpitZ + sb));
  const idleY = Math.max(1.16, Math.min(1.26, aimY - 0.03));
  const idleZ = Math.max(0.17, Math.min(0.21, 0.14 + sb * 0.22));

  if (isLmg) {
    return {
      idle: { pos: [-0.12, idleY, idleZ + 0.01], rot: [0.20, +0.92, -0.06] },
      aim:  { pos: [-0.155, aimY, aimZ],         rot: [0.01,  0.02,  0.00] },
      pivot: [-0.155, pocketY, armpitZ],
      idleBladeY: -0.12, aimBladeY: -0.48, aimLeanX: 0.11,
      neckAim: [0.13, 0.26, 0.15], headAim: [0.03, 0.20, 0.05]
    };
  }
  if (spec.id === 'mp5' || spec.id === 'uzi' || spec.id === 'p90' || spec.id === 'vector') {
    // Subfusiles centrados y pegados al pecho con ángulo más frontal (+0.58) para que el brazo izquierdo se doble por fuera sin meterse al torso!
    return {
      idle: { pos: [-0.08, idleY + 0.01, 0.205], rot: [0.20, +0.58, -0.05], isSmg: true },
      aim:  { pos: [-0.145, aimY, aimZ],         rot: [0.00,  0.02,  0.00], isSmg: true },
      pivot: [-0.145, pocketY, armpitZ],
      idleBladeY: -0.10, aimBladeY: -0.42, aimLeanX: 0.10,
      neckAim: [0.13, 0.22, 0.15], headAim: [0.03, 0.16, 0.05]
    };
  }
  if (spec.scopeType) {
    return {
      idle: { pos: [-0.12, idleY, idleZ], rot: [0.22, +0.96, -0.06] },
      aim:  { pos: [-0.155, aimY, aimZ],  rot: [0.00,  0.02,  0.00] },
      pivot: [-0.155, pocketY, armpitZ],
      idleBladeY: -0.12, aimBladeY: -0.50, aimLeanX: 0.11,
      neckAim: [0.16, 0.28, 0.19], headAim: [0.04, 0.20, 0.06]
    };
  }
  return {
    idle: { pos: [-0.11, idleY, idleZ], rot: [0.22, +0.94, -0.06] },
    aim:  { pos: [-0.155, aimY, aimZ],  rot: [0.00,  0.02,  0.00] },
    pivot: [-0.155, pocketY, armpitZ],
    idleBladeY: -0.12, aimBladeY: -0.48, aimLeanX: 0.11,
    neckAim: [0.14, 0.26, 0.17], headAim: [0.03, 0.20, 0.05]
  };
}

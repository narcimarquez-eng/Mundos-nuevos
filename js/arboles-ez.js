// Generador procedural de árboles realistas basado en el algoritmo de @dgreenheck/ez-tree (MIT, Daniel Greenheck).
// Combina texturas fotográficas PBR 1K reales (corteza diffuse/normal/roughness/ao y hojas reales CC0 en assets/arboles/)
// con texturas botánicas procedurales de floración (cerezos sakura y almendros en flor), doble LOD y variantes aleatorias
// de ramificación para que los árboles y bosques no se vean repetitivos.
import * as THREE from 'three';

const DEG = Math.PI / 180;
const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r;

// Número de arquetipos de ramificación distintos por especie EZ-Tree en bosques e instancias
export const VARIANTES_EZ = 4;

// PRNG determinista compatible con ez-tree
class EzRNG {
  constructor(seed) {
    this.m_w = (123456789 + (seed | 0)) & 0xffffffff;
    this.m_z = (987654321 - (seed | 0)) & 0xffffffff;
  }
  random(max = 1, min = 0) {
    this.m_z = (36969 * (this.m_z & 65535) + (this.m_z >> 16)) & 0xffffffff;
    this.m_w = (18000 * (this.m_w & 65535) + (this.m_w >> 16)) & 0xffffffff;
    const r = (((this.m_z << 16) + (this.m_w & 65535)) >>> 0) / 4294967296;
    return (max - min) * r + min;
  }
}

// Presets botánicos EZ-Tree (8 especies realistas: 2 en flor + 6 con texturas fotográficas PBR 1K reales)
export const PRESETS_EZ_TREE = {
  cerezo: {
    id: 'cerezo',
    nombre: 'Cerezo en flor (Sakura)',
    alto: 11.5,
    seed: 42819,
    type: 'deciduous',
    tinteRango: ['#ffdbe8', '#ffffff', '#ffeaf2'],
    bark: {
      tipo: 'cerezo',
      pbrNormal: 'birch', // micro-relieve real sobre la corteza satinada de cerezo
      tint: 0xffffff,
      roughness: 0.78,
      textureScale: { x: 1.5, y: 4.5 }
    },
    branch: {
      levels: 3,
      angle: { 1: 48, 2: 52, 3: 46 },
      children: { 0: 7, 1: 5, 2: 4 },
      force: { direction: { x: 0, y: -1, z: 0 }, strength: 0.036 },
      gnarliness: { 0: 0.06, 1: 0.15, 2: 0.19, 3: 0.12 },
      length: { 0: 15.0, 1: 11.5, 2: 7.4, 3: 4.2 },
      radius: { 0: 1.25, 1: 0.62, 2: 0.58, 3: 0.56 },
      sections: { 0: 10, 1: 7, 2: 5, 3: 3 },
      segments: { 0: 9, 1: 6, 2: 4, 3: 3 },
      start: { 1: 0.38, 2: 0.28, 3: 0.16 },
      taper: { 0: 0.68, 1: 0.66, 2: 0.72, 3: 0.85 },
      twist: { 0: 0.06, 1: -0.05, 2: 0.04, 3: 0 },
      flare: 1.55
    },
    leaves: {
      tipo: 'cerezo',
      billboard: 'double',
      angle: 50,
      count: 20,
      subCount: 6,
      start: 0.08,
      size: 3.15,
      sizeVariance: 0.42,
      tint: 0xffffff,
      alphaTest: 0.42
    }
  },
  almendro: {
    id: 'almendro',
    nombre: 'Almendro en flor',
    alto: 9.6,
    seed: 71345,
    type: 'deciduous',
    tinteRango: ['#fff2f5', '#ffffff', '#fae4ec'],
    bark: {
      pbr: 'willow',
      tipo: 'almendro',
      tint: 0xc2b2a4,
      roughness: 0.92,
      textureScale: { x: 1.6, y: 4.8 }
    },
    branch: {
      levels: 3,
      angle: { 1: 56, 2: 58, 3: 48 },
      children: { 0: 6, 1: 5, 2: 4 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.016 },
      gnarliness: { 0: 0.11, 1: 0.24, 2: 0.28, 3: 0.16 },
      length: { 0: 12.6, 1: 10.6, 2: 6.8, 3: 3.9 },
      radius: { 0: 1.32, 1: 0.60, 2: 0.56, 3: 0.55 },
      sections: { 0: 9, 1: 7, 2: 5, 3: 3 },
      segments: { 0: 9, 1: 6, 2: 4, 3: 3 },
      start: { 1: 0.30, 2: 0.24, 3: 0.15 },
      taper: { 0: 0.62, 1: 0.68, 2: 0.72, 3: 0.85 },
      twist: { 0: -0.10, 1: 0.08, 2: -0.04, 3: 0 },
      flare: 1.68
    },
    leaves: {
      tipo: 'almendro',
      billboard: 'double',
      angle: 54,
      count: 19,
      subCount: 5,
      start: 0.10,
      size: 2.75,
      sizeVariance: 0.44,
      tint: 0xffffff,
      alphaTest: 0.42
    }
  },
  roble_real: {
    id: 'roble_real',
    nombre: 'Roble monumental',
    alto: 16.5,
    seed: 35729,
    type: 'deciduous',
    tinteRango: ['#d8e8b8', '#eef6dc', '#c6dc9c'],
    bark: {
      pbr: 'oak',
      tint: 0xefe3d5,
      roughness: 0.92,
      textureScale: { x: 1.4, y: 5.5 }
    },
    branch: {
      levels: 3,
      angle: { 1: 52, 2: 56, 3: 44 },
      children: { 0: 7, 1: 5, 2: 4 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.012 },
      gnarliness: { 0: 0.06, 1: 0.18, 2: 0.22, 3: 0.14 },
      length: { 0: 17.5, 1: 12.8, 2: 8.6, 3: 4.8 },
      radius: { 0: 1.65, 1: 0.65, 2: 0.60, 3: 0.56 },
      sections: { 0: 10, 1: 7, 2: 5, 3: 3 },
      segments: { 0: 10, 1: 6, 2: 4, 3: 3 },
      start: { 1: 0.36, 2: 0.24, 3: 0.14 },
      taper: { 0: 0.66, 1: 0.64, 2: 0.70, 3: 0.84 },
      twist: { 0: -0.08, 1: 0.07, 2: 0, 3: 0 },
      flare: 1.72
    },
    leaves: {
      archivo: 'assets/arboles/leaves/oak_color.png',
      billboard: 'double',
      angle: 46,
      count: 20,
      subCount: 6,
      start: 0.12,
      size: 3.1,
      sizeVariance: 0.45,
      tint: 0xdce8c2,
      alphaTest: 0.45
    }
  },
  abedul_real: {
    id: 'abedul_real',
    nombre: 'Abedul blanco',
    alto: 15.2,
    seed: 19403,
    type: 'deciduous',
    tinteRango: ['#e3f2bc', '#f8f4c8', '#d2e8a4'],
    bark: {
      pbr: 'birch',
      tint: 0xffffff,
      roughness: 0.80,
      textureScale: { x: 1.2, y: 5.0 }
    },
    branch: {
      levels: 3,
      angle: { 1: 38, 2: 44, 3: 42 },
      children: { 0: 8, 1: 5, 2: 3 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.024 },
      gnarliness: { 0: 0.05, 1: 0.12, 2: 0.16, 3: 0.10 },
      length: { 0: 21.0, 1: 9.2, 2: 5.8, 3: 3.4 },
      radius: { 0: 0.92, 1: 0.50, 2: 0.52, 3: 0.50 },
      sections: { 0: 12, 1: 6, 2: 4, 3: 3 },
      segments: { 0: 8, 1: 5, 2: 4, 3: 3 },
      start: { 1: 0.34, 2: 0.25, 3: 0.16 },
      taper: { 0: 0.72, 1: 0.68, 2: 0.74, 3: 0.86 },
      twist: { 0: 0.04, 1: -0.04, 2: 0, 3: 0 },
      flare: 1.38
    },
    leaves: {
      archivo: 'assets/arboles/leaves/aspen_color.png',
      billboard: 'double',
      angle: 48,
      count: 19,
      subCount: 5,
      start: 0.08,
      size: 2.85,
      sizeVariance: 0.45,
      tint: 0xe6f2be,
      alphaTest: 0.44
    }
  },
  sauce_lloron: {
    id: 'sauce_lloron',
    nombre: 'Sauce llorón',
    alto: 13.8,
    seed: 61827,
    type: 'deciduous',
    tinteRango: ['#c9e49e', '#dcefb8', '#b8d88a'],
    bark: {
      pbr: 'willow',
      tint: 0xd8cec2,
      roughness: 0.90,
      textureScale: { x: 1.5, y: 5.5 }
    },
    branch: {
      levels: 3,
      angle: { 1: 46, 2: 56, 3: 64 },
      children: { 0: 8, 1: 5, 2: 4 },
      force: { direction: { x: 0, y: -1, z: 0 }, strength: 0.092 },
      gnarliness: { 0: 0.08, 1: 0.16, 2: 0.18, 3: 0.12 },
      length: { 0: 14.2, 1: 12.2, 2: 9.8, 3: 7.4 },
      radius: { 0: 1.48, 1: 0.56, 2: 0.48, 3: 0.44 },
      sections: { 0: 10, 1: 8, 2: 7, 3: 6 },
      segments: { 0: 9, 1: 6, 2: 4, 3: 3 },
      start: { 1: 0.40, 2: 0.30, 3: 0.18 },
      taper: { 0: 0.65, 1: 0.68, 2: 0.72, 3: 0.88 },
      twist: { 0: 0.06, 1: -0.05, 2: 0.04, 3: 0 },
      flare: 1.75
    },
    leaves: {
      archivo: 'assets/arboles/leaves/ash_color.png',
      billboard: 'double',
      angle: 68,
      count: 24,
      subCount: 8,
      start: 0.05,
      size: 3.35,
      sizeVariance: 0.42,
      tint: 0xd4e8aa,
      alphaTest: 0.42
    }
  },
  arce_rojo: {
    id: 'arce_rojo',
    nombre: 'Arce rojo (Otoño)',
    alto: 11.4,
    seed: 54911,
    type: 'deciduous',
    tinteRango: ['#f2623a', '#ff8e42', '#d83828'],
    bark: {
      pbr: 'oak',
      tint: 0x9b8378,
      roughness: 0.86,
      textureScale: { x: 1.4, y: 4.8 }
    },
    branch: {
      levels: 3,
      angle: { 1: 50, 2: 54, 3: 45 },
      children: { 0: 7, 1: 5, 2: 4 },
      force: { direction: { x: 0, y: -1, z: 0 }, strength: 0.018 },
      gnarliness: { 0: 0.07, 1: 0.17, 2: 0.21, 3: 0.13 },
      length: { 0: 14.0, 1: 11.0, 2: 7.4, 3: 4.3 },
      radius: { 0: 1.22, 1: 0.60, 2: 0.56, 3: 0.54 },
      sections: { 0: 9, 1: 7, 2: 5, 3: 3 },
      segments: { 0: 9, 1: 6, 2: 4, 3: 3 },
      start: { 1: 0.34, 2: 0.26, 3: 0.15 },
      taper: { 0: 0.66, 1: 0.66, 2: 0.72, 3: 0.85 },
      twist: { 0: 0.08, 1: -0.06, 2: 0.03, 3: 0 },
      flare: 1.56
    },
    leaves: {
      archivo: 'assets/arboles/leaves/oak_color.png',
      billboard: 'double',
      angle: 48,
      count: 21,
      subCount: 6,
      start: 0.10,
      size: 2.95,
      sizeVariance: 0.44,
      tint: 0xf46036,
      alphaTest: 0.44
    }
  },
  olivo: {
    id: 'olivo',
    nombre: 'Olivo centenario',
    alto: 7.8,
    seed: 83217,
    type: 'deciduous',
    tinteRango: ['#a9ba96', '#bfcead', '#93a582'],
    bark: {
      pbr: 'willow',
      tint: 0xb9b2a7,
      roughness: 0.94,
      textureScale: { x: 2.0, y: 4.2 }
    },
    branch: {
      levels: 3,
      angle: { 1: 62, 2: 60, 3: 52 },
      children: { 0: 6, 1: 5, 2: 4 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.010 },
      gnarliness: { 0: 0.16, 1: 0.30, 2: 0.32, 3: 0.18 },
      length: { 0: 9.4, 1: 8.6, 2: 5.8, 3: 3.5 },
      radius: { 0: 1.65, 1: 0.62, 2: 0.56, 3: 0.54 },
      sections: { 0: 9, 1: 7, 2: 5, 3: 3 },
      segments: { 0: 10, 1: 6, 2: 4, 3: 3 },
      start: { 1: 0.32, 2: 0.24, 3: 0.14 },
      taper: { 0: 0.56, 1: 0.64, 2: 0.72, 3: 0.85 },
      twist: { 0: 0.18, 1: -0.12, 2: 0.08, 3: 0 },
      flare: 1.88
    },
    leaves: {
      archivo: 'assets/arboles/leaves/ash_color.png',
      billboard: 'double',
      angle: 56,
      count: 20,
      subCount: 6,
      start: 0.10,
      size: 2.55,
      sizeVariance: 0.42,
      tint: 0xaab998,
      alphaTest: 0.44
    }
  },
  cipres: {
    id: 'cipres',
    nombre: 'Ciprés mediterráneo',
    alto: 15.8,
    seed: 27461,
    type: 'evergreen',
    tinteRango: ['#5f8a58', '#709c66', '#4e774a'],
    bark: {
      pbr: 'pine',
      tint: 0xb8a392,
      roughness: 0.90,
      textureScale: { x: 1.4, y: 6.5 }
    },
    branch: {
      levels: 2,
      angle: { 1: 24, 2: 34, 3: 36 },
      children: { 0: 24, 1: 4, 2: 2 },
      force: { direction: { x: 0, y: 1, z: 0 }, strength: 0.055 },
      gnarliness: { 0: 0.02, 1: 0.06, 2: 0.08, 3: 0.05 },
      length: { 0: 26.0, 1: 5.4, 2: 2.8, 3: 1.6 },
      radius: { 0: 0.78, 1: 0.42, 2: 0.45, 3: 0.45 },
      sections: { 0: 14, 1: 5, 2: 3, 3: 2 },
      segments: { 0: 8, 1: 4, 2: 3, 3: 3 },
      start: { 1: 0.14, 2: 0.20, 3: 0.20 },
      taper: { 0: 0.92, 1: 0.78, 2: 0.85, 3: 0.90 },
      twist: { 0: 0.03, 1: 0, 2: 0, 3: 0 },
      flare: 1.42
    },
    leaves: {
      archivo: 'assets/arboles/leaves/pine_color.png',
      billboard: 'double',
      angle: 32,
      count: 14,
      subCount: 4,
      start: 0.08,
      size: 2.95,
      sizeVariance: 0.35,
      tint: 0x628b5a,
      alphaTest: 0.42
    }
  }
};

function crearCanvas(w, h) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  return null;
}

// --- Carga asíncrona y caché de texturas fotográficas PBR 1K reales (assets/arboles/) ---
const texLoader = new THREE.TextureLoader();
const CACHE_PBR_CORTEZA = new Map();
const CACHE_REAL_HOJAS = new Map();

function cargarTexAsync(url, srgb) {
  return texLoader.loadAsync(rutaMundos(url)).then(tex => {
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }).catch(() => null);
}

async function cargarCortezaPBR(nombre) {
  if (CACHE_PBR_CORTEZA.has(nombre)) return CACHE_PBR_CORTEZA.get(nombre);
  const prom = (async () => {
    const base = `assets/arboles/bark/${nombre}_`;
    const [map, normalMap, roughnessMap, aoMap] = await Promise.all([
      cargarTexAsync(base + 'color_1k.jpg', true),
      cargarTexAsync(base + 'normal_1k.jpg', false),
      cargarTexAsync(base + 'roughness_1k.jpg', false),
      cargarTexAsync(base + 'ao_1k.jpg', false)
    ]);
    return { map, normalMap, roughnessMap, aoMap };
  })();
  CACHE_PBR_CORTEZA.set(nombre, prom);
  return prom;
}

async function cargarHojasReales(archivo) {
  if (CACHE_REAL_HOJAS.has(archivo)) return CACHE_REAL_HOJAS.get(archivo);
  const prom = texLoader.loadAsync(rutaMundos(archivo)).then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }).catch(() => null);
  CACHE_REAL_HOJAS.set(archivo, prom);
  return prom;
}

// --- Texturas procedurales de corteza (para cerezo con lenticelas horizontales y respaldo offline) ---
const CACHE_CORTEZA = new Map();
function texturasCortezaProcedural(tipo) {
  if (CACHE_CORTEZA.has(tipo)) return CACHE_CORTEZA.get(tipo);
  const S = 512;
  const cCol = crearCanvas(S, S);
  const cBump = crearCanvas(S, S);
  if (!cCol || !cBump) return { map: null, bumpMap: null };

  const ctx = cCol.getContext('2d');
  const btx = cBump.getContext('2d');
  const rng = new EzRNG(tipo === 'cerezo' ? 1107 : 2209);

  if (tipo === 'cerezo') {
    const g = ctx.createLinearGradient(0, 0, S, 0);
    g.addColorStop(0, '#3a241f');
    g.addColorStop(0.35, '#4b2f27');
    g.addColorStop(0.7, '#3d2621');
    g.addColorStop(1, '#3a241f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    btx.fillStyle = '#808080';
    btx.fillRect(0, 0, S, S);

    for (let i = 0; i < 65; i++) {
      const y = rng.random(S, 0), h = rng.random(18, 4);
      ctx.fillStyle = rng.random() > 0.5 ? 'rgba(84, 52, 43, 0.28)' : 'rgba(34, 18, 16, 0.25)';
      ctx.fillRect(0, y, S, h);
    }
    for (let i = 0; i < 80; i++) {
      const x = rng.random(S, 0), w = rng.random(3.2, 1.0);
      ctx.fillStyle = 'rgba(22, 12, 10, 0.34)';
      ctx.fillRect(x, 0, w, S);
      btx.fillStyle = 'rgba(40, 40, 40, 0.45)';
      btx.fillRect(x, 0, w, S);
    }
    for (let i = 0; i < 360; i++) {
      const x = rng.random(S, 0), y = rng.random(S, 0), len = rng.random(46, 12), hh = rng.random(3.2, 1.1);
      ctx.fillStyle = rng.random() > 0.35 ? 'rgba(155, 114, 96, 0.52)' : 'rgba(188, 146, 126, 0.42)';
      ctx.fillRect(x, y, len, hh);
      if (x + len > S) ctx.fillRect(x - S, y, len, hh);
      ctx.fillStyle = 'rgba(26, 14, 12, 0.45)';
      ctx.fillRect(x, y + hh, len, 1);
      btx.fillStyle = 'rgba(210, 210, 210, 0.65)';
      btx.fillRect(x, y, len, hh);
    }
  } else {
    const g = ctx.createLinearGradient(0, 0, S, 0);
    g.addColorStop(0, '#4f453d');
    g.addColorStop(0.5, '#62564c');
    g.addColorStop(1, '#4f453d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    btx.fillStyle = '#888888';
    btx.fillRect(0, 0, S, S);

    for (let i = 0; i < 160; i++) {
      let x = rng.random(S, 0);
      const ancho = rng.random(7, 2.2), claro = rng.random() > 0.48;
      ctx.strokeStyle = claro ? 'rgba(118, 106, 94, 0.40)' : 'rgba(34, 27, 22, 0.56)';
      btx.strokeStyle = claro ? 'rgba(220, 220, 220, 0.55)' : 'rgba(25, 25, 25, 0.72)';
      ctx.lineWidth = btx.lineWidth = ancho;
      ctx.beginPath(); btx.beginPath();
      ctx.moveTo(x, 0); btx.moveTo(x, 0);
      for (let y = 32; y <= S; y += 32) {
        x = (x + rng.random(7, -7) + S) % S;
        ctx.lineTo(x, y); btx.lineTo(x, y);
      }
      ctx.stroke(); btx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  const res = { map, bumpMap };
  CACHE_CORTEZA.set(tipo, res);
  return res;
}

// Dibuja una flor de 5 pétalos realista (sakura escotada o almendro ovalado)
function dibujarFlor5Petalos(ctx, cx, cy, radio, rot, pal, esCerezo) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  ctx.fillStyle = pal.sombra;
  ctx.beginPath();
  ctx.arc(radio * 0.08, radio * 0.1, radio * 0.92, 0, Math.PI * 2);
  ctx.fill();

  for (let p = 0; p < 5; p++) {
    ctx.save();
    ctx.rotate((p / 5) * Math.PI * 2);
    const grad = ctx.createRadialGradient(0, radio * 0.12, radio * 0.06, 0, radio * 0.55, radio * 0.95);
    grad.addColorStop(0, pal.centro);
    grad.addColorStop(0.45, pal.medio);
    grad.addColorStop(1, pal.borde);
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    if (esCerezo) {
      ctx.bezierCurveTo(-radio * 0.44, radio * 0.24, -radio * 0.48, radio * 0.86, -radio * 0.11, radio * 0.96);
      ctx.lineTo(0, radio * 0.80);
      ctx.lineTo(radio * 0.11, radio * 0.96);
      ctx.bezierCurveTo(radio * 0.48, radio * 0.86, radio * 0.44, radio * 0.24, 0, 0);
    } else {
      ctx.bezierCurveTo(-radio * 0.46, radio * 0.26, -radio * 0.42, radio * 0.92, 0, radio * 0.98);
      ctx.bezierCurveTo(radio * 0.42, radio * 0.92, radio * 0.46, radio * 0.26, 0, 0);
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = pal.perfil;
    ctx.lineWidth = Math.max(0.8, radio * 0.045);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = pal.corazon;
  ctx.beginPath();
  ctx.arc(0, 0, radio * 0.22, 0, Math.PI * 2);
  ctx.fill();

  for (let s = 0; s < 9; s++) {
    const a = (s / 9) * Math.PI * 2 + 0.2;
    const lr = radio * (0.30 + (s % 2) * 0.09);
    ctx.strokeStyle = pal.filamento;
    ctx.lineWidth = Math.max(0.7, radio * 0.035);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * lr, Math.sin(a) * lr);
    ctx.stroke();
    ctx.fillStyle = pal.estambre;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * lr, Math.sin(a) * lr, Math.max(1.3, radio * 0.068), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const CACHE_HOJAS_PROC = new Map();
function texturaFloresProcedural(tipo) {
  if (CACHE_HOJAS_PROC.has(tipo)) return CACHE_HOJAS_PROC.get(tipo);
  const S = 512;
  const c = crearCanvas(S, S);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);

  const esCerezo = tipo === 'cerezo';
  const rng = new EzRNG(esCerezo ? 8821 : 5519);

  ctx.lineCap = 'round';
  const dibujarRama = (x0, y0, x1, y1, grosor) => {
    ctx.strokeStyle = esCerezo ? '#4a2b24' : '#574a40';
    ctx.lineWidth = grosor;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 + rng.random(18, -18), (y0 + y1) * 0.5 + rng.random(14, -14), x1, y1);
    ctx.stroke();
  };
  dibujarRama(S * 0.5, S * 0.96, S * 0.5, S * 0.22, 6.5);
  dibujarRama(S * 0.5, S * 0.78, S * 0.20, S * 0.44, 4.2);
  dibujarRama(S * 0.5, S * 0.74, S * 0.80, S * 0.42, 4.2);
  dibujarRama(S * 0.5, S * 0.50, S * 0.26, S * 0.20, 3.2);
  dibujarRama(S * 0.5, S * 0.48, S * 0.74, S * 0.18, 3.2);

  for (let i = 0; i < (esCerezo ? 12 : 10); i++) {
    const ang = rng.random(Math.PI * 2, 0), dist = rng.random(S * 0.34, S * 0.08);
    const hx = S * 0.5 + Math.cos(ang) * dist, hy = S * 0.48 + Math.sin(ang) * dist * 0.88;
    const largo = rng.random(30, 16);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(rng.random(Math.PI * 2, 0));
    ctx.fillStyle = esCerezo ? '#768f4c' : '#859c66';
    ctx.beginPath(); ctx.ellipse(largo * 0.5, 0, largo * 0.55, largo * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  const paletas = esCerezo ? [
    { sombra: 'rgba(180,82,118,0.22)', centro: '#e47ba4', medio: '#f8b7cf', borde: '#ffe6f0', perfil: 'rgba(220,130,165,0.35)', corazon: '#cc4f7d', filamento: '#ffe9b8', estambre: '#ffd562' },
    { sombra: 'rgba(175,78,112,0.20)', centro: '#eb8fb3', medio: '#fcc9dc', borde: '#fff0f6', perfil: 'rgba(225,145,175,0.32)', corazon: '#d45c89', filamento: '#fff0c8', estambre: '#ffdc70' },
    { sombra: 'rgba(165,70,104,0.22)', centro: '#dc6b96', medio: '#f4a2c0', borde: '#ffdbe9', perfil: 'rgba(210,115,150,0.36)', corazon: '#b83f6c', filamento: '#ffe3a8', estambre: '#f6c84f' }
  ] : [
    { sombra: 'rgba(170,130,145,0.18)', centro: '#f3bfd0', medio: '#fdf1f4', borde: '#ffffff', perfil: 'rgba(224,185,198,0.38)', corazon: '#c95c7c', filamento: '#ffe4c4', estambre: '#f2b844' },
    { sombra: 'rgba(165,126,140,0.18)', centro: '#f8d2df', medio: '#fff8fa', borde: '#ffffff', perfil: 'rgba(230,196,208,0.34)', corazon: '#d46b89', filamento: '#ffebd0', estambre: '#f7c552' },
    { sombra: 'rgba(155,118,132,0.16)', centro: '#eeb2c7', medio: '#fae6ed', borde: '#fffbfd', perfil: 'rgba(218,175,190,0.36)', corazon: '#bd4f70', filamento: '#ffe0b8', estambre: '#eab03b' }
  ];

  const flores = [];
  const total = esCerezo ? 44 : 40;
  for (let i = 0; i < total; i++) {
    const ang = rng.random(Math.PI * 2, 0), radDist = Math.pow(rng.random(), 0.62) * S * 0.39;
    const fx = S * 0.5 + Math.cos(ang) * radDist, fy = S * 0.47 + Math.sin(ang) * radDist * 0.88;
    const radio = (esCerezo ? rng.random(44, 24) : rng.random(40, 22)) * (1.06 - (radDist / (S * 0.42)) * 0.25);
    flores.push({ fx, fy, radio, rot: rng.random(Math.PI * 2, 0), pal: paletas[Math.floor(rng.random(paletas.length, 0))], capa: i / total });
  }
  flores.sort((a, b) => a.capa - b.capa);
  for (const f of flores) dibujarFlor5Petalos(ctx, f.fx, f.fy, f.radio, f.rot, f.pal, esCerezo);

  for (let i = 0; i < 14; i++) {
    const a = rng.random(Math.PI * 2, 0), d = rng.random(S * 0.41, S * 0.24);
    ctx.fillStyle = esCerezo ? '#e989ae' : '#f4c5d6';
    ctx.beginPath(); ctx.ellipse(S * 0.5 + Math.cos(a) * d, S * 0.47 + Math.sin(a) * d * 0.88, 8.5, 5.5, a, 0, Math.PI * 2); ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  CACHE_HOJAS_PROC.set(tipo, tex);
  return tex;
}

// --- Aleatoriedad orgánica por variante / semilla para evitar árboles clónicos ---
function prepararOpciones(base, variante, escalaDetalle, seedOverride) {
  const o = JSON.parse(JSON.stringify(base));
  const v = Math.max(0, variante | 0);
  const baseSeed = typeof seedOverride === 'number' && seedOverride > 0 ? seedOverride : (o.seed + v * 7919);
  o.seed = baseSeed;

  // Perturbación orgánica determinista para cada arquetipo (v > 0 o semilla explícita)
  if (v > 0 || (typeof seedOverride === 'number' && seedOverride > 0)) {
    const r = new EzRNG(baseSeed ^ 0x5bd1e995);
    for (let lv = 1; lv <= o.branch.levels; lv++) {
      o.branch.angle[lv] = Math.max(16, Math.min(82, o.branch.angle[lv] * r.random(1.13, 0.87)));
      o.branch.length[lv] *= r.random(1.14, 0.86);
    }
    o.branch.length[0] *= r.random(1.10, 0.90);
    for (let lv = 0; lv <= o.branch.levels; lv++) {
      o.branch.gnarliness[lv] = Math.max(0.01, o.branch.gnarliness[lv] * r.random(1.28, 0.78));
      o.branch.twist[lv] = (o.branch.twist[lv] || 0) + r.random(0.07, -0.07);
    }
    if (o.type !== 'evergreen') {
      o.branch.children[0] = Math.max(4, Math.min(9, o.branch.children[0] + Math.round(r.random(1.2, -1.2))));
      if (o.branch.children[1] != null) {
        o.branch.children[1] = Math.max(3, Math.min(6, o.branch.children[1] + Math.round(r.random(0.8, -0.8))));
      }
    }
    o.branch.force.strength *= r.random(1.20, 0.82);
    o.leaves.size *= r.random(1.10, 0.90);
  }

  if (escalaDetalle < 1) {
    for (let lv = 0; lv <= 3; lv++) {
      if (o.branch.sections[lv] != null) o.branch.sections[lv] = Math.max(2, Math.round(o.branch.sections[lv] * escalaDetalle));
      if (o.branch.segments[lv] != null) o.branch.segments[lv] = Math.max(3, Math.round(o.branch.segments[lv] * escalaDetalle));
    }
    o.leaves.count = Math.max(7, Math.round(o.leaves.count * 0.56));
    o.leaves.subCount = Math.max(2, Math.round((o.leaves.subCount || 4) * 0.52));
    o.leaves.size *= 1.18;
  }
  return o;
}

// --- Motor de geometría EZ-Tree (caducifolio y perennifolio/conífera) ---
function construirGeometriaEz(opts) {
  const rng = new EzRNG(opts.seed || 12345);
  const branches = { verts: [], normals: [], indices: [], uvs: [] };
  const leaves = { verts: [], normals: [], indices: [], uvs: [] };
  const cola = [];
  const esEvergreen = opts.type === 'evergreen';

  const vTmp = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const forceDir = new THREE.Vector3(
    opts.branch.force.direction.x,
    opts.branch.force.direction.y,
    opts.branch.force.direction.z
  ).normalize();
  const qForce = new THREE.Quaternion().setFromUnitVectors(up, forceDir);

  function emitirHoja(origin, orientation, factorTam = 1) {
    if (origin.y < 0.35) return;
    let baseIdx = leaves.verts.length / 3;
    const leafSize = opts.leaves.size * factorTam * (1 + rng.random(opts.leaves.sizeVariance, -opts.leaves.sizeVariance));
    const W = leafSize, L = leafSize;
    const crearPlano = (rotY) => {
      const eRot = new THREE.Euler(0, rotY, 0);
      const pts = [
        new THREE.Vector3(-W / 2, L, 0),
        new THREE.Vector3(-W / 2, 0, 0),
        new THREE.Vector3(W / 2, 0, 0),
        new THREE.Vector3(W / 2, L, 0)
      ];
      for (let k = 0; k < 4; k++) {
        pts[k].applyEuler(eRot).applyEuler(orientation).add(origin);
        if (pts[k].y < 0.12) pts[k].y = 0.12;
        leaves.verts.push(pts[k].x, pts[k].y, pts[k].z);
      }
      const n = new THREE.Vector3(0, 0, 1).applyEuler(eRot).applyEuler(orientation).normalize();
      for (let k = 0; k < 4; k++) leaves.normals.push(n.x, n.y, n.z);
      leaves.uvs.push(0, 1, 0, 0, 1, 0, 1, 1);
      leaves.indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
      baseIdx += 4;
    };
    crearPlano(0);
    if (opts.leaves.billboard === 'double') crearPlano(Math.PI / 2);
  }

  function poblarHojasEnRama(sections, count, startMin, factorTam = 1) {
    const radialOffset = rng.random();
    const nSec = sections.length - 1;
    if (nSec <= 0) return;
    for (let i = 0; i < count; i++) {
      const leafStart = rng.random(1.0, startMin);
      const idx = Math.min(nSec - 1, Math.floor(leafStart * nSec));
      const secA = sections[idx];
      const secB = sections[Math.min(nSec, idx + 1)];
      const alpha = (leafStart - idx / nSec) * nSec;
      const origin = new THREE.Vector3().lerpVectors(secA.origin, secB.origin, alpha);
      const qA = new THREE.Quaternion().setFromEuler(secA.orientation);
      const qB = new THREE.Quaternion().setFromEuler(secB.orientation);
      const parentEuler = new THREE.Euler().setFromQuaternion(qA.slerp(qB, alpha));
      const radialAngle = 2.0 * Math.PI * (radialOffset + i / count);
      const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), opts.leaves.angle * DEG);
      const q2 = new THREE.Quaternion().setFromAxisAngle(up, radialAngle);
      const q3 = new THREE.Quaternion().setFromEuler(parentEuler);
      const orient = new THREE.Euler().setFromQuaternion(q3.multiply(q2.multiply(q1)));
      emitirHoja(origin, orient, factorTam);
    }
  }

  function generarRama(b) {
    const indexOffset = branches.verts.length / 3;
    const orient = b.orientation.clone();
    const origin = b.origin.clone();
    const secLen = b.length / b.sectionCount;
    const sections = [];
    const texU = (opts.bark.textureScale && opts.bark.textureScale.x) || 1;
    const texV = (opts.bark.textureScale && opts.bark.textureScale.y) || 4;
    const flare = (b.level === 0 && opts.branch.flare) ? opts.branch.flare : 1;
    const conRaiz = b.level === 0;
    const minRamaY = opts.id === 'sauce_lloron' ? 0.65 : 1.35;

    // Faldón de raíces subterráneo (y = -1.8 -> 0) para que el tronco nunca flote en laderas ni con inclinación
    if (conRaiz) {
      const rRaiz = b.radius * flare * 1.24;
      let firstR = null;
      for (let j = 0; j < b.segmentCount; j++) {
        const angle = (2.0 * Math.PI * j) / b.segmentCount;
        const rib = 1 + Math.sin(angle * 5) * 0.12;
        const vx = Math.cos(angle) * rRaiz * rib;
        const vz = Math.sin(angle) * rRaiz * rib;
        const vert = new THREE.Vector3(vx, -1.8, vz).add(origin);
        const norm = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize();
        const u = (j / b.segmentCount) * texU;
        const v = -0.15 * texV * (b.length / 12);
        branches.verts.push(vert.x, vert.y, vert.z);
        branches.normals.push(norm.x, norm.y, norm.z);
        branches.uvs.push(u, v);
        if (j === 0) firstR = { vert, norm, v };
      }
      branches.verts.push(firstR.vert.x, firstR.vert.y, firstR.vert.z);
      branches.normals.push(firstR.norm.x, firstR.norm.y, firstR.norm.z);
      branches.uvs.push(texU, firstR.v);
    }

    for (let i = 0; i <= b.sectionCount; i++) {
      const t = i / b.sectionCount;
      let r = b.radius;
      if (i === b.sectionCount && b.level === opts.branch.levels) {
        r = 0.012;
      } else if (esEvergreen) {
        r *= Math.max(0.02, 1 - t * (opts.branch.taper[b.level] || 0.92));
      } else {
        r *= 1 - opts.branch.taper[b.level] * t;
      }
      if (b.level === 0 && t < 0.25) {
        const f = 1 - t / 0.25;
        r *= 1 + (flare - 1) * f * f;
      }

      let first = null;
      for (let j = 0; j < b.segmentCount; j++) {
        const angle = (2.0 * Math.PI * j) / b.segmentCount;
        const rib = (b.level === 0 && t < 0.22) ? (1 + Math.sin(angle * 5) * 0.08 * (1 - t / 0.22)) : 1;
        const vx = Math.cos(angle) * r * rib;
        const vz = Math.sin(angle) * r * rib;
        const vert = new THREE.Vector3(vx, 0, vz).applyEuler(orient).add(origin);
        const norm = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).applyEuler(orient).normalize();
        const u = (j / b.segmentCount) * texU;
        const v = t * texV * (b.length / 12);
        branches.verts.push(vert.x, vert.y, vert.z);
        branches.normals.push(norm.x, norm.y, norm.z);
        branches.uvs.push(u, v);
        if (j === 0) first = { vert, norm, v };
      }
      branches.verts.push(first.vert.x, first.vert.y, first.vert.z);
      branches.normals.push(first.norm.x, first.norm.y, first.norm.z);
      branches.uvs.push(texU, first.v);

      sections.push({ origin: origin.clone(), orientation: orient.clone(), radius: r });
      vTmp.set(0, secLen, 0).applyEuler(orient);
      origin.add(vTmp);
      if (b.level > 0 && origin.y < minRamaY) origin.y = minRamaY;

      const g = Math.max(1, 1 / Math.sqrt(Math.max(0.05, r))) * opts.branch.gnarliness[b.level];
      orient.x += rng.random(g, -g);
      orient.z += rng.random(g, -g);

      const qSec = new THREE.Quaternion().setFromEuler(orient);
      const qTwist = new THREE.Quaternion().setFromAxisAngle(up, opts.branch.twist[b.level] || 0);
      qSec.multiply(qTwist);
      const fStrength = opts.branch.force.strength / Math.max(0.18, r);
      qSec.rotateTowards(qForce, Math.min(0.28, Math.abs(fStrength)));
      orient.setFromQuaternion(qSec);
    }

    const N = b.segmentCount + 1;
    const totalTramos = b.sectionCount + (conRaiz ? 1 : 0);
    for (let i = 0; i < totalTramos; i++) {
      for (let j = 0; j < b.segmentCount; j++) {
        const v1 = indexOffset + i * N + j;
        const v2 = v1 + 1;
        const v3 = v1 + N;
        const v4 = v2 + N;
        branches.indices.push(v1, v3, v2, v2, v3, v4);
      }
    }

    const lastSec = sections[sections.length - 1];
    if (!esEvergreen) {
      if (b.level < opts.branch.levels) {
        cola.push({
          origin: lastSec.origin,
          orientation: lastSec.orientation,
          length: opts.branch.length[b.level + 1] * 0.88,
          radius: lastSec.radius,
          level: b.level + 1,
          sectionCount: opts.branch.sections[b.level + 1],
          segmentCount: opts.branch.segments[b.level + 1]
        });
      } else {
        emitirHoja(lastSec.origin, lastSec.orientation, 1.05);
      }
    } else if (b.level === 0) {
      // Punta afilada con follaje en la cúspide de la conífera/ciprés
      emitirHoja(lastSec.origin, lastSec.orientation, 0.85);
    }

    if (b.level === opts.branch.levels) {
      poblarHojasEnRama(sections, opts.leaves.count, opts.leaves.start, 1.0);
    } else {
      if (b.level === opts.branch.levels - 1 && opts.leaves.subCount > 0) {
        poblarHojasEnRama(sections, opts.leaves.subCount, esEvergreen ? 0.20 : 0.52, esEvergreen ? 0.92 : 0.88);
      }
      const count = opts.branch.children[b.level] || 0;
      const lvl = b.level + 1;
      const radialOffset = rng.random();
      const nSec = sections.length - 1;
      for (let i = 0; i < count; i++) {
        const childStart = esEvergreen && b.level === 0
          ? opts.branch.start[lvl] + ((i + rng.random(0.65, 0.15)) / count) * (0.96 - opts.branch.start[lvl])
          : rng.random(1.0, opts.branch.start[lvl]);
        const idx = Math.min(nSec - 1, Math.floor(childStart * nSec));
        const secA = sections[idx];
        const secB = sections[Math.min(nSec, idx + 1)];
        const alpha = (childStart - idx / nSec) * nSec;
        const cOrigin = new THREE.Vector3().lerpVectors(secA.origin, secB.origin, alpha);
        const cRadius = opts.branch.radius[lvl] * ((1 - alpha) * secA.radius + alpha * secB.radius);
        const qA = new THREE.Quaternion().setFromEuler(secA.orientation);
        const qB = new THREE.Quaternion().setFromEuler(secB.orientation);
        const pEuler = new THREE.Euler().setFromQuaternion(qA.slerp(qB, alpha));
        const radialAngle = 2.0 * Math.PI * (radialOffset + i / count) + rng.random(0.32, -0.32);
        const degVar = opts.branch.angle[lvl] + rng.random(8, -8);
        const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), degVar * DEG);
        const q2 = new THREE.Quaternion().setFromAxisAngle(up, radialAngle);
        const q3 = new THREE.Quaternion().setFromEuler(pEuler);
        const cOrient = new THREE.Euler().setFromQuaternion(q3.multiply(q2.multiply(q1)));
        // Perfil columnar fusiforme para ciprés/evergreen: más estrecho arriba y abajo
        const perfilEver = esEvergreen && b.level === 0 ? (0.35 + 0.75 * Math.sin(Math.PI * Math.pow(childStart, 0.78))) : 1.0;
        const cLen = opts.branch.length[lvl] * perfilEver * rng.random(1.12, 0.86);
        cola.push({
          origin: cOrigin,
          orientation: cOrient,
          length: cLen,
          radius: Math.max(0.03, cRadius),
          level: lvl,
          sectionCount: opts.branch.sections[lvl],
          segmentCount: opts.branch.segments[lvl]
        });
      }
    }
  }

  cola.push({
    origin: new THREE.Vector3(0, 0, 0),
    orientation: new THREE.Euler(0, 0, 0),
    length: opts.branch.length[0],
    radius: opts.branch.radius[0],
    level: 0,
    sectionCount: opts.branch.sections[0],
    segmentCount: opts.branch.segments[0]
  });

  while (cola.length > 0) generarRama(cola.shift());

  const gTronco = new THREE.BufferGeometry();
  gTronco.setAttribute('position', new THREE.Float32BufferAttribute(branches.verts, 3));
  gTronco.setAttribute('normal', new THREE.Float32BufferAttribute(branches.normals, 3));
  gTronco.setAttribute('uv', new THREE.Float32BufferAttribute(branches.uvs, 2));
  gTronco.setAttribute('uv2', new THREE.Float32BufferAttribute(branches.uvs, 2));
  gTronco.setIndex(branches.indices);
  gTronco.computeVertexNormals();

  const gCopa = new THREE.BufferGeometry();
  gCopa.setAttribute('position', new THREE.Float32BufferAttribute(leaves.verts, 3));
  gCopa.setAttribute('normal', new THREE.Float32BufferAttribute(leaves.normals, 3));
  gCopa.setAttribute('uv', new THREE.Float32BufferAttribute(leaves.uvs, 2));
  gCopa.setIndex(leaves.indices);

  return { tronco: gTronco, copa: gCopa };
}

/**
 * Construye los materiales PBR (esperando las texturas reales de assets/arboles/ para garantizar impostores nítidos).
 */
async function construirMaterialesEzAsync(opts) {
  let matTronco;
  if (opts.bark.pbr) {
    const pbr = await cargarCortezaPBR(opts.bark.pbr);
    const proc = (!pbr || !pbr.map) ? texturasCortezaProcedural(opts.bark.tipo || 'almendro') : null;
    matTronco = new THREE.MeshStandardMaterial({
      color: opts.bark.tint || 0xffffff,
      map: (pbr && pbr.map) || (proc && proc.map) || null,
      normalMap: (pbr && pbr.normalMap) || null,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: (pbr && pbr.roughnessMap) || null,
      aoMap: (pbr && pbr.aoMap) || null,
      aoMapIntensity: 0.75,
      bumpMap: (!pbr || !pbr.normalMap) && proc ? proc.bumpMap : null,
      bumpScale: 0.14,
      roughness: opts.bark.roughness || 0.88,
      metalness: 0.02
    });
  } else {
    const proc = texturasCortezaProcedural(opts.bark.tipo || 'cerezo');
    const pbrN = opts.bark.pbrNormal ? await cargarCortezaPBR(opts.bark.pbrNormal) : null;
    matTronco = new THREE.MeshStandardMaterial({
      color: opts.bark.tint || 0xffffff,
      map: proc.map || null,
      normalMap: (pbrN && pbrN.normalMap) || null,
      normalScale: new THREE.Vector2(0.55, 0.55),
      bumpMap: proc.bumpMap || null,
      bumpScale: 0.08,
      roughness: opts.bark.roughness || 0.78,
      metalness: 0.02
    });
  }

  let texCopa = null;
  if (opts.leaves.archivo) {
    texCopa = await cargarHojasReales(opts.leaves.archivo);
  }
  if (!texCopa) {
    texCopa = texturaFloresProcedural(opts.leaves.tipo || 'cerezo');
  }

  const matCopa = new THREE.MeshStandardMaterial({
    color: opts.leaves.tint || 0xffffff,
    map: texCopa,
    alphaTest: opts.leaves.alphaTest || 0.44,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.0
  });

  return { matTronco, matCopa };
}

/**
 * Genera una especie completa (asíncrona, espera texturas reales PBR) lista para Vegetacion (LOD cerca + medio).
 * @param {string} presetId - 'cerezo'|'almendro'|'roble_real'|'abedul_real'|'sauce_lloron'|'arce_rojo'|'olivo'|'cipres'
 * @param {object} [opts] - { variante?: number, seed?: number }
 */
export async function generarEspecieEzTreeAsync(presetId, opts) {
  opts = opts || {};
  const base = PRESETS_EZ_TREE[presetId] || PRESETS_EZ_TREE.cerezo;
  const variante = opts.variante || 0;
  const optsCerca = prepararOpciones(base, variante, 1.0, opts.seed);
  const optsMedio = prepararOpciones(base, variante, 0.58, opts.seed);

  const cerca = construirGeometriaEz(optsCerca);
  const medio = construirGeometriaEz(optsMedio);
  const { matTronco, matCopa } = await construirMaterialesEzAsync(optsCerca);

  return {
    tronco: cerca.tronco,
    copa: cerca.copa,
    tronco_medio: medio.tronco,
    copa_medio: medio.copa,
    matTronco,
    matCopa,
    altoDefecto: base.alto || 11.0
  };
}

/**
 * Versión síncrona de conveniencia (para compatibilidad o usos rápidos sin esperar red).
 */
export function generarEspecieEzTree(presetId, opts) {
  opts = opts || {};
  const base = PRESETS_EZ_TREE[presetId] || PRESETS_EZ_TREE.cerezo;
  const variante = opts.variante || 0;
  const optsCerca = prepararOpciones(base, variante, 1.0, opts.seed);
  const optsMedio = prepararOpciones(base, variante, 0.58, opts.seed);
  const cerca = construirGeometriaEz(optsCerca);
  const medio = construirGeometriaEz(optsMedio);
  const proc = texturasCortezaProcedural(optsCerca.bark.tipo || 'cerezo');
  const matTronco = new THREE.MeshStandardMaterial({
    color: optsCerca.bark.tint || 0xffffff,
    map: proc.map || null,
    bumpMap: proc.bumpMap || null,
    bumpScale: 0.12,
    roughness: optsCerca.bark.roughness || 0.85,
    metalness: 0.02
  });
  const texH = optsCerca.leaves.archivo
    ? texLoader.load(rutaMundos(optsCerca.leaves.archivo), t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; })
    : texturaFloresProcedural(optsCerca.leaves.tipo || 'cerezo');
  const matCopa = new THREE.MeshStandardMaterial({
    color: optsCerca.leaves.tint || 0xffffff,
    map: texH,
    alphaTest: optsCerca.leaves.alphaTest || 0.44,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.0
  });
  return {
    tronco: cerca.tronco, copa: cerca.copa,
    tronco_medio: medio.tronco, copa_medio: medio.copa,
    matTronco, matCopa,
    altoDefecto: base.alto || 11.0
  };
}

/**
 * Crea un THREE.Group individual de árbol EZ-Tree escalado a `alto` metros (para API directa).
 */
export async function crearArbolEzGroup(presetId, opts) {
  opts = opts || {};
  const esp = await generarEspecieEzTreeAsync(presetId, opts);
  const caja = new THREE.Box3();
  caja.union(new THREE.Box3().setFromBufferAttribute(esp.tronco.attributes.position));
  caja.union(new THREE.Box3().setFromBufferAttribute(esp.copa.attributes.position));
  const hRaw = Math.max(0.01, caja.max.y);
  const alto = opts.alto > 0 ? opts.alto : esp.altoDefecto;
  const esc = alto / hRaw;
  for (const g of [esp.tronco, esp.copa]) {
    g.scale(esc, esc, esc);
    g.computeBoundingSphere();
  }
  const grupo = new THREE.Group();
  grupo.name = 'ez_tree_' + presetId;
  const mTronco = new THREE.Mesh(esp.tronco, esp.matTronco);
  mTronco.name = 'tronco'; mTronco.castShadow = true; mTronco.receiveShadow = true;
  const mCopa = new THREE.Mesh(esp.copa, esp.matCopa);
  mCopa.name = 'copa'; mCopa.castShadow = true; mCopa.receiveShadow = false;
  grupo.add(mTronco, mCopa);
  return grupo;
}

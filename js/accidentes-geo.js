// Accidentes geográficos 3D procedurales:
// 1. Cascadas reales: caída parabólica multicapa con estrías de espuma animadas, rocas húmedas, poza con anillos y bruma ascendente.
// 2. Cuevas transitables: bóveda rocosa 3D de doble pared con boca enmarcada, estalactitas/estalagmitas y antorchas o cristales.
// 3. Arcos naturales de roca: puente geológico esculpido PBR transitable por debajo y por encima (misma curva matemática que MundoSDK).
import * as THREE from 'three';
import { geoRocaForma, materialRoca } from './rocas.js';
import { crearMaterialPolyHaven, cargarSetPolyHavenPorId, asegurarUV2 } from './fotorrealismo.js';

const E = typeof window !== 'undefined' ? window.Escenario : null;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// Proyecta UVs en metros según la normal de cada vértice y garantiza uv2 + color blanco (para Poly Haven PBR y materialRoca)
function prepararGeoDetalle(geo, metros, brillo) {
  const p = geo.attributes.position;
  if (!p) return geo;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const esc = Math.max(0.4, metros || 2.0);
  const uv = new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  const b = brillo == null ? 0.92 : brillo;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = px / esc; v = pz / esc; }
    else if (ax >= az) { u = pz / esc; v = py / esc; }
    else { u = px / esc; v = py / esc; }
    uv[i * 2] = u; uv[i * 2 + 1] = v;
    col[i * 3] = b; col[i * 3 + 1] = b * 0.99; col[i * 3 + 2] = b * 0.97;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uv), 2));
  if (!geo.attributes.color) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function crearRnd(semilla) {
  let s = ((semilla || 1) | 0) ^ 0x6d2b79f5;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function crearRuido3(semilla) {
  const h = (x, y, z) => {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + semilla * 19.37) * 43758.5453;
    return s - Math.floor(s);
  };
  const n = (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(h(ix, iy, iz), h(ix + 1, iy, iz), fx), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), fx), fy),
      l(l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), fx), l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), fx), fy),
      fz
    ) * 2 - 1;
  };
  return (x, y, z) => n(x, y, z) * 0.62 + n(x * 2.13, y * 2.13, z * 2.13) * 0.26 + n(x * 4.5, y * 4.5, z * 4.5) * 0.12;
}

function piedraDeBioma(esc, prop) {
  if (prop && prop !== 'auto' && prop !== 'mezcla') return prop;
  const bio = esc && esc.terreno && esc.terreno.bioma;
  const def = E && E.BIOMAS && E.BIOMAS[bio];
  if (def && def.rocas && def.rocas.length) return def.rocas[0];
  return 'granito';
}

// Textura circular suave para sprites de bruma y humo (cacheada una sola vez)
let _texBruma = null;
function texturaBruma() {
  if (_texBruma) return _texBruma;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.90)');
  g.addColorStop(0.45, 'rgba(235,246,252,0.48)');
  g.addColorStop(0.78, 'rgba(220,238,248,0.12)');
  g.addColorStop(1, 'rgba(220,238,248,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _texBruma = new THREE.CanvasTexture(c);
  return _texBruma;
}

// Textura nítida de gota / racimo de salpicadura para partículas balísticas al chocar con rocas
let _texGotaSalpicadura = null;
function texturaGotaSalpicadura() {
  if (_texGotaSalpicadura) return _texGotaSalpicadura;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  // Núcleo central luminoso + pequeñas microgotas satélite alrededor para sensación de chorro roto
  const puntos = [
    { x: 32, y: 30, r: 15, a: 0.96 },
    { x: 20, y: 24, r: 6.5, a: 0.72 },
    { x: 45, y: 26, r: 5.5, a: 0.68 },
    { x: 27, y: 44, r: 6.0, a: 0.64 },
    { x: 41, y: 42, r: 4.8, a: 0.56 }
  ];
  for (const pt of puntos) {
    const g = ctx.createRadialGradient(pt.x, pt.y, 0.5, pt.x, pt.y, pt.r);
    g.addColorStop(0, `rgba(255,255,255,${pt.a})`);
    g.addColorStop(0.45, `rgba(235,248,255,${(pt.a * 0.62).toFixed(2)})`);
    g.addColorStop(1, 'rgba(220,242,255,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
  }
  _texGotaSalpicadura = new THREE.CanvasTexture(c);
  return _texGotaSalpicadura;
}

// ---------------------------------------------------------------------------
// Curva compartida del Arco Natural de Roca (la usa también MundoSDK para caminar encima y por debajo)
// ---------------------------------------------------------------------------
export function perfilArcoRoca(vano, alto, espesor, lx) {
  const halfSpan = Math.max(2.5, vano * 0.48);
  const halfOuter = Math.max(halfSpan + 1.8, vano * 0.68);
  const ax = Math.abs(lx);
  if (ax > halfOuter) return null;
  const s = clamp(ax / halfOuter, 0, 1);
  const yTop = (alto + espesor) * Math.pow(Math.max(0, 1 - s * s), 0.72);
  const u = ax / halfSpan;
  const yBajo = u < 1 ? alto * Math.pow(Math.max(0, 1 - u * u), 0.78) : -3.5;
  return { yTop, yBajo, enVano: u < 0.94, s };
}

// ---------------------------------------------------------------------------
// 1. CASCADA REAL (salto parabólico multicapa + choque con rocas + dispersión + poza + bruma)
// ---------------------------------------------------------------------------
function geoVeloCascada(ancho, alto, salto, segX, segY, desfaseZ, ensanche, perfil, obstaculos) {
  const geo = new THREE.BufferGeometry();
  const pos = [], uv = [], imp = [], idx = [];
  const listaObs = Array.isArray(obstaculos) ? obstaculos : [];
  for (let iy = 0; iy <= segY; iy++) {
    const ty = iy / segY; // 0 = labio superior, 1 = pie de la cascada
    const w = ancho * (0.90 + ty * ensanche);
    for (let ix = 0; ix <= segX; ix++) {
      const tx = ix / segX;
      let x = (tx - 0.5) * w;
      let y, z;
      if (perfil) {
        const pt = perfil(x, tx, ty, desfaseZ);
        y = pt.y;
        z = pt.z;
      } else {
        // Respaldo sin terreno: caída parabólica clásica
        y = alto * (1 - Math.pow(ty, 1.52));
        z = desfaseZ + salto * (1 - Math.pow(1 - ty, 1.85));
      }
      // Ligera ondulación orgánica a lo ancho para evitar efecto de sábana rígida
      const curva = Math.sin(tx * Math.PI) * (0.12 + ty * 0.20) + Math.sin(tx * 11.3 + ty * 4.7) * 0.07;
      z += curva;

      // Deformación física 3D al chocar con las rocas del salto y flancos:
      // 1) Rebote balístico hacia afuera (+Z) al golpear la corona de la roca
      // 2) División / apertura lateral (±X) rodeando el volumen de piedra
      // 3) Acumulación de espuma blanca (aImpacto.x), desvío de estrías (aImpacto.y) y calado sobre el lomo (aImpacto.z)
      let pushX = 0;
      let pushZ = 0;
      let espumaChoque = 0;
      let desvioX = 0;
      let abertura = 0;

      for (let oi = 0; oi < listaObs.length; oi++) {
        const o = listaObs[oi];
        if (o.tipo === 'poza') continue; // Las rocas de la poza dispersan spray/gotas al pie, no el velo aéreo
        const rxEf = Math.max(0.45, o.rx * 1.18 + 0.26);
        const dx = x - o.x;
        const ax = Math.abs(dx);
        const maxX = rxEf * 2.15;
        if (ax > maxX) continue;

        const dy = y - o.y;
        const ryEf = Math.max(0.35, o.ry * 1.12 + 0.24);
        const dyBajo = o.yCorona - y; // > 0 por debajo de la corona de impacto
        const longEstela = Math.max(2.2, o.ry * 3.4 + o.velImpacto * 0.58);
        if (dy > ryEf * 1.55 || dyBajo > longEstela) continue;

        // Comprobar cercanía en profundidad Z entre el chorro y la roca
        const dzProx = Math.abs(z - o.zFrente);
        const alcanceZ = Math.max(1.35, o.rz * 1.65 + 0.75);
        if (dzProx > alcanceZ && dyBajo < ryEf * 0.6) continue;
        const pesoZ = clamp(1 - dzProx / (alcanceZ * 1.35), 0.15, 1.0);

        const signo = dx >= 0 ? 1 : -1;
        // Perfil lateral suave del impacto (más ancho conforme la estela se abre aguas abajo)
        const ensancheEstela = dyBajo > 0 ? (1 + clamp(dyBajo / longEstela, 0, 1) * 0.68) : 1.0;
        const nx = ax / (rxEf * ensancheEstela);
        const envX = nx < 1.35 ? Math.pow(Math.max(0, 1 - (nx / 1.35) * (nx / 1.35)), 1.45) : 0;
        if (envX <= 0.001) continue;

        const fuerza = o.fuerza * pesoZ;

        // A) Zona de golpe directo en la corona / frente de la roca
        const ny = dy / ryEf;
        const dist2 = (dx / rxEf) * (dx / rxEf) + ny * ny;
        if (dist2 < 1.95) {
          const hit = Math.pow(Math.max(0, 1 - dist2 / 1.95), 1.35) * fuerza;
          // Si el chorro toca la roca, rebota hacia adelante por encima de su cara frontal
          const zObjRoca = o.zFrente + 0.16 + Math.min(0.85, o.velImpacto * 0.14);
          const saltoRoca = Math.max(0.22, zObjRoca - z);
          pushZ = Math.max(pushZ, saltoRoca * hit);

          // Desvío lateral máximo en los hombros de la roca (0 en el centro exacto, fuerte en los costados)
          const factorHombro = Math.sin(clamp(ax / rxEf, 0, 1) * Math.PI * 0.85);
          pushX += signo * factorHombro * Math.min(0.95, rxEf * 0.56) * hit;
          desvioX += signo * factorHombro * hit * 1.15;

          // Cresta muy espumosa justo donde rompe el agua contra la piedra
          espumaChoque = Math.max(espumaChoque, hit * 1.25);

          // Abertura orgánica en el centro frontal del lomo para que la piedra húmeda asome rodeada de espuma
          if (o.tipo === 'saliente' && dist2 < 0.78 && z < o.zFrente + 0.45) {
            const pNariz = Math.pow(Math.max(0, 1 - dist2 / 0.78), 1.3) * fuerza;
            abertura = Math.max(abertura, pNariz * 0.88);
          }
        }

        // B) Estela turbulenta y arco de caída tras el rebote (debajo de la corona)
        if (dyBajo > -ryEf * 0.25 && dyBajo < longEstela) {
          const uEst = clamp((dyBajo + ryEf * 0.25) / (longEstela + ryEf * 0.25), 0, 1);
          // Arco parabólico de rebote: sube hacia afuera tras el choque y cae por gravedad
          const arcoZ = Math.sin(Math.pow(uEst, 0.72) * Math.PI) * (0.28 + Math.min(0.95, o.velImpacto * 0.16));
          pushZ = Math.max(pushZ, arcoZ * envX * fuerza);

          // Separación progresiva en "V" aguas abajo del bloque
          const vSplit = Math.sin(clamp(nx, 0, 1.15) * Math.PI * 0.82) * Math.sin(uEst * Math.PI * 0.85);
          pushX += signo * vSplit * Math.min(0.65, rxEf * 0.34) * fuerza * (1 - uEst * 0.45);
          desvioX += signo * vSplit * fuerza * (1 - uEst * 0.55) * 0.85;

          // Estela blanca aireada desvaneciéndose suavemente aguas abajo
          const estelaEsp = envX * Math.pow(1 - uEst, 0.78) * fuerza * 0.95;
          espumaChoque = Math.max(espumaChoque, estelaEsp);
        }
      }

      // Limitar deformaciones para mantener malla limpia y sin pliegues
      x += clamp(pushX, -ancho * 0.28, ancho * 0.28);
      z += clamp(pushZ, 0, Math.max(1.4, salto * 0.55));

      pos.push(x, y, z);
      uv.push(tx, 1 - ty); // v = 1 arriba, v = 0 abajo
      imp.push(clamp(espumaChoque, 0, 1.45), clamp(desvioX, -1.2, 1.2), clamp(abertura, 0, 1.0));
    }
  }
  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aImpacto', new THREE.Float32BufferAttribute(imp, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Construye abanicos 3D de agua dispersada que salen despedidos desde las rocas golpeadas por el chorro (1 sola malla fusionada)
function construirVelosDispersion(obstaculos, alto, yPieCentro, rnd) {
  const candidatos = obstaculos
    .filter(o => o.tipo === 'saliente' || (o.tipo === 'flanco' && o.fuerza >= 0.55))
    .sort((a, b) => (b.fuerza * b.velImpacto) - (a.fuerza * a.velImpacto))
    .slice(0, 6);
  if (!candidatos.length) return null;

  const pos = [], uv = [], imp = [], idx = [];
  let vBase = 0;

  for (let ci = 0; ci < candidatos.length; ci++) {
    const o = candidatos[ci];
    // Cada saliente genera 2 abanicos laterales (izquierda y derecha) y 1 pluma frontal central
    const lados = o.tipo === 'saliente' ? [-1, 0, 1] : [o.x >= 0 ? -1 : 1];
    for (let li = 0; li < lados.length; li++) {
      const lado = lados[li];
      const esCentro = lado === 0;
      const anchoAbanico = esCentro
        ? clamp(o.rx * 1.15, 0.55, 2.2)
        : clamp(o.rx * 0.95, 0.45, 1.85);
      const caidaDisp = clamp(Math.min(o.yCorona - yPieCentro + 0.2, 1.8 + o.velImpacto * 0.72), 1.1, Math.max(1.8, alto * 0.45));
      const empujeZ = (esCentro ? 0.95 : 0.65) + Math.min(1.6, o.velImpacto * 0.28) + rnd() * 0.25;
      const empujeX = lado * (0.75 + Math.min(1.45, o.velImpacto * 0.24) + rnd() * 0.22);
      const reboteY = (esCentro ? 0.34 : 0.26) + Math.min(0.62, o.velImpacto * 0.08);

      const segU = 5;
      const segV = 7;
      const xOrig = o.x + lado * o.rx * 0.48;
      const yOrig = o.yCorona - o.ry * 0.08;
      const zOrig = o.zFrente + 0.04;

      for (let iv = 0; iv <= segV; iv++) {
        const tv = iv / segV; // 0 = choque en la roca, 1 = dispersión al caer
        const wCur = anchoAbanico * (0.42 + tv * 1.35);
        // Trayectoria parabólica real: sube brevemente por el choque y cae acelerada por gravedad
        const yC = yOrig + reboteY * Math.sin(Math.min(1, tv * 1.8) * Math.PI * 0.5) - caidaDisp * Math.pow(tv, 1.62);
        const zC = zOrig + empujeZ * Math.pow(tv, 0.82);
        const xC = xOrig + empujeX * Math.pow(tv, 0.88);

        for (let iu = 0; iu <= segU; iu++) {
          const tu = iu / segU;
          const off = (tu - 0.5) * wCur;
          // Orientar ligeramente el abanico en ángulo respecto al eje lateral para darle volumen 3D
          const ang = lado * 0.42;
          const vx = xC + off * Math.cos(ang);
          const vz = zC - off * Math.sin(ang) + Math.sin(tu * Math.PI) * (0.14 + tv * 0.22);
          const vy = yC - Math.abs(tu - 0.5) * 0.28 * tv;

          pos.push(vx, vy, vz);
          uv.push(tu, 1 - tv);
          // Espuma muy intensa al romper contra la piedra, afinándose hacia spray al final del abanico
          imp.push(1.25 - tv * 0.45, lado * 0.65, 0.0);
        }
      }

      const st = segU + 1;
      for (let iv = 0; iv < segV; iv++) {
        for (let iu = 0; iu < segU; iu++) {
          const a = vBase + iv * st + iu, b = a + 1, c = a + st, d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
      vBase += (segU + 1) * (segV + 1);
    }
  }

  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aImpacto', new THREE.Float32BufferAttribute(imp, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Estilos de agua predefinidos para cascadas (cada uno con textura procedural propia + opción de cualquier textura Poly Haven)
const ESTILOS_AGUA_CASCADA = {
  cristalina: { base: '#2b7384', claro: '#8ad4e0', espuma: '#f2fbff', factorEspuma: 0.95, alfa: 0.76, vel: 1.0, brumaCol: '#eef7fc' },
  espumosa:   { base: '#4a8e9c', claro: '#c2eef5', espuma: '#ffffff', factorEspuma: 1.45, alfa: 0.86, vel: 1.22, brumaCol: '#f7fcff' },
  turquesa:   { base: '#168794', claro: '#66e3de', espuma: '#ecfffd', factorEspuma: 1.05, alfa: 0.80, vel: 1.05, brumaCol: '#e4faf8' },
  esmeralda:  { base: '#1a6c5a', claro: '#58b896', espuma: '#e4f8f0', factorEspuma: 0.92, alfa: 0.80, vel: 0.96, brumaCol: '#dff4ec' },
  oscura:     { base: '#1c3544', claro: '#54788c', espuma: '#d7e6ee', factorEspuma: 0.84, alfa: 0.84, vel: 1.12, brumaCol: '#d5e4ec' },
  termal:     { base: '#5aa6b5', claro: '#bcecf2', espuma: '#f6ffff', factorEspuma: 1.18, alfa: 0.82, vel: 0.86, brumaCol: '#f2fcff' },
  hielo:      { base: '#6ca8cc', claro: '#cceeff', espuma: '#f5fbff', factorEspuma: 1.10, alfa: 0.84, vel: 0.72, brumaCol: '#e8f6ff' },
  lava:       { base: '#ff4d12', claro: '#ffae30', espuma: '#ffe27a', factorEspuma: 1.0,  alfa: 0.92, vel: 0.55, brumaCol: '#ff9d42' }
};

const CACHE_TEX_AGUA = new Map();
function texturaAguaCascada(estilo) {
  const k = estilo || 'cristalina';
  if (CACHE_TEX_AGUA.has(k)) return CACHE_TEX_AGUA.get(k);
  if (typeof document === 'undefined') return null;
  const tam = 256;
  const cv = document.createElement('canvas'); cv.width = cv.height = tam;
  const ctx = cv.getContext('2d');
  const def = ESTILOS_AGUA_CASCADA[k] || ESTILOS_AGUA_CASCADA.cristalina;
  const rnd = crearRnd(k.split('').reduce((a, c) => a * 37 + c.charCodeAt(0), 19));

  ctx.fillStyle = def.base;
  ctx.fillRect(0, 0, tam, tam);

  // Bandas verticales de flujo y filamentos espumosos en bucle (seamless en X e Y)
  const nHilos = k === 'espumosa' ? 190 : (k === 'hielo' ? 110 : 140);
  for (let i = 0; i < nHilos; i++) {
    const x = rnd() * tam;
    const y = rnd() * tam;
    const w = (k === 'espumosa' ? 2.5 : 1.5) + rnd() * (k === 'hielo' ? 6.5 : 4.5);
    const h = 28 + rnd() * 96;
    const esClaro = rnd() < (k === 'espumosa' ? 0.65 : 0.45);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    const colA = esClaro ? def.espuma : def.claro;
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.35, colA);
    g.addColorStop(0.70, colA);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = esClaro ? (0.22 + rnd() * 0.34) : (0.18 + rnd() * 0.28);
    ctx.fillStyle = g;
    for (const dy of [-tam, 0, tam]) {
      ctx.fillRect(x, y + dy, w, h);
    }
  }
  // Microburbujas y destellos cáusticos
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = def.espuma;
  const nBurb = k === 'espumosa' ? 320 : 150;
  for (let i = 0; i < nBurb; i++) {
    const bx = rnd() * tam, by = rnd() * tam, r = 0.8 + rnd() * 2.4;
    ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  CACHE_TEX_AGUA.set(k, tex);
  return tex;
}

// Obtiene la piedra y el color real de la montaña en (x, z) para que las rocas de la cascada se integren con la ladera
function colorYPiedraMontana(esc, x, z, p, lava) {
  const piedraAuto = (E && E.piedraPared && esc)
    ? E.piedraPared(esc, x, z)
    : piedraDeBioma(esc, 'auto');
  let colorHex = '#7c7872';
  if (esc && E) {
    const matId = (E.MATERIAL_PIEDRA && E.MATERIAL_PIEDRA[piedraAuto]) || 4;
    const matDef = (E.MATERIALES || []).find(m => m.id === matId);
    if (matDef && matDef.color) colorHex = matDef.color;
    // También comprobar si el terreno pintado en esa ladera tiene un material rocoso específico
    try {
      const g = E.aRejilla(esc, x, z);
      const idTerr = E.materialEn(esc, Math.round(g.gi), Math.round(g.gj), E.rangoCache(esc));
      if (idTerr === 4 || (idTerr >= 14 && idTerr <= 19)) {
        const md2 = (E.MATERIALES || []).find(m => m.id === idTerr);
        if (md2 && md2.color) colorHex = md2.color;
      }
    } catch (e) { /* sin rejilla */ }
  }
  const col = new THREE.Color(lava ? '#3a2c28' : colorHex);
  // Aplicar tinte de pared del bioma (arenisca roja en desierto, tonos fríos en nevado…)
  const bio = esc && esc.terreno && esc.terreno.bioma;
  const tinteP = E && E.BIOMAS && E.BIOMAS[bio] && E.BIOMAS[bio].tintePared;
  if (!lava && Array.isArray(tinteP)) {
    col.r *= tinteP[0]; col.g *= tinteP[1]; col.b *= tinteP[2];
  }
  // Oscurecimiento suave de roca mojada (mantiene el color base de la montaña en lugar de volverse gris genérico)
  col.multiplyScalar(lava ? 0.72 : 0.86);
  const piedra = (p.piedra && p.piedra !== 'auto') ? p.piedra : (lava ? 'oscura' : (piedraAuto || 'granito'));
  return { piedra, piedraMontana: piedraAuto || 'granito', colorBase: col };
}

function crearMaterialCascada(opts) {
  const { colorHex, estiloAgua, alto, ancho, lava, bruma, tiempoUniform, capaInterna, esDispersion, aguaPolyHaven } = opts;
  const def = ESTILOS_AGUA_CASCADA[estiloAgua] || ESTILOS_AGUA_CASCADA.cristalina;
  const col = new THREE.Color(colorHex || def.base);
  const colClaro = new THREE.Color(def.claro);
  const colEsp = new THREE.Color(def.espuma);
  const texInicial = texturaAguaCascada(lava ? 'lava' : estiloAgua);
  const baseAlfa = esDispersion
    ? def.alfa * 0.74
    : (capaInterna ? def.alfa * 0.76 : def.alfa);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTiempo: tiempoUniform || { value: 0 },
      uColor: { value: col },
      uColorClaro: { value: colClaro },
      uColorEspuma: { value: colEsp },
      uAlto: { value: Math.max(1, alto) },
      uAncho: { value: Math.max(1, ancho) },
      uLava: { value: lava ? 1.0 : 0.0 },
      uBruma: { value: bruma },
      uInterna: { value: capaInterna ? 1.0 : 0.0 },
      uDispersion: { value: esDispersion ? 1.0 : 0.0 },
      uFactorEspuma: { value: esDispersion ? def.factorEspuma * 1.48 : def.factorEspuma },
      uVelEstilo: { value: esDispersion ? def.vel * 1.32 : def.vel },
      uBaseAlpha: { value: baseAlfa },
      uTexAgua: { value: texInicial },
      uUsarTexAgua: { value: texInicial ? (aguaPolyHaven ? 0.72 : 0.42) : 0.0 }
    },
    vertexShader: `
      attribute vec3 aImpacto;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      varying vec3 vImpacto;
      uniform float uTiempo;
      uniform float uLava;
      uniform float uDispersion;
      void main() {
        vUv = uv;
        vImpacto = aImpacto;
        vec3 p = position;
        float caida = 1.0 - uv.y;
        float vel = uLava > 0.5 ? 1.6 : 5.2;
        float turbRoca = aImpacto.x;
        // Vibración del chorro intensificada en las zonas de choque contra rocas
        float vib = sin(uv.y * 14.0 + uTiempo * vel + uv.x * 9.0) * (0.08 * caida + 0.09 * turbRoca);
        float choqueAlta = sin(uv.y * 28.0 + uTiempo * (vel * 2.15) - uv.x * 16.0) * 0.055 * turbRoca;
        p.z += vib + choqueAlta;
        p.x += aImpacto.y * (0.045 + 0.035 * sin(uTiempo * vel * 1.6 + uv.y * 18.0));
        if (uDispersion > 0.5) {
          p.z += sin(uv.y * 18.0 + uTiempo * vel * 1.9 + uv.x * 7.0) * 0.06 * caida;
        }
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vPosW = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      varying vec3 vImpacto;
      uniform float uTiempo;
      uniform vec3 uColor;
      uniform vec3 uColorClaro;
      uniform vec3 uColorEspuma;
      uniform float uAlto;
      uniform float uAncho;
      uniform float uLava;
      uniform float uBruma;
      uniform float uInterna;
      uniform float uDispersion;
      uniform float uFactorEspuma;
      uniform float uVelEstilo;
      uniform float uBaseAlpha;
      uniform sampler2D uTexAgua;
      uniform float uUsarTexAgua;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        float caida = 1.0 - vUv.y; // 0 arriba, 1 abajo
        float vel = (uLava > 0.5 ? 0.55 : (1.55 + clamp(uAlto * 0.04, 0.0, 1.1))) * uVelEstilo;
        float sx = max(1.5, uAncho * 0.85);
        float sy = max(1.5, uAlto * 0.22);

        float impEsp = clamp(vImpacto.x, 0.0, 1.45);
        float impDesv = vImpacto.y;
        float impAbre = clamp(vImpacto.z, 0.0, 1.0);

        // Curvar las estrías de flujo lateralmente al bordear las rocas en lugar de caer rectas
        float uCurvo = vUv.x - impDesv * 0.14;
        float agit = impEsp * 0.55;

        // Estrías verticales acelerando hacia abajo + turbulencia local en impactos con roca
        vec2 q1 = vec2(uCurvo * sx * 1.4, vUv.y * sy * 0.85 + uTiempo * vel);
        vec2 q2 = vec2(uCurvo * sx * 3.1 + 7.4 + impDesv * 1.2, vUv.y * sy * 1.45 + uTiempo * vel * 1.48);
        vec2 q3 = vec2(uCurvo * sx * 5.8 - 3.1, vUv.y * sy * 2.2 + uTiempo * vel * 1.95);
        float n1 = noise2(q1);
        float n2 = noise2(q2);
        float n3 = noise2(q3);
        float nChoque = noise2(vec2(uCurvo * sx * 4.4 + impDesv * 2.5, vUv.y * sy * 3.2 + uTiempo * vel * 2.25));
        float estrias = n1 * 0.48 + n2 * 0.34 + n3 * 0.18 + agit * (nChoque - 0.35) * 0.45;

        // Textura desplazándose con la caída (curvada en el choque con rocas)
        vec3 texMuestra = vec3(1.0);
        if (uUsarTexAgua > 0.01) {
          vec2 uvT1 = vec2(uCurvo * max(1.0, uAncho * 0.34), vUv.y * max(1.0, uAlto * 0.14) + uTiempo * vel * 0.34);
          vec2 uvT2 = vec2(uCurvo * max(1.0, uAncho * 0.52) + 0.37, vUv.y * max(1.0, uAlto * 0.22) + uTiempo * vel * 0.52);
          texMuestra = mix(texture2D(uTexAgua, uvT1).rgb, texture2D(uTexAgua, uvT2).rgb, 0.42);
        }

        // Bordes laterales suaves y recortados orgánicamente por ruido (en abanicos de dispersión se deshacen en spray)
        float margenL = uDispersion > 0.5 ? 0.28 : 0.16;
        float bordeL = smoothstep(0.0, margenL + n1 * 0.10, vUv.x) * smoothstep(1.0, 1.0 - margenL - n2 * 0.10, vUv.x);
        float bordeT = smoothstep(1.0, uDispersion > 0.5 ? 0.88 : 0.94, vUv.y);
        float bordeB = smoothstep(0.0, uDispersion > 0.5 ? 0.42 : 0.12, vUv.y);

        // Desgarrado orgánico del chorro justo sobre el lomo sobresaliente de la roca
        float caladoRoca = 1.0 - smoothstep(0.28, 0.92, impAbre * (0.78 + 0.42 * n2)) * 0.72;
        if (uDispersion > 0.5) {
          // Desintegración en gotas y flecos hacia el extremo de cada abanico de salpicadura
          float flecos = smoothstep(0.18 + caida * 0.42, 0.74, estrias * 0.7 + nChoque * 0.45);
          bordeL *= mix(1.0, flecos, clamp(caida * 1.15, 0.0, 1.0));
        }

        if (uLava > 0.5) {
          float incand = smoothstep(0.28, 0.82, estrias + 0.18 * (1.0 - caida) + impEsp * 0.36);
          vec3 oscuro = vec3(0.16, 0.05, 0.03);
          vec3 rojo = max(uColor, vec3(0.85, 0.20, 0.03));
          vec3 oro = vec3(1.0, 0.82, 0.28);
          vec3 col = mix(oscuro, rojo, smoothstep(0.15, 0.55, incand));
          col = mix(col, oro, smoothstep(0.55, 0.90, incand));
          if (uUsarTexAgua > 0.5) col = mix(col, texMuestra * vec3(1.35, 0.65, 0.25), 0.35);
          float alfa = bordeL * caladoRoca * (0.76 + 0.22 * incand) * mix(uDispersion > 0.5 ? 0.12 : 0.65, 1.0, bordeB);
          if (alfa < 0.03) discard;
          gl_FragColor = vec4(col, alfa);
          return;
        }

        // Agua: cresta blanca al desbordar + velos espumosos cayendo + espuma densa por impacto contra rocas + impacto al pie
        float cresta = smoothstep(0.84, 0.98, vUv.y) * (0.65 + 0.35 * n2);
        float impactoPie = smoothstep(0.30, 0.0, vUv.y) * (0.62 + 0.38 * n2) * (0.55 + 0.45 * uBruma);
        float espumaRoca = impEsp * (0.62 + 0.44 * nChoque);
        float collarRoca = smoothstep(0.12, 0.65, impAbre) * (0.55 + 0.45 * n3);
        float espuma = clamp((smoothstep(0.42, 0.80, estrias) * (0.52 + 0.48 * caida) + cresta * 0.82 + impactoPie * 0.92 + espumaRoca * 0.92 + collarRoca * 0.58) * uFactorEspuma, 0.0, 1.0);

        vec3 aguaProf = uColor * 0.68;
        vec3 aguaTurq = mix(uColor * 1.18, uColorClaro, 0.56);
        vec3 agua = mix(aguaProf, aguaTurq, smoothstep(0.2, 0.78, n1 * 0.6 + caida * 0.4 + impEsp * 0.25));
        if (uUsarTexAgua > 0.01) {
          agua = mix(agua, mix(agua * (0.62 + texMuestra * 0.85), texMuestra, clamp(uUsarTexAgua - 0.30, 0.0, 0.58)), clamp(uUsarTexAgua, 0.0, 0.88));
        }
        vec3 col = mix(agua, uColorEspuma, espuma);

        // Brillo Fresnel rasante con el cielo
        vec3 viewDir = normalize(cameraPosition - vPosW);
        float fres = pow(1.0 - abs(dot(normalize(vNormalW), viewDir)), 2.2);
        col += vec3(0.20, 0.28, 0.34) * fres * (0.55 + impEsp * 0.22);

        float alfa = bordeL * caladoRoca * (0.35 + 0.65 * bordeT) * (uDispersion > 0.5 ? bordeB : (0.28 + 0.72 * bordeB)) * clamp(uBaseAlpha * (0.62 + 0.58 * espuma), 0.0, 0.96);
        if (alfa < 0.025) discard;
        gl_FragColor = vec4(col, alfa);
      }
    `
  });

  if (aguaPolyHaven) {
    cargarSetPolyHavenPorId(aguaPolyHaven, set => {
      if (set && set.map) {
        mat.uniforms.uTexAgua.value = set.map;
        mat.uniforms.uUsarTexAgua.value = 0.78;
      }
    }, 'suelo');
  }
  return mat;
}

function crearMaterialPozaEspuma(colorHex, estiloAgua, tiempoUniform, aguaPolyHaven) {
  const def = ESTILOS_AGUA_CASCADA[estiloAgua] || ESTILOS_AGUA_CASCADA.cristalina;
  const col = new THREE.Color(colorHex || def.base);
  const colClaro = new THREE.Color(def.claro);
  const colEsp = new THREE.Color(def.espuma);
  const texInicial = texturaAguaCascada(estiloAgua);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTiempo: tiempoUniform || { value: 0 },
      uColor: { value: col },
      uColorClaro: { value: colClaro },
      uColorEspuma: { value: colEsp },
      uTexAgua: { value: texInicial },
      uUsarTexAgua: { value: texInicial ? (aguaPolyHaven ? 0.68 : 0.36) : 0.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTiempo;
      uniform vec3 uColor;
      uniform vec3 uColorClaro;
      uniform vec3 uColorEspuma;
      uniform sampler2D uTexAgua;
      uniform float uUsarTexAgua;
      float hash21(vec2 p) {
        p = fract(p * vec2(234.17, 517.83));
        p += dot(p, p + 31.4);
        return fract(p.x * p.y);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
                   mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float n = noise2(vec2(cos(ang) * 3.0 + r * 4.0 - uTiempo * 0.9, sin(ang) * 3.0 + r * 4.0));
        float ondas = sin(r * 19.0 - uTiempo * 5.2 + n * 3.2) * 0.5 + 0.5;
        float nucleo = smoothstep(0.68, 0.08, r);
        float anillos = smoothstep(0.55, 0.90, ondas) * smoothstep(0.95, 0.18, r);
        float espuma = clamp(nucleo * (0.72 + 0.35 * n) + anillos * 0.65, 0.0, 1.0);
        vec3 base = mix(uColor, uColorClaro, 0.45);
        if (uUsarTexAgua > 0.01) {
          vec2 uvRad = vUv * 2.2 + vec2(cos(ang), sin(ang)) * (-uTiempo * 0.18);
          vec3 tx = texture2D(uTexAgua, uvRad).rgb;
          base = mix(base, mix(base * (0.65 + tx * 0.8), tx, clamp(uUsarTexAgua - 0.28, 0.0, 0.5)), clamp(uUsarTexAgua, 0.0, 0.8));
        }
        vec3 col = mix(base, uColorEspuma, espuma);
        float alfa = smoothstep(1.0, 0.25, r) * (0.28 + 0.62 * espuma);
        gl_FragColor = vec4(col, alfa);
      }
    `
  });

  if (aguaPolyHaven) {
    cargarSetPolyHavenPorId(aguaPolyHaven, set => {
      if (set && set.map) {
        mat.uniforms.uTexAgua.value = set.map;
        mat.uniforms.uUsarTexAgua.value = 0.72;
      }
    }, 'suelo');
  }
  return mat;
}

export function crearCascadaReal(el, ctx) {
  const p = el.props || {};
  const ancho = Math.max(0.8, p.ancho || 5);
  const alto = Math.max(1.2, p.alto || 10);
  const salto = p.salto != null ? Math.max(0.4, p.salto) : Math.min(4.5, Math.max(1.4, alto * 0.22));
  const estiloAgua = p.lava ? 'lava' : (p.estiloAgua || 'cristalina');
  const lava = !!p.lava || estiloAgua === 'lava';
  const defEstilo = ESTILOS_AGUA_CASCADA[estiloAgua] || ESTILOS_AGUA_CASCADA.cristalina;
  const bruma = p.bruma == null ? 0.85 : clamp(p.bruma, 0, 1);
  const conRocas = p.rocas !== false;
  const conPoza = p.poza !== false;
  const aguaPolyHaven = p.aguaPolyHaven || '';
  const semilla = p.semilla || 1;
  const rnd = crearRnd(semilla * 131 + Math.round((el.x || 0) * 13 + (el.z || 0) * 29 + ancho * 7));

  const g = new THREE.Group();
  const segX = Math.max(12, Math.min(30, Math.round(ancho * 3.2)));
  const segY = Math.max(16, Math.min(38, Math.round(alto * 1.75)));

  // 0) Muestreo real del relieve de la montaña en coordenadas locales de la cascada
  const E = typeof window !== 'undefined' ? window.Escenario : null;
  const esc = ctx && ctx.esc;
  const tieneTerreno = !!(esc && E && typeof E.alturaEn === 'function');
  const rot = (el.rotY || 0) * Math.PI / 180;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const escS = Math.max(0.05, el.escala || 1);
  const baseY = ctx && ctx.baseY != null
    ? ctx.baseY
    : (tieneTerreno ? (E.alturaEn(esc, el.x || 0, el.z || 0) + (el.y || 0)) : (el.y || 0));

  const terrenoRelY = (lx, lz) => {
    if (!tieneTerreno) return 0;
    const wx = (el.x || 0) + (lx * cs + lz * sn) * escS;
    const wz = (el.z || 0) + (-lx * sn + lz * cs) * escS;
    return (E.alturaEn(esc, wx, wz) - baseY) / escS;
  };

  // Busca hacia atrás (-Z local, entrando en la montaña) el punto exacto donde la ladera alcanza yObj
  const maxBusq = Math.max(40, alto * 2.2 + 12);
  const buscarParedEnY = (lx, yObj, zDesde, zHasta) => {
    if (!tieneTerreno) return { encontrado: false, z: -0.5, h: 0 };
    const zIni = zDesde != null ? zDesde : (salto + 4);
    const zFin = zHasta != null ? zHasta : -maxBusq;
    const paso = 0.65;
    let zPrev = zIni;
    let hPrev = terrenoRelY(lx, zPrev);
    let bestZ = zPrev, bestH = hPrev;
    if (hPrev >= yObj) {
      // Ya estamos dentro de la montaña en zDesde: avanzar hacia +Z hasta salir a la cara frontal
      let zA = zPrev, hA = hPrev;
      const zLim = zIni + Math.max(18, salto * 3);
      for (let z = zIni + paso; z <= zLim; z += paso) {
        const h = terrenoRelY(lx, z);
        if (h < yObj) {
          const t = (hA - yObj) / Math.max(1e-4, hA - h);
          return { encontrado: true, z: zA + (z - zA) * t, h: yObj };
        }
        zA = z; hA = h;
      }
      return { encontrado: true, z: zIni, h: hPrev };
    }
    for (let z = zIni - paso; z >= zFin; z -= paso) {
      const h = terrenoRelY(lx, z);
      if (h > bestH) { bestH = h; bestZ = z; }
      if (h >= yObj) {
        const t = (yObj - hPrev) / Math.max(1e-4, h - hPrev);
        return { encontrado: true, z: zPrev + (z - zPrev) * t, h: yObj };
      }
      zPrev = z;
      hPrev = h;
    }
    return { encontrado: false, z: bestZ, h: bestH };
  };

  // Localizar dónde nace realmente la cascada en la pared de la montaña (y = alto)
  const hitCentroTop = buscarParedEnY(0, alto, salto + 4, -maxBusq);
  const hayMontanaReal = tieneTerreno && hitCentroTop.encontrado;
  const hayColina = tieneTerreno && hitCentroTop.h >= Math.max(2.5, alto * 0.22);
  // Si la montaña alcanza 'alto', anclamos el inicio justo en la roca de la pared; si no, al punto más alto detrás
  const zInicioCentro = hayMontanaReal
    ? hitCentroTop.z
    : (hayColina ? hitCentroTop.z : -0.6);
  const alturaCrestaMontana = hayMontanaReal ? alto : (hayColina ? hitCentroTop.h : 0);
  const necesitaContrafuerte = !hayMontanaReal && (!hayColina || (alto - alturaCrestaMontana) > 1.2);

  // Determinar dónde impacta el agua al pie de la montaña (avanzando desde zInicioCentro hacia +Z)
  let zPieCentro = zInicioCentro + salto;
  if (tieneTerreno) {
    // Asegurar que el pie caiga fuera de la pared rocosa donde el terreno ya baja cerca de la base
    const hitPie = buscarParedEnY(0, Math.min(1.5, alto * 0.12), Math.max(salto + 8, 10), zInicioCentro - 4);
    const zBaseLad = hitPie.encontrado ? hitPie.z : 0;
    zPieCentro = Math.max(zInicioCentro + Math.max(2.0, salto * 0.85), zBaseLad + Math.min(salto * 0.72, 3.6));
    // Evitar desplazamientos desproporcionados en laderas casi horizontales
    zPieCentro = Math.min(zPieCentro, zInicioCentro + Math.max(salto * 2.8, alto * 0.85));
  }
  const yPieCentro = tieneTerreno ? terrenoRelY(0, zPieCentro) : 0;

  // Perfil 3D real del chorro pegado a la montaña en el inicio y saltando limpiamente sobre la pared hasta el pie
  const cacheCol = new Map();
  const obtenerColumna = (lx) => {
    const k = Math.round(lx * 4);
    if (cacheCol.has(k)) return cacheCol.get(k);
    let zTop = zInicioCentro;
    if (hayMontanaReal) {
      const hitT = buscarParedEnY(lx, alto, zPieCentro + 2, zInicioCentro - 12);
      if (hitT.encontrado) zTop = clamp(hitT.z, zInicioCentro - 3.2, zInicioCentro + 3.2);
    }
    const zPie = zPieCentro + (zTop - zInicioCentro) * 0.25;
    const yPie = tieneTerreno ? terrenoRelY(lx, zPie) : 0;
    // Muestrear la pared real a distintas alturas para que el velo abrace la ladera sin separarse ni hundirse
    const nM = 10;
    const zPared = new Float32Array(nM + 1);
    for (let i = 0; i <= nM; i++) {
      const ty = i / nM;
      const yM = alto + (yPie - alto) * Math.pow(ty, 1.48);
      if (hayMontanaReal) {
        const hitM = buscarParedEnY(lx, yM, zPie + 2.5, zTop - 8);
        zPared[i] = hitM.encontrado ? hitM.z : (zTop + (zPie - zTop) * ty);
      } else {
        zPared[i] = zTop;
      }
    }
    const info = { zTop, zPie, yPie, zPared, nM };
    cacheCol.set(k, info);
    return info;
  };

  const muestrearZPared = (col, ty) => {
    const u = clamp(ty, 0, 1) * col.nM;
    const i0 = Math.floor(u), i1 = Math.min(col.nM, i0 + 1), fr = u - i0;
    return col.zPared[i0] + (col.zPared[i1] - col.zPared[i0]) * fr;
  };

  const perfilVelo = (lx, tx, ty, desfaseZ) => {
    const col = obtenerColumna(lx);
    const y = alto + (col.yPie - 0.35 - alto) * Math.pow(ty, 1.48);
    // En ty=0 (inicio de la cascada), incrustado -0.55 m dentro de la roca de la montaña para eliminar cualquier hueco
    const zIni = col.zTop - 0.55;
    const zPar = zIni + (col.zPie - zIni) * (1 - Math.pow(1 - ty, 1.82));
    let z = zPar;
    if (hayMontanaReal && ty > 0.02) {
      const zW = muestrearZPared(col, ty);
      // Nunca hundido detrás de la montaña ni despegado más allá de 'salto' de la pared rocosa
      const zMin = zW + 0.16 + ty * 0.28;
      const maxVuelo = Math.max(1.3, salto * Math.sin(clamp(ty, 0, 1) * Math.PI * 0.72) + 0.65);
      const zMax = zW + maxVuelo;
      const zObj = clamp(zPar, zMin, zMax);
      const uMez = clamp((ty - 0.02) / 0.12, 0, 1);
      const mez = uMez * uMez * (3 - 2 * uMez);
      z = zPar * (1 - mez) + zObj * mez;
    }
    return { y, z: z + desfaseZ };
  };

  // Paleta de rocas con el color base de la montaña (se colocan ANTES del velo de agua para calcular choques reales)
  const infoMont = colorYPiedraMontana(ctx.esc, el.x || 0, el.z || 0, p, lava);
  const rocaModo = p.rocaModo || (p.rocaPolyHaven ? 'polyhaven' : 'montana');
  const paletaMats = [];
  if (rocaModo === 'polyhaven' && p.rocaPolyHaven) {
    paletaMats.push(crearMaterialPolyHaven(p.rocaPolyHaven, {
      vertexColors: true, roughness: 0.72, normalScale: 1.35, fallbackCategoria: 'roca'
    }));
  } else if (rocaModo === 'piedra' && p.piedra === 'mezcla') {
    const lista = [infoMont.piedraMontana, 'granito', 'musgo', 'gris', 'estratos'].filter((v, i, a) => a.indexOf(v) === i).slice(0, 3);
    for (const pi of lista) paletaMats.push(materialRoca(pi, 2.4, infoMont.colorBase.clone().multiplyScalar(0.92 + rnd() * 0.16)));
  } else if (rocaModo === 'piedra' && p.piedra && p.piedra !== 'auto') {
    paletaMats.push(materialRoca(p.piedra, 2.4, new THREE.Color('#c8cecc')));
    paletaMats.push(materialRoca(p.piedra, 2.8, infoMont.colorBase.clone()));
  } else {
    // Modo 'montana' (por defecto): mismo color base y piedra que la montaña real donde cae la cascada
    paletaMats.push(materialRoca(infoMont.piedraMontana, 2.4, infoMont.colorBase.clone()));
    paletaMats.push(materialRoca(infoMont.piedraMontana, 2.9, infoMont.colorBase.clone().multiplyScalar(0.90)));
    paletaMats.push(materialRoca(infoMont.piedraMontana, 2.1, infoMont.colorBase.clone().multiplyScalar(1.08)));
  }

  const ponerRoca = (forma, v, rx, ry, rz, sx, sy, sz, rotY) => {
    const matR = paletaMats[Math.floor(rnd() * paletaMats.length)];
    const m = new THREE.Mesh(geoRocaForma(forma, v), matR);
    m.position.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    m.rotation.set((rnd() - 0.5) * 0.22, rotY != null ? rotY : rnd() * Math.PI * 2, (rnd() - 0.5) * 0.20);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // Si la cascada es más alta que el terreno local (p.ej. colocada en llano o loma baja),
  // erigir un contrafuerte rocoso macizo anclado hasta el suelo para que el inicio nunca flote en el aire
  if (necesitaContrafuerte) {
    const hBaseAp = Math.min(yPieCentro, tieneTerreno ? terrenoRelY(0, zInicioCentro - 1.5) : 0) - 1.2;
    const hAp = Math.max(2.0, alto - hBaseAp + 0.6);
    const zAp = zInicioCentro - 1.8;
    ponerRoca('risco', 0, 0, hBaseAp, zAp, ancho * 1.18, hAp * 0.62, Math.max(2.6, ancho * 0.58), 0);
    ponerRoca('bloque', 1, -ancho * 0.42, hBaseAp, zAp - 0.3, ancho * 0.65, hAp * 0.92, Math.max(2.4, ancho * 0.52), 0.3);
    ponerRoca('bloque', 2, ancho * 0.42, hBaseAp, zAp - 0.3, ancho * 0.65, hAp * 0.90, Math.max(2.4, ancho * 0.52), -0.3);
  }

  // Helper de contacto garantizado con el suelo (muestrea las 4 esquinas de la huella para no quedar jamás en voladizo)
  const alturaApoyoSuelo = (rx, rz, sx, sz) => {
    if (!tieneTerreno) return 0;
    const dx = Math.max(0.35, sx * 0.45);
    const dz = Math.max(0.35, sz * 0.45);
    return Math.min(
      terrenoRelY(rx, rz),
      terrenoRelY(rx - dx, rz),
      terrenoRelY(rx + dx, rz),
      terrenoRelY(rx, rz - dz),
      terrenoRelY(rx, rz + dz)
    );
  };

  // Helper de anclaje obligatorio en la pared de la montaña:
  // Si la montaña alcanza ryDeseado en la columna rx, empotra la roca en la pared real (sin hueco atrás).
  // Si no alcanza esa altura (o está en terreno llano sin contrafuerte), la baja al suelo real.
  const ponerRocaEnMontana = (forma, v, rx, ryDeseado, sx, sy, sz, opts) => {
    opts = opts || {};
    const yCentroRoca = ryDeseado + sy * 0.25;
    if (tieneTerreno) {
      const hitC = buscarParedEnY(rx, yCentroRoca, zPieCentro + 3.0, zInicioCentro - 18);
      if (hitC.encontrado) {
        // Muestrear también bordes laterales para que ninguna esquina de rocas anchas quede despegada en curvas de ladera
        const dxB = Math.min(2.2, sx * 0.38);
        const hitL = buscarParedEnY(rx - dxB, yCentroRoca, zPieCentro + 3.0, zInicioCentro - 18);
        const hitR = buscarParedEnY(rx + dxB, yCentroRoca, zPieCentro + 3.0, zInicioCentro - 18);
        let zAncla = hitC.z;
        if (hitL.encontrado) zAncla = Math.min(zAncla, hitL.z);
        if (hitR.encontrado) zAncla = Math.min(zAncla, hitR.z);
        // Evitar hundir la roca demasiado si un extremo se sale de una arista estrecha
        zAncla = Math.max(zAncla, hitC.z - Math.max(1.2, sz * 0.85));

        let rz = zAncla - sz * 0.18 + Math.min(0, opts.salienteZ || 0);
        let szFinal = sz;
        // Si se pide que sobresalga hacia el chorro (saliente/terraza), alargar su profundidad hacia atrás
        // hasta quedar empotrada sólidamente dentro de la pared de la montaña
        if (opts.zFrenteObjetivo != null && opts.zFrenteObjetivo > zAncla + 0.15) {
          const zFrente = Math.min(opts.zFrenteObjetivo, zAncla + Math.max(sz * 1.55, 3.8));
          const zFondo = zAncla - Math.max(0.85, sz * 0.50);
          rz = (zFrente + zFondo) * 0.5;
          szFinal = Math.max(sz, (zFrente - zFondo) * 0.78);
        }
        return ponerRoca(forma, v, rx, ryDeseado, rz, sx, sy, szFinal, opts.rotY);
      }
      if (necesitaContrafuerte && Math.abs(rx) <= ancho * 0.95) {
        // Apoyada en el contrafuerte rocoso anclado al suelo
        const rzC = zInicioCentro - 1.15 - sz * 0.1;
        return ponerRoca(forma, v, rx, ryDeseado, rzC, sx, sy, Math.max(sz, 1.5), opts.rotY);
      }
      // Sin pared a esa altura: asentar firmemente sobre el terreno real en esa posición
      const rzFallback = opts.rzFallback != null ? opts.rzFallback : zPieCentro;
      const hSuelo = alturaApoyoSuelo(rx, rzFallback, sx, sz);
      return ponerRoca(forma, v, rx, hSuelo - sy * 0.14, rzFallback, sx, sy, sz, opts.rotY);
    }
    return ponerRoca(forma, v, rx, ryDeseado, opts.rzFallback != null ? opts.rzFallback : -0.6, sx, sy, sz, opts.rotY);
  };

  // Registro de rocas que chocan con la corriente para deformar el velo, generar abanicos y proyectar salpicaduras reales
  const obstaculosAgua = [];
  const registrarObstaculo = (m, tipo, fuerza) => {
    if (!m) return;
    const sx = m.scale.x, sy = m.scale.y, sz = m.scale.z;
    const yCorona = m.position.y + sy * 0.60;
    const zFrente = m.position.z + sz * 0.56;
    const caidaSobreRoca = Math.max(1.2, alto - yCorona);
    obstaculosAgua.push({
      x: m.position.x,
      y: m.position.y + sy * 0.28,
      z: m.position.z,
      rx: sx * 0.86,
      ry: sy * 0.56,
      rz: sz * 0.74,
      yCorona,
      zFrente,
      fuerza: clamp(fuerza, 0.25, 1.25),
      velImpacto: Math.sqrt(caidaSobreRoca),
      tipo
    });
  };

  // 1) Rocas húmedas en contacto estricto con la montaña: labio superior, flancos, salientes y poza
  const cantRocas = p.cantidadRocas == null ? 16 : clamp(Math.round(p.cantidadRocas), 0, 40);
  if (conRocas && cantRocas > 0) {
    const tMin = Math.max(0.25, p.tamMinRocas == null ? 0.75 : p.tamMinRocas);
    const tMax = Math.max(tMin + 0.1, p.tamMaxRocas == null ? 2.6 : p.tamMaxRocas);
    const distModo = p.distribucionRocas || 'natural';
    const disp = clamp(p.dispersionRocas == null ? 1.0 : p.dispersionRocas, 0.4, 2.2);
    const FORMAS_C = ['risco', 'bloque', 'losa', 'canto', 'partida'];

    // Lecho y boca de roca empotrados en el labio superior de la montaña (donde nace el agua)
    const sxLabio = ancho * 0.62;
    const syLabio = Math.max(1.1, tMin * 1.35);
    const szLabio = Math.max(1.8, tMin * 1.8);
    ponerRocaEnMontana('bloque', 0, 0, alto - syLabio * 0.72, sxLabio, syLabio, szLabio, { rotY: 0, salienteZ: -0.35 });
    for (const sxL of [-1, 1]) {
      const rxB = sxL * (ancho * 0.54);
      const scB = Math.max(1.0, (tMin + tMax) * 0.45);
      ponerRocaEnMontana('losa', sxL > 0 ? 1 : 2, rxB, alto - scB * 0.35, scB * 1.15, scB * 0.72, scB * 1.15, { salienteZ: -0.2 });
    }

    // Reparto proporcional de las cantRocas rocas según el modo de distribución
    let nFlancos, nSalientes, nPoza;
    if (distModo === 'bordes') {
      nFlancos = Math.round(cantRocas * 0.72);
      nSalientes = Math.round(cantRocas * 0.08);
      nPoza = Math.max(0, cantRocas - nFlancos - nSalientes);
    } else if (distModo === 'escalonada') {
      nFlancos = Math.round(cantRocas * 0.42);
      nSalientes = Math.round(cantRocas * 0.36);
      nPoza = Math.max(0, cantRocas - nFlancos - nSalientes);
    } else if (distModo === 'caotica') {
      nFlancos = Math.round(cantRocas * 0.38);
      nSalientes = Math.round(cantRocas * 0.24);
      nPoza = Math.max(0, cantRocas - nFlancos - nSalientes);
    } else {
      nFlancos = Math.round(cantRocas * 0.46);
      nSalientes = cantRocas >= 4 ? Math.max(2, Math.round(cantRocas * 0.20)) : Math.round(cantRocas * 0.16);
      nPoza = Math.max(0, cantRocas - nFlancos - nSalientes);
    }

    const tamAzar = (sesgo) => {
      const u = Math.pow(rnd(), sesgo || 1.15);
      return tMin + (tMax - tMin) * u;
    };

    // A) Flancos encauzando el salto — siempre empotrados en la ladera real de la montaña
    for (let k = 0; k < nFlancos; k++) {
      const lado = k % 2 === 0 ? -1 : 1;
      const f = clamp((Math.floor(k / 2) + rnd() * 0.55) / Math.max(1, Math.ceil(nFlancos / 2)), 0, 1);
      const ry = yPieCentro + f * Math.max(0.5, alto - yPieCentro) * 0.94;
      const sepX = ancho * (0.46 + (distModo === 'caotica' ? rnd() * 0.42 : (1 - f) * 0.16 + rnd() * 0.22) * disp);
      const rx = lado * (sepX + 0.30);
      const sc = tamAzar(0.95);
      const esLabio = f > 0.86;
      const forma = esLabio ? 'losa' : FORMAS_C[Math.floor(rnd() * 3)];
      const sx = sc * (0.78 + rnd() * 0.52);
      const sy = sc * (esLabio ? (0.48 + rnd() * 0.35) : (0.95 + rnd() * 0.82));
      const sz = sc * (0.85 + rnd() * 0.55);
      const mFlanco = ponerRocaEnMontana(forma, k % 3, rx, ry, sx, sy, sz, {
        rzFallback: zPieCentro - f * Math.max(1.5, zPieCentro - zInicioCentro)
      });
      // Si el hombro interno de la roca de flanco roza el borde del chorro, provoca espuma y salpicadura lateral
      const bordeInterno = Math.abs(mFlanco.position.x) - mFlanco.scale.x * 0.85;
      if (bordeInterno <= ancho * 0.62) {
        const prox = clamp(0.42 + (ancho * 0.62 - bordeInterno) * 0.34, 0.38, 0.82);
        registrarObstaculo(mFlanco, 'flanco', prox);
      }
    }

    // B) Salientes intermedios / terrazas geológicas sobresaliendo desde la pared de la montaña hacia el chorro
    for (let k = 0; k < nSalientes; k++) {
      const f = 0.18 + ((k + rnd() * 0.55) / Math.max(1, nSalientes)) * 0.64;
      const rx = (rnd() - 0.5) * ancho * (distModo === 'escalonada' ? 0.78 : 0.86) * Math.min(1.18, disp);
      const ptVelo = perfilVelo(rx, clamp(rx / Math.max(1, ancho) + 0.5, 0, 1), f, 0);
      const sc = tamAzar(1.25);
      const sx = sc * (0.95 + rnd() * 0.58);
      const sy = sc * (0.46 + rnd() * 0.42);
      const sz = sc * (0.82 + rnd() * 0.48);
      // Empotrada en la montaña por detrás, pero asomando el frente dentro de la lámina de agua para provocar choque real
      const mSal = ponerRocaEnMontana(k % 2 === 0 ? 'losa' : 'bloque', (k + 1) % 3, rx, ptVelo.y - sy * 0.34, sx, sy, sz, {
        zFrenteObjetivo: ptVelo.z + Math.min(0.42, sz * 0.28),
        rzFallback: ptVelo.z - 0.28
      });
      registrarObstaculo(mSal, 'saliente', 1.0);
    }

    // C) Cantos y bloques alrededor de la poza de impacto — asentados sobre la altura real del suelo
    for (let i = 0; i < nPoza; i++) {
      // Colocar 1-2 rocas justo en la zona de caída frontal para provocar rompiente y dispersión visible en la poza
      const enZonaChoque = nPoza >= 3 && i < Math.min(2, Math.floor(nPoza * 0.4));
      let rx, rz;
      if (enZonaChoque) {
        rx = (i === 0 ? -1 : 1) * ancho * (0.14 + rnd() * 0.24) + (rnd() - 0.5) * 0.35;
        rz = zPieCentro + (rnd() - 0.3) * Math.max(0.9, salto * 0.28);
      } else {
        const ang = -0.35 + ((i + rnd() * 0.7) / Math.max(1, nPoza)) * (Math.PI + 0.7);
        const radX = ancho * (0.46 + rnd() * 0.54 * disp);
        const radZ = Math.max(1.6, ancho * 0.40 + salto * 0.42) * (0.64 + rnd() * 0.52 * disp);
        rx = Math.cos(ang) * radX + (distModo === 'caotica' ? (rnd() - 0.5) * ancho * 0.42 : 0);
        rz = zPieCentro + Math.sin(ang) * radZ;
      }
      const sc = tamAzar(1.35) * (enZonaChoque ? 0.88 : 0.78);
      const sx = sc * (0.85 + rnd() * 0.62);
      const sy = sc * (0.45 + rnd() * 0.52);
      const sz = sc * (0.80 + rnd() * 0.55);
      const hApoyo = alturaApoyoSuelo(rx, rz, sx, sz);
      const forma = FORMAS_C[2 + (Math.floor(rnd() * 3))];
      const mPoza = ponerRoca(forma, i % 3, rx, hApoyo - sy * 0.14, rz, sx, sy, sz);
      if (enZonaChoque || (Math.abs(rx) <= ancho * 0.75 + sx * 0.65 && Math.abs(rz - zPieCentro) <= Math.max(2.6, salto * 0.85) + sz * 0.65)) {
        registrarObstaculo(mPoza, 'poza', enZonaChoque ? 1.05 : 0.72);
      }
    }
  }

  // 2) Velo exterior principal + núcleo interior deformados físicamente alrededor de las rocas de impacto
  const matExt = crearMaterialCascada({ colorHex: p.color, estiloAgua, alto, ancho, lava, bruma, tiempoUniform: ctx.tiempoAgua, capaInterna: false, aguaPolyHaven });
  const veloExt = new THREE.Mesh(geoVeloCascada(ancho, alto, salto, segX, segY, 0, 0.24, perfilVelo, obstaculosAgua), matExt);
  veloExt.renderOrder = 3;
  g.add(veloExt);

  const matInt = crearMaterialCascada({ colorHex: p.color, estiloAgua, alto, ancho: ancho * 0.78, lava, bruma, tiempoUniform: ctx.tiempoAgua, capaInterna: true, aguaPolyHaven });
  const veloInt = new THREE.Mesh(geoVeloCascada(ancho * 0.76, alto * 0.98, salto * 0.82, Math.max(8, Math.round(segX * 0.7)), segY, -0.22, 0.16, perfilVelo, obstaculosAgua), matInt);
  veloInt.renderOrder = 2;
  g.add(veloInt);

  // 2b) Abanicos 3D de dispersión que saltan hacia afuera y a los lados al golpear las rocas salientes
  const geoDisp = construirVelosDispersion(obstaculosAgua, alto, yPieCentro, rnd);
  if (geoDisp) {
    const matDisp = crearMaterialCascada({
      colorHex: p.color,
      estiloAgua,
      alto: Math.max(3, alto * 0.45),
      ancho: Math.max(2, ancho * 0.5),
      lava,
      bruma: Math.max(0.55, bruma),
      tiempoUniform: ctx.tiempoAgua,
      capaInterna: false,
      esDispersion: true,
      aguaPolyHaven
    });
    const veloDisp = new THREE.Mesh(geoDisp, matDisp);
    veloDisp.renderOrder = 4;
    g.add(veloDisp);
  }

  // 3) Poza de impacto en el punto exacto donde cae la cascada sobre el terreno real
  const yPoza = tieneTerreno ? (terrenoRelY(0, zPieCentro + 0.6) + 0.14) : 0.12;
  if (conPoza && !lava) {
    const rPoza = Math.max(ancho * 0.92, salto * 1.05, 3.0);
    const matPoza = crearMaterialPozaEspuma(p.color, estiloAgua, ctx.tiempoAgua, aguaPolyHaven);
    const poza = new THREE.Mesh(new THREE.PlaneGeometry(rPoza * 2.1, rPoza * 1.85).rotateX(-Math.PI / 2), matPoza);
    poza.position.set(0, yPoza, zPieCentro + 0.55);
    poza.renderOrder = 3;
    g.add(poza);
  } else if (conPoza && lava) {
    const rPoza = Math.max(ancho * 0.78, 2.4);
    const pozaLava = new THREE.Mesh(
      new THREE.CircleGeometry(rPoza, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff5a14', transparent: true, opacity: 0.72, depthWrite: false })
    );
    pozaLava.position.set(0, yPoza, zPieCentro + 0.45);
    g.add(pozaLava);
  }

  // 4) Salpicaduras balísticas y spray fino dispersándose desde cada roca golpeada por el agua
  if (obstaculosAgua.length > 0) {
    const pesos = obstaculosAgua.map(o => o.fuerza * (o.tipo === 'saliente' ? 1.55 : (o.tipo === 'poza' ? 1.25 : 0.72)));
    const sumaPesos = pesos.reduce((a, b) => a + b, 0) || 1;
    const elegirObs = () => {
      let r = rnd() * sumaPesos;
      for (let i = 0; i < obstaculosAgua.length; i++) {
        r -= pesos[i];
        if (r <= 0) return obstaculosAgua[i];
      }
      return obstaculosAgua[obstaculosAgua.length - 1];
    };

    // 4a) Gotas balísticas lanzadas en abanico parabólico tras impactar contra la piedra
    const nGotas = Math.min(260, Math.max(75, Math.round(obstaculosAgua.length * 26 * Math.max(0.55, bruma))));
    const posGotas = new Float32Array(nGotas * 3);
    const semGotas = [];
    for (let i = 0; i < nGotas; i++) {
      const o = elegirObs();
      const factorVel = 0.55 + Math.min(1.45, o.velImpacto * 0.25);
      let x0, y0, z0, vx, vy0, vz;
      if (o.tipo === 'poza') {
        // Rompiente radial alrededor de la roca en la poza
        const ang = rnd() * Math.PI * 2;
        const rad = (0.25 + rnd() * 0.65) * Math.max(o.rx, o.rz);
        x0 = o.x + Math.cos(ang) * rad;
        z0 = o.z + Math.sin(ang) * rad;
        y0 = o.yCorona + (rnd() - 0.35) * o.ry * 0.45;
        const vMag = (1.5 + rnd() * 2.5) * factorVel * (lava ? 0.68 : 1.0);
        vx = Math.cos(ang) * vMag * 1.15;
        vz = Math.sin(ang) * vMag * 1.05 + 0.45;
        vy0 = (1.65 + rnd() * 2.45) * factorVel * (lava ? 0.78 : 1.0);
      } else {
        // Impacto aéreo en salientes o flancos: dispersión en abanico hacia los costados (±X), arriba y adelante (+Z)
        const ladoFlanco = o.tipo === 'flanco' ? (o.x >= 0 ? -1 : 1) : 0;
        const ang = o.tipo === 'flanco'
          ? (ladoFlanco * (0.25 + rnd() * 1.15))
          : ((rnd() - 0.5) * Math.PI * 1.18);
        x0 = o.x + Math.sin(ang) * o.rx * (0.35 + rnd() * 0.55);
        y0 = o.yCorona + (rnd() - 0.45) * o.ry * 0.45;
        z0 = o.zFrente + (rnd() - 0.2) * 0.28;
        const vMag = (1.65 + rnd() * 2.65) * factorVel * (lava ? 0.65 : 1.0);
        vx = Math.sin(ang) * vMag * 1.12;
        vz = Math.max(0.35, Math.cos(ang) * vMag * 1.15 + 0.55);
        vy0 = (0.95 + rnd() * 2.25) * factorVel * (lava ? 0.72 : 1.0);
      }
      semGotas.push({
        fase: rnd(),
        vida: 0.48 + rnd() * 0.68,
        x0, y0, z0,
        vx, vy0, vz,
        yMin: yPoza - 0.12
      });
    }
    const geoGotas = new THREE.BufferGeometry();
    geoGotas.setAttribute('position', new THREE.BufferAttribute(posGotas, 3));
    const matGotas = new THREE.PointsMaterial({
      map: texturaGotaSalpicadura(),
      color: lava ? '#ffc44d' : (defEstilo.espuma || '#f5fcff'),
      size: clamp(0.34 + ancho * 0.032, 0.34, 0.78),
      transparent: true,
      opacity: lava ? 0.92 : clamp(0.76 * Math.max(0.55, bruma), 0.45, 0.88),
      depthWrite: false,
      sizeAttenuation: true
    });
    const ptsGotas = new THREE.Points(geoGotas, matGotas);
    ptsGotas.renderOrder = 5;
    ptsGotas.frustumCulled = false;
    const gAcc = lava ? 11.2 : 14.8;
    ptsGotas.userData.animar = (t) => {
      const arr = geoGotas.attributes.position.array;
      for (let i = 0; i < nGotas; i++) {
        const s = semGotas[i];
        const age = ((t / s.vida + s.fase) % 1) * s.vida;
        const py = s.y0 + s.vy0 * age - 0.5 * gAcc * age * age;
        arr[i * 3] = s.x0 + s.vx * age;
        arr[i * 3 + 1] = py < s.yMin ? s.yMin : py;
        arr[i * 3 + 2] = s.z0 + s.vz * age;
      }
      geoGotas.attributes.position.needsUpdate = true;
    };
    ptsGotas.userData.animar(0);
    g.add(ptsGotas);

    // 4b) Nubes locales de spray pulverizado brotando justo de cada impacto contra roca
    if (bruma > 0.05) {
      const nSpray = Math.min(96, Math.max(22, Math.round(obstaculosAgua.length * 10 * bruma)));
      const posSpray = new Float32Array(nSpray * 3);
      const semSpray = [];
      for (let i = 0; i < nSpray; i++) {
        const o = elegirObs();
        const ang = (rnd() - 0.5) * Math.PI * 1.1;
        const fVel = 0.5 + Math.min(1.2, o.velImpacto * 0.22);
        semSpray.push({
          fase: rnd(),
          vida: 0.95 + rnd() * 1.15,
          x0: o.x + (rnd() - 0.5) * o.rx * 0.95,
          y0: o.yCorona + (rnd() - 0.4) * o.ry * 0.4,
          z0: o.zFrente + 0.12,
          vx: Math.sin(ang) * (0.75 + rnd() * 1.35) * fVel,
          vy: (0.25 + rnd() * 1.05) * fVel * (o.tipo === 'poza' ? 1.25 : 0.75),
          vz: (0.65 + rnd() * 1.45) * fVel
        });
      }
      const geoSpray = new THREE.BufferGeometry();
      geoSpray.setAttribute('position', new THREE.BufferAttribute(posSpray, 3));
      const matSpray = new THREE.PointsMaterial({
        map: texturaBruma(),
        color: defEstilo.brumaCol || (lava ? '#ff9d42' : '#eef7fc'),
        size: clamp(1.15 + ancho * 0.14, 1.15, 2.85),
        transparent: true,
        opacity: (lava ? 0.36 : 0.30) * bruma,
        depthWrite: false,
        sizeAttenuation: true
      });
      const ptsSpray = new THREE.Points(geoSpray, matSpray);
      ptsSpray.renderOrder = 4;
      ptsSpray.frustumCulled = false;
      ptsSpray.userData.animar = (t) => {
        const arr = geoSpray.attributes.position.array;
        for (let i = 0; i < nSpray; i++) {
          const s = semSpray[i];
          const u = ((t / s.vida) + s.fase) % 1;
          arr[i * 3] = s.x0 + s.vx * u * 1.6 + Math.sin(t * 1.7 + i) * 0.16 * u;
          arr[i * 3 + 1] = s.y0 + s.vy * u * 1.35 - 0.65 * u * u;
          arr[i * 3 + 2] = s.z0 + s.vz * u * 1.75;
        }
        geoSpray.attributes.position.needsUpdate = true;
      };
      ptsSpray.userData.animar(0);
      g.add(ptsSpray);
    }
  }

  // 5) Nube viva de bruma / spray saliendo de la poza real de impacto
  if (bruma > 0.03) {
    const count = Math.max(24, Math.min(72, Math.round((28 + ancho * 3.5) * bruma)));
    const posArr = new Float32Array(count * 3);
    const semillas = [];
    for (let i = 0; i < count; i++) {
      const x0 = (rnd() - 0.5) * ancho * 1.15;
      const z0 = zPieCentro + (rnd() - 0.25) * Math.max(1.8, salto * 0.55);
      const y0 = tieneTerreno ? (terrenoRelY(x0, z0) + 0.22) : 0.25;
      semillas.push({
        fase: rnd(),
        x0, y0, z0,
        vx: (rnd() - 0.5) * 0.75,
        vy: (0.75 + rnd() * 1.15) * (lava ? 1.4 : (estiloAgua === 'termal' ? 1.35 : 1.0)),
        vz: 0.45 + rnd() * 1.15,
        vida: 1.5 + rnd() * 1.6
      });
    }
    const geoPts = new THREE.BufferGeometry();
    geoPts.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const matPts = new THREE.PointsMaterial({
      map: texturaBruma(),
      color: defEstilo.brumaCol || (lava ? '#ff9d42' : '#eef7fc'),
      size: Math.max(1.6, Math.min(5.2, ancho * 0.48 + 1.2)),
      transparent: true,
      opacity: (lava ? 0.42 : (estiloAgua === 'termal' ? 0.48 : 0.34)) * bruma,
      depthWrite: false,
      sizeAttenuation: true
    });
    const pts = new THREE.Points(geoPts, matPts);
    pts.renderOrder = 4;
    pts.frustumCulled = false;
    pts.userData.animar = (t) => {
      const arr = geoPts.attributes.position.array;
      for (let i = 0; i < count; i++) {
        const s = semillas[i];
        const u = ((t / s.vida) + s.fase) % 1;
        const hMax = Math.min(alto * 0.48, 4.6) * (0.55 + bruma * 0.45);
        arr[i * 3] = s.x0 + s.vx * u * 2.2 + Math.sin(t * 1.3 + i) * 0.25;
        arr[i * 3 + 1] = s.y0 + u * hMax * s.vy * 0.65;
        arr[i * 3 + 2] = s.z0 + s.vz * u * 2.1;
      }
      geoPts.attributes.position.needsUpdate = true;
    };
    pts.userData.animar(0);
    g.add(pts);
  }

  g.userData.sinEscala = true;
  return g;
}

// ---------------------------------------------------------------------------
// 2. CUEVA MULTIBÓVEDA TRANSITABLE REAL (bóvedas curvas, suelos naturales/baldosas, Poly Haven PBR)
// ---------------------------------------------------------------------------
const CACHE_SUELO_CUEVA = new Map();

function crearTexturasSueloProcedural(tipo) {
  if (typeof document === 'undefined') return null;
  const tam = 512;
  const cvC = document.createElement('canvas'); cvC.width = cvC.height = tam;
  const ctxC = cvC.getContext('2d');
  const cvH = document.createElement('canvas'); cvH.width = cvH.height = tam;
  const ctxH = cvH.getContext('2d');
  const rnd = crearRnd(tipo.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 17));

  if (tipo === 'baldosas' || tipo === 'marmol' || tipo === 'losas_enanas') {
    const esMarmol = tipo === 'marmol';
    const esEnana = tipo === 'losas_enanas';
    // Fondo de junta / mortero
    ctxC.fillStyle = esMarmol ? '#4d4a46' : (esEnana ? '#14171c' : '#2a2623');
    ctxC.fillRect(0, 0, tam, tam);
    ctxH.fillStyle = '#141414';
    ctxH.fillRect(0, 0, tam, tam);

    const filas = esMarmol ? 4 : (esEnana ? 4 : 6);
    const cols = esMarmol ? 4 : (esEnana ? 4 : 6);
    const wCel = tam / cols, hCel = tam / filas;
    const junta = esMarmol ? 4 : (esEnana ? 5 : 6);

    for (let fy = 0; fy < filas; fy++) {
      const desp = (!esMarmol && (fy % 2 === 1)) ? wCel * 0.5 : 0;
      for (let fx = -1; fx <= cols; fx++) {
        const x0 = fx * wCel + desp + junta * 0.5;
        const y0 = fy * hCel + junta * 0.5;
        const w = wCel - junta, h = hCel - junta;
        const v = (rnd() - 0.5) * (esMarmol ? 18 : (esEnana ? 20 : 26));
        const r = clamp(Math.round((esMarmol ? 214 : (esEnana ? 74 : 136)) + v), 34, 240);
        const g = clamp(Math.round((esMarmol ? 206 : (esEnana ? 78 : 128)) + v * 0.96), 34, 236);
        const b = clamp(Math.round((esMarmol ? 194 : (esEnana ? 86 : 116)) + v * 0.92), 36, 228);

        ctxC.fillStyle = `rgb(${r},${g},${b})`;
        ctxC.fillRect(x0, y0, w, h);

        // Bisel claro y altura de la losa
        const altLosa = Math.round((esEnana ? 198 : 188) + (rnd() - 0.5) * 24);
        ctxH.fillStyle = `rgb(${altLosa},${altLosa},${altLosa})`;
        ctxH.fillRect(x0 + 2, y0 + 2, w - 4, h - 4);
        ctxH.strokeStyle = 'rgb(110,110,110)';
        ctxH.lineWidth = 3;
        ctxH.strokeRect(x0 + 1, y0 + 1, w - 2, h - 2);

        // Vetas y grano mineral dentro de cada losa
        if (esMarmol) {
          ctxC.save();
          ctxC.beginPath(); ctxC.rect(x0, y0, w, h); ctxC.clip();
          for (let k = 0; k < 5; k++) {
            ctxC.strokeStyle = k % 2 === 0 ? 'rgba(130,118,104,0.28)' : 'rgba(245,240,232,0.34)';
            ctxC.lineWidth = 1.2 + rnd() * 2.4;
            ctxC.beginPath();
            let vx = x0 + rnd() * w, vy = y0;
            ctxC.moveTo(vx, vy);
            for (let s = 1; s <= 4; s++) {
              vx += (rnd() - 0.45) * w * 0.42;
              vy = y0 + (s / 4) * h;
              ctxC.lineTo(vx, vy);
            }
            ctxC.stroke();
          }
          ctxC.restore();
        } else if (esEnana) {
          // Cenefa geométrica tallada en bajorrelieve estilo Khazad-dûm + ligeros reflejos húmedos
          ctxC.strokeStyle = 'rgba(28,32,38,0.58)';
          ctxC.lineWidth = 2;
          ctxC.strokeRect(x0 + 10, y0 + 10, w - 20, h - 20);
          ctxC.strokeStyle = 'rgba(148,158,172,0.22)';
          ctxC.lineWidth = 1;
          ctxC.strokeRect(x0 + 13, y0 + 13, w - 26, h - 26);
          ctxH.strokeStyle = 'rgb(88,88,88)';
          ctxH.lineWidth = 2.5;
          ctxH.strokeRect(x0 + 10, y0 + 10, w - 20, h - 20);
          // Esquinas en rombo enano
          const cr = 7;
          ctxC.fillStyle = 'rgba(122,132,146,0.22)';
          ctxC.fillRect(x0 + 6, y0 + 6, cr, cr);
          ctxC.fillRect(x0 + w - 6 - cr, y0 + h - 6 - cr, cr, cr);
          for (let k = 0; k < 22; k++) {
            const px = x0 + rnd() * w, py = y0 + rnd() * h;
            const rad = 1 + rnd() * 3.5;
            ctxC.fillStyle = rnd() < 0.5 ? 'rgba(18,22,26,0.22)' : 'rgba(165,178,195,0.14)';
            ctxC.fillRect(px, py, rad, rad);
          }
        } else {
          // Desgaste sutil y motas de piedra tallada
          for (let k = 0; k < 28; k++) {
            const px = x0 + rnd() * w, py = y0 + rnd() * h;
            const rad = 1 + rnd() * 4.5;
            ctxC.fillStyle = rnd() < 0.5 ? 'rgba(35,32,28,0.16)' : 'rgba(215,205,190,0.14)';
            ctxC.fillRect(px, py, rad, rad);
          }
        }
      }
    }
  } else if (tipo === 'adoquin') {
    ctxC.fillStyle = '#2d2925';
    ctxC.fillRect(0, 0, tam, tam);
    ctxH.fillStyle = '#222222';
    ctxH.fillRect(0, 0, tam, tam);
    const filas = 10, cols = 8;
    const hCel = tam / filas, wCel = tam / cols;
    for (let fy = 0; fy < filas; fy++) {
      const desp = (fy % 2) * (wCel * 0.5);
      for (let fx = -1; fx <= cols; fx++) {
        const x0 = fx * wCel + desp + 3;
        const y0 = fy * hCel + 3;
        const w = wCel - 6, h = hCel - 6;
        const t = (rnd() - 0.5) * 34;
        const r = clamp(Math.round(118 + t), 55, 185);
        const g = clamp(Math.round(112 + t * 0.94), 52, 178);
        const b = clamp(Math.round(104 + t * 0.88), 48, 170);
        ctxC.fillStyle = `rgb(${r},${g},${b})`;
        ctxC.beginPath(); ctxC.roundRect(x0, y0, w, h, 8); ctxC.fill();
        const ah = Math.round(180 + (rnd() - 0.5) * 36);
        ctxH.fillStyle = `rgb(${ah},${ah},${ah})`;
        ctxH.beginPath(); ctxH.roundRect(x0 + 2, y0 + 2, w - 4, h - 4, 7); ctxH.fill();
      }
    }
  } else if (tipo === 'agua') {
    const gr = ctxC.createLinearGradient(0, 0, tam, tam);
    gr.addColorStop(0, '#133a44');
    gr.addColorStop(0.5, '#194954');
    gr.addColorStop(1, '#11333d');
    ctxC.fillStyle = gr;
    ctxC.fillRect(0, 0, tam, tam);
    ctxH.fillStyle = '#808080';
    ctxH.fillRect(0, 0, tam, tam);
    for (let k = 0; k < 220; k++) {
      const x = rnd() * tam, y = rnd() * tam, r = 6 + rnd() * 24;
      const g2 = ctxH.createRadialGradient(x, y, 1, x, y, r);
      g2.addColorStop(0, 'rgba(205,205,205,0.22)');
      g2.addColorStop(1, 'rgba(128,128,128,0)');
      ctxH.fillStyle = g2;
      ctxH.fillRect(x - r, y - r, r * 2, r * 2);
      ctxC.fillStyle = 'rgba(145,215,225,0.06)';
      ctxC.beginPath(); ctxC.arc(x, y, r * 0.65, 0, Math.PI * 2); ctxC.fill();
    }
  } else {
    // 'tierra' húmeda de caverna con gravilla
    ctxC.fillStyle = '#4e4135';
    ctxC.fillRect(0, 0, tam, tam);
    ctxH.fillStyle = '#7c7c7c';
    ctxH.fillRect(0, 0, tam, tam);
    for (let k = 0; k < 900; k++) {
      const x = rnd() * tam, y = rnd() * tam, r = 2 + rnd() * 11;
      const v = Math.round(62 + rnd() * 48);
      ctxC.fillStyle = `rgba(${v + 12},${v + 2},${v - 8},0.28)`;
      ctxC.beginPath(); ctxC.arc(x, y, r, 0, Math.PI * 2); ctxC.fill();
      const hv = Math.round(90 + rnd() * 110);
      ctxH.fillStyle = `rgba(${hv},${hv},${hv},0.24)`;
      ctxH.beginPath(); ctxH.arc(x, y, r * 0.85, 0, Math.PI * 2); ctxH.fill();
    }
  }

  // Sobel normalMap + roughnessMap + aoMap derivados de cvH
  const hData = ctxH.getImageData(0, 0, tam, tam).data;
  const cvN = document.createElement('canvas'); cvN.width = cvN.height = tam;
  const ctxN = cvN.getContext('2d');
  const imgN = ctxN.createImageData(tam, tam);
  const cvR = document.createElement('canvas'); cvR.width = cvR.height = tam;
  const ctxR = cvR.getContext('2d');
  const imgR = ctxR.createImageData(tam, tam);
  const cvA = document.createElement('canvas'); cvA.width = cvA.height = tam;
  const ctxA = cvA.getContext('2d');
  const imgA = ctxA.createImageData(tam, tam);

  const fuerza = tipo === 'agua' ? 1.15 : (tipo === 'marmol' ? 1.8 : (tipo === 'losas_enanas' ? 3.5 : 3.2));
  const roughBase = tipo === 'agua' ? 0.14 : (tipo === 'marmol' ? 0.34 : (tipo === 'losas_enanas' ? 0.58 : (tipo === 'baldosas' ? 0.74 : (tipo === 'adoquin' ? 0.80 : 0.92))));
  const hAt = (x, y) => hData[(((y + tam) % tam) * tam + ((x + tam) % tam)) * 4] / 255;

  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      const o = (y * tam + x) * 4;
      const h = hAt(x, y);
      const tl = hAt(x - 1, y - 1), t = hAt(x, y - 1), tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y), r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1), b = hAt(x, y + 1), br = hAt(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dx * fuerza, ny = dy * fuerza, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      imgN.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      imgN.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      imgN.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      imgN.data[o + 3] = 255;

      const rg = Math.round(clamp(roughBase + (0.6 - h) * (tipo === 'agua' ? 0.08 : 0.28), 0.08, 0.99) * 255);
      imgR.data[o] = imgR.data[o + 1] = imgR.data[o + 2] = rg;
      imgR.data[o + 3] = 255;

      const ao = Math.round(clamp(0.48 + h * 0.52, 0.35, 1.0) * 255);
      imgA.data[o] = imgA.data[o + 1] = imgA.data[o + 2] = ao;
      imgA.data[o + 3] = 255;
    }
  }
  ctxN.putImageData(imgN, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxA.putImageData(imgA, 0, 0);

  const mk = (cv, esColor) => {
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = esColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  return { map: mk(cvC, true), normalMap: mk(cvN, false), roughnessMap: mk(cvR, false), aoMap: mk(cvA, false), roughBase };
}

const FOTOS_SUELO_CUEVA = {
  empedrado:      { ruta: 'suelo/t08',  fuerza: 4.2, rough: 0.80 }, // Senda empedrada (camino)
  grava:          { ruta: 'suelo/t03',  fuerza: 3.8, rough: 0.88 }, // Camino de grava
  tierra_piedras: { ruta: 'suelo/t07',  fuerza: 3.6, rough: 0.90 }, // Camino de tierra con piedras
  lajas:          { ruta: 'suelo/t09',  fuerza: 4.4, rough: 0.78 }, // Lajas irregulares de piedra
  rocas_sueltas:  { ruta: 'msuelo/t08', fuerza: 4.6, rough: 0.86 }, // Rocas y gravilla de caverna
  losas_enanas:   { ruta: 'msuelo/t01', fuerza: 4.2, rough: 0.76 }, // Losas antiguas desgastadas
  baldosas:       { ruta: 'msuelo/t03', fuerza: 3.8, rough: 0.78 }, // Baldosas agrietadas
  adoquin:        { ruta: 'suelo/t02',  fuerza: 4.0, rough: 0.78 }, // Adoquín de camino
  tierra:         { ruta: 'msuelo/t05', fuerza: 3.6, rough: 0.91 }  // Tierra húmeda y cascotes
};

function derivarPBRDesdeImagen(im, fuerza, roughBase) {
  if (typeof document === 'undefined' || !im) return null;
  const tam = 256;
  const cv = document.createElement('canvas'); cv.width = cv.height = tam;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(im, 0, 0, tam, tam);
  const src = ctx.getImageData(0, 0, tam, tam).data;
  const lum = new Float32Array(tam * tam);
  let minL = 1, maxL = 0;
  for (let i = 0; i < tam * tam; i++) {
    const o = i * 4;
    const l = (src[o] * 0.299 + src[o + 1] * 0.587 + src[o + 2] * 0.114) / 255;
    lum[i] = l;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }
  const invR = 1 / Math.max(0.08, maxL - minL);
  const hAt = (x, y) => (lum[((y + tam) % tam) * tam + ((x + tam) % tam)] - minL) * invR;

  const cvN = document.createElement('canvas'); cvN.width = cvN.height = tam;
  const ctxN = cvN.getContext('2d');
  const imgN = ctxN.createImageData(tam, tam);
  const cvR = document.createElement('canvas'); cvR.width = cvR.height = tam;
  const ctxR = cvR.getContext('2d');
  const imgR = ctxR.createImageData(tam, tam);
  const cvA = document.createElement('canvas'); cvA.width = cvA.height = tam;
  const ctxA = cvA.getContext('2d');
  const imgA = ctxA.createImageData(tam, tam);

  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      const o = (y * tam + x) * 4;
      const h = hAt(x, y);
      const tl = hAt(x - 1, y - 1), t = hAt(x, y - 1), tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y), r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1), b = hAt(x, y + 1), br = hAt(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dx * fuerza, ny = dy * fuerza, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      imgN.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      imgN.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      imgN.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      imgN.data[o + 3] = 255;

      const rg = Math.round(clamp(roughBase + (0.55 - h) * 0.24, 0.25, 0.99) * 255);
      imgR.data[o] = imgR.data[o + 1] = imgR.data[o + 2] = rg;
      imgR.data[o + 3] = 255;

      const ao = Math.round(clamp(0.54 + h * 0.46, 0.42, 1.0) * 255);
      imgA.data[o] = imgA.data[o + 1] = imgA.data[o + 2] = ao;
      imgA.data[o + 3] = 255;
    }
  }
  ctxN.putImageData(imgN, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxA.putImageData(imgA, 0, 0);

  const mk = (c) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  return { normalMap: mk(cvN), roughnessMap: mk(cvR), aoMap: mk(cvA) };
}

function materialFotoSueloCueva(clave, def) {
  const k = 'foto_suelo_' + clave;
  if (CACHE_SUELO_CUEVA.has(k)) return CACHE_SUELO_CUEVA.get(k);
  const base = (typeof globalThis !== 'undefined' && globalThis.MUNDOS_BASE) ? globalThis.MUNDOS_BASE : '';
  const url = base + 'assets/texturas/' + def.ruta + '.jpg';
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: def.rough,
    metalness: 0.03,
    normalScale: new THREE.Vector2(1.25, 1.25),
    aoMapIntensity: 0.68
  });
  const tex = new THREE.TextureLoader().load(url, (loaded) => {
    if (loaded && loaded.image) {
      const pbr = derivarPBRDesdeImagen(loaded.image, def.fuerza, def.rough);
      if (pbr) {
        mat.normalMap = pbr.normalMap;
        mat.roughnessMap = pbr.roughnessMap;
        mat.aoMap = pbr.aoMap;
        mat.needsUpdate = true;
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  mat.map = tex;
  CACHE_SUELO_CUEVA.set(k, mat);
  return mat;
}

function _esSueloAbismo(s) {
  return s === 'abismo_viaducto' || s === 'abismo_colgante' || s === 'abismo_hierro';
}

function _factorAbismoMuestra(m, puentesCueva) {
  if (!m || !puentesCueva || !puentesCueva.length) return { f: 0, prof: 0, puente: null };
  const d = m.dist;
  const smooth = (t) => {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  };
  for (let i = 0; i < puentesCueva.length; i++) {
    const pb = puentesCueva[i];
    const ini = pb.dIni + 0.25;
    const fin = pb.dFin - 0.25;
    if (d <= ini || d >= fin) continue;
    const rampa = Math.min(1.85, (fin - ini) * 0.22);
    const fIn = smooth((d - ini) / Math.max(0.4, rampa));
    const fOut = smooth((fin - d) / Math.max(0.4, rampa));
    const f = Math.min(fIn, fOut);
    if (f > 0.001) return { f, prof: pb.profAbismo || 18, puente: pb };
  }
  return { f: 0, prof: 0, puente: null };
}

function materialSueloCueva(tipo, props, piedra, escalaTex) {
  const t = tipo || 'empedrado';
  if (_esSueloAbismo(t)) return materialRoca(piedra || 'pizarra', Math.max(1.8, (escalaTex || 3.2) * 1.15));
  if (t === 'natural') return materialRoca(piedra, escalaTex);
  if (t === 'polyhaven') {
    const phId = (props && props.sueloPolyHaven) || 'floor_tiles_06';
    return crearMaterialPolyHaven(phId, { vertexColors: true, roughness: 0.82, normalScale: 1.30, fallbackCategoria: 'suelo' });
  }
  if (FOTOS_SUELO_CUEVA[t]) {
    return materialFotoSueloCueva(t, FOTOS_SUELO_CUEVA[t]);
  }
  const clave = 'suelo_' + t;
  if (CACHE_SUELO_CUEVA.has(clave)) return CACHE_SUELO_CUEVA.get(clave);
  const set = crearTexturasSueloProcedural(t);
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    map: set ? set.map : null,
    normalMap: set ? set.normalMap : null,
    normalScale: new THREE.Vector2(t === 'agua' ? 0.55 : 1.15, t === 'agua' ? 0.55 : 1.15),
    roughnessMap: set ? set.roughnessMap : null,
    roughness: set ? set.roughBase : 0.82,
    metalness: t === 'agua' ? 0.22 : (t === 'marmol' ? 0.08 : 0.02),
    aoMap: set ? set.aoMap : null,
    aoMapIntensity: 0.72
  });
  CACHE_SUELO_CUEVA.set(clave, mat);
  return mat;
}

// Respaldo de espina local por si E.calcularEspinaCueva no estuviera cargado
function obtenerEspinaCueva(el) {
  if (E && E.calcularEspinaCueva) return E.calcularEspinaCueva(el, { conEscala: false });
  const p = el.props || {};
  const hw = Math.max(3, p.ancho || 6) * 0.5;
  const al = Math.max(2.5, p.alto || 4.8);
  const fondo = Math.max(6, p.fondo || 18);
  const seg = 16;
  const muestras = [];
  for (let i = 0; i <= seg; i++) {
    const f = i / seg;
    muestras.push({
      x: 0, z: 0.55 - f * (fondo + 0.55), tx: 0, tz: -1, nx: 1, nz: 0,
      halfW: hw * (1 + Math.sin(f * Math.PI) * 0.14), alto: al, dist: f * fondo,
      camIdx: 0, esCuello: i === 0, suelo: p.suelo || 'natural'
    });
  }
  return { muestras, camaras: [{ idx: 0, nombre: 'Bóveda 1', cx: 0, cz: -fondo * 0.5, halfW: hw, alto: al, largo: fondo, theta: 0, distInicio: 0, distFin: fondo, suelo: p.suelo || 'natural' }], longitudTotal: fondo, bocaSalida: muestras[muestras.length - 1] };
}

// Perfil transversal de bóveda compartido entre paredes y nervaduras: 'organica', 'ojival' o 'moria'
function calcularSeccionBoveda(u, wAct, hAct, perfil) {
  const sDist = Math.abs(u - 0.5) * 2; // 0 = clave, 1 = pies de pared
  const lado = u < 0.5 ? -1 : 1;
  if (perfil === 'moria') {
    // Muros verticales monumentales tallados hasta ~62% + hombro biselado + bóveda ojival facetada
    if (sDist >= 0.62) {
      const fPared = clamp((1 - sDist) / 0.38, 0, 1);
      // Ligero retranqueo arquitectónico en la cornisa superior
      const bisel = fPared > 0.84 ? (fPared - 0.84) * 0.22 : 0;
      return { lat: lado * wAct * (1 - bisel), y: fPared * hAct * 0.62 };
    }
    const fArco = clamp(sDist / 0.62, 0, 1); // 0 en la clave, 1 en el hombro
    const lat = lado * wAct * Math.pow(fArco, 0.88) * 0.965;
    const y = hAct * (0.62 + 0.38 * Math.pow(Math.max(0, 1 - fArco), 0.74));
    return { lat, y };
  }
  if (perfil === 'ojival') {
    const fArco = clamp(sDist, 0, 1);
    const lat = lado * wAct * Math.pow(Math.sin(fArco * Math.PI * 0.5), 0.82);
    const y = hAct * Math.pow(Math.max(0, 1 - Math.pow(fArco, 1.55)), 0.72);
    return { lat, y };
  }
  const ang = Math.PI * (1 - u);
  return { lat: Math.cos(ang) * wAct, y: Math.pow(Math.max(0, Math.sin(ang)), 0.84) * hAct };
}

// Paredes y techo abovedado 3D de doble cáscara a lo largo de toda la espina multibóveda, con UVs métricas (sin estiramiento para Poly Haven)
function construirParedesCueva(esp, tunel, semilla, escalaTex, perfilBoveda, puentesCueva) {
  const N = crearRuido3(semilla * 11 + 3);
  const ms = esp.muestras;
  const segV = ms.length - 1;
  const segU = perfilBoveda === 'moria' ? 20 : 18; // arco desde pie izquierdo (-halfW) pasando por la clave hasta pie derecho (+halfW)
  const esc = Math.max(1.2, escalaTex || 3.2);
  const totDist = Math.max(1, esp.longitudTotal);
  const esMoria = perfilBoveda === 'moria';

  const pos = [], col = [], uv = [], idx = [];

  const puntoArco = (m, iv, u, exterior, ab) => {
    const fz = clamp(m.dist / totDist, 0, 1);
    const espPared = clamp(m.halfW * 0.34, 1.15, 2.8);
    const wAct = m.halfW + (exterior ? espPared : 0);
    const hAct = m.alto + (exterior ? espPared * 0.90 : 0);

    const sec = calcularSeccionBoveda(u, wAct, hAct, perfilBoveda || 'organica');
    const lat = sec.lat;
    let y = sec.y;
    const esFalda = u < 0.04 || u > 0.96;
    // Baja las faldas para encajar por debajo del suelo sin rendijas (y desploma paredes dentro del abismo)
    if (esFalda) {
      y -= exterior ? 1.35 : 0.42;
      if (ab && ab.f > 0.005) y -= ab.f * (ab.prof + 2.4);
    }

    let px = m.x + m.nx * lat;
    let pz = m.z + m.nz * lat;

    // Relieve rocoso 3D (muy contenido y cincelado en Moria; más orgánico en cuevas naturales)
    const fBoca = tunel ? Math.sin(clamp(fz, 0, 1) * Math.PI) : clamp(fz * 4.5, 0.22, 1);
    const factorRuido = esMoria ? (exterior ? 0.55 : 0.16) : 1.0;
    const amp = (exterior ? 0.50 : 0.30) * (0.45 + 0.55 * fBoca) * factorRuido;
    const rn1 = N(px * 0.23, y * 0.25, pz * 0.23);
    const rn2 = N(px * 0.23 + 11.7, y * 0.25, pz * 0.23 - 5.3);
    const rLat = rn1 * amp * Math.min(2.0, m.halfW * 0.32);
    const rY = rn2 * amp * Math.min(1.5, m.alto * 0.24);
    px += m.nx * rLat;
    pz += m.nz * rLat;
    y = esFalda ? y : Math.max(-0.25, y + rY);
    return { x: px, y, z: pz };
  };

  const agregarCascara = (exterior) => {
    const baseV = pos.length / 3;
    const stride = segU + 1;
    for (let iv = 0; iv <= segV; iv++) {
      const m = ms[iv];
      const ab = _factorAbismoMuestra(m, puentesCueva);
      const fz = clamp(m.dist / totDist, 0, 1);
      const distBoca = tunel ? Math.min(fz, 1 - fz) * 2 : fz;
      // Penumbra cálida moderada que mantiene visibles las texturas Poly Haven en toda la cueva
      const luzInt = exterior ? 0.94 : (0.96 - 0.16 * Math.pow(clamp(distBoca * 1.1, 0, 1), 0.72));
      let sArc = 0;
      let prev = null;
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const pt = puntoArco(m, iv, u, exterior, ab);
        if (prev) sArc += Math.hypot(pt.x - prev.x, pt.y - prev.y, pt.z - prev.z);
        prev = pt;
        pos.push(pt.x, pt.y, pt.z);
        uv.push(sArc / esc, m.dist / esc);
        const varC = 0.94 + N(pt.x * 0.45, pt.y * 0.45, pt.z * 0.45) * 0.12;
        // Sutil oclusión ambiental en las uniones de pared con el suelo y oscurecimiento al caer al abismo
        const esFalda = u < 0.04 || u > 0.96;
        const aoPie = esFalda && ab.f > 0.01
          ? clamp(0.88 - ab.f * 0.62, 0.20, 0.88)
          : ((u < 0.12 || u > 0.88) ? 0.88 : 1.0);
        const cf = clamp(luzInt * varC * aoPie, esFalda && ab.f > 0.1 ? 0.18 : 0.58, 1.06);
        col.push(cf, cf * 0.99, cf * 0.97);
      }
    }
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = baseV + iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        // Exterior apunta hacia afuera (+Y en la clave); interior apunta hacia adentro (-Y en la clave)
        if (exterior) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
    return { baseV, stride };
  };

  const tInt = agregarCascara(false);
  const tExt = agregarCascara(true);

  // Anillos de unión sólidos en boca frontal (y boca de salida si es túnel)
  const coserAnillo = (iv, invertir) => {
    const oInt = tInt.baseV + iv * tInt.stride;
    const oExt = tExt.baseV + iv * tExt.stride;
    for (let iu = 0; iu < segU; iu++) {
      const a = oInt + iu, b = a + 1;
      const c = oExt + iu, d = c + 1;
      if (invertir) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  };
  coserAnillo(0, false);
  if (tunel) {
    coserAnillo(segV, true);
  } else {
    const mLast = ms[segV];
    const cerrarFondo = (baseRow, invertir, empuje, brillo) => {
      const cIdx = pos.length / 3;
      const cx = mLast.x + mLast.tx * empuje;
      const cy = mLast.alto * 0.44;
      const cz = mLast.z + mLast.tz * empuje;
      pos.push(cx, cy, cz);
      uv.push(mLast.halfW / esc, (mLast.dist + empuje) / esc);
      col.push(brillo, brillo * 0.98, brillo * 0.96);
      for (let iu = 0; iu < segU; iu++) {
        const a = baseRow + iu, b = a + 1;
        if (invertir) idx.push(cIdx, a, b);
        else idx.push(cIdx, b, a);
      }
    };
    cerrarFondo(tInt.baseV + segV * tInt.stride, false, 1.35, 0.78);
    cerrarFondo(tExt.baseV + segV * tExt.stride, true, 2.8, 0.88);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return asegurarUV2(geo);
}

// Suelo transitable independiente por cámara: texturas reales de caminos/caverna, relieve orgánico irregular, abismos profundos y piedras sueltas en los bordes
function construirSueloCueva(esp, semilla, escalaTex, props, piedra, puentesCueva) {
  const N = crearRuido3(semilla * 17 + 9);
  const rnd = crearRnd(semilla * 43 + 19);
  const ms = esp.muestras;
  const segV = ms.length - 1;
  const segF = 14;
  const esc = Math.max(1.2, escalaTex || 3.2);
  const totDist = Math.max(1, esp.longitudTotal);

  const pos = [], col = [], uv = [];
  const stride = segF + 1;

  for (let iv = 0; iv <= segV; iv++) {
    const m = ms[iv];
    const ab = _factorAbismoMuestra(m, puentesCueva);
    const fz = clamp(m.dist / totDist, 0, 1);
    const luz = 0.96 - 0.10 * Math.pow(clamp(fz, 0, 1), 0.75);
    const tipoS = m.suelo || 'empedrado';
    const esAgua = tipoS === 'agua';
    const esMarmol = tipoS === 'marmol';
    const esAbismo = _esSueloAbismo(tipoS);
    const esRustico = esAbismo || tipoS === 'natural' || tipoS === 'grava' || tipoS === 'tierra' || tipoS === 'tierra_piedras' || tipoS === 'rocas_sueltas';
    const wSuelo = m.halfW + 0.65; // se mete bajo las paredes para evitar juntas abiertas

    for (let iu = 0; iu <= segF; iu++) {
      const t = iu / segF; // 0 = izquierda (-w), 1 = derecha (+w)
      const lat = (t * 2 - 1) * wSuelo;
      const px = m.x + m.nx * lat;
      const pz = m.z + m.nz * lat;
      const absCentro = Math.abs(t - 0.5) * 2;
      const borde = Math.pow(absCentro, 2.5);
      // Ruido multiescala para romper cualquier sensación de plano artificial
      const nMacro = N(px * 0.16, 0.3, pz * 0.16);
      const nMed = N(px * 0.44 + 7.1, 0.8, pz * 0.44 - 3.9);
      const nFino = N(px * 0.95 - 2.3, 1.4, pz * 0.95 + 5.7);
      const onda = nMacro * 0.55 + nMed * 0.32 + nFino * 0.13;

      let py = 0.02;
      if (ab.f > 0.005) {
        // Sima rocosa profunda bajo el puente: acantilado abrupto al borde y garganta escarpada en el fondo
        const caida = ab.f * ab.prof;
        const relieveAbismo = (nMacro * 1.15 + nMed * 0.65) * ab.f + borde * 2.1 * ab.f;
        py = 0.02 - caida + relieveAbismo;
      } else if (esAgua) {
        py = -0.02 + borde * 0.18 + Math.max(0, nMed) * borde * 0.08;
      } else if (esMarmol) {
        py = 0.025 + borde * 0.07 + onda * 0.028;
      } else if (esRustico) {
        // Suelo irregular de caverna/senda: ligero desgaste en el centro y lomos rocosos hacia las paredes
        const sendaDesg = (1 - Math.min(1, absCentro * 1.4)) * -0.035;
        py = 0.03 + sendaDesg + borde * (0.24 + Math.max(0, nMed) * 0.14) + onda * (0.11 + borde * 0.07);
      } else {
        // Empedrado / lajas / adoquín / losas desgastadas: asentamiento irregular y bordes rotos hacia la roca
        const sendaDesg = (1 - Math.min(1, absCentro * 1.35)) * -0.02;
        py = 0.025 + sendaDesg + borde * (0.17 + Math.max(0, nMed) * 0.10) + onda * (0.068 + borde * 0.05);
      }
      pos.push(px, py, pz);

      // Ligera distorsión orgánica de UV en suelos rústicos/empedrados para evitar mosaico repetitivo
      const warpUV = esAgua || esMarmol ? 0 : (esRustico ? 0.22 : 0.11);
      const uVal = px / esc + (warpUV ? nMacro * warpUV : 0);
      const vVal = (pz + (ab.f > 0.01 ? py * 0.65 : 0)) / esc + (warpUV ? nMed * warpUV : 0);
      uv.push(uVal, vVal);

      // Variación cromática orgánica por vértice: tierra, humedad y oscuridad abisal profunda
      const aoBorde = 1 - borde * 0.24;
      const aoProf = ab.f > 0.005 ? clamp(1 - ab.f * 0.76, 0.18, 1.0) : 1.0;
      const mancha = 0.88 + nMacro * 0.12 + nMed * 0.07;
      const calidez = (nMacro * 0.5 + 0.5) * 0.05;
      const cf = clamp(luz * aoBorde * aoProf * mancha, ab.f > 0.1 ? 0.14 : 0.44, 1.04);
      col.push(
        clamp(cf * (1.0 + calidez), 0.12, 1.05),
        clamp(cf * (0.985 + calidez * 0.4), 0.12, 1.04),
        clamp(cf * (0.955 - calidez * 0.5), 0.13, 1.02)
      );
    }
  }

  // Agrupa los triángulos de cada franja según el tipo de suelo de su cámara
  const grupos = new Map();
  for (let iv = 0; iv < segV; iv++) {
    const tipoS = ms[iv].suelo || 'empedrado';
    let arr = grupos.get(tipoS);
    if (!arr) { arr = []; grupos.set(tipoS, arr); }
    for (let iu = 0; iu < segF; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      arr.push(a, b, c, b, d, c);
    }
  }

  const idxFinal = [];
  const materiales = [];
  const geo = new THREE.BufferGeometry();
  let matIdx = 0;
  for (const [tipoS, lista] of grupos.entries()) {
    const start = idxFinal.length;
    for (let k = 0; k < lista.length; k++) idxFinal.push(lista[k]);
    geo.addGroup(start, lista.length, matIdx++);
    materiales.push(materialSueloCueva(tipoS, props, piedra, esc));
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idxFinal);
  geo.computeVertexNormals();
  asegurarUV2(geo);

  // Piedras sueltas, cascotes y lajas bajas en los bordes y rincones (1 solo draw call InstancedMesh, 100% caminable por encima)
  let piedras = null;
  const matrices = [];
  const coloresP = [];
  const mTmp = new THREE.Matrix4();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const pTmp = new THREE.Vector3();
  const sTmp = new THREE.Vector3();
  const cTmp = new THREE.Color();

  for (let iv = 1; iv < segV; iv++) {
    const m = ms[iv];
    if (m.suelo === 'agua' || _factorAbismoMuestra(m, puentesCueva).f > 0.04) continue;
    const nPiedras = m.halfW > 7 ? 3 : 2;
    for (let k = 0; k < nPiedras; k++) {
      if (matrices.length >= 220) break;
      if (rnd() > 0.72) continue;
      const lado = rnd() < 0.5 ? -1 : 1;
      // Mayor densidad junto a los zócalos de la pared, algunas aisladas más adentro
      const enOrilla = rnd() < 0.78;
      const fracLat = enOrilla ? (0.72 + rnd() * 0.27) : (0.35 + rnd() * 0.36);
      const lat = lado * m.halfW * fracLat;
      const px = m.x + m.nx * lat + (rnd() - 0.5) * 1.1;
      const pz = m.z + m.nz * lat + (rnd() - 0.5) * 1.1;
      const rx = enOrilla ? (0.18 + rnd() * 0.42) : (0.10 + rnd() * 0.22);
      const rz = rx * (0.68 + rnd() * 0.62);
      const ry = enOrilla ? (0.06 + rnd() * 0.14) : (0.03 + rnd() * 0.06);
      pTmp.set(px, ry * 0.38, pz);
      eTmp.set((rnd() - 0.5) * 0.28, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.28);
      qTmp.setFromEuler(eTmp);
      sTmp.set(rx, ry, rz);
      mTmp.compose(pTmp, qTmp, sTmp);
      matrices.push(mTmp.clone());
      const v = 0.62 + rnd() * 0.34;
      cTmp.setRGB(v, v * (0.96 + rnd() * 0.03), v * (0.91 + rnd() * 0.05));
      coloresP.push(cTmp.clone());
    }
  }
  if (matrices.length) {
    const geoPiedra = geoRocaForma(1, 0, semilla * 71 + 3);
    const matPiedra = materialRoca(piedra || 'granito', 1.4);
    piedras = new THREE.InstancedMesh(geoPiedra, matPiedra, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      piedras.setMatrixAt(i, matrices[i]);
      piedras.setColorAt(i, coloresP[i]);
    }
    piedras.instanceMatrix.needsUpdate = true;
    if (piedras.instanceColor) piedras.instanceColor.needsUpdate = true;
    piedras.receiveShadow = true;
  }

  return { geo, material: materiales.length === 1 ? materiales[0] : materiales, piedras };
}

// ---------------------------------------------------------------------------
// 2b. ANTORCHAS Y BRASEROS HIPERREALISTAS (hierro forjado, brasas, llama GLSL volumétrica, chispas y luz parpadeante)
// ---------------------------------------------------------------------------
let TEX_HALO_FUEGO = null;
function texturaHaloFuego() {
  if (TEX_HALO_FUEGO) return TEX_HALO_FUEGO;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255,244,195,0.95)');
  g.addColorStop(0.28, 'rgba(255,162,48,0.58)');
  g.addColorStop(0.62, 'rgba(225,72,14,0.20)');
  g.addColorStop(1.0, 'rgba(180,30,0,0.0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return (TEX_HALO_FUEGO = t);
}

let TEX_CHISPA = null;
function texturaChispa() {
  if (TEX_CHISPA) return TEX_CHISPA;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255,252,225,1)');
  g.addColorStop(0.35, 'rgba(255,180,55,0.9)');
  g.addColorStop(0.75, 'rgba(235,75,15,0.35)');
  g.addColorStop(1.0, 'rgba(180,30,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return (TEX_CHISPA = t);
}

let GEO_LLAMA_VOL = null;
function geoLlamaVolumetrica() {
  if (GEO_LLAMA_VOL) return GEO_LLAMA_VOL;
  // 3 planos cruzados (0°, 60°, 120°) subdivididos en altura para que la llama tenga volumen real desde cualquier ángulo
  const pos = [], uv = [], idx = [];
  const segY = 7;
  let vOff = 0;
  for (let p = 0; p < 3; p++) {
    const ang = (p * Math.PI) / 3;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY;
      // Silueta de gota de fuego: ancha en base-media y afinada en punta
      const halfW = 0.5 * Math.sin(Math.pow(v, 0.65) * Math.PI * 0.94 + 0.14) * (1 - v * 0.25);
      for (let ix = 0; ix <= 1; ix++) {
        const s = ix === 0 ? -1 : 1;
        pos.push(s * halfW * ca, v, s * halfW * sa);
        uv.push(ix, v);
      }
    }
    for (let iy = 0; iy < segY; iy++) {
      const a = vOff + iy * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    vOff += (segY + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return (GEO_LLAMA_VOL = g);
}

const MAT_HIERRO_FORJADO = new THREE.MeshStandardMaterial({ color: '#222429', metalness: 0.84, roughness: 0.42 });
const MAT_BRONCE_ENANO = new THREE.MeshStandardMaterial({ color: '#6b5638', metalness: 0.76, roughness: 0.36 });
const MAT_MADERA_QUEMADA = new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.94, metalness: 0.02 });
const MAT_TELA_ACEITE = new THREE.MeshStandardMaterial({ color: '#241712', roughness: 0.96, metalness: 0.0 });
const MAT_PIEDRA_PEDESTAL = new THREE.MeshStandardMaterial({ color: '#4c5159', roughness: 0.84, metalness: 0.05 });

function crearMaterialLlamaReal(colorHex, fase, tiempoUniform) {
  const cMid = new THREE.Color(colorHex || '#ff8a24');
  const cTip = cMid.clone().multiplyScalar(0.55);
  cTip.r = Math.min(1, cTip.r * 1.35);
  const cCore = cMid.clone().lerp(new THREE.Color('#fffbe0'), 0.78);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTiempo: tiempoUniform || { value: 0 },
      uFase: { value: fase || 0 },
      uCore: { value: cCore },
      uMid: { value: cMid },
      uTip: { value: cTip }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTiempo;
      uniform float uFase;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float h = uv.y;
        float t = uTiempo * 7.5 + uFase;
        // Oscilación orgánica de la lengua de fuego con el aire
        float swayX = (sin(t + h * 4.8) * 0.10 + sin(t * 1.83 - h * 7.2) * 0.055) * h * h;
        float swayZ = (cos(t * 1.17 + h * 4.3) * 0.09 + cos(t * 2.11 - h * 6.5) * 0.045) * h * h;
        p.x += swayX;
        p.z += swayZ;
        p.y *= 0.93 + 0.11 * sin(t * 1.45 + uFase * 2.1);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTiempo;
      uniform float uFase;
      uniform vec3 uCore;
      uniform vec3 uMid;
      uniform vec3 uTip;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float x = (vUv.x - 0.5) * 2.0; // -1..1
        float y = vUv.y;               // 0..1
        float t = uTiempo * 4.2 + uFase;

        float n1 = vnoise(vec2(x * 2.8 + sin(t * 0.7) * 0.3, y * 4.2 - t * 1.9));
        float n2 = vnoise(vec2(x * 5.6 - t * 0.4, y * 8.4 - t * 3.4));
        float turb = n1 * 0.65 + n2 * 0.35;

        // Forma esculpida de la llama: base redonda, cuerpo estrechándose y lenguas vivas arriba
        float ancho = mix(0.86, 0.12, pow(y, 0.85)) + (turb - 0.48) * 0.48 * smoothstep(0.12, 0.95, y);
        float d = abs(x) / max(0.08, ancho);
        float baseFade = smoothstep(0.0, 0.14, y);
        float topFade = 1.0 - smoothstep(0.62, 1.0, y + (0.5 - turb) * 0.28);
        float mask = smoothstep(1.0, 0.18, d) * baseFade * topFade;
        if (mask < 0.02) discard;

        // Temperatura del fuego: núcleo blanco-dorado en base/centro -> naranja vivo -> puntas carmesí
        float calor = smoothstep(0.76, 0.08, y) * smoothstep(0.75, 0.0, d) + turb * 0.18;
        vec3 col = mix(uTip, uMid, smoothstep(0.12, 0.56, calor));
        col = mix(col, uCore, smoothstep(0.58, 0.96, calor));
        float brillo = 1.15 + 0.25 * sin(uTiempo * 13.0 + uFase * 3.0);
        gl_FragColor = vec4(col * brillo, clamp(mask * 0.96, 0.0, 1.0));
      }
    `
  });
}

// Construye un conjunto de antorcha o brasero realista (reutilizable dentro de cuevas y como elemento independiente 'antorcha')
function construirModeloAntorcha(opts) {
  opts = opts || {};
  const estilo = opts.estilo || 'pared'; // 'pared' | 'pie' | 'brasero' | 'pilar_moria'
  const colorLlama = opts.colorLlama || '#ff8a24';
  const tam = clamp(opts.tam == null ? 1.0 : opts.tam, 0.35, 3.5);
  const fase = opts.fase || 0;
  const tiempoUniform = opts.tiempoUniform || null;
  const incluirLuz = opts.incluirLuz !== false;
  const incluirChispas = opts.incluirChispas !== false;

  const grp = new THREE.Group();
  const brilloVis = clamp(opts.brilloVisual == null ? 1.0 : opts.brilloVisual, 0.0, 2.0);
  const matBrasa = new THREE.MeshStandardMaterial({
    color: '#3a1206', emissive: new THREE.Color(colorLlama).lerp(new THREE.Color('#ff3204'), 0.55),
    emissiveIntensity: 2.0 * clamp(brilloVis, 0, 1.4), roughness: 0.72
  });

  let yFuego = 1.45, zFuego = 0, wLlama = 0.34, hLlama = 0.62;

  if (estilo === 'pared') {
    // Placa de hierro forjado anclada al muro + brazo diagonal + aro sujetador + mango quemado + jaula de fuego
    const placa = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.44, 0.05), MAT_HIERRO_FORJADO);
    placa.position.set(0, 0, 0.02);
    const brazo = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.36, 6), MAT_HIERRO_FORJADO);
    brazo.position.set(0, -0.05, 0.16);
    brazo.rotation.x = Math.PI * 0.32;
    const aro = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.015, 6, 12), MAT_HIERRO_FORJADO);
    aro.position.set(0, 0.08, 0.25);
    aro.rotation.x = Math.PI * 0.5 - 0.32;

    const palo = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.032, 0.86, 8), MAT_MADERA_QUEMADA);
    palo.position.set(0, 0.12, 0.27);
    palo.rotation.x = 0.32;

    // Cabeza envuelta en tela aceitada + jaula de hierro + brasas
    const cabeza = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.054, 0.22, 8), MAT_TELA_ACEITE);
    cabeza.position.set(0, 0.46, 0.38);
    cabeza.rotation.x = 0.32;
    const aroTop = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.014, 6, 10), MAT_HIERRO_FORJADO);
    aroTop.position.set(0, 0.54, 0.41);
    aroTop.rotation.x = Math.PI * 0.5 + 0.32;
    const brasa = new THREE.Mesh(new THREE.DodecahedronGeometry(0.078, 0), matBrasa);
    brasa.position.set(0, 0.55, 0.42);
    brasa.scale.set(1.0, 0.78, 1.0);

    grp.add(placa, brazo, aro, palo, cabeza, aroTop, brasa);
    yFuego = 0.55; zFuego = 0.42; wLlama = 0.34; hLlama = 0.62;
  } else if (estilo === 'brasero' || estilo === 'pilar_moria') {
    let yBase = 0;
    if (estilo === 'pilar_moria') {
      // Pedestal octogonal escalonado estilo enano de Moria
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.30, 1.18), MAT_PIEDRA_PEDESTAL);
      p1.position.y = 0.15;
      const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.92, 8), MAT_PIEDRA_PEDESTAL);
      p2.position.y = 0.76;
      const banda = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.50, 0.10, 8), MAT_BRONCE_ENANO);
      banda.position.y = 1.14;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.18, 1.04), MAT_PIEDRA_PEDESTAL);
      cap.position.y = 1.28;
      p1.castShadow = p2.castShadow = cap.castShadow = true;
      p1.receiveShadow = p2.receiveShadow = cap.receiveShadow = true;
      grp.add(p1, p2, banda, cap);
      yBase = 1.36;
    } else {
      // 4 patas forjadas angulares con aro de refuerzo
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) * 0.5 + Math.PI * 0.25;
        const pata = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.88, 0.07), MAT_HIERRO_FORJADO);
        pata.position.set(Math.cos(a) * 0.34, 0.42, Math.sin(a) * 0.34);
        pata.rotation.set(-Math.sin(a) * 0.16, 0, Math.cos(a) * 0.16);
        pata.castShadow = true;
        grp.add(pata);
      }
      const aroInf = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 6, 8), MAT_BRONCE_ENANO);
      aroInf.rotation.x = Math.PI * 0.5;
      aroInf.position.y = 0.38;
      grp.add(aroInf);
      yBase = 0.76;
    }
    // Cuenco octogonal de hierro forjado con borde en bronce y montón de brasas ardientes
    const cuenco = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.34, 0.34, 8), MAT_HIERRO_FORJADO);
    cuenco.position.y = yBase + 0.16;
    cuenco.castShadow = true; cuenco.receiveShadow = true;
    const borde = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.036, 6, 8), MAT_BRONCE_ENANO);
    borde.rotation.x = Math.PI * 0.5;
    borde.position.y = yBase + 0.33;
    const brasas = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 1), matBrasa);
    brasas.scale.set(1.08, 0.42, 1.08);
    brasas.position.y = yBase + 0.31;
    grp.add(cuenco, borde, brasas);
    yFuego = yBase + 0.33; zFuego = 0; wLlama = 0.76; hLlama = 1.18;
  } else {
    // 'pie': antorcha alta de pie en hierro forjado con trípode y cesto de fuego
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.12, 8), MAT_HIERRO_FORJADO);
    base.position.y = 0.06;
    const asta = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 1.65, 8), MAT_MADERA_QUEMADA);
    asta.position.y = 0.92;
    asta.castShadow = true;
    const anillo = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 6, 10), MAT_BRONCE_ENANO);
    anillo.rotation.x = Math.PI * 0.5;
    anillo.position.y = 1.66;
    const cesto = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.09, 0.28, 8, 1, true), MAT_HIERRO_FORJADO);
    cesto.position.y = 1.80;
    const brasa = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), matBrasa);
    brasa.position.y = 1.82;
    brasa.scale.set(1.0, 0.75, 1.0);
    grp.add(base, asta, anillo, cesto, brasa);
    yFuego = 1.83; zFuego = 0; wLlama = 0.42; hLlama = 0.74;
  }

  // Llama volumétrica GLSL animada
  const matLlama = crearMaterialLlamaReal(colorLlama, fase, tiempoUniform);
  const llama = new THREE.Mesh(geoLlamaVolumetrica(), matLlama);
  llama.position.set(0, yFuego - 0.03, zFuego);
  const escLlama = brilloVis <= 0.02 ? 0.001 : clamp(0.45 + 0.55 * Math.sqrt(brilloVis), 0.35, 1.45);
  llama.scale.set(wLlama * escLlama, hLlama * escLlama, wLlama * escLlama);
  llama.visible = brilloVis > 0.02;
  llama.renderOrder = 5;
  grp.add(llama);

  // Halo atmosférico suave alrededor del fuego
  const texHalo = texturaHaloFuego();
  let halo = null;
  if (texHalo) {
    const matHalo = new THREE.SpriteMaterial({
      map: texHalo, color: colorLlama, transparent: true, opacity: 0.48 * clamp(brilloVis, 0, 1.4),
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    halo = new THREE.Sprite(matHalo);
    halo.position.set(0, yFuego + hLlama * 0.38, zFuego);
    halo.scale.set(wLlama * 3.1 * escLlama, hLlama * 2.1 * escLlama, 1);
    halo.visible = brilloVis > 0.02;
    halo.renderOrder = 4;
    grp.add(halo);
  }

  // Chispas ascendentes individuales (si se piden para antorcha suelta)
  let chispasAnim = null;
  if (incluirChispas) {
    const nCh = estilo === 'brasero' || estilo === 'pilar_moria' ? 14 : 8;
    const posCh = new Float32Array(nCh * 3);
    const semCh = [];
    const rndC = crearRnd(Math.round(fase * 997 + 19));
    for (let i = 0; i < nCh; i++) {
      semCh.push({
        f0: rndC(),
        r: (0.04 + rndC() * (wLlama * 0.42)),
        ang: rndC() * 6.283,
        vel: 0.65 + rndC() * 0.75,
        hMax: hLlama * (1.6 + rndC() * 1.4),
        giro: (rndC() - 0.5) * 3.2
      });
    }
    const geoCh = new THREE.BufferGeometry();
    geoCh.setAttribute('position', new THREE.BufferAttribute(posCh, 3));
    const matCh = new THREE.PointsMaterial({
      map: texturaChispa(), color: colorLlama, size: 0.14 * tam,
      transparent: true, opacity: 0.92, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    const ptsCh = new THREE.Points(geoCh, matCh);
    ptsCh.position.set(0, yFuego, zFuego);
    ptsCh.renderOrder = 6;
    ptsCh.frustumCulled = false;
    grp.add(ptsCh);
    chispasAnim = (t) => {
      const a = geoCh.attributes.position.array;
      for (let i = 0; i < nCh; i++) {
        const s = semCh[i];
        const u = (t * s.vel + s.f0) % 1;
        const ang = s.ang + u * s.giro;
        const rad = s.r * (0.6 + u * 1.5);
        a[i * 3] = Math.cos(ang) * rad;
        a[i * 3 + 1] = u * s.hMax;
        a[i * 3 + 2] = Math.sin(ang) * rad;
      }
      geoCh.attributes.position.needsUpdate = true;
    };
    chispasAnim(0);
  }

  let luz = null;
  const intBase = opts.intensidad != null ? opts.intensidad : 6.0;
  const intLuz = intBase * 5.6;
  if (incluirLuz && intBase > 0.01) {
    luz = new THREE.PointLight(colorLlama, intLuz, Math.max(24, (opts.alcance || 28) * 1.25), 1.30);
    luz.position.set(0, yFuego + hLlama * 0.55, zFuego);
    grp.add(luz);
  }

  grp.scale.setScalar(tam);
  const animar = (t) => {
    if (!tiempoUniform) matLlama.uniforms.uTiempo.value = t;
    const flick = 0.88 + Math.sin(t * 9.3 + fase) * 0.08 + Math.sin(t * 17.7 + fase * 1.7) * 0.05 + Math.cos(t * 27.1 + fase * 2.3) * 0.025;
    matBrasa.emissiveIntensity = (brilloVis <= 0.02 ? 0.05 : (1.95 + flick * 0.75) * clamp(brilloVis, 0.2, 1.7));
    if (halo && halo.visible) {
      halo.material.opacity = clamp((0.44 + flick * 0.18) * clamp(brilloVis, 0, 1.4), 0.0, 0.78);
      halo.scale.set(wLlama * escLlama * (3.0 + flick * 0.45), hLlama * escLlama * (1.95 + flick * 0.35), 1);
    }
    if (luz) luz.intensity = intLuz * flick;
    if (chispasAnim) chispasAnim(t);
  };
  return { grupo: grp, animar, matLlama, puntoFuegoLocal: { x: 0, y: (yFuego + hLlama * 0.4) * tam, z: zFuego * tam } };
}

export function crearAntorchaReal(el, ctx) {
  const p = el.props || {};
  const fase = ((el.x || 0) * 0.37 + (el.z || 0) * 0.71) % 10;
  const res = construirModeloAntorcha({
    estilo: p.estilo || 'pie',
    colorLlama: p.colorLlama || '#ff8a24',
    tam: p.tam == null ? 1.0 : p.tam,
    intensidad: p.intensidad == null ? 6.5 : p.intensidad,
    alcance: p.alcance == null ? 26 : p.alcance,
    incluirLuz: true,
    incluirChispas: p.chispas !== false,
    fase,
    tiempoUniform: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null
  });
  res.grupo.userData.animar = res.animar;
  res.animar(0);
  return res.grupo;
}

// ---------------------------------------------------------------------------
// 2c. GOTAS DE AGUA CAYENDO DEL TECHO CON ANILLOS DE SALPICADURA EN EL SUELO (InstancedMesh sin GC)
// ---------------------------------------------------------------------------
let TEX_ONDA_GOTA = null;
function texturaOndaGota() {
  if (TEX_ONDA_GOTA) return TEX_ONDA_GOTA;
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, 128, 128);
  const dibAnillo = (r, w, a) => {
    c.beginPath();
    c.arc(64, 64, r, 0, Math.PI * 2);
    c.strokeStyle = `rgba(215,244,255,${a})`;
    c.lineWidth = w;
    c.stroke();
  };
  dibAnillo(54, 4.5, 0.85);
  dibAnillo(38, 2.8, 0.50);
  dibAnillo(22, 1.8, 0.25);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return (TEX_ONDA_GOTA = t);
}

const _m4Gota = new THREE.Matrix4();
const _vPosGota = new THREE.Vector3();
const _qIdentGota = new THREE.Quaternion();
const _vEscGota = new THREE.Vector3();
const _colGota = new THREE.Color();

function crearSistemaGotasCueva(esp, perfilBoveda, intensidad, semilla, puentesCueva) {
  const ms = esp.muestras;
  if (!ms || ms.length < 3) return null;
  const rnd = crearRnd(semilla * 211 + 83);
  const nGotas = clamp(Math.round(esp.longitudTotal * 1.15 * clamp(intensidad || 0.6, 0.1, 1.6)), 14, 130);

  const gotas = [];
  for (let i = 0; i < nGotas; i++) {
    const m = ms[Math.min(ms.length - 2, Math.max(1, Math.floor((0.05 + rnd() * 0.90) * ms.length)))];
    const ab = _factorAbismoMuestra(m, puentesCueva);
    const uLat = 0.16 + rnd() * 0.68;
    const sec = calcularSeccionBoveda(uLat, m.halfW * 0.92, m.alto * 0.95, perfilBoveda || 'organica');
    const wx = m.x + m.nx * sec.lat;
    const wz = m.z + m.nz * sec.lat;
    const yTop = Math.max(2.2, sec.y - 0.15);
    const esAgua = m.suelo === 'agua';
    const ySuelo = ab.f > 0.15 ? (-ab.prof * ab.f + 0.5) : (esAgua ? 0.04 : 0.055);
    const tCaida = Math.sqrt((2 * Math.max(1.5, yTop - ySuelo)) / 9.8);
    const periodo = 1.6 + tCaida + rnd() * 3.4;
    gotas.push({
      x: wx, z: wz, yTop, ySuelo, tCaida, periodo,
      fase: rnd() * periodo,
      esAgua: esAgua && ab.f <= 0.15,
      enAbismo: ab.f > 0.15,
      radioGota: 0.026 + rnd() * 0.018
    });
  }

  // 1) Malla instanciada de gotas alargadas con brillo especular de agua
  const geoGota = new THREE.SphereGeometry(1, 6, 5);
  geoGota.scale(0.62, 1.75, 0.62);
  const matGota = new THREE.MeshStandardMaterial({
    color: '#d8f4ff', emissive: '#4d92b0', emissiveIntensity: 0.35,
    roughness: 0.06, metalness: 0.12, transparent: true, opacity: 0.84
  });
  const imGotas = new THREE.InstancedMesh(geoGota, matGota, nGotas);
  imGotas.frustumCulled = false;
  imGotas.renderOrder = 4;

  // 2) Anillos de salpicadura en el suelo al impactar cada gota
  const geoOnda = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5);
  const matOnda = new THREE.MeshBasicMaterial({
    map: texturaOndaGota(), color: '#d8f6ff', transparent: true, opacity: 0.72,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  const imOndas = new THREE.InstancedMesh(geoOnda, matOnda, nGotas);
  imOndas.frustumCulled = false;
  imOndas.renderOrder = 3;

  const grp = new THREE.Group();
  grp.add(imGotas, imOndas);

  const animar = (t) => {
    for (let i = 0; i < nGotas; i++) {
      const g = gotas[i];
      const tc = (t + g.fase) % g.periodo;
      const tHinchar = 0.38;
      const tImpacto = tHinchar + g.tCaida;
      const durOnda = g.esAgua ? 0.85 : 0.48;

      if (tc < tHinchar) {
        // La gota se forma y cuelga un instante en la punta de la bóveda/estalactita
        const u = tc / tHinchar;
        const sc = g.radioGota * (0.45 + 0.65 * u);
        _vPosGota.set(g.x, g.yTop - u * 0.08, g.z);
        _vEscGota.set(sc, sc * (0.85 + 0.45 * u), sc);
        _m4Gota.compose(_vPosGota, _qIdentGota, _vEscGota);
        imGotas.setMatrixAt(i, _m4Gota);
      } else if (tc < tImpacto) {
        // Caída libre acelerada por gravedad (9.8 m/s²), estirándose con la velocidad
        const tf = tc - tHinchar;
        const y = Math.max(g.ySuelo, g.yTop - 0.08 - 4.9 * tf * tf);
        const vel = 9.8 * tf;
        const estiro = 1.0 + Math.min(3.8, vel * 0.26);
        _vPosGota.set(g.x, y, g.z);
        _vEscGota.set(g.radioGota * 0.88, g.radioGota * estiro, g.radioGota * 0.88);
        _m4Gota.compose(_vPosGota, _qIdentGota, _vEscGota);
        imGotas.setMatrixAt(i, _m4Gota);
      } else {
        _vPosGota.set(g.x, -999, g.z);
        _vEscGota.set(0.0001, 0.0001, 0.0001);
        _m4Gota.compose(_vPosGota, _qIdentGota, _vEscGota);
        imGotas.setMatrixAt(i, _m4Gota);
      }

      // Onda concéntrica de salpicadura en el suelo tras el impacto (oculta si cae al abismo)
      const to = tc - tImpacto;
      if (!g.enAbismo && to >= 0 && to < durOnda) {
        const u = to / durOnda;
        const rMax = g.esAgua ? 0.92 : 0.44;
        const rad = 0.07 + rMax * Math.pow(u, 0.65);
        _vPosGota.set(g.x, g.ySuelo, g.z);
        _vEscGota.set(rad, 1, rad);
        _m4Gota.compose(_vPosGota, _qIdentGota, _vEscGota);
        imOndas.setMatrixAt(i, _m4Gota);
        const fade = (1 - u) * (1 - u);
        _colGota.setRGB(fade * 0.85, fade * 0.96, fade);
        imOndas.setColorAt(i, _colGota);
      } else {
        _vPosGota.set(g.x, -999, g.z);
        _vEscGota.set(0.0001, 0.0001, 0.0001);
        _m4Gota.compose(_vPosGota, _qIdentGota, _vEscGota);
        imOndas.setMatrixAt(i, _m4Gota);
      }
    }
    imGotas.instanceMatrix.needsUpdate = true;
    imOndas.instanceMatrix.needsUpdate = true;
    if (imOndas.instanceColor) imOndas.instanceColor.needsUpdate = true;
  };
  animar(0);
  return { grupo: grp, animar };
}

// ---------------------------------------------------------------------------
// 2d. FLORA DE CUEVA (helechos de gruta, hierba húmeda de grieta y musgo frondoso — 1 solo draw call InstancedMesh)
// ---------------------------------------------------------------------------
let _texHierbaCuevaCompartida = null;

function crearHierbasCueva(esp, columnasGeneradas, tunel, densidad, semilla, tiempoUniform, puentesCueva) {
  const L = typeof window !== 'undefined' ? window.PraderaAtlasLib : null;
  if (!L || typeof L.crearCapaPradera !== 'function') return null;
  const ms = esp && esp.muestras;
  if (!ms || ms.length < 2) return null;

  const dens = clamp(densidad == null ? 0.75 : densidad, 0, 1.8);
  if (dens <= 0.02) return null;

  const rnd = crearRnd(semilla * 173 + 61);
  const insts = [];
  const MAX_INST = Math.min(540, Math.max(80, Math.round(esp.longitudTotal * 3.4 * dens)));

  const empujar = (x, y, z, sx, sy, rotY, tiltX, tiltZ, cellIdx, r, g, b, conCompaneras = true) => {
    if (insts.length >= MAX_INST) return;
    insts.push({ x, y, z, sx, sy, rotY, tiltX, tiltZ, cellIdx, r, g, b });
    // Agrupar 1–2 matas satélite más bajas junto a la principal para formar corros naturales de helechos y musgo 3D
    if (conCompaneras && sx >= 0.45 && insts.length < MAX_INST) {
      const nComp = sx > 0.78 && rnd() < 0.65 ? 2 : (rnd() < 0.72 ? 1 : 0);
      for (let c = 0; c < nComp && insts.length < MAX_INST; c++) {
        const angC = rnd() * Math.PI * 2;
        const distC = (0.30 + rnd() * 0.42) * sx;
        const escC = sx * (0.56 + rnd() * 0.28);
        const syC = sy * (0.52 + rnd() * 0.30);
        const briC = 0.88 + rnd() * 0.20;
        insts.push({
          x: x + Math.cos(angC) * distC,
          y: y - 0.01,
          z: z + Math.sin(angC) * distC,
          sx: escC,
          sy: syC,
          rotY: rnd() * Math.PI * 2,
          tiltX: tiltX + (rnd() - 0.5) * 0.08,
          tiltZ: tiltZ + (rnd() - 0.5) * 0.08,
          cellIdx: (cellIdx + c + 1) & 3,
          r: r * briC,
          g: g * briC,
          b: b * briC
        });
      }
    }
  };

  const segV = ms.length - 1;
  // 1) Boca de entrada (y salida si es túnel): frondosos helechos 3D y musgo alcanzando la luz exterior
  const poblarBoca = (iInicio, dir) => {
    const pasos = Math.min(7, segV);
    for (let k = 0; k < pasos; k++) {
      const iv = clamp(iInicio + dir * k, 0, segV);
      const m = ms[iv];
      if (_factorAbismoMuestra(m, puentesCueva).f > 0.05) continue;
      const luzBoca = 1.0 - k / pasos;
      const nLado = Math.max(1, Math.round((2.4 + luzBoca * 2.6) * dens));
      for (const lado of [-1, 1]) {
        for (let j = 0; j < nLado; j++) {
          const fracLat = 0.62 + rnd() * 0.36;
          const lat = lado * m.halfW * fracLat;
          const px = m.x + m.nx * lat + (rnd() - 0.5) * 1.1;
          const pz = m.z + m.nz * lat + (rnd() - 0.5) * 1.1;
          const yBase = m.suelo === 'agua' ? 0.02 : (0.01 + Math.max(0, fracLat - 0.72) * 0.22);
          const sc = (0.72 + luzBoca * 0.58 + rnd() * 0.35);
          const sy = sc * (0.85 + rnd() * 0.38);
          const rCell = rnd();
          const cellIdx = rCell < 0.38 ? 0 : (rCell < 0.72 ? 1 : (rCell < 0.88 ? 2 : 3));
          const bri = 0.82 + luzBoca * 0.24 + rnd() * 0.16;
          empujar(
            px, yBase, pz, sc, sy, rnd() * Math.PI * 2,
            (rnd() - 0.5) * 0.18, -lado * (0.08 + rnd() * 0.14),
            cellIdx, bri * (0.94 + luzBoca * 0.08), bri * 1.04, bri * 0.88
          );
        }
      }
    }
  };
  poblarBoca(0, 1);
  if (tunel) poblarBoca(segV, -1);

  // 2) Zócalos de paredes, orillas de bóvedas con agua y grietas laterales entre las piedras del suelo
  for (let iv = 2; iv < segV; iv++) {
    const m = ms[iv];
    if (_factorAbismoMuestra(m, puentesCueva).f > 0.05) continue;
    const esAgua = m.suelo === 'agua';
    const esIrregular = ['empedrado', 'lajas', 'grava', 'tierra_piedras', 'rocas_sueltas', 'losas_enanas', 'tierra', 'natural'].includes(m.suelo || 'empedrado');
    const probPared = (esAgua ? 0.92 : 0.68) * Math.min(1.25, dens);
    for (const lado of [-1, 1]) {
      if (rnd() > probPared) continue;
      // Racimo de 1–3 matas junto al zócalo rocoso
      const nRac = esAgua ? (1 + (rnd() < 0.72 ? 1 : 0) + (rnd() < 0.45 ? 1 : 0)) : (1 + (rnd() < 0.48 ? 1 : 0));
      const baseLat = lado * m.halfW * (esAgua ? (0.80 + rnd() * 0.16) : (0.75 + rnd() * 0.20));
      const cx = m.x + m.nx * baseLat;
      const cz = m.z + m.nz * baseLat;
      for (let k = 0; k < nRac; k++) {
        const px = cx + (rnd() - 0.5) * 1.25;
        const pz = cz + (rnd() - 0.5) * 1.25;
        const yBase = esAgua ? 0.03 : (0.01 + rnd() * 0.08);
        const sc = (esAgua ? 0.78 : 0.56) + rnd() * (esAgua ? 0.52 : 0.44);
        const sy = sc * (0.80 + rnd() * 0.40);
        const rC = rnd();
        // Junto al agua predominan los helechos (0 y 3); en pared seca, hierba de grieta (1) y musgo (2)
        const cellIdx = esAgua
          ? (rC < 0.48 ? 0 : (rC < 0.72 ? 3 : (rC < 0.88 ? 2 : 1)))
          : (rC < 0.30 ? 0 : (rC < 0.62 ? 1 : (rC < 0.86 ? 2 : 3)));
        const bri = (esAgua ? 0.78 : 0.70) + rnd() * 0.22;
        empujar(
          px, yBase, pz, sc, sy, rnd() * Math.PI * 2,
          (rnd() - 0.5) * 0.16, -lado * (0.06 + rnd() * 0.14),
          cellIdx, bri * 0.90, bri * 1.05, bri * 0.92
        );
      }
    }

    // Pequeños brotes de grieta entre adoquines/lajas/grava (a los lados de la senda central)
    if (!esAgua && esIrregular && rnd() < 0.48 * dens) {
      const lado = rnd() < 0.5 ? -1 : 1;
      const lat = lado * m.halfW * (0.28 + rnd() * 0.44);
      const px = m.x + m.nx * lat + (rnd() - 0.5) * 0.9;
      const pz = m.z + m.nz * lat + (rnd() - 0.5) * 0.9;
      const sc = 0.34 + rnd() * 0.26;
      const sy = sc * (0.72 + rnd() * 0.32);
      const cellIdx = rnd() < 0.58 ? 1 : 2;
      const bri = 0.68 + rnd() * 0.22;
      empujar(
        px, -0.01, pz, sc, sy, rnd() * Math.PI * 2,
        (rnd() - 0.5) * 0.12, (rnd() - 0.5) * 0.12,
        cellIdx, bri * 0.92, bri * 1.02, bri * 0.86
      );
    }
  }

  // 3) Matas de helechos y musgo abrazando la base de las columnas interiores
  if (columnasGeneradas && columnasGeneradas.length) {
    for (let ci = 0; ci < columnasGeneradas.length; ci++) {
      const col = columnasGeneradas[ci];
      const nCol = Math.max(1, Math.round((1.5 + rnd() * 2.0) * dens));
      for (let k = 0; k < nCol; k++) {
        const ang = rnd() * Math.PI * 2;
        const rad = (col.radio || 0.7) * (1.15 + rnd() * 0.55);
        const px = col.x + Math.cos(ang) * rad;
        const pz = col.z + Math.sin(ang) * rad;
        const sc = 0.48 + rnd() * 0.40;
        const sy = sc * (0.82 + rnd() * 0.36);
        const rC = rnd();
        const cellIdx = rC < 0.36 ? 0 : (rC < 0.68 ? 2 : (rC < 0.88 ? 1 : 3));
        const bri = 0.72 + rnd() * 0.22;
        empujar(
          px, 0.0, pz, sc, sy, rnd() * Math.PI * 2,
          Math.sin(ang) * 0.10, -Math.cos(ang) * 0.10,
          cellIdx, bri * 0.92, bri * 1.04, bri * 0.90
        );
      }
    }
  }

  if (!insts.length) return null;

  const optsCapa = {
    sinFadeDistancia: true,
    castShadow: false,
    swayAmp: 0.026
  };
  if (_texHierbaCuevaCompartida) optsCapa.texCompartida = _texHierbaCuevaCompartida;
  const mesh = L.crearCapaPradera(
    THREE,
    'hierbaCueva',
    insts.length,
    { uTime: tiempoUniform || { value: 0 } },
    null,
    optsCapa
  );
  if (!_texHierbaCuevaCompartida && mesh.userData && mesh.userData.atlasTex) {
    _texHierbaCuevaCompartida = mesh.userData.atlasTex;
  }

  const m4 = new THREE.Matrix4();
  const posV = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const scV = new THREE.Vector3();
  const colV = new THREE.Color();
  const aCellArr = mesh.geometry.attributes.aCell.array;

  for (let i = 0; i < insts.length; i++) {
    const it = insts[i];
    eul.set(it.tiltX, it.rotY, it.tiltZ);
    q.setFromEuler(eul);
    m4.compose(posV.set(it.x, it.y, it.z), q, scV.set(it.sx, it.sy, it.sx));
    mesh.setMatrixAt(i, m4);
    colV.setRGB(it.r, it.g, it.b);
    mesh.setColorAt(i, colV);
    aCellArr[i * 2] = it.cellIdx & 1;
    aCellArr[i * 2 + 1] = it.cellIdx < 2 ? 1 : 0;
  }
  mesh.count = insts.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.geometry.attributes.aCell.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'HierbasCueva';
  return mesh;
}

export function crearCuevaReal(el, ctx) {
  const p = el.props || {};
  const tunel = !!p.tunel;
  const semilla = p.semilla || 1;
  const piedra = piedraDeBioma(ctx.esc, p.piedra);
  const escalaTex = Math.max(1.2, p.escalaTex || 3.2);
  const iluminacion = p.iluminacion || 'antorchas';
  const perfilBoveda = p.perfilBoveda || 'organica';
  const esMoria = perfilBoveda === 'moria' || p.detallesPared === 'moria' || p.columnas === 'moria';
  const rnd = crearRnd(semilla * 97 + Math.round((el.x || 0) * 7 + (el.z || 0) * 13));

  const esp = obtenerEspinaCueva(el);
  const puentesCueva = (E && E.calcularPuentesCueva) ? E.calcularPuentesCueva(el, esp) : [];
  const g = new THREE.Group();
  const animadores = [];

  // Material de paredes: cualquier textura PBR de Poly Haven o piedra local del bioma
  const paredModo = p.paredModo || (p.paredPolyHaven ? 'polyhaven' : 'piedra');
  const matPared = (paredModo === 'polyhaven' && p.paredPolyHaven)
    ? crearMaterialPolyHaven(p.paredPolyHaven, { vertexColors: true, roughness: 0.88, normalScale: 1.35, fallbackCategoria: 'roca' })
    : materialRoca(piedra, escalaTex);
  const matRocaBoca = materialRoca(piedra, 2.8);

  // 1) Paredes y techo abovedado 3D (doble cáscara con perfil orgánica / ojival / Moria, UVs métricas y faldas abisales)
  const geoParedes = construirParedesCueva(esp, tunel, semilla, escalaTex, perfilBoveda, puentesCueva);
  const mallaParedes = new THREE.Mesh(geoParedes, matPared);
  mallaParedes.castShadow = true;
  mallaParedes.receiveShadow = true;
  g.add(mallaParedes);

  // 2) Suelo transitable independiente (y simas profundas bajo puentes y viaductos subterráneos)
  const sueloRes = construirSueloCueva(esp, semilla, escalaTex, p, piedra, puentesCueva);
  const mallaSuelo = new THREE.Mesh(sueloRes.geo, sueloRes.material);
  mallaSuelo.castShadow = false;
  mallaSuelo.receiveShadow = true;
  g.add(mallaSuelo);
  if (sueloRes.piedras) g.add(sueloRes.piedras);

  // 2b) Puentes y viaductos interiores cruzando los abismos subterráneos + bruma y resplandor abisal
  if (puentesCueva.length) {
    const texBrumaAb = texturaBruma();
    for (let pi = 0; pi < puentesCueva.length; pi++) {
      const pb = puentesCueva[pi];
      const puenteObj = crearPuenteColganteReal({
        id: (el.id || 'cue') + '_pb_' + pb.camIdx,
        props: {
          estilo: pb.estilo,
          ancho: pb.ancho,
          largo: pb.largo,
          flecha: pb.flecha,
          maderaPolyHaven: 'dark_wood',
          piedraPolyHaven: (paredModo === 'polyhaven' && p.paredPolyHaven) ? p.paredPolyHaven : (pb.estilo === 'piedra_enana' ? 'medieval_blocks_05' : 'stone_wall'),
          antorchas: true,
          sinLuzPropia: true,
          balanceo: pb.estilo !== 'piedra_enana',
          semilla: semilla + pb.camIdx * 17 + 5
        }
      }, ctx);
      puenteObj.position.set(pb.cx, 0.04, pb.cz);
      puenteObj.rotation.y = pb.rotY;
      g.add(puenteObj);
      if (puenteObj.userData && typeof puenteObj.userData.animar === 'function') {
        animadores.push(puenteObj.userData.animar);
      }

      // Atmósfera del abismo profundo bajo el puente (niebla fría o grieta incandescente en puente de hierro)
      const esFuegoAbismo = pb.suelo === 'abismo_hierro';
      const yFondoAb = -pb.profAbismo + 2.2;
      const wAb = Math.max(pb.ancho * 2.4, ((pb.pIni.halfW + pb.pFin.halfW) * 0.92));
      const lAb = Math.max(pb.largo * 0.92, 6);
      const planoAb = new THREE.Mesh(
        new THREE.PlaneGeometry(wAb, lAb).rotateX(-Math.PI * 0.5),
        new THREE.MeshBasicMaterial({
          color: esFuegoAbismo ? '#381108' : '#08131d',
          transparent: true,
          opacity: esFuegoAbismo ? 0.78 : 0.84,
          depthWrite: false
        })
      );
      planoAb.position.set(pb.cx, yFondoAb, pb.cz);
      planoAb.rotation.y = pb.rotY;
      planoAb.renderOrder = 2;
      g.add(planoAb);

      // Brumas ascendentes dentro de la sima para percibir la caída vertical al cruzar
      const brumas = [];
      const nBrumas = 6;
      const dirX = Math.sin(pb.rotY), dirZ = Math.cos(pb.rotY);
      const latX = Math.cos(pb.rotY), latZ = -Math.sin(pb.rotY);
      for (let bi = 0; bi < nBrumas; bi++) {
        const spMat = new THREE.SpriteMaterial({
          map: texBrumaAb,
          color: esFuegoAbismo ? '#c84b18' : '#3a627a',
          transparent: true,
          opacity: esFuegoAbismo ? 0.24 : 0.22,
          depthWrite: false,
          blending: esFuegoAbismo ? THREE.AdditiveBlending : THREE.NormalBlending
        });
        const sp = new THREE.Sprite(spMat);
        const fL = (bi / Math.max(1, nBrumas - 1) - 0.5) * lAb * 0.72;
        const fW = (rnd() - 0.5) * wAb * 0.45;
        const y0 = -pb.profAbismo * (0.45 + rnd() * 0.35);
        const escB = Math.max(5.5, pb.ancho * (1.7 + rnd() * 0.9));
        sp.scale.set(escB, escB * 0.62, 1);
        sp.position.set(pb.cx + dirX * fL + latX * fW, y0, pb.cz + dirZ * fL + latZ * fW);
        sp.renderOrder = 3;
        g.add(sp);
        brumas.push({ sp, y0, fase: bi * 1.37 + pi, amp: 1.1 + rnd() * 0.9 });
      }
      animadores.push((t) => {
        for (let bi = 0; bi < brumas.length; bi++) {
          const b = brumas[bi];
          b.sp.position.y = b.y0 + Math.sin(t * 0.55 + b.fase) * b.amp;
        }
      });

      // Resplandor sutil que sube desde el fondo de la sima e ilumina la cara inferior del viaducto
      const luzAbismo = new THREE.PointLight(
        esFuegoAbismo ? '#ff5518' : '#2a7da8',
        esFuegoAbismo ? 28 : 16,
        Math.max(22, pb.profAbismo * 1.45),
        1.5
      );
      luzAbismo.position.set(pb.cx, -pb.profAbismo * 0.58, pb.cz);
      g.add(luzAbismo);
      if (esFuegoAbismo) {
        animadores.push((t) => {
          luzAbismo.intensity = 28 * (0.86 + Math.sin(t * 3.1 + pi * 2.0) * 0.14);
        });
      }
    }
  }

  // Material de piedra tallada para detalles arquitectónicos y portada de Moria
  const matTallado = p.detallePolyHaven
    ? crearMaterialPolyHaven(p.detallePolyHaven, { vertexColors: true, roughness: 0.84, normalScale: 1.3, fallbackCategoria: 'piedra' })
    : (p.columnaPolyHaven
      ? crearMaterialPolyHaven(p.columnaPolyHaven, { vertexColors: true, roughness: 0.84, normalScale: 1.3, fallbackCategoria: 'piedra' })
      : (paredModo === 'polyhaven' && p.paredPolyHaven ? matPared : matRocaBoca));

  // 3) Marco de boca: Puertas monumentales talladas estilo Moria (Puertas de Durin) o arco rocoso natural
  const enmarcarBoca = (mBoca, avance) => {
    const nArco = 9;
    for (let i = 0; i < nArco; i++) {
      const t = i / (nArco - 1);
      const ang = Math.PI * (1 - t);
      const lat = Math.cos(ang) * (mBoca.halfW * (esMoria ? 1.24 : 1.12) + 0.5);
      const ry = Math.max(0.1, Math.sin(ang) * (mBoca.alto * (esMoria ? 1.08 : 0.98) + 0.45));
      const av = avance + (rnd() - 0.5) * 0.85;
      const rx = mBoca.x + mBoca.nx * lat + mBoca.tx * av;
      const rz = mBoca.z + mBoca.nz * lat + mBoca.tz * av;
      const sc = Math.max(1.2, mBoca.halfW * 0.44) * (0.78 + rnd() * 0.48);
      const m = new THREE.Mesh(geoRocaForma(i === 0 || i === nArco - 1 ? 'bloque' : 'risco', i % 3), matRocaBoca);
      m.position.set(rx, ry, rz);
      m.scale.set(sc * 1.05, sc * (i === 0 || i === nArco - 1 ? 1.18 : 0.78), sc * 1.12);
      m.rotation.set((rnd() - 0.5) * 0.35, rnd() * 6.28, (rnd() - 0.5) * 0.30);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }

    if (esMoria) {
      // Portada monumental tallada en la roca (estilo Puertas de Durin)
      const grpPort = new THREE.Group();
      grpPort.position.set(mBoca.x + mBoca.tx * (avance - 0.15), 0, mBoca.z + mBoca.tz * (avance - 0.15));
      grpPort.rotation.y = Math.atan2(-mBoca.tx, mBoca.tz);
      const wP = mBoca.halfW;
      const hP = mBoca.alto;
      const wJamba = clamp(wP * 0.24, 1.1, 2.2);
      const hJamba = hP * 0.72;
      for (const sx of [-1, 1]) {
        const jamba = new THREE.Mesh(
          prepararGeoDetalle(new THREE.BoxGeometry(wJamba, hJamba, 1.65).translate(0, hJamba * 0.5, 0), escalaTex * 0.65, 0.88),
          matTallado
        );
        jamba.position.set(sx * (wP + wJamba * 0.42), 0, 0);
        jamba.castShadow = true; jamba.receiveShadow = true;
        // Basa y capitel escalonados de la jamba
        const basaJ = new THREE.Mesh(
          prepararGeoDetalle(new THREE.BoxGeometry(wJamba * 1.28, 0.75, 2.05).translate(0, 0.375, 0), escalaTex * 0.6, 0.84),
          matTallado
        );
        basaJ.position.set(sx * (wP + wJamba * 0.42), 0, 0);
        const capJ = new THREE.Mesh(
          prepararGeoDetalle(new THREE.BoxGeometry(wJamba * 1.32, 0.65, 2.15).translate(0, hJamba + 0.25, 0), escalaTex * 0.6, 0.90),
          matTallado
        );
        capJ.position.set(sx * (wP + wJamba * 0.42), 0, 0);
        grpPort.add(jamba, basaJ, capJ);
      }
      // Dintel escalonado + frontón trapezoidal + clave tallada + línea rúnica plateada sutil
      const dintel = new THREE.Mesh(
        prepararGeoDetalle(new THREE.BoxGeometry(wP * 2 + wJamba * 2.5, 1.25, 1.95), escalaTex * 0.7, 0.88),
        matTallado
      );
      dintel.position.set(0, hP * 0.98, 0);
      dintel.castShadow = true; dintel.receiveShadow = true;
      const clave = new THREE.Mesh(
        prepararGeoDetalle(new THREE.BoxGeometry(wJamba * 1.1, 1.75, 2.25), escalaTex * 0.6, 0.94),
        matTallado
      );
      clave.position.set(0, hP * 1.02, 0.12);
      const matRuna = new THREE.MeshStandardMaterial({
        color: '#9ad8ff', emissive: '#4da8e8', emissiveIntensity: 0.75, roughness: 0.28, metalness: 0.4
      });
      const lineaRuna = new THREE.Mesh(new THREE.BoxGeometry(wP * 1.85, 0.08, 0.08), matRuna);
      lineaRuna.position.set(0, hP * 0.96, 1.0);
      grpPort.add(dintel, clave, lineaRuna);
      g.add(grpPort);
    }
  };
  enmarcarBoca(esp.muestras[0], -0.15);
  if (tunel && esp.bocaSalida) enmarcarBoca(esp.bocaSalida, 0.20);

  // 4) Estalactitas en el techo y estalagmitas en los bordes de todas las bóvedas (dejando libre el paso central)
  if (p.estalactitas !== false) {
    const ms = esp.muestras;
    const nEst = clamp(Math.round(esp.longitudTotal * (esMoria ? 0.75 : 1.35)), 12, 96);
    const geoCono = new THREE.ConeGeometry(1, 1, 6, 1);
    const colEst = new Float32Array(geoCono.attributes.position.count * 3).fill(0.62);
    geoCono.setAttribute('color', new THREE.BufferAttribute(colEst, 3));
    const im = new THREE.InstancedMesh(geoCono, matRocaBoca, nEst);
    const m4 = new THREE.Matrix4(), posV = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), eul = new THREE.Euler();
    let idxI = 0;
    for (let i = 0; i < nEst; i++) {
      const m = ms[Math.min(ms.length - 2, Math.max(1, Math.floor((0.06 + rnd() * 0.88) * ms.length)))];
      const esTecho = esMoria || _esSueloAbismo(m.suelo) ? true : (i < Math.round(nEst * 0.68));
      const largo = esTecho
        ? (0.45 + rnd() * Math.min(2.3, m.alto * 0.24))
        : (0.35 + rnd() * Math.min(1.6, m.alto * 0.22));
      const rad = largo * (0.13 + rnd() * 0.10);
      let lat, y;
      if (esTecho) {
        const uLat = 0.16 + rnd() * 0.68;
        const secT = calcularSeccionBoveda(uLat, m.halfW * 0.90, m.alto, perfilBoveda);
        lat = secT.lat;
        y = secT.y - largo * 0.42;
        eul.set(Math.PI + (rnd() - 0.5) * 0.12, rnd() * 6.28, (rnd() - 0.5) * 0.12);
      } else {
        const lado = rnd() < 0.5 ? -1 : 1;
        lat = lado * m.halfW * (0.76 + rnd() * 0.18);
        y = largo * 0.42;
        eul.set((rnd() - 0.5) * 0.12, rnd() * 6.28, (rnd() - 0.5) * 0.12);
      }
      const rx = m.x + m.nx * lat;
      const rz = m.z + m.nz * lat;
      q.setFromEuler(eul);
      m4.compose(posV.set(rx, y, rz), q, sc.set(rad, largo, rad));
      im.setMatrixAt(idxI++, m4);
    }
    im.count = idxI;
    im.castShadow = true;
    im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    g.add(im);
  }

  // 4b) Columnas interiores (pilares naturales, templo, ruinas, mixto o monumentales de Moria — con soporte Poly Haven PBR)
  const modoCols = p.columnas || 'ninguna';
  const columnasGeneradas = (modoCols !== 'ninguna' && E && E.calcularColumnasCueva) ? E.calcularColumnasCueva(el, esp) : [];
  if (columnasGeneradas.length) {
    const matColumna = p.columnaPolyHaven
      ? crearMaterialPolyHaven(p.columnaPolyHaven, { vertexColors: true, roughness: 0.84, normalScale: 1.3, fallbackCategoria: 'piedra' })
      : (paredModo === 'polyhaven' && p.paredPolyHaven ? matPared : matRocaBoca);
    const Ncol = crearRuido3(semilla * 41 + 19);

    for (let ci = 0; ci < columnasGeneradas.length; ci++) {
      const c = columnasGeneradas[ci];
      const grpCol = new THREE.Group();
      grpCol.position.set(c.x, 0, c.z);
      grpCol.rotation.y = -(c.rotY || 0);

      if (c.estilo === 'pilares_roca') {
        // Pilar natural de piedra (estalactita-estalagmita fusionada con perfil reloj de arena + ruido 3D)
        const segH = 14, segR = 12;
        const geoP = new THREE.CylinderGeometry(c.radio, c.radio, c.alto, segR, segH, false);
        geoP.translate(0, c.alto * 0.5, 0);
        const posP = geoP.attributes.position;
        const colP = new Float32Array(posP.count * 3);
        for (let i = 0; i < posP.count; i++) {
          let x = posP.getX(i), y = posP.getY(i), z = posP.getZ(i);
          const fy = clamp(y / Math.max(0.5, c.alto), 0, 1);
          const cintura = 0.78 + 0.58 * Math.pow(Math.abs(fy - 0.5) * 2, 1.7);
          const rn = Ncol(x * 1.4 + ci * 3.1, y * 0.75, z * 1.4 - ci * 2.3);
          const escR = cintura * (1 + rn * 0.24);
          x *= escR; z *= escR;
          posP.setXYZ(i, x, y, z);
          const ao = clamp(0.68 + Math.sin(fy * Math.PI) * 0.28 + rn * 0.10, 0.45, 1.0);
          colP[i * 3] = ao; colP[i * 3 + 1] = ao * 0.98; colP[i * 3 + 2] = ao * 0.95;
        }
        geoP.setAttribute('color', new THREE.BufferAttribute(colP, 3));
        geoP.computeVertexNormals();
        prepararGeoDetalle(geoP, Math.max(1.4, escalaTex * 0.65), 0.9);
        const mP = new THREE.Mesh(geoP, matColumna);
        mP.castShadow = true; mP.receiveShadow = true;
        grpCol.add(mP);
      } else if (c.estilo === 'moria') {
        // Columna monumental de Khazad-dûm: doble plinto escalonado + fuste octogonal con contrafuertes y aros de bronce + capitel abanicado
        const r = c.radio;
        const hP1 = Math.min(0.65, c.alto * 0.08);
        const hP2 = Math.min(0.52, c.alto * 0.06);
        const hCap = Math.min(1.85, c.alto * 0.15);
        const hFuste = Math.max(1.2, c.alto - hP1 - hP2 - hCap);

        const p1 = new THREE.Mesh(
          prepararGeoDetalle(new THREE.BoxGeometry(r * 2.85, hP1, r * 2.85).translate(0, hP1 * 0.5, 0), escalaTex * 0.65, 0.82),
          matColumna
        );
        p1.castShadow = true; p1.receiveShadow = true;
        const p2 = new THREE.Mesh(
          prepararGeoDetalle(new THREE.CylinderGeometry(r * 1.32, r * 1.56, hP2, 8).translate(0, hP1 + hP2 * 0.5, 0), escalaTex * 0.6, 0.88),
          matColumna
        );
        p2.castShadow = true; p2.receiveShadow = true;

        // Fuste octogonal monolítico
        const fuste = new THREE.Mesh(
          prepararGeoDetalle(new THREE.CylinderGeometry(r * 0.92, r * 1.06, hFuste, 8).translate(0, hP1 + hP2 + hFuste * 0.5, 0), escalaTex * 0.72, 0.92),
          matColumna
        );
        fuste.castShadow = true; fuste.receiveShadow = true;

        // 4 nervios verticales (contrafuertes cincelados) en las caras cardinales del pilar
        const nervioGeo = prepararGeoDetalle(new THREE.BoxGeometry(r * 0.34, hFuste * 0.96, r * 2.08), escalaTex * 0.65, 0.86);
        const n1 = new THREE.Mesh(nervioGeo, matColumna);
        n1.position.y = hP1 + hP2 + hFuste * 0.5;
        const n2 = new THREE.Mesh(nervioGeo, matColumna);
        n2.position.y = hP1 + hP2 + hFuste * 0.5;
        n2.rotation.y = Math.PI * 0.5;

        // Dos abrazaderas de bronce/hierro enano rodeando el fuste
        const yB1 = hP1 + hP2 + hFuste * 0.30;
        const yB2 = hP1 + hP2 + hFuste * 0.68;
        const banda1 = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.08, 0.16, 8), MAT_BRONCE_ENANO);
        banda1.position.y = yB1;
        const banda2 = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.16, 8), MAT_BRONCE_ENANO);
        banda2.position.y = yB2;

        // Capitel abanicado enano que se abre hacia la bóveda + gran ábaco cuadrado
        const yCap0 = hP1 + hP2 + hFuste;
        const abanico = new THREE.Mesh(
          prepararGeoDetalle(new THREE.CylinderGeometry(r * 1.95, r * 0.96, hCap * 0.65, 8).translate(0, yCap0 + hCap * 0.325, 0), escalaTex * 0.65, 0.88),
          matColumna
        );
        abanico.castShadow = true; abanico.receiveShadow = true;
        const abaco = new THREE.Mesh(
          prepararGeoDetalle(new THREE.BoxGeometry(r * 3.4, hCap * 0.38, r * 3.4).translate(0, yCap0 + hCap * 0.82, 0), escalaTex * 0.65, 0.82),
          matColumna
        );
        abaco.castShadow = true; abaco.receiveShadow = true;

        grpCol.add(p1, p2, fuste, n1, n2, banda1, banda2, abanico, abaco);
      } else {
        // Columna arquitectónica tallada (templo / ruinas): plinto escalonado + basa + fuste acanalado + capitel con ábaco
        const r = c.radio;
        const hPlinto = Math.min(0.42, c.alto * 0.14);
        const hBasa = Math.min(0.28, c.alto * 0.08);
        const hCap = c.rota ? 0 : Math.min(0.58, c.alto * 0.14);
        const hFuste = Math.max(0.6, c.alto - hPlinto - hBasa - hCap);

        const plinto = new THREE.Mesh(
          prepararGeoDetalle(new THREE.BoxGeometry(r * 2.55, hPlinto, r * 2.55).translate(0, hPlinto * 0.5, 0), escalaTex * 0.55, 0.86),
          matColumna
        );
        plinto.castShadow = true; plinto.receiveShadow = true;
        grpCol.add(plinto);

        const basa = new THREE.Mesh(
          prepararGeoDetalle(new THREE.CylinderGeometry(r * 1.12, r * 1.32, hBasa, 12).translate(0, hPlinto + hBasa * 0.5, 0), escalaTex * 0.55, 0.90),
          matColumna
        );
        basa.castShadow = true; basa.receiveShadow = true;
        grpCol.add(basa);

        const geoF = new THREE.CylinderGeometry(r * 0.90, r * 1.02, hFuste, 12, c.rota ? 4 : 2);
        geoF.translate(0, hPlinto + hBasa + hFuste * 0.5, 0);
        if (c.rota) {
          const fp = geoF.attributes.position;
          const yTop = hPlinto + hBasa + hFuste;
          for (let i = 0; i < fp.count; i++) {
            const py = fp.getY(i);
            if (py > yTop - 0.18) {
              const ang = Math.atan2(fp.getZ(i), fp.getX(i));
              fp.setY(i, py + Math.sin(ang * 2.0 + ci) * r * 0.42 + Math.cos(ang * 3.0) * r * 0.18);
            }
          }
        }
        geoF.computeVertexNormals();
        prepararGeoDetalle(geoF, escalaTex * 0.65, 0.94);
        const fuste = new THREE.Mesh(geoF, matColumna);
        fuste.castShadow = true; fuste.receiveShadow = true;
        grpCol.add(fuste);

        if (!c.rota) {
          const yCap0 = hPlinto + hBasa + hFuste;
          const equino = new THREE.Mesh(
            prepararGeoDetalle(new THREE.CylinderGeometry(r * 1.36, r * 0.94, hCap * 0.58, 12).translate(0, yCap0 + hCap * 0.29, 0), escalaTex * 0.55, 0.90),
            matColumna
          );
          equino.castShadow = true; equino.receiveShadow = true;
          const abaco = new THREE.Mesh(
            prepararGeoDetalle(new THREE.BoxGeometry(r * 2.75, hCap * 0.48, r * 2.75).translate(0, yCap0 + hCap * 0.78, 0), escalaTex * 0.55, 0.86),
            matColumna
          );
          abaco.castShadow = true; abaco.receiveShadow = true;
          grpCol.add(equino, abaco);
        } else {
          const tambor = new THREE.Mesh(
            prepararGeoDetalle(new THREE.CylinderGeometry(r * 0.88, r * 0.94, r * 2.2, 10).rotateZ(Math.PI * 0.5), escalaTex * 0.6, 0.84),
            matColumna
          );
          tambor.position.set(c.lado * r * 1.35, r * 0.88, (rnd() - 0.5) * 1.4);
          tambor.rotation.y = (rnd() - 0.5) * 1.2;
          tambor.castShadow = true; tambor.receiveShadow = true;
          grpCol.add(tambor);
        }
      }
      g.add(grpCol);
    }
  }

  // 4c) Detalles tallados y naturales en las paredes (arcos fajones, nervaduras de Moria, hornacinas, frisos, estratos, raíces y cristales)
  const modoDet = p.detallesPared || 'ninguno';
  if (modoDet !== 'ninguno' && esp.muestras && esp.muestras.length >= 4) {
    const matDetalle = matTallado;
    const ms = esp.muestras;

    // A) Arcos fajones / nervaduras ojivales siguiendo el perfil exacto de la bóveda
    if (modoDet === 'arcos_costilla' || modoDet === 'santuario' || modoDet === 'moria') {
      const esDetMoria = modoDet === 'moria';
      const pasoArco = esDetMoria ? 5.6 : 6.4;
      let ultArco = 2.2;
      const ptsEspinaClave = [];

      for (let iv = 2; iv < ms.length - 2; iv++) {
        const m = ms[iv];
        if (m.dist - ultArco < pasoArco) continue;
        ultArco = m.dist;
        ptsEspinaClave.push(m);

        const segRib = esDetMoria ? 18 : 14;
        const anchoRib = clamp(m.halfW * (esDetMoria ? 0.10 : 0.11), 0.45, esDetMoria ? 1.15 : 0.78);
        const grosorRib = clamp(m.halfW * (esDetMoria ? 0.08 : 0.08), 0.30, esDetMoria ? 0.82 : 0.52);
        const posR = [], uvR = [], colR = [], idxR = [];
        const perfiles = [
          [-anchoRib * 0.5, -grosorRib * 0.5],
          [ anchoRib * 0.5, -grosorRib * 0.5],
          [ anchoRib * 0.5,  grosorRib * 0.5],
          [-anchoRib * 0.5,  grosorRib * 0.5]
        ];
        const ringStride = 4;
        let sArc = 0, prevPt = null;
        for (let iu = 0; iu <= segRib; iu++) {
          const u = iu / segRib;
          const sec = calcularSeccionBoveda(u, m.halfW - grosorRib * 0.25, m.alto - grosorRib * 0.22, perfilBoveda);
          const cx = m.x + m.nx * sec.lat;
          const py = sec.y;
          const cz = m.z + m.nz * sec.lat;
          if (prevPt) sArc += Math.hypot(cx - prevPt.x, py - prevPt.y, cz - prevPt.z);
          prevPt = { x: cx, y: py, z: cz };
          const ang = Math.PI * (1 - u);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const rx = m.nx * ca, ry = sa, rz = m.nz * ca;
          const rl = Math.hypot(rx, ry, rz) || 1;
          const urx = rx / rl, ury = ry / rl, urz = rz / rl;
          for (let ip = 0; ip < 4; ip++) {
            const [dT, dR] = perfiles[ip];
            posR.push(
              cx + m.tx * dT + urx * dR,
              Math.max(-0.15, py + ury * dR),
              cz + m.tz * dT + urz * dR
            );
            uvR.push(sArc / Math.max(1.2, escalaTex * 0.65), (ip / 4) * 1.2);
            const ao = 0.78 + 0.18 * sa;
            colR.push(ao, ao * 0.98, ao * 0.96);
          }
        }
        for (let iu = 0; iu < segRib; iu++) {
          const b0 = iu * ringStride, b1 = b0 + ringStride;
          for (let ip = 0; ip < 4; ip++) {
            const ip2 = (ip + 1) % 4;
            idxR.push(b0 + ip, b0 + ip2, b1 + ip, b0 + ip2, b1 + ip2, b1 + ip);
          }
        }
        const geoRib = new THREE.BufferGeometry();
        geoRib.setAttribute('position', new THREE.Float32BufferAttribute(posR, 3));
        geoRib.setAttribute('uv', new THREE.Float32BufferAttribute(uvR, 2));
        geoRib.setAttribute('uv2', new THREE.Float32BufferAttribute(new Float32Array(uvR), 2));
        geoRib.setAttribute('color', new THREE.Float32BufferAttribute(colR, 3));
        geoRib.setIndex(idxR);
        geoRib.computeVertexNormals();
        const meshRib = new THREE.Mesh(geoRib, matDetalle);
        meshRib.castShadow = true; meshRib.receiveShadow = true;
        g.add(meshRib);
      }

      // En Moria añadimos viga longitudinal en la clave (espina de la bóveda) y cornisas laterales corridas
      if (esDetMoria && ptsEspinaClave.length >= 2) {
        for (let k = 0; k < ptsEspinaClave.length - 1; k++) {
          const a = ptsEspinaClave[k], b = ptsEspinaClave[k + 1];
          const dx = b.x - a.x, dz = b.z - a.z, dy = b.alto - a.alto;
          const len = Math.hypot(dx, dy, dz);
          if (len < 0.5) continue;
          const viga = new THREE.Mesh(
            prepararGeoDetalle(new THREE.BoxGeometry(0.68, 0.56, len + 0.2), escalaTex * 0.65, 0.84),
            matDetalle
          );
          viga.position.set((a.x + b.x) * 0.5, (a.alto + b.alto) * 0.5 - 0.34, (a.z + b.z) * 0.5);
          viga.lookAt(b.x, b.alto - 0.34, b.z);
          g.add(viga);

          // Cornisa geométrica enana recorriendo los muros laterales al 60% de altura
          for (const lado of [-1, 1]) {
            const ax = a.x + a.nx * lado * (a.halfW - 0.25), az = a.z + a.nz * lado * (a.halfW - 0.25);
            const bx = b.x + b.nx * lado * (b.halfW - 0.25), bz = b.z + b.nz * lado * (b.halfW - 0.25);
            const ay = a.alto * 0.60, by = b.alto * 0.60;
            const lenC = Math.hypot(bx - ax, by - ay, bz - az);
            if (lenC < 0.5) continue;
            const cornisa = new THREE.Mesh(
              prepararGeoDetalle(new THREE.BoxGeometry(0.48, 0.42, lenC + 0.15), escalaTex * 0.6, 0.86),
              matDetalle
            );
            cornisa.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
            cornisa.lookAt(bx, by, bz);
            g.add(cornisa);
          }
        }
      }
    }

    // B) Hornacinas talladas, cornisas, marcos de piedra y braseros en los muros de las bóvedas
    if (modoDet === 'hornacinas' || modoDet === 'santuario' || modoDet === 'moria') {
      const esDetMoria = modoDet === 'moria';
      const matFondoNicho = new THREE.MeshStandardMaterial({ color: '#0d0e12', roughness: 0.98, metalness: 0.0 });
      const matRelieve = new THREE.MeshStandardMaterial({ color: esDetMoria ? '#4f545d' : '#6c6252', roughness: 0.88, metalness: 0.04 });
      const matBrasa = new THREE.MeshStandardMaterial({ color: '#3b2418', emissive: '#ff6a18', emissiveIntensity: 1.5, roughness: 0.68 });
      const cams = esp.camaras || [];

      for (let ci = 0; ci < cams.length; ci++) {
        const cam = cams[ci];
        if (cam.largo < 6.5) continue;
        const tx = Math.sin(cam.theta || 0), tz = -Math.cos(cam.theta || 0);
        const nx = -tz, nz = tx;
        const nNichos = cam.largo > 22 ? 3 : (cam.largo > 13 ? 2 : 1);

        for (let k = 0; k < nNichos; k++) {
          const av = nNichos === 1 ? 0 : (-cam.largo * 0.28 + (k / (nNichos - 1)) * cam.largo * 0.56);
          for (const lado of [-1, 1]) {
            const lat = lado * (cam.halfW * (esDetMoria ? 0.94 : 0.91));
            const wx = cam.cx + nx * lat + tx * av;
            const wz = cam.cz + nz * lat + tz * av;
            const hNicho = esDetMoria ? clamp(cam.alto * 0.36, 3.2, 5.2) : clamp(cam.alto * 0.34, 1.8, 2.7);
            const wNicho = esDetMoria ? 2.1 : 1.35;

            const grpN = new THREE.Group();
            grpN.position.set(wx, 0, wz);
            grpN.rotation.y = Math.atan2(-nx * lado, -nz * lado);

            const repisa = new THREE.Mesh(
              prepararGeoDetalle(new THREE.BoxGeometry(wNicho + 0.62, 0.30, 0.66), escalaTex * 0.5, 0.90),
              matDetalle
            );
            repisa.position.set(0, 0.92, 0.14);
            const dintel = new THREE.Mesh(
              prepararGeoDetalle(new THREE.BoxGeometry(wNicho + 0.72, 0.36, 0.64), escalaTex * 0.5, 0.88),
              matDetalle
            );
            dintel.position.set(0, 0.92 + hNicho + 0.14, 0.12);
            const jambaGeo = prepararGeoDetalle(new THREE.BoxGeometry(0.30, hNicho, 0.50), escalaTex * 0.5, 0.88);
            const jIzq = new THREE.Mesh(jambaGeo, matDetalle);
            jIzq.position.set(-wNicho * 0.5 - 0.10, 0.92 + hNicho * 0.5, 0.08);
            const jDer = new THREE.Mesh(jambaGeo, matDetalle);
            jDer.position.set(wNicho * 0.5 + 0.10, 0.92 + hNicho * 0.5, 0.08);

            const fondo = new THREE.Mesh(new THREE.BoxGeometry(wNicho - 0.06, hNicho - 0.06, 0.12), matFondoNicho);
            fondo.position.set(0, 0.92 + hNicho * 0.5, -0.06);
            const estela = new THREE.Mesh(new THREE.BoxGeometry(wNicho * 0.48, hNicho * 0.62, 0.14), matRelieve);
            estela.position.set(0, 0.92 + hNicho * 0.52, 0.04);

            grpN.add(repisa, dintel, jIzq, jDer, fondo, estela);

            if (esDetMoria) {
              // Remate angular enano (rombo tallado + placa de bronce en la clave)
              const rombo = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.22), MAT_BRONCE_ENANO);
              rombo.rotation.z = Math.PI * 0.25;
              rombo.position.set(0, 0.92 + hNicho + 0.48, 0.24);
              grpN.add(rombo);
            }
            if (modoDet === 'santuario' || esDetMoria) {
              const cuenco = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.16, 0.22, 8), MAT_HIERRO_FORJADO);
              cuenco.position.set(0, 1.18, 0.26);
              const brasa = new THREE.Mesh(new THREE.SphereGeometry(0.16, 7, 5), matBrasa);
              brasa.scale.set(1, 0.55, 1);
              brasa.position.set(0, 1.28, 0.26);
              grpN.add(cuenco, brasa);
            }
            g.add(grpN);
          }
        }
      }
    }

    // C) Estratos rocosos salientes, raíces colgantes y vetas de cristal incrustadas en los muros
    if (modoDet === 'raices_cristales') {
      const matRaiz = new THREE.MeshStandardMaterial({ color: '#4c3824', roughness: 0.94 });
      const matVeta = new THREE.MeshStandardMaterial({ color: '#58e2f5', emissive: '#169cb8', emissiveIntensity: 1.15, roughness: 0.22, metalness: 0.2 });

      for (let iv = 2; iv < ms.length - 2; iv += 3) {
        const m = ms[iv];
        const lado = (iv % 6 === 2) ? -1 : 1;
        const lat = lado * (m.halfW * 0.92);
        const yEst = 0.9 + rnd() * Math.max(0.8, m.alto * 0.45);
        const losa = new THREE.Mesh(geoRocaForma('losa', iv % 3), matDetalle);
        losa.position.set(m.x + m.nx * lat, yEst, m.z + m.nz * lat);
        losa.scale.set(0.9 + rnd() * 0.7, 0.45 + rnd() * 0.35, 1.2 + rnd() * 0.9);
        losa.rotation.set((rnd() - 0.5) * 0.16, Math.atan2(m.tx, -m.tz), (rnd() - 0.5) * 0.14);
        losa.castShadow = true; losa.receiveShadow = true;
        g.add(losa);

        const nRaices = 2 + (iv % 2);
        for (let k = 0; k < nRaices; k++) {
          const uLat = 0.15 + rnd() * 0.70;
          const secR = calcularSeccionBoveda(uLat, m.halfW * 0.85, m.alto, perfilBoveda);
          const largoR = 0.9 + rnd() * Math.min(2.6, m.alto * 0.34);
          const raiz = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.015, largoR, 5), matRaiz);
          raiz.position.set(m.x + m.nx * secR.lat, secR.y - largoR * 0.45, m.z + m.nz * secR.lat);
          raiz.rotation.set((rnd() - 0.5) * 0.3, rnd() * 6.28, (rnd() - 0.5) * 0.3);
          g.add(raiz);
        }

        const latC = -lado * (m.halfW * 0.90);
        const yC = 1.0 + rnd() * Math.max(0.8, m.alto * 0.42);
        for (let k = 0; k < 3; k++) {
          const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.18 + rnd() * 0.16, 0), matVeta);
          cr.scale.set(0.8, 2.2, 0.8);
          cr.position.set(m.x + m.nx * latC + (rnd() - 0.5) * 0.45, yC + (rnd() - 0.5) * 0.4, m.z + m.nz * latC + (rnd() - 0.5) * 0.45);
          cr.rotation.set((rnd() - 0.5) * 0.8, rnd() * 6.28, -lado * (0.4 + rnd() * 0.5));
          g.add(cr);
        }
      }
    }
  }

  // 5) Iluminación interior graduable: luz exterior direccional desde la puerta (con sombras + rebote + haz volumétrico),
  //    antorchas/braseros con luz localizada en las llamas reales, cristales y relleno ambiental sutil
  const camaras = esp.camaras && esp.camaras.length ? esp.camaras : [{ cx: 0, cz: -8, halfW: 3, alto: 4.5, largo: 12, theta: 0 }];
  const luzPuerta = p.luzPuerta != null
    ? clamp(Number(p.luzPuerta), 0, 2.5)
    : (iluminacion === 'oscura' ? 0 : (iluminacion === 'puerta' ? 1.65 : 1.25));
  const alcancePuerta = clamp(Number(p.alcanceLuzPuerta) || 32, 6, 85);
  const hazPuertaActivo = p.hazPuerta !== false;
  const intAntorchas = p.intensidadAntorchas != null ? clamp(Number(p.intensidadAntorchas), 0, 2.5) : 1.0;
  const alcAntorchas = p.alcanceAntorchas != null ? clamp(Number(p.alcanceAntorchas), 0.4, 2.2) : 1.0;
  const densAntorchas = p.densidadAntorchas != null ? clamp(Number(p.densidadAntorchas), 0.25, 2.0) : 1.0;
  const luzAmbCueva = p.luzAmbienteCueva != null
    ? clamp(Number(p.luzAmbienteCueva), 0, 1.5)
    : (iluminacion === 'oscura' || iluminacion === 'puerta' ? 0 : (iluminacion === 'natural' ? 0.48 : 0.06));

  // 5A) Luz direccional entrando claramente desde la puerta (con proyección de sombras de columnas hacia el fondo)
  const lucesPuerta = [];
  const agregarLuzDesdeBoca = (idxBoca, pasoIn) => {
    if (luzPuerta <= 0.01 || !esp.muestras || esp.muestras.length < 2) return;
    const ms = esp.muestras;
    const mBoca = ms[idxBoca];
    const idxInt = clamp(idxBoca + pasoIn * 3, 0, ms.length - 1);
    const mInt = ms[idxInt];
    let inX = mInt.x - mBoca.x, inZ = mInt.z - mBoca.z;
    const lenIn = Math.hypot(inX, inZ);
    if (lenIn > 1e-4) { inX /= lenIn; inZ /= lenIn; }
    else { inX = mBoca.tx * pasoIn; inZ = mBoca.tz * pasoIn; }

    // Foco exterior situado lejos de la boca y con cono estrecho para atravesar el vano abierto sin quemar las rocas del dintel
    const offsetExt = clamp(mBoca.halfW * 1.25, 5.2, 10.5);
    const profObj = Math.min(alcancePuerta * 0.76, Math.max(9.5, esp.longitudTotal * 0.58));
    const baseSpot = (78 + mBoca.halfW * 4.8 + mBoca.alto * 2.4) * luzPuerta;
    const distSpot = Math.max(18, alcancePuerta * 1.25 + offsetExt);
    const angSpot = clamp(Math.atan2(mBoca.halfW * 0.72, offsetExt + 4.5), 0.30, Math.PI * 0.26);

    // Foco direccional con sombra real en la entrada principal para ver claramente de dónde llega la luz exterior
    const spot = new THREE.SpotLight('#fff4e2', baseSpot, distSpot, angSpot, 0.58, 1.32);
    spot.position.set(
      mBoca.x - inX * offsetExt,
      Math.max(2.0, mBoca.alto * 0.64),
      mBoca.z - inZ * offsetExt
    );
    spot.target.position.set(
      mBoca.x + inX * profObj,
      0.12,
      mBoca.z + inZ * profObj
    );
    if (idxBoca === 0 && luzPuerta > 0.1) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(512, 512);
      spot.shadow.bias = -0.0012;
      spot.shadow.normalBias = 0.06;
      spot.shadow.camera.near = Math.max(2.0, offsetExt * 0.55);
      spot.shadow.camera.far = distSpot;
    }
    g.add(spot, spot.target);

    // Rebote suave del cielo sobre el suelo del umbral (bajo y adentrado para que no ilumine artificialmente las piedras del arco)
    const profReb = clamp(mBoca.halfW * 0.85, 3.0, 6.8);
    const baseReb = (20 + mBoca.halfW * 1.5) * luzPuerta;
    const distReb = Math.max(12, alcancePuerta * 0.65);
    const rebote = new THREE.PointLight('#d8e8ff', baseReb, distReb, 1.50);
    rebote.position.set(
      mBoca.x + inX * profReb,
      Math.min(2.6, Math.max(1.25, mBoca.alto * 0.32)),
      mBoca.z + inZ * profReb
    );
    g.add(rebote);

    // Haz volumétrico visible entrando limpiamente por el hueco libre de la puerta (sin tocar el dintel ni las rocas del techo)
    let matHaz = null;
    if (hazPuertaActivo && luzPuerta > 0.08) {
      const largoHaz = clamp(alcancePuerta * 0.46, 6.5, Math.min(24, esp.longitudTotal * 0.50));
      const pIni = new THREE.Vector3(mBoca.x + inX * 0.65, Math.max(1.5, mBoca.alto * 0.52), mBoca.z + inZ * 0.65);
      const pFin = new THREE.Vector3(mBoca.x + inX * largoHaz, 0.16, mBoca.z + inZ * largoHaz);
      const vecHaz = pFin.clone().sub(pIni);
      const distHaz = vecHaz.length();
      if (distHaz > 2.5) {
        const rTop = clamp(mBoca.halfW * 0.36, 0.9, 3.8);
        const rBot = clamp(mBoca.halfW * 0.68, 1.8, 7.2);
        const geoHaz = new THREE.CylinderGeometry(rTop, rBot, distHaz, 22, 1, true);
        matHaz = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uColor: { value: new THREE.Color('#fff2d6') },
            uOpacidad: { value: 0.13 },
            uTiempo: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : { value: 0 }
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalV;
            varying vec3 vPosV;
            void main() {
              vUv = uv;
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vPosV = mv.xyz;
              vNormalV = normalize(normalMatrix * normal);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: `
            uniform vec3 uColor;
            uniform float uOpacidad;
            uniform float uTiempo;
            varying vec2 vUv;
            varying vec3 vNormalV;
            varying vec3 vPosV;
            void main() {
              vec3 viewDir = normalize(-vPosV);
              float borde = pow(clamp(abs(dot(normalize(vNormalV), viewDir)), 0.0, 1.0), 1.65);
              float axial = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
              float polvo = 0.84 + 0.16 * sin(vUv.x * 18.84 + uTiempo * 0.45) * cos(vUv.y * 10.0 - uTiempo * 0.32);
              float a = borde * axial * polvo * uOpacidad;
              if (a < 0.002) discard;
              gl_FragColor = vec4(uColor, a);
            }
          `
        });
        const mallaHaz = new THREE.Mesh(geoHaz, matHaz);
        mallaHaz.position.copy(pIni).add(pFin).multiplyScalar(0.5);
        // En CylinderGeometry el eje +Y apunta de abajo hacia arriba (de pFin hacia pIni)
        const dirY = pIni.clone().sub(pFin).normalize();
        mallaHaz.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirY);
        mallaHaz.renderOrder = 3;
        g.add(mallaHaz);
      }
    }

    lucesPuerta.push({ spot, rebote, baseSpot, baseReb, matHaz });
  };
  agregarLuzDesdeBoca(0, 1);
  if (tunel && esp.muestras && esp.muestras.length > 2) {
    agregarLuzDesdeBoca(esp.muestras.length - 1, -1);
  }

  // 5B) Antorchas reales, braseros de Moria o cristales: la luz nace EXACTAMENTE en las llamas reales
  let escalaAntorchas = 1.0;
  const lucesFuegoAnim = [];
  if (iluminacion === 'antorchas' || iluminacion === 'braseros_moria') {
    const esBraserosMoria = iluminacion === 'braseros_moria';
    const puntosChispas = [];
    const focosFuego = [];
    let idxAnt = 0;

    // A) Antorchas de muro realistas en las paredes de cada cámara
    camaras.forEach((cam, ci) => {
      const tx = Math.sin(cam.theta || 0), tz = -Math.cos(cam.theta || 0);
      const nx = -tz, nz = tx;
      const baseEnCam = cam.largo > 22 ? 4 : (cam.halfW > 4.2 ? 2 : 1);
      const nEnCam = Math.max(0, Math.min(8, Math.round(baseEnCam * densAntorchas)));
      for (let k = 0; k < nEnCam; k++) {
        const lado = (ci + k) % 2 === 0 ? -1 : 1;
        const fracL = nEnCam === 1 ? 0 : (-0.34 + (k / (nEnCam - 1)) * 0.68);
        const desplT = fracL * cam.largo;
        const lat = lado * (cam.halfW * 0.94);
        const px = cam.cx + nx * lat + tx * desplT;
        const pz = cam.cz + nz * lat + tz * desplT;
        const y = Math.min(cam.alto * 0.44, esBraserosMoria ? 3.2 : 2.35);

        const ant = construirModeloAntorcha({
          estilo: 'pared',
          colorLlama: '#ff8a24',
          tam: esBraserosMoria ? 1.25 : 1.05,
          brilloVisual: intAntorchas,
          incluirLuz: false,
          incluirChispas: false,
          fase: (idxAnt++) * 2.17,
          tiempoUniform: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null
        });
        ant.grupo.position.set(px, y, pz);
        // Apunta la antorcha (+Z local) desde el muro hacia el interior de la sala
        ant.grupo.rotation.y = Math.atan2(-nx * lado, -nz * lado);
        g.add(ant.grupo);
        animadores.push(ant.animar);

        const dirInX = -nx * lado, dirInZ = -nz * lado;
        const lxF = px + dirInX * 0.62;
        const lyF = y + 0.72;
        const lzF = pz + dirInZ * 0.62;
        if (intAntorchas > 0.05) {
          puntosChispas.push({ x: px + dirInX * 0.45, y: y + 0.65, z: pz + dirInZ * 0.45, escala: 0.75 });
        }
        focosFuego.push({ x: lxF, y: lyF, z: lzF, tipo: 'pared', camIdx: ci, halfW: cam.halfW, prioridad: 1 });
      }

      // B) En modo 'braseros_moria': braseros enanos monumentales flanqueando la nave central (no flotan sobre abismos)
      if (esBraserosMoria && !_esSueloAbismo(cam.suelo) && cam.halfW >= 5.2 && densAntorchas >= 0.4) {
        const nParesBr = Math.max(1, Math.min(3, Math.round((cam.largo > 24 ? 2 : 1) * Math.min(1.5, densAntorchas))));
        for (let b = 0; b < nParesBr; b++) {
          const avB = nParesBr === 1 ? 0 : (-0.26 + (b / (nParesBr - 1)) * 0.52) * cam.largo;
          const latBr = Math.max(2.9, Math.min(cam.halfW * 0.32, cam.halfW - 1.8));
          for (const lado of [-1, 1]) {
            const bx = cam.cx + nx * lado * latBr + tx * avB;
            const bz = cam.cz + nz * lado * latBr + tz * avB;
            const esPilar = cam.halfW > 9;
            const br = construirModeloAntorcha({
              estilo: esPilar ? 'pilar_moria' : 'brasero',
              colorLlama: '#ff821c',
              tam: esPilar ? 1.15 : 0.95,
              brilloVisual: intAntorchas,
              incluirLuz: false,
              incluirChispas: false,
              fase: (idxAnt++) * 1.73,
              tiempoUniform: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null
            });
            br.grupo.position.set(bx, 0.03, bz);
            g.add(br.grupo);
            animadores.push(br.animar);
            const yBr = esPilar ? 2.45 : 1.55;
            if (intAntorchas > 0.05) {
              puntosChispas.push({ x: bx, y: esPilar ? 2.1 : 1.25, z: bz, escala: 1.35 });
            }
            focosFuego.push({ x: bx, y: yBr, z: bz, tipo: 'brasero', camIdx: ci, halfW: cam.halfW, prioridad: 3 });
          }
        }
      }
    });

    // D) Antorchas montadas directamente en las columnas interiores de Moria
    if (esBraserosMoria && columnasGeneradas.length && densAntorchas >= 0.5) {
      const pasoCol = densAntorchas >= 1.35 ? 1 : 2;
      for (let ci = 0; ci < columnasGeneradas.length; ci++) {
        const col = columnasGeneradas[ci];
        if (!col.filaInterior || (col.indicePar % pasoCol !== 0)) continue;
        const rot = col.rotY || 0;
        const nx = Math.cos(rot), nz = Math.sin(rot);
        const dirInX = -nx * col.lado, dirInZ = -nz * col.lado;
        const px = col.x + dirInX * (col.radio * 0.98);
        const pz = col.z + dirInZ * (col.radio * 0.98);
        const antC = construirModeloAntorcha({
          estilo: 'pared',
          colorLlama: '#ff8a24',
          tam: 1.12,
          brilloVisual: intAntorchas,
          incluirLuz: false,
          incluirChispas: false,
          fase: (idxAnt++) * 1.39,
          tiempoUniform: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null
        });
        antC.grupo.position.set(px, 2.55, pz);
        antC.grupo.rotation.y = Math.atan2(dirInX, dirInZ);
        g.add(antC.grupo);
        animadores.push(antC.animar);
        if (intAntorchas > 0.05) {
          puntosChispas.push({ x: px + dirInX * 0.42, y: 3.15, z: pz + dirInZ * 0.42, escala: 0.75 });
        }
        focosFuego.push({ x: px + dirInX * 0.60, y: 3.25, z: pz + dirInZ * 0.60, tipo: 'columna', camIdx: col.camIdx || 0, halfW: 9, prioridad: 2 });
      }
    }

    // C) Seleccionar hasta 12 llamas bien espaciadas y colocar los PointLights REALES sobre cada llama
    //    (con caída física clara para ver pools cálidos naciendo de cada antorcha/brasero y penumbra entre ellas)
    if (intAntorchas > 0.01 && focosFuego.length) {
      const maxLuces = esBraserosMoria ? 9 : 7;
      const seleccionados = [];
      // 1ª pasada: asegurar al menos 1 llama real por cámara (priorizando braseros y luego antorchas)
      const ordenados = focosFuego.slice().sort((a, b) => b.prioridad - a.prioridad);
      const camCubierta = new Set();
      for (let i = 0; i < ordenados.length && seleccionados.length < maxLuces; i++) {
        const f = ordenados[i];
        if (!camCubierta.has(f.camIdx)) {
          camCubierta.add(f.camIdx);
          seleccionados.push(f);
        }
      }
      // 2ª pasada: completar hasta maxLuces eligiendo las llamas más separadas espacialmente (greedy farthest-point)
      while (seleccionados.length < maxLuces && seleccionados.length < ordenados.length) {
        let mejor = null, mejorD2 = -1;
        for (let i = 0; i < ordenados.length; i++) {
          const cand = ordenados[i];
          if (seleccionados.includes(cand)) continue;
          let minD2 = Infinity;
          for (let j = 0; j < seleccionados.length; j++) {
            const s = seleccionados[j];
            const d2 = (cand.x - s.x) * (cand.x - s.x) + (cand.z - s.z) * (cand.z - s.z);
            if (d2 < minD2) minD2 = d2;
          }
          const score = minD2 * (0.75 + cand.prioridad * 0.22);
          if (score > mejorD2) { mejorD2 = score; mejor = cand; }
        }
        if (!mejor || mejorD2 < 16) break;
        seleccionados.push(mejor);
      }

      const factorDens = 0.82 + 0.22 * Math.min(1.5, densAntorchas);
      for (let i = 0; i < seleccionados.length; i++) {
        const f = seleccionados[i];
        const esBr = f.tipo === 'brasero';
        const radioLuz = clamp((esBr ? 24.5 : 20.0 + (f.halfW || 5) * 1.1) * alcAntorchas, 14.0, 44.0);
        const baseInt = (esBr ? 76.0 : 52.0) * intAntorchas * factorDens;
        const colFuego = esBr ? '#ff8224' : '#ff9438';
        const luz = new THREE.PointLight(colFuego, baseInt, radioLuz, 1.28);
        luz.position.set(f.x, f.y, f.z);
        g.add(luz);
        lucesFuegoAnim.push({ l: luz, fase: i * 1.93 + 0.4, base: baseInt, baseDist: radioLuz });
      }
    }

    // E) Sistema unificado de chispas ascendentes para todas las antorchas y braseros de la cueva (1 solo draw call)
    if (puntosChispas.length) {
      const chPorFuego = 4;
      const nCh = Math.min(140, puntosChispas.length * chPorFuego);
      const posCh = new Float32Array(nCh * 3);
      const semCh = [];
      for (let i = 0; i < nCh; i++) {
        const orig = puntosChispas[i % puntosChispas.length];
        semCh.push({
          x: orig.x, y: orig.y, z: orig.z,
          f0: rnd(),
          r: (0.05 + rnd() * 0.22) * orig.escala,
          ang: rnd() * 6.283,
          vel: 0.55 + rnd() * 0.65,
          hMax: (1.1 + rnd() * 1.4) * orig.escala,
          giro: (rnd() - 0.5) * 3.0
        });
      }
      const geoCh = new THREE.BufferGeometry();
      geoCh.setAttribute('position', new THREE.BufferAttribute(posCh, 3));
      const matCh = new THREE.PointsMaterial({
        map: texturaChispa(), color: '#ff9e38', size: 0.16,
        transparent: true, opacity: clamp(0.90 * Math.min(1.2, intAntorchas), 0.15, 0.95), depthWrite: false,
        blending: THREE.AdditiveBlending, sizeAttenuation: true
      });
      const ptsCh = new THREE.Points(geoCh, matCh);
      ptsCh.renderOrder = 6;
      ptsCh.frustumCulled = false;
      g.add(ptsCh);
      animadores.push((t) => {
        const a = geoCh.attributes.position.array;
        for (let i = 0; i < nCh; i++) {
          const s = semCh[i];
          const u = (t * s.vel + s.f0) % 1;
          const ang = s.ang + u * s.giro;
          const rad = s.r * (0.5 + u * 1.6);
          a[i * 3] = s.x + Math.cos(ang) * rad;
          a[i * 3 + 1] = s.y + u * s.hMax;
          a[i * 3 + 2] = s.z + Math.sin(ang) * rad;
        }
        geoCh.attributes.position.needsUpdate = true;
      });
    }

    if (lucesFuegoAnim.length) {
      animadores.push((t) => {
        for (const lu of lucesFuegoAnim) {
          lu.l.intensity = lu.base * escalaAntorchas * (0.85 + Math.sin(t * 8.6 + lu.fase) * 0.10 + Math.sin(t * 15.7 + lu.fase) * 0.05 + Math.cos(t * 23.1 + lu.fase) * 0.025);
        }
      });
    }
  } else if (iluminacion === 'cristales') {
    const matCristal = new THREE.MeshStandardMaterial({
      color: '#46e0f5', emissive: '#14b8d4', emissiveIntensity: clamp(1.5 * Math.max(0.15, intAntorchas), 0.1, 3.2),
      roughness: 0.18, metalness: 0.15, transparent: true, opacity: 0.90
    });
    let lucesRestantes = 8;

    camaras.forEach((cam, ci) => {
      const tx = Math.sin(cam.theta || 0), tz = -Math.cos(cam.theta || 0);
      const nx = -tz, nz = tx;
      const nGrupos = Math.max(1, Math.min(4, Math.round(2 * densAntorchas)));
      for (let j = 0; j < nGrupos; j++) {
        const lado = (ci + j) % 2 === 0 ? -1 : 1;
        const lat = lado * (cam.halfW * 0.84);
        const av = nGrupos === 1 ? 0 : (-0.28 + (j / (nGrupos - 1)) * 0.56) * cam.largo;
        const px = cam.cx + nx * lat + tx * av;
        const pz = cam.cz + nz * lat + tz * av;
        const y = 0.45 + rnd() * Math.min(1.8, cam.alto * 0.34);
        for (let k = 0; k < 3; k++) {
          const hC = 0.55 + rnd() * 0.95;
          const c = new THREE.Mesh(new THREE.OctahedronGeometry(hC * 0.24, 0), matCristal);
          c.scale.set(1, 2.4, 1);
          c.position.set(px - nx * lado * (0.1 + rnd() * 0.28), y + hC * 0.28, pz - nz * lado * (0.1 + rnd() * 0.28));
          c.rotation.set((rnd() - 0.5) * 0.6, rnd() * 6.28, lado * (0.3 + rnd() * 0.45));
          g.add(c);
        }
        if (lucesRestantes > 0 && intAntorchas > 0.01 && j < 2) {
          lucesRestantes--;
          const baseC = 24.0 * intAntorchas;
          const distC = clamp((13.0 + cam.halfW * 0.95) * alcAntorchas, 10, 28);
          const luz = new THREE.PointLight('#4ee4ff', baseC, distC, 1.55);
          luz.position.set(px - nx * lado * 0.55, y + 0.85, pz - nz * lado * 0.55);
          g.add(luz);
          lucesFuegoAnim.push({ l: luz, fase: ci * 2.4 + j * 1.3, base: baseC, baseDist: distC });
        }
      }
    });

    if (lucesFuegoAnim.length) {
      animadores.push((t) => {
        for (const lu of lucesFuegoAnim) lu.l.intensity = lu.base * escalaAntorchas * (0.88 + Math.sin(t * 2.2 + lu.fase) * 0.14);
      });
    }
  }

  // 5C) Luz ambiental interior de relleno graduable (0 = oscuridad subterránea real, solo puerta y antorchas)
  const lucesAmb = [];
  if (luzAmbCueva > 0.02) {
    const pasoCam = Math.max(1, Math.ceil(camaras.length / 2));
    for (let ci = 0; ci < camaras.length && lucesAmb.length < 2; ci += pasoCam) {
      const cam = camaras[ci];
      const baseAmb = (6.0 + cam.halfW * 0.35) * luzAmbCueva;
      const distAmb = Math.max(18, cam.halfW * 3.0, cam.largo * 1.3);
      const luzA = new THREE.PointLight('#94a2b4', baseAmb, distAmb, 1.35);
      luzA.position.set(cam.cx, Math.min(cam.alto * 0.62, 6.2), cam.cz);
      g.add(luzA);
      lucesAmb.push({ l: luzA, base: baseAmb });
    }
  }

  // Acoplamiento en vivo con la hora del día y la graduación global del mundo
  let ultimoEstadoDia = (ctx && ctx.estadoLuzDia) || { dia: 1, ocaso: 0, intensidadSol: 1, intensidadAmbiente: 1 };
  let escalaPuerta = 1.0;
  let escalaAmb = 1.0;

  const actualizarLuzDia = (estado) => {
    if (estado) ultimoEstadoDia = estado;
    const e = ultimoEstadoDia || { dia: 1, ocaso: 0, intensidadSol: 1, intensidadAmbiente: 1 };
    const dia = e.dia == null ? 1 : clamp(e.dia, 0, 1);
    const ocaso = e.ocaso == null ? 0 : clamp(e.ocaso, 0, 1);
    const mSol = e.intensidadSol == null ? 1 : clamp(e.intensidadSol, 0, 2.5);
    const mAmb = e.intensidadAmbiente == null ? 1 : clamp(e.intensidadAmbiente, 0, 2.5);
    const factorDia = 0.08 + 0.92 * dia;
    const factorSol = clamp(0.24 * mAmb + 0.76 * mSol, 0.06, 2.4);

    const colPuerta = new THREE.Color('#fff5e4')
      .lerp(new THREE.Color('#ffaa5c'), ocaso * 0.9)
      .lerp(new THREE.Color('#6a8fd0'), (1 - dia) * 0.88);
    const colReb = new THREE.Color('#d8eaff')
      .lerp(new THREE.Color('#ffb87a'), ocaso * 0.65)
      .lerp(new THREE.Color('#425b8c'), (1 - dia) * 0.85);

    for (let i = 0; i < lucesPuerta.length; i++) {
      const lp = lucesPuerta[i];
      lp.spot.color.copy(colPuerta);
      lp.spot.intensity = lp.baseSpot * escalaPuerta * factorDia * factorSol;
      lp.rebote.color.copy(colReb);
      lp.rebote.intensity = lp.baseReb * escalaPuerta * factorDia * clamp(0.45 * mSol + 0.55 * mAmb, 0.08, 2.2);
      if (lp.matHaz) {
        lp.matHaz.uniforms.uColor.value.copy(colPuerta);
        const opHaz = clamp(dia * (0.25 + 0.75 * Math.min(1.6, mSol)) * Math.min(1.8, luzPuerta * escalaPuerta) * 0.16, 0, 0.28);
        lp.matHaz.uniforms.uOpacidad.value = opHaz;
      }
    }
    const factorAmb = clamp(0.40 + 0.60 * mAmb, 0.15, 2.0) * (0.50 + 0.50 * dia);
    for (let i = 0; i < lucesAmb.length; i++) {
      lucesAmb[i].l.intensity = lucesAmb[i].base * escalaAmb * factorAmb;
    }
  };
  g.userData.actualizarLuzDia = actualizarLuzDia;
  g.userData.actualizarGraduacionLuz = (np) => {
    if (!np) return;
    if (np.luzPuerta != null && luzPuerta > 0.01) {
      escalaPuerta = clamp(Number(np.luzPuerta), 0, 2.5) / luzPuerta;
    }
    if (np.alcanceLuzPuerta != null && lucesPuerta.length) {
      const alc = clamp(Number(np.alcanceLuzPuerta) || 32, 6, 85);
      for (const lp of lucesPuerta) {
        lp.spot.distance = Math.max(14, alc * 1.15);
        if (lp.spot.shadow && lp.spot.shadow.camera) {
          lp.spot.shadow.camera.far = lp.spot.distance;
          lp.spot.shadow.camera.updateProjectionMatrix();
        }
        lp.rebote.distance = Math.max(12, alc * 0.65);
      }
    }
    if (np.luzAmbienteCueva != null && luzAmbCueva > 0.02) {
      escalaAmb = clamp(Number(np.luzAmbienteCueva), 0, 1.5) / luzAmbCueva;
    }
    if (np.intensidadAntorchas != null && intAntorchas > 0.01) {
      escalaAntorchas = clamp(Number(np.intensidadAntorchas), 0, 2.5) / intAntorchas;
      for (const lf of lucesFuegoAnim) lf.l.intensity = lf.base * escalaAntorchas;
    }
    if ((np.alcanceAntorchas != null) && alcAntorchas > 0.01) {
      const escAlc = clamp(Number(np.alcanceAntorchas), 0.4, 2.2) / alcAntorchas;
      for (const lf of lucesFuegoAnim) lf.l.distance = Math.max(8, lf.baseDist * escAlc);
    }
    actualizarLuzDia(ultimoEstadoDia);
  };
  actualizarLuzDia(ctx && ctx.estadoLuzDia ? ctx.estadoLuzDia : null);

  // 6) Gotas de agua cayendo desde el techo / estalactitas con anillos de salpicadura en el suelo
  if (p.gotas !== false && (p.intensidadGotas == null || p.intensidadGotas > 0.05)) {
    const sisGotas = crearSistemaGotasCueva(esp, perfilBoveda, p.intensidadGotas == null ? 0.55 : p.intensidadGotas, semilla, puentesCueva);
    if (sisGotas) {
      g.add(sisGotas.grupo);
      animadores.push(sisGotas.animar);
    }
  }

  // 7) Flora de cueva: helechos, musgo frondoso y hierbas húmedas en boca, paredes, columnas y grietas del suelo
  if (p.hierbas !== false) {
    const mallaHierbas = crearHierbasCueva(
      esp,
      columnasGeneradas,
      tunel,
      p.densidadHierbas == null ? 0.75 : p.densidadHierbas,
      semilla,
      ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null,
      puentesCueva
    );
    if (mallaHierbas) g.add(mallaHierbas);
  }

  if (animadores.length) {
    g.userData.animar = (t, dt) => {
      for (let i = 0; i < animadores.length; i++) animadores[i](t, dt);
    };
    g.userData.animar(0, 0);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 3. ARCO NATURAL DE ROCA (esculpido PBR, transitable por debajo y por encima)
// ---------------------------------------------------------------------------
function construirGeometriaArco(vano, alto, grosor, espesor, semilla) {
  const N = crearRuido3(semilla * 23 + 7);
  const segX = 34;
  const segR = 20;
  const halfOuter = Math.max(vano * 0.48 + 1.8, vano * 0.68);
  const pos = [], col = [], idx = [];

  for (let ix = 0; ix <= segX; ix++) {
    const fx = ix / segX;
    const lx = (fx * 2 - 1) * halfOuter;
    const pf = perfilArcoRoca(vano, alto, espesor, lx);
    const s = pf.s;
    const yTop = pf.yTop;
    const yBot = pf.yBajo;
    const yMid = (yTop + yBot) * 0.5;
    const halfH = Math.max(0.55, (yTop - yBot) * 0.5);
    // Pilares más anchos y robustos hacia las bases para aspecto geológico real
    const halfZ = (grosor * 0.5) * (0.94 + Math.pow(s, 1.55) * 0.65);

    for (let ir = 0; ir <= segR; ir++) {
      const ang = (ir / segR) * Math.PI * 2; // 0 = +Z, π/2 = arriba, π = -Z, 3π/2 = abajo
      const cz = Math.cos(ang), sy = Math.sin(ang);
      // Aplana ligeramente la cara superior para ofrecer una pasarela natural caminable
      const syFlat = sy > 0.35 ? Math.min(1, sy * 1.04) : sy;
      let y = yMid + syFlat * halfH;
      let z = cz * halfZ;

      // Relieve rocoso 3D (más marcado en costados y vientre inferior, muy suave en el lomo transitable)
      const esLomo = sy > 0.68 && Math.abs(cz) < 0.7;
      const amp = esLomo ? 0.12 : 0.42;
      const rN = N(lx * 0.22, y * 0.24, z * 0.26);
      const rN2 = N(lx * 0.55 + 12.3, y * 0.55, z * 0.55);
      z += Math.sign(cz || 1) * (rN * 0.72 + rN2 * 0.28) * amp * Math.min(1.6, grosor * 0.28);
      y += (rN * 0.68 + rN2 * 0.32) * amp * (esLomo ? 0.45 : 0.95);

      pos.push(lx, y, z);
      // Sombreado por vértice: vientre bajo el arco más oscuro (AO), cresta superior más iluminada
      const ao = clamp(0.52 + (sy * 0.5 + 0.5) * 0.48 + rN * 0.08, 0.38, 1.06);
      col.push(ao, ao * 0.98, ao * 0.95);
    }
  }

  const stride = segR + 1;
  for (let ix = 0; ix < segX; ix++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = ix * stride + ir, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return prepararGeoDetalle(geo, 3.0, 1.0);
}

export function crearArcoRocaReal(el, ctx) {
  const p = el.props || {};
  const vano = Math.max(6, p.vano || 16);
  const alto = Math.max(3, p.alto || 10);
  const grosor = Math.max(1.8, p.grosor || 4.5);
  const espesor = Math.max(1.0, p.espesor || 2.6);
  const semilla = p.semilla || 1;
  const piedra = piedraDeBioma(ctx.esc, p.piedra);
  const rnd = crearRnd(semilla * 53 + Math.round((el.x || 0) * 11 + (el.z || 0) * 17));

  const g = new THREE.Group();
  const matPiedra = p.polyHaven
    ? crearMaterialPolyHaven(p.polyHaven, { vertexColors: true, roughness: 0.88, normalScale: 1.35, fallbackCategoria: 'roca' })
    : materialRoca(piedra, 3.0);

  // 1) Cuerpo monolítico esculpido del arco natural (roca vista limpia sin láminas artificiales encima)
  const mallaArco = new THREE.Mesh(construirGeometriaArco(vano, alto, grosor, espesor, semilla), matPiedra);
  mallaArco.castShadow = true;
  mallaArco.receiveShadow = true;
  g.add(mallaArco);

  // 3) Bloques de anclaje al pie de los dos pilares para evitar flotaciones en laderas
  const xPie = vano * 0.58;
  for (const lado of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + rnd() * 0.6;
      const sc = Math.max(1.1, grosor * 0.34) * (0.7 + rnd() * 0.55);
      const r = new THREE.Mesh(geoRocaForma(k % 2 === 0 ? 'bloque' : 'canto', k % 3), matPiedra);
      r.position.set(lado * xPie + Math.cos(ang) * grosor * 0.35, -0.4 + rnd() * 0.6, Math.sin(ang) * grosor * 0.48);
      r.scale.set(sc * 1.15, sc * 0.78, sc);
      r.rotation.y = rnd() * 6.28;
      r.castShadow = true;
      r.receiveShadow = true;
      g.add(r);
    }
  }

  return g;
}

// ===========================================================================
// 4. PUERTAS Y PORTONES MONUMENTALES INTERACTIVOS (PBR Poly Haven 2K + Relieve 3D)
//    (Puertas de Durin en piedra tallada + ithildin grabado, Portón Enano, Verja de Fortaleza, Portón de Roble)
// ===========================================================================
const _CACHE_TEX_PUERTA = {};

// Aplica UVs métricos triplanares (uv + uv2 para aoMap PBR) y oscurecimiento orgánico en la base/juntas
function prepararGeoPuerta(geo, metros, brilloBase, yOffset, alturaRef, semilla) {
  const p = geo.attributes.position;
  if (!p) return geo;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const esc = Math.max(0.45, metros || 2.2);
  const uv = new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  const bBase = brilloBase == null ? 0.94 : brilloBase;
  const yOff = yOffset || 0;
  const hRef = Math.max(2.0, alturaRef || 7.0);
  const ruido = crearRuido3((semilla || 19) * 31 + 7);

  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = px / esc; v = pz / esc; }
    else if (ax >= az) { u = pz / esc; v = (py + yOff) / esc; }
    else { u = px / esc; v = (py + yOff) / esc; }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;

    // Envejecimiento natural: humedad/suciedad cerca del suelo y ligera variación mineral
    const yMundo = py + yOff;
    const aoSuelo = 0.72 + 0.28 * clamp(yMundo / Math.min(2.2, hRef * 0.32), 0, 1);
    const mancha = 0.92 + 0.14 * (ruido(px * 0.65, yMundo * 0.55, pz * 0.65) * 0.5 + 0.5);
    const b = clamp(bBase * aoSuelo * mancha, 0.45, 1.05);
    col[i * 3] = b;
    col[i * 3 + 1] = b * 0.99;
    col[i * 3 + 2] = b * 0.97;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// Capa fina de grabado en ithildin (plata azulada) desgastado por el grano de la roca para superponer sobre piedra Poly Haven real
function _texturaRunasDurinInlay() {
  if (_CACHE_TEX_PUERTA.durinInlay) return _CACHE_TEX_PUERTA.durinInlay;
  if (typeof document === 'undefined') return null;

  const W = 768, H = 1152;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  ctx.save();
  ctx.strokeStyle = 'rgba(205, 240, 255, 0.95)';
  ctx.fillStyle = 'rgba(218, 246, 255, 0.95)';
  ctx.shadowColor = 'rgba(72, 185, 255, 0.85)';
  ctx.shadowBlur = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = W * 0.5;
  // 1) Fino doble arco ojival tallado en piedra (trazo delicado, nada grueso ni caricaturesco)
  const trazarArco = (pad, yBase, lw) => {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(pad, yBase);
    ctx.lineTo(pad, H * 0.36);
    ctx.quadraticCurveTo(pad, H * 0.085, cx, pad * 0.88);
    ctx.quadraticCurveTo(W - pad, H * 0.085, W - pad, H * 0.36);
    ctx.lineTo(W - pad, yBase);
    ctx.stroke();
  };
  trazarArco(44, H - 52, 3.0);
  trazarArco(78, H - 70, 1.8);

  // 2) Caligrafía rúnica fina grabada en la banda interior del arco
  ctx.lineWidth = 1.9;
  const nRunas = 30;
  for (let i = 0; i <= nRunas; i++) {
    const t = i / nRunas;
    const ang = Math.PI + t * Math.PI;
    const rx = cx + Math.cos(ang) * (W * 0.405);
    const ry = H * 0.345 + Math.sin(ang) * (H * 0.272);
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(ang + Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(0, 10);
    if (i % 4 === 0) { ctx.moveTo(0, -7); ctx.lineTo(6, -2); ctx.moveTo(0, 3); ctx.lineTo(-6, 8); }
    else if (i % 4 === 1) { ctx.moveTo(-5, -6); ctx.lineTo(5, 4); ctx.moveTo(5, -6); ctx.lineTo(0, 0); }
    else if (i % 4 === 2) { ctx.moveTo(-5, -2); ctx.lineTo(0, -9); ctx.lineTo(5, -2); ctx.moveTo(0, 1); ctx.lineTo(5, 8); }
    else { ctx.moveTo(-4, -8); ctx.lineTo(4, -3); ctx.lineTo(-4, 4); ctx.lineTo(4, 9); }
    ctx.stroke();
    ctx.restore();
  }

  // 3) Pilares gemelos de los árboles de plata (líneas estilizadas grabadas a cincel)
  for (const lado of [-1, 1]) {
    const tx = cx + lado * (W * 0.245);
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(tx, H - 92);
    ctx.bezierCurveTo(tx + lado * 12, H * 0.72, tx - lado * 10, H * 0.55, tx - lado * 4, H * 0.40);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    for (let r = -1; r <= 1; r += 2) {
      ctx.beginPath();
      ctx.moveTo(tx, H - 106);
      ctx.quadraticCurveTo(tx + r * 28, H - 84, tx + r * 58, H - 68);
      ctx.stroke();
    }
    for (let b = 0; b < 6; b++) {
      const by = H * (0.41 + b * 0.048);
      const dirB = (b % 2 === 0 ? 1 : -1) * lado;
      const lenB = 58 + (5 - b) * 9;
      ctx.beginPath();
      ctx.moveTo(tx, by);
      ctx.bezierCurveTo(tx + dirB * lenB * 0.42, by - 34, tx + dirB * lenB * 0.78, by - 28, tx + dirB * lenB, by - 10);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx + dirB * lenB * 0.74, by - 22, 2.4, 0, Math.PI * 2);
      ctx.arc(tx + dirB * lenB, by - 10, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4) Estrella de ocho puntas, siete estrellas, corona y yunque
  const cyStar = H * 0.56;
  ctx.lineWidth = 2.2;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const rad = k % 2 === 0 ? 74 : 40;
    ctx.beginPath();
    ctx.moveTo(cx, cyStar);
    ctx.lineTo(cx + Math.cos(a) * rad, cyStar + Math.sin(a) * rad);
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(cx, cyStar, 16, 0, Math.PI * 2); ctx.stroke();

  for (let s = 0; s < 7; s++) {
    const u = (s / 6 - 0.5) * 1.45;
    const sx = cx + Math.sin(u) * 136;
    const sy = H * 0.365 - Math.cos(u) * 62;
    ctx.beginPath(); ctx.arc(sx, sy, s === 3 ? 5.2 : 3.4, 0, Math.PI * 2); ctx.fill();
  }

  const yCor = H * 0.435;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(cx - 58, yCor + 20);
  ctx.lineTo(cx - 44, yCor - 16);
  ctx.lineTo(cx - 18, yCor + 5);
  ctx.lineTo(cx, yCor - 24);
  ctx.lineTo(cx + 18, yCor + 5);
  ctx.lineTo(cx + 44, yCor - 16);
  ctx.lineTo(cx + 58, yCor + 20);
  ctx.closePath();
  ctx.stroke();

  const yYun = H * 0.735;
  ctx.beginPath();
  ctx.moveTo(cx - 56, yYun); ctx.lineTo(cx + 56, yYun);
  ctx.lineTo(cx + 34, yYun + 26); ctx.lineTo(cx + 46, yYun + 56);
  ctx.lineTo(cx - 46, yYun + 56); ctx.lineTo(cx - 34, yYun + 26);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Erosión mineral orgánica: perfora sutilmente los trazos para que parezcan incrustados en roca rugosa y antigua
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const rnd = crearRnd(9187);
  for (let i = 0; i < 2400; i++) {
    const gx = rnd() * W, gy = rnd() * H;
    const a = 0.14 + rnd() * 0.42;
    ctx.fillStyle = `rgba(0,0,0,${a.toFixed(2)})`;
    ctx.fillRect(gx, gy, 1.5 + rnd() * 5.5, 1.2 + rnd() * 3.8);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return (_CACHE_TEX_PUERTA.durinInlay = tex);
}

// Generador PBR 256x256 de metal forjado / bronce envejecido a martillo (cero cuadrículas de ladrillo)
const _CACHE_METAL_PBR = {};
function _crearMaterialMetalForjado(tipo) {
  const clave = tipo || 'hierro';
  if (_CACHE_METAL_PBR[clave]) return _CACHE_METAL_PBR[clave];

  const cfg = {
    hierro:  { base: [56, 60, 68],   osc: [24, 27, 32],   rMin: 0.44, rMax: 0.72, metal: 0.80, rough: 0.64, ns: 0.95, sem: 401 },
    bronce:  { base: [176, 134, 68], osc: [76, 54, 24],   rMin: 0.30, rMax: 0.58, metal: 0.84, rough: 0.50, ns: 0.85, sem: 509 },
    mithril: { base: [168, 188, 206],osc: [84, 98, 114],  rMin: 0.26, rMax: 0.52, metal: 0.86, rough: 0.44, ns: 0.75, sem: 613 },
    cuerda:  { base: [138, 112, 74], osc: [68, 52, 30],   rMin: 0.82, rMax: 0.98, metal: 0.02, rough: 0.95, ns: 1.30, sem: 727 }
  }[clave] || { base: [56, 60, 68], osc: [24, 27, 32], rMin: 0.44, rMax: 0.72, metal: 0.80, rough: 0.64, ns: 0.95, sem: 401 };

  if (typeof document === 'undefined') {
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.base[0] / 255, cfg.base[1] / 255, cfg.base[2] / 255),
      roughness: cfg.rough,
      metalness: cfg.metal,
      vertexColors: true
    });
    return (_CACHE_METAL_PBR[clave] = m);
  }

  const S = 256;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const xD = cD.getContext('2d'), xN = cN.getContext('2d'), xR = cR.getContext('2d');
  const imD = xD.createImageData(S, S), imN = xN.createImageData(S, S), imR = xR.createImageData(S, S);
  const alt = new Float32Array(S * S);

  // Ruido periódico suave para golpes de martillo, cepillado fino y pátina en micro-huecos
  const h2 = (ix, iy, p, s) => {
    const x = ((ix % p) + p) % p, y = ((iy % p) + p) % p;
    const v = Math.sin(x * 127.1 + y * 311.7 + s * 41.3) * 43758.5453;
    return v - Math.floor(v);
  };
  const vPer = (u, v, freq, s) => {
    const fx = u * freq, fy = v * freq;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = h2(ix, iy, freq, s), b = h2(ix + 1, iy, freq, s);
    const c = h2(ix, iy + 1, freq, s), d = h2(ix + 1, iy + 1, freq, s);
    return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
  };

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const k = y * S + x;
      let h;
      if (clave === 'cuerda') {
        const trenza = Math.sin((u * 16 + v * 16) * Math.PI * 2) * 0.32 + Math.sin((u * 32 - v * 8) * Math.PI * 2) * 0.14;
        const fibra = vPer(u, v, 24, cfg.sem + 3) * 0.35 + vPer(u, v, 48, cfg.sem + 7) * 0.2;
        h = clamp(0.5 + trenza * 0.55 + (fibra - 0.27), 0, 1);
      } else {
        // Metal forjado: marcas de martillo suaves + cepillado direccional fino + micro-poros
        const martillo = vPer(u, v, 8, cfg.sem) * 0.45 + vPer(u, v, 16, cfg.sem + 5) * 0.32;
        const cepillo = vPer(u * 0.25, v * 2.0, 32, cfg.sem + 11) * 0.16;
        const micro = vPer(u, v, 48, cfg.sem + 19) * 0.12;
        h = clamp(martillo + cepillo + micro - 0.04, 0, 1);
      }
      alt[k] = h;
      const o = k * 4;
      const r = cfg.osc[0] + (cfg.base[0] - cfg.osc[0]) * h;
      const g = cfg.osc[1] + (cfg.base[1] - cfg.osc[1]) * h;
      const b = cfg.osc[2] + (cfg.base[2] - cfg.osc[2]) * h;
      imD.data[o] = r; imD.data[o + 1] = g; imD.data[o + 2] = b; imD.data[o + 3] = 255;

      const rg = Math.round((cfg.rMax + (cfg.rMin - cfg.rMax) * h) * 255);
      imR.data[o] = imR.data[o + 1] = imR.data[o + 2] = rg; imR.data[o + 3] = 255;
    }
  }

  const hAt = (x, y) => alt[((y + S) % S) * S + ((x + S) % S)];
  const str = clave === 'cuerda' ? 2.4 : 1.6;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (hAt(x + 1, y - 1) + 2 * hAt(x + 1, y) + hAt(x + 1, y + 1)) - (hAt(x - 1, y - 1) + 2 * hAt(x - 1, y) + hAt(x - 1, y + 1));
      const dy = (hAt(x - 1, y + 1) + 2 * hAt(x, y + 1) + hAt(x + 1, y + 1)) - (hAt(x - 1, y - 1) + 2 * hAt(x, y - 1) + hAt(x + 1, y - 1));
      const nx = -dx * str, ny = dy * str, nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const o = (y * S + x) * 4;
      imN.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      imN.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      imN.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      imN.data[o + 3] = 255;
    }
  }
  xD.putImageData(imD, 0, 0);
  xN.putImageData(imN, 0, 0);
  xR.putImageData(imR, 0, 0);

  const mkTex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };

  const mat = new THREE.MeshStandardMaterial({
    map: mkTex(cD, true),
    normalMap: mkTex(cN, false),
    normalScale: new THREE.Vector2(cfg.ns, cfg.ns),
    roughnessMap: mkTex(cR, false),
    roughness: cfg.rough,
    metalness: cfg.metal,
    vertexColors: true
  });
  return (_CACHE_METAL_PBR[clave] = mat);
}

export function crearPuertaMonumentalReal(el, ctx) {
  const p = el.props || {};
  const estilo = p.estilo || 'durin';
  const ancho = clamp(p.ancho || 6.5, 2.4, 24);
  const alto = clamp(p.alto || 7.8, 2.6, 26);
  const grosor = clamp(p.grosor || 2.2, 0.8, 8.0);
  const modoApertura = p.modoApertura || 'manual';
  const velocidad = clamp(p.velocidad || 0.9, 0.25, 2.8);
  const runasBrillo = p.runasBrillo == null ? 1.35 : clamp(p.runasBrillo, 0, 2.8);
  const conAntorchas = p.antorchas !== false;
  const semilla = p.semilla || 1;
  const rnd = crearRnd(semilla * 97 + 13);
  const esVerja = estilo === 'fortaleza';

  const g = new THREE.Group();
  g.name = 'PuertaMonumental_' + estilo;

  // Materiales 100% PBR Poly Haven 2K (piedra/roca/madera) + metal forjado a martillo sin patrones de ladrillo
  const defMarcoPH = estilo === 'enana'
    ? 'medieval_blocks_05'
    : (estilo === 'fortaleza' ? 'rustic_stone_wall_02' : 'stone_wall');
  const idMarcoPH = p.marcoPolyHaven || defMarcoPH;
  const idPiedraOscPH = (estilo === 'durin' || estilo === 'enana') ? 'volcanic_rock' : 'rock_08';

  const matPiedra = crearMaterialPolyHaven(idMarcoPH, {
    vertexColors: true,
    color: estilo === 'durin' ? '#b8bec8' : '#d6d2ca',
    roughness: 0.92,
    normalScale: 1.65,
    aoMapIntensity: 0.88,
    fallbackCategoria: 'piedra'
  });
  const matPiedraOscura = crearMaterialPolyHaven(idPiedraOscPH, {
    vertexColors: true,
    color: estilo === 'durin' ? '#7d8594' : (estilo === 'enana' ? '#8c8882' : '#96928b'),
    roughness: 0.93,
    normalScale: 1.75,
    aoMapIntensity: 0.90,
    fallbackCategoria: 'roca'
  });
  const matHierro = _crearMaterialMetalForjado('hierro');
  const matBronce = _crearMaterialMetalForjado(estilo === 'durin' ? 'mithril' : 'bronce');

  const halfW = ancho * 0.5;
  const anchoPilar = clamp(ancho * 0.23, 0.92, 2.9);
  const altoArco = estilo === 'durin' ? alto * 0.34 : (estilo === 'enana' ? alto * 0.22 : alto * 0.28);
  const yImposta = Math.max(alto * 0.58, alto - altoArco);
  const altoDintel = clamp(ancho * 0.25, 1.3, 3.4);
  const wTotal = ancho + anchoPilar * 2;
  const hTotal = alto + altoDintel;
  const escTex = clamp(ancho * 0.42, 2.0, 3.6);

  const evalArcoY = (u) => {
    if (estilo === 'durin') {
      const d = Math.abs(u - 0.5) * 2;
      return yImposta + altoArco * Math.pow(Math.max(0, 1 - d * d * 0.92), 0.62);
    }
    if (estilo === 'enana') {
      const d = Math.abs(u - 0.5) * 2;
      return d < 0.48 ? alto : yImposta + altoArco * (1 - (d - 0.48) / 0.52);
    }
    return yImposta + altoArco * Math.pow(Math.sin(u * Math.PI), 0.72);
  };

  // 1) Umbral empedrado sólidamente empotrado en el terreno (con losas biseladas)
  const geoUmbral = prepararGeoPuerta(new THREE.BoxGeometry(wTotal + 1.1, 1.05, grosor + 1.35), escTex * 0.85, 0.82, -0.45, hTotal, semilla + 1);
  const umbral = new THREE.Mesh(geoUmbral, matPiedraOscura);
  umbral.position.set(0, -0.44, 0);
  umbral.receiveShadow = true;
  umbral.castShadow = true;
  g.add(umbral);

  // Peldaño superior de desgaste en el paso
  const geoPeld = prepararGeoPuerta(new THREE.BoxGeometry(ancho + 0.5, 0.16, grosor + 0.55), escTex * 0.7, 0.88, 0.05, hTotal, semilla + 2);
  const peld = new THREE.Mesh(geoPeld, matPiedra);
  peld.position.set(0, 0.04, 0);
  peld.receiveShadow = true;
  g.add(peld);

  // 2) Jambas monumentales esculpidas en piedra PBR + columnas acanaladas + bloques de anclaje rocosos
  for (const lado of [-1, 1]) {
    const px = lado * (halfW + anchoPilar * 0.5);

    // Doble zócalo escalonado de sillería oscura
    const basaInf = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar * 1.34, 0.62, grosor * 1.34), escTex * 0.75, 0.80, 0.3, hTotal, semilla + 3),
      matPiedraOscura
    );
    basaInf.position.set(px, 0.24, 0);
    basaInf.castShadow = true; basaInf.receiveShadow = true;
    g.add(basaInf);

    const basaSup = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar * 1.18, 0.56, grosor * 1.18), escTex * 0.8, 0.88, 0.75, hTotal, semilla + 4),
      matPiedra
    );
    basaSup.position.set(px, 0.82, 0);
    basaSup.castShadow = true; basaSup.receiveShadow = true;
    g.add(basaSup);

    // Fuste principal de mampostería Poly Haven
    const fuste = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar, alto + 0.35, grosor), escTex, 0.94, alto * 0.5, hTotal, semilla + 5),
      matPiedra
    );
    fuste.position.set(px, (alto + 0.35) * 0.5, 0);
    fuste.castShadow = true; fuste.receiveShadow = true;
    g.add(fuste);

    // Contrafuerte lateral en talud (integra la puerta con muros o laderas)
    const geoContraf = prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar * 0.58, yImposta * 0.72, grosor * 0.88), escTex * 0.85, 0.84, yImposta * 0.35, hTotal, semilla + 6);
    const contraf = new THREE.Mesh(geoContraf, matPiedraOscura);
    contraf.position.set(px + lado * (anchoPilar * 0.62), yImposta * 0.35, 0);
    contraf.castShadow = true; contraf.receiveShadow = true;
    g.add(contraf);

    // Columnas adosadas acanaladas (en cara frontal y trasera) + zunchos metálicos forjados
    if (estilo === 'durin' || estilo === 'enana') {
      for (const zCara of [-1, 1]) {
        const colAd = new THREE.Mesh(
          prepararGeoPuerta(new THREE.CylinderGeometry(anchoPilar * 0.21, anchoPilar * 0.26, yImposta - 0.6, 10), escTex * 0.7, 0.90, yImposta * 0.5, hTotal, semilla + 7),
          matPiedraOscura
        );
        colAd.position.set(px - lado * anchoPilar * 0.28, (yImposta + 0.5) * 0.5, zCara * (grosor * 0.48));
        colAd.castShadow = true; colAd.receiveShadow = true;
        g.add(colAd);
      }
      // Anillo metálico envejecido bajo el capitel
      const aroCap = new THREE.Mesh(
        prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar * 1.18, 0.24, grosor * 1.18), 1.4, 0.92, yImposta, hTotal, semilla + 8),
        matBronce
      );
      aroCap.position.set(px, yImposta - 0.04, 0);
      aroCap.castShadow = true; aroCap.receiveShadow = true;
      g.add(aroCap);
    }

    // Capitel tallado en dos niveles
    const capInf = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar * 1.16, 0.34, grosor * 1.16), escTex * 0.75, 0.92, yImposta + 0.2, hTotal, semilla + 9),
      matPiedraOscura
    );
    capInf.position.set(px, yImposta + 0.20, 0);
    capInf.castShadow = true; capInf.receiveShadow = true;
    g.add(capInf);

    const capSup = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(anchoPilar * 1.30, 0.38, grosor * 1.28), escTex * 0.75, 0.96, yImposta + 0.5, hTotal, semilla + 10),
      matPiedra
    );
    capSup.position.set(px, yImposta + 0.52, 0);
    capSup.castShadow = true; capSup.receiveShadow = true;
    g.add(capSup);

    // Bloques de roca natural al pie de las jambas para enraizar la puerta al terreno / ladera
    for (let k = 0; k < 3; k++) {
      const rx = px + lado * (anchoPilar * (0.68 + k * 0.24)) + (rnd() - 0.5) * 0.35;
      const rz = (k - 1) * grosor * 0.38 + (rnd() - 0.5) * 0.32;
      const sc = clamp(anchoPilar * (0.42 + rnd() * 0.26), 0.55, 1.45);
      const geoR = prepararGeoPuerta(geoRocaForma(k % 2 === 0 ? 'bloque' : 'laja', k % 3).clone(), escTex * 0.65, 0.78, 0.2, hTotal, semilla + 20 + k);
      const roca = new THREE.Mesh(geoR, matPiedraOscura);
      roca.position.set(rx, -0.08 + rnd() * 0.14, rz);
      roca.scale.set(sc * 1.15, sc * 0.68, sc);
      roca.rotation.y = rnd() * Math.PI * 2;
      roca.castShadow = true; roca.receiveShadow = true;
      g.add(roca);
    }
  }

  // 3) Arco y frontón superior en piedra PBR + dovelas individuales esculpidas en 3D
  const formaMarco = new THREE.Shape();
  const halfExt = wTotal * 0.5;
  formaMarco.moveTo(-halfExt, yImposta);
  formaMarco.lineTo(halfExt, yImposta);
  if (estilo === 'durin') {
    formaMarco.lineTo(halfExt, alto + altoDintel * 0.52);
    formaMarco.lineTo(0, hTotal + altoDintel * 0.56);
    formaMarco.lineTo(-halfExt, alto + altoDintel * 0.52);
  } else if (estilo === 'enana') {
    formaMarco.lineTo(halfExt, alto + altoDintel * 0.72);
    formaMarco.lineTo(halfExt * 0.64, hTotal + 0.35);
    formaMarco.lineTo(-halfExt * 0.64, hTotal + 0.35);
    formaMarco.lineTo(-halfExt, alto + altoDintel * 0.72);
  } else {
    formaMarco.lineTo(halfExt, hTotal);
    formaMarco.lineTo(-halfExt, hTotal);
  }
  formaMarco.closePath();

  const hueco = new THREE.Path();
  hueco.moveTo(-halfW, yImposta - 0.05);
  const segArc = 18;
  for (let i = 0; i <= segArc; i++) {
    const u = i / segArc;
    hueco.lineTo(-halfW + u * ancho, evalArcoY(u));
  }
  hueco.lineTo(halfW, yImposta - 0.05);
  hueco.closePath();
  formaMarco.holes.push(hueco);

  const geoArcoSup = new THREE.ExtrudeGeometry(formaMarco, {
    depth: grosor * 1.04,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.10,
    bevelSegments: 2
  });
  geoArcoSup.translate(0, 0, -grosor * 0.52);
  prepararGeoPuerta(geoArcoSup, escTex, 0.94, 0, hTotal, semilla + 11);
  const mallaArcoSup = new THREE.Mesh(geoArcoSup, matPiedra);
  mallaArcoSup.castShadow = true;
  mallaArcoSup.receiveShadow = true;
  g.add(mallaArcoSup);

  // Arquivolta de dovelas de piedra tallada en 3D siguiendo exactamente la curva del arco
  const nDov = 11;
  const hDov = clamp(altoDintel * 0.34, 0.42, 0.95);
  const wDov = (ancho / nDov) * 1.18;
  for (let i = 0; i < nDov; i++) {
    const u0 = (i + 0.08) / nDov;
    const u1 = (i + 0.92) / nDov;
    const um = (i + 0.5) / nDov;
    const x0 = -halfW + u0 * ancho, y0 = evalArcoY(u0);
    const x1 = -halfW + u1 * ancho, y1 = evalArcoY(u1);
    const xm = -halfW + um * ancho, ym = evalArcoY(um);
    const angT = Math.atan2(y1 - y0, x1 - x0);
    const nx = -Math.sin(angT), ny = Math.cos(angT);
    const esClave = i === Math.floor(nDov / 2);
    const hBlk = esClave ? hDov * 1.38 : hDov * (0.94 + (i % 2) * 0.12);
    const dBlk = grosor * 1.04 + (esClave ? 0.44 : (0.34 + (i % 2) * 0.05));
    const geoDov = prepararGeoPuerta(new THREE.BoxGeometry(wDov * (esClave ? 1.18 : 1.0), hBlk, dBlk), escTex * 0.65, esClave ? 0.95 : 0.88, ym, hTotal, semilla + 30 + i);
    const dov = new THREE.Mesh(geoDov, (esClave || i % 2 === 0) ? matPiedraOscura : matPiedra);
    dov.position.set(xm + nx * (hBlk * 0.42), ym + ny * (hBlk * 0.42), 0);
    dov.rotation.z = angT;
    dov.castShadow = true;
    dov.receiveShadow = true;
    g.add(dov);
  }

  // Cornisa superior y almenas de piedra PBR en estilo Fortaleza
  if (estilo === 'fortaleza') {
    const cornisa = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(wTotal + 0.55, 0.42, grosor * 1.34), escTex * 0.75, 0.88, hTotal, hTotal, semilla + 12),
      matPiedraOscura
    );
    cornisa.position.set(0, hTotal - 0.10, 0);
    cornisa.castShadow = true; cornisa.receiveShadow = true;
    g.add(cornisa);

    const nCan = Math.max(5, Math.round(wTotal / 1.15));
    const pasoCan = wTotal / nCan;
    for (let i = 0; i < nCan; i++) {
      const can = new THREE.Mesh(
        prepararGeoPuerta(new THREE.BoxGeometry(0.32, 0.44, grosor * 1.24), 1.4, 0.84, hTotal - 0.4, hTotal, semilla + 50 + i),
        matPiedraOscura
      );
      can.position.set(-halfExt + pasoCan * (i + 0.5), hTotal - 0.48, 0);
      can.castShadow = true;
      g.add(can);
    }

    const nAlm = Math.max(4, Math.round(wTotal / 1.55));
    const pasoA = wTotal / nAlm;
    for (let i = 0; i < nAlm; i++) {
      const alm = new THREE.Mesh(
        prepararGeoPuerta(new THREE.BoxGeometry(pasoA * 0.56, 0.98, grosor * 0.44), escTex * 0.7, 0.92, hTotal + 0.5, hTotal, semilla + 70 + i),
        matPiedra
      );
      alm.position.set(-halfExt + pasoA * (i + 0.5), hTotal + 0.52, grosor * 0.34);
      alm.castShadow = true; alm.receiveShadow = true;
      g.add(alm);
    }
  }

  // 4) HOJAS BATIENTES PBR CON RELIEVE 3D (Durin / Enana / Madera) o VERJA LEVADIZA FORJADA (Fortaleza)
  let pivotIzq = null, pivotDer = null, grupoReja = null;
  let matRunasOverlay = null, luzRunas = null;
  const alturaLibreHoja = alto - 0.04;
  const yAperturaMax = Math.max(2.2, alto * 0.84);

  if (esVerja) {
    // Verja levadiza de hierro forjado PBR con placas remachadas y cadenas de eslabones reales
    grupoReja = new THREE.Group();
    const nBarV = Math.max(5, Math.round(ancho / 0.52));
    const rBar = clamp(ancho * 0.012, 0.048, 0.095);
    const geoBarV = prepararGeoPuerta(new THREE.CylinderGeometry(rBar, rBar, alturaLibreHoja, 8), 1.2, 0.92, alturaLibreHoja * 0.5, alto, semilla + 80);
    const geoPunta = prepararGeoPuerta(new THREE.ConeGeometry(rBar * 1.48, 0.38, 6), 1.0, 0.86, 0.2, alto, semilla + 81);
    const xsBar = [];
    for (let i = 0; i < nBarV; i++) {
      const bx = -halfW + 0.24 + (i / Math.max(1, nBarV - 1)) * (ancho - 0.48);
      xsBar.push(bx);
      const bar = new THREE.Mesh(geoBarV, matHierro);
      bar.position.set(bx, alturaLibreHoja * 0.5 + 0.18, 0);
      bar.castShadow = true; bar.receiveShadow = true;
      grupoReja.add(bar);

      const pua = new THREE.Mesh(geoPunta, matHierro);
      pua.rotation.x = Math.PI;
      pua.position.set(bx, 0.16, 0);
      pua.castShadow = true;
      grupoReja.add(pua);
    }
    const nBarH = Math.max(3, Math.round(alturaLibreHoja / 1.42));
    const geoBarH = prepararGeoPuerta(new THREE.BoxGeometry(ancho + 0.14, rBar * 2.6, rBar * 3.0), 1.4, 0.90, alto * 0.5, alto, semilla + 82);
    const geoPlaca = prepararGeoPuerta(new THREE.BoxGeometry(rBar * 3.8, rBar * 3.8, rBar * 3.5), 0.8, 0.96, alto * 0.5, alto, semilla + 83);
    for (let j = 0; j < nBarH; j++) {
      const by = 0.58 + (j / Math.max(1, nBarH - 1)) * (alturaLibreHoja - 0.95);
      const trav = new THREE.Mesh(geoBarH, matHierro);
      trav.position.set(0, by, 0);
      trav.castShadow = true; trav.receiveShadow = true;
      grupoReja.add(trav);

      // Placas de unión forjadas con remaches en cada cruce de barras
      for (let i = 0; i < xsBar.length; i += 2) {
        const pl = new THREE.Mesh(geoPlaca, matBronce);
        pl.position.set(xsBar[i], by, 0);
        grupoReja.add(pl);
      }
    }
    // Dos cadenas de eslabones 3D reales de hierro forjado
    const geoEslabon = prepararGeoPuerta(new THREE.TorusGeometry(0.10, 0.028, 6, 12), 0.6, 0.92, alto, alto, semilla + 84);
    for (const lado of [-1, 1]) {
      const cxCad = lado * halfW * 0.58;
      const nEsl = Math.max(5, Math.round((alto * 0.42) / 0.15));
      for (let k = 0; k < nEsl; k++) {
        const esl = new THREE.Mesh(geoEslabon, matHierro);
        esl.position.set(cxCad, alturaLibreHoja + k * 0.15, 0);
        esl.rotation.y = (k % 2) * (Math.PI * 0.5);
        grupoReja.add(esl);
      }
    }
    g.add(grupoReja);
  } else {
    // Dos hojas monumentales de piedra PBR o roble envejecido PBR con relieves 3D y herrajes forjados
    const wHoja = halfW - 0.025;
    const espHoja = clamp(grosor * 0.19, 0.26, 0.64);

    const defHojaPH = estilo === 'durin'
      ? 'rock_wall_04'
      : (estilo === 'enana' ? 'stone_tile_wall' : 'dark_wood');
    const idHojaPH = p.hojaPolyHaven || defHojaPH;

    const matHoja = crearMaterialPolyHaven(idHojaPH, {
      vertexColors: true,
      color: estilo === 'durin' ? '#7a8392' : (estilo === 'enana' ? '#8c9098' : '#b89b7c'),
      roughness: estilo === 'madera' ? 0.90 : (estilo === 'enana' ? 0.82 : 0.86),
      metalness: estilo === 'enana' ? 0.14 : (estilo === 'durin' ? 0.08 : 0.04),
      normalScale: estilo === 'madera' ? 1.75 : 1.65,
      aoMapIntensity: 0.88,
      fallbackCategoria: estilo === 'madera' ? 'madera' : 'roca'
    });

    if (estilo === 'durin') {
      const txInlay = _texturaRunasDurinInlay();
      matRunasOverlay = new THREE.MeshBasicMaterial({
        map: txInlay,
        color: new THREE.Color('#9ce2ff'),
        transparent: true,
        opacity: clamp(runasBrillo * 0.55, 0, 0.95),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });
      luzRunas = new THREE.PointLight('#74d4ff', runasBrillo * 1.9, Math.max(10, ancho * 1.75), 1.65);
      luzRunas.position.set(0, alto * 0.52, grosor * 0.62);
      g.add(luzRunas);
    }

    const geoRemache = prepararGeoPuerta(new THREE.SphereGeometry(clamp(ancho * 0.012, 0.04, 0.09), 7, 6), 0.6, 0.95, 1.0, alto, semilla + 91);

    const construirHoja = (lado) => {
      const piv = new THREE.Group();
      piv.position.set(lado * halfW, 0.04, 0);

      // Perfil de media hoja recortado siguiendo la curva exacta del arco
      const sh = new THREE.Shape();
      const xBis = 0;
      const xCen = -lado * wHoja;
      sh.moveTo(xBis, 0);
      sh.lineTo(xCen, 0);
      sh.lineTo(xCen, alto - 0.06);
      const pasosH = 10;
      for (let i = 1; i <= pasosH; i++) {
        const f = i / pasosH;
        const uGlob = lado < 0 ? (0.5 - f * 0.5) : (0.5 + f * 0.5);
        const lx = xCen + (xBis - xCen) * f;
        sh.lineTo(lx, Math.max(yImposta - 0.05, evalArcoY(uGlob) - 0.05));
      }
      sh.closePath();

      const geoH = new THREE.ExtrudeGeometry(sh, {
        depth: espHoja,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.04,
        bevelSegments: 2
      });
      geoH.translate(0, 0, -espHoja * 0.5);
      // UVs métricos reales para que el grano PBR de piedra/madera de Poly Haven no se estire nunca
      prepararGeoPuerta(geoH, estilo === 'madera' ? clamp(ancho * 0.34, 1.6, 2.8) : escTex * 0.85, 0.92, 0.04, alto, semilla + (lado < 0 ? 101 : 102));

      // Espesor real de la hoja incluyendo el bisel frontal y trasero (0.05 × 2 = 0.10) para evitar cualquier z-fighting
      const espTotalHoja = espHoja + 0.10;
      const halfEsp = espTotalHoja * 0.5;

      const mallaH = new THREE.Mesh(geoH, matHoja);
      mallaH.castShadow = true;
      mallaH.receiveShadow = true;
      piv.add(mallaH);

      // 4A) En Puertas de Durin: capa fina de runas de ithildin grabadas directamente sobre el relieve real de la roca
      if (estilo === 'durin' && matRunasOverlay) {
        const geoRuna = new THREE.ShapeGeometry(sh, 10);
        const posR = geoRuna.attributes.position;
        const uvR = geoRuna.attributes.uv;
        for (let i = 0; i < posR.count; i++) {
          const vx = posR.getX(i);
          const vy = posR.getY(i);
          const fracAncho = clamp(Math.abs(vx) / Math.max(0.1, wHoja), 0, 1);
          const uTex = lado < 0 ? (fracAncho * 0.5) : (1.0 - fracAncho * 0.5);
          const vTex = clamp(vy / Math.max(0.1, alto), 0, 1);
          uvR.setXY(i, uTex, vTex);
        }
        uvR.needsUpdate = true;

        const rFrente = new THREE.Mesh(geoRuna, matRunasOverlay);
        rFrente.position.z = halfEsp + 0.016;
        piv.add(rFrente);

        const rDorso = new THREE.Mesh(geoRuna, matRunasOverlay);
        rDorso.position.z = -(halfEsp + 0.016);
        piv.add(rDorso);

        // Moldura lateral de piedra tallada oscura en el encuentro central de las dos hojas (sobresale limpiamente)
        const junCentral = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(0.16, alto * 0.86, espTotalHoja + 0.09), 1.4, 0.86, alto * 0.43, alto, semilla + 109),
          matPiedraOscura
        );
        junCentral.position.set(xCen + lado * 0.08, alto * 0.43, 0);
        piv.add(junCentral);
      }

      // 4B) En Portón Enano: casetones esculpidos en 3D, marcos de bronce forjado y relieves geométricos reales (cero z-fighting)
      if (estilo === 'enana') {
        // Marcos verticales de piedra oscura sobresaliendo +0.08 m sobre la cara biselada
        for (const fracX of [0.11, 0.89]) {
          const mont = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(wHoja * 0.11, yImposta * 0.90, espTotalHoja + 0.08), 1.6, 0.86, yImposta * 0.46, alto, semilla + 112),
            matPiedraOscura
          );
          mont.position.set(xCen * fracX, yImposta * 0.46, 0);
          mont.castShadow = true; mont.receiveShadow = true;
          piv.add(mont);
        }

        // Bandas horizontales de bronce forjado sobresaliendo limpiamente por delante de los montantes (+0.15 m)
        const hBar = clamp(alto * 0.036, 0.14, 0.30);
        const ysRail = [alto * 0.12, alto * 0.40, alto * 0.66, yImposta * 0.94];
        for (const yh of ysRail) {
          const banda = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(wHoja * 0.92, hBar, espTotalHoja + 0.15), 1.4, 0.92, yh, alto, semilla + 111),
            matBronce
          );
          banda.position.set(xCen * 0.5, yh, 0);
          banda.castShadow = true; banda.receiveShadow = true;
          piv.add(banda);

          // Remaches de hierro forjado por delante de la banda de bronce
          for (let r = 0; r < 4; r++) {
            const rx = xCen * (0.14 + r * 0.24);
            for (const zc of [-1, 1]) {
              const rem = new THREE.Mesh(geoRemache, matHierro);
              rem.position.set(rx, yh, zc * (halfEsp + 0.095));
              piv.add(rem);
            }
          }
        }

        // Rombos enanos escalonados en bronce + núcleo de piedra oscura
        const tamRombo = clamp(wHoja * 0.25, 0.32, 0.82);
        for (const yRom of [alto * 0.26, alto * 0.53]) {
          const rombo = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(tamRombo, tamRombo, espTotalHoja + 0.12), 1.1, 0.94, yRom, alto, semilla + 113),
            matBronce
          );
          rombo.position.set(xCen * 0.5, yRom, 0);
          rombo.rotation.z = Math.PI * 0.25;
          rombo.castShadow = true; rombo.receiveShadow = true;
          piv.add(rombo);

          const nucleo = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(tamRombo * 0.56, tamRombo * 0.56, espTotalHoja + 0.20), 1.0, 0.84, yRom, alto, semilla + 114),
            matPiedraOscura
          );
          nucleo.position.set(xCen * 0.5, yRom, 0);
          nucleo.rotation.z = Math.PI * 0.25;
          nucleo.castShadow = true;
          piv.add(nucleo);
        }
      }

      // 4C) En Portón de Roble: listones 3D en relieve, bisagras de hierro forjado y tachuelas (cero z-fighting)
      if (estilo === 'madera') {
        const nList = Math.max(3, Math.round(wHoja / 0.55));
        for (let k = 1; k < nList; k++) {
          const lx = xCen * (k / nList);
          const list = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(0.06, yImposta * 0.92, espTotalHoja + 0.05), 1.5, 0.78, yImposta * 0.47, alto, semilla + 120 + k),
            matHoja
          );
          list.position.set(lx, yImposta * 0.47, 0);
          list.castShadow = true;
          piv.add(list);
        }
        const ysBis = [alto * 0.16, alto * 0.48, yImposta * 0.90];
        const hBis = clamp(alto * 0.044, 0.16, 0.34);
        for (const yh of ysBis) {
          const banda = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(wHoja * 0.90, hBis, espTotalHoja + 0.12), 1.2, 0.88, yh, alto, semilla + 130),
            matHierro
          );
          banda.position.set(xCen * 0.47, yh, 0);
          banda.castShadow = true; banda.receiveShadow = true;
          piv.add(banda);

          const gozne = new THREE.Mesh(
            prepararGeoPuerta(new THREE.CylinderGeometry(hBis * 0.42, hBis * 0.42, hBis * 1.45, 8), 0.8, 0.92, yh, alto, semilla + 131),
            matHierro
          );
          gozne.position.set(-lado * 0.06, yh, 0);
          piv.add(gozne);

          for (let r = 0; r < 5; r++) {
            const rx = xCen * (0.10 + r * 0.195);
            for (const zc of [-1, 1]) {
              const tach = new THREE.Mesh(geoRemache, matHierro);
              tach.position.set(rx, yh, zc * (halfEsp + 0.08));
              piv.add(tach);
            }
          }
        }
      }

      // Argolla / aldabón forjado monumental en ambas caras (claramente delante del relieve)
      const yArg = clamp(alto * 0.30, 1.35, 2.65);
      const rArg = clamp(ancho * 0.040, 0.17, 0.40);
      const matArg = estilo === 'madera' ? matHierro : matBronce;
      for (const zCara of [-1, 1]) {
        const escudo = new THREE.Mesh(
          prepararGeoPuerta(new THREE.CylinderGeometry(rArg * 0.68, rArg * 0.78, 0.10, 12), 0.8, 0.92, yArg, alto, semilla + 140),
          matArg
        );
        escudo.rotation.x = Math.PI * 0.5;
        escudo.position.set(xCen * 0.78, yArg, zCara * (halfEsp + 0.055));
        escudo.castShadow = true;
        piv.add(escudo);

        const aro = new THREE.Mesh(
          prepararGeoPuerta(new THREE.TorusGeometry(rArg, rArg * 0.17, 10, 20), 0.8, 0.95, yArg, alto, semilla + 141),
          matArg
        );
        aro.position.set(xCen * 0.78, yArg - rArg * 0.78, zCara * (halfEsp + 0.12));
        aro.castShadow = true;
        piv.add(aro);
      }

      return piv;
    };

    pivotIzq = construirHoja(-1);
    pivotDer = construirHoja(1);
    g.add(pivotIzq, pivotDer);
  }

  // 5) Antorchas / braseros flanqueando los pilares exteriores
  const animAntorchas = [];
  if (conAntorchas) {
    const yAnt = clamp(alto * 0.44, 2.2, 4.4);
    for (const lado of [-1, 1]) {
      const ant = construirModeloAntorcha({
        estilo: (estilo === 'durin' || estilo === 'enana') ? 'brasero' : 'pared',
        colorLlama: estilo === 'durin' ? '#ff9d3b' : '#ff8224',
        tam: clamp(ancho * 0.13, 0.72, 1.25),
        intensidad: 7.5,
        alcance: Math.max(16, ancho * 2.8),
        incluirLuz: true,
        incluirChispas: true,
        fase: lado < 0 ? 0.8 : 3.9,
        tiempoUniform: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null
      });
      ant.grupo.position.set(
        lado * (halfW + anchoPilar * 0.54),
        (estilo === 'durin' || estilo === 'enana') ? 0.78 : yAnt,
        grosor * 0.68
      );
      g.add(ant.grupo);
      animAntorchas.push(ant.animar);
    }
  }

  // 6) Estado interactivo, cinemática amortiguada y sincronización en vivo con MundoSDK
  const abiertaInit = modoApertura === 'abierta' || (modoApertura !== 'cerrada' && !!p.abierta);
  const estado = {
    id: el.id,
    nombre: el.nombre || (estilo === 'durin' ? 'Puertas de Durin' : estilo === 'enana' ? 'Portón Enano' : estilo === 'fortaleza' ? 'Verja de Fortaleza' : 'Portón de Roble'),
    estilo,
    modoApertura,
    abierta: abiertaInit,
    objetivo: abiertaInit ? 1 : 0,
    progreso: abiertaInit ? 1 : 0,
    proximidad: 0,
    ancho,
    alto,
    grosor,
    sonido: p.sonido !== false,
    radioInteraccion: Math.max(4.8, ancho * 0.82 + 2.2)
  };

  let ultimoBloqueo = null;
  const aplicarPose = () => {
    const u = clamp(estado.progreso, 0, 1);
    const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    if (esVerja && grupoReja) {
      grupoReja.position.y = ease * yAperturaMax;
    } else if (pivotIzq && pivotDer) {
      const angMax = 1.76; // ~101° abriendo hacia el interior (-Z)
      pivotIzq.rotation.y = ease * angMax;
      pivotDer.rotation.y = -ease * angMax;
    }
    const abiertoFisico = u >= 0.52;
    if (abiertoFisico !== ultimoBloqueo) {
      ultimoBloqueo = abiertoFisico;
      if (ctx && ctx.escena && ctx.escena.sdk && typeof ctx.escena.sdk.actualizarEstadoPuerta === 'function') {
        ctx.escena.sdk.actualizarEstadoPuerta(el.id, u);
      }
    }
  };

  const setAbierta = (v, inmediato) => {
    if (estado.modoApertura === 'cerrada' && !inmediato) return false;
    const prev = estado.abierta;
    estado.abierta = !!v;
    estado.objetivo = estado.abierta ? 1 : 0;
    if (inmediato) {
      estado.progreso = estado.objetivo;
      aplicarPose();
    }
    if (prev !== estado.abierta && !inmediato && estado.sonido && ctx && ctx.escena && ctx.escena.audio && typeof ctx.escena.audio.reproducirPuerta === 'function') {
      ctx.escena.audio.reproducirPuerta(estilo, estado.abierta);
    }
    return true;
  };

  g.userData.esPuertaMonumental = true;
  g.userData.puertaEstado = estado;
  g.userData.setAbierta = setAbierta;
  g.userData.alternar = () => setAbierta(!estado.abierta, false);
  g.userData.setProximidad = (prox) => { estado.proximidad = clamp(prox || 0, 0, 1); };
  g.userData.animar = (t, dt) => {
    const step = Math.min(0.1, Math.max(0.001, dt || 0.016));
    const diff = estado.objetivo - estado.progreso;
    if (Math.abs(diff) > 0.0005) {
      const maxDelta = velocidad * 0.58 * step;
      if (Math.abs(diff) <= maxDelta) estado.progreso = estado.objetivo;
      else estado.progreso += Math.sign(diff) * maxDelta;
      aplicarPose();
    }
    // Resplandor sutil del grabado en ithildin sobre la roca real (se intensifica al acercarse o abrirse)
    if (matRunasOverlay) {
      const pulso = 0.88 + 0.12 * Math.sin(t * 2.1);
      const boostProx = 0.72 + estado.proximidad * 0.75 + Math.sin(estado.progreso * Math.PI) * 0.55;
      const brilloFinal = runasBrillo * pulso * boostProx;
      matRunasOverlay.opacity = clamp(brilloFinal * 0.52, 0, 0.96);
      matRunasOverlay.visible = matRunasOverlay.opacity > 0.015;
      if (luzRunas) {
        luzRunas.intensity = brilloFinal * 1.9 * (1.0 - estado.progreso * 0.45);
      }
    }
    for (let i = 0; i < animAntorchas.length; i++) animAntorchas[i](t);
  };

  aplicarPose();
  for (let i = 0; i < animAntorchas.length; i++) animAntorchas[i](0);
  return g;
}

// ============================================================================
// 5. PUENTE COLGANTE Y VIADUCTO TRANSITABLE (cuerda, piedra enana, hierro)
//    Tablero curvo real (catenaria / arco) sincronizado con MundoSDK.
// ============================================================================

function _prepararGeoTubo(geo, repU, brillo) {
  const pos = geo.attributes.position;
  if (!pos) return geo;
  const uv = geo.attributes.uv;
  if (uv && repU && repU !== 1) {
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repU);
    uv.needsUpdate = true;
  }
  if (uv) geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uv.array), 2));
  const b = brillo == null ? 0.94 : brillo;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    col[i * 3] = b;
    col[i * 3 + 1] = b * 0.98;
    col[i * 3 + 2] = b * 0.95;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function flechaEfectivaPuente(estilo, largo, flecha) {
  const L = clamp(largo || 22, 6, 120);
  if (estilo === 'piedra_enana') {
    return -clamp(Math.abs(flecha == null ? 1.2 : flecha), 0.1, Math.min(3.2, L * 0.12)) * 0.55;
  }
  return clamp(flecha == null ? 1.8 : Math.abs(flecha), 0.15, Math.min(6.5, L * 0.22));
}

export function perfilPuenteColgante(largo, flechaEff, lz) {
  const L = Math.max(4, largo || 22);
  const halfL = L * 0.5;
  if (Math.abs(lz) > halfL + 0.5) return null;
  const u = clamp((lz + halfL) / L, 0, 1);
  const y = -4 * flechaEff * u * (1 - u);
  const pendiente = (-4 * flechaEff * (1 - 2 * u)) / L;
  return { y, u, pendiente };
}

export function crearPuenteColganteReal(el, ctx) {
  const p = el.props || {};
  const estilo = p.estilo || 'cuerda';
  const ancho = clamp(p.ancho || 3.4, 1.8, 12);
  const largo = clamp(p.largo || 22, 6, 120);
  const flechaEff = flechaEfectivaPuente(estilo, largo, p.flecha);
  const semilla = p.semilla || 1;
  const rnd = crearRnd(semilla * 131 + 17);
  const halfW = ancho * 0.5;
  const halfL = largo * 0.5;
  const esPiedra = estilo === 'piedra_enana';
  const esHierro = estilo === 'hierro';

  const g = new THREE.Group();
  g.name = 'PuenteColgante_' + estilo;

  const idMaderaPH = p.maderaPolyHaven || 'dark_wood';
  const idPiedraPH = p.piedraPolyHaven || (esPiedra ? 'medieval_blocks_05' : (esHierro ? 'rustic_stone_wall_02' : 'stone_wall'));

  const matPiedra = crearMaterialPolyHaven(idPiedraPH, {
    vertexColors: true,
    color: esHierro ? '#9a9fa8' : '#d2cec6',
    roughness: 0.92,
    normalScale: 1.6,
    aoMapIntensity: 0.88,
    fallbackCategoria: 'piedra'
  });
  const matPiedraOsc = crearMaterialPolyHaven('rock_wall_04', {
    vertexColors: true,
    color: '#88847e',
    roughness: 0.94,
    normalScale: 1.7,
    aoMapIntensity: 0.90,
    fallbackCategoria: 'roca'
  });
  const matMadera = crearMaterialPolyHaven(idMaderaPH, {
    vertexColors: true,
    color: '#c2a684',
    roughness: 0.86,
    normalScale: 1.45,
    aoMapIntensity: 0.85,
    fallbackCategoria: 'madera'
  });
  const matHierro = _crearMaterialMetalForjado('hierro');
  const matBronce = _crearMaterialMetalForjado(esPiedra ? 'bronce' : 'mithril');
  const matCuerda = _crearMaterialMetalForjado(esHierro ? 'hierro' : 'cuerda');

  const hTorre = clamp(largo * 0.16, 2.8, 6.2);
  const animAntorchas = [];

  // 1) Estribos de anclaje en ambas orillas (z = ±halfL), profundamente hincados en el terreno
  for (const extremo of [-1, 1]) {
    const zEstribo = extremo * (halfL + 1.05);
    const estribo = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(ancho + 1.8, 3.6, 2.3), 2.4, 0.86, -1.6, 5.0, semilla + extremo * 3),
      matPiedra
    );
    estribo.position.set(0, -1.65, zEstribo);
    estribo.castShadow = true; estribo.receiveShadow = true;
    g.add(estribo);

    // Losa de acceso ligeramente en rampa para empalmar con el terreno sin escalón
    const rampaAcc = new THREE.Mesh(
      prepararGeoPuerta(new THREE.BoxGeometry(ancho + 0.5, 0.28, 1.8), 2.0, 0.90, 0.0, 3.0, semilla + extremo * 5),
      esPiedra ? matPiedra : matMadera
    );
    rampaAcc.position.set(0, -0.08, extremo * (halfL + 1.7));
    rampaAcc.rotation.x = extremo * 0.09;
    rampaAcc.castShadow = true; rampaAcc.receiveShadow = true;
    g.add(rampaAcc);

    // Rocas de apoyo natural al pie de cada estribo
    for (let k = 0; k < 4; k++) {
      const ladoR = k % 2 === 0 ? -1 : 1;
      const sc = 0.65 + rnd() * 0.55;
      const geoR = prepararGeoPuerta(geoRocaForma(k % 2 === 0 ? 'bloque' : 'losa', k % 3).clone(), 1.8, 0.78, -0.5, 3.5, semilla + 40 + k + extremo * 7);
      const rM = new THREE.Mesh(geoR, matPiedraOsc);
      rM.position.set(
        ladoR * (halfW + 0.75 + rnd() * 0.65),
        -0.45 - rnd() * 0.45,
        zEstribo + (rnd() - 0.5) * 1.6
      );
      rM.scale.set(sc * 1.15, sc * 0.72, sc);
      rM.rotation.y = rnd() * Math.PI * 2;
      rM.castShadow = true; rM.receiveShadow = true;
      g.add(rM);
    }

    // Torres / pilones de suspensión o pilastras monumentales de entrada
    if (esPiedra) {
      for (const lado of [-1, 1]) {
        const px = lado * (halfW + 0.44);
        const pil = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(0.92, 2.35, 1.05), 1.8, 0.92, 1.0, 4.0, semilla + 11 + lado),
          matPiedra
        );
        pil.position.set(px, 0.95, extremo * (halfL + 0.35));
        pil.castShadow = true; pil.receiveShadow = true;
        g.add(pil);

        const cap = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(1.08, 0.24, 1.22), 1.4, 0.96, 2.1, 4.0, semilla + 12),
          matBronce
        );
        cap.position.set(px, 2.22, extremo * (halfL + 0.35));
        cap.castShadow = true; cap.receiveShadow = true;
        g.add(cap);
      }
    } else {
      const zPilon = extremo * (halfL + 0.18);
      for (const lado of [-1, 1]) {
        const px = lado * (halfW + 0.22);
        // Base de piedra del pilón
        const baseP = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(0.66, 0.85, 0.66), 1.5, 0.85, 0.3, hTorre, semilla + 14),
          matPiedra
        );
        baseP.position.set(px, 0.32, zPilon);
        baseP.castShadow = true; baseP.receiveShadow = true;
        g.add(baseP);

        // Poste vertical (madera maciza o torreón metálico forjado)
        const geoPoste = esHierro
          ? new THREE.BoxGeometry(0.36, hTorre, 0.36)
          : new THREE.CylinderGeometry(0.15, 0.21, hTorre, 10);
        const poste = new THREE.Mesh(
          prepararGeoPuerta(geoPoste, 1.5, 0.92, hTorre * 0.5, hTorre + 1, semilla + 16 + lado),
          esHierro ? matHierro : matMadera
        );
        poste.position.set(px, hTorre * 0.5 + 0.05, zPilon);
        poste.castShadow = true; poste.receiveShadow = true;
        g.add(poste);

        // Casquillo metálico superior para guiar el cable
        const guia = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(0.42, 0.24, 0.48), 1.0, 0.94, hTorre, hTorre + 1, semilla + 18),
          matHierro
        );
        guia.position.set(px, hTorre - 0.14, zPilon);
        guia.castShadow = true; guia.receiveShadow = true;
        g.add(guia);

        // Tirante trasero de anclaje al suelo (cable diagonal hasta un bolardo de piedra)
        const zAncla = extremo * (halfL + 3.4);
        const bolardo = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(0.68, 0.85, 0.68), 1.4, 0.84, 0.2, 3.0, semilla + 22),
          matPiedraOsc
        );
        bolardo.position.set(px, -0.05, zAncla);
        bolardo.castShadow = true; bolardo.receiveShadow = true;
        g.add(bolardo);

        const curvaAncla = new THREE.LineCurve3(
          new THREE.Vector3(px, hTorre - 0.16, zPilon),
          new THREE.Vector3(px, 0.28, zAncla)
        );
        const cableAncla = new THREE.Mesh(
          _prepararGeoTubo(new THREE.TubeGeometry(curvaAncla, 8, esHierro ? 0.065 : 0.055, 7, false), 14, 0.92),
          matCuerda
        );
        cableAncla.castShadow = true;
        g.add(cableAncla);
      }

      // Travesaño superior uniendo ambos postes (siempre por encima de 3.2 m de gálibo si la torre es alta)
      if (hTorre >= 3.3) {
        const trav = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(ancho + 0.95, 0.24, 0.28), 1.6, 0.90, hTorre, hTorre + 1, semilla + 24),
          esHierro ? matHierro : matMadera
        );
        trav.position.set(0, hTorre - 0.18, zPilon);
        trav.castShadow = true; trav.receiveShadow = true;
        g.add(trav);
      }
    }

    // Antorchas o braseros opcionales en las entradas del puente
    if (p.antorchas !== false) {
      for (const lado of [-1, 1]) {
        const ant = construirModeloAntorcha({
          estilo: esPiedra ? 'brasero' : 'pared',
          colorLlama: esHierro ? '#ff6a1c' : '#ff8c26',
          tam: esPiedra ? 0.78 : 0.62,
          intensidad: 6.0,
          alcance: 20,
          incluirLuz: !p.sinLuzPropia && extremo === 1 && lado === 1, // máximo 1 PointLight por puente para no saturar uniformes WebGL
          incluirChispas: true,
          fase: extremo * 2.1 + lado * 1.3,
          tiempoUniform: ctx && ctx.tiempoAgua ? ctx.tiempoAgua : null
        });
        ant.grupo.position.set(
          lado * (halfW + (esPiedra ? 0.44 : 0.26)),
          esPiedra ? 2.34 : Math.min(2.45, hTorre * 0.62),
          extremo * (halfL + (esPiedra ? 0.35 : 0.18))
        );
        g.add(ant.grupo);
        animAntorchas.push(ant.animar);
      }
    }
  }

  // 2) Tablero curvo transitable y estructura colgante o arqueada
  const grupoTablero = new THREE.Group();
  g.add(grupoTablero);

  if (esPiedra) {
    // VIADUCTO ARQUEADO ENANO: tablero empedrado, arcos de dovelas en el intradós y parapetos almenados
    const segs = Math.max(10, Math.round(largo / 1.45));
    const dzSeg = largo / segs;
    for (let i = 0; i < segs; i++) {
      const z0 = -halfL + (i + 0.5) * dzSeg;
      const pf = perfilPuenteColgante(largo, flechaEff, z0);
      const rotX = -Math.atan(pf.pendiente);

      // Losa de calzada
      const losa = new THREE.Mesh(
        prepararGeoPuerta(new THREE.BoxGeometry(ancho + 0.28, 0.42, dzSeg + 0.08), 2.2, 0.92, pf.y, 4.0, semilla + 60 + i),
        matPiedra
      );
      losa.position.set(0, pf.y - 0.14, z0);
      losa.rotation.x = rotX;
      losa.castShadow = true; losa.receiveShadow = true;
      grupoTablero.add(losa);

      // Tímpano y arco inferior que desciende hacia las pilas del cañón
      const uC = Math.abs(pf.u - 0.5) * 2; // 0 en centro, 1 en extremos
      const altBajo = 0.55 + Math.pow(uC, 2.2) * Math.min(6.5, largo * 0.24);
      const bajo = new THREE.Mesh(
        prepararGeoPuerta(new THREE.BoxGeometry(ancho * 0.88, altBajo, dzSeg + 0.06), 2.2, 0.80, pf.y - altBajo * 0.5, 6.0, semilla + 90 + i),
        matPiedraOsc
      );
      bajo.position.set(0, pf.y - 0.34 - altBajo * 0.5, z0);
      bajo.castShadow = true; bajo.receiveShadow = true;
      grupoTablero.add(bajo);

      // Parapetos laterales de piedra tallada + almenas / remates cada 2 segmentos
      for (const lado of [-1, 1]) {
        const px = lado * (halfW + 0.24);
        const parap = new THREE.Mesh(
          prepararGeoPuerta(new THREE.BoxGeometry(0.42, 0.98, dzSeg + 0.06), 1.8, 0.90, pf.y + 0.5, 4.0, semilla + 120 + i),
          matPiedra
        );
        parap.position.set(px, pf.y + 0.48, z0);
        parap.rotation.x = rotX;
        parap.castShadow = true; parap.receiveShadow = true;
        grupoTablero.add(parap);

        if (i % 2 === 0) {
          const almena = new THREE.Mesh(
            prepararGeoPuerta(new THREE.BoxGeometry(0.50, 0.24, dzSeg * 0.52), 1.4, 0.95, pf.y + 1.0, 4.0, semilla + 150 + i),
            matBronce
          );
          almena.position.set(px, pf.y + 1.06, z0);
          almena.rotation.x = rotX;
          almena.castShadow = true; almena.receiveShadow = true;
          grupoTablero.add(almena);
        }
      }
    }
  } else {
    // PUENTE COLGANTE DE CUERDA O HIERRO: cables catenarios, péndolas verticales y tablones/planchas individuales
    const pasoTablon = esHierro ? 0.86 : 0.48;
    const numTablones = Math.max(8, Math.floor(largo / pasoTablon));
    const dzPaso = largo / numTablones;

    // 2a) Largueros / cables portantes inferiores bajo el tablero
    const ptsInfIzq = [], ptsInfDer = [];
    const ptsSupIzq = [], ptsSupDer = [];
    const ptsBarIzq = [], ptsBarDer = [];
    const nCurva = Math.max(16, Math.round(largo * 1.1));
    const yBaranda = 1.08;
    const yCabSupCentro = -flechaEff + 1.24;
    const yCabSupExt = hTorre - 0.16;

    for (let i = 0; i <= nCurva; i++) {
      const u = i / nCurva;
      const z = -halfL + u * largo;
      const pf = perfilPuenteColgante(largo, flechaEff, z);
      const yCabSup = yCabSupExt + (yCabSupCentro - yCabSupExt) * (4 * u * (1 - u));
      ptsInfIzq.push(new THREE.Vector3(-(halfW - 0.22), pf.y - 0.08, z));
      ptsInfDer.push(new THREE.Vector3((halfW - 0.22), pf.y - 0.08, z));
      ptsSupIzq.push(new THREE.Vector3(-(halfW + 0.18), yCabSup, z));
      ptsSupDer.push(new THREE.Vector3((halfW + 0.18), yCabSup, z));
      ptsBarIzq.push(new THREE.Vector3(-(halfW + 0.16), pf.y + yBaranda * 0.56, z));
      ptsBarDer.push(new THREE.Vector3((halfW + 0.16), pf.y + yBaranda * 0.56, z));
    }

    const rCab = esHierro ? 0.072 : 0.062;
    const rSec = esHierro ? 0.042 : 0.036;
    const repCuerda = Math.max(12, Math.round(largo * 1.8));

    const agregarCable = (pts, radio, rep) => {
      const curva = new THREE.CatmullRomCurve3(pts);
      const m = new THREE.Mesh(
        _prepararGeoTubo(new THREE.TubeGeometry(curva, nCurva * 2, radio, 7, false), rep, 0.94),
        matCuerda
      );
      m.castShadow = true;
      grupoTablero.add(m);
      return curva;
    };

    agregarCable(ptsInfIzq, rCab * 0.85, repCuerda);
    agregarCable(ptsInfDer, rCab * 0.85, repCuerda);
    agregarCable(ptsSupIzq, rCab, repCuerda);
    agregarCable(ptsSupDer, rCab, repCuerda);
    agregarCable(ptsBarIzq, rSec, repCuerda);
    agregarCable(ptsBarDer, rSec, repCuerda);

    // 2b) Tablones individuales de madera Poly Haven o planchas de hierro forjado
    const anchoTab = ancho * 0.96;
    const altoTab = esHierro ? 0.10 : 0.11;
    const profTab = dzPaso * (esHierro ? 0.92 : 0.82);
    const geoTablonBase = prepararGeoPuerta(
      new THREE.BoxGeometry(anchoTab, altoTab, profTab),
      esHierro ? 1.8 : 2.1,
      0.92, 0.2, 3.0, semilla + 201
    );

    for (let i = 0; i < numTablones; i++) {
      const z = -halfL + (i + 0.5) * dzPaso;
      const pf = perfilPuenteColgante(largo, flechaEff, z);
      const tab = new THREE.Mesh(geoTablonBase, esHierro ? matHierro : matMadera);
      const jitterY = esHierro ? 0 : (rnd() - 0.5) * 0.018;
      const jitterZ = esHierro ? 0 : (rnd() - 0.5) * 0.014;
      tab.position.set(0, pf.y + jitterY, z);
      tab.rotation.x = -Math.atan(pf.pendiente);
      tab.rotation.z = jitterZ;
      tab.castShadow = true; tab.receiveShadow = true;
      grupoTablero.add(tab);
    }

    // 2c) Péndolas verticales uniendo el cable catenario superior con los bordes del tablero
    const numPendolas = Math.max(6, Math.round(largo / 1.55));
    for (let i = 1; i < numPendolas; i++) {
      const u = i / numPendolas;
      const z = -halfL + u * largo;
      const pf = perfilPuenteColgante(largo, flechaEff, z);
      const yCabSup = yCabSupExt + (yCabSupCentro - yCabSupExt) * (4 * u * (1 - u));
      const hPend = Math.max(0.4, yCabSup - (pf.y - 0.04));
      for (const lado of [-1, 1]) {
        const px = lado * (halfW + 0.17);
        const geoP = _prepararGeoTubo(
          new THREE.CylinderGeometry(esHierro ? 0.026 : 0.022, esHierro ? 0.026 : 0.022, hPend, 6),
          1, 0.90
        );
        const pend = new THREE.Mesh(geoP, matCuerda);
        pend.position.set(px, (pf.y - 0.04) + hPend * 0.5, z);
        pend.castShadow = true;
        grupoTablero.add(pend);
      }
    }
  }

  // Animación orgánica: balanceo suave por viento en puentes colgantes + antorchas de acceso
  const balancear = !esPiedra && p.balanceo !== false;
  const faseB = (semilla % 97) * 0.37;
  g.userData.animar = (t) => {
    if (balancear) {
      grupoTablero.rotation.z = Math.sin(t * 1.15 + faseB) * 0.014 + Math.sin(t * 2.35 + faseB * 1.7) * 0.005;
      grupoTablero.position.y = Math.sin(t * 1.65 + faseB) * 0.025;
    }
    for (let i = 0; i < animAntorchas.length; i++) animAntorchas[i](t);
  };
  for (let i = 0; i < animAntorchas.length; i++) animAntorchas[i](0);

  return g;
}

// ============================================================================
// 6. HOGUERA VIVA DE CAMPAMENTO / BRASERO / PIRA (llamas, brasas, humo, caldero)
// ============================================================================

export function crearHogueraReal(el, ctx) {
  const p = el.props || {};
  const estilo = p.estilo || 'campamento';
  const tam = clamp(p.tam || 1.15, 0.5, 3.2);
  const intensidadLuz = clamp(p.intensidad == null ? 11 : p.intensidad, 0, 35);
  const alcanceLuz = clamp(p.alcance || 28, 6, 80);
  const semilla = p.semilla || 1;
  const rnd = crearRnd(semilla * 173 + 29);

  const g = new THREE.Group();
  g.name = 'Hoguera_' + estilo;

  const colLlama = new THREE.Color(p.colorLlama || '#ff7a1c');
  const colNucleo = colLlama.clone().lerp(new THREE.Color('#fff4b8'), 0.72);
  const colExterior = colLlama.clone().lerp(new THREE.Color('#d92e08'), 0.42);

  const matRoca = crearMaterialPolyHaven(estilo === 'brasero_piedra' ? 'stone_wall' : 'rock_wall_04', {
    vertexColors: true,
    color: estilo === 'brasero_piedra' ? '#a6a098' : '#8a857e',
    roughness: 0.94,
    normalScale: 1.7,
    aoMapIntensity: 0.90,
    fallbackCategoria: 'roca'
  });
  const matLena = crearMaterialPolyHaven('dark_wood', {
    vertexColors: true,
    color: '#4c382a',
    roughness: 0.93,
    normalScale: 1.5,
    aoMapIntensity: 0.90,
    fallbackCategoria: 'madera'
  });
  const matAsiento = crearMaterialPolyHaven('dark_wood', {
    vertexColors: true,
    color: '#9c7d5c',
    roughness: 0.88,
    normalScale: 1.4,
    aoMapIntensity: 0.86,
    fallbackCategoria: 'madera'
  });
  const matHierro = _crearMaterialMetalForjado('hierro');

  // 1) Lecho de ceniza y tierra calcinada + brasas incandescentes
  const ceniza = new THREE.Mesh(
    new THREE.CylinderGeometry(0.78 * tam, 1.08 * tam, 0.18 * tam, 14),
    new THREE.MeshStandardMaterial({ color: '#262220', roughness: 0.98, metalness: 0.0 })
  );
  ceniza.position.y = 0.05 * tam;
  ceniza.receiveShadow = true;
  g.add(ceniza);

  const matBrasas = new THREE.MeshStandardMaterial({
    color: '#2a120a',
    emissive: new THREE.Color('#ff3e08'),
    emissiveIntensity: 2.1,
    roughness: 0.90,
    metalness: 0.05
  });
  const camaBrasas = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56 * tam, 1), matBrasas);
  camaBrasas.scale.set(1.05, 0.28, 1.05);
  camaBrasas.position.y = 0.14 * tam;
  g.add(camaBrasas);

  // 2) Círculo de rocas naturales (o anillo tallado de brasero de piedra)
  if (estilo === 'brasero_piedra') {
    const lados = 8;
    const radB = 0.96 * tam;
    for (let i = 0; i < lados; i++) {
      const ang = (i / lados) * Math.PI * 2;
      const segW = 2 * radB * Math.tan(Math.PI / lados) + 0.08 * tam;
      const bloq = new THREE.Mesh(
        prepararGeoPuerta(new THREE.BoxGeometry(segW, 0.62 * tam, 0.34 * tam), 1.4, 0.88, 0.25 * tam, 2.0, semilla + i),
        matRoca
      );
      bloq.position.set(Math.cos(ang) * radB, 0.26 * tam, Math.sin(ang) * radB);
      bloq.rotation.y = -ang + Math.PI * 0.5;
      bloq.castShadow = true; bloq.receiveShadow = true;
      g.add(bloq);
    }
    const aroH = new THREE.Mesh(
      prepararGeoPuerta(new THREE.TorusGeometry(radB + 0.12 * tam, 0.045 * tam, 6, 20), 1.0, 0.92, 0.4, 2.0, semilla + 20),
      matHierro
    );
    aroH.rotation.x = Math.PI * 0.5;
    aroH.position.y = 0.44 * tam;
    g.add(aroH);
  } else {
    const nPiedras = estilo === 'gran_pira' ? 14 : 11;
    const radAnillo = (estilo === 'gran_pira' ? 1.24 : 0.92) * tam;
    for (let i = 0; i < nPiedras; i++) {
      const ang = (i / nPiedras) * Math.PI * 2 + (rnd() - 0.5) * 0.18;
      const r = radAnillo * (0.94 + rnd() * 0.14);
      const sc = (0.24 + rnd() * 0.12) * tam;
      const geoR = prepararGeoPuerta(geoRocaForma(i % 2 === 0 ? 'canto' : 'bloque', i % 3).clone(), 1.2, 0.82, 0.1, 2.0, semilla + 30 + i);
      const rM = new THREE.Mesh(geoR, matRoca);
      rM.position.set(Math.cos(ang) * r, 0.08 * tam, Math.sin(ang) * r);
      rM.scale.set(sc * 1.2, sc * 0.85, sc);
      rM.rotation.set((rnd() - 0.5) * 0.4, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.4);
      rM.castShadow = true; rM.receiveShadow = true;
      g.add(rM);
    }
  }

  // 3) Troncos apilados en tipi o pira cruzada
  const nTroncos = estilo === 'gran_pira' ? 9 : 6;
  const escPira = estilo === 'gran_pira' ? 1.38 : 1.0;
  for (let i = 0; i < nTroncos; i++) {
    const ang = (i / nTroncos) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
    const rLog = (0.075 + rnd() * 0.03) * tam * escPira;
    const lLog = (0.92 + rnd() * 0.26) * tam * escPira;
    const geoL = prepararGeoPuerta(new THREE.CylinderGeometry(rLog * 0.82, rLog, lLog, 8), 1.2, 0.74, 0.3, 2.0, semilla + 50 + i);
    const tronco = new THREE.Mesh(geoL, matLena);
    const dist = 0.24 * tam * escPira;
    tronco.position.set(Math.cos(ang) * dist, 0.28 * tam * escPira, Math.sin(ang) * dist);
    tronco.rotation.order = 'YXZ';
    tronco.rotation.y = -ang + Math.PI * 0.5;
    tronco.rotation.x = 0.68 + rnd() * 0.28;
    tronco.castShadow = true; tronco.receiveShadow = true;
    g.add(tronco);
  }

  // 4) Trípode de hierro forjado y caldero colgante (opcional en estilo campamento)
  if (p.caldero !== false && estilo === 'campamento') {
    const hTri = 1.95 * tam;
    const rPie = 1.16 * tam;
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + 0.4;
      const pBase = new THREE.Vector3(Math.cos(ang) * rPie, -0.05, Math.sin(ang) * rPie);
      const pCima = new THREE.Vector3(Math.cos(ang) * 0.05 * tam, hTri, Math.sin(ang) * 0.05 * tam);
      const curva = new THREE.LineCurve3(pBase, pCima);
      const pata = new THREE.Mesh(
        _prepararGeoTubo(new THREE.TubeGeometry(curva, 4, 0.028 * tam, 6, false), 1, 0.90),
        matHierro
      );
      pata.castShadow = true;
      g.add(pata);
    }
    // Cadena central
    const cad = new THREE.Mesh(
      _prepararGeoTubo(new THREE.CylinderGeometry(0.016 * tam, 0.016 * tam, 0.72 * tam, 6), 1, 0.88),
      matHierro
    );
    cad.position.y = hTri - 0.36 * tam;
    g.add(cad);

    // Caldero forjado (LatheGeometry)
    const ptsCald = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.22 * tam, 0.03 * tam),
      new THREE.Vector2(0.36 * tam, 0.18 * tam),
      new THREE.Vector2(0.35 * tam, 0.38 * tam),
      new THREE.Vector2(0.28 * tam, 0.48 * tam),
      new THREE.Vector2(0.33 * tam, 0.52 * tam),
      new THREE.Vector2(0.26 * tam, 0.52 * tam)
    ];
    const caldero = new THREE.Mesh(
      prepararGeoPuerta(new THREE.LatheGeometry(ptsCald, 16), 1.0, 0.92, 0.8 * tam, 2.0, semilla + 77),
      matHierro
    );
    caldero.position.y = hTri - 1.18 * tam;
    caldero.castShadow = true; caldero.receiveShadow = true;
    g.add(caldero);

    const guiso = new THREE.Mesh(
      new THREE.CircleGeometry(0.26 * tam, 14),
      new THREE.MeshStandardMaterial({ color: '#5c361a', roughness: 0.25, metalness: 0.05, emissive: '#331406', emissiveIntensity: 0.35 })
    );
    guiso.rotation.x = -Math.PI * 0.5;
    guiso.position.y = hTri - 0.72 * tam;
    g.add(guiso);
  }

  // 5) Troncos de asiento rústicos alrededor de la hoguera (opcional)
  if (p.asientos !== false) {
    const nAsientos = estilo === 'gran_pira' ? 3 : 2;
    const distAs = (estilo === 'gran_pira' ? 2.85 : 2.35) * tam;
    for (let i = 0; i < nAsientos; i++) {
      const ang = (i / nAsientos) * Math.PI * 1.45 + 0.55;
      const geoAs = prepararGeoPuerta(new THREE.CylinderGeometry(0.22 * tam, 0.24 * tam, 1.85 * tam, 10), 1.4, 0.88, 0.2, 2.0, semilla + 90 + i);
      geoAs.rotateZ(Math.PI * 0.5);
      const as = new THREE.Mesh(geoAs, matAsiento);
      as.position.set(Math.cos(ang) * distAs, 0.21 * tam, Math.sin(ang) * distAs);
      as.rotation.y = -ang + Math.PI * 0.5;
      as.castShadow = true; as.receiveShadow = true;
      g.add(as);
    }
  }

  // 6) Llamas volumétricas multicapa animadas
  const llamas = [];
  const escLlama = (estilo === 'gran_pira' ? 1.55 : (estilo === 'brasero_piedra' ? 1.15 : 1.0)) * tam;
  const capasLlama = [
    { r: 0.44, h: 1.18, col: colExterior, op: 0.72, x: 0, z: 0, f: 1.0 },
    { r: 0.32, h: 0.96, col: colLlama, op: 0.86, x: 0.08, z: -0.06, f: 1.35 },
    { r: 0.28, h: 0.88, col: colLlama, op: 0.82, x: -0.09, z: 0.07, f: 1.62 },
    { r: 0.20, h: 0.68, col: colNucleo, op: 0.94, x: 0, z: 0, f: 1.95 }
  ];
  for (let i = 0; i < capasLlama.length; i++) {
    const cL = capasLlama[i];
    const geoF = new THREE.ConeGeometry(cL.r * escLlama, cL.h * escLlama, 7, 3);
    geoF.translate(0, cL.h * escLlama * 0.46, 0);
    const matF = new THREE.MeshBasicMaterial({
      color: cL.col,
      transparent: true,
      opacity: cL.op,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mF = new THREE.Mesh(geoF, matF);
    mF.position.set(cL.x * escLlama, 0.20 * tam, cL.z * escLlama);
    g.add(mF);
    llamas.push({ mesh: mF, baseH: 1, fase: i * 1.7 + semilla * 0.4, vel: cL.f });
  }

  // 7) Chispas ascendentes incandescentes
  const nChispas = estilo === 'gran_pira' ? 28 : 18;
  const posCh = new Float32Array(nChispas * 3);
  const semCh = new Float32Array(nChispas * 3);
  for (let i = 0; i < nChispas; i++) {
    semCh[i * 3] = rnd() * Math.PI * 2;
    semCh[i * 3 + 1] = 0.55 + rnd() * 0.85;
    semCh[i * 3 + 2] = rnd();
  }
  const geoCh = new THREE.BufferGeometry();
  geoCh.setAttribute('position', new THREE.BufferAttribute(posCh, 3));
  const matCh = new THREE.PointsMaterial({
    color: '#ffb448',
    size: 0.11 * tam,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const ptsCh = new THREE.Points(geoCh, matCh);
  ptsCh.frustumCulled = false;
  g.add(ptsCh);

  // 8) Columna suave de humo ascendente (sprites con texturaBruma)
  const humos = [];
  if (p.humo !== false) {
    const texH = texturaBruma();
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texH,
        color: '#6e6a66',
        transparent: true,
        opacity: 0.24,
        depthWrite: false
      }));
      g.add(sp);
      humos.push({ sp, fase: i / 5, giro: (rnd() - 0.5) * 0.6 });
    }
  }

  // 9) Luz cálida parpadeante
  let luz = null;
  if (intensidadLuz > 0.05) {
    luz = new THREE.PointLight(colLlama, intensidadLuz, alcanceLuz, 1.55);
    luz.position.set(0, 1.05 * escLlama, 0);
    g.add(luz);
  }

  const fase0 = (semilla % 73) * 0.53;
  g.userData.animar = (t) => {
    const flick = 0.88
      + 0.08 * Math.sin(t * 7.3 + fase0)
      + 0.06 * Math.sin(t * 13.7 + fase0 * 1.9)
      + 0.04 * Math.cos(t * 21.1 + fase0 * 0.7);

    matBrasas.emissiveIntensity = 1.65 + 0.55 * flick;
    if (luz) {
      luz.intensity = intensidadLuz * flick;
      luz.position.x = Math.sin(t * 6.4 + fase0) * 0.08 * tam;
      luz.position.z = Math.cos(t * 5.8 + fase0) * 0.08 * tam;
    }

    for (let i = 0; i < llamas.length; i++) {
      const L = llamas[i];
      const sY = 0.86 + 0.24 * Math.sin(t * (7.5 * L.vel) + L.fase) + 0.10 * Math.cos(t * 15.2 + L.fase);
      const sXZ = 0.90 + 0.12 * Math.cos(t * (6.2 * L.vel) + L.fase);
      L.mesh.scale.set(sXZ, Math.max(0.55, sY), sXZ);
      L.mesh.rotation.y = t * (0.65 + i * 0.35) + L.fase;
      L.mesh.rotation.z = Math.sin(t * 4.8 + L.fase) * 0.11;
    }

    const attr = geoCh.attributes.position;
    for (let i = 0; i < nChispas; i++) {
      const ang = semCh[i * 3];
      const spd = semCh[i * 3 + 1];
      const off = semCh[i * 3 + 2];
      const ciclo = (t * 0.42 * spd + off) % 1;
      const rad = (0.14 + ciclo * 0.52) * escLlama;
      const a = ang + t * 1.15 + ciclo * 2.4;
      attr.setXYZ(i, Math.cos(a) * rad, (0.28 + ciclo * 2.55) * escLlama, Math.sin(a) * rad);
    }
    attr.needsUpdate = true;

    for (let i = 0; i < humos.length; i++) {
      const H = humos[i];
      const u = (t * 0.18 + H.fase) % 1;
      const sc = (0.65 + u * 2.35) * escLlama;
      H.sp.position.set(
        Math.sin(t * 0.7 + H.fase * 6.28) * (0.25 + u * 0.85) * tam,
        (1.05 + u * 3.4) * escLlama,
        Math.cos(t * 0.55 + H.fase * 6.28) * (0.22 + u * 0.65) * tam
      );
      H.sp.scale.set(sc, sc, 1);
      H.sp.material.opacity = Math.sin(u * Math.PI) * 0.24;
    }
  };
  g.userData.animar(0);

  return g;
}

// ============================================================================
// 7. VETA DE CRISTALES LUMINOSOS (mithril, amatista, esmeralda, ámbar, rubí)
// ============================================================================

const PRESETS_CRISTAL = {
  mithril:   { base: '#7cd8ff', emisivo: '#2aa6ff', luz: '#5ec8ff', nucleo: '#e0f7ff' },
  amatista:  { base: '#b56bff', emisivo: '#7b2cff', luz: '#a25cff', nucleo: '#f1d6ff' },
  esmeralda: { base: '#42e695', emisivo: '#12a85b', luz: '#38e088', nucleo: '#d2ffea' },
  ambar:     { base: '#ffbe47', emisivo: '#e07a00', luz: '#ffaa2b', nucleo: '#fff1c2' },
  rubi:      { base: '#ff4f6d', emisivo: '#c91234', luz: '#ff425e', nucleo: '#ffd4dc' }
};

function _crearGeometriaPrismaCristal(radio, altura) {
  const hCuerpo = altura * 0.74;
  const hPunta = altura * 0.26;
  const lados = 6;
  const pos = [];
  const rBase = radio * 1.12;
  const rTop = radio * 0.84;

  const pushTri = (a, b, c) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < lados; i++) {
    const a0 = (i / lados) * Math.PI * 2;
    const a1 = ((i + 1) / lados) * Math.PI * 2;
    const b0 = [Math.cos(a0) * rBase, 0, Math.sin(a0) * rBase];
    const b1 = [Math.cos(a1) * rBase, 0, Math.sin(a1) * rBase];
    const t0 = [Math.cos(a0) * rTop, hCuerpo, Math.sin(a0) * rTop];
    const t1 = [Math.cos(a1) * rTop, hCuerpo, Math.sin(a1) * rTop];
    const tip = [0, hCuerpo + hPunta, 0];

    // Caras hexagonales del prisma (normales hacia fuera)
    pushTri(b0, t0, t1);
    pushTri(b0, t1, b1);
    // Facetas de la punta piramidal
    pushTri(t0, tip, t1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

export function crearCristalMagicoReal(el) {
  const p = el.props || {};
  const presetKey = PRESETS_CRISTAL[p.color] ? p.color : 'mithril';
  const pal = PRESETS_CRISTAL[presetKey];
  const tam = clamp(p.tam || 1.6, 0.4, 5.0);
  const cantidad = Math.round(clamp(p.cantidad || 9, 4, 16));
  const brillo = clamp(p.brillo == null ? 1.5 : p.brillo, 0.2, 3.5);
  const alcance = clamp(p.alcance || 22, 6, 70);
  const semilla = p.semilla || 1;
  const rnd = crearRnd(semilla * 197 + 41);

  const g = new THREE.Group();
  g.name = 'CristalMagico_' + presetKey;

  // 1) Afloramiento de roca oscura Poly Haven enraizando los cristales al suelo
  const matRoca = crearMaterialPolyHaven('volcanic_rock', {
    vertexColors: true,
    color: '#6b6d75',
    roughness: 0.93,
    normalScale: 1.75,
    aoMapIntensity: 0.92,
    fallbackCategoria: 'roca'
  });
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + rnd() * 0.5;
    const dist = i === 0 ? 0 : (0.34 + rnd() * 0.24) * tam;
    const sc = (i === 0 ? 0.62 : 0.34 + rnd() * 0.22) * tam;
    const geoR = prepararGeoPuerta(geoRocaForma(i % 2 === 0 ? 'bloque' : 'aguja', i % 3).clone(), 1.5, 0.76, 0.0, 2.5, semilla + i * 5);
    const roca = new THREE.Mesh(geoR, matRoca);
    roca.position.set(Math.cos(ang) * dist, -0.06 * tam, Math.sin(ang) * dist);
    roca.scale.set(sc * 1.15, sc * 0.65, sc);
    roca.rotation.y = rnd() * Math.PI * 2;
    roca.castShadow = true; roca.receiveShadow = true;
    g.add(roca);
  }

  // 2) Material cristalino facetado translúcido + núcleo interior luminoso
  const matCristal = new THREE.MeshPhysicalMaterial({
    color: pal.base,
    emissive: pal.emisivo,
    emissiveIntensity: 0.72 * brillo,
    roughness: 0.14,
    metalness: 0.16,
    clearcoat: 0.9,
    clearcoatRoughness: 0.10,
    transparent: true,
    opacity: 0.86,
    flatShading: true
  });
  const matNucleo = new THREE.MeshBasicMaterial({
    color: pal.nucleo,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  // 3) Grupo orgánico de prismas hexagonales inclinados radialmente
  for (let i = 0; i < cantidad; i++) {
    const esCentral = i === 0;
    const ang = (i / Math.max(1, cantidad - 1)) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
    const alt = (esCentral ? 1.95 : (0.65 + rnd() * 1.05)) * tam;
    const rad = (esCentral ? 0.26 : (0.12 + rnd() * 0.12)) * tam;
    const dist = esCentral ? 0 : (0.14 + rnd() * 0.42) * tam;
    const tilt = esCentral ? (rnd() - 0.5) * 0.12 : (0.22 + rnd() * 0.52);

    const piv = new THREE.Group();
    piv.position.set(Math.cos(ang) * dist, 0.08 * tam, Math.sin(ang) * dist);
    piv.rotation.order = 'YXZ';
    piv.rotation.y = -ang + Math.PI * 0.5;
    piv.rotation.x = tilt;

    const prisma = new THREE.Mesh(_crearGeometriaPrismaCristal(rad, alt), matCristal);
    prisma.castShadow = true;
    piv.add(prisma);

    if (i < 4) {
      const nucleo = new THREE.Mesh(_crearGeometriaPrismaCristal(rad * 0.46, alt * 0.78), matNucleo);
      nucleo.position.y = alt * 0.08;
      piv.add(nucleo);
    }
    g.add(piv);
  }

  // 4) Motas luminosas flotando suavemente alrededor de la veta
  const nMotas = 14;
  const posM = new Float32Array(nMotas * 3);
  const semM = new Float32Array(nMotas * 3);
  for (let i = 0; i < nMotas; i++) {
    semM[i * 3] = rnd() * Math.PI * 2;
    semM[i * 3 + 1] = 0.45 + rnd() * 0.65;
    semM[i * 3 + 2] = rnd();
  }
  const geoM = new THREE.BufferGeometry();
  geoM.setAttribute('position', new THREE.BufferAttribute(posM, 3));
  const ptsM = new THREE.Points(geoM, new THREE.PointsMaterial({
    color: pal.nucleo,
    size: 0.09 * tam,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }));
  ptsM.frustumCulled = false;
  g.add(ptsM);

  // 5) Luz puntual mineral
  let luz = null;
  if (p.luz !== false) {
    luz = new THREE.PointLight(pal.luz, 4.8 * brillo, alcance, 1.6);
    luz.position.set(0, 1.25 * tam, 0);
    g.add(luz);
  }

  const fase0 = (semilla % 61) * 0.41;
  g.userData.animar = (t) => {
    const pulso = 0.84 + 0.16 * Math.sin(t * 1.9 + fase0) + 0.06 * Math.sin(t * 3.7 + fase0 * 1.4);
    matCristal.emissiveIntensity = 0.72 * brillo * pulso;
    matNucleo.opacity = clamp(0.68 + 0.24 * pulso, 0.35, 0.96);
    if (luz) luz.intensity = 4.8 * brillo * pulso;

    const attr = geoM.attributes.position;
    for (let i = 0; i < nMotas; i++) {
      const ang = semM[i * 3] + t * 0.35 * semM[i * 3 + 1];
      const u = (t * 0.14 * semM[i * 3 + 1] + semM[i * 3 + 2]) % 1;
      const rad = (0.45 + Math.sin(u * Math.PI) * 0.55) * tam;
      attr.setXYZ(i, Math.cos(ang) * rad, (0.35 + u * 2.15) * tam, Math.sin(ang) * rad);
    }
    attr.needsUpdate = true;
  };
  g.userData.animar(0);

  return g;
}

// ============================================================================
// 11. VOLCANES, FUMAROLAS Y GRIETAS DE LAVA (Plan 2.2)
// ============================================================================
function _crearMaterialMagmaVivo(tiempoUniform, intensidad, modo) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: modo === 1,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uTiempo: tiempoUniform || { value: 0 },
      uIntensidad: { value: intensidad },
      uModo: { value: modo } // 0: grieta, 1: cráter, 2: fumarola
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vPosL;
      void main() {
        vUv = uv;
        vPosL = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTiempo;
      uniform float uIntensidad;
      uniform float uModo;
      varying vec2 vUv;
      varying vec3 vPosL;
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise2(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        return noise2(p) * 0.55 + noise2(p * 2.13 + 4.2) * 0.30 + noise2(p * 4.41 + 9.7) * 0.15;
      }
      void main() {
        float t = uTiempo;
        float mascara = 1.0;
        vec2 p = vUv * vec2(4.0, 4.0);
        if (uModo < 0.5) {
          // Grieta lineal con borde irregular roto
          float c = abs(vUv.x - 0.5) * 2.0;
          float bR = fbm(vec2(vUv.y * 8.5, 1.3)) * 0.36;
          float punta = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
          mascara = smoothstep(1.0, 0.32, c + bR) * punta;
          p = vec2(vUv.x * 3.5, vUv.y * 10.5 - t * 0.22);
        } else {
          // Disco radial (cráter o garganta de fumarola)
          float r = length((vUv - 0.5) * 2.0);
          mascara = smoothstep(1.0, 0.62, r);
          p = (vUv - 0.5) * 6.5 + vec2(sin(t * 0.14), cos(t * 0.11)) * 0.8;
        }
        if (mascara < 0.02) discard;

        float n1 = fbm(p + vec2(t * 0.10, -t * 0.16));
        float n2 = fbm(p * 2.1 - vec2(n1 * 1.4, t * 0.24));
        float pulso = 0.82 + 0.18 * sin(t * 2.4 + n1 * 6.283);
        float calor = clamp(smoothstep(0.24, 0.78, n1 * 0.55 + n2 * 0.58) * pulso, 0.0, 1.0);

        // Costra basáltica oscura + grietas incandescentes rojo -> naranja -> amarillo vivo
        vec3 colCostra = vec3(0.08, 0.04, 0.03);
        vec3 colRojo = vec3(0.95, 0.18, 0.02);
        vec3 colNaranja = vec3(1.45, 0.56, 0.06);
        vec3 colAmarillo = vec3(2.10, 1.42, 0.42);
        if (uModo > 1.5) {
          // Garganta de fumarola con tonos azufre/brasa
          colNaranja = vec3(1.35, 0.82, 0.12);
          colAmarillo = vec3(1.85, 1.55, 0.45);
        }
        vec3 col = mix(colCostra, colRojo, smoothstep(0.15, 0.48, calor));
        col = mix(col, colNaranja, smoothstep(0.42, 0.74, calor));
        col = mix(col, colAmarillo, smoothstep(0.70, 0.96, calor));
        col *= (0.78 + uIntensidad * 0.42);

        gl_FragColor = vec4(col, clamp(mascara * 0.98, 0.0, 1.0));
      }
    `
  });
}

export function crearFumarolaLavaReal(el, ctx) {
  const p = el.props || {};
  const estilo = p.estilo || 'grieta_lava';
  const largo = clamp(Number(p.largo) || 12, 4, 34);
  const ancho = clamp(Number(p.ancho) || 2.8, 1.2, 12);
  const intensidad = clamp(Number(p.intensidad) || 1.35, 0.3, 2.8);
  const conHumo = p.humo !== false;
  const conCenizas = p.cenizas !== false;
  const semilla = (Number(p.semilla) || 1) + Math.round((el.x || 0) * 11 + (el.z || 0) * 19);
  const rnd = crearRnd(semilla);

  const esc = ctx && ctx.esc;
  const rot = el.rotY || 0, cR = Math.cos(rot), sR = Math.sin(rot);
  const baseY = ctx && ctx.baseY != null ? ctx.baseY : (esc && E ? E.alturaEn(esc, el.x, el.z) : 0);
  const hLocal = (lx, lz) => {
    if (!esc || !E) return 0;
    const wx = el.x + lx * cR + lz * sR;
    const wz = el.z - lx * sR + lz * cR;
    return E.alturaEn(esc, wx, wz) - baseY;
  };

  const g = new THREE.Group();
  const tiempoU = ctx && ctx.tiempoAgua ? ctx.tiempoAgua : { value: 0 };
  const matBasalto = crearMaterialPolyHaven('volcanic_rock', {
    vertexColors: true, roughness: 0.92, metalness: 0.04, normalScale: 1.45, fallbackCategoria: 'roca'
  });
  matBasalto.color.set('#443c38');

  const rocas = [];
  const emisoresHumo = [];
  let yLuz = 1.6;
  let colorLuz = '#ff5412';
  let alcanceLuz = clamp(Math.max(largo, ancho) * 2.1, 14, 36);

  if (estilo === 'grieta_lava') {
    // 1) Cinta de magma serpenteante pegada al terreno real
    const segZ = 24, segX = 5;
    const pos = [], uv = [], idx = [];
    const centroX = (t) => Math.sin(t * Math.PI * 2.2 + semilla * 0.37) * ancho * 0.36 + Math.sin(t * Math.PI * 5.1) * ancho * 0.14;
    for (let kz = 0; kz <= segZ; kz++) {
      const tz = kz / segZ;
      const lz = (tz - 0.5) * largo;
      const cx = centroX(tz);
      const envW = Math.sin(tz * Math.PI);
      const wAct = ancho * (0.28 + 0.72 * Math.pow(envW, 0.65));
      for (let kx = 0; kx <= segX; kx++) {
        const tx = kx / segX;
        const lx = cx + (tx - 0.5) * wAct;
        const hundir = (1 - Math.abs(tx - 0.5) * 2) * 0.08;
        pos.push(lx, hLocal(lx, lz) + 0.06 + hundir, lz);
        uv.push(tx, tz);
      }
      if (kz > 0) {
        const row = segX + 1;
        for (let kx = 0; kx < segX; kx++) {
          const a = (kz - 1) * row + kx, b = a + 1, c = kz * row + kx, d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
    }
    const geoMagma = new THREE.BufferGeometry();
    geoMagma.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geoMagma.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geoMagma.setIndex(idx);
    geoMagma.computeVertexNormals();
    const mMagma = new THREE.Mesh(geoMagma, _crearMaterialMagmaVivo(tiempoU, intensidad, 0));
    mMagma.renderOrder = 2;
    g.add(mMagma);

    // 2) Bordes fracturados de basalto negro flanqueando la grieta, bien hundidos en el suelo
    const nPares = Math.max(8, Math.min(20, Math.round(largo * 1.15)));
    for (let i = 0; i < nPares; i++) {
      const tz = (i + 0.5) / nPares;
      const lz = (tz - 0.5) * largo;
      const cx = centroX(tz);
      const envW = Math.sin(tz * Math.PI);
      const wAct = ancho * (0.28 + 0.72 * Math.pow(envW, 0.65));
      for (const lado of [-1, 1]) {
        if (rnd() < 0.18) continue;
        const rBase = (0.45 + rnd() * 0.55) * clamp(ancho * 0.32, 0.55, 1.8);
        const lx = cx + lado * (wAct * 0.48 + rBase * 0.35);
        const yl = hLocal(lx, lz);
        rocas.push({
          x: lx, y: yl + rBase * 0.12 - 0.15, z: lz + (rnd() - 0.5) * 0.6,
          sx: rBase * (0.9 + rnd() * 0.5), sy: rBase * (0.55 + rnd() * 0.45), sz: rBase * (0.9 + rnd() * 0.5),
          ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 0.35, rz: -lado * (0.15 + rnd() * 0.25),
          tono: 0.52 + rnd() * 0.28
        });
      }
      if (i % 3 === 1) emisoresHumo.push({ x: cx, y: hLocal(cx, lz) + 0.35, z: lz, r: ancho * 0.38 });
    }
    yLuz = hLocal(0, 0) + 1.4;
  } else if (estilo === 'fumarola') {
    // Chimenea hidrotermal volcánica con costra de azufre y garganta humeante
    const rBase = clamp(ancho * 0.92, 1.3, 5.2);
    const altChim = clamp(largo * 0.36, 1.8, 7.5);
    const geoCono = new THREE.CylinderGeometry(rBase * 0.34, rBase * 1.12, altChim + 1.2, 16, 6, true);
    const pC = geoCono.attributes.position;
    const colC = new Float32Array(pC.count * 3);
    for (let i = 0; i < pC.count; i++) {
      let x = pC.getX(i), y = pC.getY(i), z = pC.getZ(i);
      const ang = Math.atan2(z, x);
      const hN = clamp((y + (altChim + 1.2) * 0.5) / (altChim + 1.2), 0, 1);
      const rug = 1 + 0.16 * Math.sin(ang * 5 + hN * 4.5 + semilla) + 0.08 * Math.cos(ang * 9 - hN * 7);
      x *= rug; z *= rug;
      const yT = hN < 0.25 ? hLocal(x, z) - 0.9 * (1 - hN * 4) : (altChim * hN + hLocal(0, 0) * (1 - hN));
      pC.setXYZ(i, x, yT, z);
      // Basalto oscuro en la base y costra mineral sulfurosa ocre-amarillenta en la boca
      const azufre = Math.pow(clamp((hN - 0.45) / 0.55, 0, 1), 1.4);
      colC[i * 3]     = THREE.MathUtils.lerp(0.32, 0.88, azufre);
      colC[i * 3 + 1] = THREE.MathUtils.lerp(0.28, 0.76, azufre);
      colC[i * 3 + 2] = THREE.MathUtils.lerp(0.26, 0.24, azufre);
    }
    geoCono.setAttribute('color', new THREE.BufferAttribute(colC, 3));
    prepararGeoDetalle(geoCono, 2.2, 0.92);
    // Restaurar tintado sulfuroso tras prepararGeoDetalle (prepararGeoDetalle conserva color existente!)
    geoCono.computeVertexNormals();
    const mChim = new THREE.Mesh(geoCono, matBasalto);
    mChim.castShadow = true; mChim.receiveShadow = true;
    g.add(mChim);

    // Garganta luminosa interior
    const mBoca = new THREE.Mesh(
      new THREE.CircleGeometry(rBase * 0.34, 16),
      _crearMaterialMagmaVivo(tiempoU, intensidad * 0.88, 2)
    );
    mBoca.rotation.x = -Math.PI / 2;
    mBoca.position.y = altChim * 0.88;
    g.add(mBoca);

    // Rocas basálticas ancladas alrededor de la base
    const nR = 10;
    for (let i = 0; i < nR; i++) {
      const a = (i / nR) * Math.PI * 2 + (rnd() - 0.5) * 0.3;
      const dist = rBase * (0.95 + rnd() * 0.45);
      const lx = Math.cos(a) * dist, lz = Math.sin(a) * dist;
      const s = rBase * (0.34 + rnd() * 0.32);
      rocas.push({
        x: lx, y: hLocal(lx, lz) + s * 0.12 - 0.18, z: lz,
        sx: s * 1.15, sy: s * 0.72, sz: s, ry: rnd() * Math.PI * 2, rx: 0, rz: 0, tono: 0.56 + rnd() * 0.25
      });
    }
    emisoresHumo.push({ x: 0, y: altChim * 0.94, z: 0, r: rBase * 0.42, alta: true });
    yLuz = altChim + 0.9;
    colorLuz = '#ff7d24';
  } else {
    // 'crater_lava': cráter volcánico rodeado de escollera basáltica con lago de lava burbujeante
    const R = clamp(largo * 0.45, 2.8, 15.5);
    const geoPoza = new THREE.CircleGeometry(R * 0.88, 28);
    geoPoza.rotateX(-Math.PI / 2);
    const pP = geoPoza.attributes.position;
    let yMinBorde = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      yMinBorde = Math.min(yMinBorde, hLocal(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78));
    }
    const yLava = Math.max(hLocal(0, 0) + 0.18, yMinBorde + 0.22);
    for (let i = 0; i < pP.count; i++) {
      const lx = pP.getX(i), lz = pP.getZ(i);
      const rN = clamp(Math.hypot(lx, lz) / (R * 0.88), 0, 1);
      pP.setY(i, yLava + Math.sin(rN * Math.PI) * 0.12);
    }
    geoPoza.computeVertexNormals();
    const mPoza = new THREE.Mesh(geoPoza, _crearMaterialMagmaVivo(tiempoU, intensidad * 1.15, 1));
    mPoza.renderOrder = 2;
    g.add(mPoza);

    // Anillo escarpado de basalto formando el labio del cráter (siempre hundido en el terreno)
    const nBorde = Math.max(14, Math.min(26, Math.round(R * 2.4)));
    for (let i = 0; i < nBorde; i++) {
      const a = (i / nBorde) * Math.PI * 2 + (rnd() - 0.5) * 0.16;
      const dist = R * (0.86 + rnd() * 0.22);
      const lx = Math.cos(a) * dist, lz = Math.sin(a) * dist;
      const s = clamp(R * (0.28 + rnd() * 0.22), 0.9, 4.2);
      const yT = hLocal(lx, lz);
      const yTop = Math.max(yLava + s * 0.65, yT + s * 0.75);
      rocas.push({
        x: lx, y: (yT - 0.9 + yTop) * 0.5, z: lz,
        sx: s * (1.05 + rnd() * 0.35), sy: Math.max(s * 0.85, (yTop - (yT - 0.9)) * 0.65), sz: s * (0.95 + rnd() * 0.35),
        ry: -a + (rnd() - 0.5) * 0.5, rx: (rnd() - 0.5) * 0.2, rz: (rnd() - 0.5) * 0.2, tono: 0.45 + rnd() * 0.26
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      emisoresHumo.push({ x: Math.cos(a) * R * 0.32, y: yLava + 0.3, z: Math.sin(a) * R * 0.32, r: R * 0.45, alta: true });
    }
    yLuz = yLava + Math.min(3.5, R * 0.45);
    alcanceLuz = clamp(R * 4.2, 18, 46);
  }

  // Instanciar todas las rocas basálticas en 1 solo draw call
  if (rocas.length) {
    const geoR = geoRocaForma('bloque', ((p.semilla || 1) | 0) % 3).clone();
    prepararGeoDetalle(geoR, 2.0, 0.85);
    const imR = new THREE.InstancedMesh(geoR, matBasalto, rocas.length);
    const dummy = new THREE.Object3D();
    const cInst = new THREE.Color();
    for (let i = 0; i < rocas.length; i++) {
      const r = rocas[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      imR.setMatrixAt(i, dummy.matrix);
      cInst.setRGB(r.tono * 1.05, r.tono * 0.96, r.tono * 0.92);
      imR.setColorAt(i, cInst);
    }
    imR.castShadow = true;
    imR.receiveShadow = true;
    imR.computeBoundingSphere();
    g.add(imR);
  }

  // Humo / vapor volcánico ascendente
  const spritesHumo = [];
  if (conHumo && emisoresHumo.length) {
    const texH = texturaBruma();
    const esVapor = estilo === 'fumarola';
    const colHumo = esVapor ? '#d8d2be' : '#4a4340';
    const nHumo = estilo === 'crater_lava' ? 14 : (esVapor ? 14 : 10);
    for (let i = 0; i < nHumo; i++) {
      const em = emisoresHumo[i % emisoresHumo.length];
      const matH = new THREE.SpriteMaterial({
        map: texH, color: colHumo, transparent: true, opacity: 0.32, depthWrite: false
      });
      const sp = new THREE.Sprite(matH);
      sp.renderOrder = 5;
      g.add(sp);
      spritesHumo.push({
        sp, em,
        f0: i / nHumo + rnd() * 0.08,
        vel: (esVapor ? 0.24 : 0.14) + rnd() * 0.08,
        hMax: (em.alta ? 11.5 : 5.8) + rnd() * 4.5,
        tam0: Math.max(1.1, em.r * (0.9 + rnd() * 0.5)),
        derivaX: (rnd() - 0.35) * 2.8,
        derivaZ: (rnd() - 0.5) * 2.2,
        opMax: esVapor ? 0.36 : 0.28
      });
    }
  }

  // Cenizas y brasas flotando hacia el cielo (1 draw call)
  let geoCen = null, semCen = null;
  if (conCenizas) {
    const nCen = estilo === 'crater_lava' ? 42 : 28;
    const posC = new Float32Array(nCen * 3);
    semCen = [];
    for (let i = 0; i < nCen; i++) {
      const em = emisoresHumo.length ? emisoresHumo[i % emisoresHumo.length] : { x: 0, y: 0.3, z: 0, r: ancho * 0.5 };
      semCen.push({
        x0: em.x + (rnd() - 0.5) * em.r * 1.9,
        y0: em.y,
        z0: em.z + (rnd() - 0.5) * em.r * 1.9,
        f0: rnd(),
        vel: 0.12 + rnd() * 0.18,
        hMax: (estilo === 'crater_lava' ? 12.5 : 7.5) + rnd() * 4.5,
        osc: 0.5 + rnd() * 1.1,
        fase: rnd() * 6.283
      });
    }
    geoCen = new THREE.BufferGeometry();
    geoCen.setAttribute('position', new THREE.BufferAttribute(posC, 3));
    const matCen = new THREE.PointsMaterial({
      map: texturaChispa(), color: '#ff8a2b', size: estilo === 'crater_lava' ? 0.34 : 0.24,
      transparent: true, opacity: 0.90, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    const ptsCen = new THREE.Points(geoCen, matCen);
    ptsCen.renderOrder = 6;
    ptsCen.frustumCulled = false;
    g.add(ptsCen);
  }

  // Luz puntual naranja cálida (gestionada dinámicamente por Escena3D._aplicarPresupuestoLuces)
  let luz = null;
  const baseLuz = (estilo === 'crater_lava' ? 42 : (estilo === 'fumarola' ? 18 : 28)) * intensidad;
  if (p.luz !== false) {
    luz = new THREE.PointLight(colorLuz, baseLuz, alcanceLuz, 1.38);
    luz.position.set(0, yLuz, 0);
    g.add(luz);
  }

  const fase0 = (semilla % 97) * 0.29;
  g.userData.animar = (t) => {
    const pulso = 0.86 + 0.14 * Math.sin(t * 3.1 + fase0) + 0.06 * Math.cos(t * 7.3 + fase0 * 1.7);
    if (luz) luz.intensity = baseLuz * pulso;
    for (let i = 0; i < spritesHumo.length; i++) {
      const h = spritesHumo[i];
      const u = (t * h.vel + h.f0) % 1;
      h.sp.position.set(
        h.em.x + h.derivaX * u * u + Math.sin(t * 0.9 + h.f0 * 12) * 0.35 * u,
        h.em.y + u * h.hMax,
        h.em.z + h.derivaZ * u * u + Math.cos(t * 0.8 + h.f0 * 9) * 0.35 * u
      );
      const escS = h.tam0 * (0.75 + u * 2.65);
      h.sp.scale.set(escS, escS * 0.92, 1);
      h.sp.material.opacity = h.opMax * Math.sin(u * Math.PI) * (1 - u * 0.35);
    }
    if (geoCen && semCen) {
      const arr = geoCen.attributes.position.array;
      for (let i = 0; i < semCen.length; i++) {
        const s = semCen[i];
        const u = (t * s.vel + s.f0) % 1;
        arr[i * 3]     = s.x0 + Math.sin(t * 1.1 + s.fase + u * 4.5) * s.osc * (0.3 + u);
        arr[i * 3 + 1] = s.y0 + u * s.hMax;
        arr[i * 3 + 2] = s.z0 + Math.cos(t * 0.95 + s.fase + u * 3.8) * s.osc * (0.3 + u);
      }
      geoCen.attributes.position.needsUpdate = true;
    }
  };
  g.userData.animar(0);

  return g;
}

// ============================================================================
// 12. RUINAS SEMIDERRUIDAS PBR CON MUSGO E HIEDRA (Plan 2.3)
// ============================================================================
let _geoMusgoRuina = null;
let _geoHiedraRuina = null;
function _geosVegetacionRuina() {
  if (!_geoMusgoRuina) {
    const gm = new THREE.IcosahedronGeometry(0.5, 1);
    const p = gm.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const bump = 0.85 + 0.25 * Math.sin(x * 8.1 + z * 6.7) * Math.cos(y * 7.2);
      p.setXYZ(i, x * bump, Math.max(-0.12, y * 0.48 * bump), z * bump);
    }
    gm.computeVertexNormals();
    _geoMusgoRuina = gm;
  }
  if (!_geoHiedraRuina) {
    // Cinta colgante ondulada de hiedra con racimos de hojas (anclada en y = 0 hacia abajo -Y)
    const segY = 7;
    const pos = [], uv = [], idx = [];
    for (let k = 0; k <= segY; k++) {
      const t = k / segY;
      const w = 0.28 * (1 - t * 0.55) * (0.72 + 0.35 * Math.sin(t * Math.PI * 5.0));
      const zOff = 0.04 + Math.sin(t * Math.PI * 3.0) * 0.035;
      const y = -t;
      pos.push(-w, y, zOff, w, y, zOff);
      uv.push(0, t, 1, t);
      if (k > 0) {
        const a = (k - 1) * 2, b = a + 1, c = k * 2, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const gh = new THREE.BufferGeometry();
    gh.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    gh.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    gh.setIndex(idx);
    gh.computeVertexNormals();
    _geoHiedraRuina = gh;
  }
  return { musgo: _geoMusgoRuina, hiedra: _geoHiedraRuina };
}

export function crearRuinaReal(el, ctx) {
  const p = el.props || {};
  const estilo = p.estilo || 'arco_roto';
  const ancho = clamp(Number(p.ancho) || 11, 5, 28);
  const alto = clamp(Number(p.alto) || 8.5, 3.5, 20);
  const idPiedra = p.piedraPolyHaven || 'medieval_blocks_05';
  const musgo = p.musgo != null ? clamp(Number(p.musgo), 0, 1.5) : 0.9;
  const conHiedra = p.hiedra !== false;
  const conEscombros = p.escombros !== false;
  const semilla = (Number(p.semilla) || 1) + Math.round((el.x || 0) * 13 + (el.z || 0) * 23);
  const rnd = crearRnd(semilla);

  const esc = ctx && ctx.esc;
  const rot = el.rotY || 0, cR = Math.cos(rot), sR = Math.sin(rot);
  const baseY = ctx && ctx.baseY != null ? ctx.baseY : (esc && E ? E.alturaEn(esc, el.x, el.z) : 0);
  const hLocal = (lx, lz) => {
    if (!esc || !E) return 0;
    const wx = el.x + lx * cR + lz * sR;
    const wz = el.z - lx * sR + lz * cR;
    return E.alturaEn(esc, wx, wz) - baseY;
  };

  const g = new THREE.Group();
  const matPiedra = crearMaterialPolyHaven(idPiedra, {
    vertexColors: true, roughness: 0.88, metalness: 0.04, normalScale: 1.38, fallbackCategoria: 'piedra'
  });
  const matPiedraOsc = crearMaterialPolyHaven('rock_wall_04', {
    vertexColors: true, roughness: 0.92, metalness: 0.03, normalScale: 1.42, fallbackCategoria: 'roca'
  });
  matPiedraOsc.color.set('#b8b2a8');

  const puntosMusgo = [];
  const puntosHiedra = [];
  const bloquesEscombro = [];

  // Helper para crear un bloque de mampostería PBR bien hundido en el terreno si llega al suelo
  const bloquePiedra = (w, h, d, x, y, z, rx, ry, rz, mat, brillo) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    prepararGeoDetalle(geo, 2.4, brillo == null ? 0.90 : brillo);
    const m = new THREE.Mesh(geo, mat || matPiedra);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  const anadirBordeMusgo = (x, y, z, w, d, n) => {
    for (let i = 0; i < n; i++) {
      puntosMusgo.push({
        x: x + (rnd() - 0.5) * w * 0.88,
        y: y + 0.02,
        z: z + (rnd() - 0.5) * d * 0.88,
        sx: 0.55 + rnd() * 0.85,
        sy: 0.45 + rnd() * 0.55,
        sz: 0.55 + rnd() * 0.85,
        ry: rnd() * Math.PI * 2
      });
    }
  };

  const anadirCortinaHiedra = (x, yTop, z, angY, largoMax, n) => {
    for (let i = 0; i < n; i++) {
      const off = (rnd() - 0.5) * 1.4;
      const sx = Math.cos(angY) * off;
      const sz = -Math.sin(angY) * off;
      puntosHiedra.push({
        x: x + sx,
        y: yTop,
        z: z + sz,
        ry: angY,
        largo: clamp(largoMax * (0.45 + rnd() * 0.55), 1.0, alto * 0.88),
        ancho: 0.75 + rnd() * 0.7,
        fase: rnd() * 6.283
      });
    }
  };

  if (estilo === 'arco_roto') {
    const luzArco = ancho * 0.62;
    const pilW = clamp(ancho * 0.19, 1.35, 3.6);
    const pilD = clamp(pilW * 1.15, 1.5, 4.2);
    const hArranque = alto * 0.54;

    // Dos pilares monumentales bien cimentados en el terreno
    for (const lado of [-1, 1]) {
      const px = lado * (luzArco * 0.5 + pilW * 0.5);
      const yS = hLocal(px, 0);
      const yFondo = yS - 1.4;
      const hPlinto = 1.2 + (yS - yFondo);
      bloquePiedra(pilW * 1.24, hPlinto, pilD * 1.22, px, yFondo + hPlinto * 0.5, 0, 0, 0, 0, matPiedraOsc, 0.78);

      const hCuerpo = Math.max(2.0, hArranque - (yS + 1.1));
      bloquePiedra(pilW, hCuerpo, pilD, px, yS + 1.1 + hCuerpo * 0.5, 0, 0, 0, 0, matPiedra, 0.90);

      // Imposta / cornisa sobresaliente donde arranca el arco
      bloquePiedra(pilW * 1.20, 0.52, pilD * 1.18, px, hArranque + 0.16, 0, 0, 0, 0, matPiedraOsc, 0.85);
      anadirBordeMusgo(px, hArranque + 0.42, 0, pilW * 1.1, pilD * 1.1, 4);
      anadirBordeMusgo(px, yS + 1.2, 0, pilW * 1.25, pilD * 1.25, 3);
      anadirCortinaHiedra(px, hArranque + 0.1, pilD * 0.52, 0, hArranque * 0.72, 3);
      anadirCortinaHiedra(px, hArranque + 0.1, -pilD * 0.52, Math.PI, hArranque * 0.68, 2);

      // Muro de contrafuerte roto que sobresale hacia el exterior
      const hRem = alto * (lado < 0 ? 0.42 : 0.28);
      const mx = px + lado * (pilW * 0.5 + pilW * 0.45);
      const yM = hLocal(mx, 0);
      bloquePiedra(pilW * 0.95, hRem + 1.2, pilD * 0.72, mx, yM - 1.2 + (hRem + 1.2) * 0.5, 0, 0, 0, 0, matPiedra, 0.84);
      anadirBordeMusgo(mx, yM + hRem, 0, pilW * 0.9, pilD * 0.7, 3);
    }

    // Dovelas de piedra del arco (rotas en la clave para una silueta dramática)
    const rArco = luzArco * 0.5 + pilW * 0.24;
    const yCentroArco = hArranque + 0.35;
    const nDov = 15;
    for (let i = 0; i < nDov; i++) {
      // Omitir 3 dovelas desplazadas hacia la derecha para el derrumbe asimétrico
      if (i >= 8 && i <= 10) continue;
      const t0 = i / nDov, t1 = (i + 1) / nDov;
      const ang = Math.PI - (t0 + t1) * 0.5 * Math.PI;
      const dx = Math.cos(ang) * rArco;
      const dy = Math.sin(ang) * Math.min(rArco, alto - hArranque);
      const largoD = (Math.PI * rArco) / nDov * 1.06;
      const altoD = clamp(pilW * 0.62, 0.85, 1.85);
      const inclin = (i === 7 || i === 11) ? (i === 7 ? -0.14 : 0.16) : 0;
      bloquePiedra(altoD, largoD, pilD * 0.94, dx, yCentroArco + dy, 0, 0, 0, ang + inclin, matPiedra, 0.88 - (i % 2) * 0.05);
      if (i % 2 === 0 || i === 7 || i === 11) {
        anadirBordeMusgo(dx, yCentroArco + dy + altoD * 0.48, 0, altoD * 0.8, pilD * 0.8, 2);
      }
      if (i === 6 || i === 11) {
        anadirCortinaHiedra(dx, yCentroArco + dy, pilD * 0.48, 0, dy + hArranque * 0.5, 2);
      }
    }

    // Escombros de las dovelas caídas debajo de la brecha
    for (let k = 0; k < 12; k++) {
      const ex = (rnd() - 0.35) * ancho * 0.75;
      const ez = (rnd() - 0.5) * pilD * 2.6;
      bloquesEscombro.push({ x: ex, z: ez, s: 0.45 + rnd() * 0.75 });
    }
  } else if (estilo === 'torre_vigia') {
    // Torre vigía octogonal hueca, transitable a través de un vano frontal en +Z
    const R = clamp(ancho * 0.36, 2.4, 7.5);
    const grosor = clamp(R * 0.28, 0.85, 1.9);
    const lados = 8;
    const anchoSeg = 2 * R * Math.tan(Math.PI / lados) + grosor * 0.35;

    // Losa de suelo interior de piedra
    const geoPiso = new THREE.CylinderGeometry(R * 1.04, R * 1.12, 1.4, lados);
    prepararGeoDetalle(geoPiso, 2.4, 0.76);
    const mPiso = new THREE.Mesh(geoPiso, matPiedraOsc);
    mPiso.position.y = -0.58;
    mPiso.receiveShadow = true;
    g.add(mPiso);

    // 8 paños de muro con alturas escalonadas en ruina (el paño 0 en +Z lleva puerta transitable)
    const perfilH = [0.92, 0.98, 0.84, 0.56, 0.46, 0.62, 0.78, 0.94];
    for (let i = 0; i < lados; i++) {
      const ang = (i / lados) * Math.PI * 2; // i=0 -> +Z (sin=0, cos=1)
      const cx = Math.sin(ang) * R;
      const cz = Math.cos(ang) * R;
      const yT = hLocal(cx, cz);
      const hSeg = alto * perfilH[i];
      const yBot = Math.min(-0.8, yT - 1.2);

      if (i === 0) {
        // Vano de entrada abierto (jambas + dintel superior para entrar andando)
        const hPuerta = Math.min(3.3, hSeg * 0.48);
        const wJamba = Math.max(0.65, anchoSeg * 0.24);
        const offJ = anchoSeg * 0.5 - wJamba * 0.5;
        bloquePiedra(wJamba, hPuerta - yBot, grosor, -offJ, yBot + (hPuerta - yBot) * 0.5, R, 0, 0, 0, matPiedra, 0.88);
        bloquePiedra(wJamba, hPuerta - yBot, grosor,  offJ, yBot + (hPuerta - yBot) * 0.5, R, 0, 0, 0, matPiedra, 0.88);
        const hSobre = Math.max(1.2, hSeg - hPuerta);
        bloquePiedra(anchoSeg, hSobre, grosor, 0, hPuerta + hSobre * 0.5, R, 0, 0, 0, matPiedra, 0.90);
        // Dintel macizo
        bloquePiedra(anchoSeg * 0.82, 0.48, grosor * 1.15, 0, hPuerta + 0.16, R, 0, 0, 0, matPiedraOsc, 0.82);
        anadirCortinaHiedra(0, hSeg - 0.3, R + grosor * 0.54, 0, hSeg * 0.45, 2);
      } else {
        const hTot = hSeg - yBot;
        bloquePiedra(anchoSeg, hTot, grosor, cx, yBot + hTot * 0.5, cz, 0, ang, 0, matPiedra, 0.86 + (i % 2) * 0.05);
        // Almenas rotas en los paños altos
        if (perfilH[i] >= 0.78) {
          const nAlm = 2;
          for (let a = 0; a < nAlm; a++) {
            const uA = (a === 0 ? -0.26 : 0.26) * anchoSeg;
            const ax = cx + Math.cos(ang) * uA;
            const az = cz - Math.sin(ang) * uA;
            bloquePiedra(anchoSeg * 0.32, 0.95, grosor * 0.92, ax, hSeg + 0.45, az, 0, ang, 0, matPiedraOsc, 0.84);
          }
        }
        // Musgo en las coronaciones rotas y hiedra por los flancos exteriores
        anadirBordeMusgo(cx, hSeg, cz, anchoSeg * 0.7, grosor, 3);
        if (i % 2 === 1) {
          anadirCortinaHiedra(cx + Math.sin(ang) * (grosor * 0.54), hSeg - 0.25, cz + Math.cos(ang) * (grosor * 0.54), ang, hSeg * 0.65, 2);
        }
      }
    }

    // Vigas de madera rotas sobresaliendo del piso intermedio interior
    const matMad = crearMaterialPolyHaven('dark_wood', { roughness: 0.92, normalScale: 1.1, fallbackCategoria: 'madera' });
    const yViga = alto * 0.50;
    for (let k = 0; k < 3; k++) {
      const a = 0.6 + k * 1.35;
      const vx = Math.sin(a) * (R - grosor * 0.4);
      const vz = Math.cos(a) * (R - grosor * 0.4);
      const viga = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, R * 0.72), matMad);
      viga.position.set(vx * 0.75, yViga, vz * 0.75);
      viga.rotation.set((rnd() - 0.5) * 0.14, a, 0);
      viga.castShadow = true;
      g.add(viga);
    }

    for (let k = 0; k < 14; k++) {
      const a = rnd() * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.32 && Math.cos(a) > 0) continue; // dejar libre la puerta frontal
      const dist = R * (1.15 + rnd() * 0.85);
      bloquesEscombro.push({ x: Math.sin(a) * dist, z: Math.cos(a) * dist, s: 0.42 + rnd() * 0.68 });
    }
  } else if (estilo === 'muralla') {
    // Muralla fortificada con contrafuertes y brecha central derrumbada
    const gr = clamp(ancho * 0.12, 1.35, 3.0);
    const nTramos = 7;
    const wTramo = ancho / nTramos;
    const alturas = [0.95, 0.88, 0.52, 0.16, 0.44, 0.82, 0.92];
    for (let i = 0; i < nTramos; i++) {
      const lx = -ancho * 0.5 + (i + 0.5) * wTramo;
      const yT = hLocal(lx, 0);
      const hSeg = alto * alturas[i];
      if (alturas[i] > 0.22) {
        const yBot = yT - 1.4;
        const hTot = (yT + hSeg) - yBot;
        bloquePiedra(wTramo * 1.03, hTot, gr, lx, yBot + hTot * 0.5, 0, 0, 0, 0, matPiedra, 0.86 + (i % 2) * 0.05);
        // Almenas parciales en los tramos intactos
        if (alturas[i] > 0.78) {
          bloquePiedra(wTramo * 0.42, 0.95, gr * 0.52, lx - wTramo * 0.22, yT + hSeg + 0.44, gr * 0.22, 0, 0, 0, matPiedraOsc, 0.84);
          if (i !== 1) bloquePiedra(wTramo * 0.42, 0.82, gr * 0.52, lx + wTramo * 0.24, yT + hSeg + 0.38, gr * 0.22, 0, 0, 0, matPiedraOsc, 0.82);
        }
        // Contrafuertes exteriores en extremos y junto a la brecha
        if (i === 0 || i === 2 || i === 4 || i === 6) {
          const hCF = hSeg * 0.76;
          bloquePiedra(wTramo * 0.42, hCF + 1.2, gr * 0.55, lx, yT - 1.2 + (hCF + 1.2) * 0.5, gr * 0.62, 0, 0, 0, matPiedraOsc, 0.80);
          anadirBordeMusgo(lx, yT + hCF, gr * 0.62, wTramo * 0.4, gr * 0.5, 2);
        }
        anadirBordeMusgo(lx, yT + hSeg, 0, wTramo * 0.9, gr * 0.9, 3);
        if (i === 1 || i === 5 || i === 2) {
          anadirCortinaHiedra(lx, yT + hSeg - 0.2, gr * 0.54, 0, hSeg * 0.72, 3);
          anadirCortinaHiedra(lx, yT + hSeg - 0.2, -gr * 0.54, Math.PI, hSeg * 0.65, 2);
        }
      } else {
        // Zócalo bajo de la brecha para pasar por encima
        bloquePiedra(wTramo * 1.04, 1.35, gr * 0.92, lx, yT - 0.35, 0, 0, 0, 0, matPiedraOsc, 0.76);
      }
    }
    for (let k = 0; k < 15; k++) {
      bloquesEscombro.push({ x: (rnd() - 0.5) * ancho * 0.72, z: (rnd() - 0.5) * gr * 3.6, s: 0.42 + rnd() * 0.75 });
    }
  } else {
    // 'templo_ruinas': podio escalonado, columnas clásicas enteras y partidas, arquitrabe roto y altar central
    const dTemplo = ancho * 0.74;
    const hPodio = 1.05;
    bloquePiedra(ancho * 1.06, hPodio + 1.4, dTemplo * 1.06, 0, (hPodio - 1.4) * 0.5, 0, 0, 0, 0, matPiedraOsc, 0.80);
    bloquePiedra(ancho * 0.96, 0.42, dTemplo * 0.96, 0, hPodio + 0.16, 0, 0, 0, 0, matPiedra, 0.88);
    anadirBordeMusgo(0, hPodio + 0.38, 0, ancho * 0.92, dTemplo * 0.92, 8);

    const rCol = clamp(ancho * 0.055, 0.42, 0.95);
    const hColMax = Math.max(3.2, alto - hPodio - 1.1);
    const cols = [
      { x: -ancho * 0.38, z: -dTemplo * 0.34, f: 1.0 },
      { x: -ancho * 0.13, z: -dTemplo * 0.34, f: 1.0 },
      { x:  ancho * 0.13, z: -dTemplo * 0.34, f: 0.56 },
      { x:  ancho * 0.38, z: -dTemplo * 0.34, f: 0.34 },
      { x: -ancho * 0.38, z:  dTemplo * 0.34, f: 0.82 },
      { x:  ancho * 0.38, z:  dTemplo * 0.34, f: 0.45 }
    ];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const hc = hColMax * c.f;
      bloquePiedra(rCol * 2.4, 0.45, rCol * 2.4, c.x, hPodio + 0.55, c.z, 0, 0, 0, matPiedraOsc, 0.84);
      const geoC = new THREE.CylinderGeometry(rCol * 0.88, rCol, hc, 10);
      prepararGeoDetalle(geoC, 2.0, 0.90);
      const mC = new THREE.Mesh(geoC, matPiedra);
      mC.position.set(c.x, hPodio + 0.75 + hc * 0.5, c.z);
      mC.castShadow = true; mC.receiveShadow = true;
      g.add(mC);
      if (c.f > 0.92) {
        bloquePiedra(rCol * 2.5, 0.42, rCol * 2.5, c.x, hPodio + 0.78 + hc, c.z, 0, 0, 0, matPiedraOsc, 0.86);
      } else {
        anadirBordeMusgo(c.x, hPodio + 0.78 + hc, c.z, rCol * 1.8, rCol * 1.8, 2);
      }
      if (c.f > 0.75) {
        anadirCortinaHiedra(c.x, hPodio + 0.7 + hc, c.z + rCol * 0.96, 0, hc * 0.78, 2);
      }
    }
    // Arquitrabe roto uniendo las dos columnas enteras traseras
    const xA = (cols[0].x + cols[1].x) * 0.5;
    const wA = Math.abs(cols[1].x - cols[0].x) + rCol * 3.4;
    bloquePiedra(wA, 0.88, rCol * 2.2, xA, hPodio + 0.98 + hColMax + 0.44, cols[0].z, 0, 0, 0, matPiedra, 0.88);
    anadirBordeMusgo(xA, hPodio + 0.98 + hColMax + 0.88, cols[0].z, wA * 0.9, rCol * 2.0, 4);

    // Altar central musgoso
    bloquePiedra(2.1, 1.15, 1.35, 0, hPodio + 0.92, 0, 0, 0, 0, matPiedraOsc, 0.86);
    anadirBordeMusgo(0, hPodio + 1.50, 0, 1.9, 1.2, 3);

    // Tambores de columnas caídos alrededor
    for (let k = 0; k < 4; k++) {
      const geoT = new THREE.CylinderGeometry(rCol * 0.92, rCol * 0.96, 1.35 + rnd() * 0.9, 10);
      prepararGeoDetalle(geoT, 2.0, 0.82);
      const mT = new THREE.Mesh(geoT, matPiedra);
      const tx = (rnd() - 0.2) * ancho * 0.85, tz = (rnd() - 0.5) * dTemplo * 1.45;
      mT.position.set(tx, hLocal(tx, tz) + rCol * 0.75, tz);
      mT.rotation.set(Math.PI * 0.5 + (rnd() - 0.5) * 0.15, rnd() * Math.PI, (rnd() - 0.5) * 0.2);
      mT.castShadow = true; mT.receiveShadow = true;
      g.add(mT);
    }
    for (let k = 0; k < 10; k++) {
      bloquesEscombro.push({ x: (rnd() - 0.5) * ancho * 1.15, z: (rnd() - 0.5) * dTemplo * 1.35, s: 0.38 + rnd() * 0.65 });
    }
  }

  // Sillares caídos y escombros en 1 solo InstancedMesh (bien asentados sobre hLocal)
  if (conEscombros && bloquesEscombro.length) {
    const geoEsc = new THREE.BoxGeometry(1, 0.68, 0.86);
    prepararGeoDetalle(geoEsc, 1.6, 0.84);
    const imE = new THREE.InstancedMesh(geoEsc, matPiedraOsc, bloquesEscombro.length);
    const dum = new THREE.Object3D();
    for (let i = 0; i < bloquesEscombro.length; i++) {
      const b = bloquesEscombro[i];
      const yT = hLocal(b.x, b.z);
      dum.position.set(b.x, yT + b.s * 0.20, b.z);
      dum.rotation.set((rnd() - 0.5) * 0.45, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.45);
      dum.scale.set(b.s * (0.9 + rnd() * 0.5), b.s * (0.75 + rnd() * 0.4), b.s * (0.85 + rnd() * 0.45));
      dum.updateMatrix();
      imE.setMatrixAt(i, dum.matrix);
      if (musgo > 0.35 && i % 3 === 0) {
        puntosMusgo.push({ x: b.x, y: yT + b.s * 0.44, z: b.z, sx: b.s * 0.65, sy: 0.42, sz: b.s * 0.65, ry: rnd() * 6.28 });
      }
    }
    imE.castShadow = true;
    imE.receiveShadow = true;
    imE.computeBoundingSphere();
    g.add(imE);
  }

  // Almohadillas 3D de musgo sobre cornisas, bases y escombros (1 draw call)
  const geosVeg = _geosVegetacionRuina();
  if (musgo > 0.04 && puntosMusgo.length) {
    const nM = Math.max(1, Math.round(puntosMusgo.length * clamp(musgo, 0.25, 1.45)));
    const matMusgo = new THREE.MeshStandardMaterial({
      color: '#ffffff', roughness: 0.94, metalness: 0.0
    });
    const imM = new THREE.InstancedMesh(geosVeg.musgo, matMusgo, nM);
    const dum = new THREE.Object3D();
    const colM = new THREE.Color();
    for (let i = 0; i < nM; i++) {
      const pm = puntosMusgo[i % puntosMusgo.length];
      const jitter = i >= puntosMusgo.length ? 0.55 : 0;
      dum.position.set(pm.x + (rnd() - 0.5) * jitter, pm.y, pm.z + (rnd() - 0.5) * jitter);
      dum.rotation.set(0, pm.ry + rnd() * 1.2, 0);
      const escM = 0.72 + musgo * 0.38;
      dum.scale.set(pm.sx * escM, pm.sy * escM, pm.sz * escM);
      dum.updateMatrix();
      imM.setMatrixAt(i, dum.matrix);
      colM.setHSL(0.27 + (rnd() - 0.5) * 0.06, 0.46 + rnd() * 0.18, 0.20 + rnd() * 0.12);
      imM.setColorAt(i, colM);
    }
    imM.receiveShadow = true;
    imM.computeBoundingSphere();
    g.add(imM);
  }

  // Enredaderas e hiedra colgante animadas suavemente con el viento (1 draw call)
  if (conHiedra && puntosHiedra.length) {
    const matHiedra = new THREE.MeshStandardMaterial({
      color: '#ffffff', roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide
    });
    const tiempoU = ctx && ctx.tiempoAgua ? ctx.tiempoAgua : { value: 0 };
    matHiedra.onBeforeCompile = sh => {
      sh.uniforms.uTiempoHiedra = tiempoU;
      sh.vertexShader = 'uniform float uTiempoHiedra;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float pesoViento = clamp(-position.y, 0.0, 1.0);
         transformed.x += sin(uTiempoHiedra * 1.55 + position.y * 3.8) * 0.07 * pesoViento * pesoViento;
         transformed.z += cos(uTiempoHiedra * 1.25 + position.y * 2.9) * 0.05 * pesoViento * pesoViento;`
      );
    };
    matHiedra.customProgramCacheKey = () => 'hiedra-ruina-v1';

    const imH = new THREE.InstancedMesh(geosVeg.hiedra, matHiedra, puntosHiedra.length);
    const dum = new THREE.Object3D();
    const colH = new THREE.Color();
    for (let i = 0; i < puntosHiedra.length; i++) {
      const ph = puntosHiedra[i];
      dum.position.set(ph.x, ph.y, ph.z);
      dum.rotation.set(0, ph.ry, 0);
      dum.scale.set(ph.ancho, ph.largo, 1);
      dum.updateMatrix();
      imH.setMatrixAt(i, dum.matrix);
      colH.setHSL(0.30 + (rnd() - 0.5) * 0.05, 0.50 + rnd() * 0.16, 0.22 + rnd() * 0.11);
      imH.setColorAt(i, colH);
    }
    imH.castShadow = true;
    imH.receiveShadow = true;
    imH.computeBoundingSphere();
    g.add(imH);
  }

  return g;
}

// ============================================================================
// 13. FAUNA AMBIENTAL LIGERA: PÁJAROS, MURCIÉLAGOS, LUCIÉRNAGAS Y PECES (Plan 2.4)
// ============================================================================
function _crearGeoPajaro(esMurcielago) {
  const pos = [];
  const tri = (a, b, c) => { pos.push(...a, ...b, ...c); };
  if (!esMurcielago) {
    // Ave estilizada orientada hacia +Z: cuerpo fusiforme, alas en flecha y cola horquillada
    const pico = [0, 0.01, 0.36], cabeza = [0, 0.05, 0.18], pecho = [0, -0.05, 0.10],
          lomo = [0, 0.06, -0.08], colaC = [0, 0.02, -0.28], colaL = [-0.11, 0.02, -0.38], colaR = [0.11, 0.02, -0.38];
    const alaL0 = [-0.07, 0.03, 0.14], alaL1 = [-0.46, 0.08, 0.02], alaL2 = [-0.76, 0.04, -0.14], alaLb = [-0.18, 0.01, -0.14];
    const alaR0 = [ 0.07, 0.03, 0.14], alaR1 = [ 0.46, 0.08, 0.02], alaR2 = [ 0.76, 0.04, -0.14], alaRb = [ 0.18, 0.01, -0.14];
    // Fuselaje
    tri(pico, alaL0, cabeza); tri(pico, cabeza, alaR0);
    tri(pico, pecho, alaL0);  tri(pico, alaR0, pecho);
    tri(cabeza, alaL0, lomo); tri(cabeza, lomo, alaR0);
    tri(pecho, lomo, alaL0);  tri(pecho, alaR0, lomo);
    // Cola
    tri(lomo, colaL, colaC); tri(lomo, colaC, colaR);
    // Alas (doble plano superior/inferior para visibilidad desde arriba y abajo)
    tri(alaL0, alaL1, alaLb); tri(alaL1, alaL2, alaLb);
    tri(alaR0, alaRb, alaR1); tri(alaR1, alaRb, alaR2);
  } else {
    // Murciélago con alas membranosas festoneadas orientadas hacia +Z
    const morro = [0, 0.02, 0.18], nuca = [0, 0.05, 0.04], cola = [0, 0.0, -0.18];
    const wL0 = [-0.05, 0.02, 0.08], wL1 = [-0.26, 0.07, 0.12], wL2 = [-0.52, 0.02, -0.04], wL3 = [-0.30, 0.0, -0.12], wL4 = [-0.12, 0.0, -0.14];
    const wR0 = [ 0.05, 0.02, 0.08], wR1 = [ 0.26, 0.07, 0.12], wR2 = [ 0.52, 0.02, -0.04], wR3 = [ 0.30, 0.0, -0.12], wR4 = [ 0.12, 0.0, -0.14];
    tri(morro, wL0, nuca); tri(morro, nuca, wR0);
    tri(nuca, wL0, cola);  tri(nuca, cola, wR0);
    tri(wL0, wL1, wL4); tri(wL1, wL2, wL3); tri(wL1, wL3, wL4);
    tri(wR0, wR4, wR1); tri(wR1, wR3, wR2); tri(wR1, wR4, wR3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function _crearGeoPez() {
  const pos = [];
  const tri = (a, b, c) => { pos.push(...a, ...b, ...c); };
  // Pez hidrodinámico orientado hacia +Z (cola en -Z)
  const boca = [0, 0, 0.34], dorso = [0, 0.09, 0.04], vientre = [0, -0.08, 0.04];
  const izq = [-0.06, 0, 0.06], der = [0.06, 0, 0.06], ped = [0, 0, -0.22];
  const colaSup = [0, 0.11, -0.38], colaInf = [0, -0.10, -0.38], colaMed = [0, 0, -0.30];
  const aletaD = [0, 0.17, -0.04];
  // Cuerpo 3D
  tri(boca, dorso, izq); tri(boca, der, dorso);
  tri(boca, izq, vientre); tri(boca, vientre, der);
  tri(dorso, ped, izq); tri(dorso, der, ped);
  tri(vientre, izq, ped); tri(vientre, ped, der);
  // Aleta dorsal y cola bifurcada
  tri(dorso, aletaD, ped);
  tri(ped, colaSup, colaMed); tri(ped, colaMed, colaInf);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

export function crearFaunaReal(el, ctx) {
  const p = el.props || {};
  const especie = p.especie || 'pajaros';
  const cantidad = clamp(Math.round(Number(p.cantidad) || 14), 4, 48);
  const radio = clamp(Number(p.radio) || 26, 4, 90);
  const altura = clamp(Number(p.altura) != null && !isNaN(Number(p.altura)) ? Number(p.altura) : (especie === 'pajaros' ? 18 : especie === 'murcielagos' ? 6 : 2.2), 0.3, 80);
  const velocidad = clamp(Number(p.velocidad) || 1.0, 0.3, 2.5);
  const semilla = (Number(p.semilla) || 1) + Math.round((el.x || 0) * 17 + (el.z || 0) * 31);
  const rnd = crearRnd(semilla);

  const esc = ctx && ctx.esc;
  const baseY = ctx && ctx.baseY != null ? ctx.baseY : (esc && E ? E.alturaEn(esc, el.x, el.z) : 0);
  const tiempoU = ctx && ctx.tiempoAgua ? ctx.tiempoAgua : { value: 0 };

  const g = new THREE.Group();

  if (especie === 'luciernagas') {
    // Enjambre de luciérnagas cálidas verdoso-doradas con parpadeo orgánico asíncrono (1 draw call)
    const n = clamp(cantidad * 2, 12, 80);
    const pos = new Float32Array(n * 3);
    const fases = new Float32Array(n);
    const tams = new Float32Array(n);
    const ag = [];
    const rLuz = Math.min(radio, 28);
    const hMax = Math.min(Math.max(2.0, altura), 10.0);
    for (let i = 0; i < n; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = Math.sqrt(rnd()) * rLuz;
      const bx = Math.cos(ang) * dist, bz = Math.sin(ang) * dist;
      const by = 0.45 + rnd() * hMax;
      ag.push({
        bx, by, bz,
        fx: 0.35 + rnd() * 0.55,
        fy: 0.45 + rnd() * 0.65,
        fz: 0.30 + rnd() * 0.50,
        ampX: 0.9 + rnd() * 1.8,
        ampY: 0.35 + rnd() * 0.85,
        ampZ: 0.9 + rnd() * 1.8,
        p0: rnd() * 6.283
      });
      fases[i] = rnd() * 6.283;
      tams[i] = 0.85 + rnd() * 0.85;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aFase', new THREE.BufferAttribute(fases, 1));
    geo.setAttribute('aTam', new THREE.BufferAttribute(tams, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uTiempo: tiempoU,
        uBrilloDia: { value: 1.0 }
      },
      vertexShader: `
        attribute float aFase;
        attribute float aTam;
        uniform float uTiempo;
        varying float vPulso;
        void main() {
          float p = 0.5 + 0.5 * sin(uTiempo * 2.4 + aFase) * sin(uTiempo * 0.95 + aFase * 1.7);
          vPulso = 0.25 + 0.75 * pow(clamp(p, 0.0, 1.0), 1.6);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp((130.0 * aTam * (0.7 + 0.45 * vPulso)) / max(1.5, -mv.z), 3.0, 22.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uBrilloDia;
        varying float vPulso;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r2 = dot(d, d) * 4.0;
          if (r2 > 1.0) discard;
          float core = exp(-r2 * 4.8);
          float halo = exp(-r2 * 1.8) * 0.55;
          vec3 col = mix(vec3(0.55, 0.96, 0.28), vec3(1.0, 0.98, 0.65), core);
          float alpha = clamp((core + halo) * vPulso * uBrilloDia, 0.0, 1.0);
          gl_FragColor = vec4(col * 1.35, alpha);
        }
      `
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    g.add(pts);

    g.userData.actualizarLuzDia = (estado) => {
      const fDia = (estado && typeof estado === 'object') ? (estado.dia != null ? estado.dia : 1) : Number(estado);
      // Brillan con suavidad de día (útiles en cuevas y bosques) y con fuerza al anochecer
      mat.uniforms.uBrilloDia.value = 0.55 + (1 - clamp(isFinite(fDia) ? fDia : 1, 0, 1)) * 0.85;
    };
    g.userData.animar = (t) => {
      const v = t * velocidad;
      const arr = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        const a = ag[i];
        arr[i * 3]     = a.bx + Math.sin(v * a.fx + a.p0) * a.ampX;
        arr[i * 3 + 1] = a.by + Math.sin(v * a.fy + a.p0 * 1.3) * a.ampY;
        arr[i * 3 + 2] = a.bz + Math.cos(v * a.fz + a.p0 * 0.8) * a.ampZ;
      }
      geo.attributes.position.needsUpdate = true;
    };
    g.userData.animar(0);
    return g;
  }

  if (especie === 'peces') {
    // Banco de peces nadando bajo la superficie del lago/mar/río (1 draw call + coleo por shader)
    const geo = _crearGeoPez();
    const fases = new Float32Array(cantidad);
    for (let i = 0; i < cantidad; i++) fases[i] = rnd() * 6.283;
    geo.setAttribute('aFase', new THREE.InstancedBufferAttribute(fases, 1));

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff', roughness: 0.28, metalness: 0.35, side: THREE.DoubleSide
    });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTiempoPez = tiempoU;
      sh.vertexShader = 'attribute float aFase;\nuniform float uTiempoPez;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float pesoCola = clamp((0.12 - position.z) * 2.2, 0.0, 1.0);
         transformed.x += sin(uTiempoPez * 9.5 + aFase - position.z * 7.5) * 0.085 * pesoCola;`
      );
    };
    mat.customProgramCacheKey = () => 'fauna-peces-v1';

    const im = new THREE.InstancedMesh(geo, mat, cantidad);
    im.frustumCulled = false;
    const colP = new THREE.Color();
    const paletaP = ['#7fb8c9', '#9ec7b8', '#d4a359', '#6c98b5', '#c78c52'];
    const aguaCentro = (esc && E && typeof E.aguaEn === 'function') ? E.aguaEn(esc, el.x, el.z) : -Infinity;
    const hayAgua = isFinite(aguaCentro) && aguaCentro > baseY + 0.25;
    const yBaseNado = hayAgua ? (aguaCentro - baseY - 0.55) : -0.35;
    const rNado = clamp(radio * 0.45, 2.5, 22);

    const agentes = [];
    for (let i = 0; i < cantidad; i++) {
      colP.set(paletaP[i % paletaP.length]).offsetHSL((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.08);
      im.setColorAt(i, colP);
      const sentido = (i % 4 === 0) ? -1 : 1;
      agentes.push({
        rX: rNado * (0.45 + rnd() * 0.55),
        rZ: rNado * (0.40 + rnd() * 0.55),
        offX: (rnd() - 0.5) * rNado * 0.35,
        offZ: (rnd() - 0.5) * rNado * 0.35,
        yOff: (rnd() - 0.5) * 0.55,
        vel: (0.28 + rnd() * 0.16) * velocidad * sentido,
        fase: (i / cantidad) * Math.PI * 2 + rnd() * 0.5,
        esc: 0.72 + rnd() * 0.58
      });
    }
    g.add(im);

    const dum = new THREE.Object3D();
    g.userData.animar = (t) => {
      for (let i = 0; i < cantidad; i++) {
        const a = agentes[i];
        const ang = t * a.vel + a.fase;
        const x = a.offX + Math.cos(ang) * a.rX;
        const z = a.offZ + Math.sin(ang) * a.rZ + Math.sin(ang * 2) * a.rZ * 0.14;
        const dx = -Math.sin(ang) * a.rX * a.vel;
        const dz = (Math.cos(ang) * a.rZ + Math.cos(ang * 2) * 2 * a.rZ * 0.14) * a.vel;
        const y = yBaseNado + a.yOff + Math.sin(t * 1.1 + a.fase) * 0.12;
        dum.position.set(x, y, z);
        dum.rotation.set(0, Math.atan2(dx, dz), 0);
        dum.scale.setScalar(a.esc);
        dum.updateMatrix();
        im.setMatrixAt(i, dum.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    };
    g.userData.animar(0);
    return g;
  }

  // Bandada de pájaros o murciélagos de bóveda (1 solo InstancedMesh + aleteo GPU por vértice)
  const esMur = especie === 'murcielagos';
  const geo = _crearGeoPajaro(esMur);
  const fases = new Float32Array(cantidad);
  for (let i = 0; i < cantidad; i++) fases[i] = rnd() * 6.283;
  geo.setAttribute('aFase', new THREE.InstancedBufferAttribute(fases, 1));

  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: esMur ? 0.85 : 0.72, metalness: 0.04, side: THREE.DoubleSide
  });
  const freqAla = esMur ? 14.5 : 6.8;
  const ampAla = esMur ? 0.55 : 0.44;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTiempoAve = tiempoU;
    sh.vertexShader = 'attribute float aFase;\nuniform float uTiempoAve;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float span = abs(position.x);
       float planeo = ${esMur ? '1.0' : 'smoothstep(-0.35, 0.35, sin(uTiempoAve * 0.55 + aFase))'};
       float bat = sin(uTiempoAve * ${freqAla.toFixed(1)} + aFase) * mix(0.18, 1.0, planeo);
       transformed.y += span * bat * ${ampAla.toFixed(2)};`
    );
  };
  mat.customProgramCacheKey = () => (esMur ? 'fauna-mur-v1' : 'fauna-ave-v1');

  const im = new THREE.InstancedMesh(geo, mat, cantidad);
  im.castShadow = !esMur;
  im.frustumCulled = false;

  const colA = new THREE.Color();
  const paleta = esMur
    ? ['#221e24', '#2c2529', '#1c191f', '#362c2b']
    : ['#3c434d', '#5a5046', '#d8d5cc', '#493c32', '#2f353d'];

  const agentes = [];
  for (let i = 0; i < cantidad; i++) {
    colA.set(paleta[i % paleta.length]).offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    im.setColorAt(i, colA);
    const sentido = (esMur && i % 2 === 0) ? -1 : 1;
    agentes.push({
      rX: radio * (esMur ? (0.35 + rnd() * 0.65) : (0.55 + rnd() * 0.55)),
      rZ: radio * (esMur ? (0.35 + rnd() * 0.65) : (0.45 + rnd() * 0.55)),
      offX: (rnd() - 0.5) * radio * 0.35,
      offZ: (rnd() - 0.5) * radio * 0.35,
      yBase: altura + (rnd() - 0.5) * (esMur ? 2.6 : 6.5),
      ampY: esMur ? (0.7 + rnd() * 1.4) : (1.2 + rnd() * 2.8),
      vel: (esMur ? (0.55 + rnd() * 0.35) : (0.16 + rnd() * 0.11)) * velocidad * sentido,
      fase: (i / cantidad) * Math.PI * 2 + rnd() * 0.8,
      esc: (esMur ? (0.72 + rnd() * 0.45) : (0.85 + rnd() * 0.65))
    });
  }
  g.add(im);

  const dum = new THREE.Object3D();
  g.userData.animar = (t) => {
    for (let i = 0; i < cantidad; i++) {
      const a = agentes[i];
      const ang = t * a.vel + a.fase;
      const fig = esMur ? 0.35 : 0.18;
      const x = a.offX + Math.cos(ang) * a.rX;
      const z = a.offZ + Math.sin(ang) * a.rZ + Math.sin(ang * 2) * a.rZ * fig;
      const y = a.yBase + Math.sin(ang * (esMur ? 3.0 : 1.5) + a.fase) * a.ampY;

      const dx = -Math.sin(ang) * a.rX * a.vel;
      const dz = (Math.cos(ang) * a.rZ + Math.cos(ang * 2) * 2 * a.rZ * fig) * a.vel;
      const dy = Math.cos(ang * (esMur ? 3.0 : 1.5) + a.fase) * a.ampY * (esMur ? 3.0 : 1.5) * a.vel;
      const spdH = Math.hypot(dx, dz) || 1;
      const yaw = Math.atan2(dx, dz);
      const pitch = clamp(-Math.atan2(dy, spdH), -0.45, 0.45);
      const bank = clamp((a.vel >= 0 ? -0.34 : 0.34) * (0.7 + 0.3 * Math.cos(ang * 2)), -0.55, 0.55);

      dum.position.set(x, y, z);
      dum.rotation.set(pitch, yaw, bank, 'YXZ');
      dum.scale.setScalar(a.esc);
      dum.updateMatrix();
      im.setMatrixAt(i, dum.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
  };
  g.userData.animar(0);

  return g;
}

// ---------------------------------------------------------------------------
// 11. PORTAL MÁGICO / TELETRANSPORTE (Arco PBR + vórtice GLSL + runas + salto)
// ---------------------------------------------------------------------------
export function crearPortalMagicoReal(el, ctx) {
  const p = el.props || {};
  const g = new THREE.Group();
  const rnd = crearRnd(((p.semilla || 1) * 1931 + (el.id ? el.id.length * 41 : 7)) | 0);
  const estilo = p.estilo || 'arcano';
  const ancho = clamp(p.ancho || 3.6, 2.4, 8.0);
  const alto = clamp(p.alto || 5.4, 3.6, 11.0);
  const colorHex = p.color || (estilo === 'feerico' ? '#4cffb8' : estilo === 'runico_enano' ? '#ffb238' : '#46c8ff');
  const colVortice = new THREE.Color(colorHex);
  const colSec = colVortice.clone().offsetHSL(0.08, 0.05, 0.14);
  const canal = String(p.canal || 'santuario').trim() || 'santuario';
  const piedraId = p.piedraPolyHaven || (estilo === 'feerico' ? 'mossy_rock' : 'stone_wall');

  const matPiedra = crearMaterialPolyHaven(piedraId, {
    roughness: 0.90, normalScale: 1.35, fallbackCategoria: 'roca'
  });
  const matPiedraOsc = crearMaterialPolyHaven(piedraId, {
    roughness: 0.94, normalScale: 1.4, color: new THREE.Color('#b6b2aa'), fallbackCategoria: 'roca'
  });
  const matRuna = new THREE.MeshStandardMaterial({
    color: colVortice,
    emissive: colVortice,
    emissiveIntensity: 2.2,
    roughness: 0.25,
    metalness: 0.15
  });

  const bloqueP = (w, h, d, x, y, z, rx, ry, rz, mat) => {
    const geo = prepararGeoDetalle(new THREE.BoxGeometry(w, h, d), 2.1, 0.95);
    const m = new THREE.Mesh(geo, mat || matPiedra);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // 1) Plataforma escalonada de piedra sólidamente anclada al terreno
  const gr = clamp(ancho * 0.24, 0.85, 1.85);
  const wBase = ancho + gr * 2.55;
  const dBase = gr * 2.45;
  // Faldón subterráneo para que nunca flote en pendientes
  bloqueP(wBase * 1.02, 1.5, dBase * 1.02, 0, -0.75, 0, 0, 0, 0, matPiedraOsc);
  bloqueP(wBase, 0.34, dBase, 0, 0.17, 0, 0, 0, 0, matPiedraOsc);
  bloqueP(wBase * 0.86, 0.28, dBase * 0.78, 0, 0.48, 0, 0, 0, 0, matPiedra);
  const yUmbral = 0.62;

  // 2) Jambas esculpidas y arco de dovelas talladas
  const rxVano = ancho * 0.5;
  const hJamba = Math.max(1.8, alto - rxVano * 0.88 - yUmbral);
  const xPilar = rxVano + gr * 0.52;

  for (const sgn of [-1, 1]) {
    // Plinto inferior
    bloqueP(gr * 1.24, 0.65, gr * 1.32, sgn * xPilar, yUmbral + 0.32, 0, 0, 0, 0, matPiedraOsc);
    // Cuerpo de la jamba
    bloqueP(gr, hJamba, gr * 1.08, sgn * xPilar, yUmbral + 0.48 + hJamba * 0.5, 0, 0, 0, 0, matPiedra);
    // Capitel moldurado
    bloqueP(gr * 1.22, 0.38, gr * 1.28, sgn * xPilar, yUmbral + 0.48 + hJamba + 0.14, 0, 0, 0, 0, matPiedraOsc);
    // Runas incrustadas luminosas en la cara frontal y trasera de cada jamba
    const nRunas = 3;
    for (let r = 0; r < nRunas; r++) {
      const yr = yUmbral + 1.0 + (r + 0.4) * (hJamba - 0.8) / nRunas;
      for (const cara of [-1, 1]) {
        const runa = new THREE.Mesh(new THREE.BoxGeometry(gr * 0.34, 0.22, 0.08), matRuna);
        runa.position.set(sgn * xPilar, yr, cara * (gr * 0.55));
        runa.rotation.z = (r % 2 === 0 ? 0.35 : -0.35) * sgn;
        g.add(runa);
      }
    }
  }

  // Arco superior de dovelas
  const yCentroArco = yUmbral + 0.48 + hJamba;
  const rArco = rxVano + gr * 0.50;
  const nDov = estilo === 'runico_enano' ? 9 : 11;
  for (let i = 0; i < nDov; i++) {
    const t0 = (i + 0.5) / nDov;
    const ang = t0 * Math.PI;
    const dx = -Math.cos(ang) * rArco;
    const dy = Math.sin(ang) * rArco * 0.94;
    const esClave = i === Math.floor(nDov / 2);
    const wD = (Math.PI * rArco / nDov) * (esClave ? 1.16 : 1.08);
    const hD = gr * (esClave ? 1.38 : 1.06);
    const dD = gr * (esClave ? 1.28 : 1.12);
    bloqueP(wD, hD, dD, dx, yCentroArco + dy, 0, 0, 0, ang - Math.PI * 0.5, esClave ? matPiedraOsc : matPiedra);
    if (esClave) {
      const gema = new THREE.Mesh(new THREE.OctahedronGeometry(gr * 0.34, 0), matRuna);
      gema.position.set(0, yCentroArco + dy, 0);
      gema.scale.set(0.7, 1.15, 1.3);
      g.add(gema);
    }
  }

  // Musgo decorativo en portales feéricos
  if (estilo === 'feerico') {
    const matMusgo = new THREE.MeshStandardMaterial({ color: '#3b6434', roughness: 0.96, metalness: 0.0 });
    for (let k = 0; k < 12; k++) {
      const sgn = k % 2 === 0 ? -1 : 1;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 + rnd() * 0.25, 0), matMusgo);
      m.position.set(sgn * (xPilar + (rnd() - 0.5) * gr), yUmbral + rnd() * (hJamba + 1.2), (rnd() - 0.5) * gr);
      m.scale.set(1.2, 0.55, 1.0);
      g.add(m);
    }
  }

  // 3) Membrana de vórtice arcano animado (ShaderMaterial GLSL con espiral fluida y halo en bordes)
  const uTiempo = { value: 0 };
  const uPulso = { value: 0 };
  const vShader = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;
  const fShader = `
    uniform float uTiempo;
    uniform float uPulso;
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    varying vec2 vUv;
    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x);
      float spiral = ang * 3.0 + r * 9.0 - uTiempo * (3.2 + uPulso * 4.5);
      float n1 = noise(vec2(spiral * 0.65, r * 5.0 - uTiempo * 1.4));
      float n2 = noise(vec2(ang * 4.0 - uTiempo * 1.6, r * 8.0 + uTiempo * 2.1));
      float remolino = 0.5 + 0.5 * sin(spiral + n1 * 3.2);
      float borde = smoothstep(0.62, 0.97, r) * (1.0 - smoothstep(0.96, 1.0, r));
      float centro = exp(-r * r * 3.8);
      vec3 col = mix(uColorA * 0.45, uColorB * 1.45, remolino * 0.65 + n2 * 0.35);
      col += mix(uColorB, vec3(1.0), 0.65) * (borde * 1.6 + centro * 0.85 + uPulso * 1.2);
      float alpha = (0.48 + 0.34 * remolino + borde * 0.45 + centro * 0.25) * (1.0 - smoothstep(0.92, 1.0, r));
      alpha = clamp(alpha + uPulso * 0.35, 0.0, 0.96);
      gl_FragColor = vec4(col, alpha);
    }
  `;
  const matVortice = new THREE.ShaderMaterial({
    uniforms: {
      uTiempo, uPulso,
      uColorA: { value: colVortice.clone() },
      uColorB: { value: colSec.clone() }
    },
    vertexShader: vShader,
    fragmentShader: fShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });

  const altoVortice = yCentroArco + rArco * 0.82 - yUmbral;
  const geoVortice = new THREE.CircleGeometry(1.0, 36);
  const mallaVortice = new THREE.Mesh(geoVortice, matVortice);
  mallaVortice.position.set(0, yUmbral + altoVortice * 0.5, 0);
  mallaVortice.scale.set(rxVano * 1.02, altoVortice * 0.52, 1);
  mallaVortice.renderOrder = 3;
  g.add(mallaVortice);

  // 4) Piedras rúnicas flotantes orbitando la clave superior + motas ascendentes
  const anilloFlotante = new THREE.Group();
  anilloFlotante.position.set(0, yCentroArco + rArco * 0.4, 0);
  const piedrasOrb = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const radO = rxVano + gr * 0.85;
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.18 + (i % 2) * 0.06, 0), i % 2 === 0 ? matRuna : matPiedraOsc);
    m.scale.set(0.7, 1.5, 0.7);
    anilloFlotante.add(m);
    piedrasOrb.push({ m, a, radO, yOff: (rnd() - 0.5) * 0.8 });
  }
  g.add(anilloFlotante);

  const nMotas = 42;
  const posM = new Float32Array(nMotas * 3);
  const velM = new Float32Array(nMotas);
  const faseM = new Float32Array(nMotas);
  for (let i = 0; i < nMotas; i++) {
    posM[i * 3] = (rnd() - 0.5) * ancho * 1.15;
    posM[i * 3 + 1] = yUmbral + rnd() * altoVortice;
    posM[i * 3 + 2] = (rnd() - 0.5) * 1.4;
    velM[i] = 0.55 + rnd() * 0.85;
    faseM[i] = rnd() * Math.PI * 2;
  }
  const geoMotas = new THREE.BufferGeometry();
  geoMotas.setAttribute('position', new THREE.BufferAttribute(posM, 3));
  const matMotas = new THREE.PointsMaterial({
    color: colSec,
    size: 0.26,
    map: texturaBruma(),
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const ptsMotas = new THREE.Points(geoMotas, matMotas);
  g.add(ptsMotas);

  // 5) Luz mágica puntual (1 sola luz gestionada por presupuesto global)
  let luzP = null;
  if (p.luz !== false) {
    luzP = new THREE.PointLight(colVortice, 16, 18, 1.35);
    luzP.position.set(0, yUmbral + altoVortice * 0.5, 0.5);
    luzP.userData.intensidadBase = 16;
    g.add(luzP);
  }

  let pulso = 0;
  g.userData.esPortalMagico = true;
  g.userData.portalEstado = {
    id: el.id,
    nombre: el.nombre || 'Portal mágico',
    canal,
    radioInteraccion: Math.max(3.6, ancho * 0.98)
  };
  g.userData.activarPulso = () => { pulso = 1.0; };

  g.userData.animar = (t, dt) => {
    const step = clamp(dt || 0.016, 0.001, 0.08);
    if (pulso > 0) pulso = Math.max(0, pulso - step * 1.15);
    uTiempo.value = t;
    uPulso.value = pulso;
    matRuna.emissiveIntensity = 1.9 + 0.55 * Math.sin(t * 2.6) + pulso * 3.4;
    if (luzP) {
      const baseI = 15 + 3.5 * Math.sin(t * 2.8) + pulso * 24;
      luzP.userData.intensidadBase = baseI;
      if (luzP.visible) luzP.intensity = baseI;
    }
    for (let i = 0; i < piedrasOrb.length; i++) {
      const o = piedrasOrb[i];
      const ang = o.a + t * (0.45 + pulso * 1.4);
      o.m.position.set(Math.cos(ang) * o.radO * 0.65, o.yOff + Math.sin(t * 1.8 + o.a) * 0.35, Math.sin(ang) * 0.95);
      o.m.rotation.y = t * 1.2 + o.a;
    }
    const arr = geoMotas.attributes.position.array;
    for (let i = 0; i < nMotas; i++) {
      let y = arr[i * 3 + 1] + velM[i] * step * (1 + pulso * 2.5);
      if (y > yUmbral + altoVortice + 0.6) {
        y = yUmbral + 0.1;
        arr[i * 3] = (Math.sin(t * 3.1 + faseM[i] * 7) * 0.5) * ancho * 0.95;
      }
      arr[i * 3 + 1] = y;
      arr[i * 3] += Math.sin(t * 2.2 + faseM[i]) * step * 0.22;
    }
    geoMotas.attributes.position.needsUpdate = true;
  };
  g.userData.animar(0, 0.016);

  return g;
}

// ---------------------------------------------------------------------------
// 12. COFRE DEL TESORO INTERACTIVO (PBR madera + hierro + tapa animada + botín)
// ---------------------------------------------------------------------------
export function crearCofreTesoroReal(el, ctx) {
  const p = el.props || {};
  const g = new THREE.Group();
  const rnd = crearRnd(((p.semilla || 1) * 2713 + 17) | 0);
  const estilo = p.estilo || 'real';
  const tam = clamp(p.tam || 1.15, 0.65, 2.4);
  const botin = p.botin || 'oro';

  const w = 1.36 * tam;
  const hCaja = 0.66 * tam;
  const prof = 0.84 * tam;
  const esp = 0.08 * tam;

  const colMad = estilo === 'enano' ? new THREE.Color('#4a3c35') : (estilo === 'pirata' ? new THREE.Color('#6b482e') : new THREE.Color('#7a4b29'));
  const matMadera = crearMaterialPolyHaven('dark_wood', {
    roughness: 0.78, normalScale: 1.25, color: colMad, fallbackCategoria: 'madera'
  });
  const matMetal = new THREE.MeshStandardMaterial({
    color: estilo === 'real' ? '#d4a63a' : (estilo === 'enano' ? '#b87d3b' : '#3a3f46'),
    metalness: estilo === 'pirata' ? 0.72 : 0.85,
    roughness: estilo === 'pirata' ? 0.42 : 0.28
  });
  const matHierro = new THREE.MeshStandardMaterial({
    color: estilo === 'real' ? '#3a3733' : '#2a2e34',
    metalness: 0.78,
    roughness: 0.45
  });
  const matOro = new THREE.MeshStandardMaterial({
    color: '#ffd24a',
    emissive: '#8f5900',
    emissiveIntensity: 0.35,
    metalness: 0.92,
    roughness: 0.18
  });

  // 1) Base del cofre (paredes huecas para que el botín se vea dentro al abrir la tapa)
  const fald = new THREE.Mesh(new THREE.BoxGeometry(w * 1.04, 0.26 * tam, prof * 1.04), matHierro);
  fald.position.set(0, -0.09 * tam, 0);
  g.add(fald);

  const fondo = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(w, 0.12 * tam, prof), 1.0), matMadera);
  fondo.position.set(0, 0.06 * tam, 0);
  fondo.castShadow = true; fondo.receiveShadow = true;
  g.add(fondo);

  const paredes = [
    [w, hCaja, esp, 0, hCaja * 0.5, prof * 0.5 - esp * 0.5],
    [w, hCaja, esp, 0, hCaja * 0.5, -prof * 0.5 + esp * 0.5],
    [esp, hCaja, prof - esp * 2, -w * 0.5 + esp * 0.5, hCaja * 0.5, 0],
    [esp, hCaja, prof - esp * 2, w * 0.5 - esp * 0.5, hCaja * 0.5, 0]
  ];
  for (const [pw, ph, pd, px, py, pz] of paredes) {
    const m = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(pw, ph, pd), 0.9), matMadera);
    m.position.set(px, py, pz);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }

  // Flejes metálicos de refuerzo + esquineros + asas laterales
  for (const sx of [-0.46, -0.18, 0.18, 0.46]) {
    const fleje = new THREE.Mesh(new THREE.BoxGeometry(0.08 * tam, hCaja * 1.02, prof * 1.04), matMetal);
    fleje.position.set(sx * w, hCaja * 0.5, 0);
    fleje.castShadow = true;
    g.add(fleje);
  }
  const bandaInf = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, 0.09 * tam, prof * 1.05), matHierro);
  bandaInf.position.set(0, 0.08 * tam, 0);
  g.add(bandaInf);

  // Cerradura frontal dorada
  const placa = new THREE.Mesh(new THREE.BoxGeometry(0.24 * tam, 0.24 * tam, 0.06 * tam), matMetal);
  placa.position.set(0, hCaja * 0.84, prof * 0.5 + 0.02 * tam);
  g.add(placa);
  const ojo = new THREE.Mesh(new THREE.BoxGeometry(0.05 * tam, 0.11 * tam, 0.07 * tam), matHierro);
  ojo.position.set(0, hCaja * 0.82, prof * 0.5 + 0.035 * tam);
  g.add(ojo);

  // Asas metálicas laterales
  for (const sgn of [-1, 1]) {
    const asa = new THREE.Mesh(new THREE.TorusGeometry(0.11 * tam, 0.024 * tam, 8, 16), matMetal);
    asa.position.set(sgn * (w * 0.5 + 0.03 * tam), hCaja * 0.55, 0);
    asa.rotation.y = Math.PI * 0.5;
    g.add(asa);
  }

  // 2) Botín interior (montón de monedas de oro, gemas o reliquia brillante)
  const grpBotin = new THREE.Group();
  const geoMonton = new THREE.SphereGeometry(w * 0.42, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  geoMonton.scale(1.0, 0.42, (prof / w) * 0.86);
  const monton = new THREE.Mesh(geoMonton, matOro);
  monton.position.set(0, hCaja * 0.56, 0);
  grpBotin.add(monton);

  // Monedas individuales y gemas preciosas incrustadas sobre el montón
  const paletaGemas = botin === 'gemas'
    ? ['#38d8ff', '#45ff98', '#c66bff', '#ffe052']
    : (botin === 'reliquia' ? ['#fff2a8', '#52e0ff', '#ff6452'] : ['#ff3a48', '#42d4ff', '#ffd54a', '#48e878']);
  for (let i = 0; i < 16; i++) {
    const colG = paletaGemas[i % paletaGemas.length];
    const esMoneda = botin === 'oro' && i < 10;
    const matG = esMoneda ? matOro : new THREE.MeshStandardMaterial({
      color: colG, emissive: colG, emissiveIntensity: 0.95, roughness: 0.14, metalness: 0.25
    });
    const m = new THREE.Mesh(
      esMoneda ? new THREE.CylinderGeometry(0.065 * tam, 0.065 * tam, 0.022 * tam, 10) : new THREE.OctahedronGeometry((0.065 + rnd() * 0.045) * tam, 0),
      matG
    );
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.72;
    m.position.set(Math.cos(a) * w * 0.36 * rr, hCaja * (0.72 + (1 - rr) * 0.14), Math.sin(a) * prof * 0.34 * rr);
    m.rotation.set(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI);
    grpBotin.add(m);
  }
  if (botin === 'reliquia') {
    const caliz = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * tam, 0.05 * tam, 0.28 * tam, 12), matOro);
    caliz.position.set(0, hCaja * 0.96, 0);
    grpBotin.add(caliz);
  }
  g.add(grpBotin);

  // 3) Tapa abovedada con pivote en el borde trasero (se abre suavemente al interactuar con E)
  const pivTapa = new THREE.Group();
  pivTapa.position.set(0, hCaja, -prof * 0.5);
  const rTapa = prof * 0.5;
  const geoTapa = new THREE.CylinderGeometry(rTapa, rTapa, w, 16, 1, false, 0, Math.PI);
  geoTapa.rotateZ(Math.PI * 0.5);
  geoTapa.rotateX(-Math.PI * 0.5);
  prepararGeoDetalle(geoTapa, 0.9);
  const mallaTapa = new THREE.Mesh(geoTapa, matMadera);
  mallaTapa.position.set(0, 0, prof * 0.5);
  mallaTapa.castShadow = true; mallaTapa.receiveShadow = true;
  pivTapa.add(mallaTapa);

  for (const sx of [-0.46, -0.18, 0.18, 0.46]) {
    const arcoM = new THREE.Mesh(
      new THREE.CylinderGeometry(rTapa * 1.035, rTapa * 1.035, 0.085 * tam, 16, 1, false, 0, Math.PI),
      matMetal
    );
    arcoM.rotation.z = Math.PI * 0.5;
    arcoM.rotation.x = -Math.PI * 0.5;
    arcoM.position.set(sx * w, 0, prof * 0.5);
    pivTapa.add(arcoM);
  }
  // Bisagras traseras
  for (const sx of [-0.30, 0.30]) {
    const bis = new THREE.Mesh(new THREE.CylinderGeometry(0.038 * tam, 0.038 * tam, 0.16 * tam, 8), matHierro);
    bis.rotation.z = Math.PI * 0.5;
    bis.position.set(sx * w, 0, 0);
    pivTapa.add(bis);
  }
  g.add(pivTapa);

  // 4) Haz dorado y chispas mágicas que brotan al abrir el cofre
  const colBrillo = new THREE.Color(botin === 'gemas' ? '#62e8ff' : '#ffd55a');
  const matHaz = new THREE.MeshBasicMaterial({
    color: colBrillo,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const haz = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.72, w * 0.30, 2.2 * tam, 16, 1, true), matHaz);
  haz.position.set(0, hCaja + 1.0 * tam, 0);
  g.add(haz);

  const nChispas = 26;
  const posC = new Float32Array(nChispas * 3);
  const velC = new Float32Array(nChispas);
  for (let i = 0; i < nChispas; i++) {
    posC[i * 3] = (rnd() - 0.5) * w * 0.75;
    posC[i * 3 + 1] = hCaja + rnd() * 1.9 * tam;
    posC[i * 3 + 2] = (rnd() - 0.5) * prof * 0.72;
    velC[i] = 0.45 + rnd() * 0.65;
  }
  const geoC = new THREE.BufferGeometry();
  geoC.setAttribute('position', new THREE.BufferAttribute(posC, 3));
  const matC = new THREE.PointsMaterial({
    color: colBrillo, size: 0.20 * tam, map: texturaBruma(),
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const ptsC = new THREE.Points(geoC, matC);
  g.add(ptsC);

  let luzCofre = null;
  if (p.luz !== false) {
    luzCofre = new THREE.PointLight(colBrillo, p.abierto ? 12 : 0.1, 11 * tam, 1.45);
    luzCofre.position.set(0, hCaja + 0.65 * tam, 0.15 * tam);
    luzCofre.userData.intensidadBase = p.abierto ? 12 : 0;
    g.add(luzCofre);
  }

  let abierto = !!p.abierto;
  let apertura = abierto ? 1 : 0;

  const estado = {
    id: el.id,
    nombre: el.nombre || 'Cofre del tesoro',
    abierto,
    botin,
    radioInteraccion: Math.max(2.9, 2.6 * tam)
  };
  g.userData.esCofreTesoro = true;
  g.userData.cofreEstado = estado;
  g.userData.alternar = () => {
    abierto = !abierto;
    estado.abierto = abierto;
    return abierto;
  };

  g.userData.animar = (t, dt) => {
    const step = clamp(dt || 0.016, 0.001, 0.08);
    const objetivo = abierto ? 1 : 0;
    apertura += (objetivo - apertura) * Math.min(1, step * 5.8);
    pivTapa.rotation.x = -apertura * 1.68;
    const pulso = 0.85 + 0.15 * Math.sin(t * 3.4);
    matHaz.opacity = apertura * 0.24 * pulso;
    haz.visible = apertura > 0.02;
    matC.opacity = apertura * 0.92;
    ptsC.visible = apertura > 0.02;
    if (luzCofre) {
      const iLuz = apertura * 13 * pulso;
      luzCofre.userData.intensidadBase = iLuz;
      luzCofre.visible = iLuz > 0.15;
      if (luzCofre.visible) luzCofre.intensity = iLuz;
    }
    if (apertura > 0.02) {
      const arr = geoC.attributes.position.array;
      for (let i = 0; i < nChispas; i++) {
        arr[i * 3 + 1] += velC[i] * step;
        if (arr[i * 3 + 1] > hCaja + 2.2 * tam) {
          arr[i * 3 + 1] = hCaja + 0.15 * tam;
          arr[i * 3] = Math.sin(t * 4 + i * 2.1) * w * 0.35;
        }
      }
      geoC.attributes.position.needsUpdate = true;
    }
  };
  g.userData.animar(0, 0.016);

  return g;
}

// ---------------------------------------------------------------------------
// 13. MONOLITOS, ESTATUAS GUARDIANAS, MENHIRES Y FUENTES ANTIGUAS PBR
// ---------------------------------------------------------------------------
export function crearMonolitoReal(el, ctx) {
  const p = el.props || {};
  const g = new THREE.Group();
  const rnd = crearRnd(((p.semilla || 1) * 3541 + 29) | 0);
  const estilo = p.estilo || 'obelisco_runico';
  const tam = clamp(p.tam || 1.2, 0.6, 2.6);
  const piedraId = p.piedraPolyHaven || 'stone_wall';
  const colRuna = new THREE.Color(p.colorRunas || '#4ae6ff');
  const musgo = clamp(p.musgo == null ? 0.75 : p.musgo, 0, 1.5);

  const matPiedra = crearMaterialPolyHaven(piedraId, { roughness: 0.90, normalScale: 1.35, fallbackCategoria: 'roca' });
  const matPiedraOsc = crearMaterialPolyHaven(piedraId, { roughness: 0.94, normalScale: 1.4, color: new THREE.Color('#aaa7a0'), fallbackCategoria: 'roca' });
  const matRuna = new THREE.MeshStandardMaterial({
    color: colRuna, emissive: colRuna, emissiveIntensity: 2.0, roughness: 0.22, metalness: 0.15
  });
  const matMusgo = new THREE.MeshStandardMaterial({ color: '#3e6232', roughness: 0.96, metalness: 0.0 });

  let luzM = null;
  let cristalTop = null;
  let ptsAgua = null;
  let aguaMeta = null;
  let ondasFuente = [];
  let anillosM = [];

  if (estilo === 'obelisco_runico') {
    // Pedestal octogonal + obelisco monolítico tallado + bandas rúnicas + cristal flotante
    const fald = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(2.1 * tam, 2.3 * tam, 1.3, 8), 2.0), matPiedraOsc);
    fald.position.y = -0.65;
    g.add(fald);
    const base1 = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(1.95 * tam, 2.15 * tam, 0.45 * tam, 8), 2.0), matPiedraOsc);
    base1.position.y = 0.22 * tam; base1.castShadow = true; base1.receiveShadow = true; g.add(base1);
    const base2 = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(1.35 * tam, 1.6 * tam, 0.55 * tam, 8), 1.8), matPiedra);
    base2.position.y = 0.72 * tam; base2.castShadow = true; base2.receiveShadow = true; g.add(base2);

    const hOb = 5.4 * tam;
    const fuste = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(0.48 * tam, 0.92 * tam, hOb, 4), 2.0), matPiedra);
    fuste.position.y = 0.98 * tam + hOb * 0.5;
    fuste.rotation.y = Math.PI * 0.25;
    fuste.castShadow = true; fuste.receiveShadow = true;
    g.add(fuste);

    const piramide = new THREE.Mesh(prepararGeoDetalle(new THREE.ConeGeometry(0.48 * tam, 0.95 * tam, 4), 1.4), matPiedraOsc);
    piramide.position.y = 0.98 * tam + hOb + 0.47 * tam;
    piramide.rotation.y = Math.PI * 0.25;
    piramide.castShadow = true;
    g.add(piramide);

    // Anillos de runas talladas incrustadas en el obelisco
    for (let i = 0; i < 4; i++) {
      const f = (i + 0.6) / 4.2;
      const rAn = (0.92 * (1 - f) + 0.48 * f) * tam * 0.76;
      const band = new THREE.Mesh(new THREE.BoxGeometry(rAn * 2.02, 0.14 * tam, rAn * 2.02), matRuna);
      band.position.y = 1.0 * tam + f * hOb;
      g.add(band);
      anillosM.push(band);
    }

    // Cristal flotante rotatorio en la cúspide
    cristalTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.46 * tam, 0), matRuna);
    cristalTop.scale.set(0.72, 1.55, 0.72);
    cristalTop.position.y = 1.0 * tam + hOb + 1.65 * tam;
    g.add(cristalTop);

    if (p.luz !== false) {
      luzM = new THREE.PointLight(colRuna, 14, 17 * tam, 1.38);
      luzM.position.y = 1.0 * tam + hOb * 0.75;
      luzM.userData.intensidadBase = 14;
      g.add(luzM);
    }
  } else if (estilo === 'estatua_guardian') {
    // Estatua monumental de caballero guardián de piedra con espada apoyada en el suelo
    const matEst = crearMaterialPolyHaven(piedraId, { roughness: 0.88, normalScale: 1.2, color: new THREE.Color('#c2bfb8'), fallbackCategoria: 'roca' });
    const addPart = (geo, x, y, z, rx, ry, rz, mat) => {
      prepararGeoDetalle(geo, 1.8);
      const m = new THREE.Mesh(geo, mat || matEst);
      m.position.set(x * tam, y * tam, z * tam);
      if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
      return m;
    };
    // Plinto escalonado con faldón
    addPart(new THREE.BoxGeometry(2.8 * tam, 1.4, 2.8 * tam), 0, -0.7 / tam, 0, 0, 0, 0, matPiedraOsc);
    addPart(new THREE.BoxGeometry(2.6 * tam, 0.55 * tam, 2.6 * tam), 0, 0.27, 0, 0, 0, 0, matPiedraOsc);
    addPart(new THREE.BoxGeometry(2.0 * tam, 0.75 * tam, 2.0 * tam), 0, 0.90, 0, 0, 0, 0, matPiedra);
    const y0 = 1.28;
    // Piernas acorazadas
    addPart(new THREE.CylinderGeometry(0.28 * tam, 0.34 * tam, 1.65 * tam, 8), -0.38, y0 + 0.82, 0.04);
    addPart(new THREE.CylinderGeometry(0.28 * tam, 0.34 * tam, 1.65 * tam, 8), 0.38, y0 + 0.82, 0.04);
    // Túnica y coraza
    addPart(new THREE.CylinderGeometry(0.72 * tam, 0.54 * tam, 1.55 * tam, 8), 0, y0 + 2.30, 0);
    // Capa de piedra fluida por la espalda
    addPart(new THREE.BoxGeometry(1.45 * tam, 2.85 * tam, 0.26 * tam), 0, y0 + 1.60, -0.52, 0.08, 0, 0, matPiedraOsc);
    // Hombreras monumentales
    addPart(new THREE.SphereGeometry(0.46 * tam, 10, 8), -0.90, y0 + 2.95, 0.04);
    addPart(new THREE.SphereGeometry(0.46 * tam, 10, 8), 0.90, y0 + 2.95, 0.04);
    // Brazos cruzados hacia el frente sosteniendo la empuñadura de la gran espada
    addPart(new THREE.CylinderGeometry(0.21 * tam, 0.24 * tam, 1.35 * tam, 8), -0.58, y0 + 2.30, 0.45, 0.65, 0, -0.52);
    addPart(new THREE.CylinderGeometry(0.21 * tam, 0.24 * tam, 1.35 * tam, 8), 0.58, y0 + 2.30, 0.45, 0.65, 0, 0.52);
    // Yelmo con capucha
    addPart(new THREE.CylinderGeometry(0.34 * tam, 0.42 * tam, 0.78 * tam, 8), 0, y0 + 3.48, 0.05);
    addPart(new THREE.ConeGeometry(0.48 * tam, 0.55 * tam, 8), 0, y0 + 3.98, 0.02);
    // Visor luminoso místico
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42 * tam, 0.09 * tam, 0.14 * tam), matRuna);
    visor.position.set(0, (y0 + 3.50) * tam, 0.36 * tam);
    g.add(visor);
    // Gran espada vertical apoyada sobre el pedestal
    const matEspada = new THREE.MeshStandardMaterial({ color: '#8f969e', metalness: 0.62, roughness: 0.42 });
    addPart(new THREE.BoxGeometry(0.22 * tam, 2.35 * tam, 0.07 * tam), 0, y0 + 1.18, 0.74, 0, 0, 0, matEspada);
    addPart(new THREE.BoxGeometry(0.95 * tam, 0.14 * tam, 0.16 * tam), 0, y0 + 2.32, 0.74, 0, 0, 0, matEspada);
    addPart(new THREE.CylinderGeometry(0.06 * tam, 0.06 * tam, 0.52 * tam, 8), 0, y0 + 2.62, 0.74, 0, 0, 0, matPiedraOsc);
    cristalTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.16 * tam, 0), matRuna);
    cristalTop.position.set(0, (y0 + 2.92) * tam, 0.74 * tam);
    g.add(cristalTop);
    if (musgo > 0.1) {
      for (let k = 0; k < 8; k++) {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 * tam, 0), matMusgo);
        m.position.set((rnd() - 0.5) * 1.9 * tam, (0.5 + rnd() * 3.2) * tam, (rnd() - 0.5) * 1.4 * tam);
        m.scale.set(1.3, 0.45, 1.0);
        g.add(m);
      }
    }
  } else if (estilo === 'menhir_circulo') {
    // Círculo druídico de 6 menhires inclinados + mesa de altar rúnica en el centro
    const radC = 4.6 * tam;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
      const hM = (3.4 + rnd() * 2.2) * tam;
      const geoM = prepararGeoDetalle(new THREE.CylinderGeometry((0.36 + rnd() * 0.2) * tam, (0.72 + rnd() * 0.25) * tam, hM + 1.2, 6), 2.0);
      const men = new THREE.Mesh(geoM, i % 2 === 0 ? matPiedra : matPiedraOsc);
      men.position.set(Math.cos(a) * radC, hM * 0.5 - 0.55, Math.sin(a) * radC);
      men.rotation.set((rnd() - 0.5) * 0.18, rnd() * Math.PI, (rnd() - 0.5) * 0.18);
      men.castShadow = true; men.receiveShadow = true;
      g.add(men);
      // Glifo luminoso interior mirando al altar
      const glifo = new THREE.Mesh(new THREE.BoxGeometry(0.22 * tam, 0.65 * tam, 0.08 * tam), matRuna);
      glifo.position.set(Math.cos(a) * (radC - 0.58 * tam), hM * 0.46, Math.sin(a) * (radC - 0.58 * tam));
      glifo.lookAt(0, hM * 0.46, 0);
      g.add(glifo);
    }
    // Altar central
    const altBase = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(1.35 * tam, 1.65 * tam, 1.4, 8), 1.6), matPiedraOsc);
    altBase.position.y = 0.05; altBase.castShadow = true; altBase.receiveShadow = true; g.add(altBase);
    const altLosa = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(1.55 * tam, 1.45 * tam, 0.34 * tam, 8), 1.6), matPiedra);
    altLosa.position.y = 0.88 * tam; altLosa.castShadow = true; altLosa.receiveShadow = true; g.add(altLosa);
    const sello = new THREE.Mesh(new THREE.RingGeometry(0.55 * tam, 0.92 * tam, 24), matRuna);
    sello.rotation.x = -Math.PI * 0.5;
    sello.position.y = 1.07 * tam;
    g.add(sello);
    if (p.luz !== false) {
      luzM = new THREE.PointLight(colRuna, 13, 18 * tam, 1.4);
      luzM.position.y = 1.9 * tam;
      luzM.userData.intensidadBase = 13;
      g.add(luzM);
    }
  } else {
    // 'fuente_antigua': Fuente monumental PBR con basamento escalonado, 2 tazas torneadas, surtidores de bronce,
    // agua animada con normales duales, cáusticas, Fresnel, chorros parabólicos volumétricos y espuma de impacto
    const rPila = 3.05 * tam;
    const hBorde = 0.92 * tam;
    const fald = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rPila * 1.15, rPila * 1.24, 1.45, 8), 2.0), matPiedraOsc);
    fald.position.y = -0.72;
    g.add(fald);

    // 2 peldaños octogonales labrados de asiento
    const step1 = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rPila * 1.22, rPila * 1.26, 0.22 * tam, 8), 2.0), matPiedraOsc);
    step1.position.y = 0.11 * tam; step1.castShadow = step1.receiveShadow = true; g.add(step1);
    const step2 = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rPila * 1.10, rPila * 1.13, 0.20 * tam, 8), 2.0), matPiedra);
    step2.position.y = 0.30 * tam; step2.castShadow = step2.receiveShadow = true; g.add(step2);

    const yBase = 0.36 * tam;
    const matPiedraHumeda = matPiedraOsc.clone();
    matPiedraHumeda.color = new THREE.Color('#5a6b70');
    matPiedraHumeda.roughness = 0.24;
    matPiedraHumeda.metalness = 0.12;
    const matBronceF = new THREE.MeshStandardMaterial({ color: '#7a5d3b', roughness: 0.32, metalness: 0.84 });

    // Suelo húmedo interior del vaso + murete octogonal con pilastras esquineras y albardilla
    const sueloVaso = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rPila * 0.96, rPila * 0.98, 0.18 * tam, 8), 2.0), matPiedraHumeda);
    sueloVaso.position.y = yBase + 0.09 * tam; sueloVaso.receiveShadow = true; g.add(sueloVaso);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const segW = 2 * rPila * Math.tan(Math.PI / 8) * 1.04;
      const muro = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(segW, hBorde, 0.42 * tam), 1.6), matPiedra);
      muro.position.set(Math.sin(a) * (rPila - 0.18 * tam), yBase + hBorde * 0.5, Math.cos(a) * (rPila - 0.18 * tam));
      muro.rotation.y = a; muro.castShadow = muro.receiveShadow = true; g.add(muro);

      const alb = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(segW * 1.05, 0.16 * tam, 0.58 * tam), 1.5), matPiedraOsc);
      alb.position.set(Math.sin(a) * (rPila - 0.18 * tam), yBase + hBorde + 0.07 * tam, Math.cos(a) * (rPila - 0.18 * tam));
      alb.rotation.y = a; alb.castShadow = alb.receiveShadow = true; g.add(alb);

      const ac = (i / 8) * Math.PI * 2;
      const pil = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(0.38 * tam, hBorde + 0.12 * tam, 0.38 * tam), 1.4), matPiedraOsc);
      pil.position.set(Math.sin(ac) * (rPila + 0.02 * tam), yBase + hBorde * 0.52, Math.cos(ac) * (rPila + 0.02 * tam));
      pil.rotation.y = ac; pil.castShadow = pil.receiveShadow = true; g.add(pil);
    }

    // Columna escultórica torneada (LatheGeometry) con doble taza y pináculo
    const ptsF = [
      new THREE.Vector2(0.01, 0.0), new THREE.Vector2(0.84, 0.0), new THREE.Vector2(0.80, 0.24),
      new THREE.Vector2(0.58, 0.44), new THREE.Vector2(0.48, 0.96), new THREE.Vector2(0.62, 1.26),
      new THREE.Vector2(0.46, 1.54), new THREE.Vector2(1.30, 1.86), new THREE.Vector2(1.38, 2.06),
      new THREE.Vector2(1.24, 2.08), new THREE.Vector2(1.10, 1.92), new THREE.Vector2(0.40, 1.82),
      new THREE.Vector2(0.36, 2.46), new THREE.Vector2(0.44, 2.74), new THREE.Vector2(0.76, 2.98),
      new THREE.Vector2(0.82, 3.12), new THREE.Vector2(0.68, 3.12), new THREE.Vector2(0.28, 2.98),
      new THREE.Vector2(0.20, 3.46), new THREE.Vector2(0.28, 3.62), new THREE.Vector2(0.12, 3.92),
      new THREE.Vector2(0.01, 4.04)
    ].map(v => new THREE.Vector2(v.x * tam, v.y * tam));
    const colLathe = new THREE.Mesh(prepararGeoDetalle(new THREE.LatheGeometry(ptsF, 16), 1.8), matPiedra);
    colLathe.position.y = yBase + 0.08 * tam;
    colLathe.castShadow = colLathe.receiveShadow = true;
    g.add(colLathe);

    const remateBronce = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * tam, 0.20 * tam, 0.20 * tam, 8), matBronceF);
    remateBronce.position.y = yBase + 4.04 * tam;
    g.add(remateBronce);
    cristalTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.22 * tam, 0), matRuna);
    cristalTop.position.y = yBase + 4.44 * tam;
    g.add(cristalTop);

    // Shader realista de espejo de agua y chorros animados
    const uTiempoF = { value: 0 };
    const tNormF = new THREE.TextureLoader().load('assets/agua/waternormals.jpg', t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
    tNormF.wrapS = tNormF.wrapT = THREE.RepeatWrapping;
    const tCaustF = new THREE.TextureLoader().load('assets/texturas/agua/t03.jpg', t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; });
    tCaustF.wrapS = tCaustF.wrapT = THREE.RepeatWrapping;
    tCaustF.colorSpace = THREE.SRGBColorSpace;

    const crearMatAguaFuente = (rImp, rBas) => {
      const m = new THREE.MeshPhysicalMaterial({
        color: '#2a8fa6', roughness: 0.05, metalness: 0.06,
        clearcoat: 1.0, clearcoatRoughness: 0.04,
        transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide
      });
      m.customProgramCacheKey = () => 'fuente-antigua-agua-v2-' + rImp.toFixed(2);
      m.onBeforeCompile = sh => {
        sh.uniforms.uTime = uTiempoF;
        sh.uniforms.tNorm = { value: tNormF };
        sh.uniforms.tCaust = { value: tCaustF };
        sh.uniforms.uImpactR = { value: rImp };
        sh.uniforms.uBasinR = { value: rBas };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vFLoc;\nvarying vec3 vFWld;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFLoc = position.xz;\nvFWld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vFLoc;\nvarying vec3 vFWld;\nuniform float uTime;\nuniform sampler2D tNorm;\nuniform sampler2D tCaust;\nuniform float uImpactR;\nuniform float uBasinR;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            {
              vec2 p = vFLoc;
              float r = length(p);
              float rN = clamp(r / max(0.3, uBasinR), 0.0, 1.0);
              float wC = sin(r * 15.0 - uTime * 5.0) * exp(-r * 0.55);
              float rip = 0.0, foam = 0.0;
              for (int k = 0; k < 4; k++) {
                float a = float(k) * 1.5707963;
                vec2 cI = vec2(cos(a), sin(a)) * uImpactR;
                float d = length(p - cI);
                rip += sin(d * 24.0 - uTime * 7.6) * exp(-d * 2.1);
                foam += exp(-pow((d - 0.13 - 0.05 * sin(uTime * 5.0 + float(k))), 2.0) * 26.0);
                foam += exp(-pow((d - 0.31 - 0.04 * cos(uTime * 4.1 - float(k))), 2.0) * 16.0) * 0.52;
              }
              vec2 n1 = texture2D(tNorm, p * 0.45 + vec2(uTime * 0.07, -uTime * 0.05)).rg * 2.0 - 1.0;
              vec2 n2 = texture2D(tNorm, p * 0.90 + vec2(-uTime * 0.06, uTime * 0.09)).rg * 2.0 - 1.0;
              vec2 nC = (n1 + n2 * 0.7) * 0.5 + normalize(p + vec2(0.0001)) * (wC * 0.18 + rip * 0.14);
              vec3 cA = texture2D(tCaust, p * 0.52 + nC * 0.09 + vec2(uTime * 0.045, uTime * 0.03)).rgb;
              vec3 cB = texture2D(tCaust, p * 0.80 - nC * 0.07 - vec2(uTime * 0.035, -uTime * 0.05)).rgb;
              float caust = pow(clamp(dot(cA * cB, vec3(0.45, 0.55, 0.45)) * 2.4, 0.0, 1.0), 1.45);
              vec3 col = mix(vec3(0.07, 0.33, 0.44), vec3(0.38, 0.76, 0.79), smoothstep(0.18, 0.96, rN));
              col += vec3(0.16, 0.34, 0.36) * caust * (0.65 + 0.35 * (1.0 - rN));
              col *= 0.94 + 0.18 * dot(nC, vec2(0.65, 0.76));
              float esp = clamp(foam * 0.78 + exp(-pow(max(0.0, r - 0.48), 2.0) * 14.0) * 0.40 + smoothstep(0.87, 0.99, rN) * 0.32, 0.0, 0.94);
              col = mix(col, vec3(0.95, 0.98, 1.0), esp);
              vec3 V = normalize(cameraPosition - vFWld);
              vec3 N = normalize(vec3(nC.x * 0.28, 1.0, nC.y * 0.28));
              float fres = 0.06 + 0.94 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.5);
              col = mix(col, vec3(0.76, 0.90, 0.98), clamp(fres * 0.70 * (1.0 - esp * 0.6), 0.0, 0.80));
              vec3 L = normalize(vec3(0.45, 0.82, 0.35));
              col += vec3(1.0, 0.97, 0.90) * pow(max(dot(reflect(-L, N), V), 0.0), 96.0) * 1.35;
              diffuseColor.rgb = col;
              diffuseColor.a = clamp(mix(0.86, 0.66, smoothstep(0.55, 0.98, rN)) + esp * 0.28 + fres * 0.16, 0.62, 0.97);
            }`);
      };
      return m;
    };

    const matChorro = new THREE.MeshStandardMaterial({
      color: '#dcf6ff', emissive: '#67c8e0', emissiveIntensity: 0.22,
      roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide
    });
    matChorro.customProgramCacheKey = () => 'fuente-antigua-chorro-v2';
    matChorro.onBeforeCompile = sh => {
      sh.uniforms.uTime = uTiempoF;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCUv = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCUv;\nuniform float uTime;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            float fA = sin(vCUv.x * 26.0 - uTime * 15.0 + sin(vCUv.y * 12.0) * 1.4) * 0.5 + 0.5;
            float fB = sin(vCUv.x * 48.0 - uTime * 22.0 + vCUv.y * 18.8) * 0.5 + 0.5;
            float st = smoothstep(0.28, 0.88, fA * 0.6 + fB * 0.4);
            float tip = smoothstep(0.58, 0.98, vCUv.x);
            diffuseColor.rgb = mix(vec3(0.62, 0.89, 0.96), vec3(0.96, 0.99, 1.0), clamp(st * 0.72 + tip * 0.55, 0.0, 1.0));
            diffuseColor.a = clamp(0.42 + st * 0.40 + tip * 0.16, 0.36, 0.92) * smoothstep(0.0, 0.06, vCUv.x);
          }`);
    };

    const yAguaMain = yBase + hBorde * 0.80;
    const yAguaMid = yBase + 2.06 * tam;
    const yAguaTop = yBase + 3.12 * tam;
    const rImpMain = 1.82 * tam;
    const rImpMid = 0.94 * tam;

    // 4 surtidores de bronce + chorros parabólicos volumétricos en cada nivel
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5;
      const ca = Math.cos(a), sa = Math.sin(a);
      const spM = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * tam, 0.095 * tam, 0.30 * tam, 8), matBronceF);
      spM.position.set(ca * 1.32 * tam, yAguaMid - 0.08 * tam, sa * 1.32 * tam);
      spM.rotation.z = -ca * 1.32; spM.rotation.x = sa * 1.32;
      g.add(spM);
      const cMain = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ca * 1.38 * tam, yAguaMid - 0.10 * tam, sa * 1.38 * tam),
        new THREE.Vector3(ca * 1.62 * tam, yAguaMid - 0.22 * tam, sa * 1.62 * tam),
        new THREE.Vector3(ca * (rImpMain - 0.03 * tam), (yAguaMid + yAguaMain) * 0.50, sa * (rImpMain - 0.03 * tam)),
        new THREE.Vector3(ca * rImpMain, yAguaMain - 0.02 * tam, sa * rImpMain)
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(cMain, 14, 0.044 * tam, 6, false), matChorro));

      const a2 = a + Math.PI * 0.25;
      const ca2 = Math.cos(a2), sa2 = Math.sin(a2);
      const spT = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * tam, 0.072 * tam, 0.22 * tam, 8), matBronceF);
      spT.position.set(ca2 * 0.76 * tam, yAguaTop - 0.05 * tam, sa2 * 0.76 * tam);
      spT.rotation.z = -ca2 * 1.3; spT.rotation.x = sa2 * 1.3;
      g.add(spT);
      const cMid = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ca2 * 0.80 * tam, yAguaTop - 0.06 * tam, sa2 * 0.80 * tam),
        new THREE.Vector3(ca2 * 0.90 * tam, yAguaTop - 0.24 * tam, sa2 * 0.90 * tam),
        new THREE.Vector3(ca2 * rImpMid, yAguaMid - 0.02 * tam, sa2 * rImpMid)
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(cMid, 12, 0.028 * tam, 6, false), matChorro));

      const cTop = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, yBase + 4.08 * tam, 0),
        new THREE.Vector3(ca * 0.20 * tam, yBase + 4.52 * tam, sa * 0.20 * tam),
        new THREE.Vector3(ca * 0.44 * tam, yBase + 3.96 * tam, sa * 0.44 * tam),
        new THREE.Vector3(ca * 0.50 * tam, yAguaTop - 0.02 * tam, sa * 0.50 * tam)
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(cTop, 12, 0.024 * tam, 6, false), matChorro));
    }

    // Espejos de agua PBR realistas en las 3 pilas
    const gAguaMain = new THREE.CircleGeometry(rPila - 0.34 * tam, 32);
    gAguaMain.rotateX(-Math.PI * 0.5);
    const mAguaMain = new THREE.Mesh(gAguaMain, crearMatAguaFuente(rImpMain, rPila - 0.34 * tam));
    mAguaMain.position.y = yAguaMain; g.add(mAguaMain);

    const matAguaTaza = crearMatAguaFuente(rImpMid, 1.18 * tam);
    const gAguaMid = new THREE.CircleGeometry(1.18 * tam, 24);
    gAguaMid.rotateX(-Math.PI * 0.5);
    const mAguaMid = new THREE.Mesh(gAguaMid, matAguaTaza);
    mAguaMid.position.y = yAguaMid; g.add(mAguaMid);

    const gAguaTop = new THREE.CircleGeometry(0.66 * tam, 20);
    gAguaTop.rotateX(-Math.PI * 0.5);
    const mAguaTop = new THREE.Mesh(gAguaTop, matAguaTaza);
    mAguaTop.position.y = yAguaTop; g.add(mAguaTop);

    // Salpicaduras y bruma animada en los 4 puntos de impacto y la corona superior
    const nGotas = 128;
    const posG = new Float32Array(nGotas * 3);
    const metaG = [];
    for (let i = 0; i < nGotas; i++) {
      const esCorona = i >= 96;
      const cano = i % 4;
      const aC = cano * Math.PI * 0.5;
      metaG.push({
        esCorona,
        cx: esCorona ? 0 : Math.cos(aC) * rImpMain,
        cz: esCorona ? 0 : Math.sin(aC) * rImpMain,
        a: rnd() * Math.PI * 2,
        spd: (esCorona ? (0.42 + rnd() * 0.34) : (0.34 + rnd() * 0.50)) * tam,
        vY: (esCorona ? (1.35 + rnd() * 0.78) : (0.92 + rnd() * 0.74)) * tam,
        fase: rnd(),
        vel: 1.15 + rnd() * 0.65
      });
    }
    const geoG = new THREE.BufferGeometry();
    geoG.setAttribute('position', new THREE.BufferAttribute(posG, 3));
    const matG = new THREE.PointsMaterial({
      color: '#e6f9ff', size: 0.22 * tam, map: texturaGotaSalpicadura(),
      transparent: true, opacity: 0.78, depthWrite: false
    });
    ptsAgua = new THREE.Points(geoG, matG);
    ptsAgua.frustumCulled = false;
    aguaMeta = { metaG, yTop: yBase + 4.06 * tam, yAguaTop, yAgua: yAguaMain, uTiempoF };
    g.add(ptsAgua);
  }

  let pulso = 0;
  g.userData.esMonolito = true;
  g.userData.monolitoEstado = {
    id: el.id,
    nombre: el.nombre || (estilo === 'fuente_antigua' ? 'Fuente antigua' : estilo === 'estatua_guardian' ? 'Estatua del guardián' : 'Monolito ancestral'),
    estilo,
    radioInteraccion: (estilo === 'menhir_circulo' ? 5.8 : 4.2) * Math.max(0.85, tam * 0.85)
  };
  g.userData.activarBendicion = () => { pulso = 1.0; };

  g.userData.animar = (t, dt) => {
    const step = clamp(dt || 0.016, 0.001, 0.08);
    if (pulso > 0) pulso = Math.max(0, pulso - step * 0.85);
    matRuna.emissiveIntensity = 1.65 + 0.5 * Math.sin(t * 2.4) + pulso * 3.8;
    if (cristalTop) {
      cristalTop.rotation.y = t * (1.2 + pulso * 3.5);
      if (estilo === 'obelisco_runico') {
        cristalTop.position.y = (1.0 + 5.4 + 1.65) * tam + Math.sin(t * 2.1) * 0.22 * tam;
      }
    }
    if (luzM) {
      const iL = 13 + 3 * Math.sin(t * 2.5) + pulso * 22;
      luzM.userData.intensidadBase = iL;
      if (luzM.visible) luzM.intensity = iL;
    }
    if (ptsAgua && aguaMeta) {
      if (aguaMeta.uTiempoF) aguaMeta.uTiempoF.value = t;
      const arr = ptsAgua.geometry.attributes.position.array;
      const { metaG, yTop, yAguaTop, yAgua } = aguaMeta;
      for (let i = 0; i < metaG.length; i++) {
        const m = metaG[i];
        const u = (m.fase + t * m.vel) % 1;
        const y0 = m.esCorona ? yTop : (yAgua + 0.03 * tam);
        const gAcc = (m.esCorona ? 2.5 : 2.2) * tam;
        const rH = m.spd * u;
        arr[i * 3] = m.cx + Math.cos(m.a) * rH;
        arr[i * 3 + 1] = Math.max(m.esCorona ? yAguaTop : yAgua, y0 + m.vY * u - 0.5 * gAcc * u * u);
        arr[i * 3 + 2] = m.cz + Math.sin(m.a) * rH;
      }
      ptsAgua.geometry.attributes.position.needsUpdate = true;
    }
  };
  g.userData.animar(0, 0.016);

  return g;
}

// ---------------------------------------------------------------------------
// 14. MOLINOS DE VIENTO MEDIEVALES Y NORIAS DE AGUA ANIMADAS PBR
// ---------------------------------------------------------------------------
export function crearMolinoReal(el, ctx) {
  const p = el.props || {};
  const g = new THREE.Group();
  const rnd = crearRnd(((p.semilla || 1) * 4111 + 53) | 0);
  const estilo = p.estilo || 'viento';
  const alto = clamp(p.alto || 12.5, 4.5, 22);
  const radioAspas = clamp(p.radioAspas || 5.6, 2.0, 9.5);
  const velocidad = clamp(p.velocidad == null ? 1.0 : p.velocidad, 0.05, 3.0);
  const piedraId = p.piedraPolyHaven || 'medieval_blocks_05';

  const matPiedra = crearMaterialPolyHaven(piedraId, { roughness: 0.90, normalScale: 1.35, fallbackCategoria: 'roca' });
  const matPiedraOsc = crearMaterialPolyHaven(piedraId, { roughness: 0.94, normalScale: 1.4, color: new THREE.Color('#a8a39a'), fallbackCategoria: 'roca' });
  const matMadera = crearMaterialPolyHaven('dark_wood', { roughness: 0.86, normalScale: 1.2, fallbackCategoria: 'madera' });
  const matMaderaClara = crearMaterialPolyHaven('dark_wood', { roughness: 0.84, normalScale: 1.1, color: new THREE.Color('#b68c5e'), fallbackCategoria: 'madera' });
  const matHierro = new THREE.MeshStandardMaterial({ color: '#333840', metalness: 0.78, roughness: 0.46 });

  if (estilo === 'viento') {
    // Torre troncocónica de piedra medieval + techo cónico de madera + 4 aspas enteladas giratorias
    const rBase = clamp(alto * 0.27, 2.1, 4.4);
    const rTop = rBase * 0.66;
    const hTorre = alto * 0.76;

    // Cimiento profundo para terrenos con ladera
    const cim = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rBase * 1.08, rBase * 1.18, 2.4, 12), 2.4), matPiedraOsc);
    cim.position.y = -0.8; cim.receiveShadow = true; g.add(cim);

    // Torre principal
    const torre = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rTop, rBase, hTorre, 12), 2.5), matPiedra);
    torre.position.y = hTorre * 0.5;
    torre.castShadow = true; torre.receiveShadow = true;
    g.add(torre);

    // Puerta medieval con dintel de piedra en el lado +Z
    const marcoP = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(1.75, 2.45, 0.72), 1.4), matPiedraOsc);
    marcoP.position.set(0, 1.22, rBase * 0.86);
    marcoP.castShadow = true; g.add(marcoP);
    const hojaP = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(1.28, 2.12, 0.16), 1.0), matMadera);
    hojaP.position.set(0, 1.08, rBase * 0.86 + 0.34);
    g.add(hojaP);

    // Ventanas con postigos de madera en dos alturas
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5 + Math.PI * 0.25;
      const yV = hTorre * (k % 2 === 0 ? 0.44 : 0.68);
      const rV = rBase + (rTop - rBase) * (yV / hTorre);
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.05, 0.25), matMadera);
      vent.position.set(Math.sin(a) * (rV - 0.04), yV, Math.cos(a) * (rV - 0.04));
      vent.rotation.y = a;
      g.add(vent);
    }

    // Galería / cornisa de madera con canes y vigas bajo el alero
    const galeria = new THREE.Mesh(prepararGeoDetalle(new THREE.CylinderGeometry(rTop * 1.16, rTop * 1.08, 0.45, 16), 1.8), matMadera);
    galeria.position.y = hTorre + 0.16; galeria.castShadow = true; galeria.receiveShadow = true; g.add(galeria);

    // Tejado cónico medieval PBR con pizarra/teja de Poly Haven, UVs cónicos en metros, alero volado, cabrios, buhardilla y veleta
    const tejadoId = p.tejadoPolyHaven || 'roof_slates_02';
    const matTecho = crearMaterialPolyHaven(tejadoId, {
      roughness: 0.84, normalScale: 1.5, fallbackCategoria: 'tejado'
    });
    const hCono = alto * 0.30;
    const rAlero = rTop * 1.32;
    const yBaseTecho = hTorre + 0.32;

    const uvCono = (geo, rBaseC, hC, escalaU) => {
      const pos = geo.attributes.position;
      const uv = new Float32Array(pos.count * 2);
      const col = new Float32Array(pos.count * 3);
      const perim = Math.PI * 2 * rBaseC;
      const hip = Math.hypot(rBaseC, hC);
      const sc = Math.max(0.8, escalaU || 1.8);
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
        const ang = Math.atan2(px, pz);
        const u = ((ang / (Math.PI * 2)) + 0.5) * (perim / sc);
        const v = ((py + hC * 0.5) / hC) * (hip / sc);
        uv[i * 2] = u; uv[i * 2 + 1] = v;
        const osc = 0.80 + 0.22 * clamp((py + hC * 0.5) / hC, 0, 1);
        col[i * 3] = osc; col[i * 3 + 1] = osc * 0.99; col[i * 3 + 2] = osc * 0.97;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uv), 2));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return geo;
    };

    // Faldón inferior acampanado del alero (perfil medieval ligeramente curvado)
    const hFaldon = hCono * 0.32;
    const geoFaldon = uvCono(new THREE.CylinderGeometry(rAlero * 0.78, rAlero, hFaldon, 16, 1, false), rAlero, hFaldon, 1.75);
    const faldon = new THREE.Mesh(geoFaldon, matTecho);
    faldon.position.y = yBaseTecho + hFaldon * 0.5;
    faldon.castShadow = true; faldon.receiveShadow = true;
    g.add(faldon);

    // Cono superior principal con hiladas de pizarra/teja PBR
    const hConoSup = hCono * 0.78;
    const geoCono = uvCono(new THREE.ConeGeometry(rAlero * 0.80, hConoSup, 16, 3), rAlero * 0.80, hConoSup, 1.75);
    const techo = new THREE.Mesh(geoCono, matTecho);
    techo.position.y = yBaseTecho + hFaldon + hConoSup * 0.5 - 0.06;
    techo.castShadow = true; techo.receiveShadow = true;
    g.add(techo);

    // Aro de remate de madera y 12 cabrios/ménsulas bajo el alero
    const aroAlero = new THREE.Mesh(new THREE.TorusGeometry(rAlero * 0.97, 0.11, 6, 16), matMadera);
    aroAlero.rotation.x = Math.PI * 0.5;
    aroAlero.position.y = yBaseTecho + 0.04;
    g.add(aroAlero);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const cabrio = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, rTop * 0.42), matMadera);
      cabrio.position.set(Math.sin(a) * (rTop * 1.12), yBaseTecho - 0.05, Math.cos(a) * (rTop * 1.12));
      cabrio.rotation.set(0.32, a, 0);
      g.add(cabrio);
    }

    // Remate metálico de cumbrera + aguja y veleta medieval en la cúspide
    const yPunta = yBaseTecho + hFaldon + hConoSup - 0.06;
    const capMetal = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.55, 8), matHierro);
    capMetal.position.y = yPunta - 0.12;
    g.add(capMetal);
    const mastil = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 1.25, 6), matHierro);
    mastil.position.y = yPunta + 0.62;
    g.add(mastil);
    const veleta = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.20, 0.04), matHierro);
    veleta.position.set(0.18, yPunta + 0.96, 0);
    g.add(veleta);

    // Eje horizontal de roble sobresaliendo hacia +Z + rotor con 4 aspas de celosía y tela cruda
    const yEje = hTorre + 0.58;
    const zEje = rTop * 1.28;
    const eje = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, rTop * 1.45, 10), matMadera);
    eje.rotation.x = Math.PI * 0.5;
    eje.position.set(0, yEje, rTop * 0.68);
    eje.castShadow = true; g.add(eje);

    const pivAspas = new THREE.Group();
    pivAspas.position.set(0, yEje, zEje);
    const buje = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.52, 10), matHierro);
    buje.rotation.x = Math.PI * 0.5;
    pivAspas.add(buje);

    const matLona = new THREE.MeshStandardMaterial({
      color: '#ece2cc', roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide
    });
    const rA = Math.min(radioAspas, yEje - 0.85);
    for (let i = 0; i < 4; i++) {
      const aspa = new THREE.Group();
      aspa.rotation.z = i * Math.PI * 0.5;
      // Larguero maestro
      const palo = new THREE.Mesh(new THREE.BoxGeometry(0.20, rA, 0.16), matMaderaClara);
      palo.position.set(0, rA * 0.5, 0);
      palo.castShadow = true;
      aspa.add(palo);
      // Bastidor de tela ligeramente ladeado (ángulo aerodinámico)
      const telaGrp = new THREE.Group();
      telaGrp.rotation.y = 0.16;
      const wTela = clamp(rA * 0.24, 0.72, 1.45);
      const lTela = rA * 0.76;
      const tela = new THREE.Mesh(new THREE.PlaneGeometry(wTela, lTela), matLona);
      tela.position.set(wTela * 0.52, rA * 0.58, 0.04);
      tela.castShadow = true;
      telaGrp.add(tela);
      // Travesaños de celosía de madera
      for (let t = 0; t < 5; t++) {
        const yT = rA * (0.24 + t * 0.17);
        const trav = new THREE.Mesh(new THREE.BoxGeometry(wTela * 1.05, 0.08, 0.08), matMaderaClara);
        trav.position.set(wTela * 0.52, yT, 0.02);
        telaGrp.add(trav);
      }
      aspa.add(telaGrp);
      pivAspas.add(aspa);
    }
    g.add(pivAspas);

    g.userData.animar = (t) => {
      pivAspas.rotation.z = -t * 0.72 * velocidad;
    };
    g.userData.animar(0);
  } else {
    // 'noria': Molino hidráulico de ribera con caseta de piedra/madera, tejado a dos aguas PBR, rueda de paletas y gotas
    const rRueda = clamp(radioAspas * 0.52, 1.8, 4.4);
    const wCaseta = rRueda * 1.55;
    const hCaseta = Math.max(3.8, rRueda * 1.55);
    const dCaseta = rRueda * 1.35;
    const xCasa = -wCaseta * 0.45;

    // Cimiento de piedra anclado al talud del río
    const cim = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(wCaseta * 1.06, 2.2, dCaseta * 1.06), 2.0), matPiedraOsc);
    cim.position.set(xCasa, -1.0, 0); cim.receiveShadow = true; g.add(cim);

    // Caseta del molino junto al cauce
    const cuerpo = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(wCaseta, hCaseta, dCaseta), 2.0), matPiedra);
    cuerpo.position.set(xCasa, hCaseta * 0.5, 0);
    cuerpo.castShadow = true; cuerpo.receiveShadow = true;
    g.add(cuerpo);

    // Puerta y ventanuco de madera en la caseta
    const puertaC = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(1.05, 2.0, 0.16), 1.0), matMadera);
    puertaC.position.set(xCasa, 1.02, dCaseta * 0.5 + 0.05);
    g.add(puertaC);

    // Tejado a dos aguas PBR (teja de barro o pizarra Poly Haven) con hastiales triangulares, cumbrera, aleros y chimenea
    const tejadoId = p.tejadoPolyHaven || 'clay_roof_tiles_02';
    const matTecho = crearMaterialPolyHaven(tejadoId, {
      roughness: 0.85, normalScale: 1.5, fallbackCategoria: 'tejado'
    });
    const hTej = rRueda * 0.78;
    const voladoX = 0.52;
    const voladoZ = 0.48;
    const medioW = wCaseta * 0.5 + voladoX;
    const largoFaldon = Math.hypot(medioW, hTej);
    const angTej = Math.atan2(hTej, medioW);
    const largoZ = dCaseta + voladoZ * 2;

    // Dos faldones inclinados con textura PBR en metros reales
    for (const sgn of [-1, 1]) {
      const geoF = prepararGeoDetalle(new THREE.BoxGeometry(largoFaldon, 0.24, largoZ), 1.7, 0.96);
      const fal = new THREE.Mesh(geoF, matTecho);
      fal.position.set(xCasa + sgn * (medioW * 0.5 - 0.06), hCaseta + hTej * 0.5, 0);
      fal.rotation.z = -sgn * angTej;
      fal.castShadow = true; fal.receiveShadow = true;
      g.add(fal);
      // Tablón de alero / fascia lateral de madera
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, largoZ + 0.06), matMadera);
      fascia.position.set(xCasa + sgn * (medioW + 0.02), hCaseta - 0.02, 0);
      g.add(fascia);
    }

    // Hastiales triangulares de piedra cerrando los testeros delantero (+Z) y trasero (-Z)
    const formaTri = new THREE.Shape();
    formaTri.moveTo(-wCaseta * 0.5, 0);
    formaTri.lineTo(wCaseta * 0.5, 0);
    formaTri.lineTo(0, hTej);
    formaTri.closePath();
    const geoHastial = prepararGeoDetalle(new THREE.ExtrudeGeometry(formaTri, { depth: dCaseta * 0.99, bevelEnabled: false }), 2.0, 0.92);
    geoHastial.translate(0, 0, -dCaseta * 0.495);
    const hastial = new THREE.Mesh(geoHastial, matPiedra);
    hastial.position.set(xCasa, hCaseta - 0.02, 0);
    hastial.castShadow = true; hastial.receiveShadow = true;
    g.add(hastial);

    // Viga cumbrera de roble + correas sobresaliendo en los testeros
    const cumbrera = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(0.32, 0.34, largoZ + 0.16), 1.2), matMadera);
    cumbrera.position.set(xCasa, hCaseta + hTej + 0.05, 0);
    cumbrera.castShadow = true;
    g.add(cumbrera);
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        const tablaH = new THREE.Mesh(new THREE.BoxGeometry(largoFaldon + 0.12, 0.24, 0.14), matMadera);
        tablaH.position.set(xCasa + sx * (medioW * 0.5 - 0.06), hCaseta + hTej * 0.5 - 0.04, sz * (largoZ * 0.5 - 0.04));
        tablaH.rotation.z = -sx * angTej;
        g.add(tablaH);
      }
    }

    // Chimenea rústica de piedra asomando por la vertiente opuesta a la noria
    const chim = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(0.75, 1.75, 0.75), 1.2), matPiedraOsc);
    chim.position.set(xCasa - wCaseta * 0.22, hCaseta + hTej * 0.78, -dCaseta * 0.22);
    chim.castShadow = true;
    g.add(chim);
    const remChim = new THREE.Mesh(prepararGeoDetalle(new THREE.BoxGeometry(0.92, 0.18, 0.92), 1.0), matPiedraOsc);
    remChim.position.set(xCasa - wCaseta * 0.22, hCaseta + hTej * 0.78 + 0.92, -dCaseta * 0.22);
    g.add(remChim);

    // Bastidor exterior y eje que sujeta la noria sobre el agua (+X)
    const xRueda = wCaseta * 0.28 + 0.55;
    const yRueda = rRueda * 0.72;
    const anchoRueda = clamp(rRueda * 0.42, 0.85, 1.75);
    const eje = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, anchoRueda + 1.4, 10), matHierro);
    eje.rotation.z = Math.PI * 0.5;
    eje.position.set(xRueda - 0.35, yRueda, 0);
    g.add(eje);

    // Pilote de soporte exterior
    const pilote = new THREE.Mesh(new THREE.BoxGeometry(0.32, yRueda + 2.2, 0.32), matMadera);
    pilote.position.set(xRueda + anchoRueda * 0.5 + 0.28, (yRueda - 1.6) * 0.5 + 0.5, 0);
    pilote.castShadow = true; g.add(pilote);

    // Rueda hidráulica con doble aro, radios y 12 paletas de roble
    const pivRueda = new THREE.Group();
    pivRueda.position.set(xRueda, yRueda, 0);
    for (const sx of [-anchoRueda * 0.46, anchoRueda * 0.46]) {
      const aro = new THREE.Mesh(new THREE.TorusGeometry(rRueda * 0.86, 0.13, 8, 24), matMadera);
      aro.rotation.y = Math.PI * 0.5;
      aro.position.x = sx;
      aro.castShadow = true;
      pivRueda.add(aro);
      const aroInt = new THREE.Mesh(new THREE.TorusGeometry(rRueda * 0.52, 0.08, 6, 18), matHierro);
      aroInt.rotation.y = Math.PI * 0.5;
      aroInt.position.x = sx;
      pivRueda.add(aroInt);
    }
    for (let i = 0; i < 6; i++) {
      const radio = new THREE.Mesh(new THREE.BoxGeometry(anchoRueda * 0.96, rRueda * 1.72, 0.15), matMaderaClara);
      radio.rotation.x = (i / 6) * Math.PI;
      radio.castShadow = true;
      pivRueda.add(radio);
    }
    const nPalas = 12;
    for (let i = 0; i < nPalas; i++) {
      const a = (i / nPalas) * Math.PI * 2;
      const pala = new THREE.Mesh(new THREE.BoxGeometry(anchoRueda * 1.05, 0.10, rRueda * 0.36), matMaderaClara);
      pala.position.set(0, Math.sin(a) * rRueda * 0.90, Math.cos(a) * rRueda * 0.90);
      pala.rotation.x = -a + 0.28;
      pala.castShadow = true;
      pivRueda.add(pala);
    }
    g.add(pivRueda);

    // Gotas y espuma cayendo de las palas ascendentes de la noria
    const nGotas = 48;
    const posG = new Float32Array(nGotas * 3);
    const metaG = [];
    for (let i = 0; i < nGotas; i++) {
      metaG.push({ fase: rnd(), xOff: (rnd() - 0.5) * anchoRueda, aStart: 0.25 + rnd() * 1.45, vel: 0.75 + rnd() * 0.55 });
    }
    const geoG = new THREE.BufferGeometry();
    geoG.setAttribute('position', new THREE.BufferAttribute(posG, 3));
    const matG = new THREE.PointsMaterial({
      color: '#d9f4ff', size: 0.24, map: texturaGotaSalpicadura(),
      transparent: true, opacity: 0.82, depthWrite: false
    });
    const ptsG = new THREE.Points(geoG, matG);
    g.add(ptsG);

    g.userData.animar = (t) => {
      pivRueda.rotation.x = t * 0.85 * velocidad;
      const arr = geoG.attributes.position.array;
      for (let i = 0; i < nGotas; i++) {
        const m = metaG[i];
        const u = (m.fase + t * m.vel * velocidad) % 1;
        const y0 = yRueda + Math.sin(m.aStart) * rRueda * 0.88;
        const z0 = Math.cos(m.aStart) * rRueda * 0.88;
        arr[i * 3] = xRueda + m.xOff;
        arr[i * 3 + 1] = y0 - u * u * (rRueda * 1.35);
        arr[i * 3 + 2] = z0 - u * 0.35;
      }
      geoG.attributes.position.needsUpdate = true;
    };
    g.userData.animar(0);
  }

  return g;
}







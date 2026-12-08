// Cactus, biznagas, agaves y matorral seco sobre la arena y los suelos secos del desierto, alrededor de la cámara.
// Son tarjetas (dos planos cruzados) con las piezas de assets/desierto/cactus-atlas.webp (recortadas de una hoja de
// sprites con fondo magenta, ver assets/desierto/LEEME.md). Lo usa js/pradera.js, que lo enciende y lo apaga con ella.
//   · Capa «bajo»: biznagas, agaves, matas de cactus, matorral seco y brotes, cada ~2,6 m hasta ~70 m.
//   · Capa «cactus»: saguaros, órganos, nopaleras y chollas sueltos, cada ~11 m hasta ~260 m.
// Dónde crece: en la arena (dunas, playas, orillas) siempre, poco y disperso; con bioma desierto, además en tierra,
// grava, hierba seca y arenisca. Nunca en caminos, pueblos, lagos, agua, pendientes fuertes ni donde se pintó
// «Sin vegetación». Se reparte en teselas que se calculan una vez y se guardan, como la hierba.
import * as THREE from 'three';

const E = window.Escenario;
const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r;

const ARENA = 5;
const SUELOS_SECOS = { 2: 0.7, 3: 1, 5: 1, 9: 0.8, 18: 0.6 }; // hierba seca, tierra, arena, grava, arenisca
const CAPAS = {
  bajo: { tesela: 16, paso: 2.6, radio: { baja: 45, media: 70, alta: 100 }, viento: 1 },
  cactus: { tesela: 48, paso: 11, radio: { baja: 160, media: 260, alta: 380 }, viento: 0 }
};

function hash(ix, iz, k) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(k + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

let atlasPromesa = null;
function cargarAtlas() {
  if (!atlasPromesa) atlasPromesa = fetch(rutaMundos('assets/desierto/cactus-atlas.json')).then(r => r.json());
  return atlasPromesa;
}

// Dos planos cruzados de 1 × 1 con la base en y = 0. Las normales apuntan sobre todo hacia arriba para que la
// tarjeta se ilumine como un volumen (las sombras ya vienen pintadas en la foto).
function geometriaCruz() {
  const pos = [], nor = [], uv = [], idx = [];
  for (let p = 0; p < 2; p++) {
    const a = p * Math.PI / 2, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5, nx = -Math.sin(a), nz = Math.cos(a);
    const b = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const s = u * 2 - 1;
      pos.push(cx * s, v, cz * s);
      const n = new THREE.Vector3(nx * 0.45, 0.85, nz * 0.45).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(u, v);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function crearMaterial(tex, uTiempo, viento, fade) {
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTiempo = uTiempo;
    sh.uniforms.uFade = fade;
    sh.vertexShader = 'attribute vec4 aRect;\nuniform float uTiempo;\nvarying float vDistCam;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = aRect.xy + uv * aRect.zw;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 oI = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float fI = oI.x * 0.31 + oI.z * 0.17;
        transformed.x += sin(uTiempo * 1.7 + fI) * 0.05 * ${viento.toFixed(2)} * transformed.y * transformed.y;
        transformed.z += cos(uTiempo * 1.3 + fI) * 0.04 * ${viento.toFixed(2)} * transformed.y * transformed.y;`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vDistCam = -mvPosition.z;');
    // Las caras de atrás no se oscurecen; al final del radio, las tarjetas se deshacen con un tramado
    sh.fragmentShader = 'uniform vec2 uFade;\nvarying float vDistCam;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        float fD = clamp((vDistCam - uFade.x) / max(1.0, uFade.y - uFade.x), 0.0, 1.0);
        if (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) < fD) discard;`);
  };
  mat.customProgramCacheKey = () => 'matorralDesierto' + viento;
  return mat;
}

export class MatorralDesierto {
  // opts: { calidad, libre(x, z) → bool (caminos, pueblos, lagos) }
  constructor(opts) {
    this.o = opts;
    this.grupo = new THREE.Group(); this.grupo.name = 'matorral-desierto';
    this.uTiempo = { value: 0 };
    this.cache = { bajo: new Map(), cactus: new Map() };
    this.mallas = null;
    this.centro = null;
    this.listo = false;
    cargarAtlas().then(meta => this._preparar(meta)).catch(e => console.warn('Sin atlas de cactus:', e));
  }
  _preparar(meta) {
    const tex = new THREE.TextureLoader().load(rutaMundos('assets/desierto/cactus-atlas.webp'));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.piezas = { bajo: meta.piezas.filter(p => p.capa === 'bajo'), seco: meta.piezas.filter(p => p.capa === 'seco'), cactus: meta.piezas.filter(p => p.capa === 'cactus') };
    this.mallas = {};
    for (const [nombre, c] of Object.entries(CAPAS)) {
      const radio = c.radio[this.o.calidad] || c.radio.media;
      const cap = Math.ceil(Math.PI * (radio + c.tesela * 1.5) ** 2 / (c.paso * c.paso) * 0.6);
      const geo = geometriaCruz();
      geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const fade = { value: new THREE.Vector2(radio * 0.82, radio) };
      const m = new THREE.InstancedMesh(geo, crearMaterial(tex, this.uTiempo, c.viento, fade), cap);
      m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.grupo.add(m);
      this.mallas[nombre] = { malla: m, radio, c };
    }
    this.listo = true;
    this.centro = null;
  }

  usar(esc) { this.esc = esc; this.invalidar(); }
  invalidar() { this.cache.bajo.clear(); this.cache.cactus.clear(); this.centro = null; this._hay = undefined; }

  // ¿Hay algún suelo donde pueda crecer? (si no, ni se calcula nada)
  _hayDesierto() {
    if (this._hay !== undefined) return this._hay;
    const t = this.esc.terreno;
    if (t.bioma === 'desierto') return (this._hay = true);
    const m = t.materiales;
    let hay = false;
    if (m) for (let k = 0; k < m.length; k += 7) if (m[k] === ARENA) { hay = true; break; }
    // suelos automáticos: muestreo grueso
    if (!hay) {
      const r = t.res, rg = E.rangoCache(this.esc);
      for (let j = 0; j < r && !hay; j += 16) for (let i = 0; i < r; i += 16) if (E.materialEn(this.esc, i, j, rg) === ARENA) { hay = true; break; }
    }
    return (this._hay = hay);
  }

  // Qué crece en (x, z): null o { f (0–1, densidad), dunas (true en arena fuera del desierto) }
  _sitio(x, z) {
    const esc = this.esc, t = esc.terreno;
    if (!E.dentro(esc, x, z)) return null;
    const g = E.aRejilla(esc, x, z), i = Math.round(g.gi), j = Math.round(g.gj), k = j * t.res + i;
    if (t.vegetacion && t.vegetacion[k] === E.VEG_NADA) return null;
    const suelo = E.materialEn(esc, i, j, E.rangoCache(esc));
    const desierto = t.bioma === 'desierto';
    let f = desierto ? SUELOS_SECOS[suelo] : (suelo === ARENA ? 0.45 : 0);
    if (!f) return null;
    if (E.pendienteIdx(esc, i, j) > 0.6) return null;
    const agua = t.agua && t.agua.activa ? t.agua.nivel : -Infinity;
    if (E.alturaEn(esc, x, z) < agua + 0.6) return null;
    return { f, arena: suelo === ARENA };
  }

  _tesela(capa, tx, tz) {
    const cache = this.cache[capa], clave = tx + ',' + tz;
    let t = cache.get(clave);
    if (t) return t;
    if (performance.now() > this._limite) { this._pendiente = true; return null; }
    const c = CAPAS[capa], n = Math.ceil(c.tesela / c.paso), p = c.tesela / n;
    const m = [], rect = [];
    const q = new THREE.Quaternion(), qi = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), m4 = new THREE.Matrix4(), eje = new THREE.Vector3(0, 1, 0);
    const N = this._N;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const ix = tx * n + a, iz = tz * n + b, sal = capa === 'cactus' ? 50 : 0;
      const r1 = hash(ix, iz, 1 + sal), r2 = hash(ix, iz, 2 + sal), r3 = hash(ix, iz, 3 + sal), r4 = hash(ix, iz, 4 + sal);
      const x = (ix + r1) * p, z = (iz + hash(ix, iz, 5 + sal)) * p;
      const sitio = this._sitio(x, z);
      if (!sitio) continue;
      // manchas: zonas con matorral y claros de arena desnuda (de ~60 m), y corros pequeños
      const mancha = N.fbm(x / 60 + 3, z / 60 - 8, 3) * 0.5 + 0.5, corro = N.ruido(x / 9 - 4, z / 9 + 2) * 0.5 + 0.5;
      let d = sitio.f * (capa === 'cactus' ? 0.55 : 0.5) * Math.max(0, mancha * 1.5 - 0.25) * (0.5 + corro);
      if (sitio.arena) d *= capa === 'cactus' ? 0.35 : 0.7;   // en las dunas, menos matas y casi ningún cactus grande
      if (r2 > d) continue;
      if (!this.o.libre(x, z)) continue;
      // pieza: en la arena más matorral seco y brotes; en tierra, más biznagas y agaves
      let lista;
      if (capa === 'cactus') lista = this.piezas.cactus;
      else lista = r3 < (sitio.arena ? 0.55 : 0.3) ? this.piezas.seco : this.piezas.bajo;
      const pz = lista[Math.floor(r4 * lista.length) % lista.length];
      const tam = (0.75 + hash(ix, iz, 6 + sal) * 0.5) * (capa === 'cactus' ? 1 : 0.9 + mancha * 0.3);
      const alto = pz.alto * tam, ancho = pz.ancho * tam;
      const y = E.alturaEn(this.esc, x, z) - (capa === 'cactus' ? 0.12 : 0.04);
      // giro al azar y una inclinación pequeña (los cactus grandes, rectos)
      q.setFromAxisAngle(eje, r3 * Math.PI * 2);
      if (capa === 'bajo') { const ang = r1 * 6.28, gI = 0.08 * r2; qi.setFromAxisAngle(v.set(Math.cos(ang), 0, Math.sin(ang)), gI); q.premultiply(qi); }
      m4.compose(v.set(x, y, z), q, s.set(ancho, alto, ancho));
      for (const e of m4.elements) m.push(e);
      rect.push(...pz.uv);
    }
    t = { m: new Float32Array(m), rect: new Float32Array(rect), n: rect.length / 4 };
    cache.set(clave, t);
    if (cache.size > 1200) cache.delete(cache.keys().next().value);
    return t;
  }

  _juntar(cx, cz) {
    const sem = (this.esc.terreno.gen && this.esc.terreno.gen.semilla) || 1;
    if (!this._N || this._N.sem !== sem) { this._N = E.crearRuido(sem * 11 + 377); this._N.sem = sem; this.cache.bajo.clear(); this.cache.cactus.clear(); }
    this._limite = performance.now() + 3;
    this._pendiente = false;
    const mitad = this.esc.terreno.tam / 2;
    for (const [capa, { malla, radio, c }] of Object.entries(this.mallas)) {
      const T = c.tesela, tMax = Math.ceil(radio / T) + 1, tcx = Math.floor(cx / T), tcz = Math.floor(cz / T);
      const orden = [];
      for (let a = -tMax; a <= tMax; a++) for (let b = -tMax; b <= tMax; b++) orden.push([a, b, a * a + b * b]);
      orden.sort((p, q) => p[2] - q[2]);
      const rect = malla.geometry.attributes.aRect;
      let cuenta = 0;
      for (const [a, b] of orden) {
        const tx = tcx + a, tz = tcz + b, x0 = tx * T, z0 = tz * T;
        if (x0 > mitad || z0 > mitad || x0 + T < -mitad || z0 + T < -mitad) continue;
        const dx = Math.max(x0 - cx, 0, cx - x0 - T), dz = Math.max(z0 - cz, 0, cz - z0 - T);
        if (Math.hypot(dx, dz) > radio) continue;
        const t = this._tesela(capa, tx, tz);
        if (!t || !t.n) continue;
        const nn = Math.min(t.n, malla.instanceMatrix.count - cuenta);
        if (nn <= 0) break;
        malla.instanceMatrix.array.set(nn === t.n ? t.m : t.m.subarray(0, nn * 16), cuenta * 16);
        rect.array.set(nn === t.n ? t.rect : t.rect.subarray(0, nn * 4), cuenta * 4);
        cuenta += nn;
      }
      malla.count = cuenta;
      for (const [at, k] of [[malla.instanceMatrix, 16], [rect, 4]]) { at.clearUpdateRanges(); if (cuenta) at.addUpdateRange(0, cuenta * k); at.needsUpdate = cuenta > 0; }
    }
  }

  actualizar(camara, dt) {
    this.uTiempo.value += dt;
    if (!this.listo || !this.esc) return;
    if (!this._hayDesierto()) { for (const k in this.mallas) this.mallas[k].malla.count = 0; return; }
    const cx = camara.position.x, cz = camara.position.z;
    if (!this.centro || this._pendiente || Math.hypot(cx - this.centro.x, cz - this.centro.z) > 4) {
      this.centro = { x: cx, z: cz };
      this._juntar(cx, cz);
    }
  }

  resumen() { return this.mallas ? Object.fromEntries(Object.entries(this.mallas).map(([k, v]) => [k, v.malla.count])) : {}; }
}

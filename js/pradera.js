// Hierba, trigo, flores, hierba alta y bambú alrededor de la cámara, con los atlas de js/pradera-atlas.js.
// Qué crece en cada sitio lo decide Escenario.vegetacionEn (pintado a mano o automático sobre suelos de hierba).
// El suelo se reparte en teselas de 16 m; cada tesela se calcula una vez (cerca: matas cada ~0,9 m con la
// geometría de 3 planos; lejos: matas grandes cada ~2,2 m con la de 2 planos) y se guarda. Al moverse la cámara
// solo se juntan las teselas que tocan. Los bordes se funden con la distancia en el propio shader.
import * as THREE from 'three';
import { MatorralDesierto } from './matorral-desierto.js';

const E = window.Escenario;
const L = window.PraderaAtlasLib;
const TIPOS = ['hierba', 'trigo', 'flores', 'hierbaAlta', 'bambu', 'juncos'];
const TESELA = 16;
// Cuánto se inclina cada tipo (1 = lo normal)
const INCLINACION = { hierba: 1, flores: 0.8, hierbaAlta: 1.25, trigo: 0.3, bambu: 0.25, juncos: 0.42 };

// Radios (m): cerca = matas detalladas, lejos = fin de la pradera
export const RADIOS_PRADERA = {
  baja: { cerca: 28, lejos: 90, paso: 1.05, pasoLejos: 2.80 },
  media: { cerca: 48, lejos: 148, paso: 0.86, pasoLejos: 2.40 },
  alta: { cerca: 68, lejos: 215, paso: 0.78, pasoLejos: 2.28 }
};
// Color según el suelo donde crece (hierba seca más amarilla, musgo más oscuro…)
const TINTE_SUELO = { 1: [1, 1, 1], 2: [1.18, 1.03, 0.6], 10: [0.78, 0.94, 0.74], 3: [1.05, 0.96, 0.78], 5: [1.12, 1.02, 0.72], 8: [0.86, 0.86, 0.7], 6: [1.05, 1.08, 1.1] };

function hash(ix, iz, k) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(k + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Pradera {
  // opts: { renderer, calidad, sombras }
  constructor(opts) {
    this.o = opts;
    this.r = RADIOS_PRADERA[opts.calidad] || RADIOS_PRADERA.media;
    this.sombras = opts.sombras != null ? !!opts.sombras : (opts.calidad !== 'baja');
    this.grupo = new THREE.Group(); this.grupo.name = 'pradera';
    this.u = { uTime: { value: 0 }, uHeroXZ: { value: new THREE.Vector2() } };
    this.cache = new Map();     // 'tx,tz,nivel' → { tipo: { m: Float32Array, c: Float32Array, col: Float32Array, n } }
    this.capas = null;
    this.centro = null;
    this.visible = true;
    // Cactus y matorral del desierto (sobre la arena y los suelos secos): se encienden y apagan con la pradera
    this.desierto = new MatorralDesierto({ calidad: opts.calidad, libre: (x, z) => !this._areas || this._libre(x, z) });
    this.grupo.add(this.desierto.grupo);
  }
  _crearCapas() {
    if (!L) { console.warn('Falta PraderaAtlasLib (js/pradera-atlas.js)'); return; }
    const r = this.r, rend = this.o.renderer;
    // Capacidad holgada para soportar grupos orgánicos de 2–3 matas unidas en corros tupidos y praderas floridas
    const capCerca = Math.ceil(Math.PI * (r.cerca + TESELA * 1.5) ** 2 / (r.paso * r.paso) * 1.88);
    const capLejos = Math.ceil(Math.PI * (r.lejos + TESELA * 1.5) ** 2 / (r.pasoLejos * r.pasoLejos));
    this.capas = {};
    for (const tipo of TIPOS) {
      const cerca = L.crearCapaPradera(THREE, tipo, capCerca, this.u, rend, { fadeStart: r.cerca - 9, fadeEnd: r.cerca, castShadow: this.sombras });
      const lejos = L.crearCapaPradera(THREE, tipo, capLejos, this.u, rend, { esLejana: true, castShadow: false, texCompartida: cerca.userData.atlasTex, fadeInStart: r.cerca - 9, fadeInEnd: r.cerca - 1, fadeStart: r.lejos - 30, fadeEnd: r.lejos });
      for (const m of [cerca, lejos]) { m.visible = true; m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.grupo.add(m); }
      this.capas[tipo] = { cerca, lejos };
    }
  }
  setSombras(v) {
    this.sombras = !!v;
    if (!this.capas) return;
    for (const tipo of TIPOS) {
      const c = this.capas[tipo] && this.capas[tipo].cerca;
      if (c) c.castShadow = this.sombras;
    }
  }

  // Escenario y escena (para la altura, los caminos y las áreas que no llevan hierba)
  usar(esc, escena) { this.esc = esc; this.escena = escena; this.invalidar(); this.desierto.usar(esc); }
  // Vuelve a calcular todo, o solo las teselas de una región de la rejilla del terreno
  invalidar(reg) {
    this.desierto.invalidar();
    if (!reg || !this.esc) { this.cache.clear(); this.centro = null; return; }
    const p = E.paso(this.esc), m = this.esc.terreno.tam / 2;
    const x0 = Math.floor((-m + reg.i0 * p) / TESELA) - 1, x1 = Math.floor((-m + reg.i1 * p) / TESELA) + 1;
    const z0 = Math.floor((-m + reg.j0 * p) / TESELA) - 1, z1 = Math.floor((-m + reg.j1 * p) / TESELA) + 1;
    for (const k of Array.from(this.cache.keys())) { const [tx, tz] = k.split(',').map(Number); if (tx >= x0 && tx <= x1 && tz >= z0 && tz <= z1) this.cache.delete(k); }
    this.centro = null;
  }
  setVisible(v) { this.visible = v; this.grupo.visible = v; }

  // ¿Hay algo encima que impida la hierba? Caminos, plazas de pueblos y bocas/suelos de cuevas (los juncos toleran orillas de ríos y lagos).
  _libre(x, z, esJuncos, y) {
    if (this.escena) {
      for (const c of this.escena.muestrasCaminos()) {
        if (esJuncos && c.esRio) continue;
        if (c.cerca(x, z)) return false;
      }
    }
    for (const a of this._areas) {
      if (esJuncos && a.esLago) {
        if (Math.hypot(a.x - x, a.z - z) < a.r * 0.84) return false;
      } else if (Math.hypot(a.x - x, a.z - z) < a.r) {
        return false;
      }
    }
    if (this._cuevas && this._cuevas.length) {
      for (const cv of this._cuevas) {
        if (Math.hypot(x - cv.cx, z - cv.cz) > cv.rMax) continue;
        for (let i = 0; i < cv.pts.length; i++) {
          const s = cv.pts[i];
          if (Math.hypot(x - s.wx, z - s.wz) <= s.r && (y == null || y <= s.yTop)) {
            return false;
          }
        }
      }
    }
    return true;
  }

  _autoCfg() {
    const p = (this.esc && this.esc.terreno && this.esc.terreno.praderaAuto) || null;
    return {
      hierba: !p || p.hierba !== false,
      flores: !p || p.flores !== false,
      hierbaAlta: !p || p.hierbaAlta !== false,
      juncos: !p || p.juncos !== false,
      trigo: !!(p && p.trigo),
      bambu: !!(p && p.bambu)
    };
  }

  // Juncos y espadañas automáticos en orillas de ríos, lagos y márgenes someros de agua
  _orillaJuncos(x, z, y) {
    const esc = this.esc;
    if (!(esc.terreno.hierbaAuto > 0)) return null;
    if (!this._autoCfg().juncos) return null;
    const baseAuto = Math.min(1, 0.45 + esc.terreno.hierbaAuto * 0.65);
    const macizo = this._N ? this._N.ruido(x / 5.4 + 31.2, z / 5.4 - 19.7) * 0.5 + 0.5 : 0.65;
    let mejor = 0, enAgua = false;

    // 1) Orillas de ríos (riachuelos): racimos naturales a ambos lados, entrando ligeramente en la lámina somera
    if (this.escena && this.escena.muestrasCaminos) {
      for (const c of this.escena.muestrasCaminos()) {
        if (!c.esRio || !c.infoRio) continue;
        const info = c.infoRio(x, z);
        if (!info || info.borde > 2.7 || info.d < info.ancho * 0.28) continue;
        const dy = y - info.nivel;
        if (dy < -0.32 || dy > 0.85) continue;
        // Densidad máxima justo junto a la línea de agua (dy ~ -0.10..+0.35) y en la franja de orilla
        const wAlt = dy < 0 ? Math.max(0, 1 + dy / 0.32) : Math.max(0, 1 - dy / 0.85);
        const wBorde = info.borde < 0 ? Math.max(0.25, (info.d - info.ancho * 0.28) / Math.max(0.4, info.ancho * 0.22)) : Math.max(0, 1 - info.borde / 2.7);
        const w = wAlt * wBorde * (0.35 + macizo * 0.95) * baseAuto;
        if (w > mejor) { mejor = w; enAgua = dy < 0.03; }
      }
    }

    // 2) Orillas de lagos colocados como elemento
    for (const l of this._lagos) {
      const dist = Math.hypot(x - l.x, z - l.z);
      if (dist < l.r * 0.72 || dist > l.r * 1.18) continue;
      const dy = y - l.nivel;
      if (dy < -0.30 || dy > 0.65) continue;
      const wRad = dist < l.r ? (dist - l.r * 0.72) / (l.r * 0.28) : 1 - (dist - l.r) / (l.r * 0.18);
      const wAlt = dy < 0 ? Math.max(0, 1 + dy / 0.30) : Math.max(0, 1 - dy / 0.65);
      const w = wRad * wAlt * (0.28 + macizo * 0.95) * baseAuto;
      if (w > mejor) { mejor = w; enAgua = dy < 0.03; }
    }

    // 3) Humedales y ensenadas en el borde del agua global (solo en parches orgánicos para no tapar todas las playas)
    const ag = esc.terreno.agua;
    const bio = esc.terreno.bioma;
    if (ag && ag.activa && bio !== 'desierto' && bio !== 'volcanico' && bio !== 'nieve') {
      const dy = y - ag.nivel;
      if (dy >= -0.24 && dy <= 0.48) {
        const humedal = this._N ? this._N.fbm(x / 24 - 5.3, z / 24 + 13.7, 2) : 0;
        if (humedal > 0.06) {
          const wAlt = dy < 0 ? Math.max(0, 1 + dy / 0.24) : Math.max(0, 1 - dy / 0.48);
          const w = wAlt * Math.min(1, (humedal - 0.06) * 2.4) * (0.3 + macizo * 0.85) * baseAuto;
          if (w > mejor) { mejor = w; enAgua = dy < 0.03; }
        }
      }
    }

    return mejor > 0.16 ? { tipo: 'juncos', d: Math.min(1, mejor), suelo: 8, enAgua } : null;
  }

  // Bosque (con su sotobosque) en (x, z): { el, t (0 centro … 1 borde), dentro (0–1, para la sombra) }
  _bosqueEn(x, z) {
    for (const b of this._bosques) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < b.r * 1.08) return { el: b.el, t: d / b.r, dentro: Math.max(0, Math.min(1, (1.0 - d / b.r) / 0.25)) };
    }
    return null;
  }
  // Qué crece bajo los árboles según el sotobosque del bosque
  _sotobosque(bq, veg, x, z, ix, iz) {
    const p = bq.el.props, modo = p.sotobosque || 'natural', dens = p.densidadSoto == null ? 0.6 : p.densidadSoto;
    if (modo === 'prado') return veg;
    // Bosque de cactus: nada de hierba verde debajo (crece el matorral del desierto, js/matorral-desierto.js)
    if (p.especie === 'cactus' && modo === 'natural') return veg;
    if (modo === 'nada') return bq.t > 0.95 ? veg : null;
    const agua = (this.esc.terreno.agua && this.esc.terreno.agua.activa) ? this.esc.terreno.agua.nivel : -Infinity;
    if (!veg && E.alturaEn(this.esc, x, z) < agua + 0.4) return null;
    const suelo = veg ? veg.suelo : 1;
    if (bq.t > 1) return veg; // fuera, pero cerca: el prado sigue
    if (modo === 'natural') {
      const auto = this._autoCfg();
      if (!(this.esc.terreno.hierbaAuto > 0) || (!auto.hierba && !auto.flores && !auto.hierbaAlta)) return null;
      // orla de hierba alta y flores silvestres en el borde; dentro, hierba de sombra con claros floridos
      if (bq.t > 0.74) {
        const rf = hash(ix, iz, 9);
        let tBorde = auto.hierba ? 'hierba' : (auto.flores ? 'flores' : 'hierbaAlta');
        if (auto.flores && rf < 0.24) tBorde = 'flores';
        else if (auto.hierbaAlta && rf < 0.62) tBorde = 'hierbaAlta';
        return { tipo: tBorde, d: Math.min(1, dens * 1.24), suelo };
      }
      const tInt = (auto.flores && (!auto.hierba || hash(ix, iz, 9) < 0.14))
        ? 'flores'
        : (auto.hierba ? 'hierba' : 'hierbaAlta');
      return { tipo: tInt, d: dens * (0.58 + 0.42 * bq.t), suelo };
    }
    return { tipo: modo, d: dens, suelo };
  }
  // Distancia (m) al borde del camino más cercano (o mucho si no hay ninguno cerca)
  _bordeCamino(x, z) {
    if (!this.escena || !this.escena.muestrasCaminos) return 99;
    let d = 99;
    for (const c of this.escena.muestrasCaminos()) if (!c.esRio && c.borde) d = Math.min(d, c.borde(x, z));
    return d;
  }
  // 0–1: cerca de lagos y del nivel del mar/río, la hierba crece más
  _humedad(x, z, y) {
    let h = 0;
    for (const l of this._lagos) { const d = Math.hypot(x - l.x, z - l.z) / l.r; if (d < 1.6) h = Math.max(h, Math.min(1, (1.6 - d) / 0.6)); }
    const agua = (this.esc.terreno.agua && this.esc.terreno.agua.activa) ? this.esc.terreno.agua.nivel : null;
    if (agua != null && y - agua < 3) h = Math.max(h, 1 - Math.max(0, y - agua) / 3);
    return h;
  }

  _tesela(tx, tz, lejos) {
    const clave = tx + ',' + tz + ',' + (lejos ? 1 : 0);
    let t = this.cache.get(clave);
    if (t) return t;
    // Presupuesto por fotograma: lo que no da tiempo se calcula en los siguientes (primero lo más cercano)
    if (performance.now() > this._limite) { this._pendiente = true; return null; }
    const esc = this.esc, pasoC = lejos ? this.r.pasoLejos : this.r.paso;
    const n = Math.ceil(TESELA / pasoC), pasoR = TESELA / n;
    const listas = {};
    const q = new THREE.Quaternion(), qi = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), m4 = new THREE.Matrix4(), eje = new THREE.Vector3(0, 1, 0);
    const vegArr = esc.terreno.vegetacion, resT = esc.terreno.res;

    const anadirMata = (tipoMata, px, py, pz, tamM, altoM, rotY, hx, hz, celda, colR, colG, colB, ix, iz, kSalt) => {
      const incl = INCLINACION[tipoMata] != null ? INCLINACION[tipoMata] : 1;
      const aAzar = hash(ix, iz, 13 + kSalt) * 6.2831;
      const gAzar = (4 + hash(ix, iz, 19 + kSalt) * 9) * Math.PI / 180;
      const lx = Math.cos(aAzar) * gAzar - hx * 0.16 + this._viento.x * 0.06;
      const lz = Math.sin(aAzar) * gAzar - hz * 0.16 + this._viento.z * 0.06;
      let g = Math.hypot(lx, lz) * incl;
      if (g > 0.26) g = 0.26;
      q.setFromAxisAngle(eje, rotY);
      if (g > 0.001) {
        const l = Math.hypot(lx, lz);
        qi.setFromAxisAngle(v.set(lz / l, 0, -lx / l), g);
        q.premultiply(qi);
      }
      m4.compose(v.set(px, py, pz), q, s.set(tamM, altoM, tamM));
      const l = listas[tipoMata] || (listas[tipoMata] = { m: [], c: [], col: [] });
      for (const e of m4.elements) l.m.push(e);
      l.c.push(celda & 1, celda < 2 ? 1 : 0);
      l.col.push(colR, colG, colB);
    };

    const auto = this._autoCfg();
    const N = this._N;

    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const ix = tx * n + a, iz = tz * n + b;
      const r1 = hash(ix, iz, lejos ? 7 : 1), r2 = hash(ix, iz, 2), r3 = hash(ix, iz, 3), r4 = hash(ix, iz, 4);
      // Desplazamiento orgánico con distorsión de dominio para romper cualquier patrón de cuadrícula
      const warpX = N ? N.ruido(ix * 0.41 + 17.3, iz * 0.41 - 9.7) : 0;
      const warpZ = N ? N.ruido(ix * 0.41 - 23.1, iz * 0.41 + 13.4) : 0;
      const x = (ix + 0.5 + (r1 - 0.5) * 1.56 + warpX * 0.64) * pasoR;
      const z = (iz + 0.5 + (hash(ix, iz, 5) - 0.5) * 1.56 + warpZ * 0.64) * pasoR;
      const yTerreno = E.alturaEn(esc, x, z);
      let veg = E.vegetacionEn(esc, x, z);
      // Si el usuario no borró a mano ni pintó otro tipo, comprobar orillas de ríos/lagos para juncos automáticos
      if (!veg || !veg.pintado) {
        let borrado = false;
        if (vegArr && E.dentro(esc, x, z)) {
          const g = E.aRejilla(esc, x, z);
          const gi = Math.max(0, Math.min(resT - 1, Math.round(g.gi)));
          const gj = Math.max(0, Math.min(resT - 1, Math.round(g.gj)));
          borrado = vegArr[gj * resT + gi] === E.VEG_NADA;
        }
        if (!borrado) {
          const junc = this._orillaJuncos(x, z, yTerreno);
          if (junc) veg = junc;
        }
      }
      // Bosques: el sotobosque manda sobre la hierba automática (lo pintado a mano y los juncos de ribera se respetan)
      let sombra = 0;
      const bq = (!veg || (!veg.pintado && veg.tipo !== 'juncos')) && this._bosqueEn(x, z);
      if (bq) {
        veg = this._sotobosque(bq, veg, x, z, ix, iz);
        sombra = bq.dentro;
      }
      if (!veg) continue;
      const esJuncos = veg.tipo === 'juncos';
      // Corros orgánicos multiescala: grupos tupidos alternados con claros naturales (sin alfombra uniforme en filas)
      const corro = N ? N.fbm(x / 6.2 + 11.3, z / 6.2 - 7.1, 2) * 0.5 + 0.5 : 0.5;
      const umbralCorro = esJuncos ? (0.58 + corro * 0.88) : (veg.pintado ? (0.42 + corro * 1.05) : (0.24 + corro * 1.24));
      if (r2 > veg.d * umbralCorro) continue;
      if (!this._libre(x, z, esJuncos, yTerreno)) continue;
      // Corros naturales de flores silvestres y mechones de hierba alta dentro de la pradera
      const zona = N ? N.fbm(x / 18, z / 18, 2) : 0;
      const manchaAlta = N ? N.ruido(x / 9.2 - 17.4, z / 9.2 + 23.1) * 0.5 + 0.5 : 0.4;
      const manchaFlor = N ? N.fbm(x / 8.6 + 29.3, z / 8.6 - 14.6, 2) * 0.5 + 0.5 : 0.3;
      const hum = this._humedad(x, z, yTerreno);
      let tipo = veg.tipo;
      if (!veg.pintado) {
        if (tipo === 'flores' && auto.hierba && r3 < 0.14) tipo = 'hierba';
        else if (tipo === 'hierba') {
          const probFlorMancha = (auto.flores && manchaFlor > 0.44) ? (0.40 + (manchaFlor - 0.44) * 0.68) : 0;
          if (probFlorMancha > 0 && r3 < probFlorMancha) tipo = 'flores';
          else if (auto.flores && hum > 0.20 && r3 < 0.28) tipo = 'flores';
          else if (auto.flores && r3 < 0.13) tipo = 'flores';
          else if (auto.hierbaAlta && (manchaAlta + hum * 0.35 > 0.72) && r3 > 0.74) tipo = 'hierbaAlta';
        } else if (tipo === 'trigo' && auto.hierba && r3 < 0.08) tipo = 'hierba';
      } else if (tipo === 'flores' && r3 < 0.10) {
        tipo = 'hierba';
      }
      const y = yTerreno - (esJuncos && veg.enAgua ? 0.07 : 0.03);
      // Tamaño por zonas (corros de hierba alta y claros de hierba corta) + variación orgánica por mata
      let tam = Math.max(0.46, 0.98 + zona * 0.58) * (0.76 + r4 * 0.46);
      if (esJuncos) {
        tam = (0.76 + r4 * 0.48) * (0.88 + Math.max(-0.2, zona) * 0.32);
      } else {
        const borde = this._bordeCamino(x, z);             // junto a los caminos, hierba corta y pisada
        if (borde < 4) tam *= 0.54 + 0.46 * Math.max(0, borde) / 4;
        tam *= 1 + hum * 0.32;                             // junto al agua, más lozana y alta
      }
      if (tipo === 'flores') tam *= r1 > 0.84 ? 1.48 : 0.86 + r4 * 0.54;
      if (tipo === 'hierbaAlta' && veg.tipo === 'hierba') tam *= 0.74 + r4 * 0.28;
      if (sombra > 0 && tipo === 'hierba') tam *= 1 + sombra * 0.16;
      const alto = tam * (esJuncos ? (0.86 + r2 * 0.34) : (0.80 + r2 * 0.44) * (tipo === 'trigo' ? 1 : 1 + zona * 0.14));
      const hx = E.alturaEn(esc, x + 0.8, z) - E.alturaEn(esc, x - 0.8, z), hz = E.alturaEn(esc, x, z + 0.8) - E.alturaEn(esc, x, z - 0.8);
      const celda = Math.floor(hash(ix, iz, 6) * 4);
      const ti = (tipo === 'hierba' || tipo === 'hierbaAlta')
        ? (TINTE_SUELO[veg.suelo] || TINTE_SUELO[1])
        : (esJuncos ? (veg.enAgua ? [0.88, 0.96, 0.90] : [0.98, 0.98, 0.88]) : [1, 1, 1]);
      const calidez = (tipo === 'hierba' || tipo === 'hierbaAlta') ? (zona * 0.11 + (r4 - 0.5) * 0.10 - hum * 0.07) : 0;
      const bri = (0.86 + r1 * 0.26) * (1 - sombra * 0.26) * (1 + zona * 0.06);
      const colR = ti[0] * bri * (1 + calidez * 0.85);
      const colG = ti[1] * bri * (1 + calidez * 0.15 + hum * 0.05);
      const colB = ti[2] * bri * (1 - calidez * 0.65 + sombra * 0.06);

      // 1) Mata principal del grupo
      anadirMata(tipo, x, y, z, tam, alto, hash(ix, iz, 23) * Math.PI * 2, hx, hz, celda, colR, colG, colB, ix, iz, 0);

      // 2) Agrupación orgánica en racimos irregulares (solo anillo cercano): 1–2 matas compañeras desordenadas alrededor
      if (!lejos && (tipo === 'hierba' || tipo === 'hierbaAlta' || tipo === 'flores') && (corro > 0.34 || tipo === 'flores')) {
        const nComp = ((corro > 0.64 && veg.d > 0.48) || (tipo === 'flores' && corro > 0.45)) ? 2 : 1;
        for (let k = 0; k < nComp; k++) {
          const aC = hash(ix, iz, 31 + k * 11) * Math.PI * 2;
          const dC = (0.20 + hash(ix, iz, 37 + k * 11) * 0.66) * Math.max(0.70, Math.min(1.30, tam));
          const cx = x + Math.cos(aC) * dC;
          const cz = z + Math.sin(aC) * dC;
          const cyT = E.alturaEn(esc, cx, cz);
          if (Math.abs(cyT - yTerreno) > 0.55) continue;
          if (!this._libre(cx, cz, false, cyT)) continue;
          const escC = 0.56 + hash(ix, iz, 43 + k * 11) * 0.46;
          const altoC = alto * escC * (0.78 + hash(ix, iz, 47 + k * 11) * 0.40);
          let tipoComp = tipo;
          if (!veg.pintado && tipo === 'hierba' && auto.flores && k === 0 && manchaFlor > 0.45 && hash(ix, iz, 61) < 0.34) tipoComp = 'flores';
          const briC = 0.88 + hash(ix, iz, 53 + k * 11) * 0.22;
          const cR = tipoComp === 'flores' ? bri * briC : colR * briC;
          const cG = tipoComp === 'flores' ? bri * briC : colG * briC;
          const cB = tipoComp === 'flores' ? bri * briC : colB * briC;
          anadirMata(
            tipoComp, cx, cyT - 0.03, cz,
            tam * escC, altoC,
            hash(ix, iz, 59 + k * 11) * Math.PI * 2,
            hx, hz, (celda + k + 1 + Math.floor(hash(ix, iz, 67 + k) * 3)) & 3,
            cR, cG, cB,
            ix, iz, k + 1
          );
        }
      }
    }
    t = {};
    for (const [tipo, l] of Object.entries(listas)) t[tipo] = { m: new Float32Array(l.m), c: new Float32Array(l.c), col: new Float32Array(l.col), n: l.c.length / 2 };
    this.cache.set(clave, t);
    if (this.cache.size > 1500) { const k = this.cache.keys().next().value; this.cache.delete(k); }
    return t;
  }

  _juntar(cx, cz) {
    if (!this.capas) this._crearCapas();
    if (!this.capas) return;
    // bosques con su sotobosque y lagos (humedad y juncos de orilla); si cambian, se rehace todo lo calculado
    this._bosques = this.esc.elementos.filter(e => e.tipo === 'bosque').map(e => ({ el: e, x: e.x, z: e.z, r: e.props.radio }));
    this._lagos = this.esc.elementos.filter(e => e.tipo === 'lago').map(e => ({
      x: e.x, z: e.z, r: e.props.radio,
      nivel: E.alturaEn(this.esc, e.x, e.z) + ((e.props && e.props.nivel) || 0) + 0.05
    }));
    this._cuevas = this.esc.elementos.filter(e => e.tipo === 'cueva').map(e => {
      const a = (e.rotY || 0) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
      const baseY = E.alturaEn(this.esc, e.x, e.z) + (e.y || 0);
      const esp = E.calcularEspinaCueva ? E.calcularEspinaCueva(e, { conEscala: true }) : null;
      const pts = [];
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      if (esp && esp.muestras.length) {
        for (let k = 0; k < esp.muestras.length; k += 2) {
          const m = esp.muestras[k];
          const wx = e.x + m.x * cs + m.z * sn;
          const wz = e.z - m.x * sn + m.z * cs;
          const r = m.halfW + 1.1;
          pts.push({ wx, wz, r, yTop: baseY + m.alto + 0.9 });
          if (wx - r < minX) minX = wx - r;
          if (wx + r > maxX) maxX = wx + r;
          if (wz - r < minZ) minZ = wz - r;
          if (wz + r > maxZ) maxZ = wz + r;
        }
      }
      const cx = isFinite(minX) ? (minX + maxX) * 0.5 : e.x;
      const cz = isFinite(minZ) ? (minZ + maxZ) * 0.5 : e.z;
      const rMax = isFinite(minX) ? Math.hypot(maxX - cx, maxZ - cz) + 2 : 12;
      return { cx, cz, rMax, pts, firma: [e.x, e.z, e.rotY || 0, pts.length, Math.round(rMax)].join() };
    });
    const pa = this._autoCfg();
    const firma = this._bosques.map(b => [b.x, b.z, b.r, b.el.props.sotobosque, b.el.props.densidadSoto].join()).join('|')
      + '#' + this._lagos.map(l => [l.x, l.z, l.r, l.nivel.toFixed(2)].join()).join('|')
      + '#' + this._cuevas.map(c => c.firma).join('|')
      + '#' + [this.esc.terreno.hierbaAuto || 0, pa.hierba, pa.flores, pa.hierbaAlta, pa.juncos, pa.trigo, pa.bambu].join(',');
    if (firma !== this._firma) { this._firma = firma; this.cache.clear(); }
    const sem = (this.esc.terreno.gen && this.esc.terreno.gen.semilla) || 1;
    if (!this._N || this._N.sem !== sem) { this._N = E.crearRuido(sem * 7 + 101); this._N.sem = sem; const a = this._N.ruido(3.3, 7.7) * Math.PI * 2; this._viento = { x: Math.cos(a), z: Math.sin(a) }; }
    this._areas = this.esc.elementos.filter(e => e.tipo === 'pueblo').map(e => ({ x: e.x, z: e.z, r: e.props.radio * 0.3 }))
      .concat(this._lagos.map(l => ({ x: l.x, z: l.z, r: l.r * 0.85, esLago: true })));
    const cuenta = {};
    for (const tipo of TIPOS) cuenta[tipo] = { cerca: 0, lejos: 0 };
    const r = this.r, tMax = Math.ceil(r.lejos / TESELA) + 1;
    const tcx = Math.floor(cx / TESELA), tcz = Math.floor(cz / TESELA);
    const m = this.esc.terreno.tam / 2;
    this._limite = performance.now() + 4;
    this._pendiente = false;
    const orden = [];
    for (let a = -tMax; a <= tMax; a++) for (let b = -tMax; b <= tMax; b++) orden.push([a, b, a * a + b * b]);
    orden.sort((p, q) => p[2] - q[2]);
    for (const [a, b] of orden) {
      const tx = tcx + a, tz = tcz + b;
      const x0 = tx * TESELA, z0 = tz * TESELA;
      if (x0 > m || z0 > m || x0 + TESELA < -m || z0 + TESELA < -m) continue;
      // distancia mínima y máxima de la tesela a la cámara
      const dx = Math.max(x0 - cx, 0, cx - x0 - TESELA), dz = Math.max(z0 - cz, 0, cz - z0 - TESELA);
      const dMin = Math.hypot(dx, dz);
      const dMax = Math.hypot(Math.max(Math.abs(x0 - cx), Math.abs(x0 + TESELA - cx)), Math.max(Math.abs(z0 - cz), Math.abs(z0 + TESELA - cz)));
      if (dMin > r.lejos) continue;
      const niveles = [];
      if (dMin < r.cerca) niveles.push(false);
      if (dMax > r.cerca - 9) niveles.push(true);
      for (const lejos of niveles) {
        const t = this._tesela(tx, tz, lejos);
        if (!t) continue;
        for (const [tipo, d] of Object.entries(t)) {
          const capa = this.capas[tipo][lejos ? 'lejos' : 'cerca'], k = lejos ? 'lejos' : 'cerca';
          const i0 = cuenta[tipo][k], libre = capa.instanceMatrix.count - i0;
          const nn = Math.min(d.n, libre);
          if (nn <= 0) continue;
          capa.instanceMatrix.array.set(nn === d.n ? d.m : d.m.subarray(0, nn * 16), i0 * 16);
          capa.instanceColor.array.set(nn === d.n ? d.col : d.col.subarray(0, nn * 3), i0 * 3);
          capa.geometry.attributes.aCell.array.set(nn === d.n ? d.c : d.c.subarray(0, nn * 2), i0 * 2);
          cuenta[tipo][k] += nn;
        }
      }
    }
    for (const tipo of TIPOS) for (const k of ['cerca', 'lejos']) {
      const capa = this.capas[tipo][k];
      const n = capa.count = cuenta[tipo][k];
      // solo se sube a la GPU la parte usada de cada búfer
      for (const [a, ancho] of [[capa.instanceMatrix, 16], [capa.instanceColor, 3], [capa.geometry.attributes.aCell, 2]]) {
        a.clearUpdateRanges(); if (n) a.addUpdateRange(0, n * ancho); a.needsUpdate = n > 0;
      }
    }
    this.cuenta = cuenta;
  }

  actualizar(camara, dt) {
    this.u.uTime.value += dt;
    if (!this.esc || !this.visible) return;
    const cx = camara.position.x, cz = camara.position.z;
    this.u.uHeroXZ.value.set(cx, cz);
    // Muy alta sobre el suelo, la hierba no se distingue: no se dibuja
    const alto = camara.position.y - E.sueloEn(this.esc, cx, cz);
    const lejos = alto > this.r.lejos * 0.9;
    this.grupo.visible = !lejos;
    if (lejos) return;
    if (!this.centro || this._pendiente || Math.hypot(cx - this.centro.x, cz - this.centro.z) > 4) {
      this.centro = { x: cx, z: cz };
      this._juntar(cx, cz);
    }
    this.desierto.actualizar(camara, dt);
  }

  resumen() {
    const r = {};
    for (const [t, c] of Object.entries(this.cuenta || {})) r[t] = c.cerca + '+' + c.lejos;
    return r;
  }
}

// SDK del Mundo: capa unificada de consultas físicas/espaciales, colisionadores y volúmenes Trigger.
// Diseñado como contrato reutilizable entre el Creador de Escenarios y cualquier juego futuro (RPG, Rally, Plataformas, FPS, RTS).
// Funciona con cualquier instancia de Escenario (window.Escenario) y opcionalmente sincroniza con Escena3D.

const DEG = Math.PI / 180;

// Propiedades físicas y acústicas por material del terreno (id 0..19) y superficies de camino
export const FISICA_MATERIAL = {
  1:  { clave: 'hierba',      nombre: 'Hierba',           grip: 0.78, rodadura: 0.22, sonido: 'hierba',  polvo: '#7a8a4e' },
  2:  { clave: 'hierba_seca', nombre: 'Hierba seca',      grip: 0.74, rodadura: 0.20, sonido: 'hierba',  polvo: '#a59a62' },
  3:  { clave: 'tierra',      nombre: 'Tierra',           grip: 0.72, rodadura: 0.24, sonido: 'tierra',  polvo: '#8f6f4c' },
  4:  { clave: 'roca',        nombre: 'Roca',             grip: 0.90, rodadura: 0.10, sonido: 'piedra',  polvo: '#8b8782' },
  5:  { clave: 'arena',       nombre: 'Arena',            grip: 0.56, rodadura: 0.36, sonido: 'arena',   polvo: '#d9c48d' },
  6:  { clave: 'nieve',       nombre: 'Nieve',            grip: 0.48, rodadura: 0.34, sonido: 'nieve',   polvo: '#eef4fa' },
  7:  { clave: 'asfalto',     nombre: 'Asfalto',          grip: 1.05, rodadura: 0.06, sonido: 'asfalto', polvo: '#6e7075' },
  8:  { clave: 'barro',       nombre: 'Barro',            grip: 0.42, rodadura: 0.44, sonido: 'barro',   polvo: '#5a4431' },
  9:  { clave: 'grava',       nombre: 'Grava',            grip: 0.68, rodadura: 0.22, sonido: 'grava',   polvo: '#aba296' },
  10: { clave: 'musgo',       nombre: 'Musgo',            grip: 0.72, rodadura: 0.26, sonido: 'hierba',  polvo: '#526e3a' },
  11: { clave: 'ceniza',      nombre: 'Ceniza',           grip: 0.60, rodadura: 0.30, sonido: 'arena',   polvo: '#4c4744' },
  12: { clave: 'hielo',       nombre: 'Hielo',            grip: 0.24, rodadura: 0.05, sonido: 'nieve',   polvo: '#d8eef9' },
  13: { clave: 'baldosa',     nombre: 'Baldosa / piedra', grip: 0.96, rodadura: 0.08, sonido: 'piedra',  polvo: '#b8aa95' },
  14: { clave: 'granito',     nombre: 'Granito',          grip: 0.92, rodadura: 0.09, sonido: 'piedra',  polvo: '#8f8b86' },
  15: { clave: 'caliza',      nombre: 'Caliza',           grip: 0.90, rodadura: 0.09, sonido: 'piedra',  polvo: '#a8a6a0' },
  16: { clave: 'roca_musgo',  nombre: 'Roca con musgo',   grip: 0.78, rodadura: 0.14, sonido: 'piedra',  polvo: '#6e7357' },
  17: { clave: 'estratos',    nombre: 'Roca en estratos', grip: 0.88, rodadura: 0.10, sonido: 'piedra',  polvo: '#9a8a76' },
  18: { clave: 'arenisca',    nombre: 'Arenisca',         grip: 0.86, rodadura: 0.12, sonido: 'piedra',  polvo: '#b48a5e' },
  19: { clave: 'pizarra',     nombre: 'Pizarra',          grip: 0.90, rodadura: 0.09, sonido: 'piedra',  polvo: '#5c5b60' }
};

export const FISICA_CAMINO = {
  asfalto:   FISICA_MATERIAL[7],
  grava:     FISICA_MATERIAL[9],
  tierra:    FISICA_MATERIAL[3],
  arena:     FISICA_MATERIAL[5],
  nieve:     FISICA_MATERIAL[6],
  barro:     FISICA_MATERIAL[8],
  adoquin:   FISICA_MATERIAL[13],
  piedra:    FISICA_MATERIAL[13],
  hielo:     FISICA_MATERIAL[12],
  madera:    { clave: 'madera', nombre: 'Madera', grip: 0.88, rodadura: 0.10, sonido: 'madera', polvo: '#9e7d57' },
  agua:      { clave: 'agua',   nombre: 'Agua',   grip: 0.40, rodadura: 0.55, sonido: 'agua',   polvo: '#cfe8f5' }
};

const CELDA_HASH = 24;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// Proyecta un punto del mundo (x, z) al espacio local de una caja orientada alrededor de Y
function aLocalXZ(x, z, cx, cz, cos, sin) {
  const dx = x - cx, dz = z - cz;
  return { lx: dx * cos - dz * sin, lz: dx * sin + dz * cos };
}
function aMundoXZ(lx, lz, cos, sin) {
  return { x: lx * cos + lz * sin, z: -lx * sin + lz * cos };
}

// Curva compartida del Arco Natural de Roca (idéntica a js/accidentes-geo.js, sin dependencia de Three.js)
function perfilArcoRoca(vano, alto, espesor, lx) {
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

// Curva compartida del Puente Colgante / Viaducto (idéntica a js/accidentes-geo.js, sin Three.js)
function flechaEfectivaPuente(estilo, largo, flecha) {
  const L = clamp(largo || 22, 6, 120);
  if (estilo === 'piedra_enana') {
    return -clamp(Math.abs(flecha == null ? 1.2 : flecha), 0.1, Math.min(3.2, L * 0.12)) * 0.55;
  }
  return clamp(flecha == null ? 1.8 : Math.abs(flecha), 0.15, Math.min(6.5, L * 0.22));
}
function perfilPuenteColgante(largo, flechaEff, lz) {
  const L = Math.max(4, largo || 22);
  const halfL = L * 0.5;
  if (Math.abs(lz) > halfL + 1.8) return null;
  const u = clamp((lz + halfL) / L, 0, 1);
  const y = -4 * flechaEff * u * (1 - u);
  return { y, u };
}

function profAbismoEnCueva(cv, sDist) {
  if (!cv || !cv.abismos || !cv.abismos.length) return 0;
  const smooth = (t) => {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  };
  for (let i = 0; i < cv.abismos.length; i++) {
    const ab = cv.abismos[i];
    const ini = ab.dIni + 0.25;
    const fin = ab.dFin - 0.25;
    if (sDist <= ini || sDist >= fin) continue;
    const rampa = Math.min(1.85, (fin - ini) * 0.22);
    const f = Math.min(smooth((sDist - ini) / Math.max(0.4, rampa)), smooth((fin - sDist) / Math.max(0.4, rampa)));
    if (f > 0.005) return f * ab.profAbismo;
  }
  return 0;
}

export class MundoSDK {
  /**
   * @param {object} esc - Escenario deserializado de window.Escenario
   * @param {object} [opts] - { escena3D, core }
   */
  constructor(esc, opts) {
    opts = opts || {};
    this.E = opts.core || (typeof window !== 'undefined' ? window.Escenario : null);
    this.esc = esc;
    this.escena3D = opts.escena3D || null;
    this.colisionadores = [];
    this.cuevas = [];
    this.triggers = [];
    this.puertas = new Map();
    this._celdas = new Map();
    this._estadoTriggers = new Map(); // entidadId -> Set<triggerId>
    this._disparadosUnaVez = new Set();
    this._oyentes = new Set();
    this._pueblosRegistrados = 0;
    this._firmaPueblos = '';
    if (esc) this.reconstruir();
  }

  usar(esc, escena3D) {
    this.esc = esc;
    if (escena3D !== undefined) this.escena3D = escena3D;
    this._estadoTriggers.clear();
    this._disparadosUnaVez.clear();
    this.reconstruir();
    return this;
  }

  // Suscripción a eventos de trigger: fn({ fase: 'enter'|'stay'|'exit', entidadId, trigger, pos })
  alEvento(fn) {
    this._oyentes.add(fn);
    return () => this._oyentes.delete(fn);
  }

  reiniciarTriggers(entidadId) {
    if (entidadId) this._estadoTriggers.delete(entidadId);
    else {
      this._estadoTriggers.clear();
      this._disparadosUnaVez.clear();
    }
  }

  // -------------------------------------------------------------------------
  // 1. Índice espacial unificado de colisionadores y volúmenes Trigger
  // -------------------------------------------------------------------------
  reconstruir() {
    this.colisionadores = [];
    this.cuevas = [];
    this.triggers = [];
    this.puertas.clear();
    this._celdas.clear();
    this._pueblosRegistrados = 0;
    this._firmaPueblos = '';
    const esc = this.esc, E = this.E;
    if (!esc || !E) return;

    // A) Sólidos precalculados por plantillas (p. ej. plataformas)
    if (esc.juego && Array.isArray(esc.juego.solidos)) {
      for (let i = 0; i < esc.juego.solidos.length; i++) {
        const s = esc.juego.solidos[i];
        if (!s || s.tipo === 'terreno') continue;
        const ang = (s.rotY || 0) * DEG;
        if (s.radio > 0) {
          this._agregarColisionador({
            id: 'sol_' + i, origen: 'juego', forma: 'cilindro',
            x: s.x, z: s.z, yMin: s.yMin ?? s.base ?? -10, yMax: s.yMax ?? s.top ?? 2,
            radio: s.radio, transitable: true, superficie: s.superficie || 'piedra'
          });
        } else if (s.ancho > 0 && s.fondo > 0) {
          this._agregarColisionador({
            id: 'sol_' + i, origen: 'juego', forma: 'obb',
            x: s.x, z: s.z, yMin: s.yMin ?? s.base ?? -10, yMax: s.yMax ?? s.top ?? 2,
            hx: s.ancho / 2, hz: s.fondo / 2,
            cos: Math.cos(ang), sin: Math.sin(ang), rotY: ang,
            transitable: true, superficie: s.superficie || 'piedra'
          });
        }
      }
    }

    // B) Elementos del escenario → colisionadores y triggers
    for (const el of esc.elementos || []) {
      const p = el.props || {};
      const s = el.escala || 1;
      const baseY = E.alturaEn(esc, el.x, el.z) + (el.y || 0);
      const ang = (el.rotY || 0) * DEG;
      const cos = Math.cos(ang), sin = Math.sin(ang);

      switch (el.tipo) {
        case 'caja':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 4) * s,
            hx: (p.ancho || 4) * s * 0.5, hz: (p.fondo || 4) * s * 0.5,
            cos, sin, rotY: ang, transitable: true, superficie: 'madera'
          });
          break;
        case 'plataforma':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.grosor || 1) * s,
            hx: (p.ancho || 8) * s * 0.5, hz: (p.fondo || 8) * s * 0.5,
            cos, sin, rotY: ang, transitable: true, superficie: p.estilo === 'madera' ? 'madera' : 'piedra'
          });
          break;
        case 'muro':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 0.3, yMax: baseY + (p.alto || 4) * s,
            hx: (p.largo || 20) * s * 0.5, hz: (p.grosor || 1.2) * s * 0.5,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          break;
        case 'casa_pueblo': {
          const cat = (this.E && this.E.CASAS_PUEBLO && this.E.CASAS_PUEBLO[p.modelo]) || null;
          const hlla = (Array.isArray(p.huella) && p.huella.length === 2) ? p.huella : (cat ? cat.huella : [8, 7.5]);
          const altoC = (cat ? cat.alto : 7.5) * s;
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 0.8, yMax: baseY + altoC,
            hx: hlla[0] * s * 0.48, hz: hlla[1] * s * 0.48,
            cos, sin, rotY: ang, transitable: false, superficie: 'piedra'
          });
          break;
        }
        case 'casa':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 0.5, yMax: baseY + (p.alto || 4) * s,
            hx: (p.ancho || 6) * s * 0.5, hz: (p.fondo || 6) * s * 0.5,
            cos, sin, rotY: ang, transitable: p.tejado !== 'dos_aguas', superficie: 'piedra'
          });
          break;
        case 'rampa':
        case 'escalera':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'rampa',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 3) * s,
            hx: (p.ancho || 8) * s * 0.5, hz: (p.largo || 12) * s * 0.5,
            alto: (p.alto || 3) * s,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          break;
        case 'cilindro':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 6) * s,
            radio: (p.radio || 2) * s, transitable: true, superficie: 'piedra'
          });
          break;
        case 'esfera':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.radio || 3) * 2 * s,
            radio: (p.radio || 3) * s, transitable: false, superficie: 'piedra'
          });
          break;
        case 'arbol': {
          const alto = (p.alto || 12) * s;
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + alto * 0.65,
            radio: clamp(alto * 0.045, 0.35, 1.4), transitable: false, superficie: 'madera'
          });
          break;
        }
        case 'roca':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY - 0.5, yMax: baseY + (p.tam || 3) * 0.85 * s,
            radio: (p.tam || 3) * 0.72 * s, transitable: true, superficie: 'piedra'
          });
          break;
        case 'puerta_monumental': {
          const ancho = clamp(p.ancho || 6.5, 2.4, 24) * s;
          const alto = clamp(p.alto || 7.8, 2.6, 26) * s;
          const grosor = clamp(p.grosor || 2.2, 0.8, 8.0) * s;
          const halfW = ancho * 0.5;
          const anchoPilar = clamp((p.ancho || 6.5) * 0.22, 0.85, 2.8) * s;
          const altoDintel = clamp((p.ancho || 6.5) * 0.24, 1.2, 3.2) * s;
          const hTotal = alto + altoDintel;

          // Jambas laterales sólidas permanentes
          for (const lado of [-1, 1]) {
            const locX = lado * (halfW + anchoPilar * 0.5);
            const wP = aMundoXZ(locX, 0, cos, sin);
            this._agregarColisionador({
              id: el.id + (lado < 0 ? '_jambaL' : '_jambaR'),
              tipo: 'puerta_marco', forma: 'obb',
              x: el.x + wP.x, z: el.z + wP.z,
              yMin: baseY - 0.8, yMax: baseY + hTotal,
              hx: anchoPilar * 0.54, hz: grosor * 0.56,
              cos, sin, rotY: ang, transitable: false, superficie: 'piedra'
            });
          }
          // Dintel superior sólido (permite pasar por debajo cuando la hoja está abierta)
          this._agregarColisionador({
            id: el.id + '_dintel', tipo: 'puerta_marco', forma: 'obb',
            x: el.x, z: el.z,
            yMin: baseY + alto, yMax: baseY + hTotal + 0.4,
            hx: halfW + anchoPilar, hz: grosor * 0.54,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          // Hojas o verja móviles: se desactivan al vuelo cuando la puerta supera ~52% de apertura
          const colHoja = {
            id: el.id + '_hoja', tipo: 'puerta_hoja', forma: 'obb',
            x: el.x, z: el.z,
            yMin: baseY - 0.3, yMax: baseY + alto,
            hx: halfW, hz: Math.max(0.35, grosor * 0.24),
            cos, sin, rotY: ang, transitable: false,
            superficie: p.estilo === 'madera' ? 'madera' : 'piedra',
            desactivado: !!p.abierta,
            esHojaPuerta: true,
            puertaId: el.id
          };
          this._agregarColisionador(colHoja);
          this.puertas.set(el.id, { colHoja, x: el.x, y: baseY, z: el.z });
          break;
        }
        case 'cueva': {
          const esp = E.calcularEspinaCueva
            ? E.calcularEspinaCueva(el, { conEscala: true })
            : null;
          let muestrasMundo = [];
          let longitudTotal = Math.max(6, p.fondo || 18) * s;
          let maxAlto = Math.max(2.5, p.alto || 4.8) * s;
          if (esp && esp.muestras && esp.muestras.length >= 2) {
            longitudTotal = esp.longitudTotal;
            maxAlto = 0;
            for (const m of esp.muestras) {
              const w = aMundoXZ(m.x, m.z, cos, sin);
              const tW = aMundoXZ(m.tx, m.tz, cos, sin);
              muestrasMundo.push({
                wx: el.x + w.x, wz: el.z + w.z,
                tx: tW.x, tz: tW.z,
                halfW: m.halfW, alto: m.alto, dist: m.dist,
                suelo: m.suelo || 'natural'
              });
              if (m.alto > maxAlto) maxAlto = m.alto;
            }
          } else {
            const halfW = Math.max(3, p.ancho || 6) * s * 0.48;
            const altoC = maxAlto;
            const p0 = aMundoXZ(0, 0.5 * s, cos, sin);
            const p1 = aMundoXZ(0, -longitudTotal, cos, sin);
            const tW = aMundoXZ(0, -1, cos, sin);
            muestrasMundo = [
              { wx: el.x + p0.x, wz: el.z + p0.z, tx: tW.x, tz: tW.z, halfW, alto: altoC, dist: 0, suelo: p.suelo || 'natural' },
              { wx: el.x + p1.x, wz: el.z + p1.z, tx: tW.x, tz: tW.z, halfW, alto: altoC, dist: longitudTotal, suelo: p.suelo || 'natural' }
            ];
          }
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const m of muestrasMundo) {
            if (m.wx - m.halfW < minX) minX = m.wx - m.halfW;
            if (m.wx + m.halfW > maxX) maxX = m.wx + m.halfW;
            if (m.wz - m.halfW < minZ) minZ = m.wz - m.halfW;
            if (m.wz + m.halfW > maxZ) maxZ = m.wz + m.halfW;
          }
          const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
          const rMax = Math.hypot(maxX - cx, maxZ - cz) + 3.0;
          const puentesCueva = (E.calcularPuentesCueva && esp) ? E.calcularPuentesCueva(el, esp) : [];
          const abismos = [];
          let profMaxAbismo = 0;
          for (let pi = 0; pi < puentesCueva.length; pi++) {
            const pb = puentesCueva[pi];
            abismos.push({ dIni: pb.dIni, dFin: pb.dFin, profAbismo: pb.profAbismo || 18 });
            if ((pb.profAbismo || 18) > profMaxAbismo) profMaxAbismo = pb.profAbismo || 18;
          }
          this.cuevas.push({
            id: el.id, x: el.x, y: baseY, z: el.z,
            tunel: !!p.tunel, longitudTotal, maxAlto,
            perfilBoveda: p.perfilBoveda || 'organica',
            cx, cz, rMax, muestras: muestrasMundo,
            abismos, profMaxAbismo
          });
          // Plataformas de techo de una sola vía (por si la cueva está en terreno llano y se camina por encima)
          let ultD = -999;
          for (let k = 0; k < muestrasMundo.length; k++) {
            const m = muestrasMundo[k];
            if (m.dist - ultD < Math.max(3.0, m.halfW * 0.65) && k !== muestrasMundo.length - 1) continue;
            ultD = m.dist;
            this._agregarColisionador({
              id: el.id + '_techo_' + k, tipo: 'cueva', forma: 'cilindro',
              x: m.wx, z: m.wz,
              yMin: baseY + m.alto - 0.15, yMax: baseY + m.alto + 1.1,
              radio: m.halfW + 1.1,
              transitable: true, plataformaUnaVia: true, superficie: 'piedra'
            });
          }
          // Columnas interiores de la cueva (colisionadores cilíndricos sincronizados con la geometría 3D)
          if (E.calcularColumnasCueva && esp) {
            const cols = E.calcularColumnasCueva(el, esp);
            for (let k = 0; k < cols.length; k++) {
              const colC = cols[k];
              const wC = aMundoXZ(colC.x, colC.z, cos, sin);
              this._agregarColisionador({
                id: el.id + '_col_' + k, tipo: 'cueva_columna', forma: 'cilindro',
                x: el.x + wC.x, z: el.z + wC.z,
                yMin: baseY - 0.2, yMax: baseY + colC.alto,
                radio: colC.radio * 1.04,
                transitable: false, superficie: 'piedra'
              });
            }
          }
          // Puentes y viaductos interiores sobre abismos de la cueva (tablero transitable + parapetos laterales)
          for (let pi = 0; pi < puentesCueva.length; pi++) {
            const pb = puentesCueva[pi];
            const wP = aMundoXZ(pb.cx, pb.cz, cos, sin);
            const angP = ang + pb.rotY;
            const cosP = Math.cos(angP), sinP = Math.sin(angP);
            const flechaP = flechaEfectivaPuente(pb.estilo, pb.largo, pb.flecha);
            const halfWP = pb.ancho * 0.5;
            const halfLP = pb.largo * 0.5;
            const yBaseP = baseY + 0.04;
            const yMinP = yBaseP - Math.max(0, flechaP) - 0.6;
            const yMaxP = yBaseP + Math.max(0, -flechaP) + 0.5;
            this._agregarColisionador({
              id: el.id + '_pb_' + pb.camIdx + '_deck', tipo: 'puente_colgante', forma: 'puente_colgante',
              x: el.x + wP.x, z: el.z + wP.z, baseY: yBaseP, largo: pb.largo, flecha: flechaP,
              yMin: yMinP, yMax: yMaxP,
              hx: halfWP + 0.14, hz: halfLP + 1.8,
              cos: cosP, sin: sinP, rotY: angP, transitable: true,
              superficie: pb.estilo === 'piedra_enana' ? 'piedra' : 'madera'
            });
            for (const lado of [-1, 1]) {
              const mB = aMundoXZ(lado * (halfWP + 0.26), 0, cosP, sinP);
              this._agregarColisionador({
                id: el.id + '_pb_' + pb.camIdx + '_bar_' + lado, tipo: 'puente_colgante', forma: 'obb',
                x: el.x + wP.x + mB.x, z: el.z + wP.z + mB.z,
                yMin: yMinP, yMax: yBaseP + Math.max(0, -flechaP) + 1.45,
                hx: 0.16, hz: halfLP + 0.4,
                cos: cosP, sin: sinP, rotY: angP, transitable: false,
                superficie: pb.estilo === 'piedra_enana' ? 'piedra' : 'madera'
              });
            }
          }
          break;
        }
        case 'arco_roca': {
          const vano = Math.max(6, p.vano || 16) * s;
          const alto = Math.max(3, p.alto || 10) * s;
          const grosor = Math.max(1.8, p.grosor || 4.5) * s;
          const espesor = Math.max(1.0, p.espesor || 2.6) * s;
          const halfSpan = Math.max(2.5, vano * 0.48);
          const halfOuter = Math.max(halfSpan + 1.8, vano * 0.68);
          const anchoPilar = Math.max(1.4, halfOuter - halfSpan);
          for (const lado of [-1, 1]) {
            const xP = lado * (halfSpan + anchoPilar * 0.5);
            const off = aMundoXZ(xP, 0, cos, sin);
            const pfP = perfilArcoRoca(vano, alto, espesor, xP);
            this._agregarColisionador({
              id: el.id + (lado < 0 ? '_pizq' : '_pder'), tipo: 'arco_roca', forma: 'obb',
              x: el.x + off.x, z: el.z + off.z,
              yMin: baseY - 2.0, yMax: baseY + (pfP ? pfP.yTop : alto * 0.6),
              hx: anchoPilar * 0.46, hz: grosor * 0.58,
              cos, sin, rotY: ang, transitable: false, superficie: 'piedra'
            });
          }
          this._agregarColisionador({
            id: el.id + '_lomo', tipo: 'arco_roca', forma: 'arco',
            x: el.x, z: el.z,
            yMin: baseY, yMax: baseY + alto + espesor,
            hx: halfOuter, hz: grosor * 0.52,
            vano, alto, espesor, baseY,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          break;
        }
        case 'trampolin':
          this._agregarColisionador({
            id: el.id, tipo: el.tipo, forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY, yMax: baseY + (p.alto || 0.6) * s,
            radio: (p.radio || 1.4) * s, transitable: true, impulso: p.impulso || 6, superficie: 'madera'
          });
          break;
        case 'antorcha': {
          const estA = p.estilo || 'pie';
          if (estA === 'brasero' || estA === 'pilar_moria') {
            const tamA = Math.max(0.5, p.tam || 1.15) * s;
            this._agregarColisionador({
              id: el.id, tipo: 'antorcha', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY - 0.2, yMax: baseY + (estA === 'pilar_moria' ? 2.15 : 1.35) * tamA,
              radio: (estA === 'pilar_moria' ? 0.64 : 0.56) * tamA,
              transitable: false, superficie: 'piedra'
            });
          }
          break;
        }
        case 'puente_colgante': {
          const estiloP = p.estilo || 'cuerda';
          const anchoP = clamp(p.ancho || 3.4, 1.8, 12) * s;
          const largoP = clamp(p.largo || 22, 6, 120) * s;
          const flechaP = flechaEfectivaPuente(estiloP, p.largo || 22, p.flecha) * s;
          const halfW = anchoP * 0.5;
          const halfL = largoP * 0.5;
          const yMinP = baseY - Math.max(0, flechaP) - 0.6;
          const yMaxP = baseY + Math.max(0, -flechaP) + 0.5;
          // Tablero curvo transitable (catenaria o arco)
          this._agregarColisionador({
            id: el.id + '_deck', tipo: 'puente_colgante', forma: 'puente_colgante',
            x: el.x, z: el.z, baseY, largo: largoP, flecha: flechaP,
            yMin: yMinP, yMax: yMaxP,
            hx: halfW + 0.12, hz: halfL + 1.7,
            cos, sin, rotY: ang, transitable: true,
            superficie: estiloP === 'piedra_enana' ? 'piedra' : 'madera'
          });
          // Barandillas / parapetos laterales para evitar caídas accidentales al cruzar
          for (const lado of [-1, 1]) {
            const lxB = lado * (halfW + 0.26);
            const mB = aMundoXZ(lxB, 0, cos, sin);
            this._agregarColisionador({
              id: el.id + '_bar_' + lado, tipo: 'puente_colgante', forma: 'obb',
              x: el.x + mB.x, z: el.z + mB.z,
              yMin: yMinP, yMax: baseY + Math.max(0, -flechaP) + 1.45,
              hx: 0.16, hz: halfL + 0.4,
              cos, sin, rotY: ang, transitable: false,
              superficie: estiloP === 'piedra_enana' ? 'piedra' : 'madera'
            });
          }
          break;
        }
        case 'hoguera': {
          const tamH = clamp(p.tam || 1.15, 0.5, 3.2) * s;
          const rH = (p.estilo === 'gran_pira' ? 1.25 : 0.96) * tamH;
          this._agregarColisionador({
            id: el.id, tipo: 'hoguera', forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY - 0.2, yMax: baseY + 1.15 * tamH,
            radio: rH, transitable: false, superficie: 'piedra'
          });
          break;
        }
        case 'cristal_magico': {
          const tamC = clamp(p.tam || 1.6, 0.4, 5.0) * s;
          this._agregarColisionador({
            id: el.id, tipo: 'cristal_magico', forma: 'cilindro',
            x: el.x, z: el.z, yMin: baseY - 0.2, yMax: baseY + 2.2 * tamC,
            radio: 0.72 * tamC, transitable: false, superficie: 'piedra'
          });
          break;
        }
        case 'fumarola_lava': {
          const estF = p.estilo || 'grieta_lava';
          const largoF = clamp(Number(p.largo) || 12, 4, 34) * s;
          const anchoF = clamp(Number(p.ancho) || 2.8, 1.2, 12) * s;
          if (estF === 'fumarola') {
            const rF = clamp(anchoF * 0.92, 1.3, 5.2);
            const hF = clamp(largoF * 0.36, 1.8, 7.5);
            this._agregarColisionador({
              id: el.id, tipo: 'fumarola_lava', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY - 0.5, yMax: baseY + hF,
              radio: rF * 0.85, transitable: false, superficie: 'roca'
            });
          } else if (estF === 'crater_lava') {
            // Anillo de rocas del cráter (8 cilindros alrededor para impedir caer sin querer, pero escalable)
            const rC = clamp(largoF * 0.45, 2.8, 15.5);
            const sB = clamp(rC * 0.32, 0.9, 3.8);
            for (let k = 0; k < 10; k++) {
              const a = (k / 10) * Math.PI * 2;
              const rx = el.x + Math.cos(a) * rC * 0.94, rz = el.z + Math.sin(a) * rC * 0.94;
              const yR = E.alturaEn(this.esc, rx, rz);
              this._agregarColisionador({
                id: el.id + '_b' + k, tipo: 'fumarola_lava', forma: 'cilindro',
                x: rx, z: rz, yMin: yR - 0.5, yMax: yR + sB * 1.15,
                radio: sB * 0.95, transitable: true, superficie: 'roca'
              });
            }
          }
          break;
        }
        case 'ruina': {
          const estR = p.estilo || 'arco_roto';
          const anchoR = clamp(Number(p.ancho) || 11, 5, 28) * s;
          const altoR = clamp(Number(p.alto) || 8.5, 3.5, 20) * s;
          const aMundoR = (lx, lz) => ({ x: el.x + lx * cos + lz * sin, z: el.z - lx * sin + lz * cos });
          if (estR === 'arco_roto') {
            const luzA = anchoR * 0.62;
            const pilW = clamp(anchoR * 0.19, 1.35, 3.6);
            const pilD = clamp(pilW * 1.15, 1.5, 4.2);
            for (const lado of [-1, 1]) {
              const wP = aMundoR(lado * (luzA * 0.5 + pilW * 0.5), 0);
              this._agregarColisionador({
                id: el.id + '_p' + (lado < 0 ? 'i' : 'd'), tipo: 'ruina', forma: 'obb',
                x: wP.x, z: wP.z, yMin: baseY - 1.2, yMax: baseY + altoR * 0.65,
                hx: pilW * 0.6, hz: pilD * 0.6, cos, sin, rotY: ang, transitable: false, superficie: 'piedra'
              });
            }
          } else if (estR === 'torre_vigia') {
            const R = clamp(anchoR * 0.36, 2.4, 7.5);
            const gr = clamp(R * 0.28, 0.85, 1.9);
            const lados = 8;
            const anchoSeg = 2 * R * Math.tan(Math.PI / lados) + gr * 0.35;
            const perfilH = [0.92, 0.98, 0.84, 0.56, 0.46, 0.62, 0.78, 0.94];
            // Dejar el paño 0 (+Z) abierto en la parte inferior para que el jugador entre a la torre
            for (let i = 1; i < lados; i++) {
              const aSeg = (i / lados) * Math.PI * 2;
              const wS = aMundoR(Math.sin(aSeg) * R, Math.cos(aSeg) * R);
              const rotTot = ang + aSeg;
              this._agregarColisionador({
                id: el.id + '_m' + i, tipo: 'ruina', forma: 'obb',
                x: wS.x, z: wS.z, yMin: baseY - 1.0, yMax: baseY + altoR * perfilH[i],
                hx: anchoSeg * 0.5, hz: gr * 0.52,
                cos: Math.cos(rotTot), sin: Math.sin(rotTot), rotY: rotTot, transitable: false, superficie: 'piedra'
              });
            }
          } else if (estR === 'muralla') {
            const gr = clamp(anchoR * 0.12, 1.35, 3.0);
            const nTr = 7, wTr = anchoR / nTr;
            const alts = [0.95, 0.88, 0.52, 0.16, 0.44, 0.82, 0.92];
            for (let i = 0; i < nTr; i++) {
              if (alts[i] <= 0.22) continue; // brecha central transitable
              const lx = -anchoR * 0.5 + (i + 0.5) * wTr;
              const wS = aMundoR(lx, 0);
              const yT = E.alturaEn(this.esc, wS.x, wS.z);
              this._agregarColisionador({
                id: el.id + '_w' + i, tipo: 'ruina', forma: 'obb',
                x: wS.x, z: wS.z, yMin: yT - 1.2, yMax: yT + altoR * alts[i],
                hx: wTr * 0.52, hz: gr * 0.55, cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
              });
            }
          } else {
            // templo_ruinas: podio transitable + columnas sólidas
            const dT = anchoR * 0.74;
            this._agregarColisionador({
              id: el.id + '_podio', tipo: 'ruina', forma: 'obb',
              x: el.x, z: el.z, yMin: baseY - 1.0, yMax: baseY + 1.38 * s,
              hx: anchoR * 0.52, hz: dT * 0.52, cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
            });
            const rCol = clamp(anchoR * 0.055, 0.42, 0.95);
            const cols = [
              [-0.38, -0.34, 1.0], [-0.13, -0.34, 1.0], [0.13, -0.34, 0.56],
              [0.38, -0.34, 0.34], [-0.38, 0.34, 0.82], [0.38, 0.34, 0.45]
            ];
            for (let i = 0; i < cols.length; i++) {
              const wC = aMundoR(cols[i][0] * anchoR, cols[i][1] * dT);
              this._agregarColisionador({
                id: el.id + '_c' + i, tipo: 'ruina', forma: 'cilindro',
                x: wC.x, z: wC.z, yMin: baseY + 1.0 * s, yMax: baseY + (1.6 + Math.max(3.2, altoR - 2.1) * cols[i][2]),
                radio: rCol * 1.1, transitable: false, superficie: 'piedra'
              });
            }
          }
          break;
        }
        case 'portal_magico': {
          const anchoP = clamp(p.ancho || 3.6, 2.4, 8.0) * s;
          const altoP = clamp(p.alto || 5.4, 3.6, 11.0) * s;
          const gr = clamp(anchoP * 0.24, 0.85 * s, 1.85 * s);
          const xPilar = anchoP * 0.5 + gr * 0.52;
          const aMundoP = (lx, lz) => ({ x: el.x + lx * cos + lz * sin, z: el.z - lx * sin + lz * cos });
          // Plataforma escalonada transitable
          this._agregarColisionador({
            id: el.id + '_base', tipo: 'portal_magico', forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 1.0, yMax: baseY + 0.62 * s,
            hx: (anchoP + gr * 2.55) * 0.5, hz: gr * 1.22,
            cos, sin, rotY: ang, transitable: true, superficie: 'piedra'
          });
          // Jambas izquierda y derecha sólidas (centro del vórtice libre para atravesar)
          for (const sgn of [-1, 1]) {
            const wp = aMundoP(sgn * xPilar, 0);
            this._agregarColisionador({
              id: el.id + (sgn < 0 ? '_ji' : '_jd'), tipo: 'portal_magico', forma: 'obb',
              x: wp.x, z: wp.z, yMin: baseY, yMax: baseY + altoP,
              hx: gr * 0.56, hz: gr * 0.60,
              cos, sin, rotY: ang, transitable: false, superficie: 'piedra'
            });
          }
          break;
        }
        case 'cofre_tesoro': {
          const tamC = clamp(p.tam || 1.15, 0.65, 2.4) * s;
          this._agregarColisionador({
            id: el.id, tipo: 'cofre_tesoro', forma: 'obb',
            x: el.x, z: el.z, yMin: baseY - 0.2, yMax: baseY + 1.02 * tamC,
            hx: 0.72 * tamC, hz: 0.46 * tamC,
            cos, sin, rotY: ang, transitable: true, superficie: 'madera'
          });
          break;
        }
        case 'monolito': {
          const estM = p.estilo || 'obelisco_runico';
          const tamM = clamp(p.tam || 1.2, 0.6, 2.6) * s;
          const aMundoM = (lx, lz) => ({ x: el.x + lx * cos + lz * sin, z: el.z - lx * sin + lz * cos });
          if (estM === 'fuente_antigua') {
            this._agregarColisionador({
              id: el.id + '_pila', tipo: 'monolito', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY - 1.0, yMax: baseY + 1.02 * tamM,
              radio: 2.95 * tamM, transitable: true, superficie: 'piedra'
            });
            this._agregarColisionador({
              id: el.id + '_col', tipo: 'monolito', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY + 0.5 * tamM, yMax: baseY + 3.2 * tamM,
              radio: 0.72 * tamM, transitable: false, superficie: 'piedra'
            });
          } else if (estM === 'menhir_circulo') {
            this._agregarColisionador({
              id: el.id + '_altar', tipo: 'monolito', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY - 0.8, yMax: baseY + 1.06 * tamM,
              radio: 1.55 * tamM, transitable: true, superficie: 'piedra'
            });
            const radC = 4.6 * tamM;
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2;
              const wm = aMundoM(Math.cos(a) * radC, Math.sin(a) * radC);
              this._agregarColisionador({
                id: el.id + '_m' + i, tipo: 'monolito', forma: 'cilindro',
                x: wm.x, z: wm.z, yMin: baseY - 0.8, yMax: baseY + 4.4 * tamM,
                radio: 0.80 * tamM, transitable: false, superficie: 'piedra'
              });
            }
          } else {
            const rM = (estM === 'estatua_guardian' ? 1.45 : 1.75) * tamM;
            this._agregarColisionador({
              id: el.id, tipo: 'monolito', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY - 1.0, yMax: baseY + 5.8 * tamM,
              radio: rM, transitable: false, superficie: 'piedra'
            });
          }
          break;
        }
        case 'molino': {
          const estMo = p.estilo || 'viento';
          const altoMo = clamp(p.alto || 12.5, 4.5, 22) * s;
          const rAsp = clamp(p.radioAspas || 5.6, 2.0, 9.5) * s;
          const aMundoMo = (lx, lz) => ({ x: el.x + lx * cos + lz * sin, z: el.z - lx * sin + lz * cos });
          if (estMo === 'viento') {
            const rBase = clamp(altoMo * 0.27, 2.1 * s, 4.4 * s);
            this._agregarColisionador({
              id: el.id, tipo: 'molino', forma: 'cilindro',
              x: el.x, z: el.z, yMin: baseY - 1.2, yMax: baseY + altoMo,
              radio: rBase * 1.06, transitable: false, superficie: 'piedra'
            });
          } else {
            const rR = clamp(rAsp * 0.52, 1.8 * s, 4.4 * s);
            const wC = rR * 1.55, hC = Math.max(3.8 * s, rR * 1.55), dC = rR * 1.35;
            const wc = aMundoMo(-wC * 0.45, 0);
            this._agregarColisionador({
              id: el.id + '_casa', tipo: 'molino', forma: 'obb',
              x: wc.x, z: wc.z, yMin: baseY - 1.4, yMax: baseY + hC,
              hx: wC * 0.52, hz: dC * 0.52, cos, sin, rotY: ang, transitable: false, superficie: 'piedra'
            });
            const wr = aMundoMo(wC * 0.28 + 0.55 * s, 0);
            this._agregarColisionador({
              id: el.id + '_rueda', tipo: 'molino', forma: 'obb',
              x: wr.x, z: wr.z, yMin: baseY - 0.5, yMax: baseY + rR * 1.65,
              hx: Math.max(0.6 * s, rR * 0.28), hz: rR * 0.92, cos, sin, rotY: ang, transitable: false, superficie: 'madera'
            });
          }
          break;
        }
        case 'andamio':
          for (const h of p.niveles || [1.4, 2.8]) {
            this._agregarColisionador({
              id: el.id + '_n' + h, tipo: el.tipo, forma: 'obb',
              x: el.x, z: el.z, yMin: baseY + h - (p.grosor || 0.12), yMax: baseY + h,
              hx: (p.ancho || 2.6) * s * 0.5, hz: (p.fondo || 1.6) * s * 0.5,
              cos, sin, rotY: ang, transitable: true, plataformaUnaVia: true, superficie: 'madera'
            });
          }
          break;
        case 'trigger':
          this.triggers.push({
            id: el.id, nombre: el.nombre || 'Trigger', tipo: 'trigger',
            etiqueta: p.etiqueta || 'evento', accion: p.accion || '', unaVez: !!p.unaVez,
            color: p.color || '#3fa7d6',
            forma: p.forma || 'caja',
            x: el.x, y: baseY, z: el.z,
            hx: (p.ancho || 12) * s * 0.5,
            alto: (p.alto || 6) * s,
            hz: (p.fondo || 12) * s * 0.5,
            radio: (p.radio || 8) * s,
            cos, sin, rotY: ang, elemento: el
          });
          break;
        case 'meta':
        case 'checkpoint':
          this.triggers.push({
            id: el.id, nombre: el.nombre || (el.tipo === 'meta' ? 'Meta' : 'Checkpoint ' + (p.orden || '')),
            tipo: el.tipo, etiqueta: el.tipo, accion: p.orden != null ? 'orden:' + p.orden : '',
            unaVez: false, color: p.color || '#2ecc71',
            forma: 'caja', x: el.x, y: baseY, z: el.z,
            hx: (p.ancho || 12) * 0.5, alto: (p.alto || 5) + 2, hz: 2.2,
            cos, sin, rotY: ang, elemento: el
          });
          break;
        case 'zona':
        case 'pueblo':
          this.triggers.push({
            id: el.id, nombre: el.nombre || (el.tipo === 'pueblo' ? 'Pueblo' : 'Zona'),
            tipo: el.tipo, etiqueta: el.tipo === 'pueblo' ? 'pueblo' : (p.subtipo || 'zona'),
            accion: el.tipo === 'pueblo' ? 'pueblo' : ('nivel:' + (p.nivelMin || 1) + '-' + (p.nivelMax || 5)),
            unaVez: false, color: el.tipo === 'pueblo' ? '#f5c542' : '#e74c3c',
            forma: 'cilindro', x: el.x, y: baseY - 20, z: el.z,
            radio: p.radio || 60, alto: 120,
            cos: 1, sin: 0, rotY: 0, elemento: el
          });
          break;
        case 'viento':
          this.triggers.push({
            id: el.id, nombre: el.nombre || 'Viento', tipo: 'viento',
            etiqueta: 'viento', accion: '', unaVez: false, color: '#a8d8f0',
            forma: p.radio > 0 ? 'cilindro' : 'caja',
            x: el.x, y: baseY, z: el.z,
            hx: (p.ancho || 8) * 0.5, alto: p.alto || 10, hz: (p.largo || 20) * 0.5,
            radio: p.radio || 0, cos, sin, rotY: ang,
            fuerza: p.fuerza || 6, direccion: p.direccion || [0, 1, 0], elemento: el
          });
          break;
      }
    }

    this.sincronizarPueblosVivos();
  }

  // Añade colisionadores de casas, edificios, puestos, fuente, murallas y árboles cuando el generador de pueblos los construye
  sincronizarPueblosVivos() {
    if (!this.escena3D || !this.escena3D.pueblosVivos) return;
    const vivos = this.escena3D.pueblosVivos;
    const partesFirma = [];
    for (const [id, pv] of vivos.entries()) {
      const el = this.E.buscarElemento(this.esc, id);
      const cols = pv && ((pv.pueblo && pv.pueblo.colliders) || pv.colliders || (pv.data && pv.data.colliders));
      const rot = (el && el.props && el.props.cfg && el.props.cfg.rotation) || 0;
      partesFirma.push(`${id}:${pv && pv._ver ? pv._ver : 0}:${el ? el.x.toFixed(1) + ',' + el.z.toFixed(1) : ''}:${rot}:${Array.isArray(cols) ? cols.length : 0}`);
    }
    const firma = partesFirma.join('|');
    if (firma === this._firmaPueblos) return;
    this._firmaPueblos = firma;
    this._pueblosRegistrados = vivos.size;

    // Evita duplicados limpiando colisionadores previos de pueblos
    if (this.colisionadores.some(c => c.origen === 'pueblo')) {
      const base = this.colisionadores.filter(c => c.origen !== 'pueblo');
      this.colisionadores = [];
      this._celdas.clear();
      for (const c of base) this._agregarColisionador(c);
    }

    for (const [id, pv] of vivos.entries()) {
      const cols = pv && ((pv.pueblo && pv.pueblo.colliders) || pv.colliders || (pv.data && pv.data.colliders));
      if (!Array.isArray(cols) || !cols.length) continue;
      const el = this.E.buscarElemento(this.esc, id);
      const px0 = el ? el.x : 0;
      const pz0 = el ? el.z : 0;
      const rPueblo = ((el && el.props && el.props.cfg && el.props.cfg.rotation) || 0) * DEG;
      const cr = Math.cos(rPueblo), sr = Math.sin(rPueblo);
      const aMundo = (lx, lz) => ({ x: px0 + lx * cr - lz * sr, z: pz0 + lx * sr + lz * cr });

      for (let i = 0; i < cols.length; i++) {
        const b = cols[i];
        if (!b) continue;

        if (b.type === 'circle' || (b.r > 0 && b.hx == null && b.minX == null)) {
          const lx = b.x, lz = b.z, rad = b.r;
          if (!isFinite(lx) || !isFinite(lz) || !(rad > 0.15)) continue;
          const w = aMundo(lx, lz);
          const baseY = this.E.alturaEn(this.esc, w.x, w.z);
          this._agregarColisionador({
            id: id + '_c' + i, origen: 'pueblo',
            tipo: b.wall ? 'muro' : (b.house ? 'edificio' : 'pueblo'),
            forma: 'cilindro',
            x: w.x, z: w.z, radio: rad,
            yMin: baseY - 1.5, yMax: baseY + (b.h || b.alto || (b.wall ? 6.5 : (b.house ? 7.5 : 4.2))),
            transitable: false, superficie: 'piedra'
          });
          continue;
        }

        if (b.type === 'obb' && b.cx != null && b.cz != null) {
          const w = aMundo(b.cx, b.cz);
          const hx = b.hu || b.halfLen || b.hx || 0;
          const hz = b.hv || b.halfW || b.hz || 0;
          if (!isFinite(w.x) || !isFinite(w.z) || !(hx > 0.15) || !(hz > 0.15)) continue;
          const baseY = this.E.alturaEn(this.esc, w.x, w.z);
          const localAng = (b.ux != null && b.uz != null) ? Math.atan2(-b.uz, b.ux) : (b.rotY || b.rot || 0);
          const ang = localAng - rPueblo;
          this._agregarColisionador({
            id: id + '_c' + i, origen: 'pueblo', tipo: 'edificio', forma: 'obb',
            x: w.x, z: w.z, yMin: baseY - 1.5, yMax: baseY + (b.h || b.alto || 3.5),
            hx, hz, cos: Math.cos(ang), sin: Math.sin(ang), rotY: ang,
            transitable: false, superficie: 'piedra'
          });
          continue;
        }

        const lx = b.x != null ? b.x : ((b.minX + b.maxX) * 0.5);
        const lz = b.z != null ? b.z : ((b.minZ + b.maxZ) * 0.5);
        const hx = b.hx != null ? b.hx : (b.w ? b.w * 0.5 : (b.maxX - b.minX) * 0.5);
        const hz = b.hz != null ? b.hz : (b.d ? b.d * 0.5 : (b.maxZ - b.minZ) * 0.5);
        if (!isFinite(lx) || !isFinite(lz) || !(hx > 0.15) || !(hz > 0.15)) continue;
        const w = aMundo(lx, lz);
        const baseY = this.E.alturaEn(this.esc, w.x, w.z);
        const ang = (b.rotY || b.rot || 0) - rPueblo;
        this._agregarColisionador({
          id: id + '_c' + i, origen: 'pueblo', tipo: 'edificio', forma: 'obb',
          x: w.x, z: w.z, yMin: baseY - 1.5, yMax: baseY + (b.h || b.alto || 7.5),
          hx, hz, cos: Math.cos(ang), sin: Math.sin(ang), rotY: ang,
          transitable: false, superficie: 'piedra'
        });
      }
    }
  }

  _agregarColisionador(c) {
    this.colisionadores.push(c);
    const r = c.forma === 'cilindro' ? c.radio : Math.hypot(c.hx || 0, c.hz || 0);
    c._rBroad = r;
    const x0 = Math.floor((c.x - r) / CELDA_HASH), x1 = Math.floor((c.x + r) / CELDA_HASH);
    const z0 = Math.floor((c.z - r) / CELDA_HASH), z1 = Math.floor((c.z + r) / CELDA_HASH);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = gx + ',' + gz;
        let lista = this._celdas.get(k);
        if (!lista) { lista = []; this._celdas.set(k, lista); }
        lista.push(c);
      }
    }
  }

  colisionadoresCerca(x, z, radio) {
    const x0 = Math.floor((x - radio) / CELDA_HASH), x1 = Math.floor((x + radio) / CELDA_HASH);
    const z0 = Math.floor((z - radio) / CELDA_HASH), z1 = Math.floor((z + radio) / CELDA_HASH);
    const res = [];
    const vistos = new Set();
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const lista = this._celdas.get(gx + ',' + gz);
        if (!lista) continue;
        for (let i = 0; i < lista.length; i++) {
          const c = lista[i];
          if (vistos.has(c)) continue;
          vistos.add(c);
          const dMax = c._rBroad + radio;
          const dx = x - c.x, dz = z - c.z;
          if (dx * dx + dz * dz <= dMax * dMax) res.push(c);
        }
      }
    }
    return res;
  }

  // -------------------------------------------------------------------------
  // 2. Consulta completa de punto (terreno, calzada, agua, pendiente, agarre)
  // -------------------------------------------------------------------------
  consultarPunto(x, z) {
    const esc = this.esc, E = this.E;
    const hT = E.alturaEn(esc, x, z);
    const calz = E.alturaCalzadaEn(esc, x, z);
    const altura = Math.max(hT, calz.y);

    // Normal del terreno / calzada por diferencias finitas
    const eps = 0.6;
    const hx1 = E.alturaEn(esc, x + eps, z), hx0 = E.alturaEn(esc, x - eps, z);
    const hz1 = E.alturaEn(esc, x, z + eps), hz0 = E.alturaEn(esc, x, z - eps);
    const gx = (hx1 - hx0) / (2 * eps), gz = (hz1 - hz0) / (2 * eps);
    const inv = 1 / Math.hypot(gx, 1, gz);
    const normal = { x: -gx * inv, y: inv, z: -gz * inv };
    const pendiente = Math.hypot(gx, gz);

    // Agua
    const nivelAgua = E.aguaEn(esc, x, z);
    const profundidadAgua = nivelAgua > -1e8 ? Math.max(0, nivelAgua - altura) : 0;
    const enAgua = profundidadAgua > 0.08 && !calz.enPuente;

    // Superficie física (prioridad: agua > puente/camino > material pintado/auto del terreno)
    let idMaterial = 1;
    let fisica;
    if (enAgua) {
      fisica = FISICA_CAMINO.agua;
    } else if (calz.superficie) {
      fisica = FISICA_CAMINO[calz.superficie] || FISICA_MATERIAL[3];
    } else {
      const g = E.aRejilla(esc, x, z);
      idMaterial = E.materialEn(esc, Math.round(g.gi), Math.round(g.gj), E.rangoCache(esc));
      fisica = FISICA_MATERIAL[idMaterial] || FISICA_MATERIAL[1];
    }

    // Influencia del clima sobre el agarre (lluvia/tormenta reduce agarre en asfalto/roca)
    const clima = esc.ambiente && esc.ambiente.clima;
    const modGrip = (clima === 'lluvia' || clima === 'tormenta') ? 0.85 : (clima === 'nieve' ? 0.78 : 1);

    return {
      x, z,
      alturaTerreno: hT,
      alturaCalzada: calz.y,
      altura,
      normal,
      pendiente,
      pendienteGrados: Math.atan(pendiente) * 180 / Math.PI,
      superficie: fisica.clave,
      nombreSuperficie: fisica.nombre,
      idMaterial,
      grip: Math.max(0.18, fisica.grip * modGrip),
      rodadura: fisica.rodadura,
      sonido: fisica.sonido,
      colorPolvo: fisica.polvo,
      enCamino: !!calz.camino,
      enPuente: !!calz.enPuente,
      nivelAgua,
      enAgua,
      profundidadAgua,
      bioma: esc.terreno.bioma
    };
  }

  // Proyección del punto (x, z) sobre la espina de una cueva multibóveda
  _consultarCueva(cv, x, z) {
    if (!cv || !cv.muestras || cv.muestras.length < 2) return null;
    if (Math.hypot(x - cv.cx, z - cv.cz) > cv.rMax + 2.5) return null;
    const ms = cv.muestras;
    let mejorD2 = Infinity;
    let mejor = null;
    for (let k = 0; k < ms.length - 1; k++) {
      const a = ms[k], b = ms[k + 1];
      const vx = b.wx - a.wx, vz = b.wz - a.wz;
      const len2 = vx * vx + vz * vz;
      const t = len2 > 1e-6 ? clamp(((x - a.wx) * vx + (z - a.wz) * vz) / len2, 0, 1) : 0;
      const px = a.wx + vx * t, pz = a.wz + vz * t;
      const dx = x - px, dz = z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < mejorD2) {
        mejorD2 = d2;
        const halfW = a.halfW + (b.halfW - a.halfW) * t;
        const alto = a.alto + (b.alto - a.alto) * t;
        const sDist = a.dist + (b.dist - a.dist) * t;
        mejor = {
          dist: Math.sqrt(d2), px, pz, halfW, alto, sDist,
          suelo: t < 0.5 ? a.suelo : b.suelo,
          segIdx: k, tSeg: t
        };
      }
    }
    if (!mejor || mejor.dist > mejor.halfW + 2.8) return null;
    return mejor;
  }

  // Altura de techo de la bóveda en función del perfil arquitectónico (orgánica, ojival o Moria)
  _altoTechoCueva(cv, q, margenW) {
    const u = clamp(q.dist / Math.max(0.5, q.halfW + (margenW || 0)), 0, 0.99);
    const perfil = cv.perfilBoveda || 'organica';
    if (perfil === 'moria') {
      return cv.y + q.alto * (0.62 + 0.38 * Math.pow(Math.max(0, 1 - u), 0.74));
    }
    if (perfil === 'ojival') {
      return cv.y + q.alto * Math.pow(Math.max(0.06, 1 - Math.pow(u, 1.55)), 0.72);
    }
    return cv.y + q.alto * Math.pow(Math.max(0.08, 1 - u * u), 0.48);
  }

  // Comprueba si un punto 3D (x, y, z) está dentro del volumen interior de alguna cueva excavada
  estaEnCueva(x, y, z, margenExtra) {
    const ext = margenExtra || 0;
    for (let i = 0; i < this.cuevas.length; i++) {
      const cv = this.cuevas[i];
      const q = this._consultarCueva(cv, x, z);
      if (!q) continue;
      if (q.dist > q.halfW + 0.55 + ext) continue;
      const yTecho = this._altoTechoCueva(cv, q, 0.35);
      const yMinCueva = cv.y - (cv.profMaxAbismo ? cv.profMaxAbismo + 4.0 : 2.2);
      if (y >= yMinCueva && y <= cv.y + q.alto + 0.35) {
        const profAb = profAbismoEnCueva(cv, q.sDist);
        const ySuelo = profAb > 0.05 ? (cv.y - profAb) : (cv.y + (q.suelo === 'agua' ? 0.0 : 0.04));
        return { cv, q, ySuelo, yTecho };
      }
    }
    return null;
  }

  // Altura transitable más alta bajo un cuerpo (terreno + puentes + plataformas + casas + rampas)
  alturaSueloBajo(x, yPies, z, radio, pasoAlto) {
    const info = this.consultarPunto(x, z);
    let yMax = info.altura;
    let soporte = null;
    const tol = pasoAlto == null ? 0.85 : pasoAlto;
    const r = radio || 0.4;

    // Si estamos dentro del volumen interior de una cueva excavada (simple o multibóveda), el piso real es el suelo de la cueva (o la caída al abismo bajo el puente)
    for (let i = 0; i < this.cuevas.length; i++) {
      const cv = this.cuevas[i];
      const q = this._consultarCueva(cv, x, z);
      const yMinCueva = cv.y - (cv.profMaxAbismo ? cv.profMaxAbismo + 4.0 : 2.2);
      if (q && q.dist <= q.halfW + 0.65 && yPies >= yMinCueva && yPies < cv.y + q.alto + 0.15) {
        const profAb = profAbismoEnCueva(cv, q.sDist);
        yMax = profAb > 0.05 ? (cv.y - profAb) : (cv.y + (q.suelo === 'agua' ? 0.0 : 0.04));
        const supC = q.suelo === 'agua'
          ? 'agua'
          : ((q.suelo === 'grava' || q.suelo === 'rocas_sueltas')
            ? 'grava'
            : ((q.suelo === 'tierra' || q.suelo === 'tierra_piedras') ? 'tierra' : 'piedra'));
        soporte = { id: cv.id, tipo: 'cueva', superficie: supC, sueloCueva: q.suelo, enAbismo: profAb > 1.2 };
        info.normal = { x: 0, y: 1, z: 0 };
        info.pendiente = 0;
        info.pendienteGrados = 0;
        info.enCueva = true;
        info.yTecho = this._altoTechoCueva(cv, q, 0);
        break;
      }
    }

    const cerca = this.colisionadoresCerca(x, z, r + 0.5);

    for (let i = 0; i < cerca.length; i++) {
      const c = cerca[i];
      if (c.desactivado || !c.transitable) continue;
      if (c.forma === 'cilindro') {
        const d = Math.hypot(x - c.x, z - c.z);
        if (d <= c.radio + r * 0.6 && c.yMax <= yPies + tol && c.yMax > yMax) {
          yMax = c.yMax;
          soporte = c;
        }
      } else if (c.forma === 'obb') {
        const { lx, lz } = aLocalXZ(x, z, c.x, c.z, c.cos, c.sin);
        if (Math.abs(lx) <= c.hx + r * 0.5 && Math.abs(lz) <= c.hz + r * 0.5) {
          if (c.yMax <= yPies + tol && c.yMax > yMax) {
            yMax = c.yMax;
            soporte = c;
          }
        }
      } else if (c.forma === 'rampa') {
        const { lx, lz } = aLocalXZ(x, z, c.x, c.z, c.cos, c.sin);
        if (Math.abs(lx) <= c.hx + r * 0.5 && Math.abs(lz) <= c.hz + r * 0.5) {
          const frac = clamp((lz + c.hz) / Math.max(0.01, c.hz * 2), 0, 1);
          const yR = c.yMin + frac * c.alto;
          if (yR <= yPies + tol + 0.4 && yR > yMax) {
            yMax = yR;
            soporte = c;
          }
        }
      } else if (c.forma === 'arco') {
        const { lx, lz } = aLocalXZ(x, z, c.x, c.z, c.cos, c.sin);
        if (Math.abs(lx) <= c.hx + r * 0.4 && Math.abs(lz) <= c.hz + r * 0.5) {
          const pf = perfilArcoRoca(c.vano, c.alto, c.espesor, lx);
          if (pf) {
            const yA = c.baseY + pf.yTop;
            if (yA <= yPies + tol + 0.65 && yA > yMax) {
              yMax = yA;
              soporte = c;
            }
          }
        }
      } else if (c.forma === 'puente_colgante') {
        const { lx, lz } = aLocalXZ(x, z, c.x, c.z, c.cos, c.sin);
        if (Math.abs(lx) <= c.hx + r * 0.3 && Math.abs(lz) <= c.hz + r * 0.4) {
          const pf = perfilPuenteColgante(c.largo, c.flecha, lz);
          if (pf) {
            const yP = c.baseY + pf.y + 0.06;
            if (yP <= yPies + tol + 0.65 && yP > yMax) {
              yMax = yP;
              soporte = c;
            }
          }
        }
      }
    }

    if (soporte && soporte.superficie && FISICA_CAMINO[soporte.superficie]) {
      const f = FISICA_CAMINO[soporte.superficie];
      info.superficie = f.clave;
      info.nombreSuperficie = f.nombre;
      info.grip = f.grip;
      info.rodadura = f.rodadura;
      info.sonido = f.sonido;
      info.colorPolvo = f.polvo;
      if (soporte.tipo === 'cueva' && soporte.sueloCueva === 'agua') {
        info.enAgua = true;
        info.profundidadAgua = 0.22;
      } else {
        info.enAgua = false;
        info.profundidadAgua = 0;
      }
    }
    info.altura = yMax;
    info.soporte = soporte;
    return info;
  }

  // -------------------------------------------------------------------------
  // 3. Resolución de colisiones para cápsula / vehículo
  // -------------------------------------------------------------------------
  resolverCapsula(pos, vel, opts) {
    this.sincronizarPueblosVivos();
    opts = opts || {};
    const radio = opts.radio || 0.45;
    const alto = opts.alto || 1.75;
    const pasoAlto = opts.pasoAlto ?? 0.65;
    const esc = this.esc;

    // Límites del mundo con margen de 2 m
    const lim = esc.terreno.tam * 0.5 - 2;
    if (pos.x < -lim) { pos.x = -lim; if (vel && vel.x < 0) vel.x = 0; }
    if (pos.x > lim)  { pos.x = lim;  if (vel && vel.x > 0) vel.x = 0; }
    if (pos.z < -lim) { pos.z = -lim; if (vel && vel.z < 0) vel.z = 0; }
    if (pos.z > lim)  { pos.z = lim;  if (vel && vel.z > 0) vel.z = 0; }

    // Empuje horizontal contra obstáculos sólidos (muros, casas, árboles, rocas)
    let choco = false;
    const cerca = this.colisionadoresCerca(pos.x, pos.z, radio + 0.5);
    for (let i = 0; i < cerca.length; i++) {
      const c = cerca[i];
      if (c.desactivado || c.plataformaUnaVia || c.forma === 'rampa' || c.forma === 'arco' || c.forma === 'puente_colgante') continue;
      // Si estamos por encima de la parte superior o por debajo de la base, no bloquea horizontalmente
      if (pos.y >= c.yMax - pasoAlto || pos.y + alto <= c.yMin) continue;

      if (c.forma === 'cilindro') {
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const minD = c.radio + radio;
        if (d < minD) {
          const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
          const pen = minD - d;
          pos.x += nx * pen;
          pos.z += nz * pen;
          if (vel) {
            const vn = vel.x * nx + vel.z * nz;
            if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }
          }
          choco = true;
        }
      } else if (c.forma === 'obb') {
        const { lx, lz } = aLocalXZ(pos.x, pos.z, c.x, c.z, c.cos, c.sin);
        const cx = clamp(lx, -c.hx, c.hx), cz = clamp(lz, -c.hz, c.hz);
        let dlx = lx - cx, dlz = lz - cz;
        const d2 = dlx * dlx + dlz * dlz;
        if (d2 < radio * radio) {
          let pen, nlx, nlz;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            pen = radio - d;
            nlx = dlx / d; nlz = dlz / d;
          } else {
            // Centro dentro de la caja: expulsar por la cara más cercana
            const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
            if (ox < oz) { nlx = lx >= 0 ? 1 : -1; nlz = 0; pen = ox + radio; }
            else { nlx = 0; nlz = lz >= 0 ? 1 : -1; pen = oz + radio; }
          }
          const n = aMundoXZ(nlx, nlz, c.cos, c.sin);
          pos.x += n.x * pen;
          pos.z += n.z * pen;
          if (vel) {
            const vn = vel.x * n.x + vel.z * n.z;
            if (vn < 0) { vel.x -= n.x * vn; vel.z -= n.z * vn; }
          }
          choco = true;
        }
      }
    }

    // Contención curva de paredes, cierre de fondo y bóveda de techo para cuevas multibóveda
    for (let i = 0; i < this.cuevas.length; i++) {
      const cv = this.cuevas[i];
      const q = this._consultarCueva(cv, pos.x, pos.z);
      if (!q) continue;
      if (pos.y < cv.y - 1.5 || pos.y >= cv.y + q.alto + 0.15) continue;

      const enBocaEntrada = q.sDist < 0.75;
      const enBocaSalida = cv.tunel && q.sDist > cv.longitudTotal - 0.75;
      const limPared = Math.max(0.45, q.halfW - radio - 0.10);

      // Paredes laterales curvas (y pared trasera en cuevas cerradas) — guía también las jambas de la boca hacia el interior
      if (!enBocaEntrada && !enBocaSalida && q.dist > limPared && q.dist < q.halfW + 2.4) {
        const invD = 1 / Math.max(1e-4, q.dist);
        const nx = (q.px - pos.x) * invD;
        const nz = (q.pz - pos.z) * invD;
        const pen = q.dist - limPared;
        pos.x += nx * pen;
        pos.z += nz * pen;
        if (vel) {
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }
        }
        choco = true;
      }

      // Bóveda de techo arqueada: evita atravesar hacia arriba al saltar dentro
      if (q.dist <= q.halfW + 0.35) {
        const yTecho = this._altoTechoCueva(cv, q, 0);
        if (pos.y + alto > yTecho) {
          pos.y = Math.max(cv.y, yTecho - alto);
          if (vel && vel.y > 0) vel.y = 0;
        }
      }
    }

    // Suelo y soporte vertical
    const suelo = this.alturaSueloBajo(pos.x, pos.y, pos.z, radio, pasoAlto);
    let enSuelo = false;
    if (pos.y <= suelo.altura + 0.04) {
      if (!vel || vel.y <= 0.1) {
        pos.y = suelo.altura;
        if (vel && vel.y < 0) vel.y = 0;
        enSuelo = true;
      }
    }
    return { enSuelo, choco, suelo, impulso: (enSuelo && suelo.soporte && suelo.soporte.impulso) || 0 };
  }

  // -------------------------------------------------------------------------
  // 4. Raycast unificado (terreno + colisionadores)
  // -------------------------------------------------------------------------
  raycast(origen, dir, maxDist) {
    const esc = this.esc, E = this.E;
    if (!esc || !E) return null;
    maxDist = maxDist || 250;
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const dx = dir.x / len, dy = dir.y / len, dz = dir.z / len;

    let mejor = null;

    // A) Marcha sobre el heightmap
    const paso = Math.max(0.4, E.paso(esc) * 0.45);
    let tPrev = 0;
    for (let t = paso; t <= maxDist; t += paso * (1 + t / 180)) {
      const x = origen.x + dx * t, y = origen.y + dy * t, z = origen.z + dz * t;
      if (!E.dentro(esc, x, z)) { tPrev = t; continue; }
      const h = E.alturaEn(esc, x, z);
      if (y <= h) {
        let a = tPrev, b = t;
        for (let k = 0; k < 14; k++) {
          const m = (a + b) * 0.5;
          if (origen.y + dy * m > E.alturaEn(esc, origen.x + dx * m, origen.z + dz * m)) a = m; else b = m;
        }
        const tt = (a + b) * 0.5;
        const px = origen.x + dx * tt, py = origen.y + dy * tt, pz = origen.z + dz * tt;
        const info = this.consultarPunto(px, pz);
        mejor = { distancia: tt, punto: { x: px, y: py, z: pz }, normal: info.normal, tipo: 'terreno', superficie: info.superficie, elementoId: null };
        break;
      }
      tPrev = t;
    }

    // B) Intersección analítica con colisionadores cercanos a la caja del rayo
    const limT = mejor ? mejor.distancia : maxDist;
    const cx = origen.x + dx * limT * 0.5, cz = origen.z + dz * limT * 0.5;
    const cerca = this.colisionadoresCerca(cx, cz, limT * 0.55 + 4);
    for (let i = 0; i < cerca.length; i++) {
      const c = cerca[i];
      if (c.desactivado) continue;
      const hit = this._rayoColisionador(origen, dx, dy, dz, limT, c);
      if (hit && (!mejor || hit.distancia < mejor.distancia)) mejor = hit;
    }
    return mejor;
  }

  // Actualiza al vuelo la colisión física de las hojas de una puerta monumental sin reconstruir el índice espacial
  actualizarEstadoPuerta(id, progreso) {
    const p = this.puertas.get(id);
    if (!p || !p.colHoja) return false;
    p.colHoja.desactivado = (progreso >= 0.52);
    return true;
  }

  _rayoColisionador(o, dx, dy, dz, maxT, c) {
    if (c.forma === 'cilindro') {
      const ox = o.x - c.x, oz = o.z - c.z;
      const a = dx * dx + dz * dz;
      if (a < 1e-8) return null;
      const b = 2 * (ox * dx + oz * dz);
      const cc = ox * ox + oz * oz - c.radio * c.radio;
      const disc = b * b - 4 * a * cc;
      if (disc < 0) return null;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0.01 || t > maxT) return null;
      const y = o.y + dy * t;
      if (y < c.yMin || y > c.yMax) return null;
      const px = o.x + dx * t, pz = o.z + dz * t;
      const nx = (px - c.x) / c.radio, nz = (pz - c.z) / c.radio;
      return { distancia: t, punto: { x: px, y, z: pz }, normal: { x: nx, y: 0, z: nz }, tipo: c.tipo || 'solido', superficie: c.superficie || 'piedra', elementoId: c.id };
    }
    if (c.forma === 'obb' || c.forma === 'rampa') {
      const lo = aLocalXZ(o.x, o.z, c.x, c.z, c.cos, c.sin);
      const ld = aLocalXZ(dx, dz, 0, 0, c.cos, c.sin);
      const min = [-c.hx, c.yMin, -c.hz], max = [c.hx, c.yMax, c.hz];
      const orig = [lo.lx, o.y, lo.lz], dir = [ld.lx, dy, ld.lz];
      let tmin = 0.01, tmax = maxT, eje = -1, signo = 1;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(dir[k]) < 1e-8) {
          if (orig[k] < min[k] || orig[k] > max[k]) return null;
        } else {
          let t1 = (min[k] - orig[k]) / dir[k], t2 = (max[k] - orig[k]) / dir[k];
          let s = -1;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
          if (t1 > tmin) { tmin = t1; eje = k; signo = s; }
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) return null;
        }
      }
      if (eje < 0) return null;
      const nLoc = [eje === 0 ? signo : 0, eje === 1 ? signo : 0, eje === 2 ? signo : 0];
      const nW = aMundoXZ(nLoc[0], nLoc[2], c.cos, c.sin);
      return {
        distancia: tmin,
        punto: { x: o.x + dx * tmin, y: o.y + dy * tmin, z: o.z + dz * tmin },
        normal: { x: nW.x, y: nLoc[1], z: nW.z },
        tipo: c.tipo || 'solido',
        superficie: c.superficie || 'piedra',
        elementoId: c.id
      };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // 5. Motor de Volúmenes Trigger (onEnter / onStay / onExit)
  // -------------------------------------------------------------------------
  puntoEnTrigger(t, pos, radio) {
    const r = radio || 0.4;
    if (t.forma === 'esfera') {
      const cy = t.y + t.radio;
      const d = Math.hypot(pos.x - t.x, pos.y - cy, pos.z - t.z);
      return d <= t.radio + r;
    }
    if (t.forma === 'cilindro') {
      if (pos.y < t.y - r || pos.y > t.y + t.alto + r) return false;
      return Math.hypot(pos.x - t.x, pos.z - t.z) <= t.radio + r;
    }
    // caja orientada
    if (pos.y < t.y - r || pos.y > t.y + t.alto + r) return false;
    const { lx, lz } = aLocalXZ(pos.x, pos.z, t.x, t.z, t.cos, t.sin);
    return Math.abs(lx) <= t.hx + r && Math.abs(lz) <= t.hz + r;
  }

  actualizarTriggers(entidadId, pos, radio) {
    let previos = this._estadoTriggers.get(entidadId);
    if (!previos) { previos = new Set(); this._estadoTriggers.set(entidadId, previos); }

    const entrados = [], activos = [], salidos = [];
    const ahora = new Set();

    for (let i = 0; i < this.triggers.length; i++) {
      const t = this.triggers[i];
      if (t.unaVez && this._disparadosUnaVez.has(t.id) && !previos.has(t.id)) continue;
      if (this.puntoEnTrigger(t, pos, radio)) {
        ahora.add(t.id);
        activos.push(t);
        if (!previos.has(t.id)) {
          entrados.push(t);
          if (t.unaVez) this._disparadosUnaVez.add(t.id);
          this._emitir({ fase: 'enter', entidadId, trigger: t, pos });
        } else {
          this._emitir({ fase: 'stay', entidadId, trigger: t, pos });
        }
      }
    }

    for (const id of previos) {
      if (!ahora.has(id)) {
        const t = this.triggers.find(x => x.id === id);
        if (t) {
          salidos.push(t);
          this._emitir({ fase: 'exit', entidadId, trigger: t, pos });
        }
      }
    }

    this._estadoTriggers.set(entidadId, ahora);
    return { entrados, activos, salidos };
  }

  _emitir(ev) {
    for (const fn of this._oyentes) {
      try { fn(ev); } catch (e) { console.warn('Error en oyente MundoSDK:', e); }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Visualización opcional de colisionadores (para depurar en Editor / Prueba)
  // -------------------------------------------------------------------------
  crearMallaDebug(THREE) {
    this.sincronizarPueblosVivos();
    const g = new THREE.Group();
    g.name = 'sdk-debug-colisionadores';
    const matSolido = new THREE.MeshBasicMaterial({ color: '#00e5ff', wireframe: true, transparent: true, opacity: 0.45 });
    const matPueblo = new THREE.MeshBasicMaterial({ color: '#ffae42', wireframe: true, transparent: true, opacity: 0.45 });
    for (const c of this.colisionadores) {
      const alto = Math.max(0.3, c.yMax - c.yMin);
      const m = c.origen === 'pueblo' ? matPueblo : matSolido;
      let mesh;
      if (c.forma === 'cilindro') {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(c.radio, c.radio, alto, 12), m);
      } else {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(c.hx * 2, alto, c.hz * 2), m);
        mesh.rotation.y = c.rotY || 0;
      }
      mesh.position.set(c.x, c.yMin + alto * 0.5, c.z);
      g.add(mesh);
    }
    return g;
  }
}

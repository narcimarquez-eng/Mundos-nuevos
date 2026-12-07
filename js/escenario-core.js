// Núcleo de los escenarios, sin interfaz ni three.js: funciona en el navegador (window.Escenario) y en Node (require).
// Un escenario es un lienzo: terreno por mapa de alturas, materiales pintados, agua, caminos (curvas) y
// elementos colocados (formas básicas, naturaleza, marcas de juego, modelos .glb, pueblos, zonas, mazmorras…).
// Unidades en metros. El terreno está centrado en el origen: x y z van de -tam/2 a tam/2.
(function (raiz) {
  'use strict';

  const FORMATO = 'escenario-3d';
  const VERSION = 1;
  const RPG_BASE = 'https://narcimarquez-eng.github.io/Creador-de-mundos-Rpg/';
  const FOTORREALISMO_DEFECTO = Object.freeze({
    ibl: true, pbr: true, geometria: true, atmosfera: true, post: true,
    csm: true, bloom: true, ssao: false,
    perfil: 'equilibrado', packPbr: 'auto', autoFps: false
  });
  function normalizarFotorrealismo(cfg) {
    if (typeof cfg === 'boolean') {
      return {
        ibl: cfg, pbr: cfg, geometria: cfg, atmosfera: cfg, post: cfg,
        csm: cfg, bloom: cfg, ssao: false,
        perfil: 'equilibrado', packPbr: 'auto', autoFps: false
      };
    }
    const s = cfg && typeof cfg === 'object' ? cfg : {};
    const perfil = ['movil', 'equilibrado', 'cinematografico'].includes(s.perfil) ? s.perfil : 'equilibrado';
    const packPbr = typeof s.packPbr === 'string' && s.packPbr ? s.packPbr : 'auto';
    return {
      ibl: s.ibl !== false, pbr: s.pbr !== false, geometria: s.geometria !== false, atmosfera: s.atmosfera !== false, post: s.post !== false,
      csm: s.csm !== false, bloom: s.bloom !== false, ssao: !!s.ssao,
      perfil, packPbr, autoFps: !!s.autoFps
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Utilidades: azar determinista, ruido, codificación
  // ---------------------------------------------------------------------------
  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function crearAzar(semilla) {
    const r = mulberry32(semilla);
    return {
      next: r,
      range: (a, b) => a + (b - a) * r(),
      int: (a, b) => Math.floor(a + (b - a + 1) * r()),
      pick: arr => arr[Math.floor(r() * arr.length)],
      chance: p => r() < p
    };
  }
  function hashTexto(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const suave = t => t * t * (3 - 2 * t);

  // Ruido de Perlin 2D con semilla
  function crearRuido(semilla) {
    const rng = mulberry32(semilla);
    const perm = new Uint8Array(256);
    for (let i = 0; i < 256; i++) perm[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    function grad(h, x, y) { const g = h & 7; return GX[g] * x + GY[g] * y; }
    function ruido(x, y) {
      const X = Math.floor(x), Y = Math.floor(y);
      const xf = x - X, yf = y - Y;
      const xi = X & 255, yi = Y & 255;
      const u = fade(xf), v = fade(yf);
      const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
      const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
      const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
      return lerp(x1, x2, v) * 1.414; // ~[-1, 1]
    }
    function fbm(x, y, oct, lac, gan) {
      let a = 1, f = 1, s = 0, n = 0;
      for (let o = 0; o < oct; o++) { s += a * ruido(x * f, y * f); n += a; a *= (gan || 0.5); f *= (lac || 2); }
      return s / n;
    }
    function crestas(x, y, oct) {
      let a = 1, f = 1, s = 0, n = 0, peso = 1;
      for (let o = 0; o < oct; o++) {
        let v = 1 - Math.abs(ruido(x * f, y * f));
        v *= v; v *= peso; peso = clamp(v * 2, 0, 1);
        s += a * v; n += a; a *= 0.5; f *= 2.05;
      }
      return s / n; // [0, 1]
    }
    return { ruido, fbm, crestas };
  }

  function bytesABase64(bytes) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    let s = '';
    const trozo = 0x8000;
    for (let i = 0; i < bytes.length; i += trozo) s += String.fromCharCode.apply(null, bytes.subarray(i, i + trozo));
    return btoa(s);
  }
  function base64ABytes(b64) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') { const b = Buffer.from(b64, 'base64'); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice(); }
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const f32ABase64 = a => bytesABase64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  const base64AF32 = b => { const u = base64ABytes(b); return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4).slice(); };

  // ---------------------------------------------------------------------------
  // 2. Materiales del suelo y biomas
  // ---------------------------------------------------------------------------
  // id 0 = automático (según altura, pendiente y bioma)
  const MATERIALES = [
    { id: 0, nombre: 'Automático', color: '#888888' },
    { id: 1, nombre: 'Hierba', color: '#5b8a39' },
    { id: 2, nombre: 'Hierba seca', color: '#9c9a52' },
    { id: 3, nombre: 'Tierra', color: '#7b5b3b' },
    { id: 4, nombre: 'Roca', color: '#7c7873' },
    { id: 5, nombre: 'Arena', color: '#d9c58d' },
    { id: 6, nombre: 'Nieve', color: '#eef2f6' },
    { id: 7, nombre: 'Asfalto', color: '#4a4b4f' },
    { id: 8, nombre: 'Barro', color: '#4f3c2b' },
    { id: 9, nombre: 'Grava', color: '#9d958b' },
    { id: 10, nombre: 'Musgo', color: '#3d5c2b' },
    { id: 11, nombre: 'Ceniza', color: '#34302e' },
    { id: 12, nombre: 'Hielo', color: '#b9d9ea' },
    { id: 13, nombre: 'Baldosa', color: '#b3a48e' },
    // Rocas con foto real (assets/rocas/, las mismas que las rocas 3D): paredes, riscos y cumbres
    { id: 14, nombre: 'Granito', color: '#8a8580', piedra: 'granito' },
    { id: 15, nombre: 'Caliza gris', color: '#a3a19c', piedra: 'gris' },
    { id: 16, nombre: 'Roca con musgo', color: '#6e7357', piedra: 'musgo' },
    { id: 17, nombre: 'Roca en estratos', color: '#9a8a76', piedra: 'estratos' },
    { id: 18, nombre: 'Arenisca ocre', color: '#b48a5e', piedra: 'ocre' },
    { id: 19, nombre: 'Pizarra oscura', color: '#4d4c4f', piedra: 'oscura' }
  ];
  // Roca de las paredes, riscos y laderas de roca: material de una piedra
  const MATERIAL_PIEDRA = { granito: 14, gris: 15, musgo: 16, estratos: 17, ocre: 18, oscura: 19 };
  const ROCAS_PARED = [['auto', 'Según el bioma'], ['mezcla', 'Mezcla de dos (según el bioma)'], ['granito', 'Granito con líquenes'], ['gris', 'Caliza gris'],
    ['musgo', 'Roca con musgo'], ['estratos', 'Roca en estratos'], ['ocre', 'Arenisca ocre'], ['oscura', 'Pizarra oscura'], ['roca', 'Roca genérica (la de antes)']];
  const BIOMAS = {
    templado: { nombre: 'Templado', rocas: ['granito', 'gris'],  bajo: 5, medio: 1, alto: 4, cima: 6, empinado: 4, agua: '#2f6f8f' },
    desierto: { nombre: 'Desierto', rocas: ['ocre', 'estratos'],  bajo: 5, medio: 5, alto: 2, cima: 4, empinado: 4, agua: '#2b8a8f', tintePared: [1.22, 0.86, 0.64] },
    tropical: { nombre: 'Tropical', rocas: ['musgo', 'oscura'],  bajo: 5, medio: 1, alto: 10, cima: 4, empinado: 4, agua: '#1f9fa8', tintePared: [1.05, 0.92, 0.82] },
    nevado: { nombre: 'Nevado', rocas: ['gris', 'granito'],  bajo: 9, medio: 6, alto: 6, cima: 12, empinado: 4, agua: '#3d6f86' },
    volcanico: { nombre: 'Volcánico', rocas: ['oscura', 'gris'],  bajo: 11, medio: 11, alto: 4, cima: 11, empinado: 4, agua: '#4a5a62', tintePared: [0.8, 0.74, 0.7] },
    otono: { nombre: 'Otoñal', rocas: ['estratos', 'musgo'],  bajo: 3, medio: 2, alto: 4, cima: 6, empinado: 4, agua: '#356b7d' }
  };

  // ---------------------------------------------------------------------------
  // 3. Tipos de elemento (registro ampliable)
  // ---------------------------------------------------------------------------
  // Cada tipo: id, nombre, icono, grupo, forma ('punto' o 'area'), props por defecto y campos que se editan en el panel.
  // Campo: { k: 'ruta.de.la.prop', n: 'Nombre', t: 'num'|'rango'|'color'|'bool'|'texto'|'sel'|'glb'|'modelo', min, max, paso, op: [[valor, texto]] }
  const TIPOS = {};
  const GRUPOS = [
    { id: 'basicos', nombre: 'Formas básicas' },
    { id: 'naturaleza', nombre: 'Naturaleza' },
    { id: 'casas', nombre: 'Casas y Pueblos' },
    { id: 'juego', nombre: 'Marcas de juego' },
    { id: 'modelos', nombre: 'Modelos GLB' },
    { id: 'puentes', nombre: 'Puentes' },
    { id: 'rpg', nombre: 'RPG (zonas, mazmorras, enemigos)' }
  ];
  function registrarTipo(def) {
    if (!def || !def.id) throw new Error('Tipo sin id');
    TIPOS[def.id] = Object.assign({ forma: 'punto', grupo: 'basicos', props: {}, campos: [], icono: '•' }, def);
    return TIPOS[def.id];
  }
  const COLOR = (k, n) => ({ k, n: n || 'Color', t: 'color' });
  const NUM = (k, n, min, max, paso) => ({ k, n, t: 'num', min, max, paso: paso || 0.5 });
  // Foto de la biblioteca del Creador de Pueblos (assets/texturas: 'madera/t01', 'piedra/t03'…); '' = solo color
  const TEX = { k: 'textura', n: 'Textura', t: 'textura' };

  registrarTipo({ id: 'caja', nombre: 'Caja', icono: '📦', grupo: 'basicos', props: { ancho: 4, alto: 4, fondo: 4, color: '#ffffff', textura: 'madera/t01' },
    campos: [NUM('ancho', 'Ancho', 0.1, 500), NUM('alto', 'Alto', 0.1, 500), NUM('fondo', 'Fondo', 0.1, 500), TEX, COLOR('color', 'Color (tiñe la textura)')] });
  registrarTipo({ id: 'plataforma', nombre: 'Plataforma', icono: '▬', grupo: 'basicos', props: { ancho: 8, grosor: 1, fondo: 8, color: '#8c7a6b', borde: '#5fa04a' },
    campos: [NUM('ancho', 'Ancho', 0.5, 500), NUM('fondo', 'Fondo', 0.5, 500), NUM('grosor', 'Grosor', 0.1, 50, 0.1),
      { k: 'estilo', n: 'Estilo', t: 'sel', op: [['color', 'Caja de colores'], ['islote', 'Islote de roca con césped'], ['piedra', 'Piedra plana'], ['madera', 'Tablones de madera']] },
      { k: 'piedra', n: 'Piedra (islote y piedra)', t: 'sel', op: [['granito', 'Granito con líquenes'], ['gris', 'Caliza gris'], ['musgo', 'Con musgo'], ['estratos', 'En estratos'], ['ocre', 'Arenisca ocre'], ['oscura', 'Pizarra oscura']] },
      TEX, COLOR('color', 'Color'), COLOR('borde', 'Color de arriba')] });
  registrarTipo({ id: 'rampa', nombre: 'Rampa', icono: '◢', grupo: 'basicos', props: { ancho: 8, alto: 3, largo: 12, color: '#9a8f80' },
    campos: [NUM('ancho', 'Ancho', 0.5, 200), NUM('alto', 'Alto', 0.1, 100), NUM('largo', 'Largo', 0.5, 300), TEX, COLOR('color')] });
  registrarTipo({ id: 'cilindro', nombre: 'Cilindro', icono: '⬭', grupo: 'basicos', props: { radio: 2, alto: 6, color: '#a0a4a8' },
    campos: [NUM('radio', 'Radio', 0.1, 200), NUM('alto', 'Alto', 0.1, 500), TEX, COLOR('color')] });
  registrarTipo({ id: 'esfera', nombre: 'Esfera', icono: '⚪', grupo: 'basicos', props: { radio: 3, color: '#c9b37a' },
    campos: [NUM('radio', 'Radio', 0.1, 200), COLOR('color')] });
  registrarTipo({ id: 'muro', nombre: 'Muro', icono: '🧱', grupo: 'basicos', props: { largo: 20, alto: 4, grosor: 1.2, color: '#ffffff', textura: 'piedra/t01' },
    campos: [NUM('largo', 'Largo', 0.5, 500), NUM('alto', 'Alto', 0.1, 100), NUM('grosor', 'Grosor', 0.1, 20, 0.1), TEX, COLOR('color', 'Color (tiñe la textura)')] });

  // Árboles con modelo .glb (glb/arboles/, preparados con tools/preparar-arboles.mjs). alto: altura del modelo en m.
  // sencillo: especie dibujada por código que los sustituye si se desactivan los árboles realistas.
  const ARBOLES_GLB = {
    liquidambar: { nombre: 'Liquidámbar', archivo: 'glb/arboles/liquidambar.glb', alto: 17.7, sencillo: 'roble' },
    pinsapo: { nombre: 'Pinsapo', archivo: 'glb/arboles/pinsapo.glb', alto: 19.3, sencillo: 'abeto' },
    pino_pinonero: { nombre: 'Pino piñonero', archivo: 'glb/arboles/pino_pinonero.glb', alto: 13.7, sencillo: 'pino' },
    palmera_datilera: { nombre: 'Palmera datilera', archivo: 'glb/arboles/palmera_datilera.glb', alto: 13.6, sencillo: 'palmera' }
  };
  const ARBOLES_EZ = {
    cerezo: { nombre: 'Cerezo en flor (Sakura)', ezTree: 'cerezo', alto: 11.5, sencillo: 'cerezo_sencillo' },
    almendro: { nombre: 'Almendro en flor', ezTree: 'almendro', alto: 9.6, sencillo: 'almendro_sencillo' },
    roble_real: { nombre: 'Roble monumental', ezTree: 'roble_real', alto: 16.5, sencillo: 'roble' },
    abedul_real: { nombre: 'Abedul blanco', ezTree: 'abedul_real', alto: 15.2, sencillo: 'abedul' },
    sauce_lloron: { nombre: 'Sauce llorón', ezTree: 'sauce_lloron', alto: 13.8, sencillo: 'sauce_sencillo' },
    arce_rojo: { nombre: 'Arce rojo (Otoño)', ezTree: 'arce_rojo', alto: 11.4, sencillo: 'arce_sencillo' },
    olivo: { nombre: 'Olivo centenario', ezTree: 'olivo', alto: 7.8, sencillo: 'olivo_sencillo' },
    cipres: { nombre: 'Ciprés mediterráneo', ezTree: 'cipres', alto: 15.8, sencillo: 'cipres_sencillo' }
  };
  function registrarArbolGlb(id, def) { ARBOLES_GLB[id] = def; ESPECIES.splice(ESPECIES.length - 1, 0, [id, def.nombre + ' (modelo)']); }
  // Mezcla de especies de «mixto» según el bioma: realistas y, si están desactivadas, sencillas
  const MEZCLA_BIOMA = {
    templado: ['liquidambar', 'pinsapo', 'pino_pinonero'], desierto: ['palmera_datilera', 'cactus', 'seco'], tropical: ['palmera_datilera'],
    nevado: ['pinsapo', 'abeto'], volcanico: ['seco', 'pino_pinonero'], otono: ['liquidambar', 'abedul', 'seco']
  };
  const ESPECIES = Object.entries(ARBOLES_GLB).map(([k, v]) => [k, v.nombre + ' (modelo)'])
    .concat(Object.entries(ARBOLES_EZ).map(([k, v]) => [k, v.nombre + ' (EZ-Tree PBR)']))
    .concat([['roble', 'Roble sencillo'], ['pino', 'Pino sencillo'], ['abeto', 'Abeto sencillo'], ['palmera', 'Palmera sencilla'], ['abedul', 'Abedul sencillo'], ['seco', 'Árbol seco'], ['cactus', 'Cactus'], ['mixto', 'Mezcla según el bioma']]);
  registrarTipo({ id: 'arbol', nombre: 'Árbol', icono: '🌳', grupo: 'naturaleza', props: { especie: 'liquidambar', alto: 0, semilla: 0, variacion: 0.7 },
    campos: [
      { k: 'especie', n: 'Especie', t: 'sel', op: ESPECIES.filter(e => e[0] !== 'mixto') },
      NUM('alto', 'Altura (m, 0 = la del modelo)', 0, 60),
      NUM('semilla', 'Semilla de forma (0 = automática)', 0, 99999, 1),
      NUM('variacion', 'Aleatoriedad (ramas, inclinación y color)', 0, 1, 0.05)
    ] });
  // Rocas: forma (js/rocas.js la hace por código) y foto de piedra (assets/rocas/). El color tiñe la foto (el gris la deja igual).
  const FORMAS_ROCA = [['variada', 'Variadas'], ['canto', 'Canto rodado'], ['losa', 'Losa'], ['bloque', 'Bloque fracturado'], ['aguja', 'Aguja'], ['partida', 'Roca partida']];
  const PIEDRAS = [['mezcla', 'Mezcla'], ['granito', 'Granito con líquenes'], ['gris', 'Caliza gris'], ['musgo', 'Con musgo'], ['estratos', 'En estratos'], ['ocre', 'Arenisca ocre'], ['oscura', 'Pizarra oscura']];
  registrarTipo({ id: 'roca', nombre: 'Roca', icono: '🪨', grupo: 'naturaleza', props: { tam: 3, color: '#7d7a74', forma: 'variada', piedra: 'mezcla' },
    campos: [NUM('tam', 'Tamaño', 0.2, 100), { k: 'forma', n: 'Forma', t: 'sel', op: FORMAS_ROCA }, { k: 'piedra', n: 'Piedra', t: 'sel', op: PIEDRAS }, COLOR('color', 'Tinte')] });
  registrarTipo({ id: 'bosque', nombre: 'Bosque (área)', icono: '🌲', grupo: 'naturaleza', forma: 'area', radioDefecto: 40,
    props: { radio: 40, especie: 'mixto', densidad: 6, tamano: 1, altoMin: 6, altoMax: 13, rocas: 0.15, holgura: 0, sotobosque: 'natural', densidadSoto: 0.6, variacion: 0.75, semilla: 1 },
    campos: [NUM('radio', 'Radio', 5, 2000, 1), { k: 'especie', n: 'Especie', t: 'sel', op: ESPECIES }, NUM('densidad', 'Árboles cada 1000 m²', 0.2, 40, 0.2),
      NUM('tamano', 'Tamaño de los árboles con modelo (×)', 0.3, 3, 0.05),
      NUM('altoMin', 'Altura mínima (sencillos)', 1, 60), NUM('altoMax', 'Altura máxima (sencillos)', 1, 60), NUM('rocas', 'Rocas (proporción)', 0, 1, 0.05),
      NUM('holgura', 'Espacio libre junto a los caminos (m)', 0, 40, 0.5),
      // Sotobosque: lo que crece bajo los árboles (js/pradera.js). «Natural»: hierba de sombra, menos flores y una orla de hierba alta en el borde
      { k: 'sotobosque', n: 'Sotobosque', t: 'sel', op: [['natural', 'Natural (hierba de sombra y orla)'], ['hierba', 'Hierba'], ['hierbaAlta', 'Hierba alta'], ['flores', 'Flores'], ['prado', 'Como el prado de fuera'], ['nada', 'Suelo limpio']] },
      NUM('densidadSoto', 'Densidad del sotobosque', 0, 1, 0.05),
      NUM('variacion', 'Aleatoriedad (formas, inclinación y color)', 0, 1, 0.05),
      NUM('semilla', 'Semilla', 1, 99999, 1)] });
  registrarTipo({ id: 'rocas', nombre: 'Pedregal (área)', icono: '⛰', grupo: 'naturaleza', forma: 'area', radioDefecto: 25,
    props: { radio: 25, cantidad: 30, tamMin: 0.6, tamMax: 4, color: '#7d7a74', forma: 'variada', piedra: 'mezcla', semilla: 1 },
    campos: [NUM('radio', 'Radio', 2, 1000, 1), NUM('cantidad', 'Cantidad', 1, 600, 1), NUM('tamMin', 'Tamaño mínimo', 0.1, 50, 0.1), NUM('tamMax', 'Tamaño máximo', 0.1, 80, 0.1),
      { k: 'forma', n: 'Formas', t: 'sel', op: FORMAS_ROCA }, { k: 'piedra', n: 'Piedra', t: 'sel', op: PIEDRAS }, COLOR('color', 'Tinte'), NUM('semilla', 'Semilla', 1, 99999, 1)] });
  registrarTipo({ id: 'riscos', nombre: 'Riscos (área)', icono: '🪨', grupo: 'naturaleza', forma: 'area', radioDefecto: 60,
    props: { radio: 60, cantidad: 12, altoMin: 6, altoMax: 22, piedra: 'auto', pendiente: true, semilla: 1 },
    campos: [NUM('radio', 'Radio', 5, 2000, 1), NUM('cantidad', 'Riscos', 1, 200, 1), NUM('altoMin', 'Altura mínima (m)', 1, 120, 0.5), NUM('altoMax', 'Altura máxima (m)', 1, 160, 0.5),
      { k: 'piedra', n: 'Piedra', t: 'sel', op: [['auto', 'La de las paredes del terreno']].concat(PIEDRAS.filter(q => q[0] !== 'mezcla')).concat([['mezcla', 'Mezcla']]) },
      { k: 'pendiente', n: 'En las laderas empinadas y cumbres', t: 'bool' }, NUM('semilla', 'Semilla', 1, 99999, 1)] });
  // Lámina de agua rectangular a una altura dada (pozas, ríos encajados en un cañón…): solo se ve donde el suelo queda por debajo
  registrarTipo({ id: 'agua', nombre: 'Lámina de agua', icono: '🌊', grupo: 'naturaleza', props: { ancho: 20, largo: 20, color: '#2f6f8f', corriente: 0 },
    campos: [NUM('ancho', 'Ancho', 1, 2000), NUM('largo', 'Largo', 1, 2000), COLOR('color', 'Color del agua'), NUM('corriente', 'Corriente (0 = quieta)', 0, 3, 0.1)] });
  registrarTipo({ id: 'lago', nombre: 'Lago (área)', icono: '💧', grupo: 'naturaleza', forma: 'area', radioDefecto: 30,
    props: { radio: 30, nivel: 0, color: '#2f6f8f', excavar: true, forma: 1 },
    campos: [NUM('radio', 'Radio', 3, 2000, 1), NUM('nivel', 'Altura del agua (sobre el suelo del centro)', -20, 20, 0.1), COLOR('color', 'Color del agua'),
      NUM('forma', 'Semilla de la forma de la orilla', 1, 99999, 1)] });

  // Puentes (.glb del Creador de Pueblos y del puerto de Riotinto/Odiel). Todos cruzan a lo largo de su eje X local.
  // vano: largo del modelo (m); calzada: ancho transitable; extremo / centro: altura del tablero en los extremos y en
  // el centro sobre su base; rampa: hace falta subir el camino hasta el tablero.
  const PUENTES = {
    romano: { nombre: 'Romano de dos arcos', archivo: 'glb/puente0.glb', vano: 16.07, calzada: 3.12, extremo: 3.63, centro: 4.1 },
    torreon: { nombre: 'Medieval con torreón', archivo: 'glb/puente1.glb', vano: 22, calzada: 2.72, extremo: 0.91, centro: 3.31 },
    madera: { nombre: 'Madera con arcos', archivo: 'glb/puente3.glb', vano: 11.49, calzada: 2.96, extremo: 1.18, centro: 2.0 },
    riotinto: { nombre: 'Muelle de Riotinto (Odiel)', archivo: 'glb/muelle_riotinto_odiel_juego_web.glb', vano: 16.2, calzada: 3.6, extremo: 2.26, centro: 2.26 },
    muelle: { nombre: 'Muelle recto de hierro', archivo: 'glb/muelle_recto_juego_web.glb', vano: 12.2, calzada: 3.6, extremo: 2.26, centro: 2.26 }
  };
  registrarTipo({ id: 'puente', nombre: 'Puente', icono: '🌉', grupo: 'puentes', props: { modelo: 'romano', largo: 0, ancho: 0, camino: '' },
    campos: [{ k: 'modelo', n: 'Modelo', t: 'sel', op: Object.entries(PUENTES).map(([k, v]) => [k, v.nombre]) },
      NUM('largo', 'Largo (m, 0 = el del modelo)', 0, 200, 0.5), NUM('ancho', 'Ancho de la calzada (m, 0 = el del modelo)', 0, 40, 0.5)] });

  // Catálogo completo de casas del Creador de Pueblos elegibles directamente desde Colocar (GLB, andaluzas, madera artesanal y piedra)
  const CASAS_PUEBLO = {
    casa_entramado:    { nombre: 'Casa de entramado',     corto: 'Entramado',      icono: '🏡', categoria: 'glb',      motor: 'glb',    huella: [7.4, 8.0],   alto: 9.4,  desc: 'Medieval con vigas de madera, fachada pintada y tejado personalizable' },
    cabana:            { nombre: 'Cabaña de troncos',     corto: 'Cabaña troncos', icono: '🛖', categoria: 'glb',      motor: 'glb',    huella: [8.7, 8.1],   alto: 6.0,  desc: 'Cabaña robusta de troncos con zócalo de piedra y tejado rústico' },
    casa_andaluza_5v:  { nombre: 'Casa andaluza (5 vent.)', corto: 'Andaluza 5V',  icono: '🏘', categoria: 'andaluza', motor: 'glb',    huella: [8.2, 6.4],   alto: 6.8,  desc: 'Casa blanca encalada con rejas, teja árabe y macetas' },
    casa_andaluza_5v_b:{ nombre: 'Casa andaluza (patio)', corto: 'Andaluza B',     icono: '🏠', categoria: 'andaluza', motor: 'glb',    huella: [8.2, 6.4],   alto: 6.8,  desc: 'Variante andaluza encalada con huecos asimétricos y espejo' },
    casa_rustica:      { nombre: 'Casa rústica buganvilla', corto: 'Rústica flor', icono: '🌺', categoria: 'andaluza', motor: 'glb',    huella: [9.4, 8.6],   alto: 7.2,  desc: 'Casa mediterránea con buganvilla trepadora, geranios y macetas' },
    casa_dos_plantas:  { nombre: 'Casona andaluza 2 pl.', corto: 'Andaluza 2P',    icono: '🏛', categoria: 'andaluza', motor: 'glb',    huella: [12.2, 12.2], alto: 10.2, desc: 'Casa señorial andaluza de dos plantas con balcones de forja' },
    madera_cabana:     { nombre: 'Cabaña artesanal',      corto: 'Cabaña madera',  icono: '🪵', categoria: 'madera',   motor: 'madera', huella: [7.6, 6.6],   alto: 5.4,  desc: 'Tablón artesanal con chimenea, leñera, barril y piedra de afilar' },
    madera_piedra:     { nombre: 'Casa zócalo piedra',    corto: 'Zócalo piedra',  icono: '🧱', categoria: 'madera',   motor: 'madera', huella: [7.8, 6.6],   alto: 5.8,  desc: 'Base alta de mampostería y planta superior de tablones' },
    madera_taller:     { nombre: 'Taller / Herrería',     corto: 'Taller madera',  icono: '⚒',  categoria: 'madera',   motor: 'madera', huella: [9.4, 7.2],   alto: 5.6,  desc: 'Edificio ancho de oficio con portón, ventanas dobles y cobertizo' },
    madera_choza:      { nombre: 'Choza rural',           corto: 'Choza rural',    icono: '🏕', categoria: 'madera',   motor: 'madera', huella: [5.4, 5.0],   alto: 4.2,  desc: 'Pequeña vivienda rústica de bosque o frontera' },
    madera_rota:       { nombre: 'Cabaña abandonada',     corto: 'Abandonada',     icono: '🏚', categoria: 'madera',   motor: 'madera', huella: [7.6, 6.6],   alto: 5.2,  desc: 'Cabaña envejecida con tablones rotos y fachada deteriorada' },
    piedra_aldeana:    { nombre: 'Casa de piedra aldeana',corto: 'Piedra aldeana', icono: '🏠', categoria: 'piedra',   motor: 'piedra', huella: [8.4, 7.2],   alto: 7.4,  desc: 'Casa de mampostería con aleros de madera, chimenea y ventanas cálidas' },
    piedra_senorial:   { nombre: 'Posada / Casona',       corto: 'Posada señorial',icono: '🏨', categoria: 'piedra',   motor: 'piedra', huella: [11.2, 8.8],  alto: 10.6, desc: 'Edificio de dos plantas con balcón de madera, arcos y cartel de posada' },
    piedra_torre:      { nombre: 'Casa torre medieval',   corto: 'Torre medieval', icono: '🏰', categoria: 'piedra',   motor: 'piedra', huella: [7.2, 7.2],   alto: 13.8, desc: 'Vivienda fortificada de piedra con almenas y aguja de pizarra' },
    piedra_enana:      { nombre: 'Casa enana de granito', corto: 'Casa enana',     icono: '⛏',  categoria: 'piedra',   motor: 'piedra', huella: [9.2, 7.8],   alto: 6.8,  desc: 'Construcción sólida de sillería biselada con remates de bronce y hogar' }
  };
  const MODELOS_CASA_PUEBLO = Object.entries(CASAS_PUEBLO).map(([k, v]) => [k, v.nombre]);
  const OP_TEJADO_CASA = [['', 'Automático (según variante)'], ['t01', 'Teja árabe roja'], ['t02', 'Pizarra oscura'], ['t03', 'Tablillas madera'], ['t04', 'Teja con musgo'], ['t06', 'Teja gris'], ['t07', 'Paja rural'], ['t08', 'Teja plana'], ['t09', 'Escamas barro'], ['t10', 'Losas con liquen']];
  const OP_PIEDRA_CASA = [['', 'Automática (según variante)'], ['t01', 'Mampostería'], ['t02', 'Sillar claro'], ['t03', 'Pizarra apilada'], ['t04', 'Arenisca'], ['t05', 'Cantos'], ['t06', 'Sillar oscuro'], ['t07', 'Encalado'], ['t08', 'Granito'], ['t09', 'Travertino'], ['t10', 'Piedra y ladrillo']];
  const OP_MADERA_CASA = [['', 'Automática (según variante)'], ['t01', 'Tablón con nudos'], ['t02', 'Troncos'], ['t03', 'Tablón gris'], ['t04', 'Tablón con musgo'], ['t05', 'Viga oscura'], ['t06', 'Pino'], ['t07', 'Tablón claro'], ['t08', 'Corteza'], ['t09', 'Tablón tallado'], ['t10', 'Tablón quemado']];

  registrarTipo({ id: 'casa_pueblo', nombre: 'Casa del pueblo', icono: '🏡', grupo: 'casas',
    props: { modelo: 'casa_entramado', variante: 0, espejo: false, tejado: '', piedra: '', madera: '', plantas: 2, semilla: 1, aleatorio: true, huella: [7.4, 8.0] },
    campos: [
      { k: 'modelo', n: 'Modelo de casa', t: 'sel', op: MODELOS_CASA_PUEBLO },
      { k: 'variante', n: 'Variante de textura y color', t: 'rango', min: 0, max: 11, paso: 1 },
      { k: 'espejo', n: 'Invertir en espejo', t: 'bool' },
      { k: 'tejado', n: 'Tejado (sobrescribir)', t: 'sel', op: OP_TEJADO_CASA },
      { k: 'piedra', n: 'Piedra / zócalo', t: 'sel', op: OP_PIEDRA_CASA },
      { k: 'madera', n: 'Madera / vigas', t: 'sel', op: OP_MADERA_CASA },
      { k: 'plantas', n: 'Plantas (casas de piedra)', t: 'rango', min: 1, max: 3, paso: 1 },
      { k: 'aleatorio', n: 'Variar textura y giro al colocar', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });

  // Casa sencilla de sólido exacto (paredes de foto y azotea plana o tejado a dos aguas): la usan los tejados del nivel
  // de plataformas, que el juego necesita para chocar. ancho: su X local; fondo: su Z local; alto: hasta el alero.
  // Con tejado 'dos_aguas', la cumbrera va a lo largo del ancho, a altoTejado m sobre el alero.
  registrarTipo({ id: 'casa', nombre: 'Casa (sólido)', icono: '🏠', grupo: 'casas', props: { ancho: 6, fondo: 6, alto: 4, tejado: 'plano', altoTejado: 2, pared: 'piedra/t07', cubierta: 'tejados/t01' },
    campos: [NUM('ancho', 'Ancho', 1, 60, 0.1), NUM('fondo', 'Fondo', 1, 60, 0.1), NUM('alto', 'Alto (hasta el alero)', 0.5, 40, 0.1),
      { k: 'tejado', n: 'Tejado', t: 'sel', op: [['plano', 'Azotea plana'], ['dos_aguas', 'A dos aguas']] }, NUM('altoTejado', 'Alto del tejado (dos aguas)', 0.3, 12, 0.1)] });
  // Cascada: salto parabólico 3D de ancho × alto con rocas aleatorias del color de la montaña, texturas de agua/roca (incl. Poly Haven), poza y bruma
  registrarTipo({ id: 'cascada', nombre: 'Cascada', icono: '💦', grupo: 'naturaleza',
    props: {
      ancho: 5, alto: 10, salto: 2.2, color: '#2c6c7a', estiloAgua: 'cristalina', aguaPolyHaven: '',
      rocas: true, rocaModo: 'montana', piedra: 'auto', rocaPolyHaven: '',
      cantidadRocas: 16, tamMinRocas: 0.75, tamMaxRocas: 2.6, distribucionRocas: 'natural', dispersionRocas: 1.0,
      bruma: 0.85, poza: true, lava: false, semilla: 1
    },
    campos: [
      NUM('ancho', 'Ancho', 0.5, 60, 0.1),
      NUM('alto', 'Alto', 0.5, 200, 0.1),
      NUM('salto', 'Salto hacia delante (m)', 0.4, 20, 0.1),
      { k: 'estiloAgua', n: 'Textura / estilo de agua', t: 'sel', op: [
        ['cristalina', 'Cristalina (destellos y velos)'],
        ['espumosa', 'Espumosa (rápidos blancos)'],
        ['turquesa', 'Turquesa mineral'],
        ['esmeralda', 'Esmeralda de bosque'],
        ['oscura', 'Torrente de roca oscura'],
        ['termal', 'Aguas termales (vapor claro)'],
        ['hielo', 'Glaciar / deshielo'],
        ['lava', 'Lava incandescente']
      ] },
      COLOR('color', 'Color base del agua'),
      NUM('bruma', 'Bruma y espuma', 0, 1, 0.05),
      { k: 'poza', n: 'Poza con espuma al pie', t: 'bool' },
      { k: 'rocas', n: 'Rocas húmedas en la cascada', t: 'bool' },
      { k: 'rocaModo', n: 'Material de las rocas', t: 'sel', op: [
        ['montana', 'Color y piedra de la montaña'],
        ['piedra', 'Piedra local elegida'],
        ['polyhaven', 'Poly Haven PBR (cualquiera)']
      ] },
      { k: 'piedra', n: 'Textura de piedra local', t: 'sel', op: [['auto', 'La de la montaña']].concat(PIEDRAS) },
      NUM('cantidadRocas', 'Cantidad de rocas', 0, 40, 1),
      NUM('tamMinRocas', 'Tamaño mínimo rocas (m)', 0.35, 4.0, 0.05),
      NUM('tamMaxRocas', 'Tamaño máximo rocas (m)', 0.6, 7.0, 0.05),
      { k: 'distribucionRocas', n: 'Distribución de rocas', t: 'sel', op: [
        ['natural', 'Natural (bordes, salientes y poza)'],
        ['bordes', 'Enmarcando los bordes'],
        ['escalonada', 'Escalonada en terrazas'],
        ['caotica', 'Caótica / desprendimiento']
      ] },
      NUM('dispersionRocas', 'Dispersión de rocas', 0.4, 2.2, 0.05),
      NUM('semilla', 'Semilla aleatoria', 1, 99999, 1),
      { k: 'lava', n: 'Cascada de lava', t: 'bool' }
    ] });
  // Cueva transitable multi-bóveda: boca en +z local perforada dentro de una ladera/montaña, 1–6 bóvedas configurables, estilo Moria, columnas, detalles de pared, antorchas reales, gotas y Poly Haven PBR
  registrarTipo({ id: 'cueva', nombre: 'Cueva transitable', icono: '🕳', grupo: 'naturaleza',
    props: {
      ancho: 6.5, alto: 5.0, fondo: 20, numBovedas: 4, bovedas: null, tunel: false,
      perfilBoveda: 'organica',
      paredModo: 'polyhaven', piedra: 'auto', paredPolyHaven: 'rock_wall_04',
      suelo: 'empedrado', sueloPolyHaven: 'floor_tiles_06', escalaTex: 3.2,
      columnas: 'templo', densidadColumnas: 0.7, columnaPolyHaven: '',
      detallesPared: 'santuario', detallePolyHaven: '',
      estalactitas: true, gotas: true, intensidadGotas: 0.55,
      hierbas: true, densidadHierbas: 0.75,
      puentesAbismo: true,
      iluminacion: 'antorchas',
      luzPuerta: 1.25, alcanceLuzPuerta: 32, hazPuerta: true,
      intensidadAntorchas: 1.0, alcanceAntorchas: 1.0, densidadAntorchas: 1.0,
      luzAmbienteCueva: 0.06,
      semilla: 1
    },
    campos: [
      NUM('numBovedas', 'Número de bóvedas', 1, 6, 1),
      { k: 'perfilBoveda', n: 'Arquitectura de bóveda', t: 'sel', op: [
        ['organica', 'Caverna natural orgánica'],
        ['ojival', 'Bóveda ojival apuntada'],
        ['moria', 'Salas de Moria (tallada monumental)']
      ] },
      NUM('ancho', 'Ancho de la boca (m)', 3, 28, 0.2),
      NUM('alto', 'Alto de la boca (m)', 2.5, 22, 0.2),
      { k: 'tunel', n: 'Túnel pasante (salida trasera)', t: 'bool' },
      { k: 'paredModo', n: 'Material de paredes', t: 'sel', op: [['polyhaven', 'Poly Haven PBR (cualquiera)'], ['piedra', 'Piedra local del bioma']] },
      { k: 'piedra', n: 'Piedra local', t: 'sel', op: [['auto', 'La del bioma']].concat(PIEDRAS.filter(q => q[0] !== 'mezcla')) },
      { k: 'suelo', n: 'Suelo interior', t: 'sel', op: [
        ['empedrado', 'Senda empedrada (camino)'],
        ['lajas', 'Lajas irregulares de piedra'],
        ['grava', 'Camino de grava'],
        ['tierra_piedras', 'Camino de tierra y piedras'],
        ['rocas_sueltas', 'Rocas y gravilla'],
        ['losas_enanas', 'Losas desgastadas (Moria)'],
        ['adoquin', 'Adoquín (camino)'],
        ['baldosas', 'Baldosas agrietadas'],
        ['natural', 'Roca natural'],
        ['tierra', 'Tierra húmeda y cascotes'],
        ['marmol', 'Mármol de santuario'],
        ['agua', 'Agua somera / gruta'],
        ['abismo_viaducto', 'Abismo con viaducto de piedra'],
        ['abismo_colgante', 'Abismo con puente colgante'],
        ['abismo_hierro', 'Abismo con pasarela de hierro'],
        ['polyhaven', 'Poly Haven PBR (cualquiera)']
      ] },
      { k: 'columnas', n: 'Columnas interiores', t: 'sel', op: [
        ['ninguna', 'Sin columnas'],
        ['pilares_roca', 'Pilares naturales de roca'],
        ['templo', 'Columnas talladas de templo'],
        ['moria', 'Pilares monumentales de Moria'],
        ['ruinas', 'Columnas en ruinas (algunas rotas)'],
        ['mixto', 'Mixto (templo en losas, roca en natural)']
      ] },
      NUM('densidadColumnas', 'Densidad de columnas', 0.2, 1.0, 0.1),
      { k: 'detallesPared', n: 'Detalles en paredes', t: 'sel', op: [
        ['ninguno', 'Sin detalles extra'],
        ['arcos_costilla', 'Arcos fajones y pilastras'],
        ['hornacinas', 'Hornacinas, cornisas y relieves'],
        ['raices_cristales', 'Estratos, raíces y vetas de cristal'],
        ['santuario', 'Santuario completo (arcos + hornacinas + braseros)'],
        ['moria', 'Moria (nervaduras ojivales + frisos enanos + braseros)']
      ] },
      NUM('escalaTex', 'Escala textura (m)', 1, 12, 0.2),
      { k: 'estalactitas', n: 'Estalactitas y estalagmitas', t: 'bool' },
      { k: 'gotas', n: 'Gotas de agua cayendo del techo', t: 'bool' },
      NUM('intensidadGotas', 'Cantidad de gotas', 0.1, 1.5, 0.05),
      { k: 'hierbas', n: 'Hierbas, helechos y musgo en cueva', t: 'bool' },
      NUM('densidadHierbas', 'Densidad de flora interior', 0.1, 1.6, 0.05),
      { k: 'puentesAbismo', n: 'Puentes con abismo aleatorios', t: 'bool' },
      { k: 'iluminacion', n: 'Iluminación interior', t: 'sel', op: [
        ['antorchas', 'Antorchas reales + luz desde la puerta'],
        ['braseros_moria', 'Braseros de Moria + luz desde la puerta'],
        ['puerta', 'Solo luz desde la puerta'],
        ['cristales', 'Cristales luminosos + luz desde la puerta'],
        ['natural', 'Penumbra natural'],
        ['oscura', 'Cueva oscura (sin fuentes)']
      ] },
      NUM('luzPuerta', 'Luz desde la puerta', 0, 2.5, 0.05),
      NUM('alcanceLuzPuerta', 'Alcance luz de puerta (m)', 6, 85, 1),
      { k: 'hazPuerta', n: 'Haz de luz entrando por la puerta', t: 'bool' },
      NUM('intensidadAntorchas', 'Intensidad antorchas / braseros', 0, 2.5, 0.05),
      NUM('alcanceAntorchas', 'Alcance de antorchas', 0.4, 2.2, 0.05),
      NUM('densidadAntorchas', 'Cantidad de antorchas', 0.25, 2.0, 0.05),
      NUM('luzAmbienteCueva', 'Relleno ambiental interior', 0, 1.5, 0.05),
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Antorcha / Brasero real con llama volumétrica animada, brasas, chispas y luz parpadeante
  registrarTipo({ id: 'antorcha', nombre: 'Antorcha / Brasero real', icono: '🔥', grupo: 'juego',
    props: { estilo: 'pie', colorLlama: '#ff8a24', tam: 1.0, intensidad: 6.5, alcance: 26, chispas: true },
    campos: [
      { k: 'estilo', n: 'Tipo de soporte', t: 'sel', op: [
        ['pie', 'Antorcha de pie en hierro forjado'],
        ['pared', 'Antorcha de muro con soporte'],
        ['brasero', 'Brasero enano de hierro (Moria)'],
        ['pilar_moria', 'Brasero sobre pedestal tallado']
      ] },
      COLOR('colorLlama', 'Color del fuego'),
      NUM('tam', 'Tamaño', 0.4, 3.0, 0.05),
      NUM('intensidad', 'Intensidad de luz', 0, 30, 0.5),
      NUM('alcance', 'Alcance de luz (m)', 4, 80, 1),
      { k: 'chispas', n: 'Chispas ascendentes', t: 'bool' }
    ] });
  // Arco natural de roca: formación 3D esculpida transitable tanto por debajo como por encima
  registrarTipo({ id: 'arco_roca', nombre: 'Arco natural de roca', icono: '🪨', grupo: 'naturaleza',
    props: { vano: 16, alto: 10, grosor: 4.5, espesor: 2.6, piedra: 'auto', polyHaven: '', musgo: true, semilla: 1 },
    campos: [NUM('vano', 'Luz del arco (m)', 6, 60, 0.5), NUM('alto', 'Altura libre bajo el arco (m)', 3, 40, 0.2),
      NUM('grosor', 'Ancho del puente (m)', 1.8, 18, 0.2), NUM('espesor', 'Espesor en la clave (m)', 1, 10, 0.1),
      { k: 'piedra', n: 'Piedra', t: 'sel', op: [['auto', 'La del bioma']].concat(PIEDRAS.filter(q => q[0] !== 'mezcla')) },
      { k: 'musgo', n: 'Hierba / musgo en lo alto', t: 'bool' }, NUM('semilla', 'Semilla', 1, 99999, 1)] });
  // Puerta monumental interactiva (Puertas de Durin, portón enano, verja levadiza de fortaleza o portón de roble)
  registrarTipo({ id: 'puerta_monumental', nombre: 'Puerta monumental', icono: '🚪', grupo: 'basicos',
    props: {
      estilo: 'durin', ancho: 6.5, alto: 7.8, grosor: 2.2,
      piedra: 'auto', marcoPolyHaven: '', hojaPolyHaven: '',
      modoApertura: 'manual', abierta: false, velocidad: 0.9,
      runasBrillo: 1.35, antorchas: true, sonido: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Estilo arquitectónico', t: 'sel', op: [
        ['durin', 'Puertas de Durin (runas de mithril)'],
        ['enana', 'Portón enano de piedra y bronce'],
        ['fortaleza', 'Verja levadiza de fortaleza'],
        ['madera', 'Portón de roble y hierro']
      ] },
      NUM('ancho', 'Ancho del vano (m)', 2.4, 24, 0.2),
      NUM('alto', 'Alto del vano (m)', 2.6, 26, 0.2),
      NUM('grosor', 'Grosor del muro (m)', 0.8, 8.0, 0.1),
      { k: 'modoApertura', n: 'Modo de apertura', t: 'sel', op: [
        ['manual', 'Manual (tecla E / botón al acercarse)'],
        ['automatica', 'Automática por proximidad'],
        ['cerrada', 'Sellada (permanece fija)']
      ] },
      { k: 'abierta', n: 'Empezar abierta', t: 'bool' },
      NUM('velocidad', 'Velocidad de apertura', 0.25, 2.8, 0.05),
      NUM('runasBrillo', 'Brillo de runas (Durin)', 0, 2.8, 0.05),
      { k: 'piedra', n: 'Piedra del marco', t: 'sel', op: [['auto', 'La del bioma']].concat(PIEDRAS.filter(q => q[0] !== 'mezcla')) },
      { k: 'antorchas', n: 'Braseros / antorchas laterales', t: 'bool' },
      { k: 'sonido', n: 'Sonido de apertura', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Puente colgante y viaducto arqueado 3D transitable (cuerda y tablones, viaducto enano de piedra o pasarela de hierro)
  registrarTipo({ id: 'puente_colgante', nombre: 'Puente colgante', icono: '🌉', grupo: 'puentes',
    props: {
      estilo: 'cuerda', ancho: 3.4, largo: 22, flecha: 1.8,
      maderaPolyHaven: 'dark_wood', piedraPolyHaven: '',
      antorchas: true, balanceo: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Estilo de puente', t: 'sel', op: [
        ['cuerda', 'Puente colgante de cuerda y tablones'],
        ['piedra_enana', 'Viaducto arqueado enano (piedra)'],
        ['hierro', 'Pasarela colgante de hierro']
      ] },
      NUM('largo', 'Largo del vano (m)', 6, 120, 0.5),
      NUM('ancho', 'Ancho del tablero (m)', 1.8, 12, 0.2),
      NUM('flecha', 'Curvatura / flecha (m)', 0.2, 6.5, 0.1),
      { k: 'antorchas', n: 'Antorchas / braseros en entradas', t: 'bool' },
      { k: 'balanceo', n: 'Balanceo suave con el viento', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Hoguera viva de campamento, brasero de piedra o gran pira (llamas, chispas, humo, caldero, asientos y crepitar)
  registrarTipo({ id: 'hoguera', nombre: 'Hoguera / Campamento', icono: '🔥', grupo: 'juego',
    props: {
      estilo: 'campamento', tam: 1.15, colorLlama: '#ff7a1c',
      intensidad: 11, alcance: 28, caldero: true, asientos: true, humo: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Estilo de hoguera', t: 'sel', op: [
        ['campamento', 'Hoguera de campamento (piedras y leña)'],
        ['brasero_piedra', 'Brasero circular de piedra tallada'],
        ['gran_pira', 'Gran pira de señales']
      ] },
      NUM('tam', 'Tamaño', 0.5, 3.2, 0.05),
      COLOR('colorLlama', 'Color de la llama'),
      NUM('intensidad', 'Intensidad de luz', 0, 35, 0.5),
      NUM('alcance', 'Alcance de luz (m)', 6, 80, 1),
      { k: 'caldero', n: 'Trípode y caldero (campamento)', t: 'bool' },
      { k: 'asientos', n: 'Troncos de asiento alrededor', t: 'bool' },
      { k: 'humo', n: 'Columna de humo', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Veta de cristales luminosos facetados con núcleo resplandeciente y luz mineral
  registrarTipo({ id: 'cristal_magico', nombre: 'Cristales luminosos', icono: '💎', grupo: 'naturaleza',
    props: {
      color: 'mithril', tam: 1.6, cantidad: 9, brillo: 1.5, luz: true, alcance: 22, semilla: 1
    },
    campos: [
      { k: 'color', n: 'Mineral / color', t: 'sel', op: [
        ['mithril', 'Mithril azul glaciar'],
        ['amatista', 'Amatista violeta arcana'],
        ['esmeralda', 'Esmeralda de bosque'],
        ['ambar', 'Ámbar solar dorado'],
        ['rubi', 'Rubí volcánico carmesí']
      ] },
      NUM('tam', 'Tamaño', 0.4, 5.0, 0.1),
      NUM('cantidad', 'Número de prismas', 4, 16, 1),
      NUM('brillo', 'Intensidad luminosa', 0.2, 3.5, 0.1),
      { k: 'luz', n: 'Emitir luz ambiental puntual', t: 'bool' },
      NUM('alcance', 'Alcance de luz (m)', 6, 70, 1),
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Volcanes, fumarolas hidrotermales y grietas de lava con magma pulsante, humo y cenizas flotantes
  registrarTipo({ id: 'fumarola_lava', nombre: 'Fumarola / Grieta de lava', icono: '🌋', grupo: 'naturaleza',
    props: {
      estilo: 'grieta_lava', largo: 12, ancho: 2.8, intensidad: 1.35, humo: true, cenizas: true, luz: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Tipo volcánico', t: 'sel', op: [
        ['grieta_lava', 'Grieta de lava humeante'],
        ['fumarola', 'Fumarola / chimenea de vapor y azufre'],
        ['crater_lava', 'Cráter volcánico burbujeante']
      ] },
      NUM('largo', 'Largo / diámetro (m)', 4, 34, 0.5),
      NUM('ancho', 'Ancho / abertura (m)', 1.2, 12, 0.2),
      NUM('intensidad', 'Brillo e intensidad térmica', 0.3, 2.8, 0.1),
      { k: 'humo', n: 'Columna de humo / vapor', t: 'bool' },
      { k: 'cenizas', n: 'Cenizas y brasas flotantes', t: 'bool' },
      { k: 'luz', n: 'Resplandor naranja puntual', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Ruinas semiderruidas PBR (arcos rotos, torres vigía, murallas y santuarios con musgo e hiedra)
  registrarTipo({ id: 'ruina', nombre: 'Ruinas antiguas', icono: '🏛', grupo: 'basicos',
    props: {
      estilo: 'arco_roto', ancho: 11, alto: 8.5, piedraPolyHaven: 'medieval_blocks_05',
      musgo: 0.9, hiedra: true, escombros: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Tipo de ruina', t: 'sel', op: [
        ['arco_roto', 'Arco monumental semiderruido'],
        ['torre_vigia', 'Torre vigía en ruinas (visitable)'],
        ['muralla', 'Muralla con brecha y contrafuertes'],
        ['templo_ruinas', 'Columnata y altar en ruinas']
      ] },
      NUM('ancho', 'Ancho / envergadura (m)', 5, 28, 0.5),
      NUM('alto', 'Altura (m)', 3.5, 20, 0.5),
      { k: 'piedraPolyHaven', n: 'Mampostería PBR (Poly Haven)', t: 'sel', op: [
        ['medieval_blocks_05', 'Sillería medieval (medieval_blocks_05)'],
        ['stone_wall', 'Muro de piedra tallada (stone_wall)'],
        ['rock_wall_04', 'Muro rocoso rústico (rock_wall_04)'],
        ['rustic_stone_wall_02', 'Piedra rústica musgosa (rustic_stone_wall_02)'],
        ['castle_brick_02_red', 'Ladrillo de fortaleza (castle_brick_02_red)']
      ] },
      NUM('musgo', 'Cobertura de musgo', 0, 1.5, 0.1),
      { k: 'hiedra', n: 'Enredaderas e hiedra colgante', t: 'bool' },
      { k: 'escombros', n: 'Sillares caídos y escombros', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Fauna ambiental ligera (bandadas de pájaros, murciélagos de cueva, luciérnagas y bancos de peces)
  registrarTipo({ id: 'fauna', nombre: 'Fauna ambiental', icono: '🦅', grupo: 'naturaleza',
    props: {
      especie: 'pajaros', cantidad: 14, radio: 26, altura: 18, velocidad: 1.0, semilla: 1
    },
    campos: [
      { k: 'especie', n: 'Especie ambiental', t: 'sel', op: [
        ['pajaros', 'Bandada de pájaros (valles y montañas)'],
        ['murcielagos', 'Murciélagos de bóveda / cueva'],
        ['luciernagas', 'Luciérnagas en bosque o gruta'],
        ['peces', 'Banco de peces bajo el agua']
      ] },
      NUM('cantidad', 'Cantidad de ejemplares', 4, 48, 1),
      NUM('radio', 'Radio de vuelo / nado (m)', 4, 90, 1),
      NUM('altura', 'Altura sobre el suelo (m)', 0.4, 80, 0.5),
      NUM('velocidad', 'Velocidad', 0.3, 2.5, 0.1),
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Portales mágicos / de teletransporte con arco PBR, vórtice animado y salto entre portales del mismo canal
  registrarTipo({ id: 'portal_magico', nombre: 'Portal mágico', icono: '🌀', grupo: 'juego',
    props: {
      estilo: 'arcano', color: '#46c8ff', ancho: 3.6, alto: 5.4, canal: 'santuario',
      piedraPolyHaven: 'stone_wall', luz: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Estilo del portal', t: 'sel', op: [
        ['arcano', 'Arco arcano con runas flotantes'],
        ['runico_enano', 'Pórtico rúnico enano tallado'],
        ['feerico', 'Portal feérico con piedra musgosa']
      ] },
      { k: 'color', n: 'Color del vórtice', t: 'color' },
      NUM('ancho', 'Ancho del vano (m)', 2.4, 8.0, 0.2),
      NUM('alto', 'Altura del arco (m)', 3.6, 11.0, 0.2),
      { k: 'canal', n: 'Canal de teletransporte (empareja portales)', t: 'texto' },
      { k: 'piedraPolyHaven', n: 'Piedra PBR (Poly Haven)', t: 'sel', op: [
        ['stone_wall', 'Piedra tallada (stone_wall)'],
        ['medieval_blocks_05', 'Sillería medieval (medieval_blocks_05)'],
        ['rock_wall_04', 'Roca esculpida (rock_wall_04)'],
        ['mossy_rock', 'Roca musgosa (mossy_rock)']
      ] },
      { k: 'luz', n: 'Resplandor mágico puntual', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Cofres del tesoro interactivos con tapa abatible, bisagras de hierro forjado, monedas/gemas y destello al abrir (E)
  registrarTipo({ id: 'cofre_tesoro', nombre: 'Cofre del tesoro', icono: '🧰', grupo: 'juego',
    props: {
      estilo: 'real', tam: 1.15, abierto: false, botin: 'oro', luz: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Estilo del cofre', t: 'sel', op: [
        ['real', 'Cofre real de roble y oro'],
        ['pirata', 'Cofre pirata de hierro forjado'],
        ['enano', 'Arca enana de bronce y obsidiana']
      ] },
      NUM('tam', 'Escala del cofre', 0.65, 2.4, 0.05),
      { k: 'botin', n: 'Tesoro interior', t: 'sel', op: [
        ['oro', 'Montaña de monedas de oro y rubíes'],
        ['gemas', 'Gemas arcanas (zafiros y esmeraldas)'],
        ['reliquia', 'Reliquia luminosa y cáliz dorado']
      ] },
      { k: 'abierto', n: 'Empezar abierto', t: 'bool' },
      { k: 'luz', n: 'Resplandor al abrir', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Monolitos, estatuas guardianas, menhires y fuentes antiguas PBR (interactivos en modo prueba: bendición temporal)
  registrarTipo({ id: 'monolito', nombre: 'Monolito / Estatua / Fuente', icono: '🗿', grupo: 'basicos',
    props: {
      estilo: 'obelisco_runico', tam: 1.2, colorRunas: '#4ae6ff', piedraPolyHaven: 'stone_wall',
      musgo: 0.75, luz: true, semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Monumento', t: 'sel', op: [
        ['obelisco_runico', 'Obelisco rúnico luminoso'],
        ['estatua_guardian', 'Estatua de caballero guardián'],
        ['menhir_circulo', 'Círculo de menhires druídicos'],
        ['fuente_antigua', 'Fuente antigua con chorros de agua']
      ] },
      NUM('tam', 'Tamaño / escala', 0.6, 2.6, 0.1),
      { k: 'colorRunas', n: 'Color de runas / brillo', t: 'color' },
      { k: 'piedraPolyHaven', n: 'Piedra PBR (Poly Haven)', t: 'sel', op: [
        ['stone_wall', 'Piedra tallada (stone_wall)'],
        ['medieval_blocks_05', 'Sillería medieval (medieval_blocks_05)'],
        ['rock_wall_04', 'Roca monolítica (rock_wall_04)'],
        ['mossy_rock', 'Roca musgosa (mossy_rock)']
      ] },
      NUM('musgo', 'Musgo y pátina', 0, 1.5, 0.1),
      { k: 'luz', n: 'Emitir luz mística', t: 'bool' },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // Molinos de viento medievales y norias de agua animadas PBR
  registrarTipo({ id: 'molino', nombre: 'Molino / Noria de agua', icono: '⚙️', grupo: 'casas',
    props: {
      estilo: 'viento', alto: 12.5, radioAspas: 5.6, velocidad: 1.0,
      piedraPolyHaven: 'medieval_blocks_05', tejadoPolyHaven: 'roof_slates_02', semilla: 1
    },
    campos: [
      { k: 'estilo', n: 'Tipo de mecanismo', t: 'sel', op: [
        ['viento', 'Molino de viento medieval (aspas giratorias)'],
        ['noria', 'Noria de agua de ribera (rueda hidráulica)']
      ] },
      NUM('alto', 'Altura (m)', 4.5, 22, 0.5),
      NUM('radioAspas', 'Radio de aspas / rueda (m)', 2.0, 9.5, 0.2),
      NUM('velocidad', 'Velocidad de giro', 0.1, 3.0, 0.1),
      { k: 'piedraPolyHaven', n: 'Piedra PBR (Poly Haven)', t: 'sel', op: [
        ['medieval_blocks_05', 'Sillería medieval (medieval_blocks_05)'],
        ['stone_wall', 'Muro de piedra (stone_wall)'],
        ['rustic_stone_wall_02', 'Piedra rústica (rustic_stone_wall_02)'],
        ['castle_brick_02_red', 'Ladrillo antiguo (castle_brick_02_red)']
      ] },
      { k: 'tejadoPolyHaven', n: 'Tejado PBR (Poly Haven)', t: 'sel', op: [
        ['roof_slates_02', 'Pizarra medieval (roof_slates_02)'],
        ['clay_roof_tiles_02', 'Teja de barro (clay_roof_tiles_02)'],
        ['wood_planks', 'Tablones de madera (wood_planks)'],
        ['dark_wood', 'Madera oscura envejecida (dark_wood)']
      ] },
      NUM('semilla', 'Semilla', 1, 99999, 1)
    ] });
  // ----- Elementos del juego de plataformas (los lee el juego tal cual; ver docs/FORMATO-ESCENARIO.md) -----
  // Trampolín: sólido elíptico de radio (o ancho × fondo) de la base a la base + alto; al pisarlo lanza hasta impulso m
  registrarTipo({ id: 'trampolin', nombre: 'Trampolín', icono: '🍄', grupo: 'juego', props: { radio: 1.4, alto: 0.6, impulso: 6, forma: 'seta' },
    campos: [NUM('radio', 'Radio', 0.3, 10, 0.1), NUM('alto', 'Alto', 0.1, 4, 0.1), NUM('impulso', 'Impulso (m que sube)', 1, 30, 0.1),
      { k: 'forma', n: 'Forma', t: 'sel', op: [['seta', 'Seta grande'], ['tronco', 'Tronco elástico']] }] });
  // Géiser: chorro de radio m que lanza hasta impulso m mientras está encendido: encendido si
  // ((t / periodo + fase) mod 1) · periodo < activo, con t en segundos desde el inicio de la partida
  registrarTipo({ id: 'geiser', nombre: 'Géiser', icono: '♨', grupo: 'juego', props: { radio: 1.4, impulso: 6, periodo: 4, activo: 2, fase: 0, agua: true },
    campos: [NUM('radio', 'Radio', 0.3, 10, 0.1), NUM('impulso', 'Impulso (m)', 1, 40, 0.1), NUM('periodo', 'Periodo (s)', 0.5, 60, 0.1),
      NUM('activo', 'Encendido (s por periodo)', 0.1, 60, 0.1), NUM('fase', 'Fase (0–1)', 0, 1, 0.01), { k: 'agua', n: 'De agua (si no, de vapor y lava)', t: 'bool' }] });
  // Zona donde se resbala: rectángulo girado rotY (ancho en X local, largo en Z local) o círculo (radio > 0)
  registrarTipo({ id: 'zona_deslizar', nombre: 'Zona resbaladiza', icono: '⛸', grupo: 'juego', props: { ancho: 8, largo: 30, radio: 0, superficie: 'hielo' },
    campos: [NUM('ancho', 'Ancho', 0.5, 200, 0.1), NUM('largo', 'Largo', 0.5, 400, 0.1), NUM('radio', 'Radio (0 = rectángulo)', 0, 200, 0.1),
      { k: 'superficie', n: 'Superficie', t: 'sel', op: [['hielo', 'Hielo'], ['arena', 'Arena'], ['barro', 'Barro'], ['hierba', 'Hierba']] }] });
  // Tirolina: poste de alto m en el elemento; el cable va de lo alto del poste a hasta {x, y, z} (siempre bajando)
  registrarTipo({ id: 'tirolina', nombre: 'Tirolina', icono: '🪝', grupo: 'juego', props: { alto: 4, hasta: { x: 0, y: 0, z: 0 } },
    campos: [NUM('alto', 'Alto del poste', 1, 30, 0.1), NUM('hasta.x', 'Llega a x', -10000, 10000, 0.1), NUM('hasta.y', 'Llega a y (altura)', -1000, 5000, 0.1), NUM('hasta.z', 'Llega a z', -10000, 10000, 0.1)] });
  // Viento: caja girada rotY (ancho × largo) o cilindro (radio > 0), de la base (alturaEn + y) a la base + alto; empuja en
  // direccion (unitaria) con fuerza m/s²
  registrarTipo({ id: 'viento', nombre: 'Viento', icono: '🌬', grupo: 'juego', props: { ancho: 8, largo: 20, radio: 0, alto: 10, direccion: [0, 1, 0], fuerza: 6 },
    campos: [NUM('ancho', 'Ancho', 0.5, 400, 0.1), NUM('largo', 'Largo', 0.5, 400, 0.1), NUM('radio', 'Radio (0 = caja)', 0, 200, 0.1), NUM('alto', 'Alto', 0.5, 200, 0.1), NUM('fuerza', 'Fuerza (m/s²)', 0, 60, 0.1)] });
  // Potenciador: al cogerlo da una habilidad durante duracion s
  registrarTipo({ id: 'potenciador', nombre: 'Potenciador', icono: '✨', grupo: 'juego', props: { tipo: 'velocidad', duracion: 15 },
    campos: [{ k: 'tipo', n: 'Tipo', t: 'sel', op: [['doble_salto', 'Doble salto (pluma)'], ['velocidad', 'Velocidad (botas)'], ['iman', 'Imán de monedas (brújula)'], ['planeador', 'Planeador (cometa)']] }, NUM('duracion', 'Duración (s)', 1, 600, 1)] });
  // Accesos a los tejados. Escalera de piedra adosada: como una rampa (ancho × largo, sube alto hacia +z local) con
  // peldaños. Escalera de mano: (x, z) al pie de la fachada; rotY: hacia donde mira (el lado desde el que se sube).
  // Andamio de madera: tablones de ancho × fondo a las alturas de niveles (m sobre el suelo), que se atraviesan desde abajo.
  registrarTipo({ id: 'escalera', nombre: 'Escalera de piedra', icono: '🪜', grupo: 'basicos', props: { ancho: 1.8, alto: 4, largo: 5.4, textura: 'piedra/t05' },
    campos: [NUM('ancho', 'Ancho', 0.5, 20, 0.1), NUM('alto', 'Alto', 0.3, 30, 0.1), NUM('largo', 'Largo', 0.5, 60, 0.1)] });
  registrarTipo({ id: 'escalera_mano', nombre: 'Escalera de mano', icono: '🪜', grupo: 'basicos', props: { ancho: 0.6, alto: 5 },
    campos: [NUM('ancho', 'Ancho', 0.3, 3, 0.05), NUM('alto', 'Alto', 0.5, 20, 0.1)] });
  // Entrada apilada a una casa (mundo pequeño): piezas que suben como peldaños (cajas, barriles, pacas, un carro con su toldo,
  // un porche, un pozo con tejadillo, un balcón…). props.piezas: [{ x, z (centro en el mundo), ancho, fondo (ejes del
  // elemento, girado rotY), alto (de la calle a lo alto de la pieza), aspecto }]
  registrarTipo({ id: 'apilado', nombre: 'Entrada apilada', icono: '📦', grupo: 'juego', props: { medio: 'cajas', piezas: [] }, campos: [] });
  registrarTipo({ id: 'andamio', nombre: 'Andamio', icono: '🏗', grupo: 'basicos', props: { ancho: 2.6, fondo: 1.6, niveles: [1.4, 2.8], grosor: 0.12 },
    campos: [NUM('ancho', 'Ancho', 0.5, 20, 0.1), NUM('fondo', 'Fondo', 0.5, 10, 0.1), NUM('grosor', 'Grosor de los tablones', 0.05, 1, 0.01)] });
  // Solar reservado (props.huella): el pueblo no pone allí casas, calles ni árboles. No se dibuja.
  registrarTipo({ id: 'solar', nombre: 'Solar reservado', icono: '▭', grupo: 'rpg', props: { huella: [10, 10] }, campos: [] });
  // Adorno (solo se ve; no es sólido): valla de madera, murete, ruina, carro, pozo, farol, tendedero, banderines, seta,
  // tronco caído, hito de piedras, cantos, huesos, fumarola (piedra volcánica que humea) o cactus. largo: para los que van
  // en línea (valla, murete, ruina, tendedero, banderines, tronco), a lo largo de su X local. detalle: 1 siempre, 2 solo
  // con calidad media o alta (en el móvil no se dibuja).
  const ADORNOS = [['valla', 'Valla de madera'], ['murete', 'Murete de piedra'], ['ruina', 'Ruina'], ['carro', 'Carro'], ['pozo', 'Pozo'], ['farol', 'Farol'],
    ['tendedero', 'Tendedero'], ['banderines', 'Banderines'], ['seta', 'Setas'], ['tronco', 'Tronco caído'], ['hito', 'Hito de piedras'], ['cantos', 'Cantos'],
    ['huesos', 'Huesos'], ['fumarola', 'Fumarola'], ['cactus', 'Cactus']];
  registrarTipo({ id: 'adorno', nombre: 'Adorno', icono: '🪵', grupo: 'naturaleza', props: { tipo: 'tronco', largo: 4, detalle: 1, semilla: 1 },
    campos: [{ k: 'tipo', n: 'Tipo', t: 'sel', op: ADORNOS }, NUM('largo', 'Largo', 0.5, 40, 0.1), NUM('detalle', 'Detalle (2 = no en el móvil)', 1, 2, 1)] });
  // Peligro del mundo pequeño (solo se dibuja; el juego hace la física con estadoPeligro): clase rodante, pinchos,
  // patrulla, pendulo o llamarada, con su aspecto según el bioma. Ver docs/FORMATO-ESCENARIO.md
  registrarTipo({ id: 'peligro', nombre: 'Peligro', icono: '⚠', grupo: 'juego', props: { clase: 'pinchos', aspecto: 'madera', ancho: 2, fondo: 1, alto: 0.6, radio: 0.6 },
    campos: [{ k: 'clase', n: 'Clase', t: 'sel', op: [['rodante', 'Rodante'], ['pinchos', 'Pinchos'], ['patrulla', 'Patrulla'], ['pendulo', 'Péndulo'], ['llamarada', 'Llamarada']] },
      NUM('ancho', 'Ancho', 0.2, 10, 0.1), NUM('fondo', 'Fondo', 0.2, 10, 0.1), NUM('radio', 'Radio', 0.1, 3, 0.05)] });
  registrarTipo({ id: 'gema', nombre: 'Gema', icono: '💎', grupo: 'juego', props: { orden: 1, color: '#3fb6c8', tam: 0.8 },
    campos: [NUM('orden', 'Orden', 1, 99, 1), COLOR('color'), NUM('tam', 'Tamaño', 0.2, 5, 0.1)] });
  registrarTipo({ id: 'inicio', nombre: 'Punto de inicio', icono: '🚩', grupo: 'juego', props: { color: '#2ecc71' }, campos: [COLOR('color')] });
  registrarTipo({ id: 'meta', nombre: 'Meta', icono: '🏁', grupo: 'juego', props: { ancho: 14, alto: 6 }, campos: [NUM('ancho', 'Ancho', 2, 80), NUM('alto', 'Alto', 2, 30)] });
  registrarTipo({ id: 'checkpoint', nombre: 'Punto de control', icono: '⛳', grupo: 'juego', props: { orden: 1, ancho: 12, alto: 5, color: '#3498db' },
    campos: [NUM('orden', 'Orden', 1, 999, 1), NUM('ancho', 'Ancho', 2, 80), NUM('alto', 'Alto', 2, 30), COLOR('color')] });
  registrarTipo({ id: 'moneda', nombre: 'Coleccionable', icono: '🪙', grupo: 'juego', props: { color: '#f1c40f', tam: 1 }, campos: [COLOR('color'), NUM('tam', 'Tamaño', 0.2, 10, 0.1)] });
  registrarTipo({ id: 'luz', nombre: 'Luz', icono: '💡', grupo: 'juego', props: { color: '#ffd38a', intensidad: 40, alcance: 30 },
    campos: [COLOR('color'), NUM('intensidad', 'Intensidad', 0, 2000, 1), NUM('alcance', 'Alcance (m)', 1, 300, 1)] });
  registrarTipo({ id: 'cartel', nombre: 'Cartel', icono: '🪧', grupo: 'juego', props: { texto: 'Cartel', color: '#8b5a2b' }, campos: [{ k: 'texto', n: 'Texto', t: 'texto' }, COLOR('color')] });
  registrarTipo({ id: 'camara', nombre: 'Punto de vista', icono: '🎥', grupo: 'juego', props: { altura: 12, inclinacion: -20 },
    campos: [NUM('altura', 'Altura de la cámara', 0, 500, 0.5), NUM('inclinacion', 'Inclinación (°)', -89, 45, 1)] });
  registrarTipo({ id: 'trigger', nombre: 'Volumen Trigger', icono: '⚡', grupo: 'juego',
    props: { forma: 'caja', ancho: 12, alto: 6, fondo: 12, radio: 8, etiqueta: 'evento', accion: '', unaVez: false, color: '#3fa7d6' },
    campos: [
      { k: 'forma', n: 'Forma del volumen', t: 'sel', op: [['caja', 'Caja (ancho × alto × fondo)'], ['esfera', 'Esfera (radio)'], ['cilindro', 'Cilindro (radio × alto)']] },
      NUM('ancho', 'Ancho (caja)', 1, 500, 0.5),
      NUM('alto', 'Alto (caja / cilindro)', 1, 200, 0.5),
      NUM('fondo', 'Fondo (caja)', 1, 500, 0.5),
      NUM('radio', 'Radio (esfera / cilindro)', 1, 500, 0.5),
      { k: 'etiqueta', n: 'Etiqueta / categoría', t: 'sel', op: [['evento', 'Evento genérico'], ['combate', 'Zona de combate / oleada'], ['dialogo', 'Diálogo / cinemática'], ['clima', 'Cambio de clima'], ['musica', 'Cambio de música'], ['teletransporte', 'Teletransporte / portal'], ['checkpoint', 'Punto de guardado'], ['peligro', 'Zona de peligro']] },
      { k: 'accion', n: 'Acción / metadatos (ej. clima:tormenta)', t: 'texto' },
      { k: 'unaVez', n: 'Disparar solo una vez', t: 'bool' },
      COLOR('color', 'Color del volumen')
    ] });

  registrarTipo({ id: 'glb', nombre: 'Modelo GLB', icono: '🧊', grupo: 'modelos', props: { modelo: '', alturaObjetivo: 0, sombras: true },
    campos: [{ k: 'modelo', n: 'Modelo', t: 'glb' }, NUM('alturaObjetivo', 'Ajustar a altura (m, 0 = original)', 0, 500, 0.1), { k: 'sombras', n: 'Sombras', t: 'bool' }] });

  const ESTILOS_PUEBLO = [['andaluz', 'Pueblo Andaluz (casas encaladas)'], ['l2_fantasy', 'Fantasía (Talking Island / Dion)'], ['european', 'Medieval Europeo (Gludio)'], ['frontier', 'Rural de Frontera (Floran)'], ['fortified', 'Bastión Fortificado (Oren)'], ['trade', 'Ciudad Comercial (Giran)'], ['dwarven', 'Aldea Enana de Piedra'], ['elven', 'Pueblo Élfico Sagrado']];
  registrarTipo({ id: 'pueblo', nombre: 'Pueblo completo', icono: '🏘', grupo: 'casas', forma: 'area', radioDefecto: 100,
    props: { radio: 100, nivel: 1, cfg: null, notas: '' },
    campos: [
      { k: 'cfg.style', n: 'Estilo arquitectónico', t: 'sel', op: ESTILOS_PUEBLO },
      { k: 'cfg.size', n: 'Tamaño (2 aldea – 5 ciudadela)', t: 'rango', min: 2, max: 5, paso: 1 },
      { k: 'cfg.casas', n: 'Modelo de casas', t: 'sel', op: [['variada', 'Variado (entramado, cabañas y piedra)'], ['andaluza', 'Andaluzas encaladas (4 modelos GLB)'], ['glb', 'Solo GLB (entramado + cabaña)'], ['casa_entramado', 'Solo Casa de Entramado (GLB)'], ['cabana', 'Solo Cabaña de Troncos (GLB)'], ['madera', 'Solo Cabañas de Madera artesanal'], ['original', 'Solo Piedra y tejado'], ['mixta', 'Mixto (piedra y madera)']] },
      { k: 'cfg.trazado', n: 'Trazado de calles', t: 'sel', op: [['manzanas', 'Manzanas con parcelas'], ['adosadas', 'Casas unidas en hilera'], ['clasico', 'Clásico orgánico']] },
      { k: 'cfg.casaVar', n: 'Variación de casas', t: 'sel', op: [['alta', 'Variada (texturas, tamaños y giros)'], ['libre', 'Orientación libre (90°/360°)'], ['alineada', 'Alineadas a la calle']] },
      { k: 'cfg.seed', n: 'Semilla', t: 'num', min: 1, max: 99999, paso: 1 },
      { k: 'cfg.hasWalls', n: 'Murallas defensivas', t: 'bool' },
      { k: 'cfg.hasRiver', n: 'Río interior', t: 'bool' },
      NUM('nivel', 'Nivel RPG', 1, 99, 1),
      { k: 'notas', n: 'Notas', t: 'texto' }
    ],
    accion: 'pueblo' });
  registrarTipo({ id: 'zona', nombre: 'Zona de combate', icono: '⚔', grupo: 'rpg', forma: 'area', radioDefecto: 60,
    props: { radio: 60, subtipo: 'caza', nivelMin: 1, nivelMax: 5, enemigos: [], semilla: 1 },
    campos: [NUM('radio', 'Radio', 5, 2000, 1), { k: 'subtipo', n: 'Tipo', t: 'sel', op: [['caza', 'Caza'], ['elite', 'Élite'], ['jefe', 'Jefe'], ['pvp', 'PvP'], ['segura', 'Segura'], ['arena', 'Arena / circuito']] },
      NUM('nivelMin', 'Nivel mínimo', 1, 99, 1), NUM('nivelMax', 'Nivel máximo', 1, 99, 1), NUM('semilla', 'Semilla de colocación', 1, 99999, 1)],
    accion: 'zona' });
  registrarTipo({ id: 'mazmorra', nombre: 'Mazmorra', icono: '🕳', grupo: 'rpg', props: { nivel: 10, dungeon: null },
    campos: [NUM('nivel', 'Nivel', 1, 99, 1)], accion: 'mazmorra' });
  registrarTipo({ id: 'enemigo', nombre: 'Enemigo', icono: '🐉', grupo: 'rpg', props: { modelo: '', alturaObjetivo: 2.4, nivel: 1 },
    campos: [{ k: 'modelo', n: 'Modelo', t: 'modelo', grupo: 'enemigos' }, NUM('alturaObjetivo', 'Altura (m)', 0.2, 60, 0.1), NUM('nivel', 'Nivel', 1, 99, 1)] });

  function leerRuta(obj, ruta) { return ruta.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
  function escribirRuta(obj, ruta, valor) {
    const ks = ruta.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = valor;
  }

  // Configuración del Creador de Pueblos (misma forma que defaultTownCfg de Creador-de-mundos-Rpg/js/world-core.js)
  function cfgPuebloPorDefecto(semilla, size) {
    const r = crearAzar(semilla || 1);
    const style = r.pick(['l2_fantasy', 'european', 'fortified', 'trade']);
    size = size || 3;
    return {
      style, terrainType: r.pick(['plains', 'valley', 'hills']), relief: r.int(20, 60), seed: r.int(1, 99999), size,
      houseDensity: r.int(65, 95), specialCount: clamp(size * 2 + r.int(-1, 1), 2, 10), maxFloors: r.int(2, 3), roadWidth: 7.0,
      trazado: 'manzanas', curve: Math.round(r.range(2, 9) * 2) / 2, treeDensity: r.int(55, 85),
      hasWalls: size >= 3, hasRiver: false, hasMagic: true, hasProps: true, hasLamps: true, hasFences: true, hasGardens: true,
      time: 'day', rotation: 0, exits: []
    };
  }
  function radioPueblo(size) { return 42 + size * 14 + 30; }

  // ---------------------------------------------------------------------------
  // 4. Escenario: creación, terreno y alturas
  // ---------------------------------------------------------------------------
  function nuevoId(esc, pref) { return (pref || 'e') + '_' + (esc.nextId++); }

  function crearVacio(opts) {
    opts = opts || {};
    const tam = clamp(Math.round(opts.tam || 1024), 64, 16384);
    const res = [65, 129, 257, 513].includes(opts.res) ? opts.res : 257;
    const ahora = new Date().toISOString();
    return {
      format: FORMATO, version: VERSION,
      id: opts.id || ('esc-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36)),
      nombre: opts.nombre || 'Escenario sin nombre',
      descripcion: opts.descripcion || '',
      plantilla: opts.plantilla || 'vacio',
      semilla: opts.semilla || 1,
      nextId: 1,
      creado: ahora, actualizado: ahora,
      terreno: {
        tam, res,
        bioma: opts.bioma || 'templado',
        gen: Object.assign({ tipo: 'plano', escala: 300, altura: 40, octavas: 5, base: 0, semilla: opts.semilla || 1 }, opts.gen || {}),
        alturas: new Float32Array(res * res),
        materiales: new Uint8Array(res * res),
        vegetacion: new Uint8Array(res * res), // hierba, trigo, flores… pintados (ver codVegetacion); 0 = automático
        hierbaAuto: 0.6,                        // densidad de la hierba automática sobre los suelos de hierba (0 = sin)
        praderaAuto: { hierba: true, flores: true, hierbaAlta: true, juncos: true, trigo: false, bambu: false },
        agua: { activa: false, nivel: 0, color: null },
        bordes: 'cortado' // 'cortado' (se ve el borde) o 'infinito' (suelo que se extiende)
      },
      ambiente: {
        hora: 13, exposicion: 1.0, intensidadSol: 1.0, intensidadAmbiente: 1.0,
        niebla: 0.35, nubes: 0.4, cielo: 'dinamico',
        clima: 'despejado', climaIntensidad: 0.55, viento: 0.35,
        fotorrealismo: normalizarFotorrealismo(opts.fotorrealismo)
      },
      caminos: [],
      elementos: [],
      enlaces: { rpgBase: RPG_BASE },
      glbs: {} // modelos importados: { id: { nombre, bytes(base64 solo al exportar con modelos) } }
    };
  }

  function paso(esc) { return esc.terreno.tam / (esc.terreno.res - 1); }
  function idx(esc, i, j) { return j * esc.terreno.res + i; }
  function xDe(esc, i) { return -esc.terreno.tam / 2 + i * paso(esc); }
  function aRejilla(esc, x, z) { const p = paso(esc), m = esc.terreno.tam / 2; return { gi: (x + m) / p, gj: (z + m) / p }; }
  function dentro(esc, x, z) { const m = esc.terreno.tam / 2; return x >= -m && x <= m && z >= -m && z <= m; }

  // Altura del terreno en un punto (interpolación bilineal)
  function alturaEn(esc, x, z) {
    const t = esc.terreno, r = t.res, h = t.alturas;
    const g = aRejilla(esc, x, z);
    const gi = clamp(g.gi, 0, r - 1.0001), gj = clamp(g.gj, 0, r - 1.0001);
    const i = Math.floor(gi), j = Math.floor(gj), fx = gi - i, fz = gj - j;
    const a = h[j * r + i], b = h[j * r + i + 1], c = h[(j + 1) * r + i], d = h[(j + 1) * r + i + 1];
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
  }
  // Altura del suelo visible: terreno o agua (lo que esté más alto)
  function sueloEn(esc, x, z) {
    const h = alturaEn(esc, x, z);
    const a = esc.terreno.agua;
    return a && a.activa ? Math.max(h, a.nivel) : h;
  }
  function pendienteIdx(esc, i, j) {
    const t = esc.terreno, r = t.res, h = t.alturas, p = paso(esc);
    const i0 = Math.max(0, i - 1), i1 = Math.min(r - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(r - 1, j + 1);
    const dx = (h[j * r + i1] - h[j * r + i0]) / ((i1 - i0) * p);
    const dz = (h[j1 * r + i] - h[j0 * r + i]) / ((j1 - j0) * p);
    return Math.hypot(dx, dz);
  }
  // Rango de alturas guardado (para los materiales automáticos punto a punto). Se olvida al cambiar el terreno.
  const cacheRango = new WeakMap();
  function rangoCache(esc) {
    let r = cacheRango.get(esc.terreno.alturas);
    if (!r) { r = rangoAlturas(esc); cacheRango.set(esc.terreno.alturas, r); }
    return r;
  }
  function olvidarRango(esc) { cacheRango.delete(esc.terreno.alturas); }
  function rangoAlturas(esc) {
    const h = esc.terreno.alturas;
    let mn = Infinity, mx = -Infinity;
    for (let k = 0; k < h.length; k++) { if (h[k] < mn) mn = h[k]; if (h[k] > mx) mx = h[k]; }
    return { min: mn, max: mx };
  }

  // Material automático según bioma, altura y pendiente
  function materialAuto(esc, i, j, rango) {
    const t = esc.terreno, b = BIOMAS[t.bioma] || BIOMAS.templado;
    const h = t.alturas[j * t.res + i];
    const s = pendienteIdx(esc, i, j);
    if (s > 0.85) return rocaPared(esc, i, j, b.empinado);
    const agua = t.agua && t.agua.activa ? t.agua.nivel : -Infinity;
    if (h < agua + 1.2) return b.bajo;
    const r = rango || rangoAlturas(esc);
    const base = Math.max(r.min, agua === -Infinity ? r.min : agua);
    const span = Math.max(1, r.max - base);
    const rel = (h - base) / span;
    if (t.cotaNieve != null ? h > t.cotaNieve : (rel > 0.82 && r.max - base > 40)) return b.cima === 4 ? rocaPared(esc, i, j, 4) : b.cima; // cotaNieve: altura fija (opcional)
    if (rel > 0.6 && s > 0.45) return b.alto === 4 ? rocaPared(esc, i, j, 4) : b.alto;
    return b.medio;
  }
  // Piedra de las paredes en (i, j) según terreno.rocaPared: 'auto' (la del bioma), 'mezcla' (dos del bioma por manchas
  // de ~150 m), una piedra concreta o 'roca' (la genérica de antes, material 4)
  const ruidoRocas = new Map();
  function piedraPared(esc, x, z) {
    const t = esc.terreno, b = BIOMAS[t.bioma] || BIOMAS.templado, modo = t.rocaPared || 'auto';
    if (modo === 'roca') return null;
    if (MATERIAL_PIEDRA[modo]) return modo;
    const par = b.rocas || ['granito', 'gris'];
    if (modo !== 'mezcla') return par[0];
    const sem = (t.gen && t.gen.semilla) || 1;
    let N = ruidoRocas.get(sem);
    if (!N) { N = crearRuido(sem * 131 + 7); ruidoRocas.set(sem, N); }
    return N.fbm(x / 150, z / 150, 2) > 0.05 ? par[1] : par[0];
  }
  function rocaPared(esc, i, j, porDefecto) {
    const pd = piedraPared(esc, xDe(esc, i), xDe(esc, j));
    return pd ? MATERIAL_PIEDRA[pd] : porDefecto;
  }

  function materialEn(esc, i, j, rango) {
    const m = esc.terreno.materiales[j * esc.terreno.res + i];
    return m || materialAuto(esc, i, j, rango);
  }

  // Genera las alturas a partir de los parámetros de esc.terreno.gen
  const TIPOS_TERRENO = [['plano', 'Plano'], ['colinas', 'Colinas'], ['montanas', 'Montañas'], ['isla', 'Isla'], ['archipielago', 'Archipiélago'],
    ['valle', 'Valle'], ['dunas', 'Dunas'], ['mesetas', 'Mesetas (escalones)'], ['canon', 'Cañón'], ['crater', 'Cráter / volcán'],
    ['canones', 'Cañones con repisas'], ['desfiladero', 'Desfiladeros entre montañas'], ['mesas', 'Mesas y agujas de roca'],
    ['acantilados', 'Costa de acantilados'], ['tepuis', 'Tepuis (mesetas gigantes)']];

  // ---------------------------------------------------------------------------
  // Relieve llamativo: cañones, desfiladeros, mesas, agujas, acantilados. Todo se mide en metros: el borde de una
  // forma es la curva donde un ruido vale un umbral, y la distancia a ella sale del valor y del gradiente del ruido,
  // así las paredes quedan verticales (unos pocos metros) sea cual sea la escala.
  // ---------------------------------------------------------------------------
  const suaveEntre = (a, b, x) => suave(clamp((x - a) / (b - a), 0, 1));
  function hash2(sem, i, j) {
    let h = (sem ^ Math.imul(i, 0x27D4EB2D) ^ Math.imul(j, 0x165667B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85EBCA6B); h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // Distancia (m) con signo a la curva f = umbral; positiva donde f > umbral
  function distanciaCurva(f, x, z, umbral) {
    const e = 2, v = f(x, z) - (umbral || 0);
    const gx = (f(x + e, z) - f(x - e, z)) / (2 * e), gz = (f(x, z + e) - f(x, z - e)) / (2 * e);
    return v / Math.max(1e-7, Math.hypot(gx, gz));
  }
  // Perfil de una pared en escalones: 0 en el fondo (t <= 0) y 1 arriba (t >= 1), con `n` repisas planas
  function perfilEscalones(t, n) {
    if (t <= 0) return 0; if (t >= 1) return 1;
    let s = 0;
    for (let k = 0; k < n; k++) { const c = (k + 0.5) / n; s += suaveEntre(c - 0.18 / n, c + 0.18 / n, t) / n; }
    return s;
  }
  // Cañón: cauce = ceros de un ruido deformado. Devuelve metros a restar (0..1 de profundidad) en (x, z)
  function crearCanones(N, escala, opts) {
    const o = Object.assign({ ancho: 60, repisas: 3, sinuoso: 0.35 }, opts || {});
    const campo = (x, z) => {
      const wx = x + N.ruido(x / (escala * 0.6) + 5.2, z / (escala * 0.6) - 1.3) * escala * o.sinuoso;
      const wz = z + N.ruido(x / (escala * 0.6) - 7.7, z / (escala * 0.6) + 3.1) * escala * o.sinuoso;
      return N.fbm(wx / escala, wz / escala, 2);
    };
    return function profundidad(x, z) {
      const v = campo(x, z);
      if (Math.abs(v) > 0.25) return 0;
      const d = Math.abs(distanciaCurva(campo, x, z, 0));
      const ancho = o.ancho * (0.75 + 0.5 * (N.ruido(x / (escala * 0.5) + 11, z / (escala * 0.5) - 4) * 0.5 + 0.5));
      if (d >= ancho) return 0;
      const t = d / ancho;
      return 1 - perfilEscalones((t - 0.12) / 0.88, o.repisas);   // fondo plano en el 12 % central
    };
  }
  // Mesas: terrazas de paredes verticales donde un ruido supera varios umbrales (devuelve 0..1, nº de pisos)
  function crearMesas(N, escala, pisos, umbral0) {
    const campo = (x, z) => N.fbm(x / escala + 31.7, z / escala - 12.9, 3);
    return function altura(x, z) {
      const v = campo(x, z);
      if (v < umbral0 - 0.05) return 0;
      const e = 2;
      const g = Math.max(1e-7, Math.hypot((campo(x + e, z) - campo(x - e, z)) / (2 * e), (campo(x, z + e) - campo(x, z - e)) / (2 * e)));
      let s = 0;
      for (let k = 0; k < pisos; k++) {
        const d = (v - (umbral0 + k * 0.13)) / g;           // metros hacia dentro del piso k
        s += 0.88 * suaveEntre(-2.5, 2.5, d) + 0.12 * suaveEntre(-30, -2, d);   // pared y talud de derrubios
      }
      return s / pisos;
    };
  }
  // Agujas de roca: columnas sueltas, como mucho una por celda. Devuelve la altura de la aguja (m) en (x, z)
  function crearAgujas(semilla, celda, prob, radio, alto) {
    return function aguja(x, z, peso) {
      const i = Math.floor(x / celda), j = Math.floor(z / celda);
      if (hash2(semilla, i, j) > prob * (peso == null ? 1 : peso)) return 0;
      const r = radio * (0.7 + 0.6 * hash2(semilla + 1, i, j));
      const px = (i + 0.2 + 0.6 * hash2(semilla + 2, i, j)) * celda, pz = (j + 0.2 + 0.6 * hash2(semilla + 3, i, j)) * celda;
      const d = Math.hypot(x - px, z - pz);
      if (d > r * 2.2) return 0;
      const H = alto * (0.6 + 0.8 * hash2(semilla + 4, i, j));
      return H * (0.86 * (1 - suaveEntre(r * 0.8, r, d)) + 0.14 * (1 - suaveEntre(r, r * 2.2, d)));
    };
  }

  function formasRelieve(g, N, H, m) {
    const E = Math.max(10, g.escala || 300), sem = ((g.semilla || 1) * 2654435761) >>> 0;
    const cosas = {
      canon: crearCanones(N, E * 1.1, { ancho: clamp(E * 0.16, 18, 220), repisas: 3 }),
      garganta: crearCanones(N, E * 1.3, { ancho: clamp(E * 0.05, 8, 60), repisas: 1, sinuoso: 0.5 }),
      mesa: crearMesas(N, E * 0.55, 3, 0.05),
      tepui: crearMesas(N, E * 0.9, 1, 0.12),
      aguja: crearAgujas(sem, clamp(E * 0.3, 40, 400), 0.3, clamp(E * 0.025, 5, 30), H * 0.55),
      farallon: crearAgujas(sem + 7, clamp(E * 0.2, 30, 300), 0.35, clamp(E * 0.02, 5, 22), H * 0.9)
    };
    cosas.costa = (x, z) => {
      const esc1 = 1 / E, f = (a, b) => N.fbm(a * esc1 * 0.8 + 3.3, b * esc1 * 0.8 - 7.1, clamp(g.octavas || 5, 1, 8)) + 0.12 - Math.pow(Math.hypot(a, b) / m, 3) * 0.55;
      return distanciaCurva(f, x, z, 0);
    };
    return cosas;
  }

  function generarTerreno(esc, gen) {
    const t = esc.terreno;
    if (gen) t.gen = Object.assign({}, t.gen, gen);
    const g = t.gen, r = t.res, m = t.tam / 2;
    const N = crearRuido((g.semilla || 1) * 7919 + 13);
    const esc1 = 1 / Math.max(10, g.escala || 300);
    const H = g.altura == null ? 40 : g.altura, oct = clamp(g.octavas || 5, 1, 8), base = g.base || 0;
    const formas = formasRelieve(g, N, H, m);
    for (let j = 0; j < r; j++) {
      for (let i = 0; i < r; i++) {
        const x = -m + i * t.tam / (r - 1), z = -m + j * t.tam / (r - 1);
        const nx = x * esc1, nz = z * esc1;
        const d = Math.hypot(x, z) / m; // 0 centro, 1 borde
        let h = 0;
        switch (g.tipo) {
          case 'plano': h = N.fbm(nx * 2, nz * 2, 3) * 0.3; break;
          case 'colinas': h = (N.fbm(nx, nz, oct) * 0.5 + 0.5) * H; break;
          case 'montanas': { const c = N.crestas(nx, nz, oct); h = Math.pow(c, 1.6) * H + N.fbm(nx * 3, nz * 3, 3) * H * 0.05; break; }
          case 'isla': { const f = N.fbm(nx, nz, oct) * 0.45 + 0.55 - Math.pow(d, 2.2) * 1.1; h = f * H; break; }
          case 'archipielago': { const f = N.fbm(nx * 1.6, nz * 1.6, oct) * 0.9 + 0.12 - Math.pow(d, 3) * 0.8; h = f * H; break; }
          case 'valle': { const v = Math.abs(x + N.fbm(nz * 0.7, 3.1, 3) * m * 0.25) / m; h = (Math.pow(v, 1.4) * 0.9 + N.fbm(nx, nz, oct) * 0.18) * H; break; }
          case 'dunas': { const w = N.fbm(nx * 0.6, nz * 0.6, 2) * 3; h = (Math.abs(Math.sin(nx * 9 + w + nz * 2.5)) * 0.55 + N.fbm(nx * 1.5, nz * 1.5, oct) * 0.45) * H * 0.5; break; }
          case 'mesetas': { const f = (N.fbm(nx, nz, oct) * 0.5 + 0.5) * H; const st = Math.max(2, H / 6); const k = Math.floor(f / st); const fr = (f - k * st) / st; h = (k + suave(clamp((fr - 0.75) * 4, 0, 1))) * st; break; }
          case 'canon': { const c = 1 - Math.abs(N.fbm(nx * 0.8, nz * 0.8, 3)); const v = Math.pow(c, 10); h = (1 - v) * H + N.fbm(nx * 4, nz * 4, 3) * H * 0.04; break; }
          case 'canones': {
            // Altiplano suave cortado por una red de cañones con repisas, y alguna aguja en el fondo
            const alti = (0.82 + N.fbm(nx * 0.7, nz * 0.7, oct) * 0.18) * H;
            const p = formas.canon(x, z);
            h = alti - p * Math.min(H * 0.85, alti - H * 0.04) + formas.aguja(x, z, p > 0.92 ? 1 : 0) + N.fbm(nx * 6, nz * 6, 2) * H * 0.012;
            break;
          }
          case 'desfiladero': {
            // Montañas de crestas con gargantas estrechas y verticales que las atraviesan
            const c = N.crestas(nx, nz, oct);
            const monte = (0.35 + Math.pow(c, 1.4) * 0.65) * H;
            const p = formas.garganta(x, z);
            h = monte - p * Math.max(0, monte - H * 0.08);
            break;
          }
          case 'mesas': {
            const llano = (N.fbm(nx * 1.3, nz * 1.3, oct) * 0.5 + 0.5) * H * 0.12;
            h = llano + formas.mesa(x, z) * H + formas.aguja(x, z, 1);
            break;
          }
          case 'tepuis': {
            const llano = (N.fbm(nx, nz, oct) * 0.5 + 0.5) * H * 0.1;
            const t = formas.tepui(x, z);
            h = llano + t * H + (t > 0.98 ? N.fbm(nx * 5, nz * 5, 3) * H * 0.03 : 0);
            break;
          }
          case 'acantilados': {
            // Tierra que cae en vertical al mar (nivel 0): la costa es la curva c = 0 de un ruido
            const c = N.fbm(nx * 0.8 + 3.3, nz * 0.8 - 7.1, oct) + 0.12 - Math.pow(d, 3) * 0.55;
            if (c > -0.03) {
              const dm = formas.costa(x, z);                // metros tierra adentro desde el borde
              const alto = H * (0.55 + 0.45 * (N.ruido(nx * 1.7 + 9, nz * 1.7) * 0.5 + 0.5));
              const tierra = alto * (0.9 * suaveEntre(-1.5, 2.5, dm) + 0.1 * suaveEntre(-12, 0, dm)) + Math.max(0, c) * H * 0.6;
              h = dm < -12 ? -H * 0.12 : tierra - (1 - suaveEntre(-12, -1.5, dm)) * H * 0.12;
            } else h = -H * 0.12 + c * H * 0.3;
            h += formas.farallon(x, z, c < 0 ? suaveEntre(-0.14, -0.04, c) : 0);   // farallones solo cerca de la costa
            break;
          }
          case 'crater': { const anillo = Math.exp(-Math.pow((d - 0.18) / 0.09, 2)); const cono = Math.max(0, 1 - d * 1.6); h = (cono * 0.75 + anillo * 0.35 - (d < 0.18 ? (0.18 - d) * 2.4 : 0)) * H + N.fbm(nx * 2, nz * 2, oct) * H * 0.08; break; }
          default: h = 0;
        }
        t.alturas[j * r + i] = h + base;
      }
    }
    if (g.riscos > 0) ponerRiscos(esc, N, g.riscos);
    return esc;
  }

  // Riscos en las laderas altas y empinadas: bandas de roca con paredes verticales (escalones de la ladera) y
  // peñascos que asoman. riscos: 0–1. Solo donde ya hay pendiente y altura, así los valles y llanos no cambian.
  // Riscos en las laderas de un escenario ya hecho (los circuitos diseñados los ponen después de modelar el relieve)
  function riscosEnLaderas(esc, fuerza, semilla) {
    ponerRiscos(esc, crearRuido((semilla || (esc.terreno.gen && esc.terreno.gen.semilla) || 1) * 7919 + 13), fuerza);
  }
  function ponerRiscos(esc, N, fuerza) {
    const t = esc.terreno, r = t.res, h = t.alturas, p = paso(esc), m = t.tam / 2;
    const orig = h.slice();
    const rg = rangoAlturas(esc), agua = t.agua && t.agua.activa ? t.agua.nivel : rg.min;
    const span = Math.max(1, rg.max - Math.max(rg.min, agua));
    const escalon = clamp(span * 0.06, 4, 30);                // alto de cada banda de roca
    const L = clamp(escalon * 3, 12, 90);                      // tamaño de los peñascos
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i, h0 = orig[k];
      const dx = (orig[k + 1] - orig[k - 1]) / (2 * p), dz = (orig[k + r] - orig[k - r]) / (2 * p);
      const s = Math.hypot(dx, dz);
      const rel = (h0 - Math.max(rg.min, agua)) / span;
      const x = -m + i * p, z = -m + j * p;
      // dónde hay riscos: laderas de más de ~25° en la mitad alta, con manchas para que no sea todo igual
      const mancha = suaveEntre(-0.15, 0.2, N.fbm(x / (L * 6) + 40.3, z / (L * 6) - 17.1, 2));
      const w = fuerza * suaveEntre(0.35, 0.75, s) * suaveEntre(0.25, 0.55, rel) * mancha;
      if (w <= 0.001) continue;
      // escalones: la ladera se rompe en rellanos y paredes (desplazados con ruido para que no sean curvas de nivel)
      const hd = h0 + N.ruido(x / (L * 1.7) + 7.7, z / (L * 1.7)) * escalon * 0.6;
      const kk = Math.floor(hd / escalon), fr = hd / escalon - kk;
      const escal = (kk + suaveEntre(0.68, 0.9, fr)) * escalon - (hd - h0);
      // peñascos: crestas de un ruido que asoman como bloques de borde vivo
      const c = 1 - Math.abs(N.ruido(x / L - 3.1, z / L + 9.4));
      const pena = suaveEntre(0.78, 0.86, c) * escalon * 0.9 + suaveEntre(0.9, 0.97, c) * escalon * 0.6;
      h[k] = lerp(h0, escal, Math.min(1, w * 1.2)) + pena * w;
    }
    olvidarRango(esc);
  }

  // ---------------------------------------------------------------------------
  // 5. Pinceles (esculpir y pintar). Devuelven la región cambiada en índices de rejilla.
  // ---------------------------------------------------------------------------
  function regionPincel(esc, x, z, radio) {
    const r = esc.terreno.res, p = paso(esc), g = aRejilla(esc, x, z), rr = radio / p;
    return { i0: clamp(Math.floor(g.gi - rr), 0, r - 1), i1: clamp(Math.ceil(g.gi + rr), 0, r - 1), j0: clamp(Math.floor(g.gj - rr), 0, r - 1), j1: clamp(Math.ceil(g.gj + rr), 0, r - 1) };
  }
  function caida(d, radio) { if (d >= radio) return 0; return 0.5 * (Math.cos(Math.PI * d / radio) + 1); }

  // op: { modo: 'subir'|'bajar'|'suavizar'|'aplanar'|'ruido'|'nivel'|'meseta'|'canon'|'terrazas', x, z, radio,
  //       fuerza (m por aplicación o 0–1), objetivo (altura donde empieza el trazo), alto (m de la meseta o del cañón),
  //       repisas (escalones de las paredes del cañón), escalon (m de cada terraza) }
  function esculpir(esc, op) {
    const t = esc.terreno, r = t.res, h = t.alturas, p = paso(esc);
    const reg = regionPincel(esc, op.x, op.z, op.radio);
    const f0 = op.fuerza == null ? 1 : op.fuerza;
    const N = op.modo === 'ruido' ? crearRuido(op.semilla || 99) : null;
    const orig = op.modo === 'suavizar' ? h.slice() : null;
    for (let j = reg.j0; j <= reg.j1; j++) {
      for (let i = reg.i0; i <= reg.i1; i++) {
        const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p;
        const w = caida(Math.hypot(x - op.x, z - op.z), op.radio);
        if (w <= 0) continue;
        const k = j * r + i;
        switch (op.modo) {
          case 'subir': h[k] += f0 * w; break;
          case 'bajar': h[k] -= f0 * w; break;
          case 'suavizar': {
            let s = 0, n = 0;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
              const ii = i + di, jj = j + dj;
              if (ii < 0 || jj < 0 || ii >= r || jj >= r) continue;
              s += orig[jj * r + ii]; n++;
            }
            h[k] = lerp(orig[k], s / n, clamp(f0, 0, 1) * w);
            break;
          }
          case 'aplanar': case 'nivel': h[k] = lerp(h[k], op.objetivo, clamp(f0, 0, 1) * w); break;
          case 'ruido': h[k] += N.ruido(x * 0.08, z * 0.08) * f0 * w; break;
          case 'meseta': {
            // Sube hasta objetivo + alto con una pared vertical en el borde del pincel
            const d = Math.hypot(x - op.x, z - op.z), borde = Math.max(p * 1.2, op.radio * 0.12);
            const meta = op.objetivo + (op.alto == null ? 15 : op.alto);
            const pared = 1 - suaveEntre(op.radio - borde, op.radio, d);
            if (meta > h[k]) h[k] = lerp(h[k], meta, pared * clamp(f0 * 3, 0, 1));
            break;
          }
          case 'canon': {
            // Excava hasta objetivo − profundidad, con fondo plano y paredes en escalones
            const d = Math.hypot(x - op.x, z - op.z);
            const prof = op.alto == null ? 15 : op.alto;
            const t = d / op.radio;
            const fondo = op.objetivo - prof * (1 - perfilEscalones((t - 0.3) / 0.7, op.repisas || 2));
            if (fondo < h[k]) h[k] = lerp(h[k], fondo, clamp(f0 * 3, 0, 1));
            break;
          }
          case 'terrazas': {
            const st = Math.max(0.5, op.escalon || 6);
            const kk = Math.floor(h[k] / st), fr = h[k] / st - kk;
            const meta = (kk + suaveEntre(0.72, 0.95, fr)) * st;
            h[k] = lerp(h[k], meta, clamp(f0, 0, 1) * w);
            break;
          }
        }
      }
    }
    return reg;
  }

  // Pinta material (0 = volver a automático). Borde con algo de mezcla para que no quede recortado.
  function pintar(esc, op) {
    const t = esc.terreno, r = t.res, p = paso(esc);
    const reg = regionPincel(esc, op.x, op.z, op.radio);
    const rnd = mulberry32(Math.floor((op.x * 31 + op.z * 17) * 100) ^ 0x9e3779b9);
    for (let j = reg.j0; j <= reg.j1; j++) {
      for (let i = reg.i0; i <= reg.i1; i++) {
        const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p;
        const w = caida(Math.hypot(x - op.x, z - op.z), op.radio);
        if (w <= 0) continue;
        if (w > 0.45 || rnd() < w * 2) t.materiales[j * r + i] = op.material | 0;
      }
    }
    return reg;
  }

  // Allana un área circular hacia una altura (por defecto la media del centro), con transición suave en el borde.
  function allanarArea(esc, x, z, radio, objetivo, margen) {
    const t = esc.terreno, r = t.res, p = paso(esc);
    margen = margen == null ? Math.max(6, radio * 0.35) : margen;
    if (objetivo == null) {
      let s = 0, n = 0;
      for (let a = 0; a < 16; a++) { const ang = a / 16 * Math.PI * 2; s += alturaEn(esc, x + Math.cos(ang) * radio * 0.5, z + Math.sin(ang) * radio * 0.5); n++; }
      s += alturaEn(esc, x, z) * 4; n += 4;
      objetivo = s / n;
    }
    const reg = regionPincel(esc, x, z, radio + margen);
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const d = Math.hypot(-t.tam / 2 + i * p - x, -t.tam / 2 + j * p - z);
      if (d > radio + margen) continue;
      const w = d <= radio ? 1 : suave(1 - (d - radio) / margen);
      const k = j * r + i;
      t.alturas[k] = lerp(t.alturas[k], objetivo, w);
    }
    return { region: reg, altura: objetivo };
  }

  // Adapta el terreno de un pueblo conservando pendientes naturales <= maxPendiente (20% por defecto).
  // Solo allana la plaza central (~16 m) y, donde la ladera supera el 20%, excava y rellena en terrazas
  // (bancales siguiendo las curvas de nivel) reduciendo la pendiente navegable al <= 20% y pintando
  // roca expuesta en los taludes excavados en la pared.
  // Modos: 'adaptado' (defecto: conserva <= 20%, excava > 20%), 'terrazas' (bancales marcados en > 8%), 'plano'.
  function adaptarTerrenoPueblo(esc, x, z, radio, opts) {
    const o = opts || {};
    const modo = o.modo || 'adaptado';
    if (modo === 'plano') {
      return allanarArea(esc, x, z, radio, o.objetivo, o.margen);
    }

    const t = esc.terreno, r = t.res, p = paso(esc);
    const maxPend = clamp(o.maxPendiente == null ? 0.20 : o.maxPendiente, 0.08, 0.45);
    const radioPlaza = clamp(o.radioPlaza == null ? Math.min(16.5, radio * 0.28) : o.radioPlaza, 8, Math.min(20, radio * 0.45));
    const margenPlaza = Math.max(7.5, radioPlaza * 0.55);
    const margen = o.margen == null ? Math.max(12, radio * 0.34) : o.margen;
    const radioTotal = radio + margen;
    const reg = regionPincel(esc, x, z, radioTotal);
    const wGrid = reg.i1 - reg.i0 + 1;
    const hGrid = reg.j1 - reg.j0 + 1;
    const total = wGrid * hGrid;
    if (total <= 0) return { region: reg, altura: alturaEn(esc, x, z), terrazas: false };

    const orig = new Float32Array(total);
    const h = new Float32Array(total);
    const wZona = new Float32Array(total);
    const wPlaza = new Float32Array(total);
    const pendOrig = new Float32Array(total);

    // 1. Copia alturas y calcula pesos radiales + altura media natural de la plaza central
    let sumaPlaza = 0, pesoPlaza = 0;
    for (let j = reg.j0; j <= reg.j1; j++) {
      const lj = j - reg.j0;
      const wz = -t.tam / 2 + j * p;
      for (let i = reg.i0; i <= reg.i1; i++) {
        const li = i - reg.i0;
        const idxL = lj * wGrid + li;
        const wx = -t.tam / 2 + i * p;
        const val = t.alturas[j * r + i];
        orig[idxL] = val;
        h[idxL] = val;

        const d = Math.hypot(wx - x, wz - z);
        if (d <= radioTotal) {
          wZona[idxL] = d <= radio ? 1 : suave(1 - (d - radio) / Math.max(1, margen));
        }
        if (d <= radioPlaza + margenPlaza) {
          const wp = d <= radioPlaza ? 1 : suave(1 - (d - radioPlaza) / margenPlaza);
          wPlaza[idxL] = wp;
          if (d <= radioPlaza * 0.85) {
            const wCen = 1.0 + (1 - d / Math.max(1, radioPlaza * 0.85)) * 2.5;
            sumaPlaza += val * wCen;
            pesoPlaza += wCen;
          }
        }
      }
    }
    const hPlaza = o.objetivo != null ? o.objetivo : (pesoPlaza > 0 ? sumaPlaza / pesoPlaza : alturaEn(esc, x, z));

    // 2. Mide la pendiente natural original en cada celda (para distinguir zonas <= 20% de paredes > 20%)
    let maxPendInicial = 0;
    for (let lj = 0; lj < hGrid; lj++) {
      const jA = Math.max(0, lj - 1), jB = Math.min(hGrid - 1, lj + 1);
      const dZ = Math.max(1, jB - jA) * p;
      for (let li = 0; li < wGrid; li++) {
        const iA = Math.max(0, li - 1), iB = Math.min(wGrid - 1, li + 1);
        const dX = Math.max(1, iB - iA) * p;
        const idxL = lj * wGrid + li;
        const gx = (orig[lj * wGrid + iB] - orig[lj * wGrid + iA]) / dX;
        const gz = (orig[jB * wGrid + li] - orig[jA * wGrid + li]) / dZ;
        const s = Math.hypot(gx, gz);
        pendOrig[idxL] = s;
        if (wZona[idxL] > 0.5 && s > maxPendInicial) maxPendInicial = s;
      }
    }

    // 3. Conserva la pendiente natural también en la plaza cuando es <= 20%.
    //    Solo en modo 'terrazas' marca un bancal llano para la plaza central.
    if (modo === 'terrazas') {
      for (let idxL = 0; idxL < total; idxL++) {
        if (wPlaza[idxL] > 0) {
          h[idxL] = lerp(h[idxL], hPlaza, wPlaza[idxL] * 0.85);
        }
      }
    }

    // 4. Envolvente Lipschitz por barrido rápido (Fast Sweeping de corte y relleno):
    //    - hCorte (excavar la pared cuesta arriba): nunca supera vecino + lim*dist
    //    - hRelleno (terraplén cuesta abajo): nunca cae por debajo de vecino - lim*dist
    //    Teorema: cualquier mezcla convexa α·hCorte + (1-α)·hRelleno garantiza |∇h| <= lim en toda la aldea
    //    en O(N) y deja INTACTAS las zonas donde la pendiente natural ya era <= 20%.
    const vecinos8 = [
      [-1, 0, p], [1, 0, p], [0, -1, p], [0, 1, p],
      [-1, -1, p * Math.SQRT2], [1, -1, p * Math.SQRT2],
      [-1, 1, p * Math.SQRT2], [1, 1, p * Math.SQRT2]
    ];
    const barrerEnvolvente = (baseArr, limMax, esCorte) => {
      const out = new Float32Array(baseArr);
      const dirs = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
      for (let pas = 0; pas < 2; pas++) {
        for (let dIdx = 0; dIdx < 4; dIdx++) {
          const sx = dirs[dIdx][0], sy = dirs[dIdx][1];
          const iIni = sx > 0 ? 0 : wGrid - 1, iFin = sx > 0 ? wGrid : -1;
          const jIni = sy > 0 ? 0 : hGrid - 1, jFin = sy > 0 ? hGrid : -1;
          for (let lj = jIni; lj !== jFin; lj += sy) {
            for (let li = iIni; li !== iFin; li += sx) {
              const a = lj * wGrid + li;
              const wA = wZona[a];
              if (wA <= 0.001) continue;
              // En el interior del pueblo se exige limMax (20%); en el borde exterior vuelve a la ladera natural
              const lim = lerp(1.45, limMax, wA);
              let val = out[a];
              for (let vn = 0; vn < 8; vn++) {
                const ni = li + vecinos8[vn][0], nj = lj + vecinos8[vn][1];
                if (ni < 0 || ni >= wGrid || nj < 0 || nj >= hGrid) continue;
                const b = nj * wGrid + ni;
                const stepLim = lim * vecinos8[vn][2];
                if (esCorte) {
                  const top = out[b] + stepLim;
                  if (top < val) val = top;
                } else {
                  const bot = out[b] - stepLim;
                  if (bot > val) val = bot;
                }
              }
              out[a] = val;
            }
          }
        }
      }
      return out;
    };

    const aplicarCorteRelleno = (arr, limMax, sesgoCorte) => {
      const hCorte = barrerEnvolvente(arr, limMax, true);
      const hRelleno = barrerEnvolvente(arr, limMax, false);
      const out = new Float32Array(total);
      for (let idxL = 0; idxL < total; idxL++) {
        const wZ = wZona[idxL];
        if (wZ <= 0.001) { out[idxL] = arr[idxL]; continue; }
        out[idxL] = hCorte[idxL] * sesgoCorte + hRelleno[idxL] * (1 - sesgoCorte);
      }
      return out;
    };

    const necesitaRecorte = maxPendInicial > maxPend * 0.98 || modo === 'terrazas';
    if (necesitaRecorte) {
      // Corte y relleno equilibrado (ligero sesgo 0.52 a excavar en la pared cuesta arriba)
      let hSol = aplicarCorteRelleno(h, maxPend * 0.96, 0.52);

      // 5. Esculpido de terrazas (bancales siguiendo las curvas de nivel) en las zonas que superaban el 20%
      //    (o en todo terreno > 8% cuando el modo es 'terrazas').
      const pasoTer = modo === 'terrazas' ? 2.6 : 3.0;
      const umbralIni = modo === 'terrazas' ? 0.075 : (maxPend * 0.95);
      const umbralPleno = modo === 'terrazas' ? 0.19 : (maxPend + 0.14);
      const fuerzaTer = modo === 'terrazas' ? 0.78 : 0.58;
      const amplitudOnda = modo === 'terrazas' ? 0.80 : 0.66;

      let sPl = 0, pPl = 0;
      for (let idxL = 0; idxL < total; idxL++) {
        if (wPlaza[idxL] > 0.75) { sPl += hSol[idxL] * wPlaza[idxL]; pPl += wPlaza[idxL]; }
      }
      const hPlazaSol = pPl > 0 ? sPl / pPl : hPlaza;

      for (let idxL = 0; idxL < total; idxL++) {
        const wZ = wZona[idxL];
        if (wZ <= 0.01) continue;
        if (modo === 'terrazas' && wPlaza[idxL] > 0) {
          hSol[idxL] = lerp(hSol[idxL], hPlazaSol, wPlaza[idxL] * 0.85);
        }
        const pIni = pendOrig[idxL];
        if (pIni <= umbralIni) continue;
        const tPend = suave(clamp((pIni - umbralIni) / Math.max(0.04, umbralPleno - umbralIni), 0, 1));
        const mezcla = tPend * wZ * (modo === 'terrazas' ? (1 - wPlaza[idxL]) : 1) * fuerzaTer;
        if (mezcla <= 0.005) continue;
        const rel = (hSol[idxL] - hPlazaSol) / pasoTer;
        const entero = Math.floor(rel);
        const fase = rel - entero; // 0..1 dentro del bancal
        // Meseta suave en cada bancal y talud contenido en los bordes
        const faseTer = fase - (Math.sin(fase * Math.PI * 2) / (Math.PI * 2)) * amplitudOnda;
        const hTer = hPlazaSol + (entero + faseTer) * pasoTer;
        hSol[idxL] = lerp(hSol[idxL], hTer, mezcla);
      }

      // 6. Pasada final de envolvente Lipschitz garantizando pendiente <= 20% en toda la aldea (plaza integrada)
      hSol = aplicarCorteRelleno(hSol, maxPend * (modo === 'terrazas' ? 1.02 : 0.99), 0.50);
      h.set(hSol);
    }

    // 7. Vuelca alturas modificadas y pinta roca/estratos en los taludes excavados en la pared
    const hasVeg = t.vegetacion && t.vegetacion.length === r * r;
    for (let j = reg.j0; j <= reg.j1; j++) {
      const lj = j - reg.j0;
      for (let i = reg.i0; i <= reg.i1; i++) {
        const li = i - reg.i0;
        const idxL = lj * wGrid + li;
        const k = j * r + i;
        t.alturas[k] = h[idxL];
      }
    }
    for (let j = reg.j0; j <= reg.j1; j++) {
      const lj = j - reg.j0;
      const jA = Math.max(0, lj - 1), jB = Math.min(hGrid - 1, lj + 1);
      const dZ = Math.max(1, jB - jA) * p;
      for (let i = reg.i0; i <= reg.i1; i++) {
        const li = i - reg.i0;
        const idxL = lj * wGrid + li;
        if (wZona[idxL] <= 0.05) continue;
        const delta = orig[idxL] - h[idxL]; // > 0 = excavado en la pared
        if (Math.abs(delta) < 0.45) continue;
        const iA = Math.max(0, li - 1), iB = Math.min(wGrid - 1, li + 1);
        const dX = Math.max(1, iB - iA) * p;
        const pendPost = Math.hypot(
          (h[lj * wGrid + iB] - h[lj * wGrid + iA]) / dX,
          (h[jB * wGrid + li] - h[jA * wGrid + li]) / dZ
        );
        const k = j * r + i;
        // Talud excavado o corte de terraza empinado → roca en estratos (17) o piedra (4)
        if ((delta > 0.65 && pendPost > 0.16) || pendPost > 0.25) {
          if (!t.materiales[k] || t.materiales[k] <= 3 || t.materiales[k] === 10) {
            t.materiales[k] = pendPost > 0.27 ? 17 : 4;
          }
          if (hasVeg && pendPost > 0.23) t.vegetacion[k] = VEG_NADA;
        }
      }
    }

    olvidarRango(esc);
    return { region: reg, altura: hPlaza, terrazas: necesitaRecorte, maxPendInicial };
  }

  // ---------------------------------------------------------------------------
  // 5b. Vegetación baja: hierba, trigo, flores, hierba alta y bambú (se dibuja con js/pradera.js)
  // ---------------------------------------------------------------------------
  // Cada punto de la rejilla guarda un byte: 0 = automático (hierba según el suelo), 255 = nada (borrado a mano),
  // 1–250 = tipo pintado (0..4) y densidad: 1 + tipo·50 + (densidad − 1), con densidad 1–50;
  // 251–254 = juncos pintados con 4 niveles de densidad (25%, 50%, 75%, 100%) manteniendo compatibilidad total.
  const PRADERA = [['hierba', 'Hierba'], ['trigo', 'Trigo'], ['flores', 'Flores'], ['hierbaAlta', 'Hierba alta'], ['bambu', 'Bambú'], ['juncos', 'Juncos']];
  const VEG_NADA = 255;
  function codVegetacion(tipo, densidad) {
    const t = typeof tipo === 'number' ? tipo : PRADERA.findIndex(p => p[0] === tipo);
    if (t < 0) return 0;
    if (t === 5) return 251 + (clamp(Math.round(densidad * 4), 1, 4) - 1);
    return 1 + t * 50 + (clamp(Math.round(densidad * 50), 1, 50) - 1);
  }
  function decodVegetacion(v) {
    if (v === 0) return null;
    if (v === VEG_NADA) return { tipo: null, d: 0 };
    if (v >= 251) return { tipo: 'juncos', d: (v - 250) / 4 };
    v -= 1;
    return { tipo: PRADERA[Math.floor(v / 50)][0], d: (v % 50 + 1) / 50 };
  }
  const SUELOS_CON_HIERBA = { 1: 1, 2: 0.8, 10: 0.7 }; // hierba, hierba seca, musgo → cuánta hierba automática
  const ruidosVeg = new WeakMap();
  // Qué crece en un punto: { tipo, d (0–1), tinte (material del suelo) } o null
  function vegetacionEn(esc, x, z) {
    const t = esc.terreno, r = t.res;
    if (!dentro(esc, x, z)) return null;
    const g = aRejilla(esc, x, z), i = Math.round(g.gi), j = Math.round(g.gj), k = j * r + i;
    const mat = t.materiales[k] || 0;
    const pint = t.vegetacion ? decodVegetacion(t.vegetacion[k]) : null;
    const agua = t.agua && t.agua.activa ? t.agua.nivel : -Infinity;
    if (pint) {
      if (!pint.tipo) return null;
      const minAgua = pint.tipo === 'juncos' ? -0.35 : 0.2;
      if (alturaEn(esc, x, z) < agua + minAgua) return null;
      return { tipo: pint.tipo, d: pint.d, suelo: mat || materialAuto(esc, i, j, rangoCache(esc)), pintado: true };
    }
    if (!(t.hierbaAuto > 0)) return null;
    const pa = t.praderaAuto || { hierba: true, flores: true, hierbaAlta: true, juncos: true, trigo: false, bambu: false };
    const activos = [];
    if (pa.hierba !== false) activos.push('hierba');
    if (pa.flores !== false) activos.push('flores');
    if (pa.hierbaAlta !== false) activos.push('hierbaAlta');
    if (pa.trigo) activos.push('trigo');
    if (pa.bambu) activos.push('bambu');
    if (!activos.length) return null;
    const suelo = mat || materialAuto(esc, i, j, rangoCache(esc));
    const f = SUELOS_CON_HIERBA[suelo];
    if (!f) return null;
    if (pendienteIdx(esc, i, j) > 0.75) return null;
    if (alturaEn(esc, x, z) < agua + 0.4) return null;
    let N = ruidosVeg.get(t);
    if (!N || N.semilla !== t.gen.semilla) { N = crearRuido((t.gen.semilla || 1) * 13 + 5); N.semilla = t.gen.semilla; ruidosVeg.set(t, N); }
    const manchas = N.fbm(x / 45, z / 45, 3) * 0.5 + 0.5;               // claros y zonas tupidas
    const prado = N.ruido(x / 90 + 40, z / 90 - 17);                   // praderas con flores
    const alta = N.ruido(x / 70 - 9, z / 70 + 23);                     // matorral de hierba alta
    const d = clamp(t.hierbaAuto * f * (0.35 + manchas * 0.9), 0, 1);
    let tipo = activos[0];
    if (activos.length > 1) {
      if (pa.flores !== false && prado > 0.36) tipo = 'flores';
      else if (pa.trigo && prado < -0.18) tipo = 'trigo';
      else if (pa.bambu && alta < -0.25) tipo = 'bambu';
      else if (pa.hierbaAlta !== false && alta > 0.45 && suelo !== 2) tipo = 'hierbaAlta';
      else if (pa.hierba !== false) tipo = 'hierba';
      else {
        const idx = Math.floor(((N.ruido(x / 42 + 7, z / 42 - 11) * 0.5 + 0.5) * activos.length)) % activos.length;
        tipo = activos[Math.max(0, idx)];
      }
    }
    return { tipo, d: tipo === 'hierbaAlta' ? d * 0.75 : d, suelo };
  }
  // op: { x, z, radio, tipo: 'hierba'|'trigo'|'flores'|'hierbaAlta'|'bambu'|'auto'|'nada', densidad (0–1) }
  function pintarVegetacion(esc, op) {
    const t = esc.terreno, r = t.res, p = paso(esc);
    if (!t.vegetacion) t.vegetacion = new Uint8Array(r * r);
    const reg = regionPincel(esc, op.x, op.z, op.radio);
    const rnd = mulberry32(Math.floor((op.x * 29 + op.z * 13) * 100) ^ 0x51ed27);
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const w = caida(Math.hypot(-t.tam / 2 + i * p - op.x, -t.tam / 2 + j * p - op.z), op.radio);
      if (w <= 0) continue;
      if (!(w > 0.45 || rnd() < w * 2)) continue;
      const k = j * r + i;
      if (op.tipo === 'auto') t.vegetacion[k] = 0;
      else if (op.tipo === 'nada') t.vegetacion[k] = VEG_NADA;
      else t.vegetacion[k] = codVegetacion(op.tipo, (op.densidad == null ? 0.7 : op.densidad) * Math.min(1, 0.4 + w));
    }
    return reg;
  }

  // ---------------------------------------------------------------------------
  // 6. Caminos y pistas (curvas Catmull-Rom por puntos de control)
  // ---------------------------------------------------------------------------
  const TIPOS_CAMINO = [['tierra', 'Tierra', 3], ['grava', 'Grava', 9], ['asfalto', 'Asfalto (carretera)', 7], ['piedra', 'Empedrado', 13], ['arena', 'Arena', 5], ['barro', 'Barro', 8], ['nieve', 'Nieve pisada', 6], ['adoquin', 'Adoquín', 13], ['riachuelo', 'Riachuelo (agua)', 8]];
  // El riachuelo es el último tipo: no es una superficie de camino, es agua que corre en el sentido de los puntos
  const esRio = c => c && c.tipo === 'riachuelo';
  function profundidadRio(c) { return c.profundidad || clamp(c.ancho * 0.22, 0.5, 2); }

  function crearCamino(esc, opts) {
    opts = opts || {};
    const c = {
      id: nuevoId(esc, 'c'), nombre: opts.nombre || ('Camino ' + (esc.caminos.length + 1)),
      tipo: opts.tipo || 'tierra', ancho: opts.ancho || 6, cerrado: !!opts.cerrado,
      bordes: opts.bordes == null ? (opts.tipo === 'asfalto') : !!opts.bordes, // líneas blancas en los bordes
      puntos: (opts.puntos || []).map(p => ({ x: p.x, z: p.z })),
      tramos: (opts.tramos || []).map(t => Object.assign({}, t)),     // superficie distinta por tramos: [{ desde, hasta, tipo }]
      barreras: (opts.barreras || []).map(b => Object.assign({}, b))  // vallas y barreras: [{ tipo, lado, desde, hasta, separacion }]
    };
    esc.caminos.push(c);
    return c;
  }

  // Vallas y barreras que se ponen a los lados de un camino. paso: metros entre piezas. alto: m.
  const TIPOS_BARRERA = [
    ['cinta', 'Cinta de balizar', { paso: 4, alto: 1.0 }],
    ['valla_madera', 'Valla de madera', { paso: 2.5, alto: 1.1 }],
    ['guardarrail', 'Guardarraíl', { paso: 2, alto: 0.75 }],
    ['neumaticos', 'Muro de neumáticos', { paso: 0.75, alto: 0.75 }],
    ['muro', 'Muro de hormigón', { paso: 2, alto: 0.9 }],
    ['balas_paja', 'Balas de paja', { paso: 1.3, alto: 0.6 }],
    ['conos', 'Conos', { paso: 3, alto: 0.5 }],
    ['valla_publi', 'Vallas publicitarias', { paso: 3, alto: 1.2 }],
    ['seto', 'Seto', { paso: 2, alto: 1.3 }],
    ['muro_piedra', 'Muro de piedra', { paso: 2, alto: 1.0 }]
  ];
  const LADOS = [['ambos', 'Los dos lados'], ['izq', 'Izquierda'], ['der', 'Derecha']];
  function largoCamino(camino, muestras) { const mu = muestras || muestrearCamino(camino, 2); return mu.length ? mu[mu.length - 1].d : 0; }
  // ¿Está la distancia d (m desde el inicio) dentro del tramo [desde, hasta]? En un circuito el tramo puede dar la vuelta.
  function enTramo(t, d, cerrado) {
    if (t.hasta >= t.desde) return d >= t.desde && d <= t.hasta;
    return cerrado && (d >= t.desde || d <= t.hasta);
  }
  // Superficie del camino a d metros del inicio (el último tramo que la cubre manda)
  function superficieEn(camino, d) {
    const ts = camino.tramos || [];
    for (let k = ts.length - 1; k >= 0; k--) if (enTramo(ts[k], d, camino.cerrado)) return ts[k].tipo;
    return camino.tipo;
  }
  // Punto del camino más cercano a (x, z): { d, dist, lado (+1 izquierda, −1 derecha según el sentido), x, z }
  function proyectarEnCamino(camino, x, z, muestras) {
    const mu = muestras || muestrearCamino(camino, 1.5);
    let best = null;
    for (let k = 0; k + 1 < mu.length; k++) {
      const a = mu[k], b = mu[k + 1];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1);
      const px = a.x + dx * t, pz = a.z + dz * t, dist = Math.hypot(x - px, z - pz);
      if (!best || dist < best.dist) best = { d: a.d + (b.d - a.d) * t, dist, lado: (dx * (z - a.z) - dz * (x - a.x)) > 0 ? 1 : -1, x: px, z: pz };
    }
    return best;
  }
  // Camino que pisa un punto (para el juego: agarre, ruido, polvo): { camino, d, tipo, lateral } o null
  const cacheMuestras = new WeakMap();
  function caminoEn(esc, x, z) {
    let mejor = null;
    for (const c of esc.caminos) {
      if (c.puntos.length < 2) continue;
      let mu = cacheMuestras.get(c);
      const firma = JSON.stringify(c.puntos) + c.cerrado;
      if (!mu || mu.firma !== firma) { mu = muestrearCamino(c, 1.5); mu.firma = firma; cacheMuestras.set(c, mu); }
      const p = proyectarEnCamino(c, x, z, mu);
      if (p && p.dist <= c.ancho / 2 && (!mejor || p.dist < mejor.lateral)) mejor = { camino: c, d: p.d, tipo: superficieEn(c, p.d), lateral: p.dist };
    }
    return mejor;
  }

  // Muestrea la curva cada ~paso metros: [{ x, z, d (distancia acumulada) }]
  function muestrearCamino(camino, pasoM) {
    const P = camino.puntos;
    pasoM = pasoM || 2;
    if (P.length < 2) return P.map(p => ({ x: p.x, z: p.z, d: 0 }));
    const n = P.length, cerr = camino.cerrado && n >= 3;
    const get = k => cerr ? P[(k + n) % n] : P[clamp(k, 0, n - 1)];
    const segs = cerr ? n : n - 1;
    const out = [];
    let dAcum = 0, prev = null;
    for (let s = 0; s < segs; s++) {
      const p0 = get(s - 1), p1 = get(s), p2 = get(s + 1), p3 = get(s + 2);
      const largo = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const pasos = Math.max(1, Math.ceil(largo / pasoM));
      for (let q = 0; q < pasos; q++) {
        const t = q / pasos, t2 = t * t, t3 = t2 * t;
        const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        const pt = { x: cr(p0.x, p1.x, p2.x, p3.x), z: cr(p0.z, p1.z, p2.z, p3.z) };
        if (prev) dAcum += Math.hypot(pt.x - prev.x, pt.z - prev.z);
        pt.d = dAcum; out.push(pt); prev = pt;
      }
    }
    const ult = cerr ? P[0] : P[n - 1];
    dAcum += Math.hypot(ult.x - prev.x, ult.z - prev.z);
    out.push({ x: ult.x, z: ult.z, d: dAcum });
    return out;
  }

  // Alturas suavizadas a lo largo del camino (la rasante): media móvil de la altura del terreno
  function rasante(esc, muestras, ventana, cerrado) {
    const n = muestras.length;
    const base = muestras.map(m => alturaEn(esc, m.x, m.z));
    const w = ventana || 6, out = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      let s = 0, c = 0;
      for (let q = -w; q <= w; q++) {
        let kk = k + q;
        if (cerrado) kk = (kk + n) % n; else if (kk < 0 || kk >= n) continue;
        s += base[kk]; c++;
      }
      out[k] = s / c;
    }
    if (esc.terreno.agua && esc.terreno.agua.activa) for (let k = 0; k < n; k++) out[k] = Math.max(out[k], esc.terreno.agua.nivel + 0.4);
    return out;
  }

  // Ajusta el terreno al camino: lo allana a lo ancho con su rasante y suaviza los taludes.
  // opts: { margen (m de talud), ventana (muestras de la media móvil de la rasante), pintar,
  //         perfil(d, y) → y: retoca la rasante a d metros del inicio (cambios de rasante, saltos, terraplenes…),
  //         respetar(d) → true: deja el terreno como está ahí (p. ej. bajo un puente, donde pasa el río) }
  function ajustarTerrenoACamino(esc, camino, opts) {
    opts = opts || {};
    const mu = muestrearCamino(camino, Math.max(1, paso(esc) * 0.75));
    if (mu.length < 2) return null;
    const ras = rasante(esc, mu, opts.ventana || Math.round(10 / Math.max(1, paso(esc) * 0.75)), camino.cerrado);
    if (opts.perfil && !esRio(camino)) for (let k = 0; k < ras.length; k++) ras[k] = opts.perfil(mu[k].d, ras[k]);
    const t = esc.terreno, r = t.res, p = paso(esc);
    const rio = esRio(camino), prof = rio ? profundidadRio(camino) : 0;
    let margenK = null;
    if (rio) { // el agua solo baja: rasante que nunca sube en el sentido del río; el cauce se excava por debajo
      const orig = Float32Array.from(ras);
      for (let k = 1; k < ras.length; k++) ras[k] = Math.min(ras[k], ras[k - 1]);
      // donde atraviesa una loma corta más hondo: allí las laderas son más anchas (un valle, no una zanja)
      margenK = new Float32Array(ras.length);
      for (let k = 0; k < ras.length; k++) { margenK[k] = Math.max(4, camino.ancho * 1.2) + (orig[k] - ras[k]) * 4; ras[k] -= prof; }
    }
    const medio = camino.ancho / 2 + (rio ? 0.3 : 0.6);
    let margen = opts.margen == null ? Math.max(4, camino.ancho * 0.8) : opts.margen;
    if (margenK) margen = Math.min(80, Math.max(...margenK));
    const celda = 8, cubos = new Map();
    mu.forEach((m, k) => { const key = Math.floor(m.x / celda) + ',' + Math.floor(m.z / celda); if (!cubos.has(key)) cubos.set(key, []); cubos.get(key).push(k); });
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const m of mu) { minX = Math.min(minX, m.x); maxX = Math.max(maxX, m.x); minZ = Math.min(minZ, m.z); maxZ = Math.max(maxZ, m.z); }
    const lim = medio + margen;
    const g0 = aRejilla(esc, minX - lim, minZ - lim), g1 = aRejilla(esc, maxX + lim, maxZ + lim);
    const reg = { i0: clamp(Math.floor(g0.gi), 0, r - 1), i1: clamp(Math.ceil(g1.gi), 0, r - 1), j0: clamp(Math.floor(g0.gj), 0, r - 1), j1: clamp(Math.ceil(g1.gj), 0, r - 1) };
    const alcance = Math.ceil(lim / celda);
    const nuevas = t.alturas.slice();
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p;
      const cx = Math.floor(x / celda), cz = Math.floor(z / celda);
      let best = Infinity, bk = -1;
      for (let a = -alcance; a <= alcance; a++) for (let b = -alcance; b <= alcance; b++) {
        const l = cubos.get((cx + a) + ',' + (cz + b));
        if (!l) continue;
        for (const k of l) { const d = Math.hypot(mu[k].x - x, mu[k].z - z); if (d < best) { best = d; bk = k; } }
      }
      if (bk < 0 || best > lim) continue;
      const mk = margenK ? Math.min(80, margenK[bk]) : margen;
      if (best > medio + mk) continue;
      if (opts.respetar && opts.respetar(mu[bk].d)) continue;
      const w = best <= medio ? 1 : suave(1 - (best - medio) / mk);
      const k = j * r + i;
      if (rio) {
        // cauce redondeado: más hondo en el centro; solo excava, nunca levanta
        const fondo = ras[bk] + prof * 0.45 * Math.min(1, best / medio) ** 2;
        nuevas[k] = Math.min(t.alturas[k], lerp(t.alturas[k], fondo, w));
        if (opts.pintar !== false && best <= medio + 1 && !t.materiales[k]) t.materiales[k] = best <= medio * 0.7 ? 9 : 8;
        continue;
      }
      // Si hay varios caminos cerca, nos quedamos con el cambio de mayor peso
      nuevas[k] = lerp(t.alturas[k], ras[bk], w);
      if (opts.pintar && best <= camino.ancho / 2) t.materiales[k] = materialCamino(camino, mu[bk].d);
    }
    t.alturas.set(nuevas);
    return reg;
  }
  // Altura del agua a lo largo de un riachuelo (por muestra): fondo suavizado, que nunca sube, + 60 % de la hondura
  function nivelesRio(esc, camino, muestras) {
    const mu = muestras || muestrearCamino(camino, 1.5);
    const ras = rasante(esc, mu, 4, false);
    for (let k = 1; k < ras.length; k++) ras[k] = Math.min(ras[k], ras[k - 1]);
    const prof = profundidadRio(camino);
    return ras.map(v => v + prof * 0.6);
  }
  function materialCamino(c, d) { const tipo = d == null ? c.tipo : superficieEn(c, d); const t = TIPOS_CAMINO.find(x => x[0] === tipo); return t ? t[2] : 3; }
  function distanciaACamino(camino, x, z, muestras) {
    const mu = muestras || muestrearCamino(camino, 3);
    let best = Infinity;
    for (const m of mu) { const d = Math.hypot(m.x - x, m.z - z); if (d < best) best = d; }
    return best;
  }

  // ---------------------------------------------------------------------------
  // 7. Elementos
  // ---------------------------------------------------------------------------
  function copiaProfunda(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  function crearElemento(esc, tipo, x, z, props) {
    const def = TIPOS[tipo];
    if (!def) throw new Error('Tipo de elemento desconocido: ' + tipo);
    const el = {
      id: nuevoId(esc, tipo.slice(0, 3)), tipo,
      nombre: (props && props.nombre) || def.nombre,
      x: +x || 0, y: 0, z: +z || 0, rotY: 0, escala: 1,
      props: Object.assign(copiaProfunda(def.props), copiaProfunda(props || {}))
    };
    delete el.props.nombre;
    if (tipo === 'pueblo') {
      const baseCfg = cfgPuebloPorDefecto(hashTexto(el.id + esc.semilla), (el.props.cfg && el.props.cfg.size) || 3);
      el.props.cfg = el.props.cfg ? Object.assign(baseCfg, el.props.cfg) : baseCfg;
      if (el.props.cfg.style === 'andaluz' && (!props || !props.cfg || !props.cfg.casas)) el.props.cfg.casas = 'andaluza';
      if (!props || props.radio == null) el.props.radio = radioPueblo(el.props.cfg.size);
    }
    if (tipo === 'casa_pueblo') {
      const defCasa = CASAS_PUEBLO[el.props.modelo] || CASAS_PUEBLO.casa_entramado;
      el.props.huella = defCasa.huella.slice();
      if (!props || !props.nombre) el.nombre = defCasa.nombre;
    }
    if (tipo === 'mazmorra' && !el.props.dungeon) el.props.dungeon = { id: el.id, name: el.nombre, nivel: el.props.nivel };
    if (def.forma === 'area' && el.props.semilla === 1) el.props.semilla = 1 + (hashTexto(el.id + esc.id) % 99998);
    esc.elementos.push(el);
    return el;
  }
  function buscarElemento(esc, id) { return esc.elementos.find(e => e.id === id) || null; }
  function buscarCamino(esc, id) { return esc.caminos.find(c => c.id === id) || null; }
  function quitar(esc, id) {
    const a = esc.elementos.length, b = esc.caminos.length;
    esc.elementos = esc.elementos.filter(e => e.id !== id);
    esc.caminos = esc.caminos.filter(c => c.id !== id);
    return a !== esc.elementos.length || b !== esc.caminos.length;
  }
  function duplicarElemento(esc, id) {
    const e = buscarElemento(esc, id);
    if (!e) return null;
    const n = copiaProfunda(e);
    n.id = nuevoId(esc, e.tipo.slice(0, 3));
    n.x += 6; n.z += 6;
    esc.elementos.push(n);
    return n;
  }
  function radioElemento(el) {
    const p = el.props || {};
    if (p.radio) return p.radio * (el.escala || 1);
    switch (el.tipo) {
      case 'caja': case 'plataforma': return Math.hypot(p.ancho || 4, p.fondo || 4) / 2 * (el.escala || 1);
      case 'rampa': return Math.hypot(p.ancho || 8, p.largo || 12) / 2 * (el.escala || 1);
      case 'muro': return (p.largo || 20) / 2 * (el.escala || 1);
      case 'puerta_monumental': return Math.max((p.ancho || 6.5) * 0.85, (p.alto || 7.8) * 0.65) * (el.escala || 1);
      case 'puente_colgante': return Math.max((p.largo || 22) * 0.55, (p.ancho || 3.4)) * (el.escala || 1);
      case 'hoguera': return Math.max(2.6, (p.tam || 1.15) * 2.8) * (el.escala || 1);
      case 'cristal_magico': return Math.max(2.0, (p.tam || 1.6) * 1.8) * (el.escala || 1);
      case 'fumarola_lava': return Math.max((p.largo || 12) * 0.55, (p.ancho || 2.8) * 1.4) * (el.escala || 1);
      case 'ruina': return Math.max((p.ancho || 11) * 0.62, (p.alto || 8.5) * 0.45) * (el.escala || 1);
      case 'fauna': return Math.max(4.0, (p.radio || 26) * 0.45) * (el.escala || 1);
      case 'portal_magico': return Math.max((p.ancho || 3.6) * 0.95, (p.alto || 5.4) * 0.65) * (el.escala || 1);
      case 'cofre_tesoro': return Math.max(1.5, (p.tam || 1.15) * 1.6) * (el.escala || 1);
      case 'monolito': return ((p.estilo === 'menhir_circulo' ? 7.5 : (p.estilo === 'fuente_antigua' ? 4.4 : 3.2)) * (p.tam || 1.2)) * (el.escala || 1);
      case 'molino': return Math.max((p.radioAspas || 5.6) * 1.15, (p.alto || 12.5) * 0.48) * (el.escala || 1);
      case 'roca': return (p.tam || 3) * (el.escala || 1);
      case 'meta': case 'checkpoint': return (p.ancho || 12) / 2;
      default: return 3 * (el.escala || 1);
    }
  }

  // --- Lagos: vaso de orilla irregular excavado en el terreno ---
  function excavarLago(esc, el) {
    const t = esc.terreno, r = t.res, p = paso(esc), R = el.props.radio;
    const N = crearRuido((el.props.forma || 1) * 977 + 3);
    const rr = a => R * (0.78 + 0.34 * (N.fbm(Math.cos(a) * 1.4 + 5, Math.sin(a) * 1.4 + 5, 3) * 0.5 + 0.5));
    // nivel del agua: un poco por debajo del suelo más bajo de la orilla, para que no se salga
    let minOrilla = Infinity, suma = 0;
    for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2, x = el.x + Math.cos(a) * rr(a), z = el.z + Math.sin(a) * rr(a); const h = alturaEn(esc, x, z); minOrilla = Math.min(minOrilla, h); suma += h; }
    const W = Math.max(minOrilla, suma / 32 - 2) - 0.35;
    const prof = clamp(R * 0.07, 1.2, 6);
    const reg = regionPincel(esc, el.x, el.z, R * 2);
    const rios = esc.caminos.filter(c => esRio(c) && c.puntos.length >= 2).map(c => ({ c, mu: muestrearCamino(c, 3) }));
    const enRio = (x, z) => rios.some(o => distanciaACamino(o.c, x, z, o.mu) < o.c.ancho * 1.2);
    for (let j = reg.j0; j <= reg.j1; j++) for (let i = reg.i0; i <= reg.i1; i++) {
      const x = -t.tam / 2 + i * p, z = -t.tam / 2 + j * p, dx = x - el.x, dz = z - el.z;
      const dd = Math.hypot(dx, dz), tt = dd / rr(Math.atan2(dz, dx));
      const enDisco = dd < R * 1.4; // hasta donde se dibuja el agua del lago
      if (tt > 1.75 && !enDisco) continue;
      const k = j * r + i, h = t.alturas[k];
      if (tt < 1) {
        // vaso: hondo en el centro y subiendo suave hasta la orilla (justo por debajo del agua)
        t.alturas[k] = Math.min(h, W - 0.15 - prof * Math.pow(1 - tt * tt, 0.8));
      } else if (tt < 1.35) {
        // orilla: del nivel del agua al terreno, en suave
        const orilla = lerp(W + 0.08, h, suave((tt - 1) / 0.35));
        t.alturas[k] = h > W + 0.08 ? Math.min(h, orilla) : (enRio(x, z) ? h : W + 0.08); // reborde que contiene el agua, salvo donde entra un río
      } else if (h < W + 0.1 && !enRio(x, z)) {
        // más reborde donde el terreno baja por fuera (entero mientras quede dentro del disco de agua)
        t.alturas[k] = lerp(W + 0.1, h, enDisco ? 0 : suave(clamp((tt - 1.35) / 0.4, 0, 1)));
      }
      if (!t.materiales[k] && tt > 0.75 && tt < 1.15) t.materiales[k] = 5; // arena en la orilla
      else if (!t.materiales[k] && tt <= 0.75) t.materiales[k] = 8;      // barro en el fondo
    }
    el.props.nivel = Math.round((W - alturaEn(esc, el.x, el.z)) * 100) / 100;
    return reg;
  }

  // --- Puentes sobre caminos ---
  // Cruces de caminos con riachuelos: [{ camino, rio, d (m en el camino), x, z, dx, dz (dirección del camino) }]
  function crucesCaminoRio(esc) {
    const out = [];
    const rios = esc.caminos.filter(c => esRio(c) && c.puntos.length >= 2);
    for (const c of esc.caminos) {
      if (esRio(c) || c.puntos.length < 2) continue;
      const mc = muestrearCamino(c, 2);
      for (const rio of rios) {
        const mr = muestrearCamino(rio, 2);
        for (let a = 0; a + 1 < mc.length; a++) for (let b = 0; b + 1 < mr.length; b++) {
          const p = mc[a], q = mc[a + 1], u = mr[b], v = mr[b + 1];
          const d1x = q.x - p.x, d1z = q.z - p.z, d2x = v.x - u.x, d2z = v.z - u.z;
          const den = d1x * d2z - d1z * d2x;
          if (Math.abs(den) < 1e-9) continue;
          const s1 = ((u.x - p.x) * d2z - (u.z - p.z) * d2x) / den, s2 = ((u.x - p.x) * d1z - (u.z - p.z) * d1x) / den;
          if (s1 < 0 || s1 > 1 || s2 < 0 || s2 > 1) continue;
          const l = Math.hypot(d1x, d1z) || 1;
          const x = p.x + d1x * s1, z = p.z + d1z * s1;
          if (out.some(o => o.camino === c && o.rio === rio && Math.hypot(o.x - x, o.z - z) < 5)) continue; // el mismo cruce en el borde de dos tramos
          out.push({ camino: c, rio, d: p.d + (q.d - p.d) * s1, x, z, dx: d1x / l, dz: d1z / l });
        }
      }
    }
    return out;
  }
  // Coloca un puente en el camino más cercano: centrado, a lo largo de él, ancho como el camino y largo para cubrir el
  // cauce; la base a la altura de las orillas. Devuelve el camino o null.
  function ajustarPuenteACamino(esc, el, rioAncho) {
    let best = null;
    for (const c of esc.caminos) {
      if (esRio(c) || c.puntos.length < 2) continue;
      const pr = proyectarEnCamino(c, el.x, el.z);
      if (pr && pr.dist < Math.max(12, c.ancho) && (!best || pr.dist < best.pr.dist)) best = { c, pr };
    }
    if (!best) return null;
    const { c, pr } = best, def = PUENTES[el.props.modelo] || PUENTES.romano;
    const mu = muestrearCamino(c, 1);
    let k = mu.findIndex(m => m.d >= pr.d); if (k < 1) k = 1;
    const dx = mu[k].x - mu[k - 1].x, dz = mu[k].z - mu[k - 1].z, l = Math.hypot(dx, dz) || 1;
    el.x = Math.round(pr.x * 10) / 10; el.z = Math.round(pr.z * 10) / 10;
    el.rotY = Math.round(Math.atan2(-dz / l, dx / l) * 1800 / Math.PI) / 10;
    el.props.camino = c.id;
    if (!el.props.ancho) el.props.ancho = Math.max(def.calzada, c.ancho + 1);
    if (!el.props.largo) el.props.largo = Math.max(def.vano, (rioAncho || 5) * 2.2 + 8);
    const L = el.props.largo / 2;
    const hA = alturaEn(esc, el.x - dx / l * L, el.z - dz / l * L), hB = alturaEn(esc, el.x + dx / l * L, el.z + dz / l * L);
    el.y = Math.round((Math.max(hA, hB) - 0.2 - alturaEn(esc, el.x, el.z)) * 100) / 100;
    return c;
  }
  // Pone un puente en cada cruce de camino y riachuelo que no lo tenga. modelos: lista de modelos a repartir;
  // vados: cuántos cruces (los primeros de cada camino) se dejan como vado. Devuelve los puentes nuevos.
  function ponerPuentes(esc, opts) {
    opts = opts || {};
    const modelos = opts.modelos || ['romano'];
    const nuevos = [];
    let n = 0;
    const cruces = crucesCaminoRio(esc).sort((a, b) => a.camino === b.camino ? a.d - b.d : 0);
    const vistos = new Map();
    for (const cr of cruces) {
      const ya = esc.elementos.some(e => e.tipo === 'puente' && Math.hypot(e.x - cr.x, e.z - cr.z) < 15);
      const iC = (vistos.get(cr.camino.id) || 0); vistos.set(cr.camino.id, iC + 1);
      if (ya || iC < (opts.vados || 0)) continue;
      const el = crearElemento(esc, 'puente', cr.x, cr.z, { modelo: modelos[n++ % modelos.length], nombre: 'Puente ' + (esc.elementos.filter(e => e.tipo === 'puente').length + 1) });
      ajustarPuenteACamino(esc, el, cr.rio.ancho);
      nuevos.push(el);
    }
    return nuevos;
  }
  // Tramos de un camino que van por un puente: [{ d0, d1, alto (altura del tablero en los extremos), rampa, arco }]
  function puentesDeCamino(esc, c) {
    const out = [];
    for (const el of esc.elementos) {
      if (el.tipo !== 'puente' || el.props.camino !== c.id) continue;
      const def = PUENTES[el.props.modelo] || PUENTES.romano;
      const pr = proyectarEnCamino(c, el.x, el.z);
      if (!pr || pr.dist > c.ancho) continue;
      const L = (el.props.largo || def.vano) / 2;
      out.push({
        d0: pr.d - L, d1: pr.d + L,
        alto: alturaEn(esc, el.x, el.z) + (el.y || 0) + def.extremo,
        arco: Math.max(0, def.centro - def.extremo),
        rampa: Math.max(4, def.extremo * 3)
      });
    }
    return out;
  }

  // Terraplenes de los puentes de un camino: sube el terreno del camino antes y después de cada puente hasta la altura
  // del tablero, con una pendiente suave (como mucho «pendiente», 7 % por defecto). Sin ellos el camino tiene que subir
  // al tablero en unos pocos metros (una rampa de salto). El terreno bajo el puente (el cauce) no se toca.
  // opts: los de ajustarTerrenoACamino (su perfil y respetar se combinan con los de los puentes). Sin puentes: null.
  function terraplenesPuentes(esc, c, opts) {
    opts = opts || {};
    const pu = puentesDeCamino(esc, c);
    if (!pu.length) return null;
    const mu = muestrearCamino(c, 2), total = mu[mu.length - 1].d;
    const pend = opts.pendiente || 0.07;
    const largos = pu.map(b => {
      const sube = d => { const q = puntoEnD(mu, d, c.cerrado); return Math.max(0, b.alto - alturaEn(esc, q.x, q.z)); };
      return { b, antes: clamp(sube(b.d0 - 6) / pend, 12, 90), despues: clamp(sube(b.d1 + 6) / pend, 12, 90) };
    });
    const dist = (d, a) => { let x = d - a; if (c.cerrado) x = ((x % total) + total * 1.5) % total - total / 2; return x; };
    const perfil = (d, y) => {
      if (opts.perfil) y = opts.perfil(d, y);
      for (const { b, antes, despues } of largos) {
        const r0 = dist(d, b.d0), r1 = dist(d, b.d1);
        let f = 0;
        if (r0 < 0 && r0 > -antes) f = suave(1 + r0 / antes);
        else if (r1 > 0 && r1 < despues) f = suave(1 - r1 / despues);
        else if (r0 >= 0 && r1 <= 0) f = 1;
        if (f > 0) y = Math.max(y, lerp(y, b.alto - 0.1, f));
      }
      return y;
    };
    const respetar = d => (opts.respetar && opts.respetar(d)) || largos.some(({ b }) => dist(d, b.d0) > -1.5 && dist(d, b.d1) < 1.5);
    return ajustarTerrenoACamino(esc, c, Object.assign({}, opts, { perfil, respetar }));
  }
  function puntoEnD(mu, d, cerrado) {
    const total = mu[mu.length - 1].d;
    if (cerrado) d = ((d % total) + total) % total; else d = clamp(d, 0, total);
    let a = 0, b = mu.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (mu[m].d < d) a = m; else b = m; }
    const t = (d - mu[a].d) / Math.max(1e-6, mu[b].d - mu[a].d);
    return { x: lerp(mu[a].x, mu[b].x, t), z: lerp(mu[a].z, mu[b].z, t) };
  }

  // Nivel del agua en (x, z) combinando mar/plano global, lagos y riachuelos (-Infinity si está seco)
  const cacheNivelesRio = new WeakMap();
  function aguaEn(esc, x, z) {
    let nivel = -Infinity;
    const ag = esc.terreno.agua;
    if (ag && ag.activa) nivel = Math.max(nivel, ag.nivel);
    for (const el of esc.elementos || []) {
      if (el.tipo !== 'lago') continue;
      const r = (el.props && el.props.radio || 30) * 1.25;
      if (Math.hypot(x - el.x, z - el.z) <= r) {
        nivel = Math.max(nivel, alturaEn(esc, el.x, el.z) + (el.props && el.props.nivel || 0) + 0.05);
      }
    }
    for (const c of esc.caminos || []) {
      if (!esRio(c) || !c.puntos || c.puntos.length < 2) continue;
      let cache = cacheNivelesRio.get(c);
      const firma = JSON.stringify(c.puntos) + c.ancho;
      if (!cache || cache.firma !== firma) {
        const mu = muestrearCamino(c, 2);
        cache = { firma, mu, niv: nivelesRio(esc, c, mu) };
        cacheNivelesRio.set(c, cache);
      }
      const pr = proyectarEnCamino(c, x, z, cache.mu);
      if (pr && pr.dist <= c.ancho * 0.72) {
        let best = 0, bestD = Infinity;
        for (let k = 0; k < cache.mu.length; k++) {
          const dd = Math.abs(cache.mu[k].d - pr.d);
          if (dd < bestD) { bestD = dd; best = k; }
        }
        nivel = Math.max(nivel, cache.niv[best]);
      }
    }
    return nivel;
  }

  // Altura real de conducción en (x, z), teniendo en cuenta la rasante de puentes y rampas
  function alturaCalzadaEn(esc, x, z) {
    const yTerreno = alturaEn(esc, x, z);
    const hit = caminoEn(esc, x, z);
    if (!hit || esRio(hit.camino)) {
      return { y: yTerreno, enPuente: false, superficie: null, camino: null, d: 0 };
    }
    const puentes = puentesDeCamino(esc, hit.camino);
    let y = yTerreno, enPuente = false;
    if (puentes.length) {
      let mejor = null;
      for (const b of puentes) {
        const fuera = hit.d < b.d0 ? b.d0 - hit.d : hit.d > b.d1 ? hit.d - b.d1 : 0;
        if (fuera > b.rampa) continue;
        const t = 1 - fuera / b.rampa;
        const f = t * t * (3 - 2 * t);
        if (!mejor || f > mejor.f) {
          const extra = (fuera === 0 && b.d1 > b.d0) ? Math.sin(Math.PI * clamp((hit.d - b.d0) / (b.d1 - b.d0), 0, 1)) * (b.arco || 0) : 0;
          mejor = { alto: b.alto + extra, f, fuera };
        }
      }
      if (mejor) {
        const yTab = lerp(yTerreno, mejor.alto + 0.08, mejor.f);
        if (yTab > y) y = yTab;
        if (mejor.fuera === 0) enPuente = true;
      }
    }
    return { y, enPuente, superficie: enPuente ? 'piedra' : hit.tipo, camino: hit.camino, d: hit.d };
  }

  // --- Salidas del pueblo y caminos del escenario ---
  // El Creador de Pueblos hace cada salida como una calle recta desde la plaza hasta el borde de su terreno (un
  // cuadrado de lado max(240, (42 + 14·size + 65)·2) m), girado cfg.rotation grados. Ángulos locales con atan2(z, x).
  function mitadTerrenoPueblo(cfg) { return Math.max(240, (42 + 14 * ((cfg && cfg.size) || 3) + 65) * 2) / 2; }
  function puntoSalidaPueblo(el, angulo) {
    const cfg = el.props.cfg || {}, r = (cfg.rotation || 0) * Math.PI / 180, a = angulo * Math.PI / 180, h = mitadTerrenoPueblo(cfg);
    // la calle de salida llega hasta el borde del cuadrado: en diagonal, más lejos
    const lado = h / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    const lx = Math.cos(a) * lado, lz = Math.sin(a) * lado;
    return { x: el.x + lx * Math.cos(r) - lz * Math.sin(r), z: el.z + lx * Math.sin(r) + lz * Math.cos(r) };
  }
  function anguloLocalPueblo(el, x, z) {
    const r = ((el.props.cfg && el.props.cfg.rotation) || 0) * Math.PI / 180, dx = x - el.x, dz = z - el.z;
    const lx = dx * Math.cos(r) + dz * Math.sin(r), lz = -dx * Math.sin(r) + dz * Math.cos(r);
    return Math.round((((Math.atan2(lz, lx) * 180 / Math.PI) % 360 + 360) % 360) * 10) / 10;
  }
  // ¿Está (x, z) dentro del cuadrado de terreno del pueblo (donde mandan sus calles)?
  function dentroTerrenoPueblo(el, x, z, margen) {
    const cfg = el.props.cfg; if (!cfg) return false;
    const r = (cfg.rotation || 0) * Math.PI / 180, dx = x - el.x, dz = z - el.z;
    const lx = dx * Math.cos(r) + dz * Math.sin(r), lz = -dx * Math.sin(r) + dz * Math.cos(r);
    const h = mitadTerrenoPueblo(cfg) - (margen || 0);
    return Math.abs(lx) < h && Math.abs(lz) < h;
  }
  // Un camino que pasa por el pueblo: entra por una salida, rodea la plaza y sale por otra. Pone esas dos salidas al
  // pueblo y cambia los puntos del camino que quedaban dentro por el recorrido por sus calles. Devuelve true si lo hace.
  function atravesarPueblo(esc, el, c) {
    const cfg = el.props.cfg; if (!cfg || c.puntos.length < 2) return false;
    const mu = muestrearCamino(c, 2), n = mu.length;
    let k0 = 0;
    mu.forEach((m, k) => { if (Math.hypot(m.x - el.x, m.z - el.z) < Math.hypot(mu[k0].x - el.x, mu[k0].z - el.z)) k0 = k; });
    if (!dentroTerrenoPueblo(el, mu[k0].x, mu[k0].z)) return false;
    let a = k0, b = k0;
    while (a > 0 && dentroTerrenoPueblo(el, mu[a].x, mu[a].z)) a--;
    while (b < n - 1 && dentroTerrenoPueblo(el, mu[b].x, mu[b].z)) b++;
    if (dentroTerrenoPueblo(el, mu[a].x, mu[a].z) || dentroTerrenoPueblo(el, mu[b].x, mu[b].z)) return false; // pasa por la salida: no
    const angA = anguloLocalPueblo(el, mu[a].x, mu[a].z), angB = anguloLocalPueblo(el, mu[b].x, mu[b].z);
    cfg.exits = [{ angle: angA, gate: null, to: c.nombre, roadId: c.id }, { angle: angB, gate: null, to: c.nombre, roadId: c.id }];
    // recorrido por dentro: borde → calle de salida → alrededor de la plaza (radio 11 m) → calle de salida → borde
    const r = (cfg.rotation || 0) * Math.PI / 180;
    const polar = (angDeg, dist) => { const t = angDeg * Math.PI / 180, lx = Math.cos(t) * dist, lz = Math.sin(t) * dist; return { x: el.x + lx * Math.cos(r) - lz * Math.sin(r), z: el.z + lx * Math.sin(r) + lz * Math.cos(r) }; };
    let delta = ((angB - angA + 540) % 360) - 180;
    const dentro = [puntoSalidaPueblo(el, angA), polar(angA, 30), polar(angA, 13)];
    const pasos = Math.max(2, Math.ceil(Math.abs(delta) / 45));
    for (let k = 1; k < pasos; k++) dentro.push(polar(angA + delta * k / pasos, 11));
    dentro.push(polar(angB, 13), polar(angB, 30), puntoSalidaPueblo(el, angB));
    const dA = mu[a].d, dB = mu[b].d;
    const dP = c.puntos.map(p => proyectarEnCamino(c, p.x, p.z, mu).d);
    const antes = c.puntos.filter((p, i) => dP[i] <= dA), despues = c.puntos.filter((p, i) => dP[i] >= dB);
    const red = p => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
    c.puntos = antes.concat(dentro.map(red), despues);
    return true;
  }

  // Une los caminos que llegan al pueblo con sus salidas. desdeSalidas = true: los caminos van a las salidas que ya
  // tiene el pueblo (las elegidas en el Creador de Pueblos); si no, se crean salidas donde llegan los caminos.
  // Devuelve cuántos caminos se han conectado.
  function conectarCaminosPueblo(esc, el, opts) {
    opts = opts || {};
    const cfg = el.props.cfg; if (!cfg) return 0;
    const h = mitadTerrenoPueblo(cfg), dentroT = p => { const a = anguloLocalPueblo(el, p.x, p.z) * Math.PI / 180; const lado = h / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return Math.hypot(p.x - el.x, p.z - el.z) < lado * 0.995; };
    const usarSalidas = opts.desdeSalidas && Array.isArray(cfg.exits) && cfg.exits.length;
    const nuevas = [];
    let n = 0;
    for (const c of esc.caminos) {
      if (esRio(c) || c.puntos.length < 2) continue;
      for (const fin of [0, 1]) {
        const pts = fin ? c.puntos.slice().reverse() : c.puntos.slice();
        if (!dentroT(pts[0])) continue;
        const j = pts.findIndex(p => !dentroT(p));
        if (j < 0) continue; // el camino está entero dentro del pueblo
        const fuera = pts[j];
        let q, ang;
        if (usarSalidas) {
          let best = null;
          for (const e of cfg.exits) { const pq = puntoSalidaPueblo(el, e.angle); const d = Math.hypot(pq.x - fuera.x, pq.z - fuera.z); if (!best || d < best.d) best = { d, pq, e }; }
          q = best.pq; ang = best.e.angle; best.e.roadId = c.id; best.e.to = c.nombre;
        } else {
          // dirección por la que llega el camino: del centro al primer punto de fuera
          ang = anguloLocalPueblo(el, fuera.x, fuera.z);
          q = puntoSalidaPueblo(el, ang);
          nuevas.push({ angle: ang, gate: null, to: c.nombre, roadId: c.id });
        }
        const resto = pts.slice(j);
        const nuevo = [{ x: Math.round(q.x * 10) / 10, z: Math.round(q.z * 10) / 10 }].concat(resto);
        c.puntos = fin ? nuevo.reverse() : nuevo;
        n++;
      }
    }
    if (!usarSalidas && nuevas.length) cfg.exits = nuevas;
    return n;
  }

  // Coloca un pueblo: conserva pendientes naturales <= 20% y excava terrazas donde el terreno supera el 20%.
  function prepararPueblo(esc, el, opts) {
    if (el.tipo !== 'pueblo') return null;
    const cfg = el.props.cfg || (el.props.cfg = cfgPuebloPorDefecto(1, 3));
    el.props.radio = el.props.radio || radioPueblo(cfg.size);
    const o = opts || {};
    const modo = o.modo || cfg.terrenoModo || 'adaptado';
    const maxPendiente = o.maxPendiente != null ? o.maxPendiente : (cfg.maxPendiente != null ? cfg.maxPendiente : 0.20);
    return adaptarTerrenoPueblo(esc, el.x, el.z, el.props.radio * 0.92, {
      modo,
      maxPendiente,
      radioPlaza: o.radioPlaza
    }).region;
  }

  // ---------------------------------------------------------------------------
  // 8. Plantillas
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Cuevas multi-bóveda: generador de cámaras, espina continua y excavado/macizo en montaña
  // ---------------------------------------------------------------------------
  const NOMBRES_BOVEDA = ['Vestíbulo', 'Gran Bóveda', 'Gruta Interior', 'Cámara Profunda', 'Galería Oculta', 'Santuario'];
  const NOMBRES_ABISMO = ['Puente del Abismo', 'Garganta Subterránea', 'Paso del Pozo Negro', 'Puente de Khazad-dûm'];
  const esSueloAbismo = s => s === 'abismo_viaducto' || s === 'abismo_colgante' || s === 'abismo_hierro';
  function estiloPuenteDeSuelo(s) {
    if (s === 'abismo_colgante') return 'cuerda';
    if (s === 'abismo_hierro') return 'hierro';
    return 'piedra_enana';
  }

  function generarBovedasCueva(numBovedas, semilla, baseAncho, baseAlto, opts) {
    const o = opts || {};
    const n = clamp(Math.round(numBovedas || 4), 1, 6);
    const rng = crearAzar((semilla || 1) * 7919 + n * 131);
    const w0 = clamp(baseAncho || 6.5, 3, 28);
    const h0 = clamp(baseAlto || 5.0, 2.5, 22);
    const lista = [];
    let signo = rng.next() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      let ancho, alto, largo, giro;
      if (i === 0) {
        ancho = +(clamp(w0 * rng.range(1.08, 1.32), 4, 28)).toFixed(1);
        alto = +(clamp(h0 * rng.range(1.04, 1.24), 3, 22)).toFixed(1);
        largo = +(rng.range(9.5, 13.5)).toFixed(1);
        giro = 0;
      } else if (i === n - 1 && n >= 3) {
        ancho = +(clamp(w0 * rng.range(1.55, 2.25), 6, 36)).toFixed(1);
        alto = +(clamp(h0 * rng.range(1.45, 2.05), 4.5, 28)).toFixed(1);
        largo = +(rng.range(13, 19.5)).toFixed(1);
        giro = Math.round(signo * rng.range(14, 34));
      } else {
        ancho = +(clamp(w0 * rng.range(1.3, 2.05), 5, 34)).toFixed(1);
        alto = +(clamp(h0 * rng.range(1.22, 1.85), 3.8, 26)).toFixed(1);
        largo = +(rng.range(11, 18)).toFixed(1);
        giro = Math.round(signo * rng.range(16, 38));
      }
      signo = -signo;
      lista.push({
        nombre: NOMBRES_BOVEDA[i] || ('Bóveda ' + (i + 1)),
        ancho, alto, largo, giro,
        suelo: 'heredar'
      });
    }
    // Generación aleatoria de bóveda con abismo subterráneo y puente/viaducto (en cuevas de 3+ bóvedas)
    if (o.puentesAbismo !== false && n >= 3 && (o.forzarAbismo || rng.next() < 0.78)) {
      const idxAb = n === 3 ? 1 : rng.int(1, n - 2);
      const bAb = lista[idxAb];
      bAb.ancho = +(clamp(Math.max(bAb.ancho, Math.max(12.5, w0 * 1.85)), 11.5, 36)).toFixed(1);
      bAb.alto = +(clamp(Math.max(bAb.alto, Math.max(9.5, h0 * 1.6)), 8.5, 28)).toFixed(1);
      bAb.largo = +(clamp(Math.max(bAb.largo, rng.range(17.5, 25.0)), 16.5, 34)).toFixed(1);
      bAb.giro = clamp(bAb.giro, -10, 10);
      const esGrande = w0 >= 9 || o.perfilBoveda === 'moria';
      bAb.suelo = rng.pick(esGrande
        ? ['abismo_viaducto', 'abismo_viaducto', 'abismo_colgante', 'abismo_hierro']
        : ['abismo_colgante', 'abismo_viaducto', 'abismo_colgante', 'abismo_hierro']);
      bAb.nombre = rng.pick(NOMBRES_ABISMO);
    }
    return lista;
  }

  function aplicarEstiloMoriaCueva(el) {
    if (!el || !el.props) return el;
    const p = el.props;
    p.ancho = Math.max(10.5, p.ancho || 11.5);
    p.alto = Math.max(9.5, p.alto || 10.5);
    p.perfilBoveda = 'moria';
    p.paredModo = 'polyhaven';
    p.paredPolyHaven = 'stone_wall';
    p.suelo = 'empedrado';
    p.columnas = 'moria';
    p.densidadColumnas = 0.85;
    p.columnaPolyHaven = 'rock_wall_04';
    p.detallesPared = 'moria';
    p.detallePolyHaven = 'stone_wall';
    p.iluminacion = 'braseros_moria';
    p.luzPuerta = 1.45;
    p.alcanceLuzPuerta = 38;
    p.hazPuerta = true;
    p.intensidadAntorchas = 1.1;
    p.alcanceAntorchas = 1.15;
    p.densidadAntorchas = 1.0;
    p.luzAmbienteCueva = 0.06;
    p.estalactitas = true;
    p.gotas = true;
    p.intensidadGotas = 0.72;
    p.hierbas = true;
    p.densidadHierbas = 0.78;
    p.puentesAbismo = true;
    p.escalaTex = 3.6;
    p.numBovedas = 4;
    p.bovedas = [
      { nombre: 'Umbral de Durin', ancho: 12.5, alto: 11.0, largo: 16.0, giro: 0, suelo: 'empedrado' },
      { nombre: 'Gran Sala de las Columnas', ancho: 25.0, alto: 19.5, largo: 30.0, giro: 6, suelo: 'lajas' },
      { nombre: 'Puente de Khazad-dûm', ancho: 22.0, alto: 18.0, largo: 24.0, giro: -6, suelo: 'abismo_viaducto' },
      { nombre: 'Cámara de Khazad', ancho: 22.0, alto: 17.5, largo: 24.0, giro: 10, suelo: 'losas_enanas' }
    ];
    return el;
  }

  function obtenerBovedasCueva(el) {
    const p = (el && el.props) || {};
    if (Array.isArray(p.bovedas) && p.bovedas.length) {
      return p.bovedas.slice(0, 6).map((b, i) => ({
        nombre: b.nombre || NOMBRES_BOVEDA[i] || ('Bóveda ' + (i + 1)),
        ancho: clamp(Number(b.ancho) || p.ancho || 6.5, 3, 44),
        alto: clamp(Number(b.alto) || p.alto || 5.0, 2.5, 34),
        largo: clamp(Number(b.largo) || 12, 5, 54),
        giro: clamp(Number(b.giro) || 0, -60, 60),
        suelo: b.suelo || 'heredar'
      }));
    }
    if (p.numBovedas != null && p.numBovedas >= 1) {
      return generarBovedasCueva(p.numBovedas, p.semilla || 1, p.ancho || 6.5, p.alto || 5.0, {
        puentesAbismo: p.puentesAbismo !== false,
        perfilBoveda: p.perfilBoveda
      });
    }
    // Compatibilidad con cuevas antiguas de una sola cámara
    return [{
      nombre: 'Bóveda principal',
      ancho: clamp(p.ancho || 6, 3, 44),
      alto: clamp(p.alto || 4.8, 2.5, 34),
      largo: clamp(p.fondo || 18, 6, 70),
      giro: 0,
      suelo: 'heredar'
    }];
  }

  // Calcula la espina continua 2D en espacio local de la cueva (boca en z=+0.55 mirando a +Z, interior hacia -Z)
  function calcularEspinaCueva(el, opts) {
    const p = (el && el.props) || {};
    const s = (opts && opts.conEscala) ? (el.escala || 1) : 1;
    const wBoca = clamp(p.ancho || 6.5, 3, 28) * s * 0.5;
    const hBoca = clamp(p.alto || 5.0, 2.5, 22) * s;
    const tunel = !!p.tunel;
    const esMoria = p.perfilBoveda === 'moria';
    const sueloBase = p.suelo || (p.bovedas || p.numBovedas ? 'baldosas' : 'natural');
    const bovedas = obtenerBovedasCueva(el).map(b => ({
      nombre: b.nombre,
      halfW: b.ancho * s * 0.5,
      alto: b.alto * s,
      largo: b.largo * s,
      giroRad: (b.giro || 0) * Math.PI / 180,
      suelo: b.suelo && b.suelo !== 'heredar' ? b.suelo : sueloBase
    }));

    const muestras = [];
    const camaras = [];
    let x = 0, z = 0.55 * s, theta = 0, dist = 0;

    const pushMuestra = (hw, al, camIdx, esCuello, suelo) => {
      const tx = Math.sin(theta), tz = -Math.cos(theta);
      const nx = -tz, nz = tx; // normal a la derecha del avance (+X cuando theta=0)
      muestras.push({ x, z, tx, tz, nx, nz, halfW: hw, alto: al, dist, camIdx, esCuello, suelo });
    };

    const avanzarTramo = (len, dTheta, pasos, fnDim, camIdx, esCuello, suelo) => {
      const nP = Math.max(2, pasos);
      const ds = len / nP;
      const th0 = theta;
      for (let k = 1; k <= nP; k++) {
        const t = k / nP;
        const st = t * t * (3 - 2 * t);
        theta = th0 + dTheta * st;
        const tx = Math.sin(theta), tz = -Math.cos(theta);
        x += tx * ds;
        z += tz * ds;
        dist += ds;
        const dim = fnDim(t);
        pushMuestra(dim.hw, dim.al, camIdx, esCuello, suelo);
      }
    };

    // Punto inicial en el umbral de la boca
    pushMuestra(wBoca, hBoca, 0, true, bovedas[0].suelo);

    // Cuello de entrada desde z=+0.55 hacia el interior de la montaña
    const lenEntrada = 2.6 * s;
    avanzarTramo(lenEntrada, 0, 3, t => ({
      hw: lerp(wBoca, bovedas[0].halfW * 0.78, t * t * (3 - 2 * t)),
      al: lerp(hBoca, bovedas[0].alto * 0.84, t * t * (3 - 2 * t))
    }), 0, true, bovedas[0].suelo);

    for (let ci = 0; ci < bovedas.length; ci++) {
      const b = bovedas[ci];
      // Si no es la primera cámara, añade un paso abovedado natural (o portal monumental en Moria)
      if (ci > 0) {
        const prev = bovedas[ci - 1];
        const wCuello = Math.max(esMoria ? 3.8 * s : 2.1 * s, Math.min(prev.halfW, b.halfW) * (esMoria ? 0.66 : 0.56));
        const hCuello = Math.max(esMoria ? 4.4 * s : 2.6 * s, Math.min(prev.alto, b.alto) * (esMoria ? 0.78 : 0.70));
        const lenCuello = clamp((prev.halfW + b.halfW) * (esMoria ? 0.34 : 0.42), 3.0 * s, 6.8 * s);
        const nC = Math.max(4, Math.round(lenCuello / (1.05 * s)));
        avanzarTramo(lenCuello, b.giroRad, nC, t => {
          const pinch = Math.sin(t * Math.PI);
          const hwBase = lerp(prev.halfW * (esMoria ? 0.84 : 0.72), b.halfW * (esMoria ? 0.84 : 0.74), t);
          const alBase = lerp(prev.alto * (esMoria ? 0.88 : 0.78), b.alto * (esMoria ? 0.88 : 0.80), t);
          return {
            hw: lerp(hwBase, wCuello, pinch * (esMoria ? 0.65 : 0.85)),
            al: lerp(alBase, hCuello, pinch * (esMoria ? 0.55 : 0.75))
          };
        }, ci, true, t => t < 0.5 ? prev.suelo : b.suelo);
        // Asegurar suelo de cadena simple en las últimas muestras
        for (let k = muestras.length - nC; k < muestras.length; k++) {
          if (typeof muestras[k].suelo === 'function') muestras[k].suelo = (k - (muestras.length - nC) < nC * 0.5) ? prev.suelo : b.suelo;
        }
      }

      const dInicio = dist;
      const idxIni = muestras.length;
      const pasosCam = Math.max(6, Math.round(b.largo / (esMoria ? 1.35 * s : 1.05 * s)));
      const giroInterno = ci === 0 ? b.giroRad * 0.5 : (b.giroRad * (esMoria ? 0.08 : 0.18));
      avanzarTramo(b.largo, giroInterno, pasosCam, t => {
        // Perfil de cámara: en Moria las salas son más arquitectónicas y anchas de principio a fin
        const campana = Math.pow(Math.sin(t * Math.PI), esMoria ? 0.36 : 0.78);
        const factorFin = (ci === bovedas.length - 1 && !tunel && t > 0.82) ? (1 - Math.pow((t - 0.82) / 0.18, 2) * (esMoria ? 0.12 : 0.24)) : 1;
        return {
          hw: b.halfW * (esMoria ? (0.86 + 0.14 * campana) : (0.72 + 0.30 * campana)) * factorFin,
          al: b.alto * (esMoria ? (0.90 + 0.10 * campana) : (0.78 + 0.24 * campana)) * (0.94 + 0.06 * factorFin)
        };
      }, ci, false, b.suelo);
      const idxMid = Math.min(muestras.length - 1, idxIni + Math.floor(pasosCam * 0.5));
      const mid = muestras[idxMid];
      camaras.push({
        idx: ci,
        nombre: b.nombre,
        cx: mid.x,
        cz: mid.z,
        halfW: b.halfW,
        alto: b.alto,
        largo: b.largo,
        theta: Math.atan2(mid.tx, -mid.tz),
        distInicio: dInicio,
        distFin: dist,
        suelo: b.suelo
      });
    }

    if (tunel) {
      const ult = bovedas[bovedas.length - 1];
      avanzarTramo(3.0 * s, 0, 3, t => ({
        hw: lerp(ult.halfW * 0.74, wBoca, t * t * (3 - 2 * t)),
        al: lerp(ult.alto * 0.80, hBoca, t * t * (3 - 2 * t))
      }), bovedas.length - 1, true, ult.suelo);
    }

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const m of muestras) {
      if (m.x - m.halfW < minX) minX = m.x - m.halfW;
      if (m.x + m.halfW > maxX) maxX = m.x + m.halfW;
      if (m.z - m.halfW < minZ) minZ = m.z - m.halfW;
      if (m.z + m.halfW > maxZ) maxZ = m.z + m.halfW;
    }

    return {
      muestras,
      camaras,
      longitudTotal: dist,
      bocaSalida: muestras[muestras.length - 1],
      bounds: { minX, maxX, minZ, maxZ }
    };
  }

  // Posiciones deterministas de las columnas interiores de una cueva (compartidas entre geometría 3D y colisionadores MundoSDK)
  function calcularColumnasCueva(el, esp) {
    const p = (el && el.props) || {};
    const modo = p.columnas || 'ninguna';
    if (modo === 'ninguna' || !esp || !esp.muestras || !esp.camaras) return [];
    const dens = clamp(p.densidadColumnas == null ? 0.7 : p.densidadColumnas, 0.15, 1.0);
    const rng = crearAzar(((p.semilla || 1) * 193 + 53) | 0);
    const ms = esp.muestras;
    const cols = [];

    const muestraEnDist = (d) => {
      for (let i = 0; i < ms.length - 1; i++) {
        if (ms[i + 1].dist >= d) {
          const a = ms[i], b = ms[i + 1];
          const t = clamp((d - a.dist) / Math.max(1e-4, b.dist - a.dist), 0, 1);
          return {
            x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
            nx: lerp(a.nx, b.nx, t), nz: lerp(a.nz, b.nz, t),
            tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t),
            halfW: lerp(a.halfW, b.halfW, t), alto: lerp(a.alto, b.alto, t),
            suelo: t < 0.5 ? a.suelo : b.suelo
          };
        }
      }
      return ms[ms.length - 1];
    };

    for (let ci = 0; ci < esp.camaras.length; ci++) {
      const cam = esp.camaras[ci];
      if (esSueloAbismo(cam.suelo)) continue;
      if (cam.halfW < 4.1 || cam.largo < 7.0) continue;
      const esMoriaCol = modo === 'moria';
      const pasoCol = esMoriaCol ? clamp(cam.halfW * 0.48, 4.6, 7.0) : 4.2;
      const maxPares = Math.max(1, Math.min(esMoriaCol ? 6 : 4, Math.floor((cam.largo - 3.6) / pasoCol)));
      const nPares = Math.max(1, Math.round(maxPares * dens));
      const d0 = cam.distInicio + Math.max(2.6, cam.largo * (esMoriaCol ? 0.14 : 0.20));
      const d1 = cam.distFin - Math.max(2.6, cam.largo * (esMoriaCol ? 0.14 : 0.20));
      const esPerfilMoria = p.perfilBoveda === 'moria';
      const esPerfilOjival = p.perfilBoveda === 'ojival';

      for (let k = 0; k < nPares; k++) {
        const f = nPares === 1 ? 0.5 : k / (nPares - 1);
        const m = muestraEnDist(lerp(d0, d1, f));
        if (!m || m.halfW < 3.8) continue;
        const nLen = Math.hypot(m.nx, m.nz) || 1;
        const unx = m.nx / nLen, unz = m.nz / nLen;
        const rotY = Math.atan2(m.tx, -m.tz);

        // En salas enormes estilo Moria (halfW >= 10.5 m) creamos doble fila monumental: nave central + naves laterales
        const filasLat = [];
        if (esMoriaCol && m.halfW >= 10.5) {
          filasLat.push({ latAbs: Math.max(3.6, m.halfW * 0.36), radioMul: 1.08, interior: true });
          filasLat.push({ latAbs: Math.min(m.halfW - 1.5, m.halfW * 0.74), radioMul: 0.96, interior: false });
        } else {
          const latAbs = Math.max(esMoriaCol ? 2.85 : 2.35, m.halfW * (esMoriaCol ? 0.56 : 0.62));
          if (latAbs <= m.halfW - 0.85) filasLat.push({ latAbs, radioMul: 1.0, interior: true });
        }

        let estilo = modo;
        if (modo === 'mixto') {
          const sC = m.suelo || cam.suelo || 'natural';
          estilo = (sC === 'baldosas' || sC === 'losas_enanas' || sC === 'marmol' || sC === 'adoquin' || sC === 'polyhaven') ? 'templo' : 'pilares_roca';
        }

        for (const fila of filasLat) {
          const radioBase = esMoriaCol
            ? clamp(m.halfW * 0.088, 0.55, 1.28) * fila.radioMul
            : clamp(m.halfW * 0.085, 0.34, 0.68);
          const uArc = clamp(fila.latAbs / Math.max(1, m.halfW), 0.08, 0.92);
          let altoTecho;
          if (esPerfilMoria) {
            // Muros verticales altos hasta ~66% y bóveda tallada apuntada arriba
            altoTecho = m.alto * (0.64 + 0.36 * Math.pow(Math.max(0.05, 1 - uArc), 0.72)) + 0.45;
          } else if (esPerfilOjival) {
            altoTecho = m.alto * Math.pow(Math.max(0.12, 1 - Math.pow(uArc, 1.55)), 0.74) + 0.38;
          } else {
            altoTecho = m.alto * Math.pow(Math.max(0.18, 1 - uArc * uArc), 0.82) + 0.32;
          }

          for (const lado of [-1, 1]) {
            const esRota = estilo === 'ruinas' && rng.next() < 0.42;
            const altoCol = esRota ? altoTecho * (0.38 + rng.next() * 0.28) : altoTecho;
            cols.push({
              x: m.x + unx * lado * fila.latAbs,
              z: m.z + unz * lado * fila.latAbs,
              alto: altoCol,
              altoTecho,
              radio: radioBase * (estilo === 'pilares_roca' ? (0.95 + rng.next() * 0.25) : 1.0),
              estilo,
              rota: esRota,
              rotY,
              lado,
              camIdx: ci,
              filaInterior: fila.interior,
              indicePar: k
            });
          }
        }
      }
    }
    return cols;
  }

  // Geometría determinista de los puentes/viaductos que salvan abismos interiores de una cueva (compartida entre 3D y MundoSDK)
  function calcularPuentesCueva(el, esp) {
    if (!esp || !esp.muestras || !esp.camaras || esp.muestras.length < 2) return [];
    const ms = esp.muestras;
    const muestraEnDist = (d) => {
      for (let i = 0; i < ms.length - 1; i++) {
        if (ms[i + 1].dist >= d) {
          const a = ms[i], b = ms[i + 1];
          const t = clamp((d - a.dist) / Math.max(1e-4, b.dist - a.dist), 0, 1);
          return {
            x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
            nx: lerp(a.nx, b.nx, t), nz: lerp(a.nz, b.nz, t),
            tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t),
            halfW: lerp(a.halfW, b.halfW, t), alto: lerp(a.alto, b.alto, t)
          };
        }
      }
      return ms[ms.length - 1];
    };
    const puentes = [];
    for (let ci = 0; ci < esp.camaras.length; ci++) {
      const cam = esp.camaras[ci];
      if (!esSueloAbismo(cam.suelo)) continue;
      const margen = Math.min(2.1, cam.largo * 0.13);
      const dIni = cam.distInicio + margen;
      const dFin = cam.distFin - margen;
      if (dFin - dIni < 5.5) continue;
      const pIni = muestraEnDist(dIni);
      const pFin = muestraEnDist(dFin);
      const dx = pFin.x - pIni.x;
      const dz = pFin.z - pIni.z;
      const largo = Math.hypot(dx, dz);
      if (largo < 5.2) continue;
      const estilo = estiloPuenteDeSuelo(cam.suelo);
      const ancho = clamp(cam.halfW * 0.42, 2.8, 5.2);
      const flecha = estilo === 'piedra_enana'
        ? clamp(largo * 0.055, 0.7, 1.8)
        : clamp(largo * 0.072, 0.9, 2.4);
      const profAbismo = clamp(14.0 + largo * 0.22, 15.0, 22.0);
      puentes.push({
        camIdx: cam.idx,
        suelo: cam.suelo,
        estilo,
        cx: (pIni.x + pFin.x) * 0.5,
        cz: (pIni.z + pFin.z) * 0.5,
        largo,
        ancho,
        rotY: Math.atan2(dx, dz),
        flecha,
        profAbismo,
        distInicio: cam.distInicio,
        distFin: cam.distFin,
        dIni,
        dFin,
        pIni,
        pFin
      });
    }
    return puentes;
  }

  // Orienta automáticamente una cueva al picar en una ladera: boca mirando cuesta abajo (+Z) y bóvedas perforando hacia dentro de la montaña (-Z)
  function orientarCuevaEnLadera(esc, el) {
    if (!esc || !el) return false;
    const e1 = 4.5, e2 = 12;
    const gx1 = (alturaEn(esc, el.x + e1, el.z) - alturaEn(esc, el.x - e1, el.z)) / (2 * e1);
    const gz1 = (alturaEn(esc, el.x, el.z + e1) - alturaEn(esc, el.x, el.z - e1)) / (2 * e1);
    const gx2 = (alturaEn(esc, el.x + e2, el.z) - alturaEn(esc, el.x - e2, el.z)) / (2 * e2);
    const gz2 = (alturaEn(esc, el.x, el.z + e2) - alturaEn(esc, el.x, el.z - e2)) / (2 * e2);
    const gx = gx1 * 0.55 + gx2 * 0.45;
    const gz = gz1 * 0.55 + gz2 * 0.45;
    if (Math.hypot(gx, gz) < 0.08) return false;
    el.rotY = Math.round(Math.atan2(-gx, -gz) * 180 / Math.PI);
    return true;
  }

  // Esculpe un macizo rocoso / montaña orgánica sobre todas las bóvedas de la cueva dejando despejada la boca de entrada (y la salida si es túnel)
  function envolverCuevaConMontana(esc, el, opts) {
    if (!esc || !el) return null;
    opts = opts || {};
    const esp = calcularEspinaCueva(el, { conEscala: true });
    const baseY = alturaEn(esc, el.x, el.z) + (el.y || 0);
    const ang = (el.rotY || 0) * Math.PI / 180;
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const aMundo = (lx, lz) => ({ x: el.x + lx * cos + lz * sin, z: el.z - lx * sin + lz * cos });

    const ptsMundo = esp.muestras.map(m => {
      const w = aMundo(m.x, m.z);
      return { x: w.x, z: w.z, hw: m.halfW, alto: m.alto, dist: m.dist };
    });
    const boca = aMundo(0, 3.2);
    const salida = el.props && el.props.tunel ? aMundo(esp.bocaSalida.x - esp.bocaSalida.tx * 2.5, esp.bocaSalida.z - esp.bocaSalida.tz * 2.5) : null;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of ptsMundo) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const margen = opts.margen || 34;
    const extraCumbre = opts.extraCumbre != null ? opts.extraCumbre : 15;
    const t = esc.terreno, r = t.res, pasoG = paso(esc), mitad = t.tam / 2;
    const i0 = clamp(Math.floor((minX - margen + mitad) / pasoG), 0, r - 1);
    const i1 = clamp(Math.ceil((maxX + margen + mitad) / pasoG), 0, r - 1);
    const j0 = clamp(Math.floor((minZ - margen + mitad) / pasoG), 0, r - 1);
    const j1 = clamp(Math.ceil((maxZ + margen + mitad) / pasoG), 0, r - 1);
    const N = crearRuido((el.props && el.props.semilla || 1) * 31 + 77);
    const rocaMat = 14; // granito/roca natural para los riscos de la montaña

    for (let j = j0; j <= j1; j++) {
      const wz = -mitad + j * pasoG;
      for (let i = i0; i <= i1; i++) {
        const wx = -mitad + i * pasoG;
        // Buscar la muestra más cercana de la espina interior (saltando los primeros 1.5 m de boca)
        let dMin = Infinity, mejor = null;
        for (let k = 2; k < ptsMundo.length; k++) {
          const pm = ptsMundo[k];
          const d = Math.hypot(wx - pm.x, wz - pm.z) - pm.hw * 0.72;
          if (d < dMin) { dMin = d; mejor = pm; }
        }
        if (!mejor) continue;
        // Respetar un corredor despejado delante de la boca (y salida si es túnel) para que nunca quede tapada
        const dxB = wx - el.x, dzB = wz - el.z;
        const lxB = dxB * cos - dzB * sin;
        const lzB = dxB * sin + dzB * cos;
        const radioBoca = (el.props.ancho || 6.5) * (el.escala || 1) * 0.68 + 3.6;
        let mascBoca = 1;
        if (lzB > -2.4) {
          const dFrontal = Math.hypot(lxB * 0.72, Math.max(0, lzB - 2.4));
          mascBoca = clamp((dFrontal - radioBoca * 0.62) / (radioBoca * 1.12), 0, 1);
          if (lzB > 0.6 && Math.abs(lxB) < radioBoca * 1.45) mascBoca *= clamp(1 - (lzB - 0.6) / 14, 0, 1) * 0.18;
        }
        let mascSal = 1;
        if (salida) {
          const dSal = Math.hypot(wx - salida.x, wz - salida.z);
          mascSal = clamp((dSal - radioBoca * 0.65) / (radioBoca * 1.1), 0, 1);
        }
        const masc = mascBoca * mascSal;
        const dNorm = clamp(1 - Math.max(0, dMin) / margen, 0, 1);
        if (dNorm <= 0.001) continue;
        const perfil = dNorm * dNorm * (3 - 2 * dNorm);
        const crag = (N.fbm(wx / 26, wz / 26, 4) * 0.5 + 0.5) * 11 + Math.abs(N.ruido(wx / 10, wz / 10)) * 3.5;
        const hObjetivo = baseY + mejor.alto + extraCumbre * perfil + crag * perfil;
        const kIdx = j * r + i;
        const hAct = t.alturas[kIdx];
        const hNueva = lerp(hAct, Math.max(hAct, hObjetivo), perfil * masc);
        if (hNueva > hAct + 0.02) {
          t.alturas[kIdx] = hNueva;
          if (perfil * masc > 0.58 && (hNueva - baseY) > mejor.alto * 0.85 && N.ruido(wx / 7, wz / 7) > -0.15) {
            t.materiales[kIdx] = rocaMat;
          }
        } else if (lzB > -0.4 && lzB < 12 && Math.abs(lxB) < radioBoca * 0.95) {
          // Aplana suavemente el umbral justo delante de la boca para entrar sin escalar la montaña
          const wU = clamp(1 - Math.hypot(wx - boca.x, wz - boca.z) / (radioBoca * 1.25), 0, 1);
          if (wU > 0) t.alturas[kIdx] = lerp(hAct, baseY, wU * 0.78);
        }
      }
    }
    olvidarRango(esc);
    return { i0, i1, j0, j1 };
  }

  const PLANTILLAS = {};
  function registrarPlantilla(def) { PLANTILLAS[def.id] = def; return def; }

  function buscarSitio(esc, rng, filtro, intentos) {
    const m = esc.terreno.tam / 2;
    for (let k = 0; k < (intentos || 200); k++) {
      const x = rng.range(-m * 0.85, m * 0.85), z = rng.range(-m * 0.85, m * 0.85);
      if (filtro(x, z)) return { x, z };
    }
    return null;
  }
  function sobreAgua(esc, x, z, margen) { const a = esc.terreno.agua; return !a.activa || alturaEn(esc, x, z) > a.nivel + (margen || 0); }

  registrarPlantilla({ id: 'mundo_prueba', nombre: 'Mundo de Prueba (Todo en Uno)', icono: '🌟',
    desc: 'Valle interactivo de exhibición con TODAS las mejoras: praderas floridas con cerezos y almendros en flor (EZ-Tree), cueva de 4 bóvedas con puerta PBR y viaducto sobre abismo, cascada, río con rápidos, puente colgante, noria, molino de viento, ruinas musgosas, zona volcánica, portales de teletransporte, cofres interactivos, fuente, obelisco, estatua guardián, menhires y fauna viva.',
    tam: 512, resMin: 257, bioma: 'templado',
    aplicar(esc, rng) {
      esc.ambiente.hora = 15.6;
      esc.ambiente.niebla = 0.18;
      esc.ambiente.nubes = 0.34;
      esc.terreno.agua = { activa: false, nivel: 0, color: null };
      esc.terreno.hierbaAuto = 0.96;
      const t = esc.terreno, r = t.res, p = paso(esc), mitad = t.tam / 2;
      const N = crearRuido(rng.int(1, 99999));

      // 1) Relieve tipo anfiteatro: pradera florida central, macizo rocoso norte, colina del molino al este y promontorio volcánico al oeste
      for (let j = 0; j < r; j++) {
        const z = -mitad + j * p;
        for (let i = 0; i < r; i++) {
          const x = -mitad + i * p;
          const ondul = N.fbm(x / 64, z / 64, 4) * 4.4 + N.ruido(x / 20, z / 20) * 0.9;
          let h = 4.5 + ondul * 0.38;

          // Cordillera norte para alojar la gran cueva y la cascada (z < -8)
          const norte = clamp((-7 - z) / 26, 0, 1);
          if (norte > 0) {
            const cN = norte * norte * (3 - 2 * norte);
            const picoC = Math.exp(-((x - 4) * (x - 4)) / (2 * 64 * 64));
            const picoE = Math.exp(-((x - 32) * (x - 32)) / (2 * 36 * 36));
            h += cN * (25 + picoC * 26 + picoE * 20 + (N.fbm(x / 32, z / 32, 4) * 0.5 + 0.5) * 14);
          }

          // Suave loma panorámica al sureste para el molino de viento (44, 52)
          const dMol = Math.hypot((x - 46) * 0.9, (z - 52) * 0.9);
          if (dMol < 26) {
            const fm = clamp(1 - dMol / 26, 0, 1);
            h += fm * fm * (3 - 2 * fm) * 5.2;
          }

          // Promontorio basáltico volcánico al oeste (-44, 14)
          const dVol = Math.hypot((x + 45) * 0.88, (z - 12) * 0.88);
          if (dVol < 28) {
            const fv = clamp(1 - dVol / 28, 0, 1);
            h += fv * fv * (3 - 2 * fv) * (4.2 + (N.ruido(x / 12, z / 12) * 0.5 + 0.5) * 2.2);
          }

          // Enmarcado montañoso lejano del valle
          const dBorde = Math.hypot(x, z - 26) / (mitad * 0.90);
          if (dBorde > 0.64) {
            const fb = clamp((dBorde - 0.64) / 0.36, 0, 1);
            h += fb * fb * (24 + (N.fbm(x / 44, z / 44, 3) * 0.5 + 0.5) * 14);
          }

          // Explanada limpia y transitable en la plaza central, puente y umbral de la cueva
          const dPlaza = Math.hypot(x * 0.72, (z - 34) * 0.58);
          if (dPlaza < 30) {
            const wp = clamp(1 - dPlaza / 30, 0, 1);
            h = lerp(h, 4.4 + N.ruido(x / 18, z / 18) * 0.28, wp * wp * (3 - 2 * wp));
          }
          t.alturas[j * r + i] = h;
          // Pintar basalto oscuro en el flanco volcánico oeste
          if (dVol < 18) t.materiales[j * r + i] = dVol < 11 ? 7 : 9;
        }
      }

      // 2) Gran Cueva de 4 Bóvedas con Abismo + Viaducto, antorchas potentes, luz exterior limpia y Puerta Monumental PBR
      const cueva = crearElemento(esc, 'cueva', 0, -12, {
        nombre: 'Gruta de las Cuatro Maravillas',
        ancho: 8.0, alto: 6.2, numBovedas: 4, tunel: false,
        paredModo: 'polyhaven', piedra: 'granito', paredPolyHaven: 'rock_wall_04',
        suelo: 'empedrado', sueloPolyHaven: 'floor_tiles_06', escalaTex: 3.0,
        columnas: 'mixto', densidadColumnas: 0.75, columnaPolyHaven: 'stone_wall',
        detallesPared: 'santuario', detallePolyHaven: 'stone_wall',
        estalactitas: true, gotas: true, intensidadGotas: 0.55,
        iluminacion: 'antorchas', luzPuerta: 1.35, alcanceLuzPuerta: 34, hazPuerta: true,
        intensidadAntorchas: 1.20, alcanceAntorchas: 1.15, densidadAntorchas: 1.0, luzAmbienteCueva: 0.06,
        semilla: 77,
        bovedas: [
          { nombre: 'Vestíbulo de Entrada', ancho: 8.2, alto: 6.3, largo: 11.5, giro: 0, suelo: 'empedrado' },
          { nombre: 'Sala de las Columnas', ancho: 13.6, alto: 9.8, largo: 16.0, giro: 12, suelo: 'losas_enanas' },
          { nombre: 'Abismo del Viaducto', ancho: 18.0, alto: 14.5, largo: 20.0, giro: -10, suelo: 'abismo_viaducto' },
          { nombre: 'Cámara del Manantial', ancho: 14.2, alto: 10.6, largo: 16.5, giro: 14, suelo: 'agua' }
        ]
      });
      cueva.rotY = 0;
      envolverCuevaConMontana(esc, cueva, { margen: 38, extraCumbre: 18 });

      // Puerta Monumental PBR en la boca de la cueva (abrir/cerrar con [E])
      const puerta = crearElemento(esc, 'puerta_monumental', 0, -11.4, {
        nombre: 'Puertas del Santuario', estilo: 'enana', ancho: 7.4, alto: 6.0,
        modoApertura: 'manual', piedraPolyHaven: 'stone_wall', puertaPolyHaven: 'dark_wood',
        runas: true, colorRunas: '#4ae6ff', abierta: false, semilla: 12
      });
      puerta.rotY = 0;

      // Braseros flanqueando el pórtico exterior
      crearElemento(esc, 'antorcha', -5.4, -7.8, { nombre: 'Brasero Izquierdo', estilo: 'brasero', tam: 1.2, intensidad: 8.5, alcance: 26 });
      crearElemento(esc, 'antorcha', 5.4, -7.8, { nombre: 'Brasero Derecho', estilo: 'brasero', tam: 1.2, intensidad: 8.5, alcance: 26 });

      // 3) Cascada real + Poza Esmeralda + Río con rápidos/rocas + Lago cristalino con peces
      const rio = crearCamino(esc, {
        tipo: 'rio', ancho: 7.2, nombre: 'Río de los Rápidos',
        puntos: [
          { x: 25, z: 0 }, { x: 23, z: 18 }, { x: 21, z: 34 },
          { x: 25, z: 54 }, { x: 18, z: 82 }, { x: 24, z: 118 }
        ]
      });
      ajustarTerrenoACamino(esc, rio);

      const poza = crearElemento(esc, 'lago', 25, 0, { nombre: 'Poza de la Cascada', radio: 12.5, nivel: -0.35, color: '#247c8a', semilla: 19 });
      excavarLago(esc, poza);

      const lagoEste = crearElemento(esc, 'lago', 46, 22, { nombre: 'Lago Cristalino', radio: 12.0, nivel: -0.30, color: '#1f7a88', semilla: 27 });
      excavarLago(esc, lagoEste);

      const casc = crearElemento(esc, 'cascada', 25, -10, {
        nombre: 'Cascada de los Rápidos', ancho: 7.4, alto: 24, salto: 4.5,
        color: '#2c8290', estiloAgua: 'turquesa', aguaPolyHaven: '',
        rocas: true, rocaModo: 'montana', piedra: 'auto', rocaPolyHaven: '',
        cantidadRocas: 22, tamMinRocas: 0.7, tamMaxRocas: 3.0, distribucionRocas: 'natural', dispersionRocas: 1.05,
        bruma: 0.92, poza: true, lava: false, semilla: 33
      });
      casc.rotY = 4;

      // 4) Calzadas empedradas y senderos conectando todas las áreas
      const sendaNorte = crearCamino(esc, {
        tipo: 'adoquin', ancho: 4.0, nombre: 'Calzada del Valle',
        puntos: [
          { x: 0, z: 62 }, { x: 0, z: 48 }, { x: 0, z: 26 }, { x: 0, z: 8 }, { x: 0, z: -7 }
        ]
      });
      ajustarTerrenoACamino(esc, sendaNorte, { margen: 4.5 });

      const sendaEste = crearCamino(esc, {
        tipo: 'tierra', ancho: 3.4, nombre: 'Camino del Puente y Ruinas',
        puntos: [
          { x: 4, z: 34 }, { x: 14, z: 33 }, { x: 28, z: 31 }, { x: 36, z: 20 }
        ]
      });
      ajustarTerrenoACamino(esc, sendaEste, { margen: 3.5 });

      // Puente colgante transitable cruzando el río de los rápidos
      const puente = crearElemento(esc, 'puente_colgante', 21.2, 32.5, {
        nombre: 'Puente Colgante del Río', estilo: 'cuerda', largo: 13.5, ancho: 3.2,
        comba: 0.65, alturaTorres: 3.8, barandillas: true, antorchas: true, semilla: 15
      });
      puente.rotY = 95;

      // 5) PLAN 3 — Elementos interactivos y monumentales:
      // 5a) Par de Portales Mágicos enlazados (canal 'santuario'): teletransporte instantáneo con [E]
      const portalA = crearElemento(esc, 'portal_magico', -11, 45, {
        nombre: 'Portal de la Plaza', estilo: 'arcano', color: '#46c8ff',
        ancho: 3.6, alto: 5.4, canal: 'santuario', piedraPolyHaven: 'stone_wall', luz: true, semilla: 11
      });
      portalA.rotY = 26;

      const portalB = crearElemento(esc, 'portal_magico', 34, 18, {
        nombre: 'Portal del Lago y Ruinas', estilo: 'feerico', color: '#4cffb8',
        ancho: 3.6, alto: 5.4, canal: 'santuario', piedraPolyHaven: 'mossy_rock', luz: true, semilla: 22
      });
      portalB.rotY = -130;

      // 5b) Cofres del Tesoro interactivos (abrir con [E])
      crearElemento(esc, 'cofre_tesoro', 11.2, 46.2, {
        nombre: 'Cofre del Campamento', estilo: 'real', tam: 1.2, botin: 'oro', abierto: false, luz: true, semilla: 7
      }).rotY = -32;
      crearElemento(esc, 'cofre_tesoro', 38.0, 7.2, {
        nombre: 'Arca de la Torre Vigía', estilo: 'enano', tam: 1.2, botin: 'gemas', abierto: false, luz: true, semilla: 14
      }).rotY = -18;
      crearElemento(esc, 'cofre_tesoro', -7.2, -4.5, {
        nombre: 'Reliquia del Umbral', estilo: 'pirata', tam: 1.15, botin: 'reliquia', abierto: false, luz: true, semilla: 21
      }).rotY = 24;

      // 5c) Monolitos, Fuente Antigua, Estatua Guardián y Círculo de Menhires (bendición con [E])
      crearElemento(esc, 'monolito', 0, 38, {
        nombre: 'Fuente de la Plaza Florida', estilo: 'fuente_antigua', tam: 1.15,
        colorRunas: '#56e6ff', piedraPolyHaven: 'stone_wall', musgo: 0.4, luz: false, semilla: 3
      });
      crearElemento(esc, 'monolito', -14, 34, {
        nombre: 'Obelisco de las Runas', estilo: 'obelisco_runico', tam: 1.2,
        colorRunas: '#4ae6ff', piedraPolyHaven: 'stone_wall', musgo: 0.6, luz: true, semilla: 9
      }).rotY = 18;
      crearElemento(esc, 'monolito', 7.2, 12, {
        nombre: 'Guardián de la Calzada', estilo: 'estatua_guardian', tam: 1.35,
        colorRunas: '#62e0ff', piedraPolyHaven: 'medieval_blocks_05', musgo: 0.85, luz: false, semilla: 13
      }).rotY = -35;
      crearElemento(esc, 'monolito', -29, 48, {
        nombre: 'Círculo de los Druidas', estilo: 'menhir_circulo', tam: 1.15,
        colorRunas: '#66ffaa', piedraPolyHaven: 'mossy_rock', musgo: 1.0, luz: true, semilla: 18
      });

      // 5d) Molino de viento medieval en la colina este + Noria de agua girando junto al río
      crearElemento(esc, 'molino', 45, 52, {
        nombre: 'Molino de la Colina', estilo: 'viento', alto: 13.5, radioAspas: 5.8,
        velocidad: 1.0, piedraPolyHaven: 'medieval_blocks_05', semilla: 25
      }).rotY = -48;
      crearElemento(esc, 'molino', 18.2, 46, {
        nombre: 'Noria del Río', estilo: 'noria', alto: 7.5, radioAspas: 5.4,
        velocidad: 1.05, piedraPolyHaven: 'rustic_stone_wall_02', semilla: 31
      }).rotY = 12;

      // 6) Campamento, Cristales luminosos y Arco natural de roca
      crearElemento(esc, 'hoguera', 8.5, 45, {
        nombre: 'Hoguera del Explorador', estilo: 'campamento', tam: 1.15, caldero: true, asientos: true, intensidad: 1.15, semilla: 8
      }).rotY = -22;
      crearElemento(esc, 'cristal_magico', -8.8, -2.5, {
        nombre: 'Cristales del Umbral', color: 'turquesa', tam: 1.7, cantidad: 9, brillo: 1.7, luz: true, alcance: 22, semilla: 5
      });
      crearElemento(esc, 'cristal_magico', -15.5, 42.0, {
        nombre: 'Amatistas del Portal', color: 'amatista', tam: 1.45, cantidad: 8, brillo: 1.6, luz: false, semilla: 16
      });
      crearElemento(esc, 'arco_roca', 0, 20, {
        nombre: 'Arco Natural del Valle', vano: 18, alto: 10.2, grosor: 4.8, espesor: 2.5,
        piedra: 'granito', musgo: true, semilla: 4
      }).rotY = 0;

      // 7) PLAN 2 — Ruinas PBR con musgo e hiedra + Zona Volcánica Oeste + Fauna ambiental
      crearElemento(esc, 'ruina', -19, 22, {
        nombre: 'Arco Roto Musgoso', estilo: 'arco_roto', ancho: 11.5, alto: 8.8,
        piedraPolyHaven: 'medieval_blocks_05', musgo: 1.15, hiedra: true, escombros: true, semilla: 41
      }).rotY = 38;
      crearElemento(esc, 'ruina', 38, 8, {
        nombre: 'Torre Vigía en Ruinas', estilo: 'torre_vigia', ancho: 11.5, alto: 12.0,
        piedraPolyHaven: 'medieval_blocks_05', musgo: 1.0, hiedra: true, escombros: true, semilla: 42
      }).rotY = -28;

      // Zona volcánica oeste: grieta de lava, fumarola sulfurosa y cráter burbujeante
      crearElemento(esc, 'fumarola_lava', -38, 12, {
        nombre: 'Grieta de Magma', estilo: 'grieta_lava', largo: 14, ancho: 2.8,
        intensidad: 1.45, humo: true, cenizas: true, luz: true, semilla: 51
      }).rotY = 28;
      crearElemento(esc, 'fumarola_lava', -46, 22, {
        nombre: 'Fumarola Sulfurosa', estilo: 'fumarola', largo: 8.5, ancho: 2.6,
        intensidad: 1.25, humo: true, cenizas: true, luz: false, semilla: 52
      });
      crearElemento(esc, 'fumarola_lava', -48, 3, {
        nombre: 'Cráter Volcánico', estilo: 'crater_lava', largo: 12, ancho: 4.5,
        intensidad: 1.55, humo: true, cenizas: true, luz: true, semilla: 53
      });

      // Fauna ambiental ligera (4 especies activas en sus hábitats naturales)
      crearElemento(esc, 'fauna', 4, 22, { nombre: 'Bandada del Valle', especie: 'pajaros', cantidad: 14, radio: 42, altura: 26, velocidad: 0.95, semilla: 61 });
      crearElemento(esc, 'fauna', 0, -7, { nombre: 'Murciélagos de la Gruta', especie: 'murcielagos', cantidad: 12, radio: 11, altura: 5.5, velocidad: 1.0, semilla: 62 });
      crearElemento(esc, 'fauna', 9, 36, { nombre: 'Luciérnagas de la Pradera', especie: 'luciernagas', cantidad: 22, radio: 18, altura: 2.8, velocidad: 0.85, semilla: 63 });
      crearElemento(esc, 'fauna', 46, 22, { nombre: 'Peces del Lago Cristalino', especie: 'peces', cantidad: 16, radio: 9.5, altura: 0.9, velocidad: 0.95, semilla: 64 });

      // 8) Praderas floridas tupidas: pintar manchas ricas de flores silvestres por todo el valle
      const jardinesFlores = [
        { x: -6, z: 54, r: 10 }, { x: 8, z: 54, r: 10 }, { x: -16, z: 48, r: 12 },
        { x: -28, z: 48, r: 13 }, { x: -10, z: 32, r: 11 }, { x: 10, z: 26, r: 11 },
        { x: 14, z: 42, r: 9 },  { x: 32, z: 44, r: 13 }, { x: 38, z: 36, r: 12 },
        { x: -8, z: 12, r: 10 }, { x: 12, z: 12, r: 10 }, { x: -22, z: 36, r: 11 },
        { x: 32, z: 58, r: 13 }, { x: -14, z: 66, r: 14 }
      ];
      for (const jf of jardinesFlores) {
        pintarVegetacion(esc, { x: jf.x, z: jf.z, radio: jf.r, tipo: 'flores', densidad: 0.92 });
      }

      // 8b) Paseo botánico EZ-Tree con texturas reales PBR 1K y floración (todas las especies representadas con variación orgánica)
      crearElemento(esc, 'arbol', -10.5, 53.0, { nombre: 'Cerezo de la Plaza Oeste', especie: 'cerezo', alto: 11.2, semilla: 101, variacion: 0.75 }).rotY = 35;
      crearElemento(esc, 'arbol', 12.0, 52.5, { nombre: 'Cerezo de la Plaza Este', especie: 'cerezo', alto: 10.6, semilla: 202, variacion: 0.75 }).rotY = 148;
      crearElemento(esc, 'arbol', -17.5, 39.5, { nombre: 'Almendro del Obelisco', especie: 'almendro', alto: 9.4, semilla: 303, variacion: 0.75 }).rotY = 72;
      crearElemento(esc, 'arbol', 31.5, 29.0, { nombre: 'Cerezo del Lago Cristalino', especie: 'cerezo', alto: 12.0, semilla: 404, variacion: 0.75 }).rotY = 210;
      crearElemento(esc, 'arbol', 36.5, 42.0, { nombre: 'Almendro del Molino', especie: 'almendro', alto: 9.8, semilla: 505, variacion: 0.75 }).rotY = 18;
      // Nuevas especies con texturas reales PBR 1K (corteza y hojas reales CC0)
      crearElemento(esc, 'arbol', -22.5, 57.5, { nombre: 'Roble Monumental de la Plaza', especie: 'roble_real', alto: 16.8, semilla: 611, variacion: 0.8 }).rotY = 42;
      crearElemento(esc, 'arbol', 22.0, 61.5, { nombre: 'Abedul Blanco del Prado', especie: 'abedul_real', alto: 15.0, semilla: 712, variacion: 0.8 }).rotY = 115;
      crearElemento(esc, 'arbol', 26.5, 58.0, { nombre: 'Abedul Joven', especie: 'abedul_real', alto: 13.4, semilla: 719, variacion: 0.85 }).rotY = -64;
      crearElemento(esc, 'arbol', 35.5, 20.5, { nombre: 'Sauce Llorón del Lago', especie: 'sauce_lloron', alto: 13.6, semilla: 813, variacion: 0.8 }).rotY = 24;
      crearElemento(esc, 'arbol', 17.2, 4.5, { nombre: 'Sauce de la Cascada', especie: 'sauce_lloron', alto: 12.8, semilla: 817, variacion: 0.8 }).rotY = 165;
      crearElemento(esc, 'arbol', -23.5, 29.5, { nombre: 'Arce Rojo de las Ruinas', especie: 'arce_rojo', alto: 11.8, semilla: 914, variacion: 0.85 }).rotY = -48;
      crearElemento(esc, 'arbol', 41.5, 56.5, { nombre: 'Olivo Centenario del Molino', especie: 'olivo', alto: 8.2, semilla: 1015, variacion: 0.85 }).rotY = 88;
      crearElemento(esc, 'arbol', 50.5, 46.5, { nombre: 'Ciprés de la Colina Norte', especie: 'cipres', alto: 16.2, semilla: 1116, variacion: 0.7 }).rotY = 12;
      crearElemento(esc, 'arbol', 53.0, 52.5, { nombre: 'Ciprés de la Colina Sur', especie: 'cipres', alto: 14.8, semilla: 1122, variacion: 0.7 }).rotY = 128;

      crearElemento(esc, 'bosque', -36, 72, { nombre: 'Jardín de Cerezos en Flor', radio: 24, densidad: 5.5, especie: 'cerezo', tamano: 0.95, sotobosque: 'flores', variacion: 0.85, semilla: 88 });
      crearElemento(esc, 'bosque', 56, 68, { nombre: 'Almendral de la Colina', radio: 24, densidad: 5.2, especie: 'almendro', tamano: 0.96, sotobosque: 'flores', variacion: 0.85, semilla: 94 });

      // 9) Bosques y rocas enmarcando el horizonte sin obstruir ninguna vista clave
      crearElemento(esc, 'bosque', -56, 66, { nombre: 'Robledal Monumental del Oeste', radio: 34, densidad: 5.4, especie: 'roble_real', sotobosque: 'natural', variacion: 0.85, semilla: 12 });
      crearElemento(esc, 'bosque', 74, 38, { nombre: 'Pinar del Molino', radio: 36, densidad: 5.8, especie: 'pino_pinonero', sotobosque: 'natural', variacion: 0.75 });
      crearElemento(esc, 'bosque', -18, 96, { nombre: 'Bosque de Abedules Sur', radio: 36, densidad: 5.2, especie: 'abedul_real', sotobosque: 'natural', variacion: 0.85, semilla: 29 });
      crearElemento(esc, 'bosque', 46, -44, { nombre: 'Cumbres del Norte', radio: 34, densidad: 4.5, especie: 'pinsapo', sotobosque: 'natural', variacion: 0.75 });
      crearElemento(esc, 'rocas', 15, 4, { nombre: 'Riscos de la Cascada', radio: 9, cantidad: 12, tam: 2.0, piedra: 'musgo', forma: 'bloque' });
      crearElemento(esc, 'rocas', -32, 4, { nombre: 'Basaltos Volcánicos', radio: 11, cantidad: 14, tam: 2.3, piedra: 'basalto', forma: 'risco' });

      // 10) Punto de inicio mirando al norte hacia la fuente, el arco, la cueva, el portal, el campamento y el molino
      const ini = crearElemento(esc, 'inicio', 0, 56, { nombre: 'Plaza del Explorador' });
      ini.rotY = 180;
    } });

  registrarPlantilla({ id: 'gruta_santuario', nombre: 'Gruta de las 4 Bóvedas', icono: '🕳',
    desc: 'Montaña perforada con una gran caverna de 4 bóvedas (baldosas, agua, mármol y paredes Poly Haven), cascada real con poza, arco natural de roca, río con juncos y túnel secundario.',
    tam: 512, resMin: 257, bioma: 'templado',
    aplicar(esc, rng) {
      esc.ambiente.hora = 15.8;
      esc.ambiente.niebla = 0.22;
      esc.terreno.agua = { activa: false, nivel: 0, color: null };
      esc.terreno.hierbaAuto = 0.85;
      const t = esc.terreno, r = t.res, p = paso(esc), mitad = t.tam / 2;
      const N = crearRuido(rng.int(1, 99999));

      // 1) Relieve base: valle verde al sur (z > 0), cordillera y acantilados rocosos al norte (z < -10) y anfiteatro lateral
      for (let j = 0; j < r; j++) {
        const z = -mitad + j * p;
        for (let i = 0; i < r; i++) {
          const x = -mitad + i * p;
          const ondul = N.fbm(x / 68, z / 68, 4) * 5.2 + N.ruido(x / 22, z / 22) * 1.1;
          // Valle plano-ondulado alrededor de z = +10..+95
          let h = 4.0 + ondul * 0.45;
          // Gran cordillera / macizo norte detrás de la boca de la cueva (z < -8)
          const norte = clamp((-6 - z) / 26, 0, 1);
          if (norte > 0) {
            const cN = norte * norte * (3 - 2 * norte);
            const picoCentro = Math.exp(-((x - 8) * (x - 8)) / (2 * 64 * 64));
            const picoEste = Math.exp(-((x - 36) * (x - 36)) / (2 * 40 * 40));
            const cresta = 24 + picoCentro * 28 + picoEste * 20 + (N.fbm(x / 34, z / 34, 4) * 0.5 + 0.5) * 16;
            h += cN * cresta;
          }
          // Espolón rocoso al oeste para alojar el túnel secundario de los contrabandistas
          const dEsp = Math.hypot((x + 56) * 0.85, (z - 22) * 1.05);
          if (dEsp < 46) {
            const fE = clamp(1 - dEsp / 46, 0, 1);
            h += fE * fE * (3 - 2 * fE) * (20 + (N.fbm(x / 18, z / 18, 3) * 0.5 + 0.5) * 8);
          }
          // Bordes envolventes suaves del valle para dar sensación de paraje natural
          const dBorde = Math.hypot(x, z - 25) / (mitad * 0.92);
          if (dBorde > 0.62) {
            const fb = clamp((dBorde - 0.62) / 0.38, 0, 1);
            h += fb * fb * (26 + (N.fbm(x / 42, z / 42, 3) * 0.5 + 0.5) * 14);
          }
          // Explanada natural limpia frente a la boca de la cueva y bajo el arco de roca
          const dEx = Math.hypot(x * 0.7, (z - 22) * 0.65);
          if (dEx < 28) {
            const wEx = clamp(1 - dEx / 28, 0, 1);
            h = lerp(h, 4.2 + N.ruido(x / 16, z / 16) * 0.35, wEx * wEx * (3 - 2 * wEx));
          }
          t.alturas[j * r + i] = h;
        }
      }

      // 2) Gran Cueva Principal perforada en la montaña: 4 bóvedas con columnas, arcos fajones, hornacinas y Poly Haven PBR
      const cuevaPrincipal = crearElemento(esc, 'cueva', 0, -9, {
        nombre: 'Santuario de las 4 Bóvedas',
        ancho: 7.6, alto: 5.8, numBovedas: 4, tunel: false,
        paredModo: 'polyhaven', piedra: 'granito', paredPolyHaven: 'rock_wall_04',
        suelo: 'empedrado', sueloPolyHaven: 'floor_tiles_06', escalaTex: 3.0,
        columnas: 'mixto', densidadColumnas: 0.75, columnaPolyHaven: 'stone_wall',
        detallesPared: 'santuario', detallePolyHaven: 'stone_wall',
        estalactitas: true, gotas: true, intensidadGotas: 0.55,
        iluminacion: 'antorchas', luzPuerta: 1.35, alcanceLuzPuerta: 32, hazPuerta: true,
        intensidadAntorchas: 1.05, alcanceAntorchas: 1.05, densidadAntorchas: 1.0, luzAmbienteCueva: 0.06,
        semilla: 42,
        bovedas: [
          { nombre: 'Vestíbulo de Entrada', ancho: 7.8, alto: 5.9, largo: 11.5, giro: 0, suelo: 'empedrado' },
          { nombre: 'Sala de las Columnas', ancho: 14.0, alto: 10.0, largo: 17.0, giro: 22, suelo: 'lajas' },
          { nombre: 'Gruta del Manantial', ancho: 12.0, alto: 8.6, largo: 15.0, giro: -26, suelo: 'agua' },
          { nombre: 'Cámara del Santuario', ancho: 15.6, alto: 11.6, largo: 18.0, giro: 18, suelo: 'losas_enanas' }
        ]
      });
      cuevaPrincipal.rotY = 0;
      envolverCuevaConMontana(esc, cuevaPrincipal, { margen: 38, extraCumbre: 18 });

      // 3) Segunda Cueva (túnel pasante con pilares naturales, cristales, raíces y roca con musgo Poly Haven) en el espolón oeste
      const cuevaOeste = crearElemento(esc, 'cueva', -40, 20, {
        nombre: 'Túnel del Musgo',
        ancho: 5.8, alto: 4.6, numBovedas: 2, tunel: true,
        paredModo: 'polyhaven', piedra: 'musgo', paredPolyHaven: 'mossy_rock',
        suelo: 'natural', sueloPolyHaven: 'gravel_ground_01', escalaTex: 2.8,
        columnas: 'pilares_roca', densidadColumnas: 0.65, columnaPolyHaven: 'mossy_rock',
        detallesPared: 'raices_cristales', detallePolyHaven: '',
        estalactitas: true, gotas: true, intensidadGotas: 0.70,
        iluminacion: 'cristales', luzPuerta: 1.35, alcanceLuzPuerta: 28, hazPuerta: true,
        intensidadAntorchas: 1.0, alcanceAntorchas: 1.0, luzAmbienteCueva: 0.06,
        semilla: 17,
        bovedas: [
          { nombre: 'Galería de Musgo', ancho: 6.6, alto: 5.0, largo: 12, giro: 10, suelo: 'natural' },
          { nombre: 'Cámara Cristalina', ancho: 9.8, alto: 6.8, largo: 14, giro: -18, suelo: 'natural' }
        ]
      });
      cuevaOeste.rotY = 65;
      envolverCuevaConMontana(esc, cuevaOeste, { margen: 24, extraCumbre: 10 });

      // 4) Río cristalino desde la poza de la cascada (este) serpenteando por el valle (crecerán juncos automáticos en sus orillas)
      const rio = crearCamino(esc, {
        tipo: 'rio', ancho: 7.5, nombre: 'Río de la Cascada',
        puntos: [
          { x: 26, z: -3 }, { x: 28, z: 14 }, { x: 22, z: 32 },
          { x: 30, z: 54 }, { x: 18, z: 82 }, { x: 24, z: 118 }
        ]
      });
      ajustarTerrenoACamino(esc, rio);

      // Lago/poza amplia al pie de la cascada
      const lagoPoza = crearElemento(esc, 'lago', 26, -1, { nombre: 'Poza Esmeralda', radio: 13.5, nivel: -0.35, color: '#267882', semilla: 9 });
      excavarLago(esc, lagoPoza);

      // 5) Cascada real cayendo 23 m por el acantilado oriental con rocas aleatorias del color de la montaña y textura turquesa
      const casc = crearElemento(esc, 'cascada', 26, -9, {
        nombre: 'Cascada del Velo', ancho: 7.2, alto: 23, salto: 4.4,
        color: '#2c7e8c', estiloAgua: 'turquesa', aguaPolyHaven: '',
        rocas: true, rocaModo: 'montana', piedra: 'auto', rocaPolyHaven: '',
        cantidadRocas: 22, tamMinRocas: 0.7, tamMaxRocas: 3.1, distribucionRocas: 'natural', dispersionRocas: 1.05,
        bruma: 0.92, poza: true, lava: false, semilla: 29
      });
      casc.rotY = 4;

      // 6) Arco natural de roca monumental cruzando la senda hacia la cueva
      const arco = crearElemento(esc, 'arco_roca', -2, 24, {
        nombre: 'Arco del Guardián', vano: 20, alto: 11.2, grosor: 5.2, espesor: 2.8,
        piedra: 'granito', musgo: true, semilla: 5
      });
      arco.rotY = -6;

      // 7) Senda empedrada desde el mirador sur, pasando bajo el Arco Natural hasta la entrada de la Cueva de 4 Bóvedas, y ramal al túnel oeste
      const senda = crearCamino(esc, {
        tipo: 'adoquin', ancho: 4.2, nombre: 'Calzada del Santuario',
        puntos: [
          { x: -1, z: 62 }, { x: -2, z: 42 }, { x: -2, z: 24 }, { x: -1, z: 8 }, { x: 0, z: -7 }
        ]
      });
      ajustarTerrenoACamino(esc, senda, { margen: 5 });

      const sendaOeste = crearCamino(esc, {
        tipo: 'tierra', ancho: 3.4, nombre: 'Sendero del Túnel',
        puntos: [
          { x: -2, z: 36 }, { x: -18, z: 32 }, { x: -34, z: 24 }
        ]
      });
      ajustarTerrenoACamino(esc, sendaOeste, { margen: 4 });

      // 8) Bosques y rocas enmarcando el anfiteatro del valle (respetando la boca de la cueva, el arco y el río)
      crearElemento(esc, 'bosque', -46, 62, { nombre: 'Robledal Oeste', radio: 34, densidad: 6.5, especie: 'roble', sotobosque: 'natural' });
      crearElemento(esc, 'bosque', 58, 36, { nombre: 'Pinar de la Ribera', radio: 38, densidad: 6.0, especie: 'pino_pinonero', sotobosque: 'natural' });
      crearElemento(esc, 'bosque', -24, 92, { nombre: 'Bosque del Valle', radio: 42, densidad: 5.5, especie: 'mixto', sotobosque: 'natural' });
      crearElemento(esc, 'bosque', 46, -42, { nombre: 'Cumbres Altas', radio: 36, densidad: 4.5, especie: 'pinsapo', sotobosque: 'natural' });
      crearElemento(esc, 'rocas', 15, 6, { nombre: 'Riscos de la Cascada', radio: 10, cantidad: 14, tam: 2.2, piedra: 'musgo', forma: 'bloque' });
      crearElemento(esc, 'rocas', -22, 8, { nombre: 'Peñascos de la Boca', radio: 12, cantidad: 16, tam: 2.4, piedra: 'granito', forma: 'risco' });

      // 9) Antorchas reales flanqueando la boca del Santuario + Ruina antigua + Fauna ambiental + Punto de inicio
      crearElemento(esc, 'antorcha', -4.8, -5.5, { nombre: 'Brasero Izquierdo', estilo: 'brasero', tam: 1.15, intensidad: 7.5, alcance: 24 });
      crearElemento(esc, 'antorcha', 4.8, -5.5, { nombre: 'Brasero Derecho', estilo: 'brasero', tam: 1.15, intensidad: 7.5, alcance: 24 });
      crearElemento(esc, 'ruina', -18, 22, { nombre: 'Arco del Sendero Antiguo', estilo: 'arco_roto', ancho: 11, alto: 8.5, piedraPolyHaven: 'medieval_blocks_05', musgo: 1.1, hiedra: true, escombros: true, semilla: 21 }).rotY = 38;
      crearElemento(esc, 'fauna', 0, -6, { nombre: 'Murciélagos de la Bóveda', especie: 'murcielagos', cantidad: 12, radio: 11, altura: 5.5, velocidad: 1.0, semilla: 31 });
      crearElemento(esc, 'fauna', 12, 14, { nombre: 'Luciérnagas de la Ribera', especie: 'luciernagas', cantidad: 18, radio: 16, altura: 3.2, velocidad: 0.9, semilla: 41 });
      crearElemento(esc, 'fauna', 6, 18, { nombre: 'Aves del Valle', especie: 'pajaros', cantidad: 12, radio: 38, altura: 26, velocidad: 0.95, semilla: 51 });
      colocarPuentesNaturales(esc, rng, { cantidad: 1, soloRios: true, estilos: ['cuerda', 'piedra_enana'] });
      const ini = crearElemento(esc, 'inicio', -1, 50, { nombre: 'Mirador del Santuario' });
      ini.rotY = 180;
    } });

  registrarPlantilla({ id: 'minas_moria', nombre: 'Salas de Moria', icono: '⛏',
    desc: 'Desfiladero montañoso a plena luz del día con las Puertas de Durin perforadas en la cordillera: gigantescas salas enanas de doble columnata octogonal, bóvedas ojivales, braseros, antorchas reales y gotas cayendo del techo.',
    tam: 512, resMin: 257, bioma: 'montana',
    aplicar(esc, rng) {
      esc.ambiente.hora = 11.5;
      esc.ambiente.niebla = 0.16;
      esc.ambiente.nubes = 0.30;
      esc.terreno.agua = { activa: false, nivel: 0, color: null };
      esc.terreno.rocaPared = 'granito';
      esc.terreno.hierbaAuto = 0.45;
      const t = esc.terreno, r = t.res, p = paso(esc), mitad = t.tam / 2;
      const N = crearRuido(rng.int(1, 99999));

      // 1) Desfiladero sombrío flanqueado por picos escarpados y un gran muro montañoso al norte donde se abren las Puertas
      for (let j = 0; j < r; j++) {
        const z = -mitad + j * p;
        for (let i = 0; i < r; i++) {
          const x = -mitad + i * p;
          const ondul = N.fbm(x / 58, z / 58, 4) * 4.5 + N.ruido(x / 18, z / 18) * 1.1;
          let h = 5.0 + ondul * 0.4;
          // Gran macizo de las Montañas Nubladas al norte (z < -6)
          const norte = clamp((-4 - z) / 24, 0, 1);
          if (norte > 0) {
            const cN = norte * norte * (3 - 2 * norte);
            const picoC = Math.exp(-((x) * (x)) / (2 * 78 * 78));
            const picoW = Math.exp(-((x + 68) * (x + 68)) / (2 * 48 * 48));
            const picoE = Math.exp(-((x - 68) * (x - 68)) / (2 * 48 * 48));
            const cresta = 34 + picoC * 42 + (picoW + picoE) * 28 + (N.fbm(x / 32, z / 32, 4) * 0.5 + 0.5) * 20;
            h += cN * cresta;
          }
          // Paredes escarpadas del desfiladero a ambos lados de la calzada sur
          const dVal = Math.max(0, Math.abs(x) - 24);
          if (dVal > 0 && z > -20) {
            const fv = clamp(dVal / 65, 0, 1);
            h += fv * fv * (38 + (N.fbm(x / 26, z / 26, 3) * 0.5 + 0.5) * 18);
          }
          // Explanada llana delante de las Puertas de Durin
          const dEx = Math.hypot(x * 0.72, (z - 16) * 0.52);
          if (dEx < 24) {
            const wEx = clamp(1 - dEx / 24, 0, 1);
            h = lerp(h, 5.2 + N.ruido(x / 18, z / 18) * 0.25, wEx * wEx * (3 - 2 * wEx));
          }
          t.alturas[j * r + i] = h;
        }
      }

      // 2) Gran Complejo Subterráneo estilo Moria: 5 salas gigantes con doble columnata octogonal, nervaduras ojivales, braseros y gotas
      const moria = crearElemento(esc, 'cueva', 0, -10, {
        nombre: 'Salas de Khazad-dûm',
        ancho: 12.0, alto: 11.2, numBovedas: 5, tunel: false,
        perfilBoveda: 'moria',
        paredModo: 'polyhaven', piedra: 'granito', paredPolyHaven: 'stone_wall',
        suelo: 'empedrado', sueloPolyHaven: 'floor_tiles_06', escalaTex: 3.4,
        columnas: 'moria', densidadColumnas: 0.85, columnaPolyHaven: 'rock_wall_04',
        detallesPared: 'moria', detallePolyHaven: 'stone_wall',
        estalactitas: true, gotas: true, intensidadGotas: 0.78,
        iluminacion: 'braseros_moria',
        luzPuerta: 1.45, alcanceLuzPuerta: 38, hazPuerta: true,
        intensidadAntorchas: 1.1, alcanceAntorchas: 1.15, densidadAntorchas: 1.0, luzAmbienteCueva: 0.06,
        semilla: 77,
        bovedas: [
          { nombre: 'Puertas de Durin', ancho: 12.6, alto: 11.4, largo: 16.0, giro: 0, suelo: 'empedrado' },
          { nombre: 'Sala de las Veintiuna Columnas', ancho: 26.0, alto: 20.0, largo: 32.0, giro: 4, suelo: 'lajas' },
          { nombre: 'Puente de Khazad-dûm', ancho: 23.0, alto: 19.0, largo: 26.0, giro: -4, suelo: 'abismo_viaducto' },
          { nombre: 'Nave de los Señores Enanos', ancho: 24.0, alto: 18.5, largo: 28.0, giro: 10, suelo: 'losas_enanas' },
          { nombre: 'Salón de Mithril', ancho: 19.0, alto: 16.0, largo: 22.0, giro: 0, suelo: 'grava' }
        ]
      });
      moria.rotY = 0;
      envolverCuevaConMontana(esc, moria, { margen: 50, extraCumbre: 26 });

      // 3) Lago oscuro del Guardián y cascada montañosa en el flanco este
      const lagoOeste = crearElemento(esc, 'lago', -24, 24, { nombre: 'Lago del Guardián', radio: 15, nivel: -0.3, color: '#1a3842', semilla: 14 });
      excavarLago(esc, lagoOeste);

      const cascM = crearElemento(esc, 'cascada', 32, -6, {
        nombre: 'Torrente de Caradhras', ancho: 6.4, alto: 28, salto: 4.5,
        color: '#2d5f6e', estiloAgua: 'espumosa', aguaPolyHaven: '',
        rocas: true, rocaModo: 'montana', piedra: 'auto', rocaPolyHaven: '',
        cantidadRocas: 20, tamMinRocas: 0.8, tamMaxRocas: 3.4, distribucionRocas: 'escalonada', dispersionRocas: 1.1,
        bruma: 0.9, poza: true, lava: false, semilla: 51
      });
      cascM.rotY = -12;

      // 4) Calzada enana de losas hasta las Puertas de Durin flanqueada por braseros y antorchas reales
      const calzada = crearCamino(esc, {
        tipo: 'adoquin', ancho: 5.4, nombre: 'Calzada de Khazad',
        puntos: [
          { x: 0, z: 54 }, { x: 0, z: 32 }, { x: 0, z: 12 }, { x: 0, z: -8 }
        ]
      });
      ajustarTerrenoACamino(esc, calzada, { margen: 6 });

      for (const zB of [26, 12, -2]) {
        for (const sx of [-1, 1]) {
          crearElemento(esc, 'antorcha', sx * (zB === -2 ? 7.2 : 5.4), zB, {
            nombre: zB === -2 ? 'Brasero de las Puertas' : 'Brasero de la Calzada',
            estilo: zB === -2 ? 'pilar_moria' : 'brasero',
            colorLlama: '#ff8520',
            tam: zB === -2 ? 1.35 : 1.1,
            intensidad: zB === -2 ? 10.0 : 6.5,
            alcance: 28,
            chispas: true
          });
        }
      }

      // 5) Riscos sombríos y algunos pinos alpinos en el desfiladero
      crearElemento(esc, 'riscos', -48, 8, { nombre: 'Agujas del Oeste', radio: 26, cantidad: 7, altoMin: 7, altoMax: 19, piedra: 'granito' });
      crearElemento(esc, 'riscos', 52, 10, { nombre: 'Agujas del Este', radio: 26, cantidad: 7, altoMin: 7, altoMax: 19, piedra: 'granito' });
      crearElemento(esc, 'bosque', -36, 48, { nombre: 'Pinar Sombrío Oeste', radio: 28, densidad: 4.5, especie: 'pinsapo', sotobosque: 'natural' });
      crearElemento(esc, 'bosque', 38, 44, { nombre: 'Pinar Sombrío Este', radio: 28, densidad: 4.5, especie: 'pinsapo', sotobosque: 'natural' });

      // 6) Ruinas de guardia, fauna de las bóvedas y punto de inicio mirando de frente a las Puertas de Durin
      crearElemento(esc, 'ruina', 19, 26, { nombre: 'Atalaya Derrumbada', estilo: 'torre_vigia', ancho: 10, alto: 9.5, piedraPolyHaven: 'stone_wall', musgo: 0.85, hiedra: true, escombros: true, semilla: 73 }).rotY = -32;
      crearElemento(esc, 'fauna', 0, -28, { nombre: 'Murciélagos de Khazad-dûm', especie: 'murcielagos', cantidad: 16, radio: 15, altura: 9.0, velocidad: 1.1, semilla: 88 });
      crearElemento(esc, 'fauna', -24, 24, { nombre: 'Peces del Lago del Guardián', especie: 'peces', cantidad: 14, radio: 12, altura: 1.0, velocidad: 0.85, semilla: 64 });
      crearElemento(esc, 'fauna', 0, 12, { nombre: 'Cuervos de las Montañas Nubladas', especie: 'pajaros', cantidad: 12, radio: 42, altura: 34, velocidad: 1.0, semilla: 92 });
      const ini = crearElemento(esc, 'inicio', 0, 36, { nombre: 'Entrada a Moria' });
      ini.rotY = 180;
    } });

  registrarPlantilla({ id: 'vacio', nombre: 'Lienzo vacío', icono: '⬜', desc: 'Suelo plano de hierba. Empieza desde cero.',
    aplicar(esc) { generarTerreno(esc, { tipo: 'plano', altura: 0 }); } });

  registrarPlantilla({ id: 'rpg', nombre: 'Mundo RPG', icono: '🏰', desc: 'Isla grande con montañas, pueblos unidos por caminos, zonas de combate, bosques y una mazmorra.',
    tam: 2048,
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 2, color: null };
      generarTerreno(esc, { tipo: 'isla', escala: 520, altura: 110, octavas: 6 });
      const pueblos = [];
      for (let k = 0; k < 4; k++) {
        const s = buscarSitio(esc, rng, (x, z) => {
          const h = alturaEn(esc, x, z);
          return h > 8 && h < 45 && pueblos.every(p => Math.hypot(p.x - x, p.z - z) > esc.terreno.tam * 0.22) && pendienteIdx(esc, Math.round(aRejilla(esc, x, z).gi), Math.round(aRejilla(esc, x, z).gj)) < 0.25;
        }, 600) || buscarSitio(esc, rng, (x, z) => sobreAgua(esc, x, z, 6), 400);
        if (!s) continue;
        const el = crearElemento(esc, 'pueblo', s.x, s.z, { nombre: ['Valdris', 'Lorrin', 'Ostmark', 'Elarion', 'Brennhal'][k], nivel: 1 + k * 5,
          cfg: cfgPuebloPorDefecto(rng.int(1, 99999), k === 0 ? 4 : rng.int(2, 3)) });
        el.props.radio = radioPueblo(el.props.cfg.size);
        prepararPueblo(esc, el);
        pueblos.push(el);
      }
      // Caminos entre pueblos seguidos y una mazmorra al final
      for (let k = 0; k + 1 < pueblos.length; k++) {
        const a = pueblos[k], b = pueblos[k + 1];
        const mx = (a.x + b.x) / 2 + rng.range(-80, 80), mz = (a.z + b.z) / 2 + rng.range(-80, 80);
        const c = crearCamino(esc, { tipo: 'tierra', ancho: 6, puntos: [{ x: a.x, z: a.z }, { x: mx, z: mz }, { x: b.x, z: b.z }], nombre: a.nombre + ' – ' + b.nombre });
        ajustarTerrenoACamino(esc, c);
        const z = crearElemento(esc, 'zona', mx + rng.range(-40, 40), mz + rng.range(-40, 40), { nombre: 'Zona ' + (k + 1), nivelMin: 1 + k * 5, nivelMax: 5 + k * 5, radio: 70,
          subtipo: k === pueblos.length - 2 ? 'jefe' : 'caza' });
        void z;
      }
      for (const p of pueblos) { prepararPueblo(esc, p); conectarCaminosPueblo(esc, p); }
      const alto = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > 55, 800);
      if (alto) crearElemento(esc, 'mazmorra', alto.x, alto.z, { nombre: 'Cripta de la montaña', nivel: 20 });
      for (let k = 0; k < 10; k++) {
        const s = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 6 && h < 50 && pueblos.every(p => Math.hypot(p.x - x, p.z - z) > p.props.radio + 60); });
        if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(40, 110), densidad: rng.range(3, 8) });
      }
      colocarPuentesNaturales(esc, rng, { cantidad: 3, estilos: ['cuerda', 'piedra_enana'] });
      colocarNaturalezaViva(esc, rng, { ruinas: 3, pajaros: 2, luciernagas: 2, peces: 2 });
      if (pueblos[0]) crearElemento(esc, 'inicio', pueblos[0].x + pueblos[0].props.radio * 0.3, pueblos[0].z);
    } });

  registrarPlantilla({ id: 'rally', nombre: 'Circuito de rally', icono: '🏎', desc: 'Colinas con un circuito de grava y asfalto que cruza un pueblo andaluz con su iglesia, barreras, riachuelos con puentes y un vado, lagos y bosques.',
    tam: 1536, bioma: 'templado',
    aplicar(esc, rng) {
      generarTerreno(esc, { tipo: 'colinas', escala: 380, altura: 45, octavas: 5 });
      const R = esc.terreno.tam * 0.3, n = 14, pts = [];
      const N = crearRuido(rng.int(1, 1e6));
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2;
        const rr = R * (0.72 + 0.45 * (N.ruido(Math.cos(a) * 1.3, Math.sin(a) * 1.3) * 0.5 + 0.5));
        pts.push({ x: Math.cos(a) * rr * 1.15, z: Math.sin(a) * rr * 0.85 });
      }
      const c = crearCamino(esc, { tipo: 'grava', ancho: 11, cerrado: true, puntos: pts, nombre: 'Circuito' });
      ajustarTerrenoACamino(esc, c, { margen: 12 });
      const m = esc.terreno.tam / 2;
      // Pueblo blanco andaluz EN la pista: el circuito entra por una salida, rodea la plaza y sale por la otra
      const cfgP = cfgPuebloPorDefecto(rng.int(1, 99999), 5); // grande: muchas casas
      Object.assign(cfgP, { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas', houseDensity: 100, maxFloors: 2, puestos: false, hasWalls: false, hasRiver: false, hasMagic: false, specialCount: 0, treeDensity: 35, relief: 0, rotation: 0 });
      const hP = mitadTerrenoPueblo(cfgP);
      let mu0 = muestrearCamino(c, 2);
      const total0 = mu0[mu0.length - 1].d;
      // el tramo más recto entre el 30 % y el 75 % de la vuelta (lejos de la salida)
      let mejor = null;
      for (const q of mu0) {
        if (q.d < total0 * 0.3 || q.d > total0 * 0.75) continue;
        const k = mu0.indexOf(q), A = mu0[Math.max(0, k - 40)], B = mu0[Math.min(mu0.length - 1, k + 40)];
        const recta = Math.hypot(B.x - A.x, B.z - A.z) / Math.max(1, B.d - A.d);
        if (!mejor || recta > mejor.recta) mejor = { q, recta };
      }
      const pueblo = crearElemento(esc, 'pueblo', Math.round(mejor.q.x), Math.round(mejor.q.z), { nombre: 'Villarrally', nivel: 1, cfg: cfgP });
      atravesarPueblo(esc, pueblo, c);
      prepararPueblo(esc, pueblo);
      ajustarTerrenoACamino(esc, c, { margen: 12 });
      prepararPueblo(esc, pueblo);
      // Iglesia de la Granada (Moguer): torre de 48 m, en el centro, junto a la plaza y con la fachada mirando a ella.
      // Ocupa un solar de 81 × 64 m (props.huella): el pueblo no pone casas, calles ni árboles ahí.
      const cfgPu = pueblo.props.cfg; // el elemento guarda su propia copia
      const HUELLA = [81, 64], dIg = 16.4 + 4 + HUELLA[1] / 2;
      const muP = muestrearCamino(c, 3).filter(q => Math.hypot(q.x - pueblo.x, q.z - pueblo.z) < hP);
      let ig = null;
      for (let k = 0; k < 24; k++) { // el lado de la plaza más lejos de la pista
        const a = k / 24 * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a);
        const cx = pueblo.x + ux * dIg, cz = pueblo.z + uz * dIg;
        let holgura = Infinity; // distancia de la pista al rectángulo del solar
        for (const q of muP) {
          const dx = q.x - cx, dz = q.z - cz, a1 = Math.abs(dx * ux + dz * uz) - HUELLA[1] / 2, a2 = Math.abs(-dx * uz + dz * ux) - HUELLA[0] / 2;
          holgura = Math.min(holgura, Math.hypot(Math.max(a1, 0), Math.max(a2, 0)) + Math.min(Math.max(a1, a2), 0));
        }
        if (!ig || holgura > ig.holgura) ig = { x: cx, z: cz, ux, uz, holgura };
      }
      allanarArea(esc, ig.x, ig.z, Math.hypot(HUELLA[0], HUELLA[1]) / 2 + 2, alturaEn(esc, pueblo.x, pueblo.z), 14);
      const iglesia = crearElemento(esc, 'glb', Math.round(ig.x), Math.round(ig.z), { nombre: 'Iglesia de Ntra. Sra. de la Granada (Moguer)', modelo: 'glb/edificios/iglesia_granada_moguer.glb', alturaObjetivo: 48, huella: HUELLA });
      iglesia.rotY = Math.round(Math.atan2(-ig.ux, -ig.uz) * 180 / Math.PI); // la fachada (+z del modelo) mira a la plaza
      // Lo que va a lo largo de la vuelta, con la pista ya pasando por el pueblo
      const mu = muestrearCamino(c, 2), total = mu[mu.length - 1].d;
      const enD = d => { let k = 0; while (k < mu.length - 1 && mu[k].d < d) k++; const a = mu[Math.max(0, k - 1)], b = mu[Math.min(mu.length - 1, k + 1)]; return { x: mu[k].x, z: mu[k].z, rot: Math.atan2(b.x - a.x, b.z - a.z) * 180 / Math.PI }; };
      const s0 = enD(4);
      const meta = crearElemento(esc, 'meta', s0.x, s0.z, { ancho: 16 }); meta.rotY = s0.rot;
      const ini = crearElemento(esc, 'inicio', enD(total - 14).x, enD(total - 14).z); ini.rotY = s0.rot;
      const enPueblo = d => { const p = enD(d); return dentroTerrenoPueblo(pueblo, p.x, p.z, -20); };
      for (let k = 1; k <= 5; k++) { let d = total * k / 6; while (enPueblo(d) && d < total - 30) d += 20; const p = enD(d); const cp = crearElemento(esc, 'checkpoint', p.x, p.z, { orden: k, ancho: 15, nombre: 'Control ' + k }); cp.rotY = p.rot; }
      // Superficie mixta: un tramo de asfalto y un charco de barro (fuera del pueblo)
      let r1 = Math.round(total * 0.12), r2 = Math.round(total * 0.27);
      c.tramos.push({ desde: r1, hasta: r2, tipo: 'asfalto' }, { desde: Math.round(total * 0.86), hasta: Math.round(total * 0.89), tipo: 'barro' });
      // Barreras: neumáticos en la salida, guardarraíl en el asfalto, cinta para el público y paja en dos controles
      // (dentro del pueblo no se ponen: allí mandan sus calles)
      const red = v => Math.round(v);
      c.barreras.push(
        { tipo: 'neumaticos', lado: 'ambos', desde: red(total - 40), hasta: 40, separacion: 1.2 },
        { tipo: 'guardarrail', lado: 'ambos', desde: r1, hasta: r2, separacion: 0.8 },
        { tipo: 'cinta', lado: 'ambos', desde: 45, hasta: r1 - 5, separacion: 5 },
        { tipo: 'cinta', lado: 'ambos', desde: r2 + 5, hasta: red(total - 45), separacion: 5 },
        { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 2 / 6 - 18), hasta: red(total * 2 / 6 + 18), separacion: 1.5 },
        { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 5 / 6 - 18), hasta: red(total * 5 / 6 + 18), separacion: 1.5 },
        { tipo: 'valla_publi', lado: 'izq', desde: 12, hasta: 36, separacion: 3 });
      const cercaIglesia = (x, z) => Math.hypot(x - ig.x, z - ig.z) < 70;
      // Riachuelo de un lado a otro del mapa, lejos del pueblo: cruza la pista por dos vados
      const N2 = crearRuido(rng.int(1, 1e6));
      const zR = pueblo.z > 0 ? -m * 0.5 : m * 0.5, rpts = [];
      for (let k = 0; k <= 10; k++) {
        const x = -m * 0.97 + k * m * 0.194;
        rpts.push({ x, z: zR + N2.ruido(k * 0.6, 3.3) * m * 0.12 });
      }
      if (alturaEn(esc, rpts[0].x, rpts[0].z) < alturaEn(esc, rpts[rpts.length - 1].x, rpts[rpts.length - 1].z)) rpts.reverse(); // nace en el lado alto
      const rio = crearCamino(esc, { tipo: 'riachuelo', ancho: 5, nombre: 'Riachuelo', puntos: rpts });
      ajustarTerrenoACamino(esc, rio);
      // Lagos de tres tamaños, y un segundo riachuelo que baja desde lo alto hasta el más grande
      const lagos = [];
      for (const R of [70, 40, 22]) {
        const s2 = buscarSitio(esc, rng, (x, z) => Math.abs(x) < m - R * 1.6 && Math.abs(z) < m - R * 1.6 && distanciaACamino(c, x, z, mu) > R * 1.5 + 20 &&
          Math.hypot(x - pueblo.x, z - pueblo.z) > hP + R * 1.5 && !cercaIglesia(x, z) && distanciaACamino(rio, x, z) > R * 1.5 + 10 && lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.8), 1500);
        if (!s2) continue;
        const lago = crearElemento(esc, 'lago', s2.x, s2.z, { radio: R, nombre: R > 50 ? 'Lago grande' : R > 30 ? 'Lago' : 'Charca', forma: rng.int(1, 99999) });
        excavarLago(esc, lago);
        lagos.push(lago);
      }
      let rio2 = null;
      if (lagos[0]) {
        const L = lagos[0];
        let alto = null;
        for (let k = 0; k < 300; k++) {
          const a = rng.next() * Math.PI * 2, d = rng.range(m * 0.45, m * 0.8), x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d;
          if (Math.abs(x) > m * 0.95 || Math.abs(z) > m * 0.95 || Math.hypot(x - pueblo.x, z - pueblo.z) < hP + 30) continue;
          const h = alturaEn(esc, x, z);
          if (!alto || h > alto.h) alto = { x, z, h };
        }
        if (alto) {
          const pts2 = [];
          for (let k = 0; k <= 6; k++) {
            const f = k / 6, x = alto.x + (L.x - alto.x) * f, z = alto.z + (L.z - alto.z) * f;
            const off = k > 0 && k < 6 ? N2.ruido(k * 0.8, 9.1) * 60 : 0, dx = L.x - alto.x, dz = L.z - alto.z, dl = Math.hypot(dx, dz) || 1;
            pts2.push({ x: x - dz / dl * off, z: z + dx / dl * off });
          }
          rio2 = crearCamino(esc, { tipo: 'riachuelo', ancho: 3.5, nombre: 'Arroyo del lago', puntos: pts2 });
          ajustarTerrenoACamino(esc, rio2);
          excavarLago(esc, L); // que el arroyo desemboque en el lago
        }
      }
      // Puentes donde los caminos cruzan los riachuelos (el muelle de Riotinto el primero); un cruce de la pista queda como vado
      const puentes = ponerPuentes(esc, { modelos: ['riotinto', 'romano', 'madera', 'torreon', 'muelle'] });
      const dePista = puentes.filter(pu => pu.props.camino === c.id);
      if (dePista.length > 1) quitar(esc, dePista[dePista.length - 1].id);
      const libre = (x, z) => distanciaACamino(c, x, z, mu) > 45 && Math.hypot(x - pueblo.x, z - pueblo.z) > hP + 25 && !cercaIglesia(x, z) && distanciaACamino(rio, x, z) > 15 &&
        (!rio2 || distanciaACamino(rio2, x, z) > 12) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.4 + 10);
      for (let k = 0; k < 14; k++) {
        const s = buscarSitio(esc, rng, libre);
        if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(30, 80), densidad: rng.range(4, 10), especie: rng.pick(['pinsapo', 'pino_pinonero', 'mixto']) });
      }
      for (let k = 0; k < 8; k++) {
        const s = buscarSitio(esc, rng, (x, z) => { const d = distanciaACamino(c, x, z, mu); return d > 12 && d < 30 && Math.hypot(x - pueblo.x, z - pueblo.z) > hP && !cercaIglesia(x, z); });
        if (s) crearElemento(esc, 'rocas', s.x, s.z, { radio: 10, cantidad: 8, tamMax: 2.5 });
      }
    } });

  // Generador compartido para variantes temáticas de rally pensadas para jugabilidad y calidad visual
  function construirCircuitoRally(esc, rng, cfg) {
    if (cfg.agua) esc.terreno.agua = Object.assign({ activa: true, nivel: 0, color: null }, cfg.agua);
    if (cfg.bordes) esc.terreno.bordes = cfg.bordes;
    if (cfg.ambiente) Object.assign(esc.ambiente, cfg.ambiente);
    generarTerreno(esc, cfg.terreno);

    const m = esc.terreno.tam / 2;
    const R = esc.terreno.tam * (cfg.radioFactor || 0.30);
    const n = cfg.nPuntos || 16;
    const N = crearRuido(rng.int(1, 1e6));
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2;
      const onda = N.ruido(Math.cos(a) * (cfg.frecForma || 1.4), Math.sin(a) * (cfg.frecForma || 1.4)) * 0.5 + 0.5;
      const rr = R * (0.68 + (cfg.amplitudForma || 0.46) * onda);
      let x = Math.cos(a) * rr * (cfg.xFactor || 1.12);
      let z = Math.sin(a) * rr * (cfg.zFactor || 0.88);
      if (cfg.elevMinima != null && alturaEn(esc, x, z) < cfg.elevMinima) {
        // En islas/costa, asegura tierra firme antes de trazar la pista
        allanarArea(esc, x, z, 28, cfg.elevMinima + 1.4, 34);
      }
      pts.push({ x, z });
    }

    const c = crearCamino(esc, {
      tipo: cfg.tipoCamino || 'grava',
      ancho: cfg.ancho || 11,
      cerrado: true,
      bordes: Boolean(cfg.bordesCamino),
      puntos: pts,
      nombre: cfg.nombreCamino || 'Circuito'
    });
    if (cfg.elevMinima != null) {
      for (const p of muestrearCamino(c, 16)) {
        if (alturaEn(esc, p.x, p.z) < cfg.elevMinima) {
          allanarArea(esc, p.x, p.z, 20, cfg.elevMinima + 0.9, 26);
        }
      }
    }
    ajustarTerrenoACamino(esc, c, { margen: cfg.margen || 13 });

    // Pueblo opcional en el tramo más recto entre 30% y 72%
    let pueblo = null, hP = 0;
    if (cfg.pueblo) {
      const cfgP = cfgPuebloPorDefecto(rng.int(1, 99999), cfg.pueblo.size || 4);
      Object.assign(cfgP, {
        style: cfg.pueblo.style || 'european',
        casas: cfg.pueblo.casas || 'glb',
        trazado: cfg.pueblo.trazado || 'variado',
        houseDensity: 90, maxFloors: 2, puestos: false, hasWalls: false, hasRiver: false, hasMagic: false, specialCount: 0,
        treeDensity: cfg.pueblo.treeDensity ?? 30, relief: 0, rotation: 0
      });
      hP = mitadTerrenoPueblo(cfgP);
      const mu0 = muestrearCamino(c, 2), total0 = mu0[mu0.length - 1].d;
      let mejor = null;
      for (let k = 0; k < mu0.length; k++) {
        const q = mu0[k];
        if (q.d < total0 * 0.30 || q.d > total0 * 0.72) continue;
        const A = mu0[Math.max(0, k - 36)], B = mu0[Math.min(mu0.length - 1, k + 36)];
        const recta = Math.hypot(B.x - A.x, B.z - A.z) / Math.max(1, B.d - A.d);
        if (!mejor || recta > mejor.recta) mejor = { q, recta };
      }
      if (mejor) {
        pueblo = crearElemento(esc, 'pueblo', Math.round(mejor.q.x), Math.round(mejor.q.z), { nombre: cfg.pueblo.nombre || 'Aldea', nivel: 1, cfg: cfgP });
        atravesarPueblo(esc, pueblo, c);
        prepararPueblo(esc, pueblo);
        ajustarTerrenoACamino(esc, c, { margen: cfg.margen || 13 });
        prepararPueblo(esc, pueblo);
      }
    }

    const mu = muestrearCamino(c, 2), total = mu[mu.length - 1].d;
    const enD = d => {
      let k = 0; while (k < mu.length - 1 && mu[k].d < d) k++;
      const a = mu[Math.max(0, k - 1)], b = mu[Math.min(mu.length - 1, k + 1)];
      return { x: mu[k].x, z: mu[k].z, rot: Math.atan2(b.x - a.x, b.z - a.z) * 180 / Math.PI };
    };
    const s0 = enD(4);
    crearElemento(esc, 'meta', s0.x, s0.z, { ancho: 16 }).rotY = s0.rot;
    const pIni = enD(total - 14);
    crearElemento(esc, 'inicio', pIni.x, pIni.z).rotY = s0.rot;

    const enPueblo = d => {
      if (!pueblo) return false;
      const p = enD(d);
      return dentroTerrenoPueblo(pueblo, p.x, p.z, -20);
    };
    for (let k = 1; k <= 5; k++) {
      let d = total * k / 6;
      while (enPueblo(d) && d < total - 35) d += 22;
      const p = enD(d);
      crearElemento(esc, 'checkpoint', p.x, p.z, { orden: k, ancho: 15, nombre: 'Control ' + k }).rotY = p.rot;
    }

    const red = v => Math.round(v);
    for (const tr of (cfg.tramos || [])) {
      const d0 = red(total * tr.desdeF), d1 = red(total * tr.hastaF);
      c.tramos.push({ desde: d0, hasta: d1, tipo: tr.tipo });
      if (tr.barrera) {
        c.barreras.push({ tipo: tr.barrera, lado: 'ambos', desde: d0, hasta: d1, separacion: 0.9 });
      }
    }
    c.barreras.push(
      { tipo: cfg.barreraSalida || 'neumaticos', lado: 'ambos', desde: red(total - 38), hasta: 38, separacion: 1.2 },
      { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 2 / 6 - 16), hasta: red(total * 2 / 6 + 16), separacion: 1.4 },
      { tipo: 'balas_paja', lado: 'ambos', desde: red(total * 5 / 6 - 16), hasta: red(total * 5 / 6 + 16), separacion: 1.4 },
      { tipo: 'valla_publi', lado: 'izq', desde: 12, hasta: 34, separacion: 3 }
    );
    if (cfg.barreraLateral) {
      c.barreras.push({ tipo: cfg.barreraLateral, lado: 'ambos', desde: 44, hasta: red(total - 44), separacion: 3.8 });
    }

    // Riachuelo(s) cruzando la pista en un sector alejado del pueblo (para garantizar puente + vado)
    let rio = null, rio2 = null;
    if (cfg.rioDesdeCentro) {
      // En islas: nacen en el interior alto y bajan hacia el mar cruzando el circuito costero
      let pico = { x: 0, z: 0, h: alturaEn(esc, 0, 0) };
      for (let k = 0; k < 40; k++) {
        const a = k / 40 * Math.PI * 2, x = Math.cos(a) * R * 0.35, z = Math.sin(a) * R * 0.35;
        const h = alturaEn(esc, x, z);
        if (h > pico.h) pico = { x, z, h };
      }
      const pCruces = [enD(total * 0.18), enD(total * 0.82)];
      const hacerBrazo = (dest, anchoB, nombreB) => {
        const dx = dest.x - pico.x, dz = dest.z - pico.z, dl = Math.hypot(dx, dz) || 1;
        const ux = dx / dl, uz = dz / dl;
        const bpts = [];
        for (let k = 0; k <= 6; k++) {
          const dist = (dl * 1.45) * (k / 6);
          bpts.push({ x: clamp(pico.x + ux * dist, -m * 0.94, m * 0.94), z: clamp(pico.z + uz * dist, -m * 0.94, m * 0.94) });
        }
        const rB = crearCamino(esc, { tipo: 'riachuelo', ancho: anchoB, profundidad: cfg.profundidadRio || 0.7, nombre: nombreB, puntos: bpts });
        ajustarTerrenoACamino(esc, rB);
        return rB;
      };
      rio = hacerBrazo(pCruces[0], cfg.anchoRio || 5.0, 'Río de la Isla');
      rio2 = hacerBrazo(pCruces[1], 4.2, 'Arroyo de la Playa');
    } else {
      const refRio = enD(total * 0.19);
      const zR = pueblo ? (pueblo.z > 0 ? -m * 0.28 : m * 0.28) : refRio.z;
      const N2 = crearRuido(rng.int(1, 1e6));
      const rpts = [];
      for (let k = 0; k <= 10; k++) {
        const x = -m * 0.94 + k * m * 0.188;
        let z = zR + N2.ruido(k * 0.55, 4.7) * m * 0.14;
        if (pueblo && Math.hypot(x - pueblo.x, z - pueblo.z) < hP + 28) {
          z += (z >= pueblo.z ? 1 : -1) * (hP + 32);
        }
        rpts.push({ x, z: clamp(z, -m * 0.92, m * 0.92) });
      }
      if (alturaEn(esc, rpts[0].x, rpts[0].z) < alturaEn(esc, rpts[rpts.length - 1].x, rpts[rpts.length - 1].z)) rpts.reverse();
      rio = crearCamino(esc, { tipo: 'riachuelo', ancho: cfg.anchoRio || 5.5, profundidad: cfg.profundidadRio || undefined, nombre: 'Riachuelo', puntos: rpts });
      ajustarTerrenoACamino(esc, rio);
    }

    // Lagos evitando la pista, el pueblo y el riachuelo
    const lagos = [];
    for (const R of (cfg.radiosLago || [58, 32])) {
      const s2 = buscarSitio(esc, rng, (x, z) =>
        Math.abs(x) < m - R * 1.6 && Math.abs(z) < m - R * 1.6 &&
        distanciaACamino(c, x, z, mu) > R * 1.45 + 22 &&
        (!pueblo || Math.hypot(x - pueblo.x, z - pueblo.z) > hP + R * 1.45) &&
        (!rio || distanciaACamino(rio, x, z) > R * 1.45 + 12) &&
        (!rio2 || distanciaACamino(rio2, x, z) > R * 1.45 + 12) &&
        (!cfg.agua || alturaEn(esc, x, z) > (cfg.agua.nivel || 0) + 3) &&
        lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.7), 1200);
      if (!s2) continue;
      const lago = crearElemento(esc, 'lago', s2.x, s2.z, { radio: R, nombre: R > 45 ? 'Lago grande' : 'Lago', forma: rng.int(1, 99999) });
      excavarLago(esc, lago);
      lagos.push(lago);
    }

    // Poner puentes dejando el primer cruce como vado natural (si hay >= 2 cruces)
    const cruces = crucesCaminoRio(esc).filter(cr => cr.camino.id === c.id);
    const modelosP = cfg.puentes || ['romano', 'madera', 'riotinto'];
    if (cruces.length >= 2) {
      ponerPuentes(esc, { modelos: modelosP, vados: 1 });
    } else if (cruces.length === 1) {
      ponerPuentes(esc, { modelos: modelosP, vados: 0 });
    }

    // Bosques y rocas adaptados al bioma
    const libre = (x, z) =>
      distanciaACamino(c, x, z, mu) > 42 &&
      (!pueblo || Math.hypot(x - pueblo.x, z - pueblo.z) > hP + 24) &&
      (!rio || distanciaACamino(rio, x, z) > 14) &&
      (!rio2 || distanciaACamino(rio2, x, z) > 14) &&
      (!cfg.agua || alturaEn(esc, x, z) > (cfg.agua.nivel || 0) + 1.5) &&
      lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.4 + 10);

    for (let k = 0; k < (cfg.numBosques || 14); k++) {
      const s = buscarSitio(esc, rng, libre);
      if (s) {
        crearElemento(esc, 'bosque', s.x, s.z, {
          radio: rng.int(28, 78),
          densidad: rng.range(cfg.densidadBosque?.[0] || 4, cfg.densidadBosque?.[1] || 9),
          especie: rng.pick(cfg.especies || ['mixto'])
        });
      }
    }
    for (let k = 0; k < (cfg.numRocas || 9); k++) {
      const s = buscarSitio(esc, rng, (x, z) => {
        const d = distanciaACamino(c, x, z, mu);
        return d > 13 && d < 34 && (!pueblo || Math.hypot(x - pueblo.x, z - pueblo.z) > hP) && (!cfg.agua || alturaEn(esc, x, z) > (cfg.agua.nivel || 0) + 1);
      });
      if (s) {
        crearElemento(esc, 'rocas', s.x, s.z, {
          radio: 11,
          cantidad: cfg.cantRocas || 8,
          tamMin: cfg.tamRoca?.[0] || 0.8,
          tamMax: cfg.tamRoca?.[1] || 2.8,
          piedra: cfg.piedra || 'mezcla',
          forma: cfg.formaRoca || 'variada'
        });
      }
    }
  }

  registrarPlantilla({ id: 'rally_sierra', nombre: 'Rally Sierra Nevada', icono: '❄️',
    desc: 'Puerto alpino nevado con asfalto, tramos de nieve y grava, aldea nórdica, puentes y vado helado.',
    tam: 1536, bioma: 'nevado',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'colinas', escala: 360, altura: 52, octavas: 5 },
        ambiente: { hora: 9.1, niebla: 0.24, nubes: 0.45 },
        tipoCamino: 'asfalto', ancho: 11, bordesCamino: true,
        tramos: [
          { desdeF: 0.14, hastaF: 0.30, tipo: 'nieve', barrera: 'guardarrail' },
          { desdeF: 0.72, hastaF: 0.84, tipo: 'grava' }
        ],
        barreraLateral: 'guardarrail',
        pueblo: { nombre: 'Puerto Blanco', style: 'nordic', casas: 'glb', size: 4, treeDensity: 25 },
        puentes: ['romano', 'madera'],
        especies: ['pinsapo', 'abeto'],
        densidadBosque: [5, 10],
        piedra: 'gris'
      });
    } });

  registrarPlantilla({ id: 'rally_desierto', nombre: 'Rally del Desierto', icono: '🏜',
    desc: 'Dunas y cañones al atardecer con pista rápida de arena y tierra, oasis, poblado y formaciones de roca ocre.',
    tam: 1536, bioma: 'desierto',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'dunas', escala: 350, altura: 34, octavas: 5 },
        ambiente: { hora: 17.0, niebla: 0.22, nubes: 0.24 },
        tipoCamino: 'arena', ancho: 12,
        amplitudForma: 0.50,
        tramos: [
          { desdeF: 0.15, hastaF: 0.32, tipo: 'tierra', barrera: 'balas_paja' },
          { desdeF: 0.76, hastaF: 0.88, tipo: 'grava' }
        ],
        barreraLateral: 'cinta',
        pueblo: { nombre: 'Oasis Sur', style: 'desert', casas: 'original', size: 4, treeDensity: 20 },
        puentes: ['madera', 'romano'],
        radiosLago: [62, 28],
        especies: ['palmera_datilera', 'cactus'],
        densidadBosque: [1.5, 4],
        numBosques: 12,
        piedra: 'ocre', formaRoca: 'aguja', tamRoca: [1.4, 4.2], cantRocas: 9
      });
    } });

  registrarPlantilla({ id: 'rally_otono', nombre: 'Rally Bosque de Otoño', icono: '🍂',
    desc: 'Tarde dorada entre hayedos y liquidámbares con asfalto rápido, zonas profundas de barro, aldea y puentes.',
    tam: 1536, bioma: 'otono',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'colinas', escala: 390, altura: 42, octavas: 5 },
        ambiente: { hora: 16.3, niebla: 0.28, nubes: 0.48 },
        tipoCamino: 'grava', ancho: 11,
        tramos: [
          { desdeF: 0.11, hastaF: 0.28, tipo: 'asfalto', barrera: 'guardarrail' },
          { desdeF: 0.40, hastaF: 0.46, tipo: 'barro' },
          { desdeF: 0.82, hastaF: 0.89, tipo: 'barro' }
        ],
        barreraLateral: 'valla_madera',
        pueblo: { nombre: 'Valdorado', style: 'european', casas: 'glb', size: 4, treeDensity: 32 },
        puentes: ['romano', 'madera', 'torreon'],
        especies: ['liquidambar', 'mixto'],
        densidadBosque: [6, 11], numBosques: 16,
        piedra: 'musgo'
      });
    } });

  registrarPlantilla({ id: 'rally_costa', nombre: 'Rally Costa Tropical', icono: '🏝',
    desc: 'Circuito isleño rodeando el mar con asfalto costero, playa de arena, puentes de hierro y palmeras.',
    tam: 1536, bioma: 'tropical',
    aplicar(esc, rng) {
      construirCircuitoRally(esc, rng, {
        terreno: { tipo: 'isla', escala: 390, altura: 40, octavas: 5, base: -4 },
        agua: { activa: true, nivel: 0, color: '#1f9fa8' },
        bordes: 'infinito',
        ambiente: { hora: 11.2, niebla: 0.16, nubes: 0.34 },
        tipoCamino: 'asfalto', ancho: 11, bordesCamino: true,
        radioFactor: 0.25, amplitudForma: 0.28, elevMinima: 4.8, profundidadRio: 0.75, rioDesdeCentro: true,
        tramos: [
          { desdeF: 0.16, hastaF: 0.28, tipo: 'arena' },
          { desdeF: 0.74, hastaF: 0.86, tipo: 'grava', barrera: 'guardarrail' }
        ],
        barreraLateral: 'guardarrail',
        pueblo: { nombre: 'Puerto Palma', style: 'andaluz', casas: 'andaluza', size: 3, treeDensity: 30 },
        puentes: ['riotinto', 'muelle'],
        radiosLago: [38],
        especies: ['palmera_datilera', 'liquidambar'],
        densidadBosque: [4, 8],
        piedra: 'granito'
      });
    } });

  // ---------------------------------------------------------------------------
  // Nivel de plataformas integrado en el terreno: una ruta que sube del valle a una cumbre por una cresta con
  // caídas a los lados (no se puede rodear un obstáculo por abajo). Los obstáculos están tallados en el relieve
  // (escalones, grietas, paredes, pilares de roca) y las plataformas puras sirven para llegar a otra parte del
  // terreno: cruzar un abismo o subir por una pared. Medidas pensadas para un salto de SALTO.largo m en horizontal
  // y SALTO.alto m de subida (el juego puede ajustar su física a esto).
  const SALTO = { largo: 5, alto: 2.4 };
  // Envolvente del salto (la parábola): un salto que además sube u metros llega menos lejos. Alcance horizontal de
  // borde a borde: SALTO.alcance(u) = largo · (1 − perdida · max(0, u) / alto); 0 si u > alto (no se llega).
  // Con 5 m y 2,4 m: 5 m en llano o bajando, 4,27 m subiendo 1 m, 3,25 m subiendo 2,4 m. No enumerables: así
  // esc.juego.salto sigue siendo { largo, alto } en los niveles de siempre.
  Object.defineProperties(SALTO, {
    perdida: { value: 0.35 },
    alcance: { value: subida => subida > SALTO.alto + 1e-9 ? 0 : SALTO.largo * (1 - SALTO.perdida * Math.max(0, subida) / SALTO.alto) }
  });
  // Habilidades del jugador (medidas del juego). Nadar, siempre (3,5 m/s; se sale por orillas de ≤ 0,6 m).
  //   salto_largo (siempre): corriendo y agachado, 8 m de largo con 1,2 m de subida como mucho
  //   salto_pared: chimeneas de 2,6–4 m de ancho, de cualquier altura (rebotando de pared a pared)
  //   deslizar: toboganes y laderas de arena o hielo
  //   doble_salto: 4,2 m de alto y 7,5 m de largo
  //   planeador: desde h m por encima del aterrizaje, 5 + 2,5·h m de alcance (como mucho 30)
  // Cada salto con subida u cabe en la envolvente de su habilidad: largo · (1 − perdida · max(0, u) / alto) si u ≤ alto.
  const HABILIDADES = {
    nadar: { velocidad: 3.5, orilla: 0.6 },
    salto_largo: { largo: 8, alto: 1.2 },
    salto_pared: { anchoMin: 2.6, anchoMax: 4 },
    deslizar: {},
    doble_salto: { largo: 7.5, alto: 4.2 },
    planeador: { base: 5, porMetro: 2.5, max: 30 }
  };
  const ORDEN_HABILIDADES = ['salto_largo', 'salto_pared', 'deslizar', 'doble_salto', 'planeador'];
  // las de cada mundo (lo que el juego pasa por defecto): prado, otoño, desierto, nevado, volcánico
  const HABILIDADES_MUNDO = { templado: ['salto_largo'], tropical: ['salto_largo'], otono: ['salto_largo', 'salto_pared'], desierto: ['salto_largo', 'salto_pared', 'deslizar'],
    nevado: ['salto_largo', 'salto_pared', 'deslizar', 'doble_salto'], volcanico: ['salto_largo', 'salto_pared', 'deslizar', 'doble_salto', 'planeador'] };
  const envolvente = (largo, alto, u, d) => u <= alto + 1e-9 && d <= largo * (1 - SALTO.perdida * Math.max(0, u) / alto) + 1e-6;
  // ¿Qué hace falta para este salto? null: el salto normal; si no, la primera habilidad (en el orden de los mundos) con la
  // que cabe, o 'imposible'
  function requiereSalto(j) {
    if (j.tipo === 'pared') return 'salto_pared';
    if (j.tipo === 'acceso') return null; // rampa, escalera o andamio: se sube andando o trepando
    if (j.tipo === 'andamio') return j.subida < SALTO.alto ? null : 'imposible';
    if (j.tipo === 'apilado') return j.subida <= SALTO.alto - 0.3 && j.distancia <= 0.6 ? null : 'imposible';
    if (j.tipo === 'tobogan') return 'deslizar';
    if (j.tipo === 'nado') return j.orilla <= HABILIDADES.nadar.orilla + 1e-6 ? null : 'imposible';
    if (j.tipo === 'tirolina') { const pd = -j.subida / Math.max(0.01, j.distancia); return pd >= 0.08 - 1e-6 && pd <= 0.2 + 1e-6 ? null : 'imposible'; }
    if (j.tipo === 'escalon' && !j.impulso) { if (j.subida < SALTO.alto) return null; return j.subida <= HABILIDADES.doble_salto.alto ? 'doble_salto' : 'imposible'; }
    if (j.impulso) return envolvente(SALTO.largo, j.impulso, j.subida, j.distancia) ? null : 'imposible';
    if (envolvente(SALTO.largo, SALTO.alto, j.subida, j.distancia)) return null;
    if (envolvente(HABILIDADES.salto_largo.largo, HABILIDADES.salto_largo.alto, j.subida, j.distancia)) return 'salto_largo';
    if (envolvente(HABILIDADES.doble_salto.largo, HABILIDADES.doble_salto.alto, j.subida, j.distancia)) return 'doble_salto';
    const H = HABILIDADES.planeador;
    if (j.subida <= 0 && j.distancia <= Math.min(H.max, H.base + H.porMetro * -j.subida) + 1e-6) return 'planeador';
    return 'imposible';
  }
  // Aspecto del nivel según el bioma: suelos pintados (ladera, senda, lecho), piedra de las paredes, hierba automática,
  // árboles, agua (o lava), pueblo, cima y ambiente. El templado es el de siempre (null = no se toca nada).
  const PALETAS_PLATAFORMAS = {
    templado: { gema: '#3fb6c8', ladera: 1, senda: 3, lecho: 9, roca: 'mezcla', hierba: null, especies: ['pinsapo', 'liquidambar', 'mixto', 'pino_pinonero'], densidad: [2, 4.5],
      rio: '#2c6c7a', poza: '#2f6f8f', lago: null, pueblos: null, ambiente: null, islote: null },
    otono: { gema: '#d98a2b', ladera: 2, senda: 3, lecho: 9, roca: 'mezcla', hierba: 0.55, especies: ['liquidambar', 'liquidambar', 'mixto', 'abedul'], densidad: [2.5, 5],
      rio: '#356b7d', poza: '#3a6a74', lago: '#356b7d', pueblos: ['european', 'nordic'], ambiente: { hora: 16.8, niebla: 0.45, nubes: 0.55 }, islote: 2 },
    desierto: { gema: '#b8323a', ladera: 5, senda: 9, lecho: 5, roca: 'mezcla', hierba: 0, especies: ['palmera_datilera', 'palmera_datilera', 'cactus', 'seco'], densidad: [0.6, 1.6],
      rio: '#2b8a8f', poza: '#2f9a96', lago: '#2b8a8f', pueblos: ['desert', 'andaluz'], ambiente: { hora: 12.5, niebla: 0.12, nubes: 0.08 }, islote: 5, soto: 'nada' },
    nevado: { gema: '#7fc8f0', ladera: 6, senda: 9, lecho: 9, roca: 'mezcla', hierba: 0.04, especies: ['pinsapo', 'pinsapo', 'abeto', 'mixto'], densidad: [2, 4],
      rio: '#3d6f86', poza: '#4d8199', lago: '#5d8ea6', pueblos: ['nordic', 'dwarven'], ambiente: { hora: 11, niebla: 0.55, nubes: 0.7 }, islote: 6, nieve: true, soto: 'nada' },
    volcanico: { gema: '#8a3fd0', ladera: 11, senda: 9, lecho: 11, roca: 'oscura', hierba: 0, especies: ['seco', 'seco', 'pino_pinonero'], densidad: [0.8, 2],
      rio: '#ff5a1f', poza: '#ff6a1a', lago: '#ff5a1f', lava: true, pueblos: ['dwarven', 'fortified'], ambiente: { hora: 16.6, niebla: 0.5, nubes: 0.7 }, islote: 11, soto: 'nada' },
    tropical: { gema: '#2fae6a', ladera: 1, senda: 3, lecho: 5, roca: 'mezcla', hierba: 0.9, especies: ['palmera_datilera', 'palmera_datilera', 'mixto'], densidad: [2, 4.5],
      rio: '#1f9fa8', poza: '#23a3a0', lago: '#1f9fa8', pueblos: ['swamp', 'oriental'], ambiente: { hora: 14, niebla: 0.3, nubes: 0.5 }, islote: null }
  };
  const BIOMAS_PLATAFORMAS = ['templado', 'otono', 'desierto', 'nevado', 'volcanico', 'tropical'];
  const paletaPlataformas = bioma => PALETAS_PLATAFORMAS[bioma] || PALETAS_PLATAFORMAS.templado;
  // Tramos: cada uno devuelve su largo y, una vez colocado, su perfil (altura, hueco) y sus elementos.
  function tramosPlataformas(rng) {
    const T = [];
    const llano = (largo, opts) => T.push(Object.assign({ tipo: 'llano', largo }, opts || {}));
    const rampa = (largo, sube) => T.push({ tipo: 'rampa', largo, sube });
    const escalones = (n) => { const alto = rng.range(1.5, 2.1), huella = rng.range(5.5, 7.5); T.push({ tipo: 'escalones', largo: n * huella + 2, n, alto, huella }); };
    const grieta = () => T.push({ tipo: 'grieta', largo: rng.range(3.4, 4.6) });
    const abismo = (n, sube) => { // plataformas flotantes sobre un tajo
      const pl = [];
      let s = 0, y = 0;
      for (let k = 0; k < n; k++) {
        const hueco = rng.range(3.2, 4.3), tam = rng.pick([4, 4.5, 5, 6]);
        s += hueco + tam / 2;
        y += sube / n + rng.range(-0.4, 0.4);
        pl.push({ s, lat: (k % 2 ? 1 : -1) * rng.range(0.5, 3), y, tam });
        s += tam / 2;
      }
      s += rng.range(3.2, 4.2);
      T.push({ tipo: 'abismo', largo: s, pl, sube });
    };
    const muro = () => { const alto = rng.range(9, 13), n = Math.ceil(alto / 2.1); T.push({ tipo: 'muro', largo: 16, alto, n }); };
    // Río al fondo de un cañón que corta la cresta: se cruza saltando por pilares de roca que salen del agua
    const rio = (n, sube) => {
      const pi = [];
      let s = 0, rPrev = 0;
      for (let k = 0; k < n; k++) { const r = rng.range(1.9, 2.5); s += rPrev + r + rng.range(2.4, 3.3); rPrev = r; pi.push({ s, r, lat: rng.range(-3, 3), y: (k + 1) * sube / n + rng.range(-0.4, 0.4) }); }
      s += rPrev + rng.range(2.6, 3.4);
      T.push({ tipo: 'rio', largo: s, pi, sube });
    };
    // Poza encajada entre paredes, a la altura de la ruta: se cruza por piedras (caer al agua es caer)
    const lago = (n) => {
      const pd = [];
      let s = 0;
      for (let k = 0; k < n; k++) { const tam = rng.range(2.4, 3.4); s += rng.range(2.4, 3.3) + tam / 2; pd.push({ s, tam, lat: (k % 2 ? 1 : -1) * rng.range(0.5, 3), y: rng.range(-0.3, 0.6) }); s += tam / 2; }
      s += rng.range(2.4, 3.2);
      T.push({ tipo: 'lago', largo: s, pd });
    };
    const pilares = (n, sube) => {
      const pi = [];
      let s = 0;
      let rPrev = 0;
      for (let k = 0; k < n; k++) { // de borde a borde, 2,4–3,4 m (el primero, desde el borde del tajo)
        const r = rng.range(2.1, 2.7); s += rPrev + r + rng.range(2.4, 3.4); rPrev = r;
        pi.push({ s, r, lat: rng.range(-2.5, 2.5), y: (k + 1) * sube / n + rng.range(-0.6, 0.6) });
      }
      s += rPrev;
      s += rng.range(4, 5);
      T.push({ tipo: 'pilares', largo: s, pi, sube });
    };
    // Recorrido: un comienzo fácil, bloques intermedios en orden variado y una subida final a la cumbre
    llano(26, { inicio: true });
    escalones(3); llano(10); grieta(); llano(12, { control: true });
    // el agua es habitual: cada nivel cruza un río y una poza (y a veces otro río en lugar de una grieta)
    const bloques = [
      () => { rampa(38, 8); abismo(5, 3); llano(14, { control: true }); },
      () => { pilares(6, 3); escalones(3); llano(10, { control: true }); },
      () => { muro(); llano(14, { control: true }); },
      () => { if (rng.next() < 0.5) grieta(); else rio(3, 1); rampa(32, 9); llano(8); grieta(); llano(12, { control: true }); },
      () => { rio(rng.int(4, 6), 2); llano(12, { control: true }); },
      () => { lago(rng.int(4, 6)); escalones(2); llano(12, { control: true }); }
    ];
    // siempre el río y la poza (los dos últimos); de los otros cuatro, tres al azar; y todo en orden variado
    const otros = bloques.slice(0, 4);
    otros.splice(rng.int(0, 3), 1);
    const elegidos = otros.concat(bloques.slice(4));
    for (let k = elegidos.length - 1; k > 0; k--) { const j = rng.int(0, k); [elegidos[k], elegidos[j]] = [elegidos[j], elegidos[k]]; }
    elegidos.forEach(b => b());
    abismo(6, 6); escalones(4); rampa(20, 4);
    llano(34, { cumbre: true });
    return T;
  }

  // Tramos graduados por dificultad d (0–1): de un nivel corto y amable (d = 0: huecos de ~2,5 m, plataformas y
  // piedras grandes, un solo bloque de agua) a uno largo y exigente (d = 1: seis bloques, huecos cerca del alcance).
  // Los huecos se miden de borde a borde en el plano (con el desplazamiento lateral de cada pieza) y nunca pasan de la
  // envolvente del salto (SALTO.alcance) menos un margen, así la comprobación estricta pasa a la primera casi siempre.
  function tramosGraduados(rng, d, ANCHO, mundo, bioma, habs, peligros) {
    const L = (a, b) => a + (b - a) * d, T = [], M = mundo ? 1.0 : 0.8; // (en el lazo la ruta va en todas las direcciones: bordes más escalonados)
    const alc = u => Math.max(1.5, SALTO.alcance(u) - M);
    const hueco = u => Math.min(rng.range(L(2.1, 3.5), L(2.8, 4.6)), alc(u));
    const latMax = L(0.8, 3), subeMax = SALTO.alto - 0.5;
    const sube1 = (y, yPrev) => Math.max(yPrev - 1.2, Math.min(yPrev + subeMax, y));
    const llano = (largo, o) => T.push(Object.assign({ tipo: 'llano', largo: largo * L(0.85, 0.8) }, o || {}));
    const rampa = (largo, sube) => T.push({ tipo: 'rampa', largo, sube });
    const escalones = n => { const alto = rng.range(L(1.0, 1.6), L(1.5, 2.15)), huella = rng.range(L(6.5, 5.5), L(8, 7)); T.push({ tipo: 'escalones', largo: n * huella + 2, n, alto, huella }); };
    // los tajos se tallan con el suelo hasta ~1 m dentro de cada lado (BORDE): el hueco real es ~0,9 m menor por lado
    const BORDE = 0.85;
    const grieta = () => T.push({ tipo: 'grieta', largo: hueco(0) + 2 * BORDE });
    // islotes y piedras se dibujan redondos: para el hueco cuentan como círculos de radio 0,95 · tam/2
    const RP = 0.95;
    const cajas = (n, yDe, tamMin, tamMax, latLim, yFin) => {
      const pl = [];
      let prev = null, y = 0;
      for (let k = 0; k < n; k++) {
        const tam = rng.range(tamMin, tamMax), t2 = tam / 2, rr = t2 * RP;
        const yN = yDe(k, y);
        let lat = (k % 2 ? 1 : -1) * rng.range(0.2, Math.min(latMax, latLim - t2));
        const g = hueco(yN - y);
        let s;
        if (!prev) s = BORDE + g + rr;
        else {
          const cc = prev.tam / 2 * RP + rr + g;
          if (Math.abs(lat - prev.lat) > cc * 0.7) lat = prev.lat + Math.sign(lat - prev.lat) * cc * 0.7;
          s = prev.s + Math.sqrt(cc * cc - (lat - prev.lat) ** 2);
        }
        prev = { s, lat, y: yN, tam };
        pl.push(prev); y = yN;
      }
      return { pl, largo: prev.s + prev.tam / 2 * RP + hueco(yFin - y) + BORDE };
    };
    const abismo = (n, sube) => {
      const yR = L(0.15, 0.45), c = cajas(n, (k, y) => sube1((k + 1) * sube / (n + 0.5) + rng.range(-yR, yR), y), L(5.5, 3.8), L(7, 5), ANCHO, sube);
      T.push({ tipo: 'abismo', largo: c.largo, pl: c.pl, sube }); };
    const lago = n => { const c = cajas(n, () => rng.range(-0.3, L(0.2, 0.6)), L(3.4, 2.3), L(4.4, 3.0), ANCHO - 1.6, 0); T.push({ tipo: 'lago', largo: c.largo, pd: c.pl }); };
    // pilares (círculos): la distancia de centros es r1 + r2 + hueco, con la diferencia lateral dentro
    const circulos = (n, sube, rMin, rMax, yRuido) => {
      const pi = [];
      let prev = null, y = 0;
      for (let k = 0; k < n; k++) {
        const r = rng.range(rMin, rMax);
        const yN = sube1((k + 1) * sube / (n + 0.5) + rng.range(-yRuido, yRuido), y);
        let lat = rng.range(-latMax, latMax) * 0.85;
        const g = hueco(yN - y);
        let s;
        if (!prev) s = BORDE + g + r;
        else {
          const cc = prev.r + r + g;
          if (Math.abs(lat - prev.lat) > cc * 0.7) lat = prev.lat + Math.sign(lat - prev.lat) * cc * 0.7;
          s = prev.s + Math.sqrt(cc * cc - (lat - prev.lat) ** 2);
        }
        prev = { s, r, lat, y: yN };
        pi.push(prev); y = yN;
      }
      return { pi, largo: prev.s + prev.r + hueco(sube - y) + BORDE };
    };
    const pilares = (n, sube) => { const c = circulos(n, sube, L(2.6, 1.7), L(3.1, 2.3), L(0.2, 0.6)); T.push({ tipo: 'pilares', largo: c.largo, pi: c.pi, sube }); };
    const rio = (n, sube) => { const c = circulos(Math.max(2, n), sube, L(2.4, 1.7), L(2.9, 2.2), L(0.15, 0.4)); T.push({ tipo: 'rio', largo: c.largo, pi: c.pi, sube }); };
    // pared con repisas en zigzag: subida de cada repisa ≤ ~2,1 m y hueco lateral entre ellas dentro de la envolvente
    const muro = () => {
      // las repisas de una misma columna quedan una encima de otra: con 2,0–2,1 m por repisa y tablero de 0,4 m hay
      // ≥ 3,6 m libres entre ellas (no se da con la cabeza al saltar a la de al lado)
      const n = Math.round(L(3, 6)), sub = rng.range(2.0, 2.1), alto = (n + 0.5) * sub;
      const repTam = L(3.8, 3.0), gH = Math.min(rng.range(L(0.6, 1.8), L(1.4, 3.0)), alc(sub));
      T.push({ tipo: 'muro', largo: 16, alto, n, repTam, repLat: (gH + repTam) / 2, repGrosor: 0.4 });
    };
    // Tejados (mundo pequeño): la salida está en la calle, junto al pueblo, y para subir a lo alto hay que saltar de
    // tejado en tejado (azoteas planas). Las casas son elementos 'casa' (sólidos exactos en esc.juego.solidos); al final
    // de la calle, un muro de roca con la altura del último tejado más una subida.
    // La primera casa es de verdad (3,6–4,4 m) y se sube por un acceso: rampa, escalera de piedra adosada, escalera de
    // mano o andamio de madera (según la semilla); las demás, cada una 1,7–1,95 m más alta.
    const tejados = () => {
      const n = Math.round(L(3, 5)), sub = rng.range(1.7, L(1.8, 1.95)), H1 = rng.range(3.6, 4.4), casas = [];
      // la entrada cambia con la semilla: rampa, escalera de piedra, escalera de mano, andamio o piezas apiladas que suben
      // como peldaños (cajas y barriles, un carro con toldo, un porche, pacas de paja, el muro de un huerto con escalones,
      // un pozo con tejadillo, un balcón); las apiladas, de frente, por el costado o en la esquina de la casa
      const MEDIOS = ['rampa', 'escalera', 'escalera_mano', 'andamio', 'cajas', 'carro', 'porche', 'pacas', 'huerto', 'pozo', 'balcon'];
      const medio = MEDIOS[rng.int(0, MEDIOS.length - 1)];
      let pila = null, lado = 'frente', signo = rng.next() < 0.5 ? 1 : -1;
      if (MEDIOS.indexOf(medio) >= 4) {
        lado = ['frente', 'costado', 'esquina'][rng.int(0, 2)];
        const n = Math.max(2, Math.ceil(H1 / 1.55) - 1), fin = (k, a, b) => k === n - 1 ? b : k === n - 2 ? a : null;
        const ASPECTO = {
          cajas: k => k % 2 ? 'barril' : 'caja', pacas: () => 'paca', carro: k => fin(k, 'carro', 'toldo') || 'caja', porche: k => fin(k, 'barril', 'tejadillo') || 'caja',
          huerto: k => k === n - 1 ? 'muro' : 'peldano', pozo: k => fin(k, 'brocal', 'tejadillo') || 'caja', balcon: k => k === n - 1 ? 'balcon' : k % 2 ? 'barril' : 'caja'
        }[medio];
        pila = [];
        for (let k = 0; k < n; k++) {
          const asp = ASPECTO(k), ancho = asp === 'carro' || asp === 'toldo' ? rng.range(1.7, 2.1) : asp === 'balcon' || asp === 'tejadillo' || asp === 'muro' ? rng.range(2.2, 2.8) : rng.range(1.3, 1.7);
          pila.push({ alto: Math.round(H1 * (k + 1) / (n + 1) * 100) / 100, ancho: Math.round(ancho * 100) / 100, fondo: Math.round((asp === 'carro' || asp === 'toldo' ? rng.range(1.8, 2.2) : rng.range(1.2, 1.6)) * 100) / 100, aspecto: asp });
        }
      }
      const fondoPila = pila ? pila.reduce((a, q) => a + q.fondo, 0) : 0;
      const largoAcc = pila ? (lado === 'costado' ? 1 : fondoPila + 0.4) : medio === 'rampa' ? H1 * 2.2 : medio === 'escalera' ? H1 * 1.35 : medio === 'andamio' ? 1.6 : 0.5;
      let s = 6 + largoAcc, prev = null;
      for (let k = 0; k < n; k++) {
        const fondo = rng.range(L(6.5, 4.8), L(7.5, 5.8)), ancho = rng.range(5.2, 6.6); // fondo: a lo largo de la ruta
        const lat = k === 0 ? 0 : (k % 2 ? 1 : -1) * rng.range(0, Math.max(0, Math.min(1.5, ANCHO - ancho / 2 - 1.5)));
        s += prev ? prev.fondo / 2 + hueco(sub) + fondo / 2 : fondo / 2;
        prev = { s, lat, fondo, ancho, alto: H1 + k * sub };
        casas.push(prev);
      }
      const sPared = prev.s + prev.fondo / 2 + hueco(sub) + BORDE;
      // de costado, las piezas van de lado (entre la casa y el borde de la calle): si no caben, de frente
      if (pila && lado === 'costado' && pila.reduce((a, q) => a + q.ancho, 0) + casas[0].ancho / 2 + 0.6 > ANCHO - 0.8) lado = 'esquina';
      T.push({ tipo: 'tejados', largo: sPared + 6, casas, sPared, sube: H1 + n * sub, acceso: { medio, lado, signo, pila, alto: H1, largo: largoAcc, s: casas[0].s - casas[0].fondo / 2 - largoAcc / 2 } });
    };
    // ----- Tramos del mundo pequeño (bloque 2): no piden habilidades -----
    // Plataformas móviles de vaivén a lo largo de la ruta, todas con el mismo periodo y en contrafase: cuando una está
    // en su punto más adelantado, la siguiente está en el más atrasado (y ahí el hueco es g)
    const moviles = n => {
      const P = rng.range(L(5.5, 4), L(6.5, 4.6)), amp = rng.range(L(1, 1.8), L(1.6, 2.6)), pl = [];
      let prev = null, y = 0;
      for (let k = 0; k < n; k++) {
        const tam = rng.range(L(5, 4), L(6, 4.6)), rr = tam / 2 * RP, yN = sube1(y + rng.range(-0.2, L(0.4, 0.8)), y), g = hueco(yN - y);
        const sC = prev ? prev.s + prev.tam / 2 * RP + 2 * amp + g + rr : BORDE + g + amp + rr;
        prev = { s: sC, lat: rng.range(-0.5, 0.5), y: yN, tam, fase: k % 2 ? 0.5 : 0 };
        pl.push(prev); y = yN;
      }
      T.push({ tipo: 'moviles', largo: prev.s + prev.tam / 2 * RP + amp + hueco(0) + BORDE, pl, sube: y, periodo: P, amp });
    };
    // Trampolín (o géiser) al pie de un muro de roca que no se sube saltando: lanza hasta impulso m
    const lanzador = (tipo) => {
      const rise = rng.range(L(3.2, 4.4), L(4, 5.6)), I = rise + rng.range(L(1.8, 1.2), L(2.2, 1.5));
      const r = tipo === 'geiser' ? rng.range(L(1.6, 1.1), L(1.9, 1.3)) : rng.range(L(1.5, 1.1), L(1.8, 1.3)), alto = tipo === 'geiser' ? 0 : 0.6;
      const g = Math.min(rng.range(L(0.6, 1.2), L(1.2, 2.2)), SALTO.largo * (1 - SALTO.perdida * (rise - alto) / I) - M);
      const sPared = 8 + 2 * r + g + BORDE;
      const extra = tipo === 'geiser' ? { periodo: Math.round(rng.range(L(4.5, 3.5), L(5.5, 4)) * 10) / 10, activo: Math.round(rng.range(L(2.6, 1.5), L(3, 1.8)) * 10) / 10, fase: Math.round(rng.next() * 100) / 100 } : {};
      T.push({ tipo, largo: sPared + 6, sPared, sube: rise, lanz: Object.assign({ s: sPared - BORDE - g - r, r, alto, impulso: Math.round(I * 10) / 10 }, extra) });
    };
    // Tirolina: un tajo largo que solo se cruza colgado del cable (8–20 % de pendiente); la ruta baja un poco
    const tirolina = () => {
      const D = rng.range(L(20, 28), L(28, 40)), pend = rng.range(0.1, 0.16), alto = 4, colgar = 3, Dc = D + 3;
      T.push({ tipo: 'tirolina', largo: D, baja: pend * Dc - (alto - colgar), alto, colgar });
    };
    // Nado: un remanso entre paredes que se cruza nadando, con orillas a 0,5 m sobre el agua
    const nado = () => T.push({ tipo: 'nado', largo: rng.range(L(14, 22), L(22, 34)) });
    const ctrl = () => llano(12, { control: true });
    // Paso estrecho (mundo pequeño): 7–10 m con 2,6–3,2 m de suelo y nada que pisar a los lados: «puente» de roca sobre el
    // vacío, «pasillo» entre dos paredes o «cornisa» (pared a un lado y vacío al otro). Ahí van los peligros que no se
    // rodean (pinchos, llamaradas, péndulos y lo que rueda; este, en un paso que sube)
    const paso = (variante, sube) => T.push({ tipo: 'paso', largo: rng.range(7, 10), variante, anchoPaso: Math.round(rng.range(3.0, 3.6) * 100) / 100, sube: sube || 0, lado: rng.next() < 0.5 ? 1 : -1 });
    // ----- Tramos que piden habilidad (bloque 3) -----
    const grietaLarga = () => { const g = Math.min(rng.range(L(5.4, 5.9), L(5.9, 6.4)), HABILIDADES.salto_largo.largo - 1.6); T.push({ tipo: 'grieta', largo: g + 2 * BORDE, requiere: 'salto_largo' }); };
    const grietaDoble = () => {
      const rise = rng.range(1, 1.8), Hd = HABILIDADES.doble_salto;
      const g = Math.min(rng.range(L(5.6, 6.2), L(6.2, 6.8)), Hd.largo * (1 - SALTO.perdida * rise / Hd.alto) - M);
      T.push({ tipo: 'grieta', largo: g + 2 * BORDE, sube: rise, requiere: 'doble_salto' });
    };
    // chimenea: un tajo vertical de ~3,75 m entre dos paredes de roca, de 8–16 m, que solo se sube rebotando
    const chimenea = () => { const Lc = rng.range(4, 6); T.push({ tipo: 'chimenea', largo: Lc + 4, Lc, w: rng.range(4.05, 4.15), sube: rng.range(L(8, 11), L(11, 16)), requiere: 'salto_pared' }); };
    // tobogán: canaleta de 25–32° y 30–60 m de bajada con suelo que resbala (la ruta baja)
    const tobogan = () => { const largo = rng.range(L(30, 40), L(40, 60)), ang = rng.range(25, 32) * Math.PI / 180; T.push({ tipo: 'tobogan', largo, baja: largo * Math.tan(ang), angulo: ang, requiere: 'deslizar' }); };
    // escalón de 3–3,9 m: con el doble salto
    const escalonAlto = () => T.push({ tipo: 'escalon_alto', largo: 10, sPared: 4, sube: rng.range(3, L(3.4, 3.9)), requiere: 'doble_salto' });
    // planeo: desde lo alto de un cortado de 6–12 m, un tajo de 10–22 m (la ruta baja)
    const planeo = () => {
      const hD = rng.range(L(6, 8), L(8, 12)), Hp = HABILIDADES.planeador;
      const D = Math.min(rng.range(L(10, 14), L(14, 22)), Hp.base + Hp.porMetro * hD - M - 1);
      T.push({ tipo: 'planeo', largo: D + 2 * BORDE, baja: hD, requiere: 'planeador' });
    };
    const deHabilidad = {
      salto_largo: [() => { llano(10); grietaLarga(); ctrl(); }],
      salto_pared: [() => { chimenea(); ctrl(); }],
      // (antes del tobogán y del planeo, una rampa que sube lo que luego se baja: la ruta no vuelve a ras del valle, donde
      // los tajos se podrían rodear)
      deslizar: [() => { tobogan(); const tb = T.pop(); rampa(Math.max(30, tb.baja / 0.45), tb.baja); T.push(tb); llano(14, { control: true }); }],
      doble_salto: [() => { escalonAlto(); ctrl(); }, () => { llano(8); grietaDoble(); ctrl(); }],
      planeador: [() => { planeo(); const pl = T.pop(); rampa(Math.max(30, pl.baja / 0.3), pl.baja); T.push(pl); ctrl(); }]
    };
    const delMundo = {
      trampolin: () => { lanzador('trampolin'); ctrl(); },
      moviles: () => { rampa(20, L(2, 4)); moviles(Math.round(L(2, 4))); ctrl(); },
      caen: () => { abismo(Math.round(L(3, 5)), L(1, 2.5)); T[T.length - 1].cae = Math.round(L(1.5, 0.7) * 10) / 10; ctrl(); },
      nado: () => { nado(); ctrl(); },
      tirolina: () => { rampa(26, L(5, 8)); tirolina(); ctrl(); },
      geiser: () => { lanzador('geiser'); ctrl(); }
    };
    // lo que estrena cada mundo (y lo que repite de los anteriores)
    const ORDEN = { templado: 0, tropical: 0, otono: 1, desierto: 2, nevado: 3, volcanico: 4 };
    const ESTRENA = [['trampolin', 'moviles'], ['caen', 'nado'], ['tirolina', 'nado'], ['trampolin', 'tirolina'], ['geiser', 'moviles']];
    // Recorrido
    const R = Math.round, dBase = d;
    if (mundo) {
      // mundo pequeño: tras los tejados, un primer bloque fácil (más suave que el resto) elegido por la semilla
      llano(18, { inicio: true }); tejados(); llano(12, { control: true });
      d = dBase * 0.6;
      const corto = () => llano(rng.range(7, 10));
      const comienzos = [
        () => { escalones(d < 0.35 ? 2 : 3); corto(); grieta(); },
        () => { grieta(); corto(); escalones(2); },
        () => { rampa(rng.range(20, 28), L(2, 4)); corto(); pilares(R(rng.range(2, 3.4)), L(0.5, 1.5)); },
        () => { abismo(R(rng.range(2, 3.4)), L(0.5, 1.5)); corto(); escalones(2); },
        () => { rio(2, 0.5); corto(); escalones(2); },
        () => { escalones(2); corto(); rampa(rng.range(18, 24), L(2, 3)); corto(); grieta(); },
        () => { rampa(16, 2); moviles(2); },
        () => { grieta(); corto(); rampa(rng.range(20, 26), L(2, 4)); corto(); abismo(2, 1); },
        () => { lago(3); corto(); rampa(rng.range(16, 22), L(1.5, 3)); }
      ];
      comienzos[rng.int(0, comienzos.length - 1)]();
      llano(12, { control: true });
    } else {
      llano(26, { inicio: true });
      escalones(d < 0.35 ? 2 : 3); llano(10); grieta(); llano(12, { control: true });
    }
    const bloques = [
      () => { rampa(38, L(4, 8)); abismo(R(L(3, 5)), L(1.5, 3)); llano(14, { control: true }); },
      () => { pilares(R(L(3, 6)), L(1, 3)); escalones(R(L(2, 3))); llano(10, { control: true }); },
      () => { muro(); llano(14, { control: true }); },
      () => { if (rng.next() < 0.5) grieta(); else rio(3, 1); rampa(32, L(5, 9)); llano(8); grieta(); llano(12, { control: true }); }
    ];
    const agua = [() => { rio(R(L(3, 6)), L(1, 2)); llano(12, { control: true }); }, () => { lago(R(L(3, 6))); escalones(2); llano(12, { control: true }); }];
    // número de bloques: 1 (solo un bloque de agua) con d = 0 … 6 (todos) con d = 1
    const nB = 1 + R(d * 5);
    let elegidos;
    if (mundo) {
      // mundo pequeño: lo que estrena el mundo, algo de lo de antes y de los bloques de siempre (según la dificultad) y agua
      const w = ORDEN[bioma] != null ? ORDEN[bioma] : 0, nuevos = ESTRENA[w].map(k => delMundo[k]);
      const repes = [...new Set(ESTRENA.slice(0, w).flat())].filter(k => !ESTRENA[w].includes(k)).map(k => delMundo[k]);
      const otros = repes.concat(bloques, [
        () => { escalones(R(L(2, 3))); llano(8); pilares(R(L(3, 5)), L(1, 2.5)); llano(12, { control: true }); },
        () => { grieta(); llano(8); abismo(R(L(2, 4)), L(0.5, 2)); llano(12, { control: true }); }
      ]);
      const nOtros = Math.max(0, nB - 2);
      while (otros.length > nOtros) otros.splice(rng.int(0, otros.length - 1), 1);
      const aguaM = bioma === 'volcanico' ? agua : agua; // (la lava es «agua» que no se nada)
      elegidos = nuevos.concat(otros, nB >= 3 ? aguaM : [aguaM[rng.int(0, 1)]]);
      // habilidades: la más nueva del mundo, siempre (todos sus tramos); de las de antes, alguna según la dificultad
      const hs = ORDEN_HABILIDADES.filter(h => (habs || []).includes(h));
      if (hs.length) {
        elegidos.push(...deHabilidad[hs[hs.length - 1]]);
        for (const h of hs.slice(0, -1)) if (rng.next() < 0.35 + d * 0.5) { const op = deHabilidad[h]; elegidos.push(op[rng.int(0, op.length - 1)]); }
      }
    } else if (nB === 1) elegidos = [agua[rng.int(0, 1)]];
    else {
      const otros = bloques.slice();
      while (otros.length > nB - 2) otros.splice(rng.int(0, otros.length - 1), 1);
      elegidos = otros.concat(agua);
    }
    if (mundo) {
      // pasos estrechos para los peligros que no se rodean (tantos como ~60 % de los peligros del nivel, hasta 4)
      const clasesP = (Array.isArray(peligros) ? peligros : clasesPeligroMundo(bioma)).filter(c => c !== 'patrulla' && CLASES_PELIGRO.includes(c));
      const cuantos = dBase < 0.15 ? 0 : Math.round(1 + (dBase - 0.15) / 0.85 * 8);
      const nPasos = clasesP.length && cuantos ? Math.min(4, Math.max(1, Math.round(cuantos * 0.6))) : 0;
      for (let k = 0; k < nPasos; k++) {
        const conRodante = clasesP.includes('rodante') && (k === 0 ? clasesP[clasesP.length - 1] === 'rodante' : clasesP.length === 1 || rng.next() < 0.3);
        const variante = ['puente', 'pasillo', 'cornisa'][rng.int(0, 2)];
        elegidos.push(() => { llano(6); paso(variante, conRodante ? L(2, 3.5) : 0); llano(6); });
      }
    }
    for (let k = elegidos.length - 1; k > 0; k--) { const j = rng.int(0, k); [elegidos[k], elegidos[j]] = [elegidos[j], elegidos[k]]; }
    if (!mundo) {
      elegidos.forEach(b => b());
      abismo(R(L(3, 5)), L(2, 5)); escalones(R(L(2, 4))); rampa(20, L(2, 4));
      llano(34, { cumbre: true });
      return T;
    }
    // mundo pequeño: la dificultad crece a lo largo de la ruta (del 75 % al 100 % de la del nivel) y acaba en un gran
    // final elegido por la semilla entre los que permiten las habilidades del mundo
    elegidos.forEach((b, k) => { d = dBase * (0.75 + 0.25 * k / Math.max(1, elegidos.length - 1)); b(); });
    d = dBase;
    const corto = () => llano(rng.range(6, 9));
    const tiene = h => (habs || []).includes(h);
    const finales = [
      () => { if (rng.next() < 0.5) { rampa(rng.range(16, 24), L(2, 4)); corto(); } abismo(R(L(3, 5)), L(2, 5)); corto(); escalones(R(L(2, 4))); },
      () => { rampa(rng.range(18, 28), L(2, 4)); corto(); escalones(2); corto(); muro(); },
      () => { escalones(2); corto(); pilares(R(L(4, 7)), L(3, 6)); },
      () => { rampa(rng.range(16, 24), L(2, 4)); corto(); moviles(R(L(3, 5))); corto(); escalones(2); },
      () => { for (let k = 0, n = R(rng.range(3, 4.4)); k < n; k++) { if (k) llano(rng.range(5, 7)); escalones(R(L(2, 3))); } },
      () => { lanzador(bioma === 'volcanico' || bioma === 'desierto' ? 'geiser' : 'trampolin'); corto(); escalones(R(L(2, 3))); },
      () => { rampa(26, L(5, 8)); tirolina(); corto(); escalones(R(L(2, 4))); },
      () => { grieta(); corto(); rampa(rng.range(20, 30), L(3, 6)); corto(); abismo(R(L(2, 4)), L(1, 3)); }
    ];
    if (tiene('salto_pared')) finales.push(() => { escalones(2); corto(); chimenea(); });
    if (tiene('planeador')) finales.push(() => { planeo(); const pl = T.pop(); rampa(Math.max(30, pl.baja / 0.3), pl.baja); T.push(pl); corto(); escalones(R(L(2, 3))); });
    if (tiene('doble_salto')) finales.push(() => { rampa(rng.range(18, 24), L(2, 4)); corto(); escalonAlto(); corto(); escalones(2); });
    if (tiene('salto_largo')) finales.push(() => { escalones(2); corto(); grietaLarga(); corto(); rampa(rng.range(16, 22), L(2, 4)); });
    const fin = rng.int(0, finales.length - 1);
    finales[fin]();
    // la cumbre: meseta ancha, pico estrecho o mirador sobre el valle
    const forma = ['meseta', 'pico', 'mirador'][rng.int(0, 2)];
    const cumbre = { meseta: [rng.range(32, 40), ANCHO + 5], pico: [rng.range(16, 20), ANCHO + 1], mirador: [rng.range(24, 30), ANCHO + 3] }[forma];
    T.push({ tipo: 'llano', largo: cumbre[0], cumbre: true, forma, anchoCumbre: cumbre[1], final: fin });
    return T;
  }

  function nivelPlataformas(esc, rng, opts) {
    opts = opts || {};
    const t = esc.terreno, Tm = t.tam, r = t.res, p = paso(esc);
    // dificultad: null = el nivel de siempre (tramosPlataformas, sin tocar nada); 0–1 = tramos graduados
    // mundo: el «mundo pequeño» (ruta en lazo alrededor de una montaña, salida junto al pueblo, tejados y gemas);
    // pide dificultad (sin ella, 0,5)
    const mundo = !!opts.mundo;
    const dif = opts.dificultad == null || isNaN(+opts.dificultad) ? (mundo ? 0.5 : null) : clamp(+opts.dificultad, 0, 1);
    const pal = paletaPlataformas(t.bioma);
    // habilidades (solo en el mundo pequeño): las que se pidan o, si no, las del mundo del bioma
    const habs = mundo ? (Array.isArray(opts.habilidades) ? opts.habilidades.slice() : (HABILIDADES_MUNDO[t.bioma] || HABILIDADES_MUNDO.templado).slice()) : [];
    const ANCHO = opts.ancho || (dif == null ? 9 : lerp(11, 6.5, dif)); // media anchura de la parte transitable
    const tramos = dif == null ? tramosPlataformas(rng) : tramosGraduados(rng, dif, ANCHO, mundo, t.bioma, habs, opts.peligros);
    let total = 0;
    for (const tr of tramos) { tr.s0 = total; total += tr.largo; tr.s1 = total; }
    // 1. Eje de la ruta: serpentea de una esquina a la contraria sin salirse del terreno
    const lim = Tm * 0.42, eje = [];
    const trazar = () => {
      eje.length = 0;
      let x = -Tm * 0.34, z = -Tm * 0.3, a = Math.atan2(Tm * 0.6, Tm * 0.68) + rng.range(-0.2, 0.2);
      const fase = rng.range(0, 6.28), amp = rng.range(0.35, 0.6);
      for (let s = 0; s <= total; s += 1) {
        const rumbo = a + Math.sin(s / 70 + fase) * amp;
        let dx = Math.cos(rumbo), dz = Math.sin(rumbo);
        // cerca del borde, gira hacia dentro
        if (Math.abs(x) > lim * 0.9 || Math.abs(z) > lim * 0.9) { const l = Math.hypot(x, z) || 1; dx = dx * 0.6 - x / l * 0.4; dz = dz * 0.6 - z / l * 0.4; const n = Math.hypot(dx, dz); dx /= n; dz /= n; a = Math.atan2(dz, dx) - Math.sin(s / 70 + fase) * amp; }
        eje.push({ s, x, z, tx: dx, tz: dz });
        x += dx; z += dz;
      }
    };
    // ¿el eje se sale o pasa cerca de sí mismo? (la misma regla que comprobarNivelPlataformas, con 10 m de margen)
    const ejeMalo = () => eje.some(q => Math.abs(q.x) > Tm / 2 - 2 || Math.abs(q.z) > Tm / 2 - 2)
      || eje.some((q, i) => i % 4 === 0 && eje.some((q2, j) => j >= i + 60 && j % 4 === 0 && Math.hypot(q.x - q2.x, q.z - q2.z) < 50));
    // Mundo pequeño: espiral alrededor de un centro desplazado a una esquina (en la contraria queda sitio para el pueblo,
    // junto a la salida). El radio baja de ~165 m a ~100 m: siempre se ve el valle, la montaña del centro y el pueblo.
    let centro = null, radioFinal = 0;
    const trazarEspiral = anillo => {
      eje.length = 0;
      const sg = rng.next() < 0.5 ? 1 : -1, th0 = Math.PI / 4 + rng.range(-0.25, 0.25);
      centro = { x: -Tm * 0.085 + rng.range(-8, 8), z: -Tm * 0.085 + rng.range(-8, 8) };
      const r0 = rng.range(155, 172), r1 = anillo ? r0 - rng.range(18, 30) : rng.range(95, 112);
      radioFinal = r1;
      let th = th0;
      for (let s = 0; s <= total; s += 1) {
        const rr = r0 - (r0 - r1) * s / total, dr = -(r0 - r1) / total;
        const cx = Math.cos(th), sz = Math.sin(th);
        let dx = dr * cx - sg * sz, dz = dr * sz + sg * cx; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
        eje.push({ s, x: centro.x + rr * cx, z: centro.z + rr * sz, tx: dx, tz: dz });
        th += sg / rr;
      }
    };
    // Mundo pequeño: la forma del nivel, por semilla (siempre la misma para cada semilla aunque el nivel se rehaga), o la de
    // opts.forma: espiral alrededor de una montaña; anillo alrededor de un lago; valle de punta a punta; zigzag por una
    // ladera con lazos; cresta en arco largo; terrazas (espiral cuadrada alrededor de una meseta)
    const forma = !mundo ? null : FORMAS_NIVEL.includes(opts.forma) ? opts.forma
      : FORMAS_NIVEL[crearAzar(((t.gen && t.gen.semilla) || 1) * 7919 + 13).int(0, FORMAS_NIVEL.length - 1)];
    const empuja = (x, z, a) => { eje.push({ s: eje.length, x, z, tx: Math.cos(a), tz: Math.sin(a) }); };
    // valle: de una esquina hacia la contraria, serpenteando (como el nivel de siempre, con la salida más adentro)
    const trazarValle = () => {
      centro = null;
      const piezas = []; let sg = rng.next() < 0.5 ? 1 : -1;
      for (let k = 0; k < 20; k++) { piezas.push([rng.range(12, 35), sg * rng.range(1.2, 1.7), rng.range(60, 85)]); sg = -sg; }
      // (la primera curva, a medias: el rumbo medio queda en la diagonal)
      piezas[0][1] /= 2;
      porPiezas(0, 0, rng.next() * Math.PI * 2, piezas, 0.05);
      centrar();
    };
    // tramos rectos y giros en curva (a: rumbo; cada pieza: [largo recto, giro en rad, radio del giro]); el resto, recto
    const porPiezas = (x, z, a, piezas, ondula) => {
      eje.length = 0;
      const fase = rng.range(0, 6.28);
      let k = 0, resto = piezas.length ? piezas[0][0] : Infinity, enGiro = false, giroResto = 0;
      for (let s = 0; s <= total; s += 1) {
        const ond = ondula ? Math.sin(s / 23 + fase) * ondula : 0;
        empuja(x, z, a + ond);
        if (k < piezas.length && !enGiro && resto <= 0) { enGiro = true; giroResto = Math.abs(piezas[k][1]) * piezas[k][2]; }
        if (enGiro) { a += Math.sign(piezas[k][1]) / piezas[k][2]; giroResto -= 1; if (giroResto <= 0) { enGiro = false; k++; resto = k < piezas.length ? piezas[k][0] : Infinity; } }
        else resto -= 1;
        x += Math.cos(a + ond); z += Math.sin(a + ond);
      }
      eje.forEach((q, i) => { const b = eje[Math.min(eje.length - 1, i + 1)], c = eje[Math.max(0, i - 1)], l = Math.hypot(b.x - c.x, b.z - c.z) || 1; q.tx = (b.x - c.x) / l; q.tz = (b.z - c.z) / l; });
    };
    // lleva la forma al centro del mapa (con un poco de juego): así cabe aunque sea larga
    const centrar = () => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of eje) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
      // que toda la ruta quepa y, dentro de eso, que la salida quede a ≥ 150 m del borde (detrás va el pueblo)
      const mover = (a0, a1, sa) => {
        const lo = -(Tm / 2 - 30) - a0, hi = (Tm / 2 - 30) - a1, slo = -(Tm / 2 - 150) - sa, shi = (Tm / 2 - 150) - sa;
        if (lo > hi) return -(a0 + a1) / 2;
        const l = Math.max(lo, slo), h = Math.min(hi, shi);
        return l <= h ? rng.range(l, h) : (slo > hi ? hi : lo);
      };
      const dx = mover(x0, x1, eje[0].x), dz = mover(z0, z1, eje[0].z);
      for (const q of eje) { q.x += dx; q.z += dz; }
      if (centro) { centro.x += dx; centro.z += dz; }
    };
    // zigzag: tramos largos de lado a lado de una ladera, separados ~68 m, unidos por lazos de 180°
    const trazarZigzag = () => {
      centro = null;
      const R = 34, n = Math.max(2, Math.ceil(total / (300 + Math.PI * R))), Lg = Math.max(110, total / n - Math.PI * R);
      const au = rng.next() * Math.PI * 2, ux = Math.cos(au), uz = Math.sin(au), sg = rng.next() < 0.5 ? 1 : -1, vx = -uz * sg, vz = ux * sg;
      const piezas = []; for (let k = 0; k < n; k++) piezas.push([Lg, (k % 2 ? -1 : 1) * sg * Math.PI, R]);
      const ancho = Lg, fondo = (n - 1) * 2 * R;
      porPiezas(-ux * ancho / 2 - vx * fondo / 2, -uz * ancho / 2 - vz * fondo / 2, au, piezas, 0.12);
      centrar();
    };
    // cresta: un arco largo (radio 200–300 m) que cambia de sentido una vez
    const trazarCresta = () => {
      centro = null;
      const a0 = rng.next() * Math.PI * 2, sg = rng.next() < 0.5 ? 1 : -1, R1 = rng.range(150, 220), R2 = rng.range(150, 220);
      const r1 = rng.range(10, 30), g = Math.min(2.2, (total * 0.48 - r1) / R1);
      porPiezas(0, 0, a0, [[r1, sg * g, R1], [rng.range(5, 20), -sg * Math.min(2.4, (total * 0.5) / R2), R2]], 0.06);
      centrar();
    };
    // terrazas: espiral cuadrada (tramos rectos y esquinas de 90°) hacia una meseta en el centro
    const trazarTerrazas = () => {
      const sg = rng.next() < 0.5 ? 1 : -1, L1 = rng.range(250, 300), paso = 64, Rc = 20, piezas = [];
      let L = L1;
      for (let k = 0; k < 9 && L > 70; k++) { piezas.push([L - 2 * Rc, sg * Math.PI / 2, Rc]); if (k % 2 === 1) L -= paso; }
      const a0 = rng.next() * Math.PI * 2;
      // el centro del cuadrado de fuera, cerca del centro del mapa
      const cx = rng.range(-25, 25), cz = rng.range(-25, 25), ux = Math.cos(a0), uz = Math.sin(a0), vx = -uz * sg, vz = ux * sg;
      centro = { x: cx, z: cz };
      porPiezas(cx - ux * L1 / 2 - vx * L1 / 2, cz - uz * L1 / 2 - vz * L1 / 2, a0, piezas, 0.02);
    };
    const TRAZOS = { espiral: trazarEspiral, lago: () => { trazarEspiral(true); }, valle: trazarValle, zigzag: trazarZigzag, cresta: trazarCresta, terrazas: trazarTerrazas };
    const trazo = mundo ? TRAZOS[forma] : trazar;
    trazo();
    // en los niveles graduados se vuelve a trazar aquí (es barato) en lugar de rehacer el nivel entero
    // (en el mundo pequeño, además, la salida a ≥ 140 m de los bordes: detrás va el pueblo)
    const salidaMala = () => mundo && (Math.abs(eje[0].x) > Tm / 2 - 140 || Math.abs(eje[0].z) > Tm / 2 - 140);
    if (dif != null) for (let k = 0; k < 60 && (ejeMalo() || salidaMala()); k++) trazo();
    // la montaña grande (y en el anillo, el lago del centro): en la espiral, en su centro; en las demás formas, el sitio más
    // apartado de la ruta cerca de su final (en las terrazas, el centro de la espiral cuadrada: una meseta)
    let lagoCentro = null;
    if (mundo) {
      const dMin = (x, z) => { let m = Infinity; for (let i = 0; i < eje.length; i += 3) m = Math.min(m, Math.hypot(eje[i].x - x, eje[i].z - z)); return m; };
      if (forma === 'lago') { lagoCentro = { x: centro.x, z: centro.z, radio: Math.max(35, Math.round(dMin(centro.x, centro.z) - ANCHO - 48)) }; centro = null; }
      if (forma !== 'espiral' && forma !== 'terrazas') {
        const fin = eje[eje.length - 1];
        let mejor = null;
        for (let x = -Tm / 2 + 70; x <= Tm / 2 - 70; x += 16) for (let z = -Tm / 2 + 70; z <= Tm / 2 - 70; z += 16) {
          if (lagoCentro && Math.hypot(x - lagoCentro.x, z - lagoCentro.z) < lagoCentro.radio + 60) continue;
          const dm = dMin(x, z); if (dm < ANCHO + 60) continue;
          const v = Math.min(dm, 140) - Math.hypot(x - fin.x, z - fin.z) * 0.35;
          if (!mejor || v > mejor.v) mejor = { x, z, v, dm };
        }
        centro = mejor ? { x: mejor.x, z: mejor.z } : { x: fin.x + fin.tx * 90, z: fin.z + fin.tz * 90 };
      }
      radioFinal = Math.min(mundo && forma === 'espiral' ? radioFinal : Infinity, dMin(centro.x, centro.z));
    }
    const en = s => eje[Math.max(0, Math.min(eje.length - 1, Math.round(s)))];
    // posición en el mundo de (s, lat). El nivel de siempre redondea s al metro; el graduado interpola (los huecos
    // que se piden son los que salen)
    const aMundo = dif == null ? (s, lat) => { const q = en(s); return { x: q.x - q.tz * lat, z: q.z + q.tx * lat }; }
      : (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    // 2. Alturas del recorrido (absolutas): empieza un poco por encima del valle
    const base = t.alturas.slice();
    const baseEn = (xx, zz) => alturaEn(esc, xx, zz);
    // la salida, ya en lo alto de una meseta: cortados a los lados desde el principio (en el mundo pequeño, a ras de suelo,
    // en la calle junto al pueblo: los tejados la suben)
    let H = baseEn(eje[0].x, eje[0].z) + (mundo ? 0.3 : 12);
    for (const tr of tramos) {
      tr.h0 = H;
      if (tr.tipo === 'rampa' || tr.tipo === 'paso') H += tr.sube;
      else if (tr.tipo === 'escalones') H += tr.n * tr.alto;
      else if (tr.tipo === 'abismo' || tr.tipo === 'pilares' || tr.tipo === 'rio') H += tr.sube;
      else if (tr.tipo === 'muro') H += tr.alto;
      else if (tr.tipo === 'tejados' || tr.tipo === 'moviles' || tr.tipo === 'trampolin' || tr.tipo === 'geiser') H += tr.sube;
      else if (tr.tipo === 'tirolina' || tr.tipo === 'tobogan' || tr.tipo === 'planeo') H -= tr.baja;
      else if (tr.tipo === 'chimenea' || tr.tipo === 'escalon_alto' || (tr.tipo === 'grieta' && tr.sube)) H += tr.sube;
      tr.h1 = H;
    }
    const Nv = crearRuido(rng.int(1, 99999));
    const busca = s => { let lo = 0, hi = tramos.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tramos[m].s0 <= s) lo = m; else hi = m - 1; } return tramos[lo]; };
    // perfil(s, lat) → { h, hueco, ancho }
    const perfil = (s, lat) => {
      const tr = busca(Math.max(0, Math.min(total - 0.001, s))), u = s - tr.s0;
      switch (tr.tipo) {
        case 'rampa': return { h: tr.h0 + tr.sube * suave(u / tr.largo) };
        case 'paso': { // suelo estrecho; a los lados, vacío (como un pilar en un tajo) o pared de 5 m
          const h = tr.h0 + tr.sube * Math.min(1, Math.max(0, u / tr.largo));
          // (el suelo se talla 1,6 m más ancho por cada lado: al interpolar la rejilla, girada respecto de la ruta, el borde se
          // suaviza hasta 1,8 m; así lo de anchoPaso queda llano)
          if (Math.abs(lat) < tr.anchoPaso / 2 + BORDE_PASO) return tr.variante === 'puente' ? { h, pilar: true } : { h };
          const pared = tr.variante === 'pasillo' || (tr.variante === 'cornisa' && Math.sign(lat) === tr.lado);
          return pared ? { h: h + 5, pared: true } : { h, hueco: true };
        }
        case 'escalones': { const k = Math.min(tr.n, Math.max(0, Math.floor((u - 1) / tr.huella) + 1)); return { h: tr.h0 + k * tr.alto }; }
        // en los bordes del tajo el suelo llega hasta el último punto de la rejilla (si no, al interpolar entre
        // puntos el hueco saldría una celda más ancho por cada lado)
        case 'trampolin': case 'geiser': case 'escalon_alto': return { h: u > tr.sPared - p * 0.8 ? tr.h1 : tr.h0 };
        case 'chimenea': // el fondo entre las dos paredes, a h0; las paredes y lo de arriba, a h1
          return u < tr.Lc && Math.abs(lat) < tr.w / 2 ? { h: tr.h0 } : u < tr.Lc ? { h: tr.h1, pared: true } : { h: tr.h1 };
        case 'tobogan': // canaleta: bajada recta y bordes algo más altos
          return { h: tr.h0 - tr.baja * Math.min(1, Math.max(0, u / tr.largo)) + (Math.abs(lat) > ANCHO * 0.6 ? 1 : 0) };
        case 'nado': {
          // remanso: agua entre dos paredes altas; orillas a 0,5 m sobre el agua
          if (u < p * 0.8 || u > tr.largo - p * 0.8) return { h: u < tr.largo / 2 ? tr.h0 : tr.h1 };
          return Math.abs(lat) < ANCHO - 1 ? { h: tr.h0 - 3.5, charca: true } : { h: tr.h0 + 5, pared: true };
        }
        case 'grieta': case 'abismo': case 'moviles': case 'tirolina': case 'planeo': return u < p * 0.8 ? { h: tr.h0 } : u > tr.largo - p * 0.8 ? { h: tr.h1 } : { h: tr.h0, hueco: true };
        case 'muro': return { h: u < tr.largo - 2 + Nv.ruido(lat / 6, tr.s0) * 0.8 ? tr.h0 : tr.h1 };
        case 'tejados': return { h: u > tr.sPared - p * 0.8 ? tr.h1 : tr.h0 }; // calle y, al fondo, el muro de roca
        case 'lago': {
          // poza: fondo bajo el agua entre dos paredes altas que no se pueden saltar
          if (u < p * 0.8 || u > tr.largo - p * 0.8) return { h: u < tr.largo / 2 ? tr.h0 : tr.h1 };
          const dl = Math.abs(lat);
          if (dl < ANCHO - 1) return { h: tr.h0 - 4.5, charca: true };
          return { h: tr.h0 + 5, pared: true };
        }
        case 'rio':
        case 'pilares': {
          for (const pi of tr.pi) if (Math.hypot(u - pi.s, lat - pi.lat) < pi.r + p * 0.4) return { h: tr.h0 + pi.y, pilar: true };
          return u < p * 0.8 ? { h: tr.h0 } : u > tr.largo - p * 0.8 ? { h: tr.h1 } : { h: tr.h0, hueco: true };
        }
        default: return { h: tr.h0, ancho: tr.cumbre ? (tr.anchoCumbre || ANCHO + 5) : undefined };
      }
    };
    // altura de la ruta suavizada (para la forma del macizo: sin escalones ni huecos)
    const hSuave = new Float32Array(eje.length);
    { const crudo = eje.map(q => perfil(q.s, 0).h); for (let i = 0; i < eje.length; i++) { let a2 = 0, n2 = 0; for (let d = -18; d <= 18; d++) { const v = crudo[Math.max(0, Math.min(eje.length - 1, i + d))]; a2 += v; n2++; } hSuave[i] = a2 / n2; } }
    // 3. Tallar el terreno: cada punto toma el perfil del punto del eje más cercano
    // para cada punto de la rejilla, el punto del eje más cercano (se recorre cada punto del eje y su entorno)
    const ALC = 175, mejorD = new Float32Array(r * r).fill(Infinity), mejorI = new Int32Array(r * r).fill(-1);
    // Macizo: la ruta va por el borde de una montaña que baja al valle. Es la envolvente (el máximo) de unos conos suaves
    // bajo cada punto de la ruta: continuo aunque la ruta serpentee. Bajo la ruta queda un cortado de 10–22 m (no se
    // sube andando desde abajo) y luego una ladera tendida (≤ ~25°) que se funde con el valle.
    const macizo = base.slice();
    // (en los niveles graduados, 4 m más: los tajos de cadenas largas tampoco se rodean por el macizo)
    const corteEn = dif == null ? qi => 10 + (Nv.ruido(eje[qi].s / 40, 11) * 0.5 + 0.5) * 12 : qi => (forma === 'cresta' ? 24 : 14) + (Nv.ruido(eje[qi].s / 40, 11) * 0.5 + 0.5) * 12;
    const rad = Math.ceil(ALC / p), m0 = Tm / 2;
    eje.forEach((q, qi) => {
      const ci = Math.round((q.x + m0) / p), cj = Math.round((q.z + m0) / p);
      const cono = qi % 2 === 0, hq = hSuave[qi] - corteEn(qi), bq = alturaEn(esc, q.x, q.z);
      const alc = Math.max(60, (hq - bq) * 2.3) + (Nv.ruido(q.s / 60, 21) * 0.5 + 0.5) * 30;
      for (let j = Math.max(0, cj - rad); j <= Math.min(r - 1, cj + rad); j++) for (let i = Math.max(0, ci - rad); i <= Math.min(r - 1, ci + rad); i++) {
        const k = j * r + i, d = (-m0 + i * p - q.x) ** 2 + (-m0 + j * p - q.z) ** 2;
        if (d < mejorD[k]) { mejorD[k] = d; mejorI[k] = qi; }
        if (cono && hq > base[k]) { const v = lerp(hq, base[k], suaveEntre(0, alc, Math.sqrt(d) - ANCHO - 6)); if (v > macizo[k]) macizo[k] = v; }
      }
    });
    // Mundo pequeño: entre dos vueltas de la espiral, la ladera de la vuelta de dentro (más alta) no debe asomar por encima
    // de la de fuera (sería un atajo cuesta arriba): cada punto, como mucho a la altura bajo su punto de la ruta más cercano
    if (mundo) for (let k = 0; k < r * r; k++) {
      const qi = mejorI[k];
      if (qi < 0 || mejorD[k] > (ANCHO + 60) * (ANCHO + 60)) continue;
      macizo[k] = Math.min(macizo[k], Math.max(base[k], hSuave[qi] - corteEn(qi)));
    }
    const sendero = new Set();
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const wx = -Tm / 2 + i * p, wz = -Tm / 2 + j * p;
      const best = mejorI[j * r + i] >= 0 ? eje[mejorI[j * r + i]] : null, bd = mejorD[j * r + i];
      if (!best || bd > ALC * ALC) continue;
      const k = j * r + i, b = base[k];
      // posición a lo largo (s) y de lado (lat), proyectando sobre la tangente del punto más cercano
      const s = best.s + ((wx - best.x) * best.tx + (wz - best.z) * best.tz);
      const lat = -(wx - best.x) * best.tz + (wz - best.z) * best.tx;
      // más allá de los extremos de la ruta, la distancia cuenta como si fuera de lado (el macizo la rodea igual)
      const fuera = Math.max(0, -s, s - total), dl = Math.hypot(lat, fuera);
      const pf = perfil(Math.max(0, Math.min(total - 0.01, s)), lat), ancho = (pf.ancho || ANCHO) + Nv.ruido(s / 25, lat / 40 + 3) * 1.5;
      const mz = macizo[k], caida = Math.max(0, pf.h - mz), margen = 2.5 + caida * (0.22 + (Nv.ruido(s / 18, lat) * 0.5 + 0.5) * 0.25);
      if (pf.hueco || pf.pilar) {
        if (pf.pilar) { t.alturas[k] = pf.h; continue; }
        // tajo: un barranco que corta el macizo de lado a lado, con el fondo bien por debajo de la ruta
        const fondo = Math.min(b, pf.h - 14) - 4;
        const lado = ancho + margen + 10;
        t.alturas[k] = dl < lado ? lerp(fondo, mz, suaveEntre(lado - 8, lado, dl)) : mz;
        if (dl < lado - 6 && busca(Math.max(0, Math.min(total - 0.01, s))).tipo === 'rio') t.materiales[k] = pal.lecho; // lecho del río: grava (o el del bioma), sin hierba
        continue;
      }
      const anchoEf = pf.pared || pf.charca ? ANCHO + 2.5 : ancho; // las paredes de la poza, enteras hasta el borde
      const w = suaveEntre(anchoEf, anchoEf + margen, dl);
      t.alturas[k] = lerp(pf.h, mz, w);
      if (dl < 1.4 && !pf.ancho && !pf.charca) sendero.add(k);
      if (pf.charca) t.materiales[k] = pal.lecho;
    }
    // los bordes de los tajos, rectos: el punto cuyo eje cae en el tajo pero está pegado a suelo transitable no se suaviza
    // 4. Suelo: senda de tierra por el centro, roca en las paredes (lo hace el material automático por pendiente)
    // las laderas del macizo, de hierba (la roca, solo en las paredes: el material automático la pone por pendiente)
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i;
      if (mejorI[k] < 0 || t.materiales[k] || Math.abs(t.alturas[k] - base[k]) < 0.5) continue;
      if (pendienteIdx(esc, i, j) < 0.8) t.materiales[k] = pal.ladera;
    }
    for (const k of sendero) { // la senda, solo donde se pisa (no por las paredes ni los bordes de los tajos)
      const i = k % r, j = (k - i) / r, h = t.alturas[k];
      const empinado = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a2, b2]) => { const ii = i + a2, jj = j + b2; return ii >= 0 && jj >= 0 && ii < r && jj < r && Math.abs(t.alturas[jj * r + ii] - h) > p * 0.9; });
      if (!empinado) t.materiales[k] = pal.senda;
    }
    // el suelo de los toboganes: hielo en la nieve, arena en el desierto, barro en los demás (sin hierba)
    const SUP_TOBOGAN = { nevado: ['hielo', 12], desierto: ['arena', 5] }[t.bioma] || ['barro', 8];
    for (const tr of tramos) if (tr.tipo === 'tobogan') {
      tr.superficie = SUP_TOBOGAN[0];
      for (let u = 0; u <= tr.largo; u += 0.5) for (let lat = -ANCHO * 0.6; lat <= ANCHO * 0.6; lat += 0.5) {
        const q = aMundo(tr.s0 + u, lat), g = aRejilla(esc, q.x, q.z), i = Math.round(g.gi), j = Math.round(g.gj);
        if (i >= 0 && j >= 0 && i < r && j < r) t.materiales[j * r + i] = SUP_TOBOGAN[1];
      }
    }
    t.rocaPared = t.rocaPared || pal.roca;
    // 5. Elementos: salida, controles, plataformas, repisas, monedas, meta y un punto de vista
    const rotEn = s => { const q = en(s); return Math.round(Math.atan2(q.tx, q.tz) * 180 / Math.PI); };
    const ponerY = (el, hAbs) => { el.y = Math.max(0, hAbs - alturaEn(esc, el.x, el.z)); return el; };
    const moneda = (s, lat, hAbs) => { const q = aMundo(s, lat); return ponerY(crearElemento(esc, 'moneda', q.x, q.z), hAbs + 1.6); };
    const plataforma = (s, lat, hAbs, tam, props) => {
      const q = aMundo(s, lat);
      const el = crearElemento(esc, 'plataforma', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, Object.assign({ ancho: tam, fondo: tam, grosor: 1.2, color: '#8c7a6b', borde: '#7bc96f', textura: 'piedra/t02' }, props || {}));
      el.rotY = rotEn(s);
      return ponerY(el, hAbs - 1.2); // la cara de arriba, a la altura hAbs
    };
    let nControl = 0;
    const plataformas = [];
    for (const tr of tramos) {
      if (tr.inicio) { const q = en(tr.s0 + 4); const el = crearElemento(esc, 'inicio', q.x, q.z); el.rotY = rotEn(tr.s0 + 4); }
      if (tr.control) { const q = en(tr.s0 + tr.largo / 2); const el = crearElemento(esc, 'checkpoint', q.x, q.z, { orden: ++nControl, ancho: ANCHO * 2 - 2, alto: 5, nombre: 'Control ' + nControl }); el.rotY = rotEn(tr.s0 + tr.largo / 2); }
      if (tr.tipo === 'grieta') moneda(tr.s0 + tr.largo / 2, 0, tr.h0 + 1);
      if (tr.tipo === 'abismo') {
        tr.pl.forEach((pl, k) => {
          const q0 = aMundo(tr.s0 + pl.s, pl.lat);
          const el = plataforma(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y, pl.tam, Object.assign({ estilo: 'islote', piedra: piedraPared(esc, q0.x, q0.z) || 'granito', textura: '', grosor: 1.2 }, pal.islote ? { suelo: pal.islote } : {}, tr.cae ? { cae: tr.cae } : {}));
          plataformas.push({ el, h: tr.h0 + pl.y, tam: pl.tam, s: tr.s0 + pl.s, lat: pl.lat, tramo: tr });
          if (k % 2 === 1) moneda(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y);
        });
      }
      if (tr.tipo === 'pilares' || tr.tipo === 'rio') tr.pi.forEach((pi, k) => { if (k % 2 === 0) moneda(tr.s0 + pi.s, pi.lat, tr.h0 + pi.y); });
      if (tr.tipo === 'rio' || tr.tipo === 'lago') {
        // la lámina de agua: en el río, al fondo del cañón y a lo largo de él; en la poza, entre sus paredes
        const sm = tr.s0 + tr.largo / 2, q = en(sm);
        let nivelAgua, ancho, largo;
        if (tr.tipo === 'rio') {
          let fondo = Infinity;
          for (let u = 2; u < tr.largo - 2; u += 1) for (const lat of [-4, 0, 4]) { const qq = aMundo(tr.s0 + u, lat); if (!tr.pi.some(pi => Math.hypot(u - pi.s, lat - pi.lat) < pi.r + 1.5)) fondo = Math.min(fondo, alturaEn(esc, qq.x, qq.z)); }
          nivelAgua = fondo + 1.6; largo = tr.largo + 2; ancho = (ANCHO + 30) * 2;
        } else { nivelAgua = tr.h0 - 0.9; largo = tr.largo; ancho = (ANCHO - 1) * 2 + 3; } // ancho: de lado; largo: a lo largo de la ruta (bordes metidos en la roca)
        const ag = crearElemento(esc, 'agua', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, Object.assign({ ancho: Math.round(ancho * 10) / 10, largo: Math.round(largo * 10) / 10, color: tr.tipo === 'rio' ? pal.rio : pal.poza, corriente: tr.tipo === 'rio' ? (pal.lava ? 0.25 : 1) : 0,
          nombre: pal.lava ? (tr.tipo === 'rio' ? 'Río de lava' : 'Charca de lava') : tr.tipo === 'rio' ? 'Río del cañón' : 'Poza' }, pal.lava ? { lava: true } : {}, mundo ? { nadable: false } : {}));
        ag.rotY = rotEn(sm); ag.y = nivelAgua - alturaEn(esc, ag.x, ag.z); tr.nivelAgua = nivelAgua; // (puede ser negativa: el centro cae en un pilar)
      }
      if (tr.tipo === 'lago') {
        tr.pd.forEach((pd, k) => {
          const q0 = aMundo(tr.s0 + pd.s, pd.lat);
          const el = plataforma(tr.s0 + pd.s, pd.lat, tr.h0 + pd.y, pd.tam, { estilo: 'piedra', piedra: piedraPared(esc, q0.x, q0.z) || 'gris', textura: '', grosor: 1.6 });
          plataformas.push({ el, h: tr.h0 + pd.y, tam: pd.tam, s: tr.s0 + pd.s, lat: pd.lat, tramo: tr });
          if (k % 2 === 0) moneda(tr.s0 + pd.s, pd.lat, tr.h0 + pd.y);
        });
      }
      if (tr.tipo === 'moviles') {
        // plataformas de vaivén a lo largo de la ruta (props.movimiento; la posición del elemento es el centro)
        tr.pl.forEach((pl, k) => {
          const q0 = aMundo(tr.s0 + pl.s, pl.lat), qq = en(tr.s0 + pl.s);
          const el = plataforma(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y, pl.tam, Object.assign({ estilo: 'islote', piedra: piedraPared(esc, q0.x, q0.z) || 'granito', textura: '', grosor: 1.2,
            movimiento: { tipo: 'vaiven', eje: [Math.round(qq.tx * 1000) / 1000, 0, Math.round(qq.tz * 1000) / 1000], amplitud: Math.round(tr.amp * 100) / 100, periodo: Math.round(tr.periodo * 100) / 100, fase: pl.fase } }, pal.islote ? { suelo: pal.islote } : {}));
          plataformas.push({ el, h: tr.h0 + pl.y, tam: pl.tam, s: tr.s0 + pl.s, lat: pl.lat, tramo: tr });
          if (k % 2 === 1) moneda(tr.s0 + pl.s, pl.lat, tr.h0 + pl.y);
        });
      }
      if (tr.tipo === 'trampolin' || tr.tipo === 'geiser') {
        const L2 = tr.lanz, q = aMundo(tr.s0 + L2.s, 0);
        const forma = { otono: 'seta', templado: 'seta', tropical: 'seta' }[t.bioma] || 'tronco';
        tr.lanzEl = crearElemento(esc, tr.tipo, Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, tr.tipo === 'geiser'
          ? { radio: Math.round(L2.r * 100) / 100, impulso: L2.impulso, periodo: L2.periodo, activo: L2.activo, fase: L2.fase, agua: !pal.lava }
          : { radio: Math.round(L2.r * 100) / 100, alto: L2.alto, impulso: L2.impulso, forma });
        tr.lanzEl.rotY = rotEn(tr.s0 + L2.s);
        moneda(tr.s0 + tr.sPared + 2, 0, tr.h1);
      }
      if (tr.tipo === 'tirolina') {
        // poste en el borde de este lado (a la derecha del camino) y el cable hasta el otro lado, más bajo
        const a = aMundo(tr.s0 - 1.5, 2), b = aMundo(tr.s1 + 1.5, 2);
        const el = crearElemento(esc, 'tirolina', Math.round(a.x * 10) / 10, Math.round(a.z * 10) / 10, { alto: tr.alto,
          hasta: { x: Math.round(b.x * 100) / 100, y: Math.round((tr.h1 + tr.colgar) * 100) / 100, z: Math.round(b.z * 100) / 100 } });
        el.rotY = rotEn(tr.s0); el.y = Math.max(0, tr.h0 - alturaEn(esc, el.x, el.z));
        tr.tirEl = el;
      }
      if (tr.tipo === 'tobogan') {
        const sm = tr.s0 + tr.largo / 2, q = en(sm);
        const z = crearElemento(esc, 'zona_deslizar', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: Math.round(ANCHO * 1.2 * 10) / 10, largo: Math.round(tr.largo * 10) / 10, superficie: tr.superficie, nombre: 'Tobogán' });
        z.rotY = rotEn(sm); z.y = Math.max(0, (tr.h0 + tr.h1) / 2 - alturaEn(esc, z.x, z.z));
        moneda(sm, 0, (tr.h0 + tr.h1) / 2);
      }
      if (tr.tipo === 'chimenea' || tr.tipo === 'escalon_alto' || tr.tipo === 'planeo') moneda(tr.s1 + 2, 0, tr.h1);
      if (tr.tipo === 'nado') {
        const sm = tr.s0 + tr.largo / 2, q = en(sm);
        const ag = crearElemento(esc, 'agua', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: Math.round(((ANCHO - 1) * 2 + 3) * 10) / 10, largo: Math.round(tr.largo * 10) / 10,
          color: pal.poza, corriente: 0.2, nadable: true, nombre: 'Remanso' });
        ag.rotY = rotEn(sm); tr.nivelAgua = tr.h0 - 0.5; ag.y = tr.nivelAgua - alturaEn(esc, ag.x, ag.z);
        moneda(sm, 0, tr.nivelAgua);
      }
      if (tr.tipo === 'tejados') {
        // casas de azotea plana, de la más baja (un cobertizo) a la más alta: sus tejados son las plataformas
        const pared = { templado: 'piedra/t07', otono: 'piedra/t01', desierto: 'piedra/t04', nevado: 'piedra/t03', volcanico: 'piedra/t06', tropical: 'piedra/t07' }[t.bioma] || 'piedra/t07';
        tr.casasEls = tr.casas.map((c, k) => {
          const q = aMundo(tr.s0 + c.s, c.lat);
          const el = crearElemento(esc, 'casa', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10,
            { ancho: Math.round(c.ancho * 100) / 100, fondo: Math.round(c.fondo * 100) / 100, alto: Math.round(c.alto * 100) / 100, tejado: 'plano', pared, nombre: k ? 'Casa' : 'Cobertizo' });
          el.rotY = rotEn(tr.s0 + c.s);
          if (k % 2) moneda(tr.s0 + c.s, c.lat, tr.h0 + c.alto);
          return el;
        });
        // el acceso a la primera casa, contra su fachada de la calle (la que mira a la salida)
        const ac = tr.acceso, qa = aMundo(tr.s0 + ac.s, 0), rot = rotEn(tr.s0 + ac.s), redo = v => Math.round(v * 100) / 100;
        const MADERA = 'madera/t08', PIEDRA = { templado: 'piedra/t05', otono: 'piedra/t01', desierto: 'piedra/t04', nevado: 'piedra/t03', volcanico: 'piedra/t06', tropical: 'piedra/t05' }[t.bioma] || 'piedra/t05';
        if (ac.pila) {
          // piezas apiladas: la más alta pegada a la casa; de frente (o en la esquina) en fila hacia la salida, de costado en
          // fila hacia el borde de la calle
          const c0 = tr.casas[0], piezas = [];
          let acum = 0;
          for (let k = ac.pila.length - 1; k >= 0; k--) {
            const q = ac.pila[k];
            let sP, lP;
            if (ac.lado === 'costado') { lP = ac.signo * (c0.ancho / 2 + acum + q.ancho / 2); sP = c0.s - c0.fondo / 2 + 0.2 + q.fondo / 2; acum += q.ancho; }
            else { sP = c0.s - c0.fondo / 2 - acum - q.fondo / 2; lP = ac.lado === 'esquina' ? ac.signo * (c0.ancho / 2 - q.ancho / 2 + 0.15) : 0; acum += q.fondo; }
            const w = aMundo(tr.s0 + sP, lP);
            piezas.unshift(Object.assign({ x: redo(w.x), z: redo(w.z), s: sP, lat: lP }, q));
          }
          const cx = piezas.reduce((a, q) => a + q.x, 0) / piezas.length, cz = piezas.reduce((a, q) => a + q.z, 0) / piezas.length;
          tr.accesoEl = crearElemento(esc, 'apilado', redo(cx), redo(cz), { medio: ac.medio, lado: ac.lado, piezas: piezas.map(q => ({ x: q.x, z: q.z, ancho: q.ancho, fondo: q.fondo, alto: q.alto, aspecto: q.aspecto })), nombre: 'Entrada' });
          tr.accesoEl.rotY = rot;
          ac.piezas = piezas;
          tr.accesoEl.props.huella = [Math.round(ac.lado === 'costado' ? acum * 2 + 2 : 6), Math.round(ac.lado === 'costado' ? 6 : acum + 3)];
        } else if (ac.medio === 'rampa') tr.accesoEl = crearElemento(esc, 'rampa', redo(qa.x), redo(qa.z), { ancho: 2.4, alto: redo(ac.alto), largo: redo(ac.largo), color: '#ffffff', textura: MADERA, nombre: 'Rampa' });
        else if (ac.medio === 'escalera') tr.accesoEl = crearElemento(esc, 'escalera', redo(qa.x), redo(qa.z), { ancho: 1.8, alto: redo(ac.alto), largo: redo(ac.largo), textura: PIEDRA });
        else if (ac.medio === 'escalera_mano') {
          const qm = aMundo(tr.s0 + ac.s + ac.largo / 2 - 0.15, 0); // al pie de la fachada
          tr.accesoEl = crearElemento(esc, 'escalera_mano', redo(qm.x), redo(qm.z), { ancho: 0.6, alto: redo(ac.alto + 0.9) });
        } else {
          const m = Math.max(1, Math.ceil(ac.alto / 1.9) - 1), niveles = [];
          for (let i = 1; i <= m; i++) niveles.push(redo(ac.alto * i / (m + 1)));
          tr.accesoEl = crearElemento(esc, 'andamio', redo(qa.x), redo(qa.z), { ancho: 2.6, fondo: redo(ac.largo), niveles, grosor: 0.12 });
        }
        if (!ac.pila) {
          tr.accesoEl.rotY = ac.medio === 'escalera_mano' ? (rot + 180) % 360 : rot; // la escalera de mano mira al que sube
          tr.accesoEl.props.huella = [6, Math.round(ac.largo + 3)];
        }
        moneda(tr.s0 + tr.sPared + 2, 0, tr.h1);
      }
      if (tr.tipo === 'muro') {
        // repisas pegadas a la pared, en zigzag, para subir a lo alto (plataformas puras para llegar a otra parte del terreno)
        const sPared = tr.s0 + tr.largo - 2;
        const repLat = tr.repLat || 3.2, repTam = tr.repTam || 3.2;
        tr.repEls = [];
        for (let k = 0; k < tr.n; k++) {
          const hk = tr.h0 + (k + 1) * tr.alto / (tr.n + 0.5);
          const lat = (k % 2 ? 1 : -1) * repLat;
          tr.repEls.push(plataforma(tr.repTam ? sPared - 0.3 - repTam / 2 : sPared - 1.9, lat, hk, repTam, { estilo: 'madera', grosor: tr.repGrosor || 0.8, color: '#7a6a58', borde: '#9c8f7c', textura: 'madera/t01' }));
          (tr.repisas = tr.repisas || []).push(hk);
        }
        moneda(sPared + 3, 0, tr.h1);
      }
      if (tr.cumbre) { // (en el mundo pequeño, en el último punto de la ruta)
        const sMeta = mundo ? eje[eje.length - 1].s : tr.s0 + tr.largo * 0.6, q = en(sMeta);
        const meta = crearElemento(esc, 'meta', q.x, q.z, { ancho: ANCHO * 2, alto: 6 }); meta.rotY = rotEn(sMeta);
        tr.sMeta = sMeta;
        tr.meta = meta;
      }
    }
    // Viento (mundo pequeño, no hace falta para pasar): corrientes que suben sobre los tajos en el desierto y en las
    // cumbres; ráfagas de lado en la nieve. Y un potenciador por fase, del tipo de su mundo.
    if (mundo) {
      const ruido = rng.next();
      let rafagas = 0;
      for (const tr of tramos) {
        if (t.bioma === 'desierto' && (tr.tipo === 'abismo' || tr.tipo === 'moviles')) {
          const sm = tr.s0 + tr.largo / 2, q = en(sm), base = tr.h0 - 8;
          const v = crearElemento(esc, 'viento', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: 8, largo: Math.round(tr.largo * 10) / 10, alto: 14, direccion: [0, 1, 0], fuerza: 7, nombre: 'Corriente que sube' });
          v.rotY = rotEn(sm); v.y = Math.max(0, base - alturaEn(esc, v.x, v.z));
        }
        if (t.bioma === 'nevado' && tr.tipo === 'llano' && !tr.inicio && tr.largo > 9 && rafagas < 2 && rng.next() < 0.6) {
          rafagas++;
          const sm = tr.s0 + tr.largo / 2, q = en(sm), lado = (ruido < 0.5 ? 1 : -1);
          const v = crearElemento(esc, 'viento', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { ancho: Math.round(ANCHO * 2), largo: Math.round(tr.largo * 10) / 10, alto: 6,
            direccion: [Math.round(-q.tz * lado * 1000) / 1000, 0, Math.round(q.tx * lado * 1000) / 1000], fuerza: 3, nombre: 'Ráfaga' });
          v.rotY = rotEn(sm);
        }
      }
      const tipoPot = { templado: 'velocidad', tropical: 'velocidad', otono: 'iman', desierto: 'velocidad', nevado: 'doble_salto', volcanico: 'planeador' }[t.bioma] || 'velocidad';
      const llanos = tramos.filter(tr => tr.tipo === 'llano' && !tr.inicio && !tr.cumbre && !tr.control);
      const lp = llanos.length ? llanos[rng.int(0, llanos.length - 1)] : null;
      if (lp) { const q = aMundo(lp.s0 + lp.largo / 2, ANCHO * 0.4); ponerY(crearElemento(esc, 'potenciador', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { tipo: tipoPot, duracion: 15 }), lp.h0 + 1.2); }
    }
    // Gemas (mundo pequeño): tres, cada una en un ramal fuera de la ruta: desde el borde de un llano (o de la cumbre)
    // salen hacia fuera 2–3 islotes sobre el cortado y la gema está en el último. Se mide el borde real del terreno.
    const gemas = [];
    if (mundo) {
      const L = (a, b) => a + (b - a) * dif, RP = 0.95, M = 0.8;
      const hueco = u => Math.min(rng.range(L(2.0, 3.0), L(2.6, 4.0)), Math.max(1.5, SALTO.alcance(u) - M));
      const bordeLat = (sm, lado) => { // distancia lateral al borde del suelo (la mayor en ±1,5 m)
        let e = 0;
        for (const ds of [-1.5, 0, 1.5]) { const hh = perfil(sm + ds, 0).h; let l = 0; while (l < 25) { const q = aMundo(sm + ds, lado * (l + 0.05)); if (alturaEn(esc, q.x, q.z) < hh - 0.3) break; l += 0.05; } e = Math.max(e, l); }
        return e;
      };
      // los ramales salen de llanos, rampas o del peldaño de una escalera, a más de 15 m de la meta y de cada punto de
      // control (pasar el arco acaba la fase o la marca) y a más de 20 m unos de otros
      const marcas = tramos.filter(tr => tr.control).map(tr => tr.s0 + tr.largo / 2).concat(tramos.filter(tr => tr.sMeta != null).map(tr => tr.sMeta));
      const cand = tramos.filter(tr => (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones') && !tr.inicio && tr.largo >= 8);
      for (let k = cand.length - 1; k > 0; k--) { const j = rng.int(0, k); [cand[k], cand[j]] = [cand[j], cand[k]]; }
      for (const tr of cand) {
        if (gemas.length >= 3) break;
        const sitios = [];
        for (let u = tr.s0 + 3; u <= tr.s1 - 3; u += 1) if (marcas.every(sc => Math.abs(sc - u) > 16) && gemas.every(g => Math.abs(g.s - u) > 20)
          && (tr.tipo !== 'escalones' || perfil(u - 2.5, 0).h === perfil(u + 2.5, 0).h)) sitios.push(u);
        if (!sitios.length) continue;
        const sm = sitios[rng.int(0, sitios.length - 1)], h = perfil(sm, 0).h;
        for (const lado of rng.next() < 0.5 ? [1, -1] : [-1, 1]) {
          const e = bordeLat(sm, lado);
          if (e >= 24) continue;
          const nP = 2 + Math.round(dif), pls = [];
          let cursor = e, y = h, ok = true;
          for (let k = 0; k < nP && ok; k++) {
            const tam = rng.range(L(4.6, 3.4), L(5.6, 4.3)), rr = tam / 2 * RP, top = h + rng.range(-0.2, L(0.4, 0.9));
            const lat = cursor + hueco(top - y) + rr;
            const q = aMundo(sm, lado * lat);
            // el islote cuelga ~2,5 m: el suelo de debajo, más bajo; y lejos de las otras vueltas de la ruta
            if (alturaEn(esc, q.x, q.z) > top - 3 || lat > 34) ok = false;
            if (eje.some(qq => Math.abs(qq.s - sm) > 35 && Math.hypot(qq.x - q.x, qq.z - q.z) < 30)) ok = false;
            pls.push({ lat, top, tam }); cursor = lat + rr; y = top;
          }
          if (!ok) continue;
          const els = pls.map(pl => {
            const q0 = aMundo(sm, lado * pl.lat);
            return { el: plataforma(sm, lado * pl.lat, pl.top, pl.tam, Object.assign({ estilo: 'islote', piedra: piedraPared(esc, q0.x, q0.z) || 'granito', textura: '', grosor: 1.2 }, pal.islote ? { suelo: pal.islote } : {})), top: pl.top };
          });
          const ult = pls[pls.length - 1], qg = aMundo(sm, lado * ult.lat);
          const gema = ponerY(crearElemento(esc, 'gema', Math.round(qg.x * 10) / 10, Math.round(qg.z * 10) / 10, { orden: gemas.length + 1, color: pal.gema || '#3fb6c8', nombre: 'Gema ' + (gemas.length + 1) }), ult.top + 1.1);
          gemas.push({ tramo: tr, s: sm, lado, h, plats: els, gema });
          break;
        }
      }
    }
    // punto de vista: en el valle, mirando la cumbre
    const fin = en(total - 10), mitad = en(total * 0.5);
    const v = crearElemento(esc, 'camara', Math.round(mitad.x - mitad.tz * 70), Math.round(mitad.z + mitad.tx * 70), { altura: 40, inclinacion: -15 });
    v.rotY = Math.round(Math.atan2(fin.x - v.x, fin.z - v.z) * 180 / Math.PI);
    return { eje, tramos, total, plataformas, salto: SALTO, ancho: ANCHO, distRuta: mejorD, ejeCercano: mejorI, dificultad: dif, perfil, mundo, centro, radioFinal, gemas, habilidades: habs, forma, lagoCentro };
  }

  // ---------------------------------------------------------------------------
  // Saltos obligatorios del nivel, medidos de verdad en el plano XZ: de borde a borde entre el suelo del terreno
  // (el borde se busca en la rejilla, a lo ancho de la parte transitable), las plataformas (cajas giradas) y los
  // pilares (círculos). Devuelve [{ tipo, desde: {x, y, z}, hasta: {x, y, z}, distancia, subida, tramo }].
  // tipo: grieta, abismo, pilares, rio, poza, muro o escalon (los escalones se suben con distancia 0).
  function saltosPlataformas(esc, n) {
    const { eje, tramos, plataformas } = n, out = [];
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    const suelo = (s, lat) => { const q = aM(s, lat); return alturaEn(esc, q.x, q.z); };
    // borde del suelo a la altura h al empezar (lado 0) o al acabar (lado 1) un tramo: el último punto con suelo, a
    // menos de W del eje (ANCHO/2: sobre la parte que se pisa, nunca en un lateral ni detrás de una pared)
    const borde = (tr, lado, h, W) => {
      W = W == null ? n.ancho / 2 : W;
      const pts = [], s0 = lado ? tr.s1 + 2.5 : tr.s0 - 2.5, ds = lado ? -0.05 : 0.05;
      for (let lat = -W; lat <= W + 1e-6; lat += 0.5) {
        if (suelo(s0, lat) < h - 0.3) continue;
        let s = s0, k = 0;
        while (k < 100 && suelo(s + ds, lat) >= h - 0.3) { s += ds; k++; }
        if (k < 100) pts.push(aM(s, lat));
      }
      if (!pts.length) pts.push(aM(lado ? tr.s1 : tr.s0, 0)); // (no debería: sin borde, el punto del eje)
      return { pts, r: 0, y: h };
    };
    // forma de la cara de arriba de una plataforma: 'islote' y 'piedra' se dibujan como elipses (semiejes ancho/2 y
    // fondo/2, con un borde que varía ±5 %): se miden como elipses de 0,95 × los semiejes (polígono de 32 lados inscrito).
    // 'madera' y sin estilo: cajas giradas.
    const caja = el => {
      const sh = cajaQuieta(el);
      if (el.props.movimiento) sh.mov = el.props.movimiento;
      return sh;
    };
    const cajaQuieta = el => {
      const p = el.props, a = (el.rotY || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), w = p.ancho / 2, f = p.fondo / 2;
      const loc = p.estilo === 'islote' || p.estilo === 'piedra'
        ? Array.from({ length: 32 }, (_, k) => { const t = k / 32 * Math.PI * 2; return [Math.cos(t) * w * 0.95, Math.sin(t) * f * 0.95]; })
        : [[-w, -f], [w, -f], [w, f], [-w, f]];
      return { poli: loc.map(([x, z]) => ({ x: el.x + x * c + z * sn, z: el.z - x * sn + z * c })), r: 0,
        y: alturaEn(esc, el.x, el.z) + el.y + (el.tipo === 'casa' ? p.alto : p.grosor) };
    };
    const circulo = (tr, pi) => ({ pts: [aM(tr.s0 + pi.s, pi.lat)], r: pi.r, y: tr.h0 + pi.y });
    // distancia de un punto a un segmento y a un polígono convexo (0 si está dentro)
    const aSeg = (p, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1, u = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1), q = { x: a.x + dx * u, z: a.z + dz * u }; return { d: Math.hypot(p.x - q.x, p.z - q.z), q }; };
    const aPoli = (p, poli) => {
      let pos = false, neg = false, mejor = { d: Infinity, q: p };
      for (let i = 0; i < poli.length; i++) {
        const a = poli[i], b = poli[(i + 1) % poli.length], cr = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
        if (cr > 0) pos = true; else if (cr < 0) neg = true; // dentro: del mismo lado de todas las aristas (en cualquier sentido de giro)
        const r = aSeg(p, a, b); if (r.d < mejor.d) mejor = r;
      }
      return !(pos && neg) ? { d: 0, q: p } : mejor;
    };
    // distancia entre dos formas: { pts | poli, r } → { d, a, b } (puntos más cercanos de cada una)
    const dist = (A, B) => {
      let m = { d: Infinity, a: null, b: null };
      const prueba = (d, a, b) => { if (d < m.d) m = { d, a, b }; };
      if (A.pts && B.pts) { for (const a of A.pts) for (const b of B.pts) prueba(Math.hypot(a.x - b.x, a.z - b.z), a, b); }
      else if (A.pts) { for (const a of A.pts) { const r = aPoli(a, B.poli); prueba(r.d, a, r.q); } }
      else if (B.pts) { for (const b of B.pts) { const r = aPoli(b, A.poli); prueba(r.d, r.q, b); } }
      else {
        for (const a of A.poli) { const r = aPoli(a, B.poli); prueba(r.d, a, r.q); }
        for (const b of B.poli) { const r = aPoli(b, A.poli); prueba(r.d, r.q, b); }
      }
      // los círculos: se recorta el radio por la línea que une los dos puntos
      const l = Math.hypot(m.b.x - m.a.x, m.b.z - m.a.z) || 1, ux = (m.b.x - m.a.x) / l, uz = (m.b.z - m.a.z) / l;
      return { d: Math.max(0, m.d - A.r - B.r), a: { x: m.a.x + ux * A.r, z: m.a.z + uz * A.r }, b: { x: m.b.x - ux * B.r, z: m.b.z - uz * B.r } };
    };
    const r2 = v => Math.round(v * 100) / 100;
    // posición de una forma móvil en el instante t (props.movimiento: vaivén o circular, ver docs)
    const mover = (S, t) => {
      const mv = S.mov; if (!mv) return S;
      const w = 2 * Math.PI * (t / mv.periodo + (mv.fase || 0));
      const off = mv.tipo === 'circular' ? [mv.amplitud * Math.cos(w), 0, mv.amplitud * Math.sin(w)] : (mv.eje || [1, 0, 0]).map(c => c * mv.amplitud * Math.sin(w));
      const tr = q => ({ x: q.x + off[0], z: q.z + off[2] });
      return { pts: S.pts && S.pts.map(tr), poli: S.poli && S.poli.map(tr), r: S.r, y: S.y + off[1] };
    };
    const salto = (tipo, tr, A, B, extra) => {
      let m, ya = A.y, yb = B.y, momento = null, periodo = null;
      if (A.mov || B.mov) { // se espera al mejor momento: el más cerca (mismo periodo en el tramo)
        periodo = (A.mov || B.mov).periodo;
        for (let k = 0; k < 48; k++) {
          const tt = k / 48 * periodo, a2 = mover(A, tt), b2 = mover(B, tt), d2 = dist(a2, b2);
          if (!m || d2.d < m.d - 1e-9) { m = d2; ya = a2.y; yb = b2.y; momento = tt; }
        }
      } else m = dist(A, B);
      const o = { tipo, desde: { x: r2(m.a.x), y: r2(ya), z: r2(m.a.z) }, hasta: { x: r2(m.b.x), y: r2(yb), z: r2(m.b.z) }, distancia: r2(m.d), subida: r2(yb - ya), tramo: tramos.indexOf(tr) };
      if (momento != null) { o.momento = r2(momento); o.periodo = r2(periodo); }
      out.push(Object.assign(o, extra || {}));
    };
    const cadena = (tipo, tr, formas) => { for (let k = 1; k < formas.length; k++) salto(tipo, tr, formas[k - 1], formas[k]); };
    for (const tr of tramos) {
      if (tr.tipo === 'escalones') {
        for (let k = 1; k <= tr.n; k++) {
          const u = 1 + (k - 1) * tr.huella, a = aM(tr.s0 + u, 0); // al pie del escalón: sube sin avanzar
          out.push({ tipo: 'escalon', desde: { x: r2(a.x), y: r2(tr.h0 + (k - 1) * tr.alto), z: r2(a.z) }, hasta: { x: r2(a.x), y: r2(tr.h0 + k * tr.alto), z: r2(a.z) }, distancia: 0, subida: r2(tr.alto), tramo: tramos.indexOf(tr) });
        }
      }
      if (tr.tipo === 'grieta') cadena('grieta', tr, [borde(tr, 0, tr.h0, 1.5), borde(tr, 1, tr.h1, 1.5)]); // por el eje (franja de ±1,5 m)
      if (tr.tipo === 'abismo' || tr.tipo === 'lago') {
        const pls = plataformas.filter(q => q.tramo === tr).sort((a, b) => a.s - b.s).map(q => caja(q.el));
        cadena(tr.tipo === 'lago' ? 'poza' : 'abismo', tr, [borde(tr, 0, tr.h0)].concat(pls, [borde(tr, 1, tr.h1)]));
      }
      if (tr.tipo === 'pilares' || tr.tipo === 'rio') cadena(tr.tipo, tr, [borde(tr, 0, tr.h0)].concat(tr.pi.map(pi => circulo(tr, pi)), [borde(tr, 1, tr.h1)]));
      if (tr.tipo === 'moviles') {
        const pls = plataformas.filter(q => q.tramo === tr).sort((a, b) => a.s - b.s).map(q => caja(q.el));
        cadena('moviles', tr, [borde(tr, 0, tr.h0)].concat(pls, [borde(tr, 1, tr.h1)]));
      }
      if ((tr.tipo === 'trampolin' || tr.tipo === 'geiser') && tr.lanzEl) {
        // al lanzador (subiendo su alto, sin avanzar) y del lanzador a lo alto del muro con su impulso
        const e = tr.lanzEl, p = e.props, base = alturaEn(esc, e.x, e.z) + e.y, sup = { pts: [{ x: e.x, z: e.z }], r: p.radio, y: base + (p.alto || 0) };
        salto(tr.tipo, tr, { pts: [{ x: e.x, z: e.z }], r: 0, y: tr.h0 }, sup);
        const extra = { impulso: p.impulso };
        if (tr.tipo === 'geiser') extra.geiser = { periodo: p.periodo, activo: p.activo, fase: p.fase };
        salto(tr.tipo, tr, sup, borde({ s0: tr.s0, s1: tr.s0 + tr.sPared }, 1, tr.h1), extra);
      }
      if (tr.tipo === 'tirolina' && tr.tirEl) {
        const e = tr.tirEl, y0 = alturaEn(esc, e.x, e.z) + e.y + e.props.alto, h = e.props.hasta;
        out.push({ tipo: 'tirolina', desde: { x: r2(e.x), y: r2(y0), z: r2(e.z) }, hasta: { x: r2(h.x), y: r2(h.y), z: r2(h.z) }, distancia: r2(Math.hypot(h.x - e.x, h.z - e.z)), subida: r2(h.y - y0), tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'nado') salto('nado', tr, borde(tr, 0, tr.h0), borde(tr, 1, tr.h1), { orilla: r2(tr.h1 - tr.nivelAgua) });
      if (tr.tipo === 'planeo') cadena('planeo', tr, [borde(tr, 0, tr.h0), borde(tr, 1, tr.h1)]);
      if (tr.tipo === 'escalon_alto') {
        const a = aM(tr.s0 + tr.sPared, 0);
        out.push({ tipo: 'escalon', desde: { x: r2(a.x), y: r2(tr.h0), z: r2(a.z) }, hasta: { x: r2(a.x), y: r2(tr.h1), z: r2(a.z) }, distancia: 0, subida: r2(tr.h1 - tr.h0), tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'tobogan') {
        const a = aM(tr.s0 + 0.5, 0), b = aM(tr.s1 - 0.5, 0);
        out.push({ tipo: 'tobogan', desde: { x: r2(a.x), y: r2(tr.h0), z: r2(a.z) }, hasta: { x: r2(b.x), y: r2(tr.h1), z: r2(b.z) }, distancia: r2(Math.hypot(b.x - a.x, b.z - a.z)), subida: r2(tr.h1 - tr.h0), superficie: tr.superficie, tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'chimenea') {
        // las dos caras, medidas en el terreno (donde el suelo sube más de 1 m sobre el fondo), a media altura del tajo
        const um = tr.s0 + tr.Lc / 2, lado = sg => { let l = 0; while (l < 6 && suelo(um, sg * (l + 0.05)) < tr.h0 + 1) l += 0.05; return l; };
        const li = lado(-1), ld = lado(1), cara = lat => { const a = aM(tr.s0 + 0.3, lat), b = aM(tr.s0 + tr.Lc - 0.3, lat); return { a: { x: r2(a.x), z: r2(a.z) }, b: { x: r2(b.x), z: r2(b.z) } }; };
        const de = aM(um, (ld - li) / 2), ha = aM(tr.s0 + tr.Lc + 1, 0);
        out.push({ tipo: 'pared', desde: { x: r2(de.x), y: r2(tr.h0), z: r2(de.z) }, hasta: { x: r2(ha.x), y: r2(tr.h1), z: r2(ha.z) }, distancia: r2(Math.hypot(ha.x - de.x, ha.z - de.z)),
          subida: r2(tr.h1 - tr.h0), ancho: r2(li + ld), caras: [cara(-li), cara(ld)], tramo: tramos.indexOf(tr) });
      }
      if (tr.tipo === 'tejados' && tr.casasEls) { // de la calle a la primera azotea por su acceso, de tejado en tejado y al muro
        const e0 = tr.casasEls[0], ac = tr.acceso, ae = tr.accesoEl, y1 = tr.h0 + ac.alto;
        let pie = aM(tr.s0 + ac.s - ac.largo / 2 - 0.6, 0);
        if (ac.piezas) { // de la calle a la primera pieza, de pieza en pieza (pegadas: sin hueco) y de la última a la azotea
          // (desde y hasta: los bordes por donde se pasa; las piezas se tocan, así que de una a otra la distancia es 0)
          const p0 = ac.piezas[0], costado = ac.lado === 'costado', sg = Math.sign(p0.lat) || 1;
          const borde = (q, fuera) => costado ? aM(tr.s0 + q.s, q.lat + (fuera ? 1 : -1) * sg * q.ancho / 2) : aM(tr.s0 + q.s + (fuera ? -1 : 1) * q.fondo / 2, q.lat);
          const b0 = borde(p0, true), off = costado ? aM(tr.s0 + p0.s, p0.lat + sg * (p0.ancho / 2 + 0.6)) : aM(tr.s0 + p0.s - p0.fondo / 2 - 0.6, p0.lat);
          pie = off;
          const pasos = [[off, tr.h0, b0, p0.alto]];
          ac.piezas.forEach((q, k) => { const sig = ac.piezas[k + 1], b = borde(q, false); pasos.push([b, q.alto, b, sig ? sig.alto : ac.alto]); });
          pasos.forEach(([d, yd, h, yh], k) => {
            const y0 = k === 0 ? tr.h0 : tr.h0 + yd;
            out.push({ tipo: 'apilado', medio: ac.medio, desde: { x: r2(d.x), y: r2(y0), z: r2(d.z) }, hasta: { x: r2(h.x), y: r2(tr.h0 + yh), z: r2(h.z) },
              distancia: r2(Math.hypot(h.x - d.x, h.z - d.z)), subida: r2(tr.h0 + yh - y0), tramo: tramos.indexOf(tr) });
          });
        }
        if (ac.medio === 'andamio' && ae) { // cada tablón, como un escalón (sin avanzar)
          let y = tr.h0;
          for (const nv of ae.props.niveles.concat([ac.alto])) {
            out.push({ tipo: 'andamio', desde: { x: r2(ae.x), y: r2(y), z: r2(ae.z) }, hasta: { x: r2(ae.x), y: r2(tr.h0 + nv), z: r2(ae.z) }, distancia: 0, subida: r2(tr.h0 + nv - y), tramo: tramos.indexOf(tr) });
            y = tr.h0 + nv;
          }
        }
        out.push({ tipo: 'acceso', medio: ac.medio, lado: ac.lado || 'frente', desde: { x: r2(pie.x), y: r2(tr.h0), z: r2(pie.z) }, hasta: { x: r2(e0.x), y: r2(y1), z: r2(e0.z) },
          distancia: r2(Math.hypot(e0.x - pie.x, e0.z - pie.z)), subida: r2(ac.alto), tramo: tramos.indexOf(tr) });
        cadena('tejados', tr, tr.casasEls.map(caja).concat([borde({ s0: tr.s0, s1: tr.s0 + tr.sPared }, 1, tr.h1)]));
      }
      if (tr.tipo === 'muro' && tr.repEls && tr.repEls.length) {
        const reps = tr.repEls.map(caja), e0 = tr.repEls[0];
        cadena('muro', tr, [{ pts: [{ x: e0.x, z: e0.z }], r: 0, y: tr.h0 }].concat(reps, [borde(tr, 1, tr.h1)]));
      }
    }
    // ramales de las gemas: del borde lateral del llano a los islotes (out.gemas: una lista de saltos por gema)
    const fin = out.length;
    out.gemas = (n.gemas || []).map(g => {
      const pts = [];
      for (let ds = -1.5; ds <= 1.5; ds += 0.5) {
        const hh = n.perfil ? n.perfil(g.s + ds, 0).h : g.h;
        let l = 0; while (l < 25 && suelo(g.s + ds, g.lado * (l + 0.05)) >= hh - 0.3) l += 0.05;
        pts.push(aM(g.s + ds, g.lado * l));
      }
      cadena('gema', g.tramo, [{ pts, r: 0, y: g.h }].concat(g.plats.map(p => caja(p.el))));
      return out.splice(fin);
    });
    // lo que hace falta para cada salto (si no basta con el salto normal): requiere = habilidad
    for (const j of out.concat(...out.gemas)) { const rq = requiereSalto(j); if (rq) j.requiere = rq; }
    return out;
  }
  // ¿Cabe el salto en la parábola? (subida ≤ SALTO.alto y distancia ≤ SALTO.alcance(subida))
  // Con impulso (trampolín, géiser) la envolvente es la misma con alto = impulso. La tirolina, si baja con pendiente de
  // 8–20 %. El nado, si la orilla de salida está a ≤ 0,6 m sobre el agua.
  // Con habilidades (lista), también si cabe con alguna de ellas (y la chimenea, si su ancho está entre 2,6 y 4 m).
  const saltoCabe = (j, habilidades) => {
    const r = requiereSalto(j);
    if (r === null) return true;
    if (r === 'imposible' || !habilidades || !habilidades.includes(r)) {
      // otra habilidad de las que hay, más «cara», también puede valer (p. ej. el doble salto para un salto largo)
      if (r === 'imposible' || !habilidades) return false;
      const H = HABILIDADES;
      if (habilidades.includes('doble_salto') && envolvente(H.doble_salto.largo, H.doble_salto.alto, j.subida, j.distancia) && j.tipo !== 'pared' && j.tipo !== 'tobogan') return true;
      if (habilidades.includes('planeador') && j.subida <= 0 && j.distancia <= Math.min(H.planeador.max, H.planeador.base + H.planeador.porMetro * -j.subida) && j.tipo !== 'pared' && j.tipo !== 'tobogan') return true;
      return false;
    }
    if (r === 'salto_pared') return j.ancho >= HABILIDADES.salto_pared.anchoMin - 1e-6 && j.ancho <= HABILIDADES.salto_pared.anchoMax + 1e-6;
    return true;
  };

  // Datos de la ruta para el juego (un bot que recorra el nivel, pruebas de física): el eje cada metro con la altura
  // del suelo transitable (null donde no hay suelo: tajos, agua), los saltos obligatorios y los tramos. En cm.
  function rutaJuegoPlataformas(esc, n, saltos) {
    const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
    const ruta = n.eje.map(q => {
      const h = alturaEn(esc, q.x, q.z), pf = n.perfil(Math.min(n.total - 0.001, q.s), 0);
      return { s: q.s, x: r2(q.x), z: r2(q.z), y: !pf.charca && Math.abs(h - pf.h) < 0.75 ? r2(h) : null, tx: r3(q.tx), tz: r3(q.tz) };
    });
    const nombre = { lago: 'poza' };
    const tramos = n.tramos.map(tr => Object.assign({ tipo: nombre[tr.tipo] || tr.tipo, s0: r2(tr.s0), s1: r2(tr.s1), h0: r2(tr.h0), h1: r2(tr.h1) }, tr.forma ? { cumbre: tr.forma } : {}, tr.tipo === 'paso' ? { paso: tr.variante, anchoPaso: tr.anchoPaso } : {}));
    saltos = saltos || saltosPlataformas(esc, n);
    const limpio = j => { const o = Object.assign({}, j); delete o.tramo; return o; };
    const out = { ruta, saltos: saltos.map(limpio), tramos };
    if (n.mundo) {
      // sólidos para chocar: las casas (caja girada rotY; a dos aguas, con la cumbrera a lo largo del ancho)
      out.solidos = esc.elementos.filter(e => e.tipo === 'casa').map(e => {
        const p = e.props, abajo = alturaEn(esc, e.x, e.z) + e.y - 0.5, alero = alturaEn(esc, e.x, e.z) + e.y + p.alto;
        return Object.assign({ id: e.id, x: r2(e.x), z: r2(e.z), rotY: e.rotY || 0, ancho: r2(p.ancho), fondo: r2(p.fondo), abajo: r2(abajo) },
          p.tejado === 'dos_aguas' ? { arriba: r2(alero + p.altoTejado), alero: r2(alero), forma: 'dos_aguas' } : { arriba: r2(alero), forma: 'caja' });
      });
      // los accesos de los tejados: rampa y escalera de piedra, como rampa (sube a lo largo del fondo hacia +z local);
      // los tablones del andamio, cajas que se atraviesan desde abajo
      for (const e of esc.elementos) {
        const p = e.props, b = alturaEn(esc, e.x, e.z) + e.y;
        if (e.tipo === 'rampa' || e.tipo === 'escalera') out.solidos.push({ id: e.id, x: r2(e.x), z: r2(e.z), rotY: e.rotY || 0, ancho: r2(p.ancho), fondo: r2(p.largo), abajo: r2(b), arriba: r2(b + p.alto), forma: 'rampa' });
        if (e.tipo === 'apilado') p.piezas.forEach((q, k) => { const fino = q.aspecto === 'toldo' || q.aspecto === 'tejadillo' || q.aspecto === 'balcon';
          out.solidos.push(Object.assign({ id: e.id + ':' + k, x: q.x, z: q.z, rotY: e.rotY || 0, ancho: q.ancho, fondo: q.fondo, abajo: r2(fino ? b + q.alto - 0.2 : alturaEn(esc, q.x, q.z) + e.y - 0.3), arriba: r2(b + q.alto), forma: 'caja' }, fino ? { atravesable: true } : {})); });
        if (e.tipo === 'andamio') p.niveles.forEach((nv, k) => out.solidos.push({ id: e.id + ':' + k, x: r2(e.x), z: r2(e.z), rotY: e.rotY || 0, ancho: r2(p.ancho), fondo: r2(p.fondo), abajo: r2(b + nv - p.grosor), arriba: r2(b + nv), forma: 'caja', atravesable: true }));
      }
      // gemas: dónde están y cómo se llega desde la ruta (el punto del eje del que sale el ramal y sus saltos)
      out.gemas = n.gemas.map((g, k) => {
        const q = n.eje[Math.round(g.s)], el = g.gema;
        return { id: el.id, orden: el.props.orden, x: r2(el.x), y: r2(alturaEn(esc, el.x, el.z) + el.y), z: r2(el.z),
          desde: { s: Math.round(g.s), x: r2(q.x), y: r2(g.h), z: r2(q.z) }, saltos: (saltos.gemas[k] || []).map(limpio) };
      });
    }
    return out;
  }

  // ¿Se puede pasar el nivel? Devuelve la lista de problemas (vacía = jugable). Mismas reglas que test/plataformas.test.js:
  // dentro del terreno; sin escalones de más de un salto al caminar; grietas de 2 m a un salto largo; cadenas de
  // plataformas y repisas a menos de un salto; tajos hondos que no se pueden rodear; la ruta no pasa cerca de sí misma.
  // opts.estricto: además, cada salto obligatorio medido de verdad (saltosPlataformas: borde a borde en el plano XZ,
  // con el desplazamiento lateral) tiene que caber en la envolvente del salto (SALTO.alcance). Es lo que se usa con
  // dificultad; sin ella el nivel de siempre se comprueba como antes (si no, cambiarían niveles ya publicados).
  function comprobarNivelPlataformas(esc, n, opts) {
    opts = opts || {};
    const { eje, tramos, salto, plataformas } = n, mal = [];
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    const suelo = (s, lat) => { const q = aM(s, lat); return alturaEn(esc, q.x, q.z); };
    if (eje.some(q => !dentro(esc, q.x, q.z))) mal.push('la ruta se sale del terreno');
    for (let i = 0; i < eje.length; i += 4) for (let j = i + 60; j < eje.length; j += 4) if (Math.hypot(eje[i].x - eje[j].x, eje[i].z - eje[j].z) < 40) { mal.push('la ruta pasa cerca de sí misma'); i = eje.length; break; }
    for (const tr of tramos) {
      // (mundo pequeño) el decorado no debe haber movido el suelo de los llanos y rampas: el terreno sigue el perfil
      if (n.mundo && (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'paso')) for (let s = tr.s0 + 1; s < tr.s1 - 1; s += 1) {
        if (Math.abs(suelo(s, 0) - n.perfil(s, 0).h) > 0.5) { mal.push(tr.tipo + ': el terreno no sigue la ruta (s = ' + Math.round(s) + ')'); break; }
      }
      if (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones' || tr.tipo === 'paso') {
        let prev = suelo(tr.s0 + 1, 0);
        for (let s = tr.s0 + 1.5; s < tr.s1 - 1; s += 0.5) { const h = suelo(s, 0); if (h - prev >= salto.alto) { mal.push(tr.tipo + ': escalón demasiado alto'); break; } prev = h; }
      }
      if (tr.tipo === 'grieta' || tr.tipo === 'abismo' || tr.tipo === 'rio' || tr.tipo === 'moviles' || tr.tipo === 'tirolina' || tr.tipo === 'planeo') {
        const sm = tr.tipo === 'rio' ? tr.s0 + (tr.pi[0].s + tr.pi[1].s) / 2 : (tr.s0 + tr.s1) / 2;
        const libre = lat => tr.tipo !== 'rio' || !tr.pi.some(pi => Math.hypot(sm - tr.s0 - pi.s, lat - pi.lat) < pi.r + 1.5);
        // (en el mundo pequeño, lo que ya es otra vuelta de la espiral no cuenta: es otra parte de la ruta, con su cortado)
        const otraVuelta = lat => { if (!n.mundo) return false; const q = aM(sm, lat), g = aRejilla(esc, q.x, q.z), r = esc.terreno.res, i = n.ejeCercano[Math.round(g.gj) * r + Math.round(g.gi)]; return i >= 0 && Math.abs(eje[i].s - sm) > 30; };
        if ([0, -14, 14, -25, 25, -40, 40].some(lat => libre(lat) && !otraVuelta(lat) && suelo(sm, lat) >= tr.h0 - 6)) mal.push(tr.tipo + ': se puede rodear o no es hondo');
      }
      if (tr.tipo === 'lago' && !opts.estricto) {
        let sP = tr.s0, hP = tr.h0;
        for (const pd of tr.pd) {
          if (tr.s0 + pd.s - pd.tam / 2 - sP > salto.largo || tr.h0 + pd.y - hP > salto.alto) mal.push('poza: piedra fuera de alcance');
          sP = tr.s0 + pd.s + pd.tam / 2; hP = tr.h0 + pd.y;
        }
        if (tr.s1 - sP > salto.largo || tr.h1 - hP > salto.alto) mal.push('poza: la otra orilla fuera de alcance');
      }
      if (tr.tipo === 'lago' || tr.tipo === 'nado') {
        const sm = (tr.s0 + tr.s1) / 2;
        if ([-1, 1].some(sg => suelo(sm, sg * (n.ancho + 0.5)) < tr.h0 + 3)) mal.push('poza: se puede rodear por las paredes');
        if (suelo(sm, 0) > tr.h0 - 2) mal.push('poza: poco honda');
      }
      // (con opts.estricto, los huecos y alcances se miden de verdad más abajo: estas medidas a lo largo de s no valen)
      if (tr.tipo === 'grieta' && !opts.estricto) {
        let hueco = 0;
        for (let s = tr.s0 - 3; s < tr.s1 + 3; s += 0.1) if (suelo(s, 0) < tr.h0 - 0.6) hueco += 0.1;
        if (hueco > salto.largo || hueco < 2) mal.push('grieta de ' + hueco.toFixed(1) + ' m');
      }
      if (tr.tipo === 'abismo' && !opts.estricto) {
        let sP = tr.s0, hP = tr.h0;
        for (const pl of plataformas.filter(q => q.tramo === tr).sort((a, b) => a.s - b.s)) {
          if (pl.s - pl.tam / 2 - sP > salto.largo || pl.h - hP > salto.alto) mal.push('abismo: plataforma fuera de alcance');
          sP = pl.s + pl.tam / 2; hP = pl.h;
        }
        if (tr.s1 - sP > salto.largo || tr.h1 - hP > salto.alto) mal.push('abismo: el otro borde fuera de alcance');
      }
      if ((tr.tipo === 'pilares' || tr.tipo === 'rio') && !opts.estricto) {
        let sP = tr.s0, hP = tr.h0;
        for (const pi of tr.pi) {
          if (tr.s0 + pi.s - pi.r - sP > salto.largo || tr.h0 + pi.y - hP > salto.alto) mal.push('pilares: pilar fuera de alcance');
          sP = tr.s0 + pi.s + pi.r; hP = tr.h0 + pi.y;
        }
        if (tr.s1 - sP > salto.largo || tr.h1 - hP > salto.alto) mal.push('pilares: el otro borde fuera de alcance');
      }
      if (tr.tipo === 'muro' && tr.repisas) {
        let h = tr.h0;
        for (const hr of tr.repisas) { if (hr - h > salto.alto) mal.push('muro: repisa fuera de alcance'); h = hr; }
        if (tr.h1 - h > salto.alto) mal.push('muro: lo alto fuera de alcance');
        if (suelo(tr.s1 + 1, 0) - suelo(tr.s1 - 6, 0) < (opts.estricto ? Math.min(8, tr.alto * 0.75) : 8)) mal.push('muro: la pared se sube andando');
      }
    }
    if (opts.estricto) {
      const saltos = opts.saltos || saltosPlataformas(esc, n);
      for (const j of saltos) if (j.tipo === 'grieta' && j.distancia < 1.5) mal.push('grieta: demasiado estrecha');
      for (const lista of saltos.gemas || []) for (const j of lista) if (!saltoCabe(j, n.habilidades)) mal.push(`gema: salto de ${j.distancia.toFixed(2)} m subiendo ${j.subida.toFixed(2)} m`);
      if (n.mundo && (n.gemas || []).length < 3) mal.push('faltan gemas');
      for (const j of saltos) if (!saltoCabe(j, n.habilidades)) mal.push(`${j.tipo}${j.requiere ? ' (' + j.requiere + ')' : ''}: salto de ${j.distancia.toFixed(2)} m subiendo ${j.subida.toFixed(2)} m (alcance ${SALTO.alcance(j.subida).toFixed(2)} m)`);
    }
    return [...new Set(mal)];
  }

  registrarPlantilla({ id: 'plataformas', nombre: 'Plataformas en el terreno', icono: '🍄', fijo: { tam: 640, res: 513 }, bioma: 'templado',
    desc: 'Nivel de plataformas por el propio terreno: del valle a la cumbre por una cresta, con escalones, grietas que saltar, pilares de roca, una pared con repisas y abismos que se cruzan con plataformas flotantes. Cada semilla da un nivel comprobado: se puede pasar con el salto previsto.',
    // opts (de Escenario.crear): dificultad (0–1; null = la de siempre), estricto (por defecto, sí con dificultad).
    // El bioma es el del escenario (opts.bioma); con 'templado' y sin dificultad sale el mismo nivel de siempre.
    aplicar(esc, rng, opts) {
      opts = opts || {};
      const mundo = !!opts.mundo;
      const dif = opts.dificultad == null || isNaN(+opts.dificultad) ? (mundo ? 0.5 : null) : clamp(+opts.dificultad, 0, 1);
      const estricto = opts.estricto != null ? !!opts.estricto : dif != null;
      const bioma = esc.terreno.bioma, pal = paletaPlataformas(bioma), clasico = !PALETAS_PLATAFORMAS[bioma] || bioma === 'templado';
      // Se genera y se comprueba; si algo no se puede pasar, se rehace con otra variante (misma semilla, mismo resultado siempre)
      let nivel = null, problemas = [], intento = 0, saltos = null;
      for (; intento < (estricto ? 12 : 8); intento++) {
        esc.elementos = []; esc.caminos = []; esc.terreno.materiales.fill(0);
        // (en el mundo pequeño, el valle más llano: la ruta va siempre por encima y las montañas las pone el decorado)
        generarTerreno(esc, { tipo: 'colinas', escala: 260, altura: mundo ? 4 : 10, octavas: 4 });
        nivel = nivelPlataformas(esc, rng, { dificultad: dif, mundo, habilidades: opts.habilidades, peligros: opts.peligros, forma: opts.forma });
        if (mundo) decorarMundo(esc, rng, nivel);       // montaña del centro, pueblo junto a la salida y decorado cerca
        else decorarValle(esc, rng, nivel);             // montañas, lagos, río y pueblo (lejos de la ruta)
        saltos = saltosPlataformas(esc, nivel);
        problemas = comprobarNivelPlataformas(esc, nivel, { estricto, saltos });
        if (!problemas.length) break;
      }
      const cumbre = nivel.tramos[nivel.tramos.length - 1].h1;
      if (clasico) {
        esc.terreno.hierbaAuto = esc.terreno.hierbaAuto || 0.8;
        esc.terreno.cotaNieve = 100000; // la cumbre, de hierba (no es alta montaña)
      } else {
        esc.terreno.hierbaAuto = pal.hierba;
        // en el nevado la nieve ya está pintada en la cumbre y las laderas; por encima de la cumbre del nivel (los
        // picos de las montañas del borde) sale la cima del bioma (hielo). En los demás, sin cima de nieve.
        esc.terreno.cotaNieve = pal.nieve ? Math.round(cumbre + 8) : 100000;
        if (pal.ambiente) Object.assign(esc.ambiente, pal.ambiente);
      }
      // lo que el juego necesita saber del nivel
      esc.juego = { tipo: 'plataformas', salto: Object.assign({}, SALTO), jugable: !problemas.length, intentos: intento + 1, problemas,
        recorrido: Math.round(nivel.total), desnivel: Math.round(cumbre - nivel.tramos[0].h0) };
      if (estricto) { esc.juego.salto.perdida = SALTO.perdida; esc.juego.estricto = true; }
      if (dif != null) esc.juego.dificultad = dif;
      if (!clasico) esc.juego.bioma = bioma;
      if (mundo) { esc.juego.mundo = true; esc.juego.forma = nivel.forma; esc.juego.habilidades = nivel.habilidades.slice(); esc.ambiente.niebla = Math.min(0.75, (esc.ambiente.niebla || 0.35) + 0.1); }
      Object.assign(esc.juego, rutaJuegoPlataformas(esc, nivel, saltos));
      // peligros y enemigos (mundo pequeño): se ponen con su propio azar sobre el nivel ya comprobado (no lo cambian)
      if (mundo) esc.juego.peligros = colocarPeligros(esc, nivel, saltos, { dificultad: dif, peligros: opts.peligros });
    } });

  // Mundo de plataformas: la misma plantilla con mundo: true (lo que usa el juego): salida en el pueblo y subida por los
  // tejados, forma del nivel por semilla (espiral, lago, valle, zigzag, cresta, terrazas), gemas, habilidades del mundo,
  // pasos estrechos con peligros y un gran final. opts: bioma, dificultad (por defecto 0,5), forma, habilidades, peligros
  registrarPlantilla({ id: 'mundo-plataformas', nombre: 'Mundo de plataformas', icono: '🏘', fijo: { tam: 640, res: 513 }, bioma: 'templado',
    desc: 'Una fase del juego de plataformas: sales del pueblo saltando de tejado en tejado y subes hasta la cumbre. La forma del nivel cambia con la semilla (espiral, lago, valle, zigzag, cresta o terrazas), con gemas escondidas, habilidades del mundo, enemigos y peligros en pasos estrechos. Cada semilla da un nivel comprobado.',
    aplicar(esc, rng, opts) { return PLANTILLAS.plataformas.aplicar(esc, rng, Object.assign({}, opts, { mundo: true })); } });

  // ----- Peligros y enemigos del mundo pequeño -----
  // Cada mundo estrena una clase (como las habilidades): prado patrulla, otoño + rodante, desierto + pinchos,
  // nieve + péndulo, volcán + llamarada.
  const CLASES_PELIGRO = ['patrulla', 'rodante', 'pinchos', 'pendulo', 'llamarada'];
  const FORMAS_NIVEL = ['espiral', 'lago', 'valle', 'zigzag', 'cresta', 'terrazas'];
  const ORDEN_MUNDO = { templado: 0, tropical: 0, otono: 1, desierto: 2, nevado: 3, volcanico: 4 };
  const ASPECTO_PELIGRO = {
    patrulla: { templado: 'escarabajo', tropical: 'escarabajo', otono: 'erizo', desierto: 'escorpion', nevado: 'escarabajo_hielo', volcanico: 'salamandra' },
    rodante: { templado: 'roca', tropical: 'roca', otono: 'castana', desierto: 'rodadora', nevado: 'bola_nieve', volcanico: 'roca_lava' },
    pinchos: { templado: 'madera', tropical: 'madera', otono: 'madera', desierto: 'cactus', nevado: 'hielo', volcanico: 'obsidiana' },
    pendulo: { templado: 'tronco', tropical: 'tronco', otono: 'tronco', desierto: 'tronco', nevado: 'tronco_helado', volcanico: 'hacha' },
    llamarada: { volcanico: 'fuego' }
  };
  const clasesPeligroMundo = bioma => CLASES_PELIGRO.slice(0, (ORDEN_MUNDO[bioma] != null ? ORDEN_MUNDO[bioma] : 0) + 1).filter(c => c !== 'llamarada' || bioma === 'volcanico');
  const frac = v => v - Math.floor(v);

  // Estado de un peligro en el instante t (s desde el inicio de la partida): función pura, la misma que usa el juego.
  // Devuelve { visible, activo, x, y, z, giro } (y = altura del centro; activo = hace daño; giro = ángulo de rodar o de balanceo)
  function estadoPeligro(el, t) {
    const p = el.props;
    if (p.clase === 'patrulla') {
      const mv = p.movimiento, w = 2 * Math.PI * (t / mv.periodo + (mv.fase || 0)), k = mv.amplitud * Math.sin(w);
      return { visible: true, activo: true, x: el.x + mv.eje[0] * k, y: p.suelo + mv.eje[1] * k + p.alto / 2, z: el.z + mv.eje[2] * k, giro: Math.cos(w) >= 0 ? 0 : Math.PI };
    }
    if (p.clase === 'rodante') {
      const d = p.vel * frac(t / p.periodo + (p.fase || 0)) * p.periodo;
      if (d > p.largo) return { visible: false, activo: false, x: p.puntos[0].x, y: p.puntos[0].y + p.radio, z: p.puntos[0].z, giro: 0 };
      let a = d;
      for (let k = 0; k < p.puntos.length - 1; k++) {
        const A = p.puntos[k], B = p.puntos[k + 1], L = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
        if (a <= L || k === p.puntos.length - 2) { const f = L > 0 ? Math.min(1, a / L) : 0; return { visible: true, activo: true, x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f + p.radio, z: A.z + (B.z - A.z) * f, giro: d / p.radio }; }
        a -= L;
      }
    }
    if (p.clase === 'pendulo') {
      const th = p.amplitud * Math.sin(2 * Math.PI * (t / p.periodo + (p.fase || 0)));
      return { visible: true, activo: true, x: p.pivote.x + p.plano[0] * p.largo * Math.sin(th), y: p.pivote.y - p.largo * Math.cos(th), z: p.pivote.z + p.plano[2] * p.largo * Math.sin(th), giro: th };
    }
    // pinchos y llamarada: fijos, activos todo el tiempo o según su ciclo
    const c = p.ciclo, activo = !c || frac(t / c.periodo + (c.fase || 0)) < c.fuera;
    return { visible: true, activo, x: el.x, y: p.suelo, z: el.z, giro: 0 };
  }

  // ¿Se puede evitar cada peligro? Huecos de tiempo de ≥ 1,2 s, tamaños que se saltan o un lado libre para rodear,
  // a ≥ 5 m de los bordes de los saltos obligatorios (y de los de las gemas) y a ≥ 10 m unos de otros.
  const HUECO_PELIGRO = 1.2, MARGEN_PELIGRO = 5, BORDE_PASO = 1.6;
  function comprobarPeligros(esc, lista, saltos) {
    const mal = [], ext = [];
    for (const j of (saltos || []).concat(...((saltos && saltos.gemas) || []))) ext.push(j.desde, j.hasta);
    const lejosSaltos = (x, z) => ext.every(q => Math.hypot(q.x - x, q.z - z) >= MARGEN_PELIGRO);
    const els = lista.map(pe => esc.elementos.find(e => e.id === pe.id));
    els.forEach((el, k) => {
      const p = el.props, nom = p.clase + ' ' + (k + 1);
      if (p.ciclo && (1 - p.ciclo.fuera) * p.ciclo.periodo < HUECO_PELIGRO - 1e-6) mal.push(nom + ': hueco de tiempo corto');
      const zona = p.clase === 'rodante' ? p.puntos : p.clase === 'patrulla' ? [p.a, p.b] : p.clase === 'pendulo' ? [p.pivote] : [{ x: el.x, z: el.z }];
      if (!zona.every(q => lejosSaltos(q.x, q.z))) mal.push(nom + ': junto a un salto');
      if (p.clase === 'patrulla' && (p.radio > 0.9 || p.alto > 1.2)) mal.push(nom + ': demasiado grande para saltarlo');
      if (p.clase === 'rodante' && (p.radio > 0.6 || p.periodo - p.largo / p.vel < HUECO_PELIGRO - 1e-6)) mal.push(nom + ': rueda sin hueco');
      if (p.clase === 'pinchos' && !p.ciclo && (p.fondo > 1.6 || p.alto > 1.2)) mal.push(nom + ': fijos y no se saltan');
      // los que no son patrullas, en un paso estrecho: a los lados, a anchoPaso/2 + 2…6 m, nada que pisar (vacío o pared de
      // más de 2,5 m sobre o bajo el suelo del paso)
      if (p.clase !== 'patrulla') {
        if (!p.paso) mal.push(nom + ': no está en un paso estrecho');
        else {
          const c = p.clase === 'rodante' ? p.puntos[Math.floor(p.puntos.length / 2)] : p.clase === 'pendulo' ? { x: p.pivote.x, z: p.pivote.z } : { x: el.x, z: el.z };
          const suelo = alturaEn(esc, c.x, c.z), nx = -p.paso.tz, nz = p.paso.tx;
          lados: for (const lado of [-1, 1]) for (let k = 2; k <= 6; k += 0.5) {
            const dd = p.paso.ancho / 2 + k, h = alturaEn(esc, c.x + nx * dd * lado, c.z + nz * dd * lado);
            if (Math.abs(h - suelo) < 2.5) { mal.push(nom + ': se puede rodear (a ' + k + ' m del borde del paso)'); break lados; }
          }
        }
      }
      if (p.clase === 'pendulo') { // hueco más largo en que la cabeza no cruza el centro del camino
        let libre = 0, mejor = 0;
        for (let i = 0; i < 2 * p.periodo / 0.02; i++) { const e = estadoPeligro(el, i * 0.02), lat = Math.hypot(e.x - p.pivote.x, e.z - p.pivote.z); if (lat > p.radio + 0.5) { libre += 0.02; mejor = Math.max(mejor, libre); } else libre = 0; }
        if (mejor < HUECO_PELIGRO) mal.push(nom + ': el péndulo no deja paso');
      }
    });
    for (let a = 0; a < lista.length; a++) for (let b = a + 1; b < lista.length; b++) if (Math.abs(lista[a].s - lista[b].s) < 10) mal.push('peligros ' + (a + 1) + ' y ' + (b + 1) + ' demasiado juntos');
    return mal;
  }

  function colocarPeligros(esc, n, saltos, o) {
    const d = o.dificultad == null ? 0.5 : o.dificultad, bioma = esc.terreno.bioma;
    const clases = (Array.isArray(o.peligros) ? o.peligros : clasesPeligroMundo(bioma)).filter(c => CLASES_PELIGRO.includes(c));
    const cuantos = d < 0.15 ? 0 : Math.round(1 + (d - 0.15) / 0.85 * 8);
    if (!cuantos || !clases.length) return [];
    const rng = crearAzar(hashTexto(String(esc.terreno.gen.semilla || 1) + ':peligros:' + bioma));
    const eje = n.eje, r2 = v => Math.round(v * 100) / 100;
    const en = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; const x = q.x + q.tx * f - q.tz * lat, z = q.z + q.tz * f + q.tx * lat; return { x: r2(x), y: r2(alturaEn(esc, x, z)), z: r2(z) }; };
    const ext = [];
    for (const j of saltos.concat(...(saltos.gemas || []))) ext.push(j.desde, j.hasta);
    // lo que no se puede tapar: salida, controles, meta, potenciadores, lanzadores, accesos y casas
    const OCUPA = ['inicio', 'checkpoint', 'meta', 'potenciador', 'trampolin', 'geiser', 'rampa', 'escalera', 'escalera_mano', 'andamio', 'apilado', 'casa', 'viento', 'gema'];
    const ocupados = esc.elementos.filter(e => OCUPA.includes(e.tipo));
    const libre = (x, z, m) => ext.every(q => Math.hypot(q.x - x, q.z - z) >= MARGEN_PELIGRO + (m || 0)) && ocupados.every(e => Math.hypot(e.x - x, e.z - z) >= 6 + (m || 0));
    const huecos = n.tramos.filter(tr => (tr.tipo === 'llano' || tr.tipo === 'rampa') && !tr.inicio && tr.s1 - tr.s0 >= 10);
    const ancho = s => n.perfil(Math.min(n.total - 0.01, s), 0).ancho || n.ancho;
    // Los que no se rodean (pinchos, llamaradas, péndulos, lo que rueda) van en los pasos estrechos, uno en cada uno (la
    // clase que estrena el mundo, primero); las patrullas, en los llanos y rampas anchos, hasta completar la cuenta
    const nueva = clases[clases.length - 1], pasos = n.tramos.filter(tr => tr.tipo === 'paso');
    const enPaso = tr => { const v = []; for (const c of clases) { if (c === 'patrulla') continue; if (c === 'rodante' ? tr.sube > 1 : tr.sube <= 1 && (c !== 'pendulo' || tr.variante !== 'puente')) v.push(c); } return v; };
    const infoPaso = (tr, s) => { const q = eje[Math.round(s)]; return { variante: tr.variante, ancho: tr.anchoPaso, tx: r2(q.tx), tz: r2(q.tz) }; };
    const aspectoDe = clase => (ASPECTO_PELIGRO[clase] || {})[bioma] || Object.values(ASPECTO_PELIGRO[clase])[0];
    for (let vuelta = 0; vuelta < 30; vuelta++) {
      esc.elementos = esc.elementos.filter(e => e.tipo !== 'peligro');
      const lista = [];
      let estrenada = false;
      for (const tr of pasos) {
        if (lista.length >= cuantos) break;
        const v = enPaso(tr); if (!v.length) continue;
        const clase = !estrenada && v.includes(nueva) ? nueva : v[rng.int(0, v.length - 1)];
        if (clase === nueva) estrenada = true;
        const s = (tr.s0 + tr.s1) / 2, W = tr.anchoPaso, aspecto = aspectoDe(clase), paso = infoPaso(tr, s);
        let el = null;
        if (clase === 'pinchos') { // de lado a lado del paso: se saltan (fondo ≤ 1,4 m) o se espera a que se escondan
          const q = en(s, 0), periodo = rng.range(2.4, 3.6), fijo = rng.next() < 0.4;
          el = crearElemento(esc, 'peligro', q.x, q.z, Object.assign({ clase, aspecto, ancho: r2(W + 2 * BORDE_PASO), fondo: r2(rng.range(0.8, 1.4)), alto: 0.6, suelo: q.y, anchoRuta: r2(W), paso },
            fijo ? {} : { ciclo: { periodo: r2(periodo), fuera: r2(Math.min(rng.range(0.35, 0.55), 1 - 1.4 / periodo)), fase: r2(rng.next()) } }));
          el.rotY = Math.round(Math.atan2(paso.tx, paso.tz) * 180 / Math.PI);
        } else if (clase === 'llamarada') { // tapa todo el paso: hay que esperar a que se apague
          const q = en(s, 0), periodo = rng.range(3, 4.5);
          el = crearElemento(esc, 'peligro', q.x, q.z, { clase, aspecto, radio: r2(W / 2 + BORDE_PASO), alto: r2(rng.range(3, 5)), suelo: q.y, paso,
            ciclo: { periodo: r2(periodo), fuera: r2(Math.min(rng.range(0.3, 0.45), 1 - 1.5 / periodo)), fase: r2(rng.next()) } });
        } else if (clase === 'pendulo') { // colgado de una viga que sale de la pared
          const q = en(s, 0), qq = eje[Math.round(s)], largo = rng.range(4, 4.6), periodo = rng.range(2.8, 4 - d * 0.6), lado = tr.variante === 'cornisa' ? tr.lado : 1;
          el = crearElemento(esc, 'peligro', q.x, q.z, { clase, aspecto, pivote: { x: q.x, y: r2(q.y + 1 + largo), z: q.z }, largo: r2(largo), amplitud: r2(rng.range(0.8, 1.15)),
            periodo: r2(periodo), fase: r2(rng.next()), plano: [r2(-qq.tz * lado), 0, r2(qq.tx * lado)], radio: 0.55, suelo: q.y, poste: r2(W / 2 + BORDE_PASO + 1.5), paso });
        } else if (clase === 'rodante') { // un tronco de lado a lado que baja por el paso: se salta
          const sA = tr.s1 - 1, sB = tr.s0 + 1, puntos = [en(sA, 0), en((sA + sB) / 2, 0), en(sB, 0)];
          const largo = Math.hypot(puntos[1].x - puntos[0].x, puntos[1].y - puntos[0].y, puntos[1].z - puntos[0].z) + Math.hypot(puntos[2].x - puntos[1].x, puntos[2].y - puntos[1].y, puntos[2].z - puntos[1].z);
          const vel = rng.range(2.5, 3 + d * 1.5), periodo = largo / vel + rng.range(1.6, 3.2 - d);
          el = crearElemento(esc, 'peligro', puntos[0].x, puntos[0].z, { clase, aspecto: bioma === 'nevado' ? 'tronco_helado' : bioma === 'volcanico' ? 'tronco_ardiente' : 'tronco', puntos, largo: r2(largo), radio: 0.45, ancho: r2(W + 2 * BORDE_PASO),
            vel: r2(vel), periodo: r2(periodo), fase: r2(rng.next()), suelo: puntos[0].y, paso });
        }
        if (!el) continue;
        if (comprobarPeligros(esc, [{ id: el.id, s }], saltos).length) { esc.elementos.pop(); continue; }
        lista.push({ s, el, tramo: tr });
      }
      // patrullas, en los llanos y rampas anchos
      if (clases.includes('patrulla')) for (let intentos = 0; lista.length < cuantos && intentos < cuantos * 40; intentos++) {
        const tr = huecos[rng.int(0, huecos.length - 1)], M = 4, clase = 'patrulla';
        if (!tr) break;
        const s = rng.range(tr.s0 + M, tr.s1 - M);
        if (lista.some(pe => Math.abs(pe.s - s) < 10)) continue;
        const A = ancho(s), aspecto = aspectoDe(clase);
        const L = rng.range(1.5, Math.max(1.6, Math.min(5, (tr.s1 - tr.s0) / 2 - M))), lat = rng.range(-A * 0.4, A * 0.4);
        const s0 = Math.max(tr.s0 + M, s - L), s1 = Math.min(tr.s1 - M, s + L);
        const a = en(s0, lat), b = en(s1, lat);
        if (!libre(a.x, a.z) || !libre(b.x, b.z)) continue;
        const c = en((s0 + s1) / 2, lat), dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, dl = Math.hypot(dx, dy, dz) || 1, amp = dl / 2, vel = rng.range(1.2, 1.2 + d * 1.2);
        const radio = r2(rng.range(0.45, 0.7)), alto = r2(rng.range(0.6, 1.0));
        const el = crearElemento(esc, 'peligro', c.x, c.z, { clase, aspecto, a, b, vel: r2(vel), radio, alto, suelo: r2((a.y + b.y) / 2),
          fase: r2(rng.next()), movimiento: { tipo: 'vaiven', eje: [r2(dx / dl), r2(dy / dl), r2(dz / dl)], amplitud: r2(amp), periodo: r2(2 * Math.PI * amp / vel), fase: 0 } });
        el.props.movimiento.fase = el.props.fase;
        if (comprobarPeligros(esc, [{ id: el.id, s }], saltos).length) { esc.elementos.pop(); continue; }
        lista.push({ s, el, tramo: tr });
      }
      lista.sort((a, b) => a.s - b.s);
      const out = lista.map(({ s, el }) => Object.assign({ id: el.id, clase: el.props.clase, s: Math.round(s * 10) / 10, x: el.x, y: el.props.suelo, z: el.z }, JSON.parse(JSON.stringify(el.props))));
      const pr = comprobarPeligros(esc, out, saltos);
      if (!pr.length) return out;
    }
    esc.elementos = esc.elementos.filter(e => e.tipo !== 'peligro'); // (no ha salido una colocación válida: sin peligros)
    return [];
  }

  // Alrededores del nivel de plataformas, siempre lejos de la ruta (a más de ~150 m: no abren atajos):
  // montañas en los bordes del mapa, dos lagos, un río que baja de las montañas al lago grande, un pueblo y bosques.
  function decorarValle(esc, rng, nivel) {
    const t = esc.terreno, r = t.res, p = paso(esc), m = t.tam / 2, pal = paletaPlataformas(t.bioma);
    const dR = (x, z) => { const g = aRejilla(esc, x, z), i = Math.max(0, Math.min(r - 1, Math.round(g.gi))), j = Math.max(0, Math.min(r - 1, Math.round(g.gj))); const d = nivel.distRuta[j * r + i]; return d === Infinity ? 999 : Math.sqrt(d); };
    // 1. Montañas en los bordes (crestas con ruido), que crecen hacia fuera
    const N = crearRuido(rng.int(1, 99999));
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const k = j * r + i, x = -m + i * p, z = -m + j * p;
      const d = nivel.distRuta[k] === Infinity ? 999 : Math.sqrt(nivel.distRuta[k]);
      const f = suaveEntre(0.5, 1.0, Math.max(Math.abs(x), Math.abs(z)) / m) * suaveEntre(150, 200, d);
      if (f <= 0) continue;
      const cresta = 1 - Math.abs(N.ruido(x / 170, z / 170));
      t.alturas[k] += f * f * (30 + cresta * cresta * 55 + N.fbm(x / 70, z / 70, 3) * 12);
    }
    olvidarRango(esc);
    // en las montañas, hierba donde la pendiente lo permite (la roca queda en lo empinado y en las cumbres)
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i;
      if (t.materiales[k] || nivel.distRuta[k] < 150 * 150) continue;
      const pe = pendienteIdx(esc, i, j), h = t.alturas[k];
      if (pe < 0.55 - Math.max(0, h - 60) * 0.008) t.materiales[k] = pal.ladera;
    }
    const bajo = (x, z) => alturaEn(esc, x, z) < 14;
    const dentroM = (x, z, R) => Math.abs(x) < m - R && Math.abs(z) < m - R;
    // 2. Pueblo pequeño en el valle (andaluz o europeo)
    const pueblos = [];
    const sP = buscarSitio(esc, rng, (x, z) => dentroM(x, z, 110) && dR(x, z) > 215 && bajo(x, z) && llano(esc, x, z, 30), 1500);
    if (sP) {
      const cfg = cfgPuebloPorDefecto(rng.int(1, 99999), 2);
      if (pal.pueblos) { // el estilo del bioma
        const st = rng.pick(pal.pueblos);
        Object.assign(cfg, st === 'andaluz' ? { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas' } : { style: st }, { hasWalls: false, hasMagic: false });
      } else if (rng.next() < 0.5) Object.assign(cfg, { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas', hasWalls: false, hasMagic: false });
      else Object.assign(cfg, { hasWalls: false, hasMagic: false });
      const pu = crearElemento(esc, 'pueblo', Math.round(sP.x), Math.round(sP.z), { nombre: rng.pick(['Valdehondo', 'Peñaclara', 'Riofrío', 'Villarriscos', 'Fuenteroca']), nivel: 1, cfg });
      prepararPueblo(esc, pu);
      pueblos.push(pu);
    }
    const lejosPueblo = (x, z, d) => pueblos.every(pu => Math.hypot(pu.x - x, pu.z - z) > pu.props.radio + d);
    // 3. Dos lagos en lo bajo del valle
    const lagos = [];
    for (const R of [rng.int(38, 50), rng.int(20, 28)]) {
      const sl = buscarSitio(esc, rng, (x, z) => dentroM(x, z, R * 1.6) && dR(x, z) > R * 1.4 + 160 && bajo(x, z) && lejosPueblo(x, z, R * 1.5 + 10)
        && lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.8), 1500);
      if (!sl) continue;
      const L = crearElemento(esc, 'lago', sl.x, sl.z, Object.assign({ radio: R, nombre: pal.lava ? 'Lago de lava' : R > 35 ? 'Lago del valle' : 'Charca', forma: rng.int(1, 99999) },
        pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, L);
      lagos.push(L);
    }
    // 4. Río que baja de las montañas del borde hasta el lago grande
    if (lagos[0] && !pal.lava) { // (en el volcánico no hay río de agua)
      const L = lagos[0];
      for (let intento = 0; intento < 40; intento++) {
        const a = rng.next() * Math.PI * 2, d = rng.range(m * 0.5, m * 0.9);
        const ox = Math.max(-m * 0.95, Math.min(m * 0.95, L.x + Math.cos(a) * d)), oz = Math.max(-m * 0.95, Math.min(m * 0.95, L.z + Math.sin(a) * d));
        if (alturaEn(esc, ox, oz) < alturaEn(esc, L.x, L.z) + 25) continue;
        const pts = [];
        for (let k = 0; k <= 7; k++) {
          const f = k / 7, x = ox + (L.x - ox) * f, z = oz + (L.z - oz) * f, dl = Math.hypot(L.x - ox, L.z - oz) || 1;
          const off = k > 0 && k < 7 ? N.ruido(k * 0.7, 5.3) * 40 : 0;
          pts.push({ x: x - (L.z - oz) / dl * off, z: z + (L.x - ox) / dl * off });
        }
        if (!pts.every(q => dR(q.x, q.z) > 170 && lejosPueblo(q.x, q.z, 15))) continue;
        const rio = crearCamino(esc, { tipo: 'riachuelo', ancho: 4.5, nombre: 'Río de la sierra', puntos: pts });
        ajustarTerrenoACamino(esc, rio);
        excavarLago(esc, L);
        break;
      }
    }
    // 5. Bosques y pedregales en el valle y al pie de las montañas
    const suave2 = (x, z) => { const g = aRejilla(esc, x, z); return pendienteIdx(esc, Math.round(g.gi), Math.round(g.gj)) < 0.35; };
    bosquesDonde(esc, rng, 10, (x, z) => dR(x, z) > 80 && suave2(x, z) && alturaEn(esc, x, z) < 40 && lejosPueblo(x, z, 25) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.5 + 20), g => Object.assign({ radio: g.int(25, 55), especie: g.pick(pal.especies), densidad: g.range(pal.densidad[0], pal.densidad[1]) }, pal.soto ? { sotobosque: pal.soto } : {}));
    for (let k = 0; k < 4; k++) { const s2 = buscarSitio(esc, rng, (x, z) => dR(x, z) > 50 && lejosPueblo(x, z, 20), 300); if (s2) crearElemento(esc, 'rocas', s2.x, s2.z, { radio: rng.int(10, 20), cantidad: rng.int(8, 16), tamMin: 0.8, tamMax: 3.5, semilla: rng.int(1, 9999) }); }
  }

  // Alrededores del mundo pequeño: todo cerca y a la vista (el juego devuelve al último control al caer, así que el
  // decorado ya no tiene que estar lejos de la ruta para no abrir atajos). Nada sobre la parte que se pisa: lo que se
  // pone, con su borde a más de ANCHO + 3 m del eje y siempre más bajo que la ruta de al lado.
  function decorarMundo(esc, rng, nivel) {
    const t = esc.terreno, r = t.res, p = paso(esc), m = t.tam / 2, pal = paletaPlataformas(t.bioma), A = nivel.ancho;
    const idxDe = (x, z) => { const g = aRejilla(esc, x, z); return Math.max(0, Math.min(r - 1, Math.round(g.gj))) * r + Math.max(0, Math.min(r - 1, Math.round(g.gi))); };
    const dR = (x, z) => { const d = nivel.distRuta[idxDe(x, z)]; return d === Infinity ? 999 : Math.sqrt(d); };
    // altura de la ruta más cercana (lo que se ponga cerca tiene que quedar por debajo)
    const hRuta = (x, z) => { const i = nivel.ejeCercano[idxDe(x, z)]; return i < 0 ? -Infinity : nivel.perfil(Math.min(nivel.total - 0.01, nivel.eje[i].s), 0).h; };
    const debajo = (x, z, d) => alturaEn(esc, x, z) < hRuta(x, z) - (d || 2.5);
    const dentroM = (x, z, R) => Math.abs(x) < m - R && Math.abs(z) < m - R;
    const C = nivel.centro, cumbre = nivel.tramos[nivel.tramos.length - 1].h1, q0 = nivel.eje[0], h0 = nivel.tramos[0].h0;
    const N = crearRuido(rng.int(1, 99999));
    // 1. El pueblo es el principio del camino: la salida está en una calle junto a la plaza y la calle de los tejados sale
    // de ella. El pueblo se orienta con la calle (cfg.rotation) y una de sus salidas (cfg.exits) va por ella; la ruta
    // dentro de su terreno queda reservada (props.huella de la salida, las casas, el acceso y solares a lo largo), así
    // que sus casas y árboles quedan a los lados, entre las de los tejados. Se allana a la altura de la calle, sin tocar
    // la ruta (el muro del final de la calle y lo que sigue quedan como están).
    const pueblos = [];
    const ESTILO_CASA = { andaluz: ['piedra/t07', 'tejados/t01'], european: ['piedra/t02', 'tejados/t08'], nordic: ['madera/t06', 'tejados/t02'], dwarven: ['piedra/t06', 'tejados/t10'],
      desert: ['piedra/t04', 'tejados/t09'], fortified: ['piedra/t04', 'tejados/t02'], trade: ['piedra/t02', 'tejados/t01'], swamp: ['madera/t04', 'tejados/t07'],
      oriental: ['piedra/t07', 'tejados/t03'], l2_fantasy: ['piedra/t01', 'tejados/t04'], elven: ['piedra/t09', 'tejados/t04'] };
    {
      const ux = q0.x - C.x, uz = q0.z - C.z, ul = Math.hypot(ux, uz) || 1, tr1 = nivel.tramos[1];
      // (de tamaño 2; si no cabe, por ejemplo en las formas alargadas que llenan el mapa, más pequeño)
      for (const tam of [2, 1, 0, -1]) { if (pueblos.length) break; const size = Math.max(0, tam), laxo = tam < 0, R = radioPueblo(size); // (-1: el pequeño, más cerca del borde y de la ruta)
      // candidatos: detrás de la salida (la calle sale de la plaza), girando hacia fuera del lazo si no cabe
      // (si detrás no cabe, p. ej. con la salida cerca del borde del mapa, alrededor de la salida, por los dos lados)
      for (let k = 0; k < 104 && !pueblos.length; k++) {
        const phi = k < 40 ? (k % 8) / 7 * Math.PI / 2 : ((k - 40) % 16 - 7.5) / 7.5 * Math.PI * 0.95, D = k < 40 ? 26 + Math.floor(k / 8) * 6 : 30 + Math.floor((k - 40) / 16) * 8;
        const dx = -q0.tx * Math.cos(phi) + ux / ul * Math.sin(phi), dz = -q0.tz * Math.cos(phi) + uz / ul * Math.sin(phi);
        const x = q0.x + dx * D, z = q0.z + dz * D;
        if (!dentroM(x, z, R * (laxo ? 0.35 : 0.8))) continue;
        if (nivel.eje.some(q => q.s > tr1.s1 + 25 && Math.hypot(q.x - x, q.z - z) < (size === 2 && !laxo ? R + 6 : laxo ? R * 0.6 + 6 : R * 0.8 + 6))) continue;
        const cfg = cfgPuebloPorDefecto(rng.int(1, 99999), size);
        const st = pal.pueblos ? rng.pick(pal.pueblos) : rng.pick(['andaluz', 'european']);
        Object.assign(cfg, st === 'andaluz' ? { style: 'andaluz', casas: 'andaluza', trazado: 'adosadas' } : { style: st }, { hasWalls: false, hasMagic: false, treeDensity: 40,
          rotation: Math.round(Math.atan2(q0.tz, q0.tx) * 180 / Math.PI) }); // ejes del pueblo a lo largo de la calle de los tejados
        const pu = crearElemento(esc, 'pueblo', Math.round(x), Math.round(z), { nombre: rng.pick(['Valdehondo', 'Peñaclara', 'Riofrío', 'Villarriscos', 'Fuenteroca']), nivel: 1, cfg, radio: R });
        pu.props.cfg.exits = [{ angle: anguloLocalPueblo(pu, q0.x + q0.tx * 30, q0.z + q0.tz * 30) }];
        pueblos.push(pu);
        // allanado a la altura de la calle, salvo la ruta
        const Ra = R * 0.75, mg = 10, hc = h0 - 0.3;
        for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
          const k2 = j * r + i, x2 = -m + i * p, z2 = -m + j * p, dd = Math.hypot(x2 - pu.x, z2 - pu.z);
          if (dd > Ra + mg || nivel.distRuta[k2] < (A + 3) * (A + 3)) continue;
          t.alturas[k2] = lerp(hc, t.alturas[k2], suaveEntre(Ra, Ra + mg, dd));
        }
        olvidarRango(esc);
      }
      }
      // las casas de los tejados, del estilo del pueblo
      const est = pueblos.length ? ESTILO_CASA[pueblos[0].props.cfg.style] : null;
      for (const e of esc.elementos) if (e.tipo === 'casa') {
        if (est) { e.props.pared = est[0]; e.props.cubierta = est[1]; }
        e.props.huella = [Math.round(A * 2 + 4), Math.round(e.props.fondo + 7)];
      }
      const ini = esc.elementos.find(e => e.tipo === 'inicio');
      if (ini) ini.props.huella = [Math.round(A * 2 + 4), 26];
      // solares a lo largo de la ruta dentro del terreno del pueblo (para que sus calles y casas no la pisen)
      if (pueblos.length) for (let sS = 0; sS < nivel.total; sS += 10) {
        const q = nivel.eje[Math.round(sS)];
        if (!dentroTerrenoPueblo(pueblos[0], q.x, q.z, -20)) continue;
        const so = crearElemento(esc, 'solar', Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, { huella: [Math.round(A * 2 + 6), 12], nombre: 'Calle del camino' });
        so.rotY = Math.round(Math.atan2(q.tx, q.tz) * 180 / Math.PI);
      }
    }
    const lejosPueblo = (x, z, d) => pueblos.every(pu => Math.hypot(pu.x - x, pu.z - z) > pu.props.radio + d);
    // 2. La montaña del centro del lazo, alta y de roca (su cima, «la cumbre» que se ve de lejos), a más de 40 m de la
    // ruta; y montañas en los bordes del mapa, cerca y altas, que cierran el valle
    const Rm = Math.max(30, nivel.radioFinal - A - 40), pico = cumbre + rng.range(35, 55);
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const k = j * r + i, x = -m + i * p, z = -m + j * p;
      const d = nivel.distRuta[k] === Infinity ? 999 : Math.sqrt(nivel.distRuta[k]);
      const rho = Math.hypot(x - C.x, z - C.z);
      if (rho < Rm) {
        const cresta = 1 + N.fbm(x / 35, z / 35, 3) * 0.18, u = Math.min(1, rho * cresta / Rm);
        let v = lerp(pico, t.alturas[k], Math.pow(u, 0.75)) + (1 - u) * N.crestas(x / 25, z / 25, 3) * 6;
        if (nivel.forma === 'terrazas') v = Math.min(v, cumbre + 10 + N.ruido(x / 40, z / 40) * 2); // meseta: cima llana
        const w = suaveEntre(40, 55, d);
        if (v > t.alturas[k]) t.alturas[k] = lerp(t.alturas[k], v, w);
      }
      const dP = pueblos.length ? Math.hypot(x - pueblos[0].x, z - pueblos[0].z) - pueblos[0].props.radio : 999;
      const f = suaveEntre(0.42, 0.92, Math.max(Math.abs(x), Math.abs(z)) / m) * suaveEntre(45, 80, d) * suaveEntre(15, 70, dP);
      if (f > 0) { const cr = 1 - Math.abs(N.ruido(x / 150, z / 150)); t.alturas[k] += f * Math.sqrt(f) * (40 + cr * cr * 75 + N.fbm(x / 60, z / 60, 3) * 16); }
    }
    olvidarRango(esc);
    for (let j = 1; j < r - 1; j++) for (let i = 1; i < r - 1; i++) {
      const k = j * r + i;
      if (t.materiales[k] || nivel.distRuta[k] < (A + 12) * (A + 12)) continue;
      const pe = pendienteIdx(esc, i, j), h = t.alturas[k];
      if (pe < 0.55 - Math.max(0, h - 60) * 0.008) t.materiales[k] = pal.ladera;
    }
    crearElemento(esc, 'riscos', Math.round(C.x), Math.round(C.z), { radio: Math.round(Rm * 0.8), cantidad: 10, altoMin: 5, altoMax: 16, piedra: 'auto', pendiente: true, semilla: rng.int(1, 99999), nombre: 'Riscos de la cumbre' });
    // 3. Lagos cerca de la ruta, en lo bajo (en el anillo, primero el lago grande del centro)
    const lagos = [];
    if (nivel.lagoCentro) {
      // (sin tocar el pueblo: si queda dentro del anillo, el lago se encoge; si queda muy pequeño, no se pone)
      const LC = nivel.lagoCentro, radioL = Math.min(LC.radio, ...pueblos.map(pu => Math.hypot(pu.x - LC.x, pu.z - LC.z) - pu.props.radio - 10));
      if (radioL >= 25) {
      const L = crearElemento(esc, 'lago', Math.round(LC.x), Math.round(LC.z), Object.assign({ radio: Math.round(radioL), nombre: pal.lava ? 'Mar de lava' : 'Lago grande', forma: rng.int(1, 99999) },
        pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, L);
      lagos.push(L);
      }
    }
    for (const R of [rng.int(20, 30), rng.int(12, 18)]) {
      const sl = buscarSitio(esc, rng, (x, z) => dentroM(x, z, R * 1.6) && dR(x, z) > R * 1.3 + A + 10 && dR(x, z) < R * 1.3 + A + 70 && debajo(x, z, 6)
        && lejosPueblo(x, z, R * 1.4 + 8) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > (l.props.radio + R) * 1.8) && Math.hypot(x - C.x, z - C.z) > Rm + R, 1500);
      if (!sl) continue;
      const L = crearElemento(esc, 'lago', sl.x, sl.z, Object.assign({ radio: R, nombre: pal.lava ? 'Lago de lava' : R > 22 ? 'Lago' : 'Charca', forma: rng.int(1, 99999) },
        pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, L);
      lagos.push(L);
    }
    // 4. Cascada en la montaña del centro: un salto de roca en su ladera, un arroyo que llega desde arriba y una poza al
    // pie (todo dentro del lazo; en el volcán, de lava)
    {
      const a = rng.next() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const rc = Rm * 0.62, alto = rng.range(7, 11), ancho = rng.range(3, 4.5);
      const xc = C.x + ca * rc, zc = C.z + sa * rc;
      // el salto: lo que queda por fuera del borde de la cascada, alto metros más bajo (pared vertical)
      for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
        const x = -m + i * p, z = -m + j * p, lr = (x - C.x) * ca + (z - C.z) * sa, lt = -(x - C.x) * sa + (z - C.z) * ca;
        if (lr < rc || lr > rc + 22 || Math.abs(lt) > ancho + 9) continue;
        const k = j * r + i;
        if (nivel.distRuta[k] < (A + 25) * (A + 25)) continue; // (fuera de la espiral la montaña puede quedar cerca de la ruta)
        const w = suaveEntre(ancho + 9, ancho + 3, Math.abs(lt)) * suaveEntre(rc + 22, rc + 14, lr);
        t.alturas[k] -= alto * w;
      }
      olvidarRango(esc);
      const hTop = alturaEn(esc, xc - ca * 0.8, zc - sa * 0.8), hPie = alturaEn(esc, xc + ca * 2.5, zc + sa * 2.5);
      const RP = 7, xp = C.x + ca * (rc + 2 + RP), zp = C.z + sa * (rc + 2 + RP);
      const poza = crearElemento(esc, 'lago', Math.round(xp), Math.round(zp), Object.assign({ radio: RP, nombre: pal.lava ? 'Poza de lava' : 'Poza de la cascada', forma: rng.int(1, 99999) }, pal.lago ? { color: pal.lago } : {}, pal.lava ? { lava: true } : {}));
      excavarLago(esc, poza);
      const cas = crearElemento(esc, 'cascada', Math.round(xc * 10) / 10, Math.round(zc * 10) / 10, Object.assign({ alto: Math.round((hTop - hPie + 1) * 10) / 10, ancho: Math.round(ancho * 10) / 10, color: pal.lava ? pal.lago : (pal.rio || '#2c6c7a'), nombre: 'Cascada' }, pal.lava ? { lava: true } : {}));
      cas.rotY = Math.round(Math.atan2(ca, sa) * 180 / Math.PI); // mira hacia fuera (su +z local)
      cas.y = Math.max(0, hPie - 0.5 - alturaEn(esc, cas.x, cas.z));
      if (!pal.lava) {
        const pts = []; for (let k = 0; k <= 4; k++) { const rr = rc * (0.35 + k * 0.16); pts.push({ x: C.x + ca * rr + N.ruido(k, 3) * 4 * -sa, z: C.z + sa * rr + N.ruido(k, 3) * 4 * ca }); }
        pts[pts.length - 1] = { x: xc - ca * 0.5, z: zc - sa * 0.5 };
        crearCamino(esc, { tipo: 'riachuelo', ancho: ancho * 0.8, profundidad: 0.6, nombre: 'Arroyo de la cumbre', puntos: pts });
      }
    }
    // 5. Un arroyo que baja de las montañas del borde al lago grande (en el volcán no: es de lava, sin río)
    if (lagos[0] && !pal.lava) {
      const L = lagos[0];
      for (let intento = 0; intento < 40; intento++) {
        const a = rng.next() * Math.PI * 2, d = rng.range(m * 0.4, m * 0.8);
        const ox = Math.max(-m * 0.95, Math.min(m * 0.95, L.x + Math.cos(a) * d)), oz = Math.max(-m * 0.95, Math.min(m * 0.95, L.z + Math.sin(a) * d));
        if (alturaEn(esc, ox, oz) < alturaEn(esc, L.x, L.z) + 15) continue;
        const pts = [];
        for (let k = 0; k <= 7; k++) { const f = k / 7; pts.push({ x: ox + (L.x - ox) * f, z: oz + (L.z - oz) * f }); }
        if (!pts.every(q => dR(q.x, q.z) > A + 18 && lejosPueblo(q.x, q.z, 10))) continue;
        // (al cruzar una loma el cauce se ensancha mucho: si llega a tocar la ruta o su cortado, se deshace y se prueba otro)
        const antes = t.alturas.slice();
        const rio = crearCamino(esc, { tipo: 'riachuelo', ancho: 4, nombre: 'Arroyo', puntos: pts });
        ajustarTerrenoACamino(esc, rio);
        excavarLago(esc, L);
        const cerca = (A + 14) * (A + 14);
        let toca = false;
        for (let k = 0; k < antes.length && !toca; k++) if (nivel.distRuta[k] < cerca && Math.abs(t.alturas[k] - antes[k]) > 0.05) toca = true;
        if (!toca) break;
        t.alturas.set(antes); esc.caminos = esc.caminos.filter(c => c !== rio); olvidarRango(esc);
      }
    }
    const libre = (x, z, R) => lejosPueblo(x, z, R + 6) && lagos.every(l => Math.hypot(l.x - x, l.z - z) > l.props.radio * 1.4 + R + 4) && Math.hypot(x - C.x, z - C.z) > Rm * 0.5 + R;
    const llanito = (x, z, lim) => { const g = aRejilla(esc, x, z); return pendienteIdx(esc, Math.round(g.gi), Math.round(g.gj)) < (lim || 0.5); };
    // 6. Caminos de tierra del pueblo a los lagos (por el valle, sin cruzar la ruta)
    if (pueblos.length && !pal.lava) {
      const pu = pueblos[0];
      for (const L of lagos) {
        const ang = anguloLocalPueblo(pu, L.x, L.z), sal = puntoSalidaPueblo(pu, ang);
        const pts = [];
        for (let k = 0; k <= 5; k++) { const f = k / 5, ox = N.ruido(k * 0.9, 7) * 14 * Math.sin(f * Math.PI); pts.push({ x: sal.x + (L.x - sal.x) * f * 0.85 + ox, z: sal.z + (L.z - sal.z) * f * 0.85 - ox }); }
        if (!pts.every(q => dR(q.x, q.z) > A + 8 && dentroM(q.x, q.z, 4))) continue;
        pu.props.cfg.exits.push({ angle: ang });
        crearCamino(esc, { tipo: 'tierra', ancho: 3, nombre: 'Camino del ' + (L.props.nombre || 'lago').toLowerCase(), puntos: pts });
      }
    }
    // 7. Huertos con muros de piedra y prados de trigo o flores en el valle
    const MURO = { templado: 'piedra/t05', otono: 'piedra/t01', desierto: 'piedra/t04', nevado: 'piedra/t03', volcanico: 'piedra/t06', tropical: 'piedra/t05' }[t.bioma] || 'piedra/t05';
    const cultivo = pal.hierba === 0 ? null : t.bioma === 'nevado' ? null : 'trigo';
    for (let k = 0; k < 4; k++) {
      const an = rng.range(14, 24), fo = rng.range(10, 18), R = Math.hypot(an, fo) / 2;
      const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + R + 6 && d < 120 && debajo(x, z, 3) && llanito(x, z, 0.25) && libre(x, z, R)
        && [[an / 2, fo / 2], [-an / 2, fo / 2], [an / 2, -fo / 2], [-an / 2, -fo / 2]].every(([a2, b2]) => llanito(x + a2, z + b2, 0.3)); }, 500);
      if (!s2) continue;
      if (cultivo) for (let u = -an / 2 + 2; u <= an / 2 - 2; u += 3) for (let v = -fo / 2 + 2; v <= fo / 2 - 2; v += 3) pintarVegetacion(esc, { x: s2.x + u, z: s2.z + v, radio: 2.4, tipo: k % 2 ? 'flores' : cultivo, densidad: 0.85 });
      // muro en tres lados (la entrada, abierta)
      for (const [mx, mz, largo, rot] of [[0, -fo / 2, an, 0], [0, fo / 2, an, 0], [-an / 2, 0, fo, 90]]) {
        const mu = crearElemento(esc, 'muro', Math.round((s2.x + mx) * 10) / 10, Math.round((s2.z + mz) * 10) / 10, { largo: Math.round(largo * 10) / 10, alto: 1.1, grosor: 0.55, textura: MURO, nombre: 'Muro del huerto' });
        mu.rotY = rot;
      }
    }
    if (pal.hierba !== 0) for (let k = 0; k < 10; k++) {
      const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + 30 && debajo(x, z, 3) && llanito(x, z, 0.35) && libre(x, z, 20); }, 300);
      if (s2) for (let q = 0; q < 6; q++) pintarVegetacion(esc, { x: s2.x + rng.range(-12, 12), z: s2.z + rng.range(-12, 12), radio: rng.range(5, 9), tipo: rng.pick(['flores', 'hierbaAlta', cultivo || 'flores']), densidad: rng.range(0.55, 0.9) });
    }
    // 8. Árboles, matorrales, pedregales y riscos a 10–60 m de la ruta (su borde, a más de ANCHO + 3 m), por debajo de ella
    const props = Object.assign({}, pal.soto ? { sotobosque: pal.soto } : {});
    bosquesDonde(esc, rng, 14, (x, z) => { const d = dR(x, z); return d > A + 16 && d < 66 && debajo(x, z) && llanito(x, z) && libre(x, z, 12); },
      g => Object.assign({ radio: g.int(7, 13), especie: g.pick(pal.especies), densidad: g.range(pal.densidad[0] * 1.5, pal.densidad[1] * 1.5), holgura: 2 }, props));
    bosquesDonde(esc, rng, 10, (x, z) => { const d = dR(x, z); return d > A + 10 && d < 44 && debajo(x, z) && libre(x, z, 6); },
      g => Object.assign({ radio: g.int(4, 7), especie: g.pick(pal.especies), densidad: g.range(6, 12), tamano: 0.45, altoMin: 1.5, altoMax: 3, nombre: 'Matorral' }, props));
    for (let k = 0; k < 6; k++) { const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + 13 && d < 50 && debajo(x, z) && libre(x, z, 8); }, 400); if (s2) crearElemento(esc, 'rocas', s2.x, s2.z, { radio: rng.int(5, 10), cantidad: rng.int(6, 12), tamMin: 0.6, tamMax: 2.8, semilla: rng.int(1, 9999) }); }
    for (let k = 0; k < 3; k++) { const s2 = buscarSitio(esc, rng, (x, z) => { const d = dR(x, z); return d > A + 25 && d < 70 && debajo(x, z, 4) && libre(x, z, 20); }, 400); if (s2) crearElemento(esc, 'riscos', s2.x, s2.z, { radio: rng.int(14, 22), cantidad: rng.int(2, 4), altoMin: 3, altoMax: 9, piedra: 'auto', pendiente: true, semilla: rng.int(1, 99999) }); }
    // 9. Vida junto a la ruta, en el pueblo, el valle y las cumbres (adornos, que solo se ven), según el bioma
    adornarMundo(esc, rng, nivel, { dR, debajo, libre, llanito, pueblos, lagos, C, Rm, pal });
    // y bosques en manchas por todo el valle, hasta el pie de las montañas
    bosquesDonde(esc, rng, 12, (x, z) => dR(x, z) > 60 && llanito(x, z) && libre(x, z, 25), g => Object.assign({ radio: g.int(18, 40), especie: g.pick(pal.especies), densidad: g.range(pal.densidad[0], pal.densidad[1] * 1.3) }, props));
  }

  // Adornos del mundo pequeño (elemento 'adorno', no son sólidos): nada sobre la parte que se pisa (a más de ANCHO + 2 m del
  // eje, o fuera de la ruta) ni más alto que la ruta de al lado
  function adornarMundo(esc, rng, nivel, h) {
    const { dR, debajo, libre, llanito, pueblos, lagos, C, Rm, pal } = h, A = nivel.ancho, eje = nivel.eje, bioma = esc.terreno.bioma;
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat, rot: Math.round(Math.atan2(q.tx, q.tz) * 180 / Math.PI) }; };
    const pon = (tipo, x, z, rot, props) => { const e = crearElemento(esc, 'adorno', Math.round(x * 10) / 10, Math.round(z * 10) / 10, Object.assign({ tipo, semilla: rng.int(1, 99999) }, props || {})); e.rotY = ((rot || 0) % 360 + 360) % 360; return e; };
    const enPueblo = (x, z) => pueblos.some(pu => dentroTerrenoPueblo(pu, x, z));
    // a) Junto a la ruta, en los llanos y rampas (no en el pueblo): a un lado o al otro, fuera de lo que se pisa
    const PORBIOMA = { desierto: ['cantos', 'huesos', 'cactus', 'cantos', 'murete'], volcanico: ['cantos', 'fumarola', 'cantos', 'hito', 'fumarola'],
      nevado: ['cantos', 'tronco', 'hito', 'cantos', 'valla'], otono: ['seta', 'tronco', 'cantos', 'valla', 'seta'] }[bioma] || ['cantos', 'seta', 'tronco', 'valla', 'cantos', 'murete'];
    for (const tr of nivel.tramos) {
      if (!(tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones') || tr.inicio) continue;
      for (let u = tr.s0 + 3; u < tr.s1 - 2; u += rng.range(9, 16)) {
        const lado = rng.next() < 0.5 ? 1 : -1, lat = lado * (A + rng.range(2.2, 3.5)), q = aM(u, lat);
        if (enPueblo(q.x, q.z) || !debajo(q.x, q.z, 0.3)) continue;
        const tipo = tr.cumbre && rng.next() < 0.5 ? 'hito' : rng.pick(PORBIOMA);
        pon(tipo, q.x, q.z, q.rot + (tipo === 'valla' || tipo === 'murete' || tipo === 'tronco' ? 90 : rng.int(0, 359)), { largo: Math.round(rng.range(3, 6) * 10) / 10, detalle: tipo === 'cantos' ? 2 : 1 });
      }
    }
    // en el mirador, una valla de madera a los lados de la cumbre
    const cima = nivel.tramos[nivel.tramos.length - 1];
    if (cima.forma === 'mirador') for (const lado of [-1, 1]) for (let u = cima.s0 + 4; u < cima.s1 - 4; u += 6) {
      const q = aM(u, lado * (cima.anchoCumbre + 0.6));
      if (debajo(q.x, q.z, 0.5)) pon('valla', q.x, q.z, q.rot + 90, { largo: 5.6, detalle: 1 });
    }
    // b) En el pueblo, junto a la calle de los tejados: faroles a los dos lados, tendederos y banderines entre ellos, un
    // pozo y un carro cerca de la plaza
    if (pueblos.length) {
      const pu = pueblos[0], casas = esc.elementos.filter(e => e.tipo === 'casa');
      const tejados = nivel.tramos.find(tr => tr.tipo === 'tejados');
      if (tejados) for (let u = tejados.s0 - 10; u < tejados.s1 - 2; u += 9) {
        if (u < 0) continue;
        for (const lado of [-1, 1]) { const q = aM(u, lado * (A + 1.6)); if (enPueblo(q.x, q.z)) pon('farol', q.x, q.z, q.rot, { detalle: 1 }); }
        if (rng.next() < 0.5) { const q = aM(u + 4.5, (rng.next() < 0.5 ? 1 : -1) * (A + 2.2)); if (enPueblo(q.x, q.z)) pon(rng.next() < 0.5 ? 'tendedero' : 'banderines', q.x, q.z, q.rot, { largo: 5, detalle: 2 }); }
      }
      for (const tipo of ['pozo', 'carro', 'carro']) {
        const s2 = buscarSitio(esc, rng, (x, z) => { const d = Math.hypot(x - pu.x, z - pu.z); return d > 22 && d < 55 && dR(x, z) > A + 6 && casas.every(c => Math.hypot(c.x - x, c.z - z) > 8); }, 200);
        if (s2) pon(tipo, s2.x, s2.z, rng.int(0, 359), { detalle: tipo === 'pozo' ? 1 : 2 });
      }
    }
    // c) En el valle: ruinas, cercas de madera, troncos y setas al borde de los bosques; hitos en la montaña del centro
    for (let k = 0; k < 4; k++) {
      const s2 = buscarSitio(esc, rng, (x, z) => dR(x, z) > A + 25 && llanito(x, z, 0.3) && libre(x, z, 8) && !enPueblo(x, z), 300);
      if (!s2) continue;
      const tipo = k < 2 ? 'ruina' : bioma === 'desierto' ? 'murete' : 'valla', rot = rng.int(0, 179);
      pon(tipo, s2.x, s2.z, rot, { largo: Math.round(rng.range(5, 10) * 10) / 10 });
      if (tipo === 'ruina') pon('ruina', s2.x + Math.cos(rot * Math.PI / 180) * 3, s2.z - Math.sin(rot * Math.PI / 180) * 3, rot + 90, { largo: Math.round(rng.range(3, 6) * 10) / 10, detalle: 2 });
    }
    let nBorde = 0;
    for (const b of esc.elementos.filter(e => e.tipo === 'bosque' && e.props.radio < 30)) {
      for (let k = 0; k < 2 && nBorde < 22; k++) {
        const a = rng.next() * Math.PI * 2, x = b.x + Math.cos(a) * b.props.radio * 1.05, z = b.z + Math.sin(a) * b.props.radio * 1.05;
        if (dR(x, z) < A + 4 || !debajo(x, z, 0.5)) continue;
        const tipo = bioma === 'desierto' ? 'huesos' : bioma === 'volcanico' ? 'fumarola' : rng.pick(['tronco', 'seta', 'seta']);
        pon(tipo, x, z, rng.int(0, 359), { largo: Math.round(rng.range(3, 5) * 10) / 10, detalle: 2 }); nBorde++;
      }
    }
    for (let k = 0; k < 3; k++) { const a = rng.next() * Math.PI * 2, rr = Rm * rng.range(0.1, 0.35); pon('hito', C.x + Math.cos(a) * rr, C.z + Math.sin(a) * rr, rng.int(0, 359), { detalle: 1 }); }
    // d) Lo de cada bioma por el valle: cactus y huesos en el desierto, fumarolas en el volcán
    if (bioma === 'desierto' || bioma === 'volcanico') for (let k = 0; k < 14; k++) {
      const s2 = buscarSitio(esc, rng, (x, z) => dR(x, z) > A + 8 && libre(x, z, 3) && !enPueblo(x, z) && debajo(x, z, 1), 200);
      if (s2) pon(bioma === 'desierto' ? (k % 3 ? 'cactus' : 'huesos') : (k % 2 ? 'fumarola' : 'cantos'), s2.x, s2.z, rng.int(0, 359), { detalle: k % 2 ? 2 : 1 });
    }
    // e) Matorrales en flor por el valle (bosquecillos bajos con sotobosque de flores; no en el desierto ni la lava)
    if (bioma !== 'desierto' && bioma !== 'volcanico') bosquesDonde(esc, rng, 8, (x, z) => { const d = dR(x, z); return d > A + 9 && d < 50 && debajo(x, z) && libre(x, z, 5) && !enPueblo(x, z); },
      g => ({ radio: g.int(3, 5), especie: g.pick(pal.especies), densidad: g.range(8, 14), tamano: 0.35, altoMin: 1, altoMax: 2.2, sotobosque: bioma === 'nevado' ? 'nada' : 'flores', densidadSoto: 0.9, nombre: 'Arbustos en flor' }));
  }

  registrarPlantilla({ id: 'plataformas_lago', nombre: 'Plataformas flotantes', icono: '🍄', desc: 'Lago con una cadena de plataformas flotantes que suben hasta la meta (solo plataformas).',
    tam: 512, bioma: 'tropical',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 0, color: null };
      generarTerreno(esc, { tipo: 'archipielago', escala: 160, altura: 14, octavas: 4, base: -3 });
      allanarArea(esc, -150, 0, 30, 4);
      crearElemento(esc, 'inicio', -150, 0).rotY = 90;
      let x = -120, z = 0, y = 4, dir = 0;
      const colores = ['#c0392b', '#e67e22', '#8e44ad', '#16a085', '#2980b9'];
      for (let k = 0; k < 22; k++) {
        dir += rng.range(-0.6, 0.6);
        x += Math.cos(dir) * rng.range(9, 14); z += Math.sin(dir) * rng.range(9, 14);
        y += rng.range(0.5, 2.6);
        const suelo = alturaEn(esc, x, z);
        const p = crearElemento(esc, 'plataforma', x, z, { ancho: rng.pick([5, 6, 8]), fondo: rng.pick([5, 6, 8]), grosor: 1.2, borde: rng.pick(['#5fa04a', '#7bc96f', '#e9d8a6']), color: colores[k % colores.length] });
        p.y = Math.max(1, y - Math.max(0, suelo));
        if (k % 3 === 1) { const m = crearElemento(esc, 'moneda', x, z); m.y = p.y + 2; }
      }
      const meta = crearElemento(esc, 'meta', x + 8, z, { ancho: 8, alto: 5 });
      const pf = crearElemento(esc, 'plataforma', x + 8, z, { ancho: 12, fondo: 12, grosor: 1.5, color: '#f1c40f', borde: '#ffffff' });
      pf.y = Math.max(1, y - Math.max(0, alturaEn(esc, x + 8, z)));
      meta.y = pf.y; meta.rotY = 90;
      for (let k = 0; k < 6; k++) { const s = buscarSitio(esc, rng, (xx, zz) => alturaEn(esc, xx, zz) > 1.5); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: 18, especie: 'palmera_datilera', densidad: 5 }); }
    } });

  registrarPlantilla({ id: 'islas', nombre: 'Archipiélago', icono: '🏝', desc: 'Islas tropicales con playas y palmeras.', tam: 2048, bioma: 'tropical',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 0, color: null };
      generarTerreno(esc, { tipo: 'archipielago', escala: 420, altura: 60, octavas: 6, base: -6 });
      for (let k = 0; k < 16; k++) { const s = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 3 && h < 30; }); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(20, 60), especie: 'palmera_datilera', densidad: rng.range(2, 6) }); }
      colocarPuentesNaturales(esc, rng, { cantidad: 3, estilos: ['cuerda', 'cuerda', 'piedra_enana'], prefAgua: true });
      colocarNaturalezaViva(esc, rng, { ruinas: 2, pajaros: 2, peces: 3 });
    } });

  registrarPlantilla({ id: 'montanas', nombre: 'Cordillera', icono: '🏔', desc: 'Montañas escarpadas con cumbres nevadas y un valle.', tam: 4096, bioma: 'templado',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 8, color: null };
      esc.terreno.rocaPared = 'mezcla';
      generarTerreno(esc, { tipo: 'montanas', escala: 1100, altura: 420, octavas: 7, riscos: 0.8 });
      ponerRiscosEnCumbres(esc, rng, 10, 160, 10, 45);
      for (let k = 0; k < 18; k++) { const s = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 12 && h < 150; }); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(60, 160), especie: rng.pick(['pinsapo', 'pino_pinonero']), densidad: rng.range(1.5, 4) }); }
      colocarPuentesNaturales(esc, rng, { cantidad: 3, estilos: ['piedra_enana', 'cuerda', 'hierro'], minProf: 7.5 });
      colocarNaturalezaViva(esc, rng, { ruinas: 3, pajaros: 3, luciernagas: 2, peces: 1 });
    } });

  registrarPlantilla({ id: 'desierto', nombre: 'Desierto', icono: '🏜', desc: 'Dunas, mesetas rocosas y un oasis.', tam: 2048, bioma: 'desierto',
    aplicar(esc, rng) {
      generarTerreno(esc, { tipo: 'dunas', escala: 500, altura: 50, octavas: 5 });
      const oasis = buscarSitio(esc, rng, () => true);
      if (oasis) { crearElemento(esc, 'lago', oasis.x, oasis.z, { radio: 35, color: '#2b8a8f' }); crearElemento(esc, 'bosque', oasis.x, oasis.z, { radio: 60, especie: 'palmera_datilera', densidad: 2 }); }
      for (let k = 0; k < 12; k++) { const s = buscarSitio(esc, rng, () => true); if (s) crearElemento(esc, 'bosque', s.x, s.z, { radio: rng.int(30, 80), especie: 'cactus', densidad: 0.6, rocas: 0.4 }); }
      colocarNaturalezaViva(esc, rng, { ruinas: 2, pajaros: 1, musgoBajo: true });
    } });

  registrarPlantilla({ id: 'volcan', nombre: 'Volcán', icono: '🌋', desc: 'Isla volcánica con cráter, fumarolas, grietas de lava, ceniza y roca.', tam: 2048, bioma: 'volcanico',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 3, color: null };
      generarTerreno(esc, { tipo: 'crater', escala: 300, altura: 260, octavas: 5 });
      colocarPuentesNaturales(esc, rng, { cantidad: 2, estilos: ['hierro', 'piedra_enana'], minProf: 6.5 });
      colocarNaturalezaViva(esc, rng, { volcanicos: 6, ruinas: 1, pajaros: 1, musgoBajo: true });
    } });

  // Colocación procedural inteligente de puentes colgantes y viaductos sobre ríos, estrechos de agua, desfiladeros y cañones.
  // Comprueba que ambos estribos apoyen en terreno sólido a cota similar, con hueco/agua profundo debajo y accesos transitables.
  function colocarPuentesNaturales(esc, rng, opts) {
    opts = opts || {};
    const objetivo = clamp(opts.cantidad == null ? 3 : opts.cantidad, 1, 8);
    const estilos = Array.isArray(opts.estilos) && opts.estilos.length ? opts.estilos : ['cuerda', 'piedra_enana', 'hierro'];
    const minProf = opts.minProf || 5.0;
    const minLargo = opts.minLargo || 14;
    const maxLargo = opts.maxLargo || 68;
    const puestos = [];
    const t = esc.terreno;
    const mitad = t.tam * 0.5 - 32;
    if (mitad < 26) return puestos;

    const aguaActiva = !!(t.agua && t.agua.activa);
    const nivelAgua = aguaActiva ? t.agua.nivel : -1e9;
    const pueblos = (esc.elementos || []).filter(e => e.tipo === 'pueblo');

    const libreSitio = (x, z, minSep, minCueva) => {
      const sep = minSep || 54;
      const sepCueva = minCueva == null ? 34 : minCueva;
      if (Math.abs(x) > mitad || Math.abs(z) > mitad) return false;
      for (const e of esc.elementos || []) {
        if ((e.tipo === 'puente' || e.tipo === 'puente_colgante') && Math.hypot(e.x - x, e.z - z) < sep) return false;
        if (e.tipo === 'cueva' && Math.hypot(e.x - x, e.z - z) < sepCueva) return false;
      }
      for (const pu of pueblos) {
        if (Math.hypot(pu.x - x, pu.z - z) < (pu.props.radio || 45) + 18) return false;
      }
      return true;
    };

    const nivelarEstribo = (bx, bz, yObj) => {
      const reg = regionPincel(esc, bx, bz, 3.8);
      const r = t.res, p = paso(esc), half = t.tam * 0.5;
      for (let j = reg.j0; j <= reg.j1; j++) {
        const z = -half + j * p;
        for (let i = reg.i0; i <= reg.i1; i++) {
          const x = -half + i * p;
          const d = Math.hypot(x - bx, z - bz);
          if (d >= 3.8) continue;
          const w = suave(1 - d / 3.8);
          const k = j * r + i;
          t.alturas[k] = lerp(t.alturas[k], yObj, w * 0.78);
        }
      }
      olvidarRango(esc);
    };

    const crearPuenteValidado = (cx, cz, dx, dz, largo, yDeck, etiqueta, estiloForzado) => {
      const estilo = estiloForzado || rng.pick(estilos);
      const ancho = estilo === 'piedra_enana' ? +(rng.range(3.6, 4.6)).toFixed(1) : +(rng.range(2.8, 3.6)).toFixed(1);
      const flecha = estilo === 'piedra_enana'
        ? +(clamp(largo * 0.055, 0.8, 2.2)).toFixed(1)
        : +(clamp(largo * 0.075, 1.0, 3.8)).toFixed(1);
      const halfL = largo * 0.5;
      // Enraizar suavemente ambas orillas justo a la cota de los estribos para que jamás flote ni haya escalón
      nivelarEstribo(cx + dx * (halfL + 1.3), cz + dz * (halfL + 1.3), yDeck - 0.05);
      nivelarEstribo(cx - dx * (halfL + 1.3), cz - dz * (halfL + 1.3), yDeck - 0.05);

      const nombreBase = estilo === 'piedra_enana'
        ? 'Viaducto ' + etiqueta
        : (estilo === 'hierro' ? 'Pasarela de Hierro ' + etiqueta : 'Puente Colgante ' + etiqueta);
      const el = crearElemento(esc, 'puente_colgante', Math.round(cx * 10) / 10, Math.round(cz * 10) / 10, {
        nombre: nombreBase,
        estilo,
        ancho,
        largo: Math.round(largo * 2) / 2,
        flecha,
        maderaPolyHaven: 'dark_wood',
        piedraPolyHaven: '',
        antorchas: true,
        balanceo: estilo !== 'piedra_enana',
        semilla: rng.int(1, 99999)
      });
      el.rotY = Math.round((Math.atan2(dx, dz) * 180 / Math.PI) * 10) / 10;
      el.y = Math.round((yDeck - alturaEn(esc, el.x, el.z)) * 100) / 100;
      puestos.push(el);
      return el;
    };

    // 1) Puentes sobre ríos trazados en el escenario (cruce perpendicular exacto sobre el cauce)
    const rios = (esc.caminos || []).filter(c => (esRio(c) || c.tipo === 'rio') && c.puntos && c.puntos.length >= 2);
    for (const rio of rios) {
      if (puestos.length >= objetivo) break;
      const mu = muestrearCamino(rio, 3);
      if (mu.length < 5) continue;
      const candidatosRio = [];
      for (let idxM = 2; idxM < mu.length - 2; idxM += 2) {
        const a = mu[idxM - 1], b = mu[idxM + 1];
        const tx = b.x - a.x, tz = b.z - a.z, lT = Math.hypot(tx, tz) || 1;
        const dx = -tz / lT, dz = tx / lT;
        const cx = mu[idxM].x, cz = mu[idxM].z;
        if (!libreSitio(cx, cz, 26, 14)) continue;
        const largo = clamp((rio.ancho || 7) * 1.9 + 6.5, 13, 32);
        const halfL = largo * 0.5;
        const ax = cx + dx * halfL, az = cz + dz * halfL;
        const bx = cx - dx * halfL, bz = cz - dz * halfL;
        if (!dentro(esc, ax, az) || !dentro(esc, bx, bz)) continue;
        const hA = alturaEn(esc, ax, az);
        const hB = alturaEn(esc, bx, bz);
        const hMid = alturaEn(esc, cx, cz);
        const minBank = Math.min(hA, hB);
        if (Math.abs(hA - hB) > 2.6) continue;
        if (hMid > Math.max(hA, hB) + 0.6) continue;
        const yDeck = Math.max(hA, hB, hMid) + 0.78;
        candidatosRio.push({ cx, cz, dx, dz, largo, yDeck, score: (minBank - hMid) * 2.0 - Math.abs(hA - hB) * 2.5 + 4 });
      }
      candidatosRio.sort((a, b) => b.score - a.score);
      for (const cr of candidatosRio) {
        if (puestos.length >= objetivo) break;
        if (!libreSitio(cr.cx, cr.cz, 42, 14)) continue;
        crearPuenteValidado(cr.cx, cr.cz, cr.dx, cr.dz, cr.largo, cr.yDeck, 'del Río');
      }
    }
    if (opts.soloRios || puestos.length >= objetivo) return puestos;

    // 2) Evaluador físico de vanos sobre agua, desfiladeros, cañones, acantilados y abismos
    const evaluarVano = (cx, cz, dx, dz, largo) => {
      if (largo < minLargo || largo > maxLargo) return null;
      const halfL = largo * 0.5;
      const ax = cx + dx * halfL, az = cz + dz * halfL;
      const bx = cx - dx * halfL, bz = cz - dz * halfL;
      if (!dentro(esc, ax, az) || !dentro(esc, bx, bz)) return null;
      const hA = alturaEn(esc, ax, az);
      const hB = alturaEn(esc, bx, bz);
      if (Math.abs(hA - hB) > Math.min(2.8, largo * 0.095)) return null;
      const minBank = Math.min(hA, hB);
      const maxBank = Math.max(hA, hB);
      if (aguaActiva && minBank < nivelAgua + 0.35) return null;

      // Comprobar suelo firme detrás de ambos estribos (acceso transitable)
      const hA2 = alturaEn(esc, cx + dx * (halfL + 4.0), cz + dz * (halfL + 4.0));
      const hB2 = alturaEn(esc, cx - dx * (halfL + 4.0), cz - dz * (halfL + 4.0));
      if (aguaActiva && (hA2 < nivelAgua + 0.15 || hB2 < nivelAgua + 0.15)) return null;
      if (Math.abs(hA2 - hA) > 3.2 || Math.abs(hB2 - hB) > 3.2) return null;

      // Muestrear el vano interior: exigir agua o caída real bajo el centro y cero terreno atravesando el tablero
      const yDeck = Math.max(maxBank + 0.14, aguaActiva ? nivelAgua + 1.05 : -1e9);
      const flechaMax = Math.min(3.5, largo * 0.085);
      let profMinCentro = Infinity;
      let profMaxCentro = 0;
      let sumAgua = 0;
      const pasos = 7;
      for (let s = 1; s < pasos; s++) {
        const u = s / pasos;
        const off = (u - 0.5) * largo;
        const h = alturaEn(esc, cx + dx * off, cz + dz * off);
        const yTableroU = yDeck - 4 * flechaMax * u * (1 - u);
        if (u > 0.18 && u < 0.82 && h > yTableroU - 0.85) return null;
        if (u >= 0.28 && u <= 0.72) {
          const profU = yDeck - h;
          profMinCentro = Math.min(profMinCentro, profU);
          profMaxCentro = Math.max(profMaxCentro, profU);
          if (aguaActiva && h < nivelAgua - 0.18) sumAgua++;
        }
      }
      const esCruceAgua = aguaActiva && sumAgua >= 2 && profMinCentro >= 1.5;
      const esCruceAbismo = profMinCentro >= minProf;
      if (!esCruceAgua && !esCruceAbismo) return null;

      const score = profMinCentro * 1.35 + profMaxCentro * 0.35 + (esCruceAgua ? 12 : 0) - Math.abs(hA - hB) * 3.2 - Math.abs(largo - 32) * 0.12;
      return { cx, cz, dx, dz, largo, yDeck, esCruceAgua, prof: profMinCentro, score };
    };

    // 3) Ray-march desde cada punto de depresión/agua sobre una rejilla uniforme para encontrar las dos orillas exactas
    const nGrid = 42;
    const pasoG = (mitad * 2) / nGrid;
    const candidatos = [];
    const maxRadioBusq = maxLargo * 0.62;
    const dirs = [];
    for (let k = 0; k < 6; k++) {
      const ang = (k * Math.PI) / 6;
      dirs.push([Math.sin(ang), Math.cos(ang)]);
    }

    const buscarOrilla = (ox, oz, dx, dz, hC, bajoAgua) => {
      const hObj = bajoAgua ? (nivelAgua + 0.55) : (hC + minProf * 0.88);
      for (let d = 5; d <= maxRadioBusq; d += 3.5) {
        const x = ox + dx * d, z = oz + dz * d;
        if (!dentro(esc, x, z)) return null;
        const h = alturaEn(esc, x, z);
        if (h >= hObj) {
          // Refinar unos pasos hacia atrás para apoyarse justo en el borde sólido del acantilado/orilla
          let dSol = d;
          for (let ref = 1; ref <= 2; ref++) {
            const dPrev = d - ref * 1.1;
            if (dPrev >= 4 && alturaEn(esc, ox + dx * dPrev, oz + dz * dPrev) >= hObj) dSol = dPrev;
          }
          return { d: dSol + 1.2, h: alturaEn(esc, ox + dx * (dSol + 1.2), oz + dz * (dSol + 1.2)) };
        }
      }
      return null;
    };

    for (let gj = 0; gj <= nGrid; gj++) {
      const gz = -mitad + gj * pasoG + (rng.next() - 0.5) * pasoG * 0.45;
      for (let gi = 0; gi <= nGrid; gi++) {
        const gx = -mitad + gi * pasoG + (rng.next() - 0.5) * pasoG * 0.45;
        const hC = alturaEn(esc, gx, gz);
        const bajoAgua = aguaActiva && hC < nivelAgua - 0.25;
        // Filtro ultrarrápido: o está bajo agua o está significativamente más bajo que alguno de sus vecinos cercanos
        let esDepresion = bajoAgua;
        if (!esDepresion) {
          const rCheck = Math.min(28, maxLargo * 0.48);
          const hN = alturaEn(esc, gx, gz - rCheck);
          const hS = alturaEn(esc, gx, gz + rCheck);
          const hE = alturaEn(esc, gx + rCheck, gz);
          const hO = alturaEn(esc, gx - rCheck, gz);
          if ((hN > hC + minProf * 0.7 && hS > hC + minProf * 0.7) || (hE > hC + minProf * 0.7 && hO > hC + minProf * 0.7)) {
            esDepresion = true;
          }
        }
        if (!esDepresion) continue;

        let mejorLocal = null;
        for (let k = 0; k < dirs.length; k++) {
          const [dx, dz] = dirs[k];
          const oPos = buscarOrilla(gx, gz, dx, dz, hC, bajoAgua);
          if (!oPos) continue;
          const oNeg = buscarOrilla(gx, gz, -dx, -dz, hC, bajoAgua);
          if (!oNeg) continue;
          const largo = oPos.d + oNeg.d;
          if (largo < minLargo || largo > maxLargo) continue;
          const shift = (oPos.d - oNeg.d) * 0.5;
          const cx = gx + dx * shift;
          const cz = gz + dz * shift;
          const ev = evaluarVano(cx, cz, dx, dz, largo);
          if (ev && (!mejorLocal || ev.score > mejorLocal.score)) mejorLocal = ev;
        }
        if (mejorLocal) candidatos.push(mejorLocal);
      }
    }

    candidatos.sort((a, b) => b.score - a.score);
    for (const c of candidatos) {
      if (puestos.length >= objetivo) break;
      if (!libreSitio(c.cx, c.cz, Math.max(58, c.largo * 1.5))) continue;
      const etiq = c.esCruceAgua ? 'del Estrecho' : (t.bioma === 'desierto' ? 'del Cañón' : (t.bioma === 'volcanico' ? 'del Abismo' : 'del Desfiladero'));
      crearPuenteValidado(c.cx, c.cz, c.dx, c.dz, c.largo, c.yDeck, etiq);
    }
    return puestos;
  }

  // Relieve llamativo: cañones, acantilados, desfiladeros, mesas y tepuis. Piden detalle alto (513², resMin) para que
  // las paredes queden verticales: con menos puntos serían laderas. El diálogo «Nuevo» lo propone al elegirlas.
  // Áreas de riscos en las laderas altas y empinadas (los peñascos 3D eligen dentro los sitios más empinados)
  function ponerRiscosEnCumbres(esc, rng, n, radio, altoMin, altoMax) {
    const r = rangoAlturas(esc), corte = r.min + (r.max - r.min) * 0.5;
    const puestos = [];
    for (let k = 0; k < n; k++) {
      const s = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > corte && sobreAgua(esc, x, z, 3)
        && puestos.every(p => Math.hypot(p.x - x, p.z - z) > radio * 1.5), 400);
      if (!s) continue;
      puestos.push(s);
      crearElemento(esc, 'riscos', s.x, s.z, { radio, cantidad: Math.round(radio / 12), altoMin, altoMax, piedra: 'auto', pendiente: true, semilla: rng.int(1, 99999) });
    }
  }
  function bosquesDonde(esc, rng, n, filtro, props) {
    for (let k = 0; k < n; k++) { const s = buscarSitio(esc, rng, filtro, 300); if (s) crearElemento(esc, 'bosque', s.x, s.z, props(rng)); }
  }
  function llano(esc, x, z, r) {
    const h0 = alturaEn(esc, x, z);
    return [[r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => Math.abs(alturaEn(esc, x + a, z + b) - h0) < r * 0.25);
  }
  // Colocación procedural de elementos del Plan 2: fumarolas/grietas de lava, ruinas antiguas musgosas y fauna ambiental
  function colocarNaturalezaViva(esc, rng, opts) {
    opts = opts || {};
    const aguaNiv = esc.terreno.agua && esc.terreno.agua.activa ? esc.terreno.agua.nivel : -Infinity;
    const lejosDeOtros = (x, z, sep) => (esc.elementos || []).every(e => {
      if (e.tipo === 'bosque' || e.tipo === 'fauna') return true;
      return Math.hypot(e.x - x, e.z - z) >= sep;
    });

    // 1) Fumarolas, grietas de lava y cráteres volcánicos en zonas secas/elevadas
    const nVolc = opts.volcanicos || 0;
    const estVolc = ['grieta_lava', 'fumarola', 'crater_lava', 'grieta_lava', 'fumarola'];
    for (let k = 0; k < nVolc; k++) {
      const est = estVolc[k % estVolc.length];
      const s = buscarSitio(esc, rng, (x, z) => {
        const h = alturaEn(esc, x, z);
        if (h <= aguaNiv + 3.5) return false;
        return llano(esc, x, z, est === 'crater_lava' ? 12 : 7) && lejosDeOtros(x, z, 36);
      }, 400);
      if (!s) continue;
      const el = crearElemento(esc, 'fumarola_lava', s.x, s.z, {
        nombre: est === 'crater_lava' ? 'Cráter de Magma' : (est === 'fumarola' ? 'Fumarola Sulfurosa' : 'Grieta de Lava'),
        estilo: est,
        largo: est === 'crater_lava' ? rng.int(12, 20) : rng.int(9, 18),
        ancho: est === 'fumarola' ? rng.range(2.2, 4.0) : rng.range(2.4, 4.4),
        intensidad: rng.range(1.15, 1.75),
        humo: true, cenizas: true, luz: true,
        semilla: rng.int(10, 9999)
      });
      el.rotY = Math.round(rng.range(0, 360));
    }

    // 2) Ruinas antiguas semiderruidas sobre cotas llanas/miradores
    const nRuinas = opts.ruinas || 0;
    const estRuina = ['arco_roto', 'torre_vigia', 'muralla', 'templo_ruinas'];
    const phRuina = ['medieval_blocks_05', 'stone_wall', 'rock_wall_04', 'rustic_stone_wall_02'];
    for (let k = 0; k < nRuinas; k++) {
      const est = estRuina[(k + rng.int(0, 3)) % estRuina.length];
      const s = buscarSitio(esc, rng, (x, z) => {
        const h = alturaEn(esc, x, z);
        if (h <= aguaNiv + 4.0) return false;
        return llano(esc, x, z, 11) && lejosDeOtros(x, z, 48);
      }, 450);
      if (!s) continue;
      const el = crearElemento(esc, 'ruina', s.x, s.z, {
        nombre: est === 'torre_vigia' ? 'Torre Vigía en Ruinas' : (est === 'muralla' ? 'Muralla Semiderruida' : (est === 'templo_ruinas' ? 'Santuario en Ruinas' : 'Arco Antiguo Roto')),
        estilo: est,
        ancho: rng.int(10, 16),
        alto: rng.int(7, 13),
        piedraPolyHaven: phRuina[k % phRuina.length],
        musgo: opts.musgoBajo ? rng.range(0.15, 0.45) : rng.range(0.75, 1.25),
        hiedra: !opts.musgoBajo,
        escombros: true,
        semilla: rng.int(10, 9999)
      });
      el.rotY = Math.round(rng.range(0, 360));
    }

    // 3) Bandadas de pájaros sobrevolando valles/acantilados
    for (let k = 0; k < (opts.pajaros || 0); k++) {
      const s = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > aguaNiv - 4, 200);
      if (!s) continue;
      crearElemento(esc, 'fauna', s.x, s.z, {
        nombre: 'Bandada de Aves',
        especie: 'pajaros',
        cantidad: rng.int(10, 18),
        radio: rng.int(28, 56),
        altura: rng.int(22, 42),
        velocidad: rng.range(0.85, 1.2),
        semilla: rng.int(10, 9999)
      });
    }

    // 4) Luciérnagas en zonas verdes / bosques
    for (let k = 0; k < (opts.luciernagas || 0); k++) {
      const s = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > aguaNiv + 2 && llano(esc, x, z, 8), 250);
      if (!s) continue;
      crearElemento(esc, 'fauna', s.x, s.z, {
        nombre: 'Enjambre de Luciérnagas',
        especie: 'luciernagas',
        cantidad: rng.int(14, 24),
        radio: rng.int(12, 22),
        altura: rng.range(2.2, 4.2),
        velocidad: rng.range(0.8, 1.15),
        semilla: rng.int(10, 9999)
      });
    }

    // 5) Bancos de peces bajo aguas cristalinas (lagos o costas someras)
    if (opts.peces && isFinite(aguaNiv)) {
      for (let k = 0; k < opts.peces; k++) {
        const s = buscarSitio(esc, rng, (x, z) => {
          const prof = aguaNiv - alturaEn(esc, x, z);
          return prof > 1.4 && prof < 9.0;
        }, 350);
        if (!s) continue;
        crearElemento(esc, 'fauna', s.x, s.z, {
          nombre: 'Banco de Peces',
          especie: 'peces',
          cantidad: rng.int(12, 22),
          radio: rng.int(10, 20),
          altura: 1.0,
          velocidad: rng.range(0.8, 1.25),
          semilla: rng.int(10, 9999)
        });
      }
    }
  }

  registrarPlantilla({ id: 'gran_canon', nombre: 'Gran Cañón', icono: '🏜', resMin: 513, tam: 2048, bioma: 'desierto',
    desc: 'Altiplano desértico cortado por cañones de paredes en escalones, con agujas de roca en el fondo.',
    aplicar(esc, rng) {
      esc.terreno.cotaNieve = 100000;   // las cimas son del mismo suelo que el llano (no roca ni nieve)
      generarTerreno(esc, { tipo: 'canones', escala: 650, altura: 120, octavas: 5 });
      const r = rangoAlturas(esc);
      bosquesDonde(esc, rng, 10, (x, z) => alturaEn(esc, x, z) > r.max - 30 && llano(esc, x, z, 20), g => ({ radio: g.int(30, 70), especie: 'cactus', densidad: 0.5, rocas: 0.5 }));
      bosquesDonde(esc, rng, 6, (x, z) => alturaEn(esc, x, z) < r.min + 15 && llano(esc, x, z, 10), g => ({ radio: g.int(15, 30), especie: 'palmera_datilera', densidad: 1.2 }));
      colocarPuentesNaturales(esc, rng, { cantidad: 3, estilos: ['cuerda', 'cuerda', 'piedra_enana'], minProf: 8.0 });
      colocarNaturalezaViva(esc, rng, { ruinas: 3, pajaros: 2, musgoBajo: true });
      const v = buscarSitio(esc, rng, (x, z) => alturaEn(esc, x, z) > r.max - 25 && llano(esc, x, z, 15), 400);
      if (v) crearElemento(esc, 'camara', v.x, v.z, {});
    } });
  registrarPlantilla({ id: 'costa_acantilados', nombre: 'Costa de acantilados', icono: '🌊', resMin: 513, tam: 2048, bioma: 'templado',
    desc: 'Tierra que cae en vertical al mar, calas al pie de las paredes y farallones de roca en el agua.',
    aplicar(esc, rng) {
      esc.terreno.agua = { activa: true, nivel: 0, color: null };
      generarTerreno(esc, { tipo: 'acantilados', escala: 520, altura: 70, octavas: 5 });
      bosquesDonde(esc, rng, 14, (x, z) => alturaEn(esc, x, z) > 30 && llano(esc, x, z, 25), g => ({ radio: g.int(40, 110), especie: g.pick(['pino_pinonero', 'pinsapo']), densidad: g.range(1.2, 3) }));
      colocarPuentesNaturales(esc, rng, { cantidad: 3, estilos: ['piedra_enana', 'cuerda'], prefAgua: true });
      colocarNaturalezaViva(esc, rng, { ruinas: 3, pajaros: 3, peces: 2 });
      const v = buscarSitio(esc, rng, (x, z) => { const h = alturaEn(esc, x, z); return h > 25 && [[30, 0], [-30, 0], [0, 30], [0, -30]].some(([a, b]) => alturaEn(esc, x + a, z + b) < 0); }, 2000);
      if (v) crearElemento(esc, 'camara', v.x, v.z, {});
    } });
  registrarPlantilla({ id: 'desfiladeros', nombre: 'Desfiladeros', icono: '⛰', resMin: 513, tam: 2048, bioma: 'templado',
    desc: 'Montañas con crestas cortadas por gargantas estrechas y profundas de paredes verticales.',
    aplicar(esc, rng) {
      esc.terreno.rocaPared = 'mezcla';
      generarTerreno(esc, { tipo: 'desfiladero', escala: 700, altura: 240, octavas: 6, riscos: 0.7 });
      ponerRiscosEnCumbres(esc, rng, 8, 90, 6, 26);
      const r = rangoAlturas(esc);
      bosquesDonde(esc, rng, 16, (x, z) => alturaEn(esc, x, z) < r.min + (r.max - r.min) * 0.45 && llano(esc, x, z, 20), g => ({ radio: g.int(40, 120), especie: g.pick(['pinsapo', 'liquidambar']), densidad: g.range(1.5, 3.5) }));
      colocarPuentesNaturales(esc, rng, { cantidad: 4, estilos: ['piedra_enana', 'cuerda', 'hierro'], minProf: 9.0 });
      colocarNaturalezaViva(esc, rng, { ruinas: 3, pajaros: 2, luciernagas: 2 });
    } });
  registrarPlantilla({ id: 'valle_mesas', nombre: 'Valle de las mesas', icono: '🗿', resMin: 513, tam: 2048, bioma: 'desierto',
    desc: 'Llanura roja con mesas de paredes verticales en terrazas y agujas de roca sueltas.',
    aplicar(esc, rng) {
      esc.terreno.cotaNieve = 100000;   // las cimas son del mismo suelo que el llano (no roca ni nieve)
      generarTerreno(esc, { tipo: 'mesas', escala: 600, altura: 70, octavas: 5 });
      bosquesDonde(esc, rng, 12, (x, z) => alturaEn(esc, x, z) < 12 && llano(esc, x, z, 15), g => ({ radio: g.int(30, 80), especie: 'cactus', densidad: 0.5, rocas: 0.6 }));
      colocarPuentesNaturales(esc, rng, { cantidad: 2, estilos: ['cuerda', 'piedra_enana'], minProf: 7.5 });
      colocarNaturalezaViva(esc, rng, { ruinas: 3, pajaros: 2, musgoBajo: true });
    } });
  registrarPlantilla({ id: 'tepuis', nombre: 'Tepuis', icono: '🗻', resMin: 513, tam: 4096, bioma: 'tropical',
    desc: 'Selva con mesetas gigantes de paredes verticales de cientos de metros.',
    aplicar(esc, rng) {
      esc.terreno.cotaNieve = 100000;   // las cimas son del mismo suelo que el llano (no roca ni nieve)
      generarTerreno(esc, { tipo: 'tepuis', escala: 1200, altura: 320, octavas: 5 });
      bosquesDonde(esc, rng, 24, (x, z) => alturaEn(esc, x, z) < 40 && llano(esc, x, z, 25), g => ({ radio: g.int(60, 160), especie: 'palmera_datilera', densidad: g.range(1.5, 3.5) }));
      colocarPuentesNaturales(esc, rng, { cantidad: 3, estilos: ['cuerda', 'cuerda', 'piedra_enana'], minProf: 9.0, maxLargo: 96 });
      colocarNaturalezaViva(esc, rng, { ruinas: 2, pajaros: 3, luciernagas: 2 });
    } });

  // Crea un escenario a partir de una plantilla
  function crear(opts) {
    opts = opts || {};
    const pl = PLANTILLAS[opts.plantilla || 'vacio'] || PLANTILLAS.vacio;
    const semilla = opts.semilla || Math.floor(Math.random() * 99999) + 1;
    // pl.fijo: tamaño y detalle que la plantilla necesita sí o sí (el nivel de plataformas: sus saltos se miden en la rejilla)
    if (pl.fijo) opts = Object.assign({}, opts, pl.fijo);
    const res = opts.res || pl.resMin;   // pl.resMin: detalle que la plantilla pide si no se elige otro
    const esc = crearVacio(Object.assign({}, opts, { res, semilla, tam: opts.tam || pl.tam || 1024, bioma: opts.bioma || pl.bioma || 'templado', plantilla: pl.id }));
    esc.terreno.gen.semilla = semilla;
    pl.aplicar(esc, crearAzar(semilla * 31 + 7), opts);
    if (opts.nombre) esc.nombre = opts.nombre; else esc.nombre = pl.disenado ? pl.nombre : pl.nombre + ' ' + semilla; // los diseñados no dependen de la semilla
    return esc;
  }

  // ---------------------------------------------------------------------------
  // 9. Guardado: a objeto JSON y de vuelta
  // ---------------------------------------------------------------------------
  function serializar(esc, opts) {
    opts = opts || {};
    const o = Object.assign({}, esc);
    o.terreno = Object.assign({}, esc.terreno, { alturas: f32ABase64(esc.terreno.alturas), materiales: bytesABase64(esc.terreno.materiales),
      vegetacion: esc.terreno.vegetacion ? bytesABase64(esc.terreno.vegetacion) : undefined });
    o.caminos = copiaProfunda(esc.caminos);
    o.elementos = copiaProfunda(esc.elementos);
    o.glbs = {};
    for (const [k, v] of Object.entries(esc.glbs || {})) {
      o.glbs[k] = { nombre: v.nombre, tam: v.tam || 0 };
      if (opts.modelos && opts.modelos[k]) o.glbs[k].bytes = opts.modelos[k];
    }
    o.actualizado = new Date().toISOString();
    return o;
  }

  function deserializar(o) {
    if (typeof o === 'string') o = JSON.parse(o);
    if (!o || o.format !== FORMATO) throw new Error('No es un archivo de escenario (format = "' + FORMATO + '")');
    if ((o.version | 0) > VERSION) throw new Error('El escenario es de una versión más nueva (' + o.version + ')');
    const esc = crearVacio({ tam: o.terreno.tam, res: o.terreno.res, id: o.id });
    Object.assign(esc, copiaProfunda(Object.assign({}, o, { terreno: undefined, glbs: undefined })));
    const t = o.terreno;
    Object.assign(esc.terreno, copiaProfunda(Object.assign({}, t, { alturas: undefined, materiales: undefined, vegetacion: undefined })));
    const n = t.res * t.res;
    esc.terreno.alturas = typeof t.alturas === 'string' ? base64AF32(t.alturas) : new Float32Array(t.alturas || n);
    esc.terreno.materiales = typeof t.materiales === 'string' ? base64ABytes(t.materiales) : new Uint8Array(t.materiales || n);
    esc.terreno.vegetacion = typeof t.vegetacion === 'string' ? base64ABytes(t.vegetacion) : new Uint8Array(n);
    if (esc.terreno.alturas.length !== n || esc.terreno.materiales.length !== n || esc.terreno.vegetacion.length !== n) throw new Error('El terreno no tiene el tamaño esperado');
    esc.terreno.agua = Object.assign({ activa: false, nivel: 0, color: null }, t.agua || {});
    esc.ambiente = Object.assign(crearVacio().ambiente, o.ambiente || {});
    esc.ambiente.fotorrealismo = normalizarFotorrealismo(o.ambiente && o.ambiente.fotorrealismo);
    esc.enlaces = Object.assign({ rpgBase: RPG_BASE }, o.enlaces || {});
    esc.caminos = (o.caminos || []).map(c => Object.assign({ tramos: [], barreras: [] }, c)); esc.elementos = o.elementos || [];
    esc.glbs = {};
    const modelos = {};
    for (const [k, v] of Object.entries(o.glbs || {})) { esc.glbs[k] = { nombre: v.nombre, tam: v.tam || 0 }; if (v.bytes) modelos[k] = v.bytes; }
    // nextId seguro aunque el archivo venga editado a mano
    let max = esc.nextId | 0;
    for (const e of esc.elementos.concat(esc.caminos)) { const m = /_(\d+)$/.exec(e.id || ''); if (m) max = Math.max(max, +m[1] + 1); }
    esc.nextId = max;
    return { escenario: esc, modelos };
  }

  // Cambia la resolución o el tamaño del terreno remuestreando alturas y materiales
  function remuestrear(esc, res, tam) {
    const t = esc.terreno;
    tam = tam || t.tam; res = res || t.res;
    const viejo = { terreno: { tam: t.tam, res: t.res, alturas: t.alturas, materiales: t.materiales } };
    const nh = new Float32Array(res * res), nm = new Uint8Array(res * res), nv = new Uint8Array(res * res);
    const vv = t.vegetacion || new Uint8Array(t.res * t.res);
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const x = -tam / 2 + i * tam / (res - 1), z = -tam / 2 + j * tam / (res - 1);
      if (dentro(viejo, x, z)) {
        nh[j * res + i] = alturaEn(viejo, x, z);
        const g = aRejilla(viejo, x, z);
        nm[j * res + i] = t.materiales[Math.round(g.gj) * t.res + Math.round(g.gi)];
        nv[j * res + i] = vv[Math.round(g.gj) * t.res + Math.round(g.gi)];
      } else nh[j * res + i] = alturaEn(viejo, x, z);
    }
    t.tam = tam; t.res = res; t.alturas = nh; t.materiales = nm; t.vegetacion = nv;
    return esc;
  }

  const CLIMAS = [
    ['despejado', 'Despejado'],
    ['lluvia', 'Lluvia'],
    ['tormenta', 'Tormenta eléctrica'],
    ['nieve', 'Nieve'],
    ['polvo', 'Polvo / arena'],
    ['ceniza', 'Ceniza volcánica'],
    ['luciernagas', 'Polen / luciérnagas']
  ];

  const API = {
    FORMATO, VERSION, RPG_BASE, CLIMAS, nivelPlataformas, decorarMundo, comprobarNivelPlataformas, estadoPeligro, comprobarPeligros, CLASES_PELIGRO, saltosPlataformas, rutaJuegoPlataformas, saltoCabe, requiereSalto, HABILIDADES, HABILIDADES_MUNDO, SALTO, BIOMAS_PLATAFORMAS, PALETAS_PLATAFORMAS, MATERIALES, MATERIAL_PIEDRA, ROCAS_PARED, piedraPared, riscosEnLaderas, perfilEscalones, BIOMAS, TIPOS, GRUPOS, PLANTILLAS, TIPOS_TERRENO, TIPOS_CAMINO, ESPECIES, ESTILOS_PUEBLO, CASAS_PUEBLO, ARBOLES_GLB, ARBOLES_EZ, MEZCLA_BIOMA, registrarArbolGlb,
    mulberry32, crearAzar, crearRuido, hashTexto, clamp, lerp,
    registrarTipo, registrarPlantilla, leerRuta, escribirRuta, cfgPuebloPorDefecto, radioPueblo,
    crearVacio, crear, generarTerreno, paso, idx, xDe, aRejilla, dentro, alturaEn, sueloEn, pendienteIdx, rangoAlturas, rangoCache, olvidarRango,
    materialAuto, materialEn, esculpir, pintar, allanarArea, adaptarTerrenoPueblo, caida,
    PRADERA, VEG_NADA, codVegetacion, decodVegetacion, vegetacionEn, pintarVegetacion,
    TIPOS_BARRERA, LADOS, largoCamino, enTramo, superficieEn, proyectarEnCamino, caminoEn,
    crearCamino, muestrearCamino, rasante, ajustarTerrenoACamino, materialCamino, distanciaACamino,
    dentroTerrenoPueblo, atravesarPueblo,
    PUENTES, excavarLago, crucesCaminoRio, ajustarPuenteACamino, ponerPuentes, puentesDeCamino, terraplenesPuentes, puntoEnD, aguaEn, alturaCalzadaEn,
    esRio, profundidadRio, nivelesRio, mitadTerrenoPueblo, puntoSalidaPueblo, anguloLocalPueblo, conectarCaminosPueblo,
    crearElemento, buscarElemento, buscarCamino, quitar, duplicarElemento, radioElemento, prepararPueblo, copiaProfunda,
    generarBovedasCueva, aplicarEstiloMoriaCueva, obtenerBovedasCueva, calcularEspinaCueva, calcularColumnasCueva, calcularPuentesCueva, esSueloAbismo, orientarCuevaEnLadera, envolverCuevaConMontana, colocarPuentesNaturales,
    FOTORREALISMO_DEFECTO, normalizarFotorrealismo,
    serializar, deserializar, remuestrear, bytesABase64, base64ABytes
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else raiz.Escenario = API;
})(typeof window !== 'undefined' ? window : globalThis);

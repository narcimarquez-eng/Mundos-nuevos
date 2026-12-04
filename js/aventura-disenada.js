// El Valle de Montemayor — escenario DISEÑADO para el juego de aventura y exploración.
//
// No es un escenario aleatorio: el relieve, el pueblo, el lago, las sendas, los recados y cada coleccionable
// están colocados a mano, como un diseñador de niveles, y el azar solo pone el detalle (qué árbol cae dónde).
// La misma semilla da siempre el mismo valle.
//
// Lectura del nivel (metros, x a la derecha, z hacia el sur; el terreno va de -512 a 512):
//
//                       z = -512
//          ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·
//                    ▲ CUMBRE (90, -290), ~170 m
//                   /   ermita de Montemayor + el Ermitaño
//                  /    nace el Arroyo de la Ermita
//                 /
//        CRESTA  /  ← la Vereda del Ermitaño sube por aquí
//               /
//    MIRADOR (-30, 40), ~70 m: el molino y Rosario
//           /        \
//          /          \  Senda del Lago
//   PUEBLO (-210,170)   \
//   Montemayor,          LAGO (250, 240), r 105
//   plaza + ayuntamiento  · ISLA (300, 208): la campana
//                       z = +512
//
// El recorrido previsto: naces en la plaza → Curro te manda buscar 6 caracolas a la orilla del lago →
// Rosario, en el molino, te da la cometa (planeador) → planeas desde la cresta hasta la isla por la campana →
// subes a la cumbre y la cuelgas en la ermita. Las 5 gemas están escondidas fuera de ese camino.
//
// Funciona en el navegador (después de escenario-core.js: amplía window.Escenario) y en Node (require).
(function (raiz) {
  'use strict';
  const E = (typeof module !== 'undefined' && module.exports) ? require('./escenario-core.js') : raiz.Escenario;
  const { clamp, lerp } = E;

  // ---------------------------------------------------------------------------
  // 1. Tipo de elemento nuevo: personaje con el que se habla
  // ---------------------------------------------------------------------------
  // El escenario solo guarda quién es, qué pide y qué da; la lógica del recado la lleva el juego
  // (js/juego-aventura.js) buscando los elementos por su prop `recado`.
  E.registrarTipo({
    id: 'npc', nombre: 'Personaje', icono: '🧑‍🌾', grupo: 'rpg',
    props: {
      modelo: '', alturaObjetivo: 1.75, color: '#e8c39e',
      dialogo: '¡Buenos días!',          // lo que dice si no tiene recado pendiente
      recado: '',                         // id del recado del juego ('' = solo charla)
      pide: '', cantidad: 0,              // qué hay que traerle y cuántas
      peticion: '', entrega: '',          // lo que dice al encargarlo y al cobrarlo
      da: '',                             // recompensa: 'planeador', 'tirolina', 'final'…
      mira: 0                             // grados: hacia dónde mira en reposo (rotY manda)
    },
    campos: [
      { k: 'modelo', n: 'Modelo', t: 'modelo', grupo: 'personajes' },
      { k: 'alturaObjetivo', n: 'Altura (m)', t: 'num', min: 0.3, max: 6, paso: 0.05 },
      { k: 'dialogo', n: 'Qué dice', t: 'texto' },
      { k: 'recado', n: 'Id del recado', t: 'texto' },
      { k: 'peticion', n: 'Lo que pide', t: 'texto' },
      { k: 'pide', n: 'Qué hay que traerle', t: 'texto' },
      { k: 'cantidad', n: 'Cuántas', t: 'num', min: 0, max: 99, paso: 1 },
      { k: 'entrega', n: 'Lo que dice al cobrarlo', t: 'texto' },
      { k: 'da', n: 'Recompensa', t: 'texto' },
      { k: 'color', n: 'Color (si no hay modelo)', t: 'color' }
    ]
  });

  // ---------------------------------------------------------------------------
  // 2. Sitios del valle (el diseño, en metros)
  // ---------------------------------------------------------------------------
  const SITIOS = {
    pueblo:  { x: -210, z: 170 },
    mirador: { x: -30,  z: 40 },
    cumbre:  { x: 90,   z: -290 },
    lago:    { x: 250,  z: 240, radio: 105 },
    isla:    { x: 284,  z: 212, radio: 16 }   // bien dentro del lago: no se puede vadear, solo llegar planeando
  };
  // La cresta por la que sube la vereda: del mirador a la cumbre
  const CRESTA = [
    { x: -30, z: 40 }, { x: 5, z: -20 }, { x: 25, z: -85 }, { x: 55, z: -150 }, { x: 75, z: -215 }, { x: 90, z: -275 }
  ];

  const h = (esc, x, z) => E.alturaEn(esc, x, z);

  // Perfil de rasante con la cuesta limitada, como se traza una carretera de montaña: la altura del camino
  // no puede cambiar más de `maxPend` metros por metro recorrido, así que las lazadas quedan parejas y sin
  // escalones donde el trazado pasa cerca de sí mismo. Se le pasa a ajustarTerrenoACamino como `perfil`.
  function cuestaLimitada(maxPend) {
    let yPrev = null, dPrev = 0;
    return (d, ras) => {
      if (yPrev == null) { yPrev = ras; dPrev = d; return ras; }
      const lim = maxPend * Math.max(0.1, d - dPrev);
      const y = clamp(ras, yPrev - lim, yPrev + lim);
      yPrev = y; dPrev = d;
      return y;
    };
  }

  // ---------------------------------------------------------------------------
  // 3. Relieve modelado a mano
  // ---------------------------------------------------------------------------
  // La semilla del relieve es fija: el valle es un diseño, no un sorteo. La semilla del escenario solo
  // decide el detalle del decorado (qué árbol cae dónde).
  const SEMILLA_RELIEVE = 20261204;

  function modelarValle(esc) {
    // Base: colinas suaves, sin mar
    E.generarTerreno(esc, { tipo: 'colinas', escala: 300, altura: 26, octavas: 5, base: 6, semilla: SEMILLA_RELIEVE });
    esc.terreno.agua = { activa: false, nivel: 0, color: null };

    // La montaña del Ermitaño: tres pinceladas, de la falda a la aguja de la cumbre
    const C = SITIOS.cumbre;
    E.esculpir(esc, { modo: 'subir', x: C.x, z: C.z, radio: 300, fuerza: 78 });
    E.esculpir(esc, { modo: 'subir', x: C.x, z: C.z, radio: 125, fuerza: 46 });
    E.esculpir(esc, { modo: 'subir', x: C.x, z: C.z, radio: 48, fuerza: 17 });

    // La cresta: una espina transitable del mirador a la cumbre (si no, la ladera es un muro)
    for (let k = 0; k < CRESTA.length; k++) {
      const p = CRESTA[k], f = 1 - k / CRESTA.length;      // más abultada abajo, donde la falda no llega
      E.esculpir(esc, { modo: 'subir', x: p.x, z: p.z, radio: 95, fuerza: 9 + 11 * f });
    }
    // El mirador del molino: un balcón llano sobre el valle
    E.esculpir(esc, { modo: 'subir', x: SITIOS.mirador.x, z: SITIOS.mirador.z, radio: 110, fuerza: 11 });

    // La cuenca del lago
    const L = SITIOS.lago;
    E.esculpir(esc, { modo: 'bajar', x: L.x, z: L.z, radio: 215, fuerza: 24 });

    // Suavizado general: quita los escalones que dejan los pinceles
    for (const p of [C, SITIOS.mirador, L].concat(CRESTA)) {
      E.esculpir(esc, { modo: 'suavizar', x: p.x, z: p.z, radio: 150, fuerza: 0.7 });
    }
    // La vega entre el pueblo y el lago no puede ser una mesa de billar: dos lomas suaves y una vaguada
    // que la cruza le dan sitios donde esconder cosas y algo que mirar desde el mirador.
    E.esculpir(esc, { modo: 'subir', x: -60, z: 300, radio: 150, fuerza: 14 });
    E.esculpir(esc, { modo: 'subir', x: 120, z: 380, radio: 130, fuerza: 11 });
    E.esculpir(esc, { modo: 'bajar', x: 40, z: 190, radio: 120, fuerza: 7 });
    E.esculpir(esc, { modo: 'subir', x: -340, z: -120, radio: 190, fuerza: 22 });   // loma del encinar, al noroeste
    E.esculpir(esc, { modo: 'suavizar', x: 0, z: 240, radio: 260, fuerza: 0.5 });
    // La vega del pueblo, llana
    E.allanarArea(esc, SITIOS.pueblo.x, SITIOS.pueblo.z, 150, null, 60);
    // Riscos de roca en las laderas altas y empinadas de la montaña
    E.riscosEnLaderas(esc, 0.42, SEMILLA_RELIEVE);
  }

  // ---------------------------------------------------------------------------
  // 4. La plantilla
  // ---------------------------------------------------------------------------
  E.registrarPlantilla({
    id: 'aventura', nombre: 'Aventura · Valle de Montemayor', icono: '🪁', disenado: true,
    tam: 1024, resMin: 257, bioma: 'templado',
    desc: 'Valle diseñado a mano para explorar a pie: pueblo andaluz con su plaza, el molino del mirador, una cresta ' +
      'que sube a la cumbre con la ermita de Montemayor, un lago con una isla a la que solo se llega planeando con la ' +
      'cometa, arroyo con puentes, caracolas que recoger, gemas escondidas y tres personajes con sus recados.',
    aplicar(esc, rng) {
      esc.ambiente.hora = 9.4;            // mañana: sombras largas sobre la vega
      esc.ambiente.niebla = 0.22;
      esc.ambiente.nubes = 0.32;
      esc.ambiente.viento = 0.45;         // se nota en la hierba y en la cometa
      esc.terreno.hierbaAuto = 0.72;
      esc.terreno.rocaPared = 'estratos';
      esc.terreno.cotaNieve = 100000;     // 168 m no son alta montaña: la cumbre es roca y pasto, no nieve

      modelarValle(esc);
      const C = SITIOS.cumbre, M = SITIOS.mirador, L = SITIOS.lago, P = SITIOS.pueblo;

      // ------------------------------------------------------------------
      // Orden de construcción (importa): primero el relieve y las explanadas, luego el agua y,
      // al final, los caminos. Si se excava un camino antes de allanar algo que lo pisa, queda un escalón.
      // ------------------------------------------------------------------

      // --- El pueblo y su vega llana (sin río interno: el agua la pone el arroyo) ---
      const cfg = E.cfgPuebloPorDefecto(4217, 4);
      Object.assign(cfg, {
        style: 'andaluz', casas: 'andaluza', trazado: 'adosadas', houseDensity: 95, maxFloors: 2,
        hasWalls: false, hasRiver: false, hasMagic: false, specialCount: 0, puestos: true,
        treeDensity: 45, relief: 0, rotation: 0, terrainType: 'plains', time: 'day'
      });
      const pueblo = E.crearElemento(esc, 'pueblo', P.x, P.z, { nombre: 'Montemayor', nivel: 1, cfg });
      E.prepararPueblo(esc, pueblo);

      // --- Las dos explanadas de los edificios, antes que nada más ---
      const dAyto = 52;
      E.allanarArea(esc, C.x, C.z, 30, null, 20);                        // atrio de la ermita, en la cumbre
      E.allanarArea(esc, P.x + dAyto, P.z, 34, h(esc, P.x, P.z), 18);    // solar del ayuntamiento, en la plaza

      // --- El arroyo: nace bajo la cumbre y desemboca en el lago (siempre cuesta abajo) ---
      const arroyo = E.crearCamino(esc, {
        nombre: 'Arroyo de la Ermita', tipo: 'riachuelo', ancho: 4.5,
        puntos: [
          { x: 135, z: -235 }, { x: 160, z: -160 }, { x: 170, z: -80 }, { x: 196, z: 0 },
          { x: 214, z: 80 }, { x: 232, z: 150 }, { x: 246, z: 186 }
        ]
      });
      E.ajustarTerrenoACamino(esc, arroyo);

      // --- El lago, su orilla de arena y la isla de la campana ---
      const lago = E.crearElemento(esc, 'lago', L.x, L.z, { nombre: 'Lago de la Isla', radio: L.radio, forma: 7391 });
      E.excavarLago(esc, lago);
      // La isla va descentrada a propósito: el nivel del agua se mide en el centro del lago, así que
      // levantar tierra aquí no sube el agua.
      const I = SITIOS.isla;
      const aguaLago = h(esc, L.x, L.z) + lago.props.nivel;   // cota del agua que dejó excavarLago
      E.esculpir(esc, { modo: 'subir', x: I.x, z: I.z, radio: I.radio + 14, fuerza: (aguaLago - h(esc, I.x, I.z)) + 7 });
      E.esculpir(esc, { modo: 'suavizar', x: I.x, z: I.z, radio: I.radio + 18, fuerza: 0.6 });
      // El agua del lago se mide en su centro: si el pincel de la isla lo hubiera rozado, el lago entero
      // subiría. Se vuelve a fijar el nivel a la cota de antes.
      lago.props.nivel = Math.round((aguaLago - h(esc, L.x, L.z)) * 100) / 100;
      // La isla no puede ser un cono de barro: se le hace una meseta arriba, se le pinta césped con su
      // orla de arena y se le ponen dos pinos y unas piedras, que es lo que se ve desde la cresta.
      E.allanarArea(esc, I.x, I.z, 9, aguaLago + 5.4, 9);
      E.pintar(esc, { x: I.x, z: I.z, radio: 15, material: 1 });    // hierba
      for (let a = 0; a < 16; a++) {
        const ang = a / 16 * Math.PI * 2;
        E.pintar(esc, { x: I.x + Math.cos(ang) * 17, z: I.z + Math.sin(ang) * 17, radio: 6, material: 5 });   // arena
      }
      for (const [dx, dz, esp] of [[-7, 4, 'pino_pinonero'], [6, -6, 'pino_pinonero']]) {
        E.crearElemento(esc, 'arbol', I.x + dx, I.z + dz, { especie: esp, alto: 0 });
      }
      E.crearElemento(esc, 'rocas', I.x + 2, I.z + 8, { radio: 7, cantidad: 6, tamMin: 0.5, tamMax: 1.6, piedra: 'gris' });

      // --- Las dos sendas, excavadas al final y con la cuesta limitada ---
      const vereda = E.crearCamino(esc, {
        nombre: 'Vereda del Ermitaño', tipo: 'tierra', ancho: 4.5,
        // De la vega al mirador en suave y, de ahí arriba, en zigzag por la cresta: ocho lazadas para que
        // la cuesta se quede en el 20 % de media (subirla en línea recta sería más del 30 %).
        puntos: [
          { x: P.x + 70, z: P.z - 55 }, { x: -118, z: 62 }, { x: -86, z: 28 }, { x: -56, z: 40 }, { x: M.x, z: M.z + 8 },
          { x: -10, z: 10 }, { x: 45, z: -15 }, { x: -5, z: -60 }, { x: 60, z: -95 }, { x: 0, z: -140 },
          { x: 65, z: -180 }, { x: 20, z: -220 }, { x: 72, z: -244 }, { x: C.x - 4, z: C.z + 30 }
        ]
      });
      const senda = E.crearCamino(esc, {
        nombre: 'Senda del Lago', tipo: 'tierra', ancho: 3.5,
        // pasa por la orilla de poniente, cruza el arroyo por un puente y muere en la cola de levante del lago
        puntos: [{ x: M.x + 14, z: M.z + 26 }, { x: 55, z: 110 }, { x: 125, z: 175 }, { x: 175, z: 205 },
          { x: 215, z: 196 }, { x: 258, z: 176 }, { x: 300, z: 162 }, { x: 348, z: 178 }]
      });
      E.conectarCaminosPueblo(esc, pueblo, {});
      E.ajustarTerrenoACamino(esc, vereda, { margen: 9, perfil: cuestaLimitada(0.24) });
      E.ajustarTerrenoACamino(esc, senda, { margen: 8, perfil: cuestaLimitada(0.22) });

      // --- Puentes donde la senda cruza el arroyo ---
      E.ponerPuentes(esc, { modelos: ['romano', 'madera', 'torreon'] });

      // --- Los dos edificios de verdad, modelados en salon-3d a partir de los originales de Huelva ---
      // La ermita de Montemayor (Moguer), en la cumbre, mirando al valle
      const ermita = E.crearElemento(esc, 'glb', C.x, C.z, {
        nombre: 'Ermita de Montemayor', modelo: 'glb/edificios/ermita_montemayor.glb',
        alturaObjetivo: 14, huella: [30, 24]
      });
      ermita.rotY = 160;   // la fachada mira hacia el valle y el pueblo
      // El ayuntamiento de Moguer, en la plaza del pueblo
      const ayto = E.crearElemento(esc, 'glb', P.x + dAyto, P.z, {
        nombre: 'Ayuntamiento de Moguer', modelo: 'glb/edificios/ayuntamiento_moguer.glb',
        alturaObjetivo: 15, huella: [46, 34]
      });
      ayto.rotY = 270;     // la fachada da a la plaza

      // --- Salida: en la plaza, mirando al ayuntamiento ---
      const ini = E.crearElemento(esc, 'inicio', P.x + 8, P.z + 16, { nombre: 'Casa del jugador' });
      ini.rotY = Math.round(Math.atan2((P.x + dAyto) - (P.x + 8), P.z - (P.z + 16)) * 180 / Math.PI);

      // --- Los tres personajes y sus recados ---
      const npc = (nombre, x, z, props, miraA) => {
        const el = E.crearElemento(esc, 'npc', x, z, Object.assign({ nombre }, props));
        if (miraA) el.rotY = Math.round(Math.atan2(miraA.x - x, miraA.z - z) * 180 / Math.PI);
        return el;
      };
      npc('Curro, el alcalde', P.x + 20, P.z - 4, {
        modelo: 'glb/personajes/curro_alcalde.glb', alturaObjetivo: 1.74,
        recado: 'caracolas', pide: 'caracola', cantidad: 6,
        peticion: 'El viento se llevó las caracolas de la plaza hasta la orilla del lago. Tráeme 6 y hablo con Rosario para que te preste la cometa.',
        dialogo: 'Buen día. Baja por la Senda del Lago: las caracolas están en la arena de la orilla.',
        entrega: '¡Seis justas! Sube al molino, Rosario ya te está esperando con la cometa.',
        da: 'aviso_cometa'
      }, { x: P.x + dAyto, z: P.z });

      npc('Rosario, la del molino', M.x + 7, M.z - 5, {
        modelo: 'glb/personajes/rosario_molinera.glb', alturaObjetivo: 1.68,
        recado: 'cometa', pide: '', cantidad: 0,
        peticion: 'Toma la cometa de mi padre. Con el viento de la cresta llegas a donde quieras... hasta la isla.',
        dialogo: 'Desde la cresta el viento tira hacia el lago. Salta y abre la cometa: lo demás lo hace el aire.',
        entrega: 'En la isla está la campana de la ermita. Tráela y el Ermitaño te dejará subir.',
        da: 'planeador'
      }, { x: SITIOS.isla.x, z: SITIOS.isla.z });

      npc('El Ermitaño', C.x - 11, C.z + 13, {
        modelo: 'glb/personajes/ermitano.glb', alturaObjetivo: 1.7,
        recado: 'campana', pide: 'campana', cantidad: 1,
        peticion: 'Sin campana no hay ermita. Está en la isla del lago, donde nadie llega andando.',
        dialogo: 'Has subido bien. Mira el valle desde aquí: eso es todo lo que hay.',
        entrega: '¡La campana de Montemayor, en su sitio! Oirás el toque desde la plaza. Gracias, zagal.',
        da: 'final'
      }, { x: P.x, z: P.z });

      // --- La campana, en la isla (el objeto del segundo recado) ---
      const campana = E.crearElemento(esc, 'moneda', I.x, I.z, { nombre: 'Campana de la ermita', color: '#c8a33a', tam: 1.9 });
      campana.props.papel = 'campana';
      campana.y = 0.6;

      // --- Las 6 caracolas, a mano por la orilla de arena del lago ---
      const CARACOLAS = [
        { x: 160, z: 215 }, { x: 178, z: 268 }, { x: 214, z: 316 }, { x: 268, z: 330 }, { x: 322, z: 306 }, { x: 345, z: 252 }
      ];
      CARACOLAS.forEach((p, k) => {
        // Pegada a la orilla: desde el punto previsto se sale en línea recta del centro del lago, de 3 en 3 m,
        // hasta pisar arena seca (la orilla es irregular, así que la distancia no se puede dar por hecha).
        const dx = p.x - L.x, dz = p.z - L.z, dl = Math.hypot(dx, dz) || 1;
        let q = p;
        for (let d = 0; d <= 90; d += 3) {
          const x = Math.round(p.x + dx / dl * d), z = Math.round(p.z + dz / dl * d);
          if (h(esc, x, z) > E.aguaEn(esc, x, z) + 0.45) { q = { x, z }; break; }
        }
        const el = E.crearElemento(esc, 'moneda', q.x, q.z, { nombre: 'Caracola ' + (k + 1), color: '#f6e7c8', tam: 0.8 });
        el.props.papel = 'caracola';
        el.y = 0.35;
      });

      // --- El molino de Rosario, en el mirador ---
      // Modelado en el repositorio salon-3d-mejoras (molino_viento/molino_viento.py) y exportado a .glb:
      // las aspas van inclinadas sobre un eje, y eso no se puede montar con las piezas del editor, que
      // solo giran en Y.
      const mo = { x: M.x + 4, z: M.z - 2 };
      E.allanarArea(esc, mo.x, mo.z, 16, null, 12);
      const molino = E.crearElemento(esc, 'glb', mo.x, mo.z, {
        nombre: 'Molino de Rosario', modelo: 'glb/edificios/molino_viento.glb',
        alturaObjetivo: 11, huella: [14, 14]
      });
      molino.rotY = 200;   // las aspas miran al valle, de donde viene el viento

      // --- La cometa: en el molino, junto a Rosario (el juego la deja coger tras su recado) ---
      const cometa = E.crearElemento(esc, 'potenciador', M.x + 11, M.z - 1, {
        nombre: 'Cometa de Rosario', tipo: 'planeador', duracion: 0   // 0 = para siempre
      });
      cometa.y = 0.9;

      // --- Las 5 gemas escondidas, fuera del camino previsto ---
      const GEMAS = [
        { x: -420, z: -210, nombre: 'Gema del encinar' },      // bosque del noroeste
        { x: 430, z: -120, nombre: 'Gema del arroyo' },        // tras la cascada
        { x: -330, z: 420, nombre: 'Gema de la era' },         // al sur del pueblo
        { x: 150, z: -330, nombre: 'Gema del risco' },         // en los riscos de la cumbre
        { x: 400, z: 400, nombre: 'Gema de la cola del lago' }
      ];
      GEMAS.forEach((g, k) => {
        const el = E.crearElemento(esc, 'gema', g.x, g.z, { nombre: g.nombre, orden: k + 1, color: ['#3fb6c8', '#c83f8f', '#79c83f', '#c8a33f', '#6b4fd8'][k], tam: 0.9 });
        el.y = 0.5;
      });

      // --- La cascada del arroyo, donde salta una repisa de roca ---
      const muA = E.muestrearCamino(arroyo, 4);
      let salto = null;
      for (let k = 2; k < muA.length - 2; k++) {
        const caida = h(esc, muA[k - 2].x, muA[k - 2].z) - h(esc, muA[k + 2].x, muA[k + 2].z);
        if (!salto || caida > salto.caida) salto = { k, caida, p: muA[k] };
      }
      if (salto && salto.caida > 3) {
        const a = muA[salto.k + 1], b = muA[salto.k - 1];
        const casc = E.crearElemento(esc, 'cascada', Math.round(salto.p.x), Math.round(salto.p.z), {
          nombre: 'Cascada del Arroyo', ancho: arroyo.ancho, alto: Math.round(salto.caida * 10) / 10
        });
        casc.rotY = Math.round(Math.atan2(a.x - b.x, a.z - b.z) * 180 / Math.PI);
        casc.y = -salto.caida;
      }

      // --- La tirolina del regreso: de la cresta alta a la vega, siempre bajando entre el 8 y el 20 % ---
      const origen = CRESTA[3];
      const yO = h(esc, origen.x, origen.z) + 5;
      let fin = null;
      for (let a = 0; a < 48 && !fin; a++) {
        const ang = (a / 48) * Math.PI * 2;
        for (const d of [320, 280, 240, 200, 170]) {
          const x = origen.x + Math.cos(ang) * d, z = origen.z + Math.sin(ang) * d;
          if (Math.abs(x) > 480 || Math.abs(z) > 480) continue;
          const y = h(esc, x, z) + 1.6, pend = (yO - y) / d;
          if (pend < 0.09 || pend > 0.19) continue;
          // que no acabe en el agua ni dentro del pueblo
          if (E.aguaEn(esc, x, z) > y - 1) continue;
          if (E.dentroTerrenoPueblo(pueblo, x, z, -10)) continue;
          fin = { x: Math.round(x), y: Math.round(y * 10) / 10, z: Math.round(z) };
          break;
        }
      }
      if (fin) {
        const tiro = E.crearElemento(esc, 'tirolina', origen.x, origen.z, { nombre: 'Tirolina del Pastor', alto: 5, hasta: fin });
        tiro.props.recado = 'campana';   // el juego la deja usar cuando el Ermitaño ya ha hablado
      }

      // --- Carteles en los cruces ---
      const cartel = (x, z, texto, miraA) => {
        const el = E.crearElemento(esc, 'cartel', x, z, { nombre: texto, texto });
        if (miraA) el.rotY = Math.round(Math.atan2(miraA.x - x, miraA.z - z) * 180 / Math.PI);
        return el;
      };
      cartel(M.x + 20, M.z + 18, 'Lago ↓ · Cumbre ↑', { x: P.x, z: P.z });
      cartel(P.x + 76, P.z - 58, 'Montemayor', { x: P.x, z: P.z });
      cartel(C.x - 24, C.z + 34, 'Ermita de Montemayor · 170 m', { x: C.x, z: C.z });

      // --- Puntos de vista para el visor ---
      const vista = (nombre, x, z, altura, inclinacion, miraA) => {
        const el = E.crearElemento(esc, 'camara', x, z, { nombre, altura, inclinacion });
        if (miraA) el.rotY = Math.round(Math.atan2(miraA.x - x, miraA.z - z) * 180 / Math.PI);
      };
      vista('Vista del valle', M.x - 40, M.z + 60, 30, -14, { x: C.x, z: C.z });
      vista('Plaza de Montemayor', P.x + 12, P.z + 44, 12, -7, { x: P.x + dAyto, z: P.z });
      vista('La isla desde la cresta', CRESTA[3].x - 10, CRESTA[3].z + 6, 16, -16, { x: SITIOS.isla.x, z: SITIOS.isla.z });
      vista('Cumbre y ermita', C.x - 150, C.z + 230, 120, -14, { x: C.x, z: C.z });
      vista('El lago y su isla', L.x - 150, L.z - 60, 46, -12, { x: SITIOS.isla.x, z: SITIOS.isla.z });

      // ------------------------------------------------------------------
      // 5. Lo que pone el azar: bosques, rocas y adornos (nunca en el camino)
      // ------------------------------------------------------------------
      const muV = E.muestrearCamino(vereda, 4), muS = E.muestrearCamino(senda, 4);
      const hPueblo = E.mitadTerrenoPueblo(cfg);
      const libre = (x, z, holgura) => {
        holgura = holgura || 18;
        if (E.distanciaACamino(vereda, x, z, muV) < holgura) return false;
        if (E.distanciaACamino(senda, x, z, muS) < holgura) return false;
        if (E.distanciaACamino(arroyo, x, z, muA) < holgura) return false;
        if (Math.hypot(x - P.x, z - P.z) < hPueblo + 12) return false;
        if (Math.hypot(x - L.x, z - L.z) < L.radio * 1.35) return false;
        if (Math.hypot(x - C.x, z - C.z) < 60) return false;
        if (E.aguaEn(esc, x, z) > h(esc, x, z)) return false;
        return true;
      };
      // El pasillo de planeo: de la cresta a la isla. Aquí no se planta nada alto, para que desde arriba se
      // vea el lago y la isla y el vuelo no choque con las copas.
      const vuelo = { ax: CRESTA[2].x, az: CRESTA[2].z, bx: SITIOS.isla.x, bz: SITIOS.isla.z };
      const enPasilloVuelo = (x, z, ancho) => {
        const vx = vuelo.bx - vuelo.ax, vz = vuelo.bz - vuelo.az, l2 = vx * vx + vz * vz;
        const t = clamp(((x - vuelo.ax) * vx + (z - vuelo.az) * vz) / l2, 0, 1);
        return Math.hypot(x - (vuelo.ax + vx * t), z - (vuelo.az + vz * t)) < ancho;
      };

      // Bosques: pinar y pinsapar en las faldas (el valle es andaluz, no un hayedo); el liquidámbar, solo
      // junto al agua, que es donde pega su color.
      const bosques = [];
      for (let k = 0; k < 15; k++) {
        const s = E.buscarSitio(esc, rng, (x, z) => libre(x, z, 26) && h(esc, x, z) < 120 &&
          !enPasilloVuelo(x, z, 85) &&
          bosques.every(b => Math.hypot(b.x - x, b.z - z) > b.props.radio + 55), 900);
        if (!s) continue;
        const juntoAlAgua = E.distanciaACamino(arroyo, s.x, s.z, muA) < 70 || Math.hypot(s.x - L.x, s.z - L.z) < L.radio * 1.9;
        bosques.push(E.crearElemento(esc, 'bosque', Math.round(s.x), Math.round(s.z), {
          radio: rng.int(34, 72), densidad: rng.range(4.5, 8.5),
          especie: juntoAlAgua ? rng.pick(['liquidambar', 'mixto']) : rng.pick(['pino_pinonero', 'pino_pinonero', 'pinsapo']),
          sotobosque: 'natural', holgura: 7
        }));
      }
      // Pedregales en las laderas de la montaña, pero no en los cortados: en una pared vertical las piedras
      // quedan colgando en el aire.
      for (let k = 0; k < 10; k++) {
        const s = E.buscarSitio(esc, rng, (x, z) => {
          if (!libre(x, z, 14) || h(esc, x, z) < 70) return false;
          const g = E.aRejilla(esc, x, z);
          return E.pendienteIdx(esc, Math.round(g.gi), Math.round(g.gj)) < 0.55;   // < ~29°
        }, 700);
        if (s) E.crearElemento(esc, 'rocas', Math.round(s.x), Math.round(s.z), {
          radio: rng.int(14, 28), cantidad: rng.int(7, 14), tamMin: 0.8, tamMax: 3.2, piedra: 'estratos'
        });
      }
      // Adornos: lo que da vida al valle sin estorbar (solo se ven)
      const ADORNOS = [['valla', 6], ['murete', 5], ['tronco', 6], ['seta', 8], ['cantos', 7], ['ruina', 3], ['pozo', 2], ['hito', 4]];
      for (const [tipo, n] of ADORNOS) {
        for (let k = 0; k < n; k++) {
          const s = E.buscarSitio(esc, rng, (x, z) => {
            if (E.aguaEn(esc, x, z) > h(esc, x, z)) return false;
            if (Math.hypot(x - P.x, z - P.z) < hPueblo + 6) return false;
            const d = Math.min(E.distanciaACamino(vereda, x, z, muV), E.distanciaACamino(senda, x, z, muS));
            return tipo === 'hito' ? (d > 5 && d < 11) : (d > 7 && d < 34);   // los hitos, al borde de la senda
          }, 500);
          if (s) {
            const el = E.crearElemento(esc, 'adorno', Math.round(s.x), Math.round(s.z), {
              tipo, largo: rng.range(3, 9), detalle: tipo === 'seta' || tipo === 'cantos' ? 2 : 1, semilla: rng.int(1, 99999)
            });
            el.rotY = rng.int(0, 359);
          }
        }
      }
      // Árboles sueltos de guardia en la plaza y en el mirador
      for (const p of [{ x: P.x - 22, z: P.z + 26 }, { x: P.x + 26, z: P.z + 30 }, { x: M.x - 9, z: M.z + 11 }]) {
        E.crearElemento(esc, 'arbol', p.x, p.z, { especie: 'liquidambar', alto: 0 });
      }
    }
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);

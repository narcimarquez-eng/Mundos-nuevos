// El nivel de plataformas integrado en el terreno se puede pasar con el salto previsto (Escenario.SALTO)
// y los obstáculos no se pueden rodear por el valle.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/escenario-core.js');

function nivel(semilla) {
  const esc = E.crearVacio({ tam: 640, res: 513, semilla });
  E.generarTerreno(esc, { tipo: 'colinas', escala: 260, altura: 10, octavas: 4, semilla });
  const n = E.nivelPlataformas(esc, E.crearAzar(semilla * 31 + 7));
  return { esc, n };
}

for (const semilla of [7, 8, 123, 4242, 99]) {
  test('plataformas en el terreno, semilla ' + semilla, () => {
    const { esc, n } = nivel(semilla);
    const { eje, tramos, salto, plataformas } = n;
    const aM = (s, lat) => { const i = Math.max(0, Math.min(eje.length - 2, Math.floor(s))), f = s - i, q = eje[i]; return { x: q.x + q.tx * f - q.tz * lat, z: q.z + q.tz * f + q.tx * lat }; };
    const suelo = (s, lat) => { const q = aM(s, lat); return E.alturaEn(esc, q.x, q.z); };
    // dentro del terreno
    for (const q of eje) assert.ok(E.dentro(esc, q.x, q.z), 'la ruta se sale del terreno');
    for (const tr of tramos) {
      if (tr.tipo === 'llano' || tr.tipo === 'rampa' || tr.tipo === 'escalones') {
        // se camina: entre dos puntos seguidos (0,5 m) no hay más desnivel que un salto y el suelo sigue a la ruta
        let prev = suelo(tr.s0 + 1, 0);
        for (let s = tr.s0 + 1.5; s < tr.s1 - 1; s += 0.5) {
          const h = suelo(s, 0);
          assert.ok(h - prev < salto.alto, `${tr.tipo}: escalón de ${(h - prev).toFixed(2)} m en s=${s}`);
          prev = h;
        }
      }
      if (tr.tipo === 'grieta' || tr.tipo === 'abismo') {
        // el tajo es hondo y ancho: no se puede rodear por los lados
        const sm = (tr.s0 + tr.s1) / 2;
        assert.ok(suelo(sm, 0) < tr.h0 - 6, 'el tajo no es hondo');
        for (const lat of [-14, 14, -25, 25, -40, 40]) assert.ok(suelo(sm, lat) < tr.h0 - 6, `se puede rodear el tajo por el lado ${lat}`);
      }
      if (tr.tipo === 'grieta') {
        // el hueco a saltar (sin suelo a la altura de la ruta) no pasa del salto largo
        let hueco = 0;
        for (let s = tr.s0 - 3; s < tr.s1 + 3; s += 0.1) if (suelo(s, 0) < tr.h0 - 0.6) hueco += 0.1;
        assert.ok(hueco > 2 && hueco <= salto.largo, 'grieta de ' + hueco.toFixed(2) + ' m');
      }
      if (tr.tipo === 'abismo') {
        // cadena de plataformas: del borde a la primera, entre ellas y de la última al otro borde
        const pls = plataformas.filter(p => p.tramo === tr).sort((a, b) => a.s - b.s);
        let sPrev = tr.s0, hPrev = tr.h0;
        for (const p of pls) {
          const gap = (p.s - p.tam / 2) - sPrev;
          assert.ok(gap <= salto.largo, 'hueco entre plataformas de ' + gap.toFixed(2));
          assert.ok(p.h - hPrev <= salto.alto, 'subida entre plataformas de ' + (p.h - hPrev).toFixed(2));
          sPrev = p.s + p.tam / 2; hPrev = p.h;
        }
        assert.ok(tr.s1 - sPrev <= salto.largo, 'último salto de ' + (tr.s1 - sPrev).toFixed(2));
        assert.ok(tr.h1 - hPrev <= salto.alto, 'última subida de ' + (tr.h1 - hPrev).toFixed(2));
      }
      if (tr.tipo === 'muro') {
        // la pared no se sube andando; las repisas sí (cada una a menos de un salto de la anterior)
        assert.ok(suelo(tr.s1 + 1, 0) - suelo(tr.s1 - 6, 0) > 8, 'la pared no es alta');
        const rep = esc.elementos.filter(e => e.tipo === 'plataforma' && e.props.textura === 'madera/t01')
          .map(e => E.alturaEn(esc, e.x, e.z) + e.y + e.props.grosor).filter(h => h > tr.h0 && h < tr.h1 + 0.5).sort((a, b) => a - b);
        let h = tr.h0;
        for (const hr of rep) { assert.ok(hr - h <= salto.alto, 'repisa a ' + (hr - h).toFixed(2) + ' m'); h = hr; }
        assert.ok(tr.h1 - h <= salto.alto, 'de la última repisa arriba: ' + (tr.h1 - h).toFixed(2));
      }
    }
    assert.ok(tramos[tramos.length - 1].h1 - tramos[0].h0 > 40, 'la cumbre queda alta');
    for (const t of ['inicio', 'meta']) assert.strictEqual(esc.elementos.filter(e => e.tipo === t).length, 1);
  });
}

test('cada semilla da un nivel jugable, pida el tamaño que pida', () => {
  const combos = [[undefined, undefined], [1024, 257], [2048, 513], [256, 129]];
  for (let sem = 200; sem < 240; sem++) {
    const [tam, res] = combos[sem % combos.length];
    const esc = E.crear({ plantilla: 'plataformas', semilla: sem, tam, res });
    assert.strictEqual(esc.terreno.tam, 640); assert.strictEqual(esc.terreno.res, 513);
    assert.ok(esc.juego && esc.juego.jugable, 'semilla ' + sem + ': ' + (esc.juego && esc.juego.problemas.join(', ')));
    assert.deepStrictEqual(esc.juego.salto, E.SALTO);
    // agua en la ruta (un río en un cañón y una poza), pueblo y montañas alrededor
    const agua = esc.elementos.filter(e => e.tipo === 'agua');
    assert.ok(agua.some(a => a.props.corriente > 0) && agua.some(a => !a.props.corriente), 'semilla ' + sem + ': falta el río o la poza');
    assert.ok(esc.elementos.some(e => e.tipo === 'pueblo'), 'semilla ' + sem + ': sin pueblo');
    assert.ok(esc.elementos.filter(e => e.tipo === 'plataforma').every(e => e.props.estilo && e.props.estilo !== 'color'), 'plataformas con aspecto del decorado');
  }
  // y se conserva al guardar y abrir
  const e = E.crear({ plantilla: 'plataformas', semilla: 5 });
  const vuelta = E.deserializar(JSON.parse(JSON.stringify(E.serializar(e)))).escenario;
  assert.ok(vuelta.juego && vuelta.juego.jugable);
});

// ---------------------------------------------------------------------------
// Compatibilidad: con las opciones por defecto, la misma semilla da EXACTAMENTE el mismo nivel que antes de añadir
// bioma, dificultad y la ruta para el juego (huella de alturas, materiales, elementos, caminos, ambiente y juego;
// sin juego.ruta/saltos/tramos, que son nuevos). Las huellas se sacaron con el código anterior a esos cambios.
const crypto = require('node:crypto');
function huella(esc) {
  const h = crypto.createHash('sha1');
  h.update(Buffer.from(esc.terreno.alturas.buffer)); h.update(Buffer.from(esc.terreno.materiales.buffer));
  const t = Object.assign({}, esc.terreno); delete t.alturas; delete t.materiales; delete t.vegetacion;
  h.update(JSON.stringify(t)); h.update(JSON.stringify(esc.elementos)); h.update(JSON.stringify(esc.caminos)); h.update(JSON.stringify(esc.ambiente));
  const j = Object.assign({}, esc.juego); delete j.ruta; delete j.saltos; delete j.tramos; h.update(JSON.stringify(j));
  return h.digest('hex').slice(0, 16);
}
const HUELLAS = { 1: 'a2da6961ee91e70f', 7: '258a23c731b835ed', 42: '9382c5fc002129a7', 4242: '9d6d7ec1b0663ce5' };
test('compatibilidad: por defecto (y con bioma templado) la misma semilla da el mismo nivel de siempre', () => {
  for (const [sem, h] of Object.entries(HUELLAS)) {
    // el id fija la semilla de los bosques (sale del id del escenario, que normalmente es al azar)
    assert.strictEqual(huella(E.crear({ plantilla: 'plataformas', semilla: +sem, id: 'huella' })), h, 'semilla ' + sem);
    if (sem === '7') {
      assert.strictEqual(huella(E.crear({ plantilla: 'plataformas', semilla: 7, id: 'huella', bioma: 'templado' })), h, 'templado explícito');
      assert.strictEqual(huella(E.crear({ plantilla: 'plataformas', semilla: 7, id: 'huella', dificultad: null })), h, 'dificultad null');
    }
  }
});

// Ruta para el juego: formato de esc.juego.ruta / saltos / tramos
function comprobarRuta(esc) {
  const j = esc.juego;
  assert.ok(Array.isArray(j.ruta) && j.ruta.length > 100);
  j.ruta.forEach((q, i) => {
    assert.strictEqual(q.s, i);
    for (const k of ['x', 'z', 'tx', 'tz']) assert.strictEqual(typeof q[k], 'number');
    assert.ok(q.y === null || typeof q.y === 'number');
    assert.ok(Math.abs(Math.hypot(q.tx, q.tz) - 1) < 0.01);
    for (const k of ['x', 'z']) assert.strictEqual(Math.round(q[k] * 100) / 100, q[k], 'redondeo a cm');
  });
  assert.ok(j.ruta.filter(q => q.y !== null).length > j.ruta.length * 0.4, 'la ruta tiene suelo (null: tajos y agua)');
  const TIPOS_SALTO = ['grieta', 'abismo', 'pilares', 'rio', 'poza', 'muro', 'escalon', 'tejados', 'moviles', 'trampolin', 'geiser', 'tirolina', 'nado', 'pared', 'tobogan', 'planeo', 'acceso', 'andamio', 'apilado'];
  for (const sa of j.saltos) {
    assert.ok(TIPOS_SALTO.includes(sa.tipo), sa.tipo);
    for (const p of [sa.desde, sa.hasta]) for (const k of ['x', 'y', 'z']) assert.strictEqual(typeof p[k], 'number');
    assert.ok(sa.distancia >= 0);
    assert.ok(Math.abs(sa.subida - (sa.hasta.y - sa.desde.y)) < 0.02);
    // la distancia es la de los dos puntos en el plano XZ
    assert.ok(Math.abs(Math.hypot(sa.hasta.x - sa.desde.x, sa.hasta.z - sa.desde.z) - sa.distancia) < 0.05, 'distancia = |desde − hasta| en XZ');
  }
  let s = 0;
  for (const tr of j.tramos) { assert.ok(Math.abs(tr.s0 - s) < 0.02 && tr.s1 > tr.s0); s = tr.s1; for (const k of ['h0', 'h1']) assert.strictEqual(typeof tr[k], 'number'); }
  assert.ok(Math.abs(s - j.recorrido) <= 1);
  // los tipos de tajo de los tramos tienen sus saltos
  for (const t of ['grieta', 'abismo', 'pilares', 'rio', 'poza']) if (j.tramos.some(tr => tr.tipo === t)) assert.ok(j.saltos.some(sa => sa.tipo === t), 'faltan saltos de ' + t);
  assert.ok(JSON.stringify(j).length < 80000, 'esc.juego pequeño');
}
test('esc.juego.ruta, saltos y tramos (nivel de siempre)', () => {
  const esc = E.crear({ plantilla: 'plataformas', semilla: 42 });
  comprobarRuta(esc);
  assert.ok(!esc.juego.estricto);
  assert.deepStrictEqual(esc.juego.salto, { largo: 5, alto: 2.4 });
});

test('envolvente del salto (SALTO.alcance)', () => {
  assert.strictEqual(E.SALTO.alcance(0), E.SALTO.largo);
  assert.strictEqual(E.SALTO.alcance(-3), E.SALTO.largo);
  assert.ok(Math.abs(E.SALTO.alcance(E.SALTO.alto) - E.SALTO.largo * (1 - E.SALTO.perdida)) < 1e-9);
  assert.strictEqual(E.SALTO.alcance(E.SALTO.alto + 0.1), 0);
  assert.ok(E.SALTO.alcance(1) < E.SALTO.alcance(0.5));
});

// Dificultad y bioma: siempre jugable con la comprobación estricta (unas 20 semillas aquí; las 200 por dificultad y
// bioma, en test/lento/)
const BIOMAS = ['templado', 'otono', 'desierto', 'nevado', 'volcanico'];
test('dificultad 0, 0.5 y 1 con cada bioma: jugable con la comprobación estricta', () => {
  const medias = {};
  for (const d of [0, 0.5, 1]) {
    const dist = [], rec = [];
    for (let k = 0; k < 7; k++) {
      const sem = 300 + k * 13 + Math.round(d * 7), bioma = BIOMAS[(k + d * 4) % 5];
      const esc = E.crear({ plantilla: 'plataformas', semilla: sem, dificultad: d, bioma });
      const j = esc.juego;
      assert.ok(j.jugable, `d=${d} ${bioma} semilla ${sem}: ${j.problemas.join(', ')}`);
      assert.ok(j.estricto && j.dificultad === d && j.salto.perdida === E.SALTO.perdida);
      for (const sa of j.saltos) {
        assert.ok(sa.subida <= E.SALTO.alto, 'subida de ' + sa.subida);
        if (sa.tipo !== 'escalon') assert.ok(sa.distancia <= E.SALTO.alcance(sa.subida) + 1e-6, `${sa.tipo}: ${sa.distancia} m subiendo ${sa.subida} m`);
      }
      comprobarRuta(esc);
      dist.push(...j.saltos.filter(sa => sa.tipo !== 'escalon' && sa.tipo !== 'muro').map(sa => sa.distancia)); rec.push(j.recorrido);
    }
    medias[d] = { dist: dist.reduce((a, b) => a + b, 0) / dist.length, rec: rec.reduce((a, b) => a + b, 0) / rec.length };
  }
  // escala de forma gradual: huecos y recorrido crecen con la dificultad
  assert.ok(medias[0].dist < 3 && medias[0].dist < medias[0.5].dist && medias[0.5].dist < medias[1].dist && medias[1].dist > 3.6, JSON.stringify(medias));
  assert.ok(medias[0].rec < 300 && medias[0].rec < medias[0.5].rec && medias[0.5].rec < medias[1].rec, JSON.stringify(medias));
});

test('dificultad 0: nivel corto y amable', () => {
  const esc = E.crear({ plantilla: 'plataformas', semilla: 11, dificultad: 0 });
  const j = esc.juego;
  assert.ok(j.jugable);
  assert.ok(j.recorrido < 300, 'recorrido de ' + j.recorrido);
  assert.ok(j.saltos.filter(s => s.tipo !== 'escalon').every(s => s.distancia < 3.4), 'huecos cortos');
  assert.ok(j.tramos.filter(t => t.tipo === 'rio' || t.tipo === 'poza').length === 1, 'un solo bloque de agua');
  assert.ok(!j.tramos.some(t => t.tipo === 'muro'), 'sin pared');
});

test('el bioma se nota: suelos, roca, hierba, árboles, agua o lava, pueblo, nieve y ambiente', () => {
  const de = b => E.crear({ plantilla: 'plataformas', semilla: 21, dificultad: 0.5, bioma: b });
  const cuenta = (esc, m) => esc.terreno.materiales.reduce((n, v) => n + (v === m), 0);
  const tem = de('templado'), oto = de('otono'), des = de('desierto'), nev = de('nevado'), vol = de('volcanico');
  assert.ok(cuenta(tem, 1) > 50000 && cuenta(oto, 2) > 50000 && cuenta(des, 5) > 50000 && cuenta(nev, 6) > 50000 && cuenta(vol, 11) > 50000, 'suelos del bioma');
  assert.strictEqual(cuenta(des, 1) + cuenta(nev, 1) + cuenta(vol, 1), 0, 'sin hierba pintada fuera del templado');
  assert.ok(des.terreno.hierbaAuto === 0 && vol.terreno.hierbaAuto === 0 && nev.terreno.hierbaAuto < 0.1 && tem.terreno.hierbaAuto > 0.5);
  assert.strictEqual(vol.terreno.rocaPared, 'oscura');
  assert.notStrictEqual(E.piedraPared(des, 0, 0), E.piedraPared(tem, 0, 0), 'roca de las paredes del bioma');
  const especies = esc => new Set(esc.elementos.filter(e => e.tipo === 'bosque').map(e => e.props.especie));
  assert.ok([...especies(des)].every(s => ['palmera_datilera', 'cactus', 'seco'].includes(s)), 'palmeras en el desierto');
  assert.ok([...especies(nev)].every(s => ['pinsapo', 'abeto', 'mixto'].includes(s)), 'pinsapos en la nieve');
  assert.ok(especies(oto).has('liquidambar'), 'liquidámbar en otoño');
  // agua del color del bioma; en el volcánico, lava (props.lava) en el río, la poza y los lagos
  const aguas = esc => esc.elementos.filter(e => e.tipo === 'agua');
  assert.ok(aguas(vol).length >= 1 && aguas(vol).every(a => a.props.lava === true), 'lava');
  assert.ok(vol.elementos.filter(e => e.tipo === 'lago').every(l => l.props.lava === true));
  assert.ok(!vol.caminos.some(c => c.tipo === 'riachuelo'), 'sin río de agua en el volcán');
  assert.ok(aguas(tem).every(a => !a.props.lava) && aguas(des)[0].props.color !== aguas(tem)[0].props.color);
  // islotes con la piedra y el suelo del bioma
  const islotes = esc => esc.elementos.filter(e => e.props && e.props.estilo === 'islote');
  assert.ok(islotes(nev).every(e => e.props.suelo === 6) && islotes(des).every(e => e.props.suelo === 5 && ['ocre', 'estratos'].includes(e.props.piedra)));
  assert.ok(islotes(tem).every(e => e.props.suelo === undefined));
  // pueblo, nieve y ambiente
  const estilo = esc => esc.elementos.find(e => e.tipo === 'pueblo').props.cfg.style;
  assert.ok(['desert', 'andaluz'].includes(estilo(des)) && ['nordic', 'dwarven'].includes(estilo(nev)));
  assert.ok(nev.terreno.cotaNieve < 1000 && tem.terreno.cotaNieve === 100000);
  assert.ok(des.ambiente.niebla < tem.ambiente.niebla && nev.ambiente.niebla > tem.ambiente.niebla && oto.ambiente.hora > tem.ambiente.hora);
  assert.strictEqual(vol.juego.bioma, 'volcanico');
  assert.ok(!tem.juego.bioma);
});

// ---------------------------------------------------------------------------
// Mundo pequeño (opción mundo): ruta en lazo alrededor de una montaña, salida junto al pueblo, tejados, gemas
test('mundo pequeño: jugable, tejados con sólidos, tres gemas alcanzables y el decorado cerca', () => {
  for (const [sem, d, bioma] of [[41, 0, 'templado'], [42, 0.5, 'otono'], [43, 1, 'desierto'], [44, 0.5, 'nevado'], [45, 0.8, 'volcanico']]) {
    const esc = E.crear({ plantilla: 'plataformas', semilla: sem, mundo: true, dificultad: d, bioma });
    const j = esc.juego, msg = `semilla ${sem}, d=${d}, ${bioma}`;
    assert.ok(j.jugable, msg + ': ' + j.problemas.join(', '));
    assert.ok(j.mundo && j.estricto);
    comprobarRuta(esc);
    // tejados: el primer tramo con obstáculos; sus casas son sólidos exactos
    assert.strictEqual(j.tramos[1].tipo, 'tejados', msg);
    const casas = esc.elementos.filter(e => e.tipo === 'casa');
    const solCasas = j.solidos.filter(so => casas.some(c => c.id === so.id));
    assert.ok(casas.length >= 3 && solCasas.length === casas.length);
    for (const so of solCasas) {
      const c = casas.find(e => e.id === so.id);
      assert.ok(c && so.ancho === c.props.ancho && so.fondo === c.props.fondo && so.rotY === c.rotY && so.forma === 'caja');
      assert.ok(Math.abs(so.arriba - (E.alturaEn(esc, c.x, c.z) + c.y + c.props.alto)) < 0.02 && so.abajo < so.arriba);
    }
    const st = j.saltos.filter(s => s.tipo === 'tejados');
    assert.strictEqual(st.length, casas.length, 'de tejado en tejado y del último al muro');
    // a la primera casa se sube por su acceso (rampa, escalera, escalera de mano o andamio), desde la calle
    const acc = j.saltos.find(s => s.tipo === 'acceso');
    assert.ok(acc && ['rampa', 'escalera', 'escalera_mano', 'andamio', 'cajas', 'carro', 'porche', 'pacas', 'huerto', 'pozo', 'balcon'].includes(acc.medio), msg + ': sin acceso');
    assert.ok(['frente', 'costado', 'esquina'].includes(acc.lado));
    const ap = esc.elementos.find(e => e.tipo === 'apilado');
    if (ap) { // piezas apiladas: peldaños de ≤ 2,1 m sin hueco, cada pieza con su sólido, y la última a la altura de la azotea
      const pasos = j.saltos.filter(s => s.tipo === 'apilado');
      assert.strictEqual(pasos.length, ap.props.piezas.length + 1);
      assert.ok(pasos.every(s => s.subida <= 2.1 + 1e-9 && s.distancia <= 0.6 + 1e-9 && E.saltoCabe(s, j.habilidades)), msg + ': peldaños de la entrada');
      assert.ok(ap.props.piezas.every((q, k) => j.solidos.some(so => so.id === ap.id + ':' + k)));
    }
    assert.ok(acc.subida >= 3.5 && Math.abs(acc.hasta.y - j.solidos.find(so => so.id === casas[0].id).arriba) < 0.05, 'el acceso llega a la primera azotea');
    if (acc.medio === 'andamio') assert.ok(j.saltos.filter(s => s.tipo === 'andamio').every(s => s.distancia === 0 && s.subida <= 2));
    if (acc.medio === 'rampa' || acc.medio === 'escalera') assert.ok(j.solidos.some(so => so.forma === 'rampa' && Math.abs(so.arriba - so.abajo - acc.subida) < 0.05));
    if (acc.medio === 'escalera_mano') assert.ok(esc.elementos.some(e => e.tipo === 'escalera_mano' && e.props.alto > acc.subida));
    // tres gemas, cada una con sus saltos desde la ruta, todos dentro de la envolvente
    assert.strictEqual(j.gemas.length, 3, msg);
    assert.strictEqual(esc.elementos.filter(e => e.tipo === 'gema').length, 3);
    for (const g of j.gemas) {
      assert.ok(g.saltos.length >= 2);
      for (const sa of g.saltos) assert.ok(E.saltoCabe(sa, j.habilidades), `${msg}: gema ${g.orden}: ${sa.distancia} m subiendo ${sa.subida} m`);
      const q = j.ruta[g.desde.s];
      assert.ok(Math.hypot(q.x - g.desde.x, q.z - g.desde.z) < 0.02, 'el ramal sale de un punto del eje');
      assert.ok(Math.hypot(g.x - g.desde.x, g.z - g.desde.z) > j.salto.largo, 'la gema queda fuera de la ruta');
    }
    // la meta, en el último punto de la ruta; los ramales de las gemas, a más de 15 m de la meta y de cada control
    const meta = esc.elementos.find(e => e.tipo === 'meta'), ultimo = j.ruta[j.ruta.length - 1];
    assert.ok(Math.hypot(meta.x - ultimo.x, meta.z - ultimo.z) < 0.05, msg + ': la meta al final');
    const sDe = el => { let m = Infinity, s = 0; for (const q of j.ruta) { const dd = Math.hypot(q.x - el.x, q.z - el.z); if (dd < m) { m = dd; s = q.s; } } return s; };
    const marcas = esc.elementos.filter(e => e.tipo === 'checkpoint').map(sDe).concat([ultimo.s]);
    for (const g of j.gemas) for (const sm of marcas) assert.ok(Math.abs(g.desde.s - sm) > 15, `${msg}: gema ${g.orden} a ${Math.abs(g.desde.s - sm)} m de un arco`);
    // salida junto al pueblo; decorado a menos de 60 m de la ruta y nunca sobre la parte que se pisa
    const pu = esc.elementos.find(e => e.tipo === 'pueblo'), ini = esc.elementos.find(e => e.tipo === 'inicio');
    assert.ok(pu && Math.hypot(pu.x - ini.x, pu.z - ini.z) < 60, msg + ': la salida, en una calle junto a la plaza');
    assert.ok(E.dentroTerrenoPueblo(pu, casas[casas.length - 1].x, casas[casas.length - 1].z), msg + ': los tejados, dentro del pueblo');
    assert.ok(esc.elementos.some(e => e.tipo === 'solar'), 'la ruta reservada en el pueblo');
    const dEje = (x, z) => Math.min(...j.ruta.map(q => Math.hypot(q.x - x, q.z - z)));
    const cerca = esc.elementos.filter(e => ['bosque', 'rocas', 'riscos'].includes(e.tipo)).map(e => dEje(e.x, e.z) - e.props.radio);
    assert.ok(cerca.filter(dd => dd < 60).length >= 6, msg + ': poco decorado cerca');
    assert.ok(esc.elementos.filter(e => ['bosque', 'rocas'].includes(e.tipo)).every(e => dEje(e.x, e.z) - e.props.radio > 6), 'nada sobre la parte que se pisa');
  }
});

test('mundo pequeño, forma espiral: la ruta da la vuelta a la montaña del centro', () => {
  const esc = E.crear({ plantilla: 'plataformas', semilla: 77, mundo: true, dificultad: 0.7, forma: 'espiral' });
  assert.strictEqual(esc.juego.forma, 'espiral');
  const r = esc.juego.ruta, cx = r.reduce((a, q) => a + q.x, 0) / r.length, cz = r.reduce((a, q) => a + q.z, 0) / r.length;
  let giro = 0;
  for (let i = 1; i < r.length; i++) { let da = Math.atan2(r[i].z - cz, r[i].x - cx) - Math.atan2(r[i - 1].z - cz, r[i - 1].x - cx); da = (da + 3 * Math.PI) % (2 * Math.PI) - Math.PI; giro += da; }
  assert.ok(Math.abs(giro) > Math.PI, 'gira más de media vuelta: ' + giro.toFixed(2));
  // en el centro, una montaña más alta que la cumbre del nivel
  const cumbre = esc.juego.tramos[esc.juego.tramos.length - 1].h1;
  let pico = -Infinity;
  for (let x = cx - 60; x <= cx + 60; x += 5) for (let z = cz - 60; z <= cz + 60; z += 5) pico = Math.max(pico, E.alturaEn(esc, x, z));
  assert.ok(pico > cumbre, 'montaña en el centro');
});

// ---------------------------------------------------------------------------
// Bloque 2: elementos nuevos del mundo pequeño (cada mundo estrena los suyos)
test('mundo pequeño: plataformas móviles, que caen, trampolín, géiser, tirolina, nado, viento y potenciador', () => {
  const ESTRENA = { templado: ['trampolin', 'moviles'], otono: ['cae', 'nado'], desierto: ['tirolina', 'nado'], nevado: ['trampolin', 'tirolina'], volcanico: ['geiser', 'moviles'] };
  const POT = { templado: 'velocidad', otono: 'iman', desierto: 'velocidad', nevado: 'doble_salto', volcanico: 'planeador' };
  for (const [sem, bioma] of [[61, 'templado'], [62, 'otono'], [63, 'desierto'], [64, 'nevado'], [65, 'volcanico']]) {
    const esc = E.crear({ plantilla: 'plataformas', semilla: sem, mundo: true, dificultad: 0.6, bioma });
    const j = esc.juego, msg = `semilla ${sem}, ${bioma}`;
    assert.ok(j.jugable, msg + ': ' + j.problemas.join(', '));
    const hay = k => k === 'nado' ? esc.elementos.some(e => e.tipo === 'agua' && e.props.nadable) : k === 'cae' ? esc.elementos.some(e => e.props.cae > 0) : k === 'moviles' ? esc.elementos.some(e => e.props.movimiento) : esc.elementos.some(e => e.tipo === k);
    for (const k of ESTRENA[bioma]) assert.ok(hay(k), msg + ': falta ' + k);
    // formatos que lee el juego
    for (const e of esc.elementos) {
      const p = e.props;
      if (p.movimiento) { const m = p.movimiento; assert.ok(['vaiven', 'circular'].includes(m.tipo) && m.eje.length === 3 && Math.abs(Math.hypot(...m.eje) - 1) < 0.01 && m.amplitud > 0 && m.periodo > 0 && m.fase >= 0 && m.fase < 1); }
      if (e.tipo === 'trampolin') assert.ok(p.radio > 0 && p.alto > 0 && p.impulso > E.SALTO.alto);
      if (e.tipo === 'geiser') assert.ok(p.radio > 0 && p.impulso > E.SALTO.alto && p.activo < p.periodo && p.fase >= 0 && p.fase <= 1);
      if (e.tipo === 'tirolina') assert.ok(p.alto > 0 && ['x', 'y', 'z'].every(k => typeof p.hasta[k] === 'number'));
      if (e.tipo === 'viento') assert.ok(p.ancho > 0 && p.largo > 0 && p.alto > 0 && p.fuerza > 0 && Math.abs(Math.hypot(...p.direccion) - 1) < 0.01);
      if (e.tipo === 'agua') { assert.strictEqual(typeof p.nadable, 'boolean'); if (p.lava) assert.strictEqual(p.nadable, false); }
    }
    const pot = esc.elementos.filter(e => e.tipo === 'potenciador');
    assert.ok(pot.length === 1 && pot[0].props.tipo === POT[bioma] && pot[0].props.duracion > 0);
    // saltos: las plataformas móviles dicen cuándo saltar; trampolín y géiser, su impulso; la tirolina baja 8–20 %; a nado, orilla baja
    for (const sa of j.saltos) {
      assert.ok(E.saltoCabe(sa, j.habilidades), `${msg}: ${sa.tipo} ${sa.distancia} m subiendo ${sa.subida} m`);
      if (sa.tipo === 'moviles') assert.ok(sa.momento >= 0 && sa.momento < sa.periodo);
      if ((sa.tipo === 'trampolin' || sa.tipo === 'geiser') && sa.subida > 1) assert.ok(sa.impulso >= sa.subida);
      if (sa.tipo === 'geiser' && sa.impulso) assert.ok(sa.geiser.periodo > sa.geiser.activo);
      if (sa.tipo === 'tirolina') { const pd = -sa.subida / sa.distancia; assert.ok(pd >= 0.08 && pd <= 0.2, 'pendiente ' + pd); }
      if (sa.tipo === 'nado') assert.ok(sa.orilla <= 0.6);
    }
  }
});

test('posición de una plataforma móvil (la fórmula del juego)', () => {
  const esc = E.crear({ plantilla: 'plataformas', semilla: 61, mundo: true, dificultad: 0.6, bioma: 'templado' });
  const j = esc.juego, sa = j.saltos.find(s => s.tipo === 'moviles' && s.momento != null);
  const els = esc.elementos.filter(e => e.props.movimiento);
  // en el momento del salto, el punto de llegada (o de salida) cae dentro de una plataforma movida con la fórmula
  const pos = (e, t) => { const m = e.props.movimiento, w = 2 * Math.PI * (t / m.periodo + m.fase); return { x: e.x + m.eje[0] * m.amplitud * Math.sin(w), z: e.z + m.eje[2] * m.amplitud * Math.sin(w) }; };
  const cerca = q => els.some(e => { const c = pos(e, sa.momento); return Math.hypot(c.x - q.x, c.z - q.z) <= e.props.ancho / 2 + 0.05; });
  assert.ok(cerca(sa.hasta) || cerca(sa.desde));
});

// ---------------------------------------------------------------------------
// Bloque 3: habilidades. Cada mundo pone obstáculos que solo se pasan con sus habilidades (y nada que pida otras)
test('habilidades: cada mundo estrena la suya y solo pide las que tiene', () => {
  const NUEVA = { templado: 'salto_largo', otono: 'salto_pared', desierto: 'deslizar', nevado: 'doble_salto', volcanico: 'planeador' };
  for (const [sem, bioma] of [[71, 'templado'], [72, 'otono'], [73, 'desierto'], [74, 'nevado'], [75, 'volcanico']]) {
    const esc = E.crear({ plantilla: 'plataformas', semilla: sem, mundo: true, dificultad: 0.7, bioma });
    const j = esc.juego, msg = `semilla ${sem}, ${bioma}`;
    assert.ok(j.jugable, msg + ': ' + j.problemas.join(', '));
    assert.deepStrictEqual(j.habilidades, E.HABILIDADES_MUNDO[bioma]);
    const pide = new Set(j.saltos.concat(...j.gemas.map(g => g.saltos)).map(sa => sa.requiere).filter(Boolean));
    assert.ok(pide.has(NUEVA[bioma]), msg + ': no estrena ' + NUEVA[bioma]);
    for (const h of pide) assert.ok(j.habilidades.includes(h), msg + ': pide ' + h);
    for (const sa of j.saltos) {
      assert.ok(E.saltoCabe(sa, j.habilidades), `${msg}: ${sa.tipo} ${sa.distancia}/${sa.subida}`);
      assert.strictEqual(sa.requiere || null, E.requiereSalto(sa));
      if (sa.requiere) assert.ok(!E.saltoCabe(sa), msg + ': con el salto normal no debería caber');
      if (sa.tipo === 'pared') { assert.ok(sa.ancho >= 2.6 && sa.ancho <= 4 && sa.caras.length === 2 && sa.subida >= 8); }
      if (sa.tipo === 'tobogan') { assert.ok(sa.subida < 0 && ['hielo', 'arena', 'barro'].includes(sa.superficie)); assert.ok(esc.elementos.some(e => e.tipo === 'zona_deslizar' && e.props.superficie === sa.superficie)); }
    }
  }
  // sin habilidades (lista vacía), nada que las pida
  const esc = E.crear({ plantilla: 'plataformas', semilla: 76, mundo: true, dificultad: 0.7, bioma: 'volcanico', habilidades: [] });
  assert.ok(esc.juego.jugable && esc.juego.saltos.every(sa => !sa.requiere && E.saltoCabe(sa)));
});

test('envolventes de las habilidades', () => {
  const sa = (tipo, distancia, subida, extra) => Object.assign({ tipo, distancia, subida }, extra || {});
  assert.strictEqual(E.requiereSalto(sa('grieta', 4.9, 0)), null);
  assert.strictEqual(E.requiereSalto(sa('grieta', 7.5, 0)), 'salto_largo');
  assert.strictEqual(E.requiereSalto(sa('grieta', 6.4, 1.5)), 'doble_salto');
  assert.strictEqual(E.requiereSalto(sa('planeo', 20, -7)), 'planeador');
  assert.strictEqual(E.requiereSalto(sa('planeo', 31, -20)), 'imposible');
  assert.strictEqual(E.requiereSalto(sa('escalon', 0, 3.5)), 'doble_salto');
  assert.ok(E.saltoCabe(sa('grieta', 7.5, 0), ['salto_largo']) && !E.saltoCabe(sa('grieta', 7.5, 0), []));
  assert.ok(E.saltoCabe(sa('grieta', 7.2, 0), ['doble_salto']), 'el doble salto también vale para un salto largo');
  assert.ok(E.saltoCabe(sa('pared', 3, 12, { ancho: 3.2 }), ['salto_pared']) && !E.saltoCabe(sa('pared', 3, 12, { ancho: 4.5 }), ['salto_pared']));
});

test('mundo pequeño: semillas lejanas dan comienzos, finales y cumbres distintos', () => {
  const finales = new Set(), comienzos = new Set(), formas = new Set();
  for (let k = 0; k < 12; k++) {
    const j = E.crear({ plantilla: 'plataformas', semilla: 1000 + k * 48611, dificultad: 0.5, mundo: true, id: 'v' }).juego;
    const noL = j.tramos.filter(t => t.tipo !== 'llano'), i = noL.findIndex(t => t.tipo === 'tejados');
    finales.add(noL.slice(-3).map(t => t.tipo).join('>'));
    comienzos.add(noL.slice(i + 1, i + 4).map(t => t.tipo).join('>'));
    formas.add(j.tramos[j.tramos.length - 1].cumbre);
    assert.ok(j.jugable, 'semilla ' + (1000 + k * 48611));
  }
  assert.ok(finales.size >= 4, 'finales: ' + [...finales].join(' | '));
  assert.ok(comienzos.size >= 4, 'comienzos: ' + [...comienzos].join(' | '));
  assert.ok(formas.size >= 2, 'cumbres: ' + [...formas].join(' | '));
});

test('mundo pequeño: peligros y enemigos (evitables, lejos de los saltos, crecen con la dificultad)', () => {
  const nada = E.crear({ plantilla: 'plataformas', semilla: 1000, dificultad: 0.1, mundo: true, id: 'p' });
  assert.deepStrictEqual(nada.juego.peligros, []);
  assert.ok(!E.crear({ plantilla: 'plataformas', semilla: 1000, dificultad: 1, id: 'p' }).juego.peligros, 'sin mundo no hay peligros');
  const vistos = new Set();
  for (const [bioma, nueva] of [['templado', 'patrulla'], ['otono', 'rodante'], ['desierto', 'pinchos'], ['nevado', 'pendulo'], ['volcanico', 'llamarada']]) {
    const esc = E.crear({ plantilla: 'plataformas', semilla: 1000, bioma, dificultad: 0.9, mundo: true, id: 'p' }), j = esc.juego;
    assert.ok(j.peligros.length >= 2, bioma + ': ' + j.peligros.length + ' peligros');
    assert.deepStrictEqual(E.comprobarPeligros(esc, j.peligros, j.saltos), [], bioma);
    const permitidas = E.CLASES_PELIGRO.slice(0, E.CLASES_PELIGRO.indexOf(nueva) + 1);
    for (const p of j.peligros) {
      vistos.add(p.clase);
      assert.ok(permitidas.includes(p.clase), bioma + ': ' + p.clase + ' aún no toca');
      const el = esc.elementos.find(e => e.id === p.id);
      assert.ok(el && el.tipo === 'peligro');
      // la función del tiempo: la patrulla no sale de a–b; el rodante desaparece al acabar; los ciclos dejan ≥ 1,2 s
      for (let t = 0; t < 20; t += 0.05) {
        const e = E.estadoPeligro(el, t);
        if (p.clase === 'patrulla') assert.ok(Math.min(Math.hypot(e.x - p.a.x, e.z - p.a.z), Math.hypot(e.x - p.b.x, e.z - p.b.z)) <= Math.hypot(p.a.x - p.b.x, p.a.z - p.b.z) + 0.05);
        if (p.clase === 'rodante' && e.visible) assert.ok(e.y >= Math.min(...p.puntos.map(q => q.y)) && e.y <= Math.max(...p.puntos.map(q => q.y)) + p.radio + 1e-6);
      }
      if (p.ciclo) assert.ok((1 - p.ciclo.fuera) * p.ciclo.periodo >= 1.2 - 1e-9);
    }
  }
  assert.deepStrictEqual([...vistos].sort(), [...E.CLASES_PELIGRO].sort());
  // los que no son patrullas, cada uno en un paso estrecho (tramo 'paso') que no se rodea
  const esc = E.crear({ plantilla: 'plataformas', semilla: 1000, bioma: 'volcanico', dificultad: 0.9, mundo: true, id: 'p' }), j = esc.juego;
  const pasos = j.tramos.filter(t => t.tipo === 'paso');
  assert.ok(pasos.length >= 2 && pasos.every(t => ['puente', 'pasillo', 'cornisa'].includes(t.paso) && t.anchoPaso >= 3 && t.anchoPaso <= 3.6));
  for (const p of j.peligros.filter(p => p.clase !== 'patrulla')) assert.ok(p.paso && pasos.some(t => p.s >= t.s0 && p.s <= t.s1), p.clase + ' fuera de un paso');
  // con peligros, el nivel es el mismo que sin ellos (se ponen con otro azar sobre el nivel ya hecho)
  const a = E.crear({ plantilla: 'plataformas', semilla: 1000, dificultad: 0.9, mundo: true, id: 'p' }), b = E.crear({ plantilla: 'plataformas', semilla: 1000, dificultad: 0.9, mundo: true, id: 'p', peligros: [] });
  assert.deepStrictEqual(a.juego.ruta, b.juego.ruta);
  assert.deepStrictEqual(b.juego.peligros, []);
});

test('mundo pequeño: formas de nivel (espiral, lago, valle, zigzag, cresta, terrazas), todas jugables y con pueblo', () => {
  for (const forma of ['espiral', 'lago', 'valle', 'zigzag', 'cresta', 'terrazas']) {
    const esc = E.crear({ plantilla: 'plataformas', semilla: 4242, mundo: true, dificultad: 0.6, bioma: 'templado', forma, id: 'f' }), j = esc.juego;
    assert.strictEqual(j.forma, forma);
    assert.ok(j.jugable, forma + ': ' + j.problemas.slice(0, 2).join(' | '));
    assert.ok(esc.elementos.some(e => e.tipo === 'pueblo'), forma + ': sin pueblo');
    if (forma === 'lago') assert.ok(esc.elementos.some(e => e.tipo === 'lago' && e.props.radio >= 35), 'lago grande en el centro del anillo');
  }
  // por semilla, la forma cambia (y para cada semilla es siempre la misma)
  const formas = new Set();
  for (let k = 0; k < 12; k++) formas.add(E.crear({ plantilla: 'plataformas', semilla: 1000 + k * 48611, mundo: true, dificultad: 0.3, id: 'f' }).juego.forma);
  assert.ok(formas.size >= 4, [...formas].join(','));
});

test('plantilla «Mundo de plataformas»: la misma que plataformas con mundo: true', () => {
  assert.ok(E.PLANTILLAS['mundo-plataformas']);
  const a = E.crear({ plantilla: 'mundo-plataformas', semilla: 4242, bioma: 'otono', dificultad: 0.6, id: 'x' });
  const b = E.crear({ plantilla: 'plataformas', mundo: true, semilla: 4242, bioma: 'otono', dificultad: 0.6, id: 'x' });
  assert.ok(a.juego.mundo && a.juego.jugable && a.plantilla === 'mundo-plataformas');
  assert.deepStrictEqual(a.juego.ruta, b.juego.ruta);
  assert.deepStrictEqual(E.crear({ plantilla: 'mundo-plataformas', semilla: 4242, peligros: [], id: 'x' }).juego.peligros, []);
});

// Constructor 3D de todas las casas individuales del Creador de Pueblos para colocación directa en el escenario.
// Soporta las 3 familias:
//   1) Casas GLB de glb/pueblo/ (casa_entramado, cabana, casa_andaluza_5v, casa_andaluza_5v_b, casa_rustica, casa_dos_plantas)
//      con variantes reales de tejado/piedra/madera/encalado/flores y versión espejo mediante CasasGLBLib.
//   2) Cabañas artesanales de madera procedurales mediante CasaMaderaLib (madera_cabana, madera_piedra, madera_taller, madera_choza, madera_rota).
//   3) Casas arquitectónicas de piedra y tejado (piedra_aldeana, piedra_senorial, piedra_torre, piedra_enana) con
//      texturas fotográficas reales de assets/texturas/, cimiento subterráneo, aleros, ventanas cálidas y detalles.
import * as THREE from 'three';

const rutaMundos = r => (typeof r === 'string' && r && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(r) ? (globalThis.MUNDOS_BASE || '') : '') + r;

let _promLibs = null;
function cargarScript(src) {
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = rutaMundos(src);
    s.onload = ok;
    s.onerror = () => mal(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
}

// Carga ligera bajo demanda solo de CasasGLBLib y CasaMaderaLib (sin obligar a cargar village-core entero)
export function asegurarLibsCasas() {
  if (window.CasasGLBLib && window.CasaMaderaLib) return Promise.resolve({ glb: window.CasasGLBLib, madera: window.CasaMaderaLib });
  if (!_promLibs) {
    _promLibs = (async () => {
      if (!window.PBRRelieve) await cargarScript('js/pbr-relieve.js');
      if (!window.CasaMaderaLib) await cargarScript('js/casa-madera.js');
      if (!window.CasasGLBLib) await cargarScript('js/casas-glb.js');
      return { glb: window.CasasGLBLib, madera: window.CasaMaderaLib };
    })();
    _promLibs.catch(() => { _promLibs = null; });
  }
  return _promLibs;
}

const _texCache = new Map();
function texFoto(ruta, repX = 1, repY = 1) {
  const key = `${ruta}|${repX}|${repY}`;
  if (_texCache.has(key)) return _texCache.get(key);
  const t = new THREE.TextureLoader().load(rutaMundos('assets/texturas/' + ruta + '.jpg'));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _texCache.set(key, t);
  return t;
}

function crearCimiento(w, d, h = 1.05, texPiedra = 'piedra/t01') {
  const geo = new THREE.BoxGeometry(w + 0.36, h, d + 0.36);
  const tC = texFoto(texPiedra, Math.max(1, Math.round(w / 2.2)), 1);
  const mat = new THREE.MeshStandardMaterial({
    map: tC,
    roughness: 0.9,
    metalness: 0.03,
    color: 0xd8d2c6
  });
  if (window.PBRRelieve) window.PBRRelieve.aplicarRelieveFoto(THREE, mat, tC, { fuerza: 3.5, escala: 1.2, rugMin: 0.60, rugMax: 0.95 });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = -h * 0.5 + 0.14;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Aplica textura foto personalizada a un clon de material de casa GLB
function aplicarOverrideMatGLB(mat, grupoTex, texId, canal) {
  const m = mat.clone();
  const base = window.CasasGLBLib.textura(THREE, grupoTex, texId);
  const t = new THREE.Texture();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (canal) {
    t.channel = canal;
    t.repeat.set(1, 1);
  } else if (mat.map) {
    t.offset.copy(mat.map.offset);
    t.repeat.copy(mat.map.repeat);
    t.rotation = mat.map.rotation;
    t.center.copy(mat.map.center);
  }
  t.source = base.source;
  t.needsUpdate = true;
  if (base.image && !base.image.complete) {
    base.image.addEventListener('load', () => { t.needsUpdate = true; }, { once: true });
  }
  m.map = t;
  m.color.setRGB(1.04, 1.04, 1.04);
  m.roughness = Math.min(0.82, Math.max(0.45, m.roughness || 0.7));
  m.metalness = 0.04;
  if (window.PBRRelieve) {
    const esTej = grupoTex === 'tejados';
    const esPiedra = grupoTex === 'piedra';
    window.PBRRelieve.aplicarRelieveFoto(THREE, m, t, {
      fuerza: esTej ? 3.4 : (esPiedra ? 3.5 : 2.7),
      escala: esTej ? 1.15 : (esPiedra ? 1.2 : 0.95),
      rugMin: esTej ? 0.48 : 0.56,
      rugMax: esTej ? 0.86 : 0.94
    });
  }
  return m;
}

// Construye una casa GLB individual (entramado, cabaña o cualquiera de las 4 andaluzas)
async function poblarCasaGLB(grupo, modelo, p, onListo) {
  const { glb: L } = await asegurarLibsCasas();
  if (!L || !L.MODELOS[modelo]) return;
  const protos = await L.cargar(THREE, L.BASE, [modelo]);
  const pr = protos[modelo];
  if (!pr || !grupo.parent) return;

  // Limpia placeholder previo
  while (grupo.children.length) grupo.remove(grupo.children[0]);

  const def = L.MODELOS[modelo];
  const nVar = 12;
  const vars = L.variantes(modelo, nVar, (p.semilla || 1) + 17);
  const varObj = vars[((p.variante || 0) % vars.length + vars.length) % vars.length];
  const espejo = !!p.espejo && !!def.espejo;
  const lista = espejo && pr.cercaEspejo ? pr.cercaEspejo : pr.cerca;

  // Aplica overrides manuales del usuario (tejado / piedra / madera) si los eligió
  const cont = new THREE.Group();
  cont.name = 'casa_glb_' + modelo;
  for (const parte of lista) {
    const nom = parte.nombre || '';
    let mat = parte.material;
    const cambioVar = varObj.cambios[nom];

    if (p.tejado && /^tejado/i.test(nom)) {
      mat = aplicarOverrideMatGLB(mat, 'tejados', p.tejado, modelo === 'casa_entramado' ? 1 : 0);
    } else if (p.piedra && /^piedra/i.test(nom)) {
      mat = aplicarOverrideMatGLB(mat, 'piedra', p.piedra, 0);
    } else if (p.madera && /^madera/i.test(nom)) {
      mat = aplicarOverrideMatGLB(mat, 'madera', p.madera, 0);
    } else if (cambioVar) {
      // Construye material de variante usando CasasGLBLib internamente vía construir() o clon rápido
      mat = aplicarCambioVariante(mat, cambioVar, varObj.id);
    }

    const m = new THREE.Mesh(parte.geometria, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    cont.add(m);
  }

  // Zócalo enterrado sutil para que la casa nunca flote en pendientes del terreno
  const [hw, hd] = def.huella || [8, 8];
  const piedraBase = p.piedra ? ('piedra/' + p.piedra) : (def.familia === 'andaluza' ? 'piedra/t07' : 'piedra/t01');
  cont.add(crearCimiento(hw * 0.94, hd * 0.94, 1.15, piedraBase));
  grupo.add(cont);
  if (onListo) onListo();
}

function aplicarCambioVariante(mat, cambio, claveVar) {
  const L = window.CasasGLBLib;
  if (!cambio) return mat;
  if (cambio.soloTinte && cambio.encalado) {
    const m = mat.clone();
    const ti = cambio.tinte || [1, 1, 1];
    const u = { uTinteCal: { value: new THREE.Color(ti[0], ti[1], ti[2]) } };
    m.onBeforeCompile = sh => {
      sh.uniforms.uTinteCal = u.uTinteCal;
      sh.fragmentShader = 'uniform vec3 uTinteCal;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 cc = diffuseColor.rgb;
          float l = dot(cc, vec3(0.299, 0.587, 0.114));
          float sat = max(cc.r, max(cc.g, cc.b)) - min(cc.r, min(cc.g, cc.b));
          float cal = smoothstep(0.22, 0.5, l) * (1.0 - smoothstep(0.06, 0.18, sat));
          diffuseColor.rgb = mix(cc, cc * uTinteCal, cal);
        }`);
    };
    m.customProgramCacheKey = () => 'encalado_ind_' + claveVar;
    return m;
  }
  if (cambio.soloTinte) {
    const m = mat.clone();
    const ti = cambio.tinte || [1, 1, 1];
    if (cambio.absoluto) m.color.setRGB(ti[0], ti[1], ti[2]);
    else if (m.map) m.color.setRGB(Math.min(2, ti[0]), Math.min(2, ti[1]), Math.min(2, ti[2]));
    else m.color.setRGB(Math.min(1, m.color.r * ti[0]), Math.min(1, m.color.g * ti[1]), Math.min(1, m.color.b * ti[2]));
    return m;
  }
  if (cambio.grupo && cambio.id && L) {
    return aplicarOverrideMatGLB(mat, cambio.grupo, cambio.id, cambio.canal || 0);
  }
  return mat;
}

// Construye una cabaña artesanal de madera usando CasaMaderaLib
async function poblarCasaMadera(grupo, modelo, p, onListo) {
  const { madera: M } = await asegurarLibsCasas();
  if (!M) return;
  if (!grupo.parent) return;
  while (grupo.children.length) grupo.remove(grupo.children[0]);

  const tipoMap = {
    madera_cabana: 'cabana',
    madera_piedra: 'piedra',
    madera_taller: 'taller',
    madera_choza: 'choza',
    madera_rota: 'rota'
  };
  const varianteTipo = tipoMap[modelo] || 'cabana';
  const sem = (p.semilla || 1) + (p.variante || 0) * 131;
  const baseTex = M.varianteTextura ? M.varianteTextura(sem) : {};
  const texOpts = Object.assign({}, baseTex);
  if (p.madera) texOpts.madera = 'assets/texturas/madera/' + p.madera + '.jpg';
  if (p.tejado) texOpts.tejas = 'assets/texturas/tejados/' + p.tejado + '.jpg';
  if (p.piedra) texOpts.piedra = 'assets/texturas/piedra/' + p.piedra + '.jpg';

  const dims = varianteTipo === 'taller' ? { ancho: 8.6, fondo: 6.4, alto: 3.1 }
    : varianteTipo === 'choza' ? { ancho: 5.0, fondo: 4.4, alto: 2.3 }
      : { ancho: 7.0, fondo: 5.8, alto: 2.75 };

  const partes = M.partes(THREE, {
    variante: varianteTipo,
    ancho: dims.ancho,
    fondo: dims.fondo,
    alto: dims.alto,
    hundir: 1.05,
    semilla: sem
  });
  const mats = M.materiales(THREE, texOpts);
  const cont = new THREE.Group();
  cont.name = 'casa_madera_' + varianteTipo;
  if (p.espejo) cont.scale.x = -1;

  for (const [clave, geo] of Object.entries(partes)) {
    if (!geo) continue;
    const mat = mats[clave] || mats.madera;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    cont.add(m);
  }
  grupo.add(cont);
  if (onListo) onListo();
}

// Construye casas arquitectónicas de piedra y tejado (aldeana, señorial/posada, torre medieval, enana)
function construirCasaPiedra(modelo, p) {
  const g = new THREE.Group();
  g.name = 'casa_piedra_' + modelo;
  if (p.espejo) g.scale.x = -1;

  const v = Math.abs(Math.floor(p.variante || 0));
  const piedrasPal = ['t01', 't02', 't04', 't05', 't08', 't09', 't10', 't06'];
  const tejadosPal = ['t01', 't02', 't04', 't08', 't09', 't03', 't10', 't06'];
  const maderasPal = ['t05', 't01', 't06', 't09', 't03', 't07'];

  const idPiedra = p.piedra || (modelo === 'piedra_enana' ? 't08' : modelo === 'piedra_torre' ? 't06' : piedrasPal[v % piedrasPal.length]);
  const idTejado = p.tejado || (modelo === 'piedra_torre' ? 't02' : modelo === 'piedra_enana' ? 't03' : tejadosPal[(v + 1) % tejadosPal.length]);
  const idMadera = p.madera || maderasPal[(v + 2) % maderasPal.length];

  const tP = texFoto('piedra/' + idPiedra, 2.2, 1.8);
  const tZ = texFoto('piedra/' + (idPiedra === 't02' ? 't01' : 't06'), 2.4, 1.2);
  const tT = texFoto('tejados/' + idTejado, 2.6, 2.0);
  const tM = texFoto('madera/' + idMadera, 1.6, 1.6);
  const tD = texFoto('madera/t05', 1, 1.5);
  const matPiedra = new THREE.MeshStandardMaterial({ map: tP, roughness: 0.88, metalness: 0.03 });
  const matZocalo = new THREE.MeshStandardMaterial({ map: tZ, roughness: 0.92, metalness: 0.04, color: 0xbcb5a8 });
  const matTejado = new THREE.MeshStandardMaterial({ map: tT, roughness: 0.76, metalness: 0.06 });
  const matMadera = new THREE.MeshStandardMaterial({ map: tM, roughness: 0.82, metalness: 0.03, color: 0xccb89e });
  const matMetal = new THREE.MeshStandardMaterial({ color: modelo === 'piedra_enana' ? 0xb8863c : 0x30343a, roughness: 0.36, metalness: 0.82 });
  const matVentana = new THREE.MeshStandardMaterial({ color: 0xffd58a, emissive: 0xffa638, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.1 });
  const matPuerta = new THREE.MeshStandardMaterial({ map: tD, color: 0x7a5436, roughness: 0.85 });
  if (window.PBRRelieve) {
    window.PBRRelieve.aplicarRelieveFoto(THREE, matPiedra, tP, { fuerza: 3.6, escala: 1.25, rugMin: 0.58, rugMax: 0.95 });
    window.PBRRelieve.aplicarRelieveFoto(THREE, matZocalo, tZ, { fuerza: 3.8, escala: 1.3, rugMin: 0.62, rugMax: 0.96 });
    window.PBRRelieve.aplicarRelieveFoto(THREE, matTejado, tT, { fuerza: 3.5, escala: 1.25, rugMin: 0.46, rugMax: 0.86 });
    window.PBRRelieve.aplicarRelieveFoto(THREE, matMadera, tM, { fuerza: 2.8, escala: 1.0, rugMin: 0.56, rugMax: 0.92 });
    window.PBRRelieve.aplicarRelieveFoto(THREE, matPuerta, tD, { fuerza: 2.8, escala: 1.0, rugMin: 0.54, rugMax: 0.90 });
    const mrM = window.PBRRelieve.microRelieve(THREE, 'metal');
    if (mrM) { matMetal.normalMap = mrM.normalMap; matMetal.normalScale = new THREE.Vector2(0.45, 0.45); }
  }

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  const ponerVentana = (x, y, z, ry, w = 1.05, h = 1.35) => {
    const vg = new THREE.Group();
    vg.position.set(x, y, z);
    vg.rotation.y = ry;
    const marco = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, h + 0.24, 0.16), matMadera);
    const vidrio = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.19), matVentana);
    const alfeizar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, 0.12, 0.32), matZocalo);
    alfeizar.position.y = -h * 0.5 - 0.1;
    const cruzV = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.22), matMadera);
    const cruzH = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, 0.22), matMadera);
    // Contraventanas
    for (const s of [-1, 1]) {
      const hoja = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, h + 0.06, 0.08), matPuerta);
      hoja.position.set(s * (w * 0.72), 0, 0.06);
      hoja.rotation.y = -s * 0.24;
      vg.add(hoja);
    }
    vg.add(marco, vidrio, alfeizar, cruzV, cruzH);
    vg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(vg);
  };

  const ponerTejadoDosAguas = (W, D, yBase, hCumbre) => {
    const alero = 0.58;
    const halfW = W * 0.5 + alero;
    const largoVert = Math.hypot(halfW, hCumbre);
    const ang = Math.atan2(hCumbre, halfW);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(largoVert + 0.12, 0.24, D + alero * 2), matTejado, s * halfW * 0.5, yBase + hCumbre * 0.5, 0, 0, 0, -s * ang);
    }
    // Hastiales triangulares de pared
    const shape = new THREE.Shape();
    shape.moveTo(-W * 0.5, 0);
    shape.lineTo(W * 0.5, 0);
    shape.lineTo(0, hCumbre);
    shape.closePath();
    const ext = new THREE.ExtrudeGeometry(shape, { depth: D - 0.06, bevelEnabled: false });
    ext.translate(0, yBase, -(D - 0.06) * 0.5);
    add(ext, matPiedra, 0, 0, 0);
    // Viga cumbrera y vigas de alero
    add(new THREE.BoxGeometry(0.26, 0.28, D + alero * 2 + 0.2), matMadera, 0, yBase + hCumbre + 0.04, 0);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.22, 0.22, D + alero * 2), matMadera, s * halfW, yBase - 0.05, 0);
  };

  const plantas = Math.max(1, Math.min(3, Math.round(p.plantas || (modelo === 'piedra_senorial' ? 2 : modelo === 'piedra_aldeana' ? 1 : 2))));

  if (modelo === 'piedra_torre') {
    const W = 6.2, D = 6.2, H = 7.4 + (plantas - 1) * 2.2;
    add(new THREE.BoxGeometry(W + 0.7, 2.2, D + 0.7), matZocalo, 0, 0.1, 0); // cimiento profundo bajo suelo
    add(new THREE.BoxGeometry(W, H, D), matPiedra, 0, H * 0.5 + 0.6, 0);
    // Cornisa almenada
    const yTop = H + 0.6;
    add(new THREE.BoxGeometry(W + 0.8, 0.55, D + 0.8), matZocalo, 0, yTop + 0.25, 0);
    for (let k = -2; k <= 2; k += 2) {
      add(new THREE.BoxGeometry(1.1, 0.95, 0.45), matPiedra, k * 1.35, yTop + 0.95, D * 0.5 + 0.18);
      add(new THREE.BoxGeometry(1.1, 0.95, 0.45), matPiedra, k * 1.35, yTop + 0.95, -D * 0.5 - 0.18);
      add(new THREE.BoxGeometry(0.45, 0.95, 1.1), matPiedra, W * 0.5 + 0.18, yTop + 0.95, k * 1.35);
      add(new THREE.BoxGeometry(0.45, 0.95, 1.1), matPiedra, -W * 0.5 - 0.18, yTop + 0.95, k * 1.35);
    }
    // Aguja piramidal de pizarra + veleta
    add(new THREE.ConeGeometry(W * 0.66, 4.2, 4), matTejado, 0, yTop + 2.6, 0, 0, Math.PI * 0.25, 0);
    add(new THREE.CylinderGeometry(0.05, 0.08, 1.3, 6), matMetal, 0, yTop + 5.1, 0);
    // Portón y ventanas altas
    add(new THREE.BoxGeometry(1.75, 2.6, 0.35), matPuerta, 0, 1.45, D * 0.5 + 0.05);
    add(new THREE.BoxGeometry(2.15, 0.32, 0.45), matZocalo, 0, 2.85, D * 0.5 + 0.1);
    ponerVentana(0, yTop - 2.2, D * 0.5 + 0.04, 0, 1.1, 1.6);
    ponerVentana(W * 0.5 + 0.04, yTop - 3.6, 0, Math.PI * 0.5, 0.9, 1.5);
    ponerVentana(-W * 0.5 - 0.04, yTop - 3.6, 0, -Math.PI * 0.5, 0.9, 1.5);
    return g;
  }

  if (modelo === 'piedra_enana') {
    const W = 8.6, D = 7.2, H = 4.2 + (plantas - 1) * 1.6;
    add(new THREE.BoxGeometry(W + 0.9, 2.0, D + 0.9), matZocalo, 0, 0.0, 0);
    add(new THREE.BoxGeometry(W, H, D), matPiedra, 0, H * 0.5 + 0.5, 0);
    // Pilastras enanas octogonales en esquinas con bandas de bronce
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add(new THREE.BoxGeometry(0.95, H + 0.6, 0.95), matZocalo, sx * (W * 0.5 + 0.05), H * 0.5 + 0.5, sz * (D * 0.5 + 0.05));
        add(new THREE.BoxGeometry(1.06, 0.24, 1.06), matMetal, sx * (W * 0.5 + 0.05), H + 0.3, sz * (D * 0.5 + 0.05));
      }
    }
    // Cubierta escalonada pesada de pizarra y bronce
    const yT = H + 0.5;
    add(new THREE.BoxGeometry(W + 1.0, 0.55, D + 1.0), matZocalo, 0, yT + 0.25, 0);
    add(new THREE.BoxGeometry(W * 0.84, 1.25, D * 0.84), matTejado, 0, yT + 1.1, 0);
    add(new THREE.BoxGeometry(W * 0.56, 0.65, D * 0.56), matMetal, 0, yT + 1.9, 0);
    // Chimenea de forja humeante
    add(new THREE.BoxGeometry(1.3, 2.8, 1.3), matZocalo, -W * 0.28, yT + 2.2, -D * 0.2);
    // Portón biselado con marco de bronce
    add(new THREE.BoxGeometry(2.4, 2.9, 0.45), matMetal, 0, 1.65, D * 0.5 + 0.08);
    add(new THREE.BoxGeometry(1.9, 2.55, 0.52), matPuerta, 0, 1.5, D * 0.5 + 0.1);
    ponerVentana(-2.6, 2.3, D * 0.5 + 0.04, 0, 1.0, 1.0);
    ponerVentana(2.6, 2.3, D * 0.5 + 0.04, 0, 1.0, 1.0);
    return g;
  }

  if (modelo === 'piedra_senorial') {
    const W = 10.6, D = 8.2, H1 = 3.6, H2 = 3.1 * Math.max(1, plantas - 1);
    const H = H1 + H2;
    add(new THREE.BoxGeometry(W + 0.7, 2.0, D + 0.7), matZocalo, 0, 0.0, 0);
    add(new THREE.BoxGeometry(W, H1, D), matPiedra, 0, H1 * 0.5 + 0.5, 0);
    // Planta superior ligeramente volada con entramado
    const matEstuco = new THREE.MeshStandardMaterial({ map: texFoto('piedra/t07', 2, 1.5), color: 0xf0e6d2, roughness: 0.86 });
    add(new THREE.BoxGeometry(W + 0.45, H2, D + 0.45), matEstuco, 0, H1 + 0.5 + H2 * 0.5, 0);
    // Vigas horizontales y verticales de fachada
    add(new THREE.BoxGeometry(W + 0.62, 0.28, D + 0.62), matMadera, 0, H1 + 0.5, 0);
    for (let x = -W * 0.48; x <= W * 0.49; x += W * 0.24) {
      add(new THREE.BoxGeometry(0.22, H2, 0.16), matMadera, x, H1 + 0.5 + H2 * 0.5, D * 0.5 + 0.22);
      add(new THREE.BoxGeometry(0.22, H2, 0.16), matMadera, x, H1 + 0.5 + H2 * 0.5, -D * 0.5 - 0.22);
    }
    ponerTejadoDosAguas(W + 0.45, D + 0.45, H + 0.5, 3.1);
    // Chimenea de piedra
    add(new THREE.BoxGeometry(1.15, 3.4, 1.15), matZocalo, W * 0.3, H + 2.2, -D * 0.22);
    // Porche con pilares y balcón superior + letrero colgante de posada
    add(new THREE.BoxGeometry(4.2, 0.24, 2.0), matMadera, 0, 3.55, D * 0.5 + 1.0);
    add(new THREE.BoxGeometry(4.2, 0.95, 0.14), matMadera, 0, 4.1, D * 0.5 + 1.92);
    for (const sx of [-1.85, 1.85]) add(new THREE.BoxGeometry(0.26, 3.5, 0.26), matMadera, sx, 1.8, D * 0.5 + 1.85);
    add(new THREE.BoxGeometry(1.65, 2.55, 0.28), matPuerta, 0, 1.45, D * 0.5 + 0.06);
    // Cartel colgante
    add(new THREE.BoxGeometry(0.1, 0.1, 1.3), matMetal, 2.3, 3.5, D * 0.5 + 0.65);
    add(new THREE.BoxGeometry(0.08, 0.75, 0.95), matMadera, 2.3, 3.0, D * 0.5 + 0.85);
    // Ventanas
    ponerVentana(-3.1, 2.1, D * 0.5 + 0.05, 0);
    ponerVentana(3.1, 2.1, D * 0.5 + 0.05, 0);
    ponerVentana(-3.0, H1 + 2.0, D * 0.5 + 0.25, 0);
    ponerVentana(0, H1 + 2.0, D * 0.5 + 0.25, 0);
    ponerVentana(3.0, H1 + 2.0, D * 0.5 + 0.25, 0);
    ponerVentana(W * 0.5 + 0.05, 2.1, 0, Math.PI * 0.5);
    ponerVentana(-W * 0.5 - 0.05, 2.1, 0, -Math.PI * 0.5);
    return g;
  }

  // piedra_aldeana (por defecto)
  const W = 8.0, D = 6.8, H = 3.4 + (plantas - 1) * 2.5;
  add(new THREE.BoxGeometry(W + 0.65, 1.9, D + 0.65), matZocalo, 0, 0.0, 0);
  add(new THREE.BoxGeometry(W, H, D), matPiedra, 0, H * 0.5 + 0.45, 0);
  // Esquinas reforzadas de sillar
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add(new THREE.BoxGeometry(0.42, H + 0.1, 0.42), matZocalo, sx * (W * 0.5), H * 0.5 + 0.45, sz * (D * 0.5));
  }
  ponerTejadoDosAguas(W, D, H + 0.45, 2.55);
  // Chimenea + escalón y puerta con tejadillo
  add(new THREE.BoxGeometry(0.95, 2.8, 0.95), matZocalo, -W * 0.28, H + 1.9, -D * 0.18);
  add(new THREE.BoxGeometry(1.4, 2.35, 0.26), matPuerta, -1.2, 1.35, D * 0.5 + 0.06);
  add(new THREE.BoxGeometry(2.1, 0.18, 1.15), matTejado, -1.2, 2.75, D * 0.5 + 0.52, 0.26, 0, 0);
  add(new THREE.BoxGeometry(1.85, 0.32, 0.9), matZocalo, -1.2, 0.18, D * 0.5 + 0.42);
  ponerVentana(1.85, 2.0, D * 0.5 + 0.05, 0);
  if (plantas >= 2) {
    ponerVentana(-1.7, 4.7, D * 0.5 + 0.05, 0);
    ponerVentana(1.7, 4.7, D * 0.5 + 0.05, 0);
  }
  ponerVentana(W * 0.5 + 0.05, 2.0, 0, Math.PI * 0.5);
  ponerVentana(-W * 0.5 - 0.05, 2.0, 0, -Math.PI * 0.5);
  return g;
}

/**
 * Construye cualquier casa del catálogo CASAS_PUEBLO como THREE.Group centrado en su base (y = 0).
 * Las casas GLB y de madera cargan sus modelos/bibliotecas de forma asíncrona sobre el grupo devuelto.
 */
export function crearCasaPueblo3D(el, ctx) {
  const p = el.props || {};
  const modelo = p.modelo || 'casa_entramado';
  const def = (window.Escenario && window.Escenario.CASAS_PUEBLO && window.Escenario.CASAS_PUEBLO[modelo]) || { motor: 'glb', huella: [8, 8], alto: 7 };

  if (def.motor === 'piedra') {
    return construirCasaPiedra(modelo, p);
  }

  const g = new THREE.Group();
  g.name = 'casa_pueblo_' + modelo;

  // Silueta provisional inmediata mientras cargan los .glb o scripts (para poder seleccionarla al instante)
  const [hw, hd] = def.huella || [8, 8];
  const hProv = Math.max(4, (def.alto || 6) * 0.6);
  const prov = new THREE.Mesh(
    new THREE.BoxGeometry(hw * 0.85, hProv, hd * 0.85).translate(0, hProv * 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0xc9bca4, roughness: 0.9, transparent: true, opacity: 0.45 })
  );
  g.add(prov);

  const alTerminar = () => { if (ctx && ctx.escena && ctx.escena.o && ctx.escena.o.alCambiar) ctx.escena.o.alCambiar(); };
  if (def.motor === 'madera') {
    poblarCasaMadera(g, modelo, p, alTerminar).catch(e => console.warn('Casa madera', modelo, e));
  } else {
    poblarCasaGLB(g, modelo, p, alTerminar).catch(e => console.warn('Casa GLB', modelo, e));
  }
  return g;
}

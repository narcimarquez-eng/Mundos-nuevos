// Editor de escenarios: terreno, pintura, caminos y elementos sobre un lienzo 3D.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import {
  Escena3D, EDIFICIOS, PILARES_META, PERFILES_RENDIMIENTO, BIOMAS_PBR,
  esTodoFotorrealista, esSinRealismo, estadoPolyHaven,
  limpiarCachePolyHaven, crearOverlayComparador,
  POLYHAVEN_CURADOS, urlMiniaturaPolyHaven, cargarCatalogoPolyHaven
} from './escena-3d.js';
import { ModoPrueba } from './modo-prueba.js';
import { crearMundoAPI } from './api.js';

const E = window.Escenario, A = window.Almacen, CAT = window.CatalogoRPG || [];
const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;
const CLAVE_ACTUAL = 'escenarios.actual';
const RET_PUEBLO = 'escenarios.retornoPueblo', RET_MAZMORRA = 'escenarios.retornoMazmorra';

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------
let esc = null;
let herramienta = 'ver';
let pestana = 'herramienta';
let sel = null;                 // id de elemento o camino seleccionado
let caminoActivo = null;        // id del camino que se edita con la herramienta Caminos
const pincel = { modo: 'subir', radio: 25, fuerza: 0.6, material: 1, objetivo: 0, alto: 15, repisas: 2, escalon: 6, capa: 'suelo', veg: 'hierba', densidad: 0.7 };
const colocar = { tipo: 'arbol', props: {} };
const nuevoCamino = { tipo: 'tierra', ancho: 6, bordes: false };
const nuevaBarrera = { tipo: 'cinta', lado: 'ambos', separacion: 2, tramo: 'asfalto' };
let marcar = null; // { que: 'tramo'|'barrera', d0, lado } mientras se marcan dos puntos del camino
let modoTransform = 'translate';
const deshacer = [], rehacer = [];

// ---------------------------------------------------------------------------
// Three.js
// ---------------------------------------------------------------------------
const lienzo = $('lienzo');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
lienzo.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camara = new THREE.PerspectiveCamera(55, 1, 0.5, 30000);
const orbita = new OrbitControls(camara, renderer.domElement);
orbita.enableDamping = true; orbita.dampingFactor = 0.08; orbita.maxPolarAngle = Math.PI * 0.495; orbita.screenSpacePanning = false;
const tc = new TransformControls(camara, renderer.domElement);
scene.add(tc.getHelper());

let pendientesCarga = 0;
const escena = new Escena3D({
  scene, renderer, editor: true, calidad: 'media', controles: orbita,
  cargarModeloLocal: id => A.cargarModelo(id),
  alCargar: n => { pendientesCarga = n; const s = $('est-carga'); s.hidden = !n; s.textContent = '⏳ Cargando ' + n + ' modelo' + (n === 1 ? '' : 's'); },
  alCambiar: () => { if (sel) marcarSeleccion(); },
  alCambiarFotorrealismo: () => actualizarBtnFoto(),
  alAviso: t => setTimeout(() => aviso(t), 0),
  pueblosReales: (() => { try { return localStorage.getItem('escenarios.pueblosReales') !== '0'; } catch (e) { return true; } })()
});

function actualizarBtnFoto() {
  const btn = $('btn-foto');
  if (!btn || !escena) return;
  const f = escena.getFotorrealismo();
  const todo = esTodoFotorrealista(f), nada = esSinRealismo(f);
  const activos = ['ibl', 'pbr', 'geometria', 'atmosfera', 'post'].filter(k => f[k]).length;
  btn.classList.toggle('activa', !nada);
  btn.innerHTML = nada ? '⬜<span> Sin Realismo</span>' : todo ? '✨<span> Fotorrealista</span>' : `✨<span> Realismo ${activos}/5</span>`;
  const btnComp = $('btn-comparar');
  if (btnComp && overlaySplit) btnComp.classList.toggle('activa', overlaySplit.activo);
}

const overlaySplit = crearOverlayComparador($('vista'), (activo, split) => {
  escena.setComparadorDividido(activo, split);
  actualizarBtnFoto();
  if (pestana === 'escenario') renderPanel();
});

const prueba = new ModoPrueba({
  escena, camara, orbita,
  contenedor: $('vista'),
  domCanvas: renderer.domElement,
  alAviso: aviso,
  alSalir: () => {
    document.body.classList.remove('en-prueba');
    gAsas.visible = true;
    const btn = $('btn-probar');
    if (btn) { btn.classList.remove('activa'); btn.innerHTML = '🎮<span> Probar</span>'; }
    if (sel) seleccionar(sel);
    redimensionar();
    if (pestana === 'escenario') renderPanel();
  }
});

function alternarPrueba(tipo) {
  if (prueba.activo) {
    prueba.detener();
    return;
  }
  if (!esc) return;
  salirBorradoPueblo(false);
  tc.detach();
  cajaSel.visible = false;
  cursor.visible = false;
  gAsas.visible = false;
  document.body.classList.add('en-prueba');
  const btn = $('btn-probar');
  if (btn) { btn.classList.add('activa'); btn.innerHTML = '■<span> Detener</span>'; }
  redimensionar();
  prueba.iniciar(tipo || (esc.plantilla === 'rally' ? 'vehiculo' : 'personaje'));
}

// Cursor del pincel (aro sobre el terreno)
const cursor = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffd690', depthTest: false, transparent: true }));
cursor.renderOrder = 20; cursor.visible = false; scene.add(cursor);
function dibujarCursor(p, r) {
  const n = 64, pts = [];
  for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; pts.push(x, E.sueloEn(esc, x, z) + 0.4, z); }
  cursor.geometry.dispose(); cursor.geometry = new THREE.BufferGeometry(); cursor.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  cursor.visible = true;
}
// Aro rojo de borrado individual dentro de un pueblo 3D
const cursorPueblo = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ff5252', depthTest: false, transparent: true }));
cursorPueblo.renderOrder = 21; cursorPueblo.visible = false; scene.add(cursorPueblo);
let borrarEnPueblo = null; // id del pueblo activo en modo borrado individual 3D

function dibujarCursorPueblo(wx, wz, r) {
  const n = 48, pts = [];
  for (let k = 0; k <= n; k++) {
    const a = k / n * Math.PI * 2;
    const x = wx + Math.cos(a) * r, z = wz + Math.sin(a) * r;
    pts.push(x, E.sueloEn(esc, x, z) + 0.55, z);
  }
  cursorPueblo.geometry.dispose();
  cursorPueblo.geometry = new THREE.BufferGeometry();
  cursorPueblo.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  cursorPueblo.visible = true;
}

function salirBorradoPueblo(restaurarGizmo = true) {
  if (!borrarEnPueblo) return;
  borrarEnPueblo = null;
  cursorPueblo.visible = false;
  if (restaurarGizmo && sel && herramienta === 'ver') {
    const el = E.buscarElemento(esc, sel);
    const g = el && escena.objetos.get(el.id);
    if (g) { tc.attach(g); ajustarTransform(E.TIPOS[el.tipo] || {}); $('modos-transform').hidden = false; }
  }
}

function detectarElementoEnPueblo(el, p) {
  if (!el || el.tipo !== 'pueblo' || !p || !window.PuebloEdits) return null;
  const vivo = escena.pueblosVivos && escena.pueblosVivos.get(el.id);
  if (!vivo || !vivo.pueblo || !vivo.pueblo.editables) return null;
  const cfg = el.props.cfg || {};
  const rad = (cfg.rotation || 0) * Math.PI / 180;
  const cr = Math.cos(rad), sr = Math.sin(rad);
  const dx = p.x - el.x, dz = p.z - el.z;
  const lx = dx * cr + dz * sr;
  const lz = -dx * sr + dz * cr;
  const item = window.PuebloEdits.pickAny(vivo.pueblo.editables, lx, lz);
  if (!item) return null;
  const wx = el.x + item.x * cr - item.z * sr;
  const wz = el.z + item.x * sr + item.z * cr;
  return Object.assign({}, item, { wx, wz });
}

function reconstruirPuebloYa(el) {
  if (!el) return;
  escena._quitarPueblo(el.id);
  escena._tPueblos = 1.0;
  escena._pueblosCerca(camara, 0);
}
// Caja de la selección
const cajaSel = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#ffd690'));
cajaSel.visible = false; scene.add(cajaSel);
// Puntos de control del camino activo
const gAsas = new THREE.Group(); scene.add(gAsas);

function redimensionar() {
  const r = lienzo.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camara.aspect = r.width / Math.max(1, r.height); camara.updateProjectionMatrix();
}
new ResizeObserver(redimensionar).observe(lienzo);

// ---------------------------------------------------------------------------
// Avisos
// ---------------------------------------------------------------------------
let toastT = 0;
function aviso(txt) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = txt; t.style.opacity = 1;
  clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, 2600);
}

// ---------------------------------------------------------------------------
// Cargar, guardar, deshacer
// ---------------------------------------------------------------------------
let guardarT = 0;
function programarGuardado() {
  clearTimeout(guardarT);
  $('est-msg').textContent = '● sin guardar';
  guardarT = setTimeout(guardarYa, 900);
}
async function guardarYa() {
  clearTimeout(guardarT);
  if (!esc) return;
  try {
    await A.guardarEscenario(E.serializar(esc));
    localStorage.setItem(CLAVE_ACTUAL, esc.id);
    $('est-msg').textContent = '✓ guardado';
  } catch (e) { console.error(e); $('est-msg').textContent = '⚠ no se pudo guardar'; aviso('No se pudo guardar: ' + e.message); }
}
function instantanea() {
  const t = esc.terreno;
  const resto = Object.assign({}, esc, { terreno: Object.assign({}, t, { alturas: null, materiales: null }) });
  resto.terreno.vegetacion = null;
  return { json: JSON.stringify(resto), alturas: t.alturas.slice(), materiales: t.materiales.slice(), vegetacion: t.vegetacion.slice() };
}
function restaurar(s) {
  const o = JSON.parse(s.json);
  o.terreno.alturas = s.alturas.slice(); o.terreno.materiales = s.materiales.slice(); o.terreno.vegetacion = s.vegetacion.slice();
  esc = o;
  tc.detach();
  if (sel && !E.buscarElemento(esc, sel) && !E.buscarCamino(esc, sel)) sel = null;
  if (caminoActivo && !E.buscarCamino(esc, caminoActivo)) caminoActivo = null;
  escena.construir(esc);
  if (sel) seleccionar(sel);
  refrescarTodo();
  programarGuardado();
}
function puntoDeshacer() {
  deshacer.push(instantanea());
  if (deshacer.length > 40) deshacer.shift();
  rehacer.length = 0;
  actualizarBotonesDeshacer();
}
function hacerDeshacer() { if (!deshacer.length) return; rehacer.push(instantanea()); restaurar(deshacer.pop()); actualizarBotonesDeshacer(); }
function hacerRehacer() { if (!rehacer.length) return; deshacer.push(instantanea()); restaurar(rehacer.pop()); actualizarBotonesDeshacer(); }
function actualizarBotonesDeshacer() { $('btn-deshacer').disabled = !deshacer.length; $('btn-rehacer').disabled = !rehacer.length; }

function abrirEscenario(nuevo, encuadrar) {
  esc = nuevo;
  deshacer.length = 0; rehacer.length = 0; actualizarBotonesDeshacer();
  sel = null; caminoActivo = null; tc.detach();
  escena.construir(esc);
  if (encuadrar !== false) encuadre();
  refrescarTodo();
  localStorage.setItem(CLAVE_ACTUAL, esc.id);
  history.replaceState(null, '', '?id=' + encodeURIComponent(esc.id));
}
function encuadre() {
  const tam = esc.terreno.tam, r = E.rangoAlturas(esc);
  if (esc.plantilla === 'minas_moria') {
    const yBase = E.alturaEn(esc, 0, -4);
    orbita.target.set(0, yBase + 9, -10);
    camara.position.set(-6, yBase + 15, 48);
    camara.far = Math.max(8000, tam * 8); camara.updateProjectionMatrix();
    orbita.maxDistance = tam * 3;
    orbita.update();
    return;
  }
  if (esc.plantilla === 'mundo_prueba') {
    const yBase = E.alturaEn(esc, 0, 38);
    orbita.target.set(2, yBase + 6, 16);
    camara.position.set(-14, yBase + 22, 74);
    camara.far = Math.max(8000, tam * 8); camara.updateProjectionMatrix();
    orbita.maxDistance = tam * 3;
    orbita.update();
    return;
  }
  if (esc.plantilla === 'gruta_santuario') {
    const yBase = E.alturaEn(esc, 0, -9);
    orbita.target.set(4, yBase + 6, -6);
    camara.position.set(-8, yBase + 16, 56);
    camara.far = Math.max(8000, tam * 8); camara.updateProjectionMatrix();
    orbita.maxDistance = tam * 3;
    orbita.update();
    return;
  }
  orbita.target.set(0, Math.max(0, (r.min + r.max) / 2 * 0.3), 0);
  camara.position.set(tam * 0.55, Math.max(tam * 0.45, r.max + 50), tam * 0.65);
  camara.far = Math.max(8000, tam * 8); camara.updateProjectionMatrix();
  orbita.maxDistance = tam * 3;
  orbita.update();
}
function enfocar(x, z, dist) {
  const y = E.sueloEn(esc, x, z);
  const dir = camara.position.clone().sub(orbita.target).normalize();
  orbita.target.set(x, y, z);
  camara.position.copy(orbita.target).addScaledVector(dir, dist || 60);
  orbita.update();
}

// ---------------------------------------------------------------------------
// Selección
// ---------------------------------------------------------------------------
function seleccionar(id) {
  if (borrarEnPueblo && borrarEnPueblo !== id) salirBorradoPueblo(false);
  sel = id;
  tc.detach();
  const el = id && E.buscarElemento(esc, id);
  if (el && herramienta === 'ver' && borrarEnPueblo !== el.id) {
    const def = E.TIPOS[el.tipo] || {};
    const g = escena.objetos.get(el.id);
    if (g) { tc.attach(g); ajustarTransform(def); }
  }
  if (id && E.buscarCamino(esc, id)) { caminoActivo = id; if (herramienta !== 'caminos') usarHerramienta('caminos'); }
  marcarSeleccion();
  $('modos-transform').hidden = !(el && herramienta === 'ver' && borrarEnPueblo !== el.id);
  if (id && pestana !== 'seleccion' && el) mostrarPestana('seleccion');
  else renderPanel();
}
function ajustarTransform(def) {
  const area = def.forma === 'area';
  let modo = modoTransform;
  if (area && modo === 'scale') modo = 'translate';
  tc.setMode(modo);
  tc.showX = tc.showZ = modo !== 'rotate';
  tc.showY = true;
  tc.setSpace(modo === 'translate' ? 'world' : 'local');
  document.querySelectorAll('#modos-transform button').forEach(b => { b.classList.toggle('activa', b.dataset.m === modo); b.disabled = area && b.dataset.m !== 'translate'; });
}
function marcarSeleccion() {
  const el = sel && E.buscarElemento(esc, sel);
  const g = el && escena.objetos.get(el.id);
  if (g) { cajaSel.box.setFromObject(g); cajaSel.visible = !cajaSel.box.isEmpty(); if (!cajaSel.visible || (E.TIPOS[el.tipo] || {}).forma === 'area') cajaSel.visible = false; }
  else cajaSel.visible = false;
  dibujarAsas();
}
tc.addEventListener('dragging-changed', e => {
  orbita.enabled = !e.value;
  if (e.value) puntoDeshacer();
  else {
    const el = sel && E.buscarElemento(esc, sel);
    if (el) { escena.actualizarElemento(el); const g = escena.objetos.get(el.id); tc.attach(g); marcarSeleccion(); renderPanel(); programarGuardado(); }
  }
});
tc.addEventListener('objectChange', () => {
  const el = sel && E.buscarElemento(esc, sel);
  const g = tc.object;
  if (!el || !g) return;
  if (tc.mode === 'translate') {
    el.x = E.clamp(g.position.x, -esc.terreno.tam / 2, esc.terreno.tam / 2);
    el.z = E.clamp(g.position.z, -esc.terreno.tam / 2, esc.terreno.tam / 2);
    const suelo = E.alturaEn(esc, el.x, el.z);
    if (tc.axis && tc.axis.includes('Y')) el.y = Math.round((g.position.y - suelo) * 100) / 100;
    g.position.set(el.x, suelo + (el.y || 0), el.z);
  } else if (tc.mode === 'rotate') {
    el.rotY = Math.round(g.rotation.y / DEG * 10) / 10;
  } else if (tc.mode === 'scale') {
    const s = [g.scale.x, g.scale.y, g.scale.z].reduce((a, b) => Math.abs(b - el.escala) > Math.abs(a - el.escala) ? b : a, el.escala);
    el.escala = Math.max(0.01, Math.round(s * 100) / 100);
    g.scale.setScalar(el.escala);
  }
  if (el.tipo === 'arbol') escena.colocar(el, g); // los árboles con modelo se mueven con la vegetación
  if (g.userData.aro) { g.userData.aro.visible = false; }
  marcarSeleccion();
  actualizarCamposPosicion();
});
document.querySelectorAll('#modos-transform button').forEach(b => b.addEventListener('click', () => { modoTransform = b.dataset.m; const el = sel && E.buscarElemento(esc, sel); if (el) ajustarTransform(E.TIPOS[el.tipo] || {}); }));

// ---------------------------------------------------------------------------
// Herramientas y entrada en el lienzo
// ---------------------------------------------------------------------------
function usarHerramienta(h) {
  herramienta = h;
  document.querySelectorAll('#herramientas button').forEach(b => b.classList.toggle('activa', b.dataset.h === h));
  const ver = h === 'ver';
  orbita.mouseButtons = { LEFT: ver ? THREE.MOUSE.ROTATE : null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: ver ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE };
  orbita.touches = { ONE: ver ? THREE.TOUCH.ROTATE : null, TWO: ver ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE };
  cursor.visible = false;
  if (h !== 'ver') salirBorradoPueblo(false);
  if (h !== 'caminos') caminoActivo = null;
  marcar = null;
  if (h !== 'ver') { tc.detach(); $('modos-transform').hidden = true; }
  else if (sel) seleccionar(sel);
  dibujarAsas();
  verVegetacion();
  mostrarPestana('herramienta');
}
document.querySelectorAll('#herramientas button').forEach(b => b.addEventListener('click', () => usarHerramienta(b.dataset.h)));

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function rayoDesde(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camara);
  return raycaster;
}
function puntoTerreno(ev, conAgua) { return escena.rayoTerreno(rayoDesde(ev).ray, conAgua); }
function aPantalla(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(camara), r = renderer.domElement.getBoundingClientRect();
  return { x: (v.x + 1) / 2 * r.width + r.left, y: (1 - v.y) / 2 * r.height + r.top, detras: v.z > 1 };
}

const punteros = new Map();
let trazo = null;     // pincel en marcha: { ultimo, region }
let pulsado = null;   // { x, y, boton, t, ev }
let arrastreAsa = null;

renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('pointerdown', ev => {
  if (prueba.activo) return;
  punteros.set(ev.pointerId, ev);
  if (punteros.size > 1) { terminarTrazo(); pulsado = null; arrastreAsa = null; return; }
  pulsado = { x: ev.clientX, y: ev.clientY, boton: ev.button, t: performance.now() };
  if (tc.dragging || (tc.axis && herramienta === 'ver')) { pulsado = null; return; }
  if (ev.button !== 0) return;
  if (herramienta === 'esculpir' || herramienta === 'pintar') {
    const p = puntoTerreno(ev);
    if (!p) return;
    puntoDeshacer();
    trazo = { punto: p, region: null, objetivo: ['aplanar', 'meseta', 'canon'].includes(pincel.modo) ? E.alturaEn(esc, p.x, p.z) : pincel.objetivo };
    renderer.domElement.setPointerCapture(ev.pointerId);
  } else if (herramienta === 'caminos') {
    const asa = asaCerca(ev);
    if (asa) { puntoDeshacer(); arrastreAsa = asa; renderer.domElement.setPointerCapture(ev.pointerId); }
  }
});
renderer.domElement.addEventListener('pointermove', ev => {
  if (prueba.activo) return;
  if (punteros.has(ev.pointerId)) punteros.set(ev.pointerId, ev);
  const p = puntoTerreno(ev, true);
  if (borrarEnPueblo && herramienta === 'ver') {
    const elP = E.buscarElemento(esc, borrarEnPueblo);
    const hitP = elP && detectarElementoEnPueblo(elP, p);
    if (hitP) {
      dibujarCursorPueblo(hitP.wx, hitP.wz, hitP.r || 2.2);
      $('est-pos').textContent = `🗑 Clic para eliminar: ${hitP.label}`;
    } else {
      cursorPueblo.visible = false;
      $('est-pos').textContent = '🗑 Borrado en pueblo activo · señala una casa, puesto, banco, edificio o calle';
    }
  } else {
    cursorPueblo.visible = false;
    $('est-pos').textContent = p ? `x ${p.x.toFixed(1)}  z ${p.z.toFixed(1)}  ·  altura ${E.alturaEn(esc, p.x, p.z).toFixed(1)} m` : '—';
  }
  if (herramienta === 'esculpir' || herramienta === 'pintar') { if (p) dibujarCursor(p, pincel.radio); else cursor.visible = false; }
  else if (herramienta === 'colocar') {
    const def = E.TIPOS[colocar.tipo];
    if (p && def && def.forma === 'area') dibujarCursor(p, colocar.props.radio || def.radioDefecto || def.props.radio || 20); else cursor.visible = false;
  }
  if (trazo && p) trazo.punto = p;
  if (arrastreAsa && p) {
    const c = E.buscarCamino(esc, arrastreAsa.camino);
    if (c) { c.puntos[arrastreAsa.i] = { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }; escena.construirCaminos(); dibujarAsas(); }
  }
});
function finPuntero(ev) {
  if (prueba.activo) return;
  const estaba = punteros.has(ev.pointerId);
  punteros.delete(ev.pointerId);
  if (trazo) terminarTrazo();
  if (arrastreAsa) { arrastreAsa = null; terminarEdicionCamino(); return; }
  if (!estaba || !pulsado) return;
  const mov = Math.hypot(ev.clientX - pulsado.x, ev.clientY - pulsado.y);
  const boton = pulsado.boton; pulsado = null;
  if (mov > 6 || ev.type === 'pointercancel') return;
  clic(ev, boton);
}
renderer.domElement.addEventListener('pointerup', finPuntero);
renderer.domElement.addEventListener('pointercancel', finPuntero);
renderer.domElement.addEventListener('pointerleave', () => { if (!trazo) cursor.visible = false; cursorPueblo.visible = false; });
renderer.domElement.addEventListener('dblclick', () => { if (prueba.activo) return; if (herramienta === 'caminos' && caminoActivo) { caminoActivo = null; dibujarAsas(); renderPanel(); aviso('Camino terminado'); } });

function aplicarPincel(dt) {
  if (!trazo || !trazo.punto) return;
  const p = trazo.punto;
  let reg;
  if (herramienta === 'esculpir') {
    const escalaF = pincel.modo === 'subir' || pincel.modo === 'bajar' || pincel.modo === 'ruido' ? pincel.fuerza * Math.max(4, pincel.radio * 0.35) * dt * 2.5 : Math.min(1, pincel.fuerza * dt * 6);
    reg = E.esculpir(esc, { modo: pincel.modo, x: p.x, z: p.z, radio: pincel.radio, fuerza: escalaF, objetivo: trazo.objetivo, semilla: 7, alto: pincel.alto, repisas: pincel.repisas, escalon: pincel.escalon });
    escena.actualizarTerreno(reg);
  } else if (pincel.capa === 'vegetacion') {
    reg = E.pintarVegetacion(esc, { x: p.x, z: p.z, radio: pincel.radio, tipo: pincel.veg, densidad: pincel.densidad });
    escena.actualizarTerreno(reg, true);
  } else {
    reg = E.pintar(esc, { x: p.x, z: p.z, radio: pincel.radio, material: pincel.material });
    escena.actualizarTerreno(reg, true);
  }
  trazo.region = unirRegiones(trazo.region, reg);
  dibujarCursor(p, pincel.radio);
}
function unirRegiones(a, b) { if (!a) return Object.assign({}, b); return { i0: Math.min(a.i0, b.i0), i1: Math.max(a.i1, b.i1), j0: Math.min(a.j0, b.j0), j1: Math.max(a.j1, b.j1) }; }
function terminarTrazo() {
  if (!trazo) return;
  const reg = trazo.region; trazo = null;
  if (!reg) return;
  if (herramienta === 'esculpir') {
    escena.actualizarTerreno(); // recalcula el rango de alturas y los colores automáticos
    if (esc.terreno.agua.activa) escena.construirAgua();
    tocarZona(reg);
  }
  programarGuardado();
}
// Tras cambiar el terreno en una región, recoloca lo que queda encima
function tocarZona(reg) {
  const p = E.paso(esc), m = esc.terreno.tam / 2;
  const x0 = -m + reg.i0 * p, x1 = -m + reg.i1 * p, z0 = -m + reg.j0 * p, z1 = -m + reg.j1 * p;
  escena.construirCaminos();
  for (const el of esc.elementos) {
    const r = E.radioElemento(el);
    if (el.x + r < x0 || el.x - r > x1 || el.z + r < z0 || el.z - r > z1) continue;
    escena.actualizarElemento(el);
  }
  if (sel) { const g = escena.objetos.get(sel); if (g && herramienta === 'ver') tc.attach(g); }
  marcarSeleccion();
}

function clic(ev, boton) {
  const p = puntoTerreno(ev, true);
  if (herramienta === 'ver') {
    if (borrarEnPueblo && boton === 0) {
      const elP = E.buscarElemento(esc, borrarEnPueblo);
      if (!elP || elP.tipo !== 'pueblo') { salirBorradoPueblo(false); return; }
      const hitP = detectarElementoEnPueblo(elP, p);
      if (!hitP) { aviso('Señala un elemento concreto del pueblo (puesto, casa, edificio, banco, árbol, muralla o calle)'); return; }
      const op = window.PuebloEdits && window.PuebloEdits.opForDelete(hitP);
      if (!op) return;
      puntoDeshacer();
      const cfg = elP.props.cfg || (elP.props.cfg = E.cfgPuebloPorDefecto(1, 3));
      const base = window.PuebloEdits.baseKey(cfg);
      if (!cfg.edits || cfg.edits.base !== base || !Array.isArray(cfg.edits.ops)) {
        cfg.edits = window.PuebloEdits.emptyEdits(cfg);
      }
      cfg.edits.ops.push(op);
      cursorPueblo.visible = false;
      reconstruirPuebloYa(elP);
      programarGuardado();
      renderPanel();
      aviso('Eliminado del pueblo: ' + hitP.label);
      return;
    }
    const hit = escena.rayoElemento(rayoDesde(ev));
    if (hit) return seleccionar(hit.id);
    const cam = raycaster.intersectObjects(escena.gCaminos.children, false)[0];
    if (cam) return seleccionar(cam.object.userData.caminoId);
    const area = p && areaEn(p.x, p.z);
    return seleccionar(area ? area.id : null);
  }
  if (herramienta === 'borrar') {
    const hit = escena.rayoElemento(rayoDesde(ev));
    const cam = !hit && raycaster.intersectObjects(escena.gCaminos.children, false)[0];
    const area = !hit && !cam && p && areaEn(p.x, p.z, ['bosque', 'rocas', 'lago']);
    const id = hit ? hit.id : cam ? cam.object.userData.caminoId : area ? area.id : null;
    if (!id) return;
    puntoDeshacer();
    borrar(id);
    return;
  }
  if (herramienta === 'colocar') {
    if (!p) return;
    const def = E.TIPOS[colocar.tipo];
    if ((colocar.tipo === 'glb' || colocar.tipo === 'enemigo') && !colocar.props.modelo) { elegirModelo(colocar.tipo === 'enemigo' ? 'enemigos' : null).then(r => { if (r) { colocar.props.modelo = r; renderPanel(); } }); return; }
    puntoDeshacer();
    const el = E.crearElemento(esc, colocar.tipo, Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, E.copiaProfunda(colocar.props));
    if (el.tipo === 'arbol') {
      if (!colocar.props.semilla) el.props.semilla = Math.floor(Math.random() * 99998) + 1;
      el.rotY = Math.floor(Math.random() * 360) - 180;
    }
    if (el.tipo === 'casa_pueblo') {
      const defC = E.CASAS_PUEBLO && E.CASAS_PUEBLO[el.props.modelo];
      if (defC) el.props.huella = defC.huella.slice();
      if (el.props.aleatorio !== false) {
        el.props.variante = Math.floor(Math.random() * 12);
        el.props.semilla = Math.floor(Math.random() * 99998) + 1;
        el.props.espejo = Math.random() < 0.5;
      }
    }
    if (esc.terreno.agua.activa && E.alturaEn(esc, p.x, p.z) < esc.terreno.agua.nivel && def.forma !== 'area') el.y = Math.round((esc.terreno.agua.nivel - E.alturaEn(esc, p.x, p.z)) * 10) / 10;
    if (el.tipo === 'pueblo') { const reg = E.prepararPueblo(esc, el); escena.actualizarTerreno(); tocarZona(reg); }
    if (el.tipo === 'lago') excavarLago(el, false);
    if (el.tipo === 'puente' && !E.ajustarPuenteACamino(esc, el)) aviso('Puente sin camino cerca: colócalo sobre un camino para que se alinee solo');
    if (el.tipo === 'cueva') {
      const semC = el.props.semilla || (Math.floor(Math.random() * 9000) + 100);
      el.props.semilla = semC;
      el.props.bovedas = E.generarBovedasCueva(el.props.numBovedas || 4, semC, el.props.ancho || 6.5, el.props.alto || 5.0, {
        puentesAbismo: el.props.puentesAbismo !== false,
        perfilBoveda: el.props.perfilBoveda
      });
      const orient = E.orientarCuevaEnLadera ? E.orientarCuevaEnLadera(esc, el) : { enLadera: false };
      escena.actualizarElemento(el);
      escena.pradera.invalidar();
      seleccionar(el.id);
      programarGuardado();
      aviso(orient.enLadera
        ? `Cueva perforada en la ladera (${el.props.bovedas.length} bóvedas). Ajusta tamaños, suelos y Poly Haven en el panel.`
        : `Cueva creada (${el.props.bovedas.length} bóvedas). Pulsa «⛰ Envolver con montaña» para excavarla en un macizo.`);
      return;
    }
    escena.actualizarElemento(el);
    sel = el.id; marcarSeleccion();
    programarGuardado();
    renderPanel();
    return;
  }
  if (herramienta === 'caminos') {
    if (marcar && boton === 0) return clicMarcar(p);
    const asa = asaCerca(ev);
    if (asa && boton === 2) { // clic derecho en un punto: quitarlo
      const c = E.buscarCamino(esc, asa.camino);
      puntoDeshacer(); c.puntos.splice(asa.i, 1);
      if (c.puntos.length === 0) { E.quitar(esc, c.id); caminoActivo = null; }
      terminarEdicionCamino(); return;
    }
    if (boton !== 0 || !p) return;
    if (asa) return;
    // ¿Clic sobre un camino que no es el activo? → activarlo
    const cam = raycaster.intersectObjects(escena.gCaminos.children, false)[0];
    if (cam && cam.object.userData.caminoId !== caminoActivo) { caminoActivo = cam.object.userData.caminoId; sel = caminoActivo; dibujarAsas(); renderPanel(); return; }
    puntoDeshacer();
    let c = caminoActivo && E.buscarCamino(esc, caminoActivo);
    if (!c) { c = E.crearCamino(esc, { tipo: nuevoCamino.tipo, ancho: nuevoCamino.ancho, bordes: nuevoCamino.bordes }); caminoActivo = c.id; sel = c.id; }
    const pt = { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 };
    // Si el clic cae sobre el propio camino, se inserta un punto en ese tramo
    const tramo = cam ? tramoCercano(c, pt) : -1;
    if (tramo >= 0) c.puntos.splice(tramo + 1, 0, pt); else c.puntos.push(pt);
    terminarEdicionCamino();
  }
}
// Área (bosque, zona, pueblo…) que contiene el punto: la más pequeña. Los árboles de un bosque no se tocan uno a uno.
function areaEn(x, z, tipos) {
  let mejor = null;
  for (const el of esc.elementos) {
    const def = E.TIPOS[el.tipo];
    if (!def || def.forma !== 'area' || (tipos && !tipos.includes(el.tipo))) continue;
    const r = el.props.radio || 0;
    if (Math.hypot(el.x - x, el.z - z) <= r && (!mejor || r < mejor.props.radio)) mejor = el;
  }
  return mejor;
}
function tramoCercano(c, p) {
  let best = -1, bd = Infinity;
  const n = c.puntos.length, segs = c.cerrado ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const a = c.puntos[k], b = c.puntos[(k + 1) % n];
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    const t = E.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1);
    const d = Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
    if (d < bd) { bd = d; best = k; }
  }
  return bd < c.ancho * 3 ? best : -1;
}
function terminarEdicionCamino() { escena.construirCaminos(); dibujarAsas(); renderPanel(); programarGuardado(); }
function dibujarAsas() {
  for (const o of gAsas.children.slice()) { gAsas.remove(o); o.geometry.dispose(); }
  const c = herramienta === 'caminos' && caminoActivo && E.buscarCamino(esc, caminoActivo);
  if (!c) return;
  const tam = Math.max(1.2, c.ancho * 0.28);
  c.puntos.forEach((p, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(tam, 14, 10), new THREE.MeshBasicMaterial({ color: i === 0 ? '#3fb67a' : i === c.puntos.length - 1 ? '#e0a43a' : '#ffffff', depthTest: false, transparent: true, opacity: 0.9 }));
    m.position.set(p.x, E.sueloEn(esc, p.x, p.z) + tam, p.z); m.renderOrder = 30;
    gAsas.add(m);
  });
}
function asaCerca(ev) {
  const c = caminoActivo && E.buscarCamino(esc, caminoActivo);
  if (!c) return null;
  let best = null, bd = 18;
  c.puntos.forEach((p, i) => { const s = aPantalla(p.x, E.sueloEn(esc, p.x, p.z) + 1, p.z); if (s.detras) return; const d = Math.hypot(s.x - ev.clientX, s.y - ev.clientY); if (d < bd) { bd = d; best = { camino: c.id, i }; } });
  return best;
}

function borrar(id) {
  const el = E.buscarElemento(esc, id);
  E.quitar(esc, id);
  if (el) escena.quitarElemento(id); else escena.construirCaminos();
  if (sel === id) seleccionar(null);
  if (caminoActivo === id) { caminoActivo = null; dibujarAsas(); }
  programarGuardado();
  renderPanel();
  aviso('Borrado');
}
function excavarLago(el, conDeshacer) {
  if (conDeshacer) puntoDeshacer();
  const reg = E.excavarLago(esc, el);
  escena.actualizarTerreno(); tocarZona(reg);
  programarGuardado();
}

// ---------------------------------------------------------------------------
// Bucle
// ---------------------------------------------------------------------------
let tPrev = performance.now(), tFoco = 0;
function bucle(t) {
  const dt = Math.min(0.05, (t - tPrev) / 1000); tPrev = t;
  if (esc) {
    if (prueba.activo) {
      prueba.actualizar(dt);
      escena.actualizar(dt, camara);
    } else {
      // Si el objeto de la selección se ha reconstruido, el control de mover pasa al nuevo
      if (tc.object && !tc.object.parent) { const g = sel && escena.objetos.get(sel); if (g && herramienta === 'ver') tc.attach(g); else tc.detach(); }
      aplicarPincel(dt);
      orbita.update();
      escena.actualizar(dt, camara);
      tFoco += dt;
      if (tFoco > 0.4) {
        tFoco = 0;
        const dist = camara.position.distanceTo(orbita.target);
        escena.setFoco(orbita.target.x, orbita.target.z, E.clamp(dist * 0.9, 60, 900));
      }
    }
    escena.render(camara);
  }
  requestAnimationFrame(bucle);
}
requestAnimationFrame(bucle);

// ---------------------------------------------------------------------------
// Panel lateral
// ---------------------------------------------------------------------------
const cuerpo = $('panel-cuerpo');
function mostrarPestana(p) {
  pestana = p;
  document.querySelectorAll('#pestanas button').forEach(b => b.classList.toggle('activa', b.dataset.p === p));
  renderPanel();
}
document.querySelectorAll('#pestanas button').forEach(b => b.addEventListener('click', () => { mostrarPestana(b.dataset.p); abrirPanelMovil(); }));
function refrescarTodo() { $('inp-nombre').value = esc.nombre; document.title = esc.nombre + ' · Creador de Escenarios'; marcarSeleccion(); renderPanel(); }
function renderPanel() {
  if (!esc) return;
  cuerpo.innerHTML = '';
  if (pestana === 'herramienta') panelHerramienta();
  else if (pestana === 'seleccion') panelSeleccion();
  else panelEscenario();
}

// Pequeñas fábricas de controles
function h(tag, attrs, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of hijos.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const titulo = t => h('h3', null, t);
const ayuda = html => h('p', { class: 'ayuda', html });
function botones(...bs) { return h('div', { class: 'botones' }, bs); }
function boton(txt, fn, cls, title) { return h('button', { class: cls, title, on: { click: fn } }, txt); }
function deslizador(n, valor, min, max, pasoV, fn, fmt) {
  const val = h('span', { class: 'val' }, fmt ? fmt(valor) : valor);
  const inp = h('input', { type: 'range', min, max, step: pasoV, value: valor });
  inp.addEventListener('input', () => { const v = parseFloat(inp.value); val.textContent = fmt ? fmt(v) : v; fn(v, false); });
  inp.addEventListener('change', () => fn(parseFloat(inp.value), true));
  return h('div', { class: 'campo' }, h('label', null, n), val, inp);
}
function numero(n, valor, min, max, pasoV, fn) {
  const inp = h('input', { type: 'number', min, max, step: pasoV || 'any', value: valor });
  inp.addEventListener('change', () => { let v = parseFloat(inp.value); if (isNaN(v)) return; if (min != null) v = Math.max(min, v); if (max != null) v = Math.min(max, v); inp.value = v; fn(v); });
  return h('div', { class: 'campo' }, h('label', null, n), inp);
}
function selector(n, valor, opciones, fn) {
  const s = h('select', null, opciones.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor) }, t)));
  s.addEventListener('change', () => fn(s.value));
  return h('div', { class: 'campo' }, h('label', null, n), s);
}
function casilla(n, valor, fn) {
  const c = h('input', { type: 'checkbox', checked: !!valor });
  c.addEventListener('change', () => fn(c.checked));
  return h('div', { class: 'campo' }, h('label', null, n), c);
}
function texto(n, valor, fn, area) {
  const i = h(area ? 'textarea' : 'input', area ? { rows: 3 } : { type: 'text', value: valor || '' });
  if (area) i.value = valor || '';
  i.addEventListener('change', () => fn(i.value));
  return h('div', { class: 'campo' }, h('label', null, n), i);
}
function color(n, valor, fn) {
  const c = h('input', { type: 'color', value: valor || '#888888' });
  c.addEventListener('input', () => fn(c.value, false));
  c.addEventListener('change', () => fn(c.value, true));
  return h('div', { class: 'campo' }, h('label', null, n), c);
}
function segmentado(opciones, valor, fn) {
  return h('div', { class: 'seg' }, opciones.map(([v, t, title]) => h('button', { class: v === valor ? 'activa' : '', title, on: { click: () => fn(v) } }, t)));
}

// --- Pestaña Herramienta ---
function panelHerramienta() {
  const f = {
    ver: panelVer, esculpir: panelEsculpir, pintar: panelPintar, caminos: panelCaminos, colocar: panelColocar,
    borrar: () => cuerpo.append(titulo('🗑 Borrar'), ayuda('Toca un elemento o un camino para quitarlo. <kbd>Ctrl+Z</kbd> deshace.'))
  }[herramienta];
  f();
}
function panelVer() {
  cuerpo.append(titulo('👆 Ver y seleccionar'),
    ayuda('<b>Ratón:</b> arrastra para girar, botón derecho para desplazar, rueda para acercar. <b>Táctil:</b> un dedo gira, dos dedos acercan y desplazan.'),
    ayuda('Toca un elemento para seleccionarlo y moverlo con las flechas. <kbd>G</kbd> mover · <kbd>R</kbd> girar · <kbd>S</kbd> escalar · <kbd>F</kbd> enfocar · <kbd>Ctrl+D</kbd> duplicar · <kbd>Supr</kbd> borrar.'));
  listaElementos();
}
function listaElementos() {
  cuerpo.append(titulo('Contenido (' + esc.elementos.length + ' elementos, ' + esc.caminos.length + ' caminos)'));
  const lista = h('div', { class: 'lista' });
  const todos = esc.elementos.map(e => ({ id: e.id, ico: (E.TIPOS[e.tipo] || {}).icono || '•', n: e.nombre, s: (E.TIPOS[e.tipo] || {}).nombre || e.tipo }))
    .concat(esc.caminos.map(c => ({ id: c.id, ico: '🛣', n: c.nombre, s: 'Camino · ' + c.puntos.length + ' puntos' })));
  if (!todos.length) lista.append(h('div', { class: 'vacio' }, 'Lienzo vacío. Usa ➕ Colocar o 🛣 Caminos.'));
  for (const t of todos.slice(0, 400)) {
    lista.append(h('div', { class: 'item' + (t.id === sel ? ' sel' : '') }, h('span', null, t.ico), h('span', { class: 't' }, t.n, h('small', null, t.s)),
      boton('◎', () => { const el = E.buscarElemento(esc, t.id); if (el) { enfocar(el.x, el.z, Math.max(40, E.radioElemento(el) * 3)); seleccionar(el.id); } else { const c = E.buscarCamino(esc, t.id); if (c && c.puntos[0]) enfocar(c.puntos[0].x, c.puntos[0].z, 80); seleccionar(t.id); } }, '', 'Ir')));
  }
  cuerpo.append(lista);
}
function panelEsculpir() {
  cuerpo.append(titulo('⛰ Esculpir el relieve'),
    segmentado([['subir', '⬆ Subir'], ['bajar', '⬇ Bajar'], ['suavizar', '〰 Suavizar'], ['aplanar', '▭ Aplanar', 'Aplana a la altura donde empiezas'], ['nivel', '📏 A nivel', 'Lleva el terreno a una altura fija'], ['ruido', '✳ Rugoso'],
      ['meseta', '⏫ Acantilado', 'Levanta una meseta con pared vertical en el borde (arrastra para alargarla)'], ['canon', '🏞 Cañón', 'Excava un cañón de fondo plano con paredes en escalones (arrastra para trazarlo)'], ['terrazas', '🪜 Terrazas', 'Convierte las laderas en escalones con paredes verticales']],
      pincel.modo, v => { pincel.modo = v; renderPanel(); }),
    deslizador('Radio', pincel.radio, 2, Math.max(60, Math.round(esc.terreno.tam / 6)), 1, v => { pincel.radio = v; }, v => v + ' m'),
    deslizador('Fuerza', pincel.fuerza, 0.05, 1, 0.05, v => { pincel.fuerza = v; }, v => Math.round(v * 100) + '%'));
  if (pincel.modo === 'nivel') cuerpo.append(numero('Altura objetivo (m)', pincel.objetivo, -500, 2000, 0.5, v => { pincel.objetivo = v; }));
  if (pincel.modo === 'meseta' || pincel.modo === 'canon') {
    cuerpo.append(deslizador(pincel.modo === 'meseta' ? 'Altura de la pared' : 'Profundidad', pincel.alto, 2, 200, 1, v => { pincel.alto = v; }, v => v + ' m'));
    if (pincel.modo === 'canon') cuerpo.append(deslizador('Repisas en las paredes', pincel.repisas, 1, 5, 1, v => { pincel.repisas = v; }));
    cuerpo.append(ayuda('La altura se mide desde donde empiezas el trazo, así todo el trazo queda al mismo nivel. Para paredes verticales usa «Detalle alto» (513²): con menos puntos salen laderas.'));
  }
  if (pincel.modo === 'terrazas') cuerpo.append(deslizador('Alto de cada escalón', pincel.escalon, 1, 60, 1, v => { pincel.escalon = v; }, v => v + ' m'));
  cuerpo.append(ayuda('Mantén pulsado y arrastra sobre el terreno. Botón derecho (o dos dedos) gira la vista.'));
}
function panelPintar() {
  cuerpo.append(titulo('🖌 Pintar'),
    segmentado([['suelo', '🟫 Suelo'], ['vegetacion', '🌾 Hierba y flores']], pincel.capa, v => { pincel.capa = v; verVegetacion(); renderPanel(); }));
  if (pincel.capa === 'vegetacion') return panelPintarVegetacion();
  cuerpo.append(
    h('div', { class: 'mat' }, E.MATERIALES.map(m => h('button', { class: m.id === pincel.material ? 'activa' : '', on: { click: () => { pincel.material = m.id; renderPanel(); } } },
      h('i', { style: m.id === 0 ? 'background: linear-gradient(135deg,#5b8a39,#d9c58d 50%,#7c7873)' : 'background:' + m.color }), m.nombre))),
    deslizador('Radio', pincel.radio, 1, Math.max(60, Math.round(esc.terreno.tam / 6)), 1, v => { pincel.radio = v; }, v => v + ' m'),
    ayuda('«Automático» devuelve el suelo a su color según altura, pendiente y bioma.'),
    botones(boton('Todo a automático', () => { if (!confirm('¿Borrar toda la pintura del suelo?')) return; puntoDeshacer(); esc.terreno.materiales.fill(0); escena.actualizarTerreno(null, true); programarGuardado(); })));
}
const COLOR_VEG_UI = { hierba: '#8fe04a', trigo: '#f0c43a', flores: '#ef5fae', hierbaAlta: '#2f8f3a', bambu: '#b6ef6a', juncos: '#3d7a53', auto: 'linear-gradient(135deg,#8fe04a,#ef5fae)', nada: 'repeating-linear-gradient(45deg,#555 0 4px,#333 4px 8px)' };
function panelPintarVegetacion() {
  const ops = E.PRADERA.concat([['auto', 'Automático'], ['nada', 'Sin vegetación']]);
  if (!esc.terreno.praderaAuto) {
    esc.terreno.praderaAuto = { hierba: true, flores: true, hierbaAlta: true, juncos: true, trigo: false, bambu: false };
  }
  const pa = esc.terreno.praderaAuto;
  const refrescarPradera = () => {
    if (escena && escena.pradera) escena.pradera.invalidar();
    escena.actualizarTerreno(null, true);
    programarGuardado();
  };
  const aplicarPreset = (dens, cfg, nom) => {
    puntoDeshacer();
    esc.terreno.hierbaAuto = dens;
    Object.assign(pa, cfg);
    refrescarPradera();
    renderPanel();
    aviso('Pradera automática: ' + nom);
  };
  cuerpo.append(
    h('div', { class: 'mat' }, ops.map(([id, n]) => h('button', { class: id === pincel.veg ? 'activa' : '', on: { click: () => { pincel.veg = id; renderPanel(); } } },
      h('i', { style: 'background:' + COLOR_VEG_UI[id] }), n))),
    deslizador('Radio', pincel.radio, 1, Math.max(60, Math.round(esc.terreno.tam / 6)), 1, v => { pincel.radio = v; }, v => v + ' m'));
  if (!['auto', 'nada'].includes(pincel.veg)) cuerpo.append(deslizador('Densidad del pincel', pincel.densidad, 0.05, 1, 0.05, v => { pincel.densidad = v; }, v => Math.round(v * 100) + '%'));
  cuerpo.append(
    titulo('🌿 Vegetación automática del terreno'),
    ayuda('Elige exactamente qué especies crecen solas en el escenario o desactívalas todas para pintar únicamente a mano.'),
    botones(
      boton('🌿 Pradera natural', () => aplicarPreset(Math.max(0.65, esc.terreno.hierbaAuto || 0.75), { hierba: true, flores: true, hierbaAlta: true, juncos: true, trigo: false, bambu: false }, 'Pradera natural')),
      boton('🌸 Solo flores', () => aplicarPreset(Math.max(0.65, esc.terreno.hierbaAuto || 0.75), { hierba: false, flores: true, hierbaAlta: false, juncos: true, trigo: false, bambu: false }, 'Solo flores')),
      boton('🌾 Trigo y flores', () => aplicarPreset(Math.max(0.7, esc.terreno.hierbaAuto || 0.75), { hierba: false, flores: true, hierbaAlta: false, juncos: true, trigo: true, bambu: false }, 'Trigo y flores')),
      boton('🚫 Ninguna (solo pincel)', () => aplicarPreset(0, { hierba: false, flores: false, hierbaAlta: false, juncos: false, trigo: false, bambu: false }, 'Desactivada (solo pincel)'))
    ),
    casilla('Hierba de prado', pa.hierba !== false, v => { puntoDeshacer(); pa.hierba = v; if (v && !esc.terreno.hierbaAuto) esc.terreno.hierbaAuto = 0.7; refrescarPradera(); renderPanel(); }),
    casilla('Flores silvestres', pa.flores !== false, v => { puntoDeshacer(); pa.flores = v; if (v && !esc.terreno.hierbaAuto) esc.terreno.hierbaAuto = 0.7; refrescarPradera(); renderPanel(); }),
    casilla('Hierba alta / matorral', pa.hierbaAlta !== false, v => { puntoDeshacer(); pa.hierbaAlta = v; if (v && !esc.terreno.hierbaAuto) esc.terreno.hierbaAuto = 0.7; refrescarPradera(); renderPanel(); }),
    casilla('Juncos en orillas de agua', pa.juncos !== false, v => { puntoDeshacer(); pa.juncos = v; if (v && !esc.terreno.hierbaAuto) esc.terreno.hierbaAuto = 0.7; refrescarPradera(); renderPanel(); }),
    casilla('Campos de trigo', !!pa.trigo, v => { puntoDeshacer(); pa.trigo = v; if (v && !esc.terreno.hierbaAuto) esc.terreno.hierbaAuto = 0.7; refrescarPradera(); renderPanel(); }),
    casilla('Bambú', !!pa.bambu, v => { puntoDeshacer(); pa.bambu = v; if (v && !esc.terreno.hierbaAuto) esc.terreno.hierbaAuto = 0.7; refrescarPradera(); renderPanel(); }),
    deslizador('Densidad automática global', esc.terreno.hierbaAuto || 0, 0, 1, 0.05, (v, fin) => { esc.terreno.hierbaAuto = v; if (fin) refrescarPradera(); }, v => v ? Math.round(v * 100) + '%' : 'desactivada'),
    botones(boton('Borrar lo pintado a mano', () => { if (!confirm('¿Quitar toda la vegetación pintada a mano?')) return; puntoDeshacer(); esc.terreno.vegetacion.fill(0); refrescarPradera(); })));
}
function verVegetacion() {
  if (!esc) return;
  const v = herramienta === 'pintar' && pincel.capa === 'vegetacion';
  if (escena.verVegetacion !== v) { escena.verVegetacion = v; escena.actualizarTerreno(null, true); }
}
function panelCaminos() {
  const c = caminoActivo && E.buscarCamino(esc, caminoActivo);
  cuerpo.append(titulo('🛣 Caminos, carreteras y pistas'));
  if (!c) {
    cuerpo.append(ayuda('Toca el terreno para empezar un camino nuevo y sigue tocando para añadir puntos. Doble clic o «Terminar» lo cierra.'),
      selector('Tipo', nuevoCamino.tipo, E.TIPOS_CAMINO.map(t => [t[0], t[1]]), v => { nuevoCamino.tipo = v; nuevoCamino.bordes = v === 'asfalto'; if (v === 'riachuelo') { nuevoCamino.ancho = 4; renderPanel(); } }),
      numero('Ancho (m)', nuevoCamino.ancho, 1, 60, 0.5, v => { nuevoCamino.ancho = v; }));
  } else {
    cuerpo.append(
      texto('Nombre', c.nombre, v => { c.nombre = v; programarGuardado(); }),
      selector('Tipo', c.tipo, E.TIPOS_CAMINO.map(t => [t[0], t[1]]), v => { puntoDeshacer(); c.tipo = v; terminarEdicionCamino(); }),
      deslizador('Ancho', c.ancho, 1, 60, 0.5, (v, fin) => { c.ancho = v; if (fin) { terminarEdicionCamino(); } else escena.construirCaminos(); }, v => v + ' m'),
      casilla('Circuito cerrado', c.cerrado, v => { puntoDeshacer(); c.cerrado = v; terminarEdicionCamino(); }),
      casilla('Líneas en los bordes', c.bordes, v => { c.bordes = v; terminarEdicionCamino(); }),
      E.esRio(c) ? ayuda('El agua corre del primer punto (verde) al último y nunca sube: «Excavar cauce» hunde el terreno a lo largo del río. Donde cruza un camino queda un vado.') : null,
      ayuda(c.puntos.length + ' puntos · ' + Math.round((E.muestrearCamino(c, 3).slice(-1)[0] || { d: 0 }).d) + ' m. Toca para añadir al final, toca sobre el camino para insertar, arrastra un punto para moverlo y botón derecho sobre un punto para quitarlo.'),
      botones(
        boton(E.esRio(c) ? '⛏ Excavar cauce' : '⛏ Ajustar terreno', () => { puntoDeshacer(); const reg = E.ajustarTerrenoACamino(esc, c); if (reg) { escena.actualizarTerreno(); tocarZona(reg); } programarGuardado(); aviso('Terreno allanado bajo el camino'); }, '', 'Allana el terreno a lo ancho del camino y suaviza los taludes'),
        boton('🖌 Pintar suelo', () => { puntoDeshacer(); const reg = E.ajustarTerrenoACamino(esc, c, { pintar: true, margen: 0.01 }); if (reg) { escena.actualizarTerreno(); tocarZona(reg); } programarGuardado(); }, '', 'Pinta el material del camino en el suelo')),
      botones(
        boton('🌉 Puentes en los cruces', () => { puntoDeshacer(); const n = E.ponerPuentes(esc, { modelos: [nuevaBarrera.puente || 'romano'] }); n.forEach(p => escena.actualizarElemento(p)); escena.construirCaminos(); programarGuardado(); aviso(n.length ? n.length + ' puente(s) puestos donde los caminos cruzan riachuelos' : 'No hay cruces sin puente'); }, '', 'Pone un puente en cada cruce de camino y riachuelo que no tenga'),
        boton('↩ Quitar último', () => { puntoDeshacer(); c.puntos.pop(); terminarEdicionCamino(); }),
        boton('⇄ Invertir', () => { puntoDeshacer(); c.puntos.reverse(); terminarEdicionCamino(); }),
        boton('✓ Terminar', () => { caminoActivo = null; sel = null; dibujarAsas(); renderPanel(); }, 'primario')),
      selector('Modelo de los puentes nuevos', nuevaBarrera.puente || 'romano', Object.entries(E.PUENTES).map(([k, v]) => [k, v.nombre]), v => { nuevaBarrera.puente = v; }),
      botones(boton('🗑 Borrar camino', () => { puntoDeshacer(); borrar(c.id); }, 'peligro')));
    if (!E.esRio(c)) { panelTramos(c); panelBarreras(c); }
  }
  if (esc.caminos.length) {
    cuerpo.append(titulo('Caminos del escenario'));
    const l = h('div', { class: 'lista' });
    for (const k of esc.caminos) l.append(h('div', { class: 'item' + (k.id === caminoActivo ? ' sel' : '') }, h('span', { class: 't' }, k.nombre, h('small', null, (E.TIPOS_CAMINO.find(t => t[0] === k.tipo) || [0, k.tipo])[1] + ' · ' + k.ancho + ' m' + (k.cerrado ? ' · circuito' : ''))),
      boton('Editar', () => { caminoActivo = k.id; sel = k.id; if (k.puntos[0]) enfocar(k.puntos[0].x, k.puntos[0].z, 120); dibujarAsas(); renderPanel(); })));
    cuerpo.append(l);
  }
}
// Fila de números pequeña para las listas de tramos y barreras
function numMini(valor, title, fn, ancho) {
  const i = h('input', { type: 'number', value: Math.round(valor * 10) / 10, step: 1, title, style: 'width:' + (ancho || 64) + 'px' });
  i.addEventListener('change', () => { const v = parseFloat(i.value); if (!isNaN(v)) fn(v); });
  return i;
}
function selMini(valor, ops, fn) {
  const s2 = h('select', { style: 'flex:1;min-width:0' }, ops.map(([v, t]) => h('option', { value: v, selected: v === valor }, t)));
  s2.addEventListener('change', () => fn(s2.value));
  return s2;
}
function panelTramos(c) {
  const total = Math.round(E.largoCamino(c));
  cuerpo.append(titulo('Superficie por tramos'), ayuda('Partes del camino con otra superficie (el juego la lee para el agarre). Distancias en metros desde el inicio (punto verde); en un circuito un tramo puede pasar por la salida. Largo: ' + total + ' m.'));
  const l = h('div', { class: 'lista' });
  if (!(c.tramos || []).length) l.append(h('div', { class: 'vacio' }, 'Todo el camino es ' + ((E.TIPOS_CAMINO.find(t => t[0] === c.tipo) || [0, c.tipo])[1]).toLowerCase() + '.'));
  (c.tramos || []).forEach((t, i) => l.append(h('div', { class: 'item' },
    selMini(t.tipo, E.TIPOS_CAMINO.filter(x => x[0] !== 'riachuelo').map(x => [x[0], x[1]]), v => { puntoDeshacer(); t.tipo = v; terminarEdicionCamino(); }),
    numMini(t.desde, 'Desde (m)', v => { puntoDeshacer(); t.desde = E.clamp(v, 0, total); terminarEdicionCamino(); }),
    numMini(t.hasta, 'Hasta (m)', v => { puntoDeshacer(); t.hasta = E.clamp(v, 0, total); terminarEdicionCamino(); }),
    boton('✕', () => { puntoDeshacer(); c.tramos.splice(i, 1); terminarEdicionCamino(); }))));
  cuerpo.append(l,
    selector('Superficie del tramo nuevo', nuevaBarrera.tramo, E.TIPOS_CAMINO.filter(t => t[0] !== 'riachuelo').map(t => [t[0], t[1]]), v => { nuevaBarrera.tramo = v; }),
    botones(boton(marcar && marcar.que === 'tramo' ? (marcar.d0 == null ? '👆 Toca el inicio…' : '👆 Toca el final…') : '📍 Marcar en el camino', () => { marcar = marcar && marcar.que === 'tramo' ? null : { que: 'tramo', d0: null }; renderPanel(); }, marcar && marcar.que === 'tramo' ? 'activa' : 'primario', 'Toca el camino en el inicio y en el final del tramo'),
      boton('➕ Tramo central', () => { puntoDeshacer(); c.tramos = c.tramos || []; c.tramos.push({ desde: Math.round(total / 3), hasta: Math.round(total * 2 / 3), tipo: nuevaBarrera.tramo }); terminarEdicionCamino(); })));
}
function panelBarreras(c) {
  const total = Math.round(E.largoCamino(c));
  cuerpo.append(titulo('Vallas y barreras'));
  const l = h('div', { class: 'lista' });
  if (!(c.barreras || []).length) l.append(h('div', { class: 'vacio' }, 'Sin barreras.'));
  (c.barreras || []).forEach((b, i) => {
    l.append(h('div', { class: 'item', style: 'flex-wrap:wrap' },
      selMini(b.tipo, E.TIPOS_BARRERA.map(x => [x[0], x[1]]), v => { puntoDeshacer(); b.tipo = v; terminarEdicionCamino(); }),
      selMini(b.lado, E.LADOS, v => { puntoDeshacer(); b.lado = v; terminarEdicionCamino(); }),
      boton('✕', () => { puntoDeshacer(); c.barreras.splice(i, 1); terminarEdicionCamino(); }),
      h('small', { style: 'width:100%;display:flex;gap:6px;align-items:center;color:var(--tenue)' }, 'de',
        numMini(b.desde, 'Desde (m)', v => { puntoDeshacer(); b.desde = E.clamp(v, 0, total); terminarEdicionCamino(); }, 58), 'a',
        numMini(b.hasta, 'Hasta (m)', v => { puntoDeshacer(); b.hasta = E.clamp(v, 0, total); terminarEdicionCamino(); }, 58), 'm · a',
        numMini(b.separacion == null ? 1 : b.separacion, 'Separación del borde (m)', v => { puntoDeshacer(); b.separacion = E.clamp(v, 0, 50); terminarEdicionCamino(); }, 48), 'm del borde')));
  });
  cuerpo.append(l,
    selector('Tipo', nuevaBarrera.tipo, E.TIPOS_BARRERA.map(t => [t[0], t[1]]), v => { nuevaBarrera.tipo = v; }),
    selector('Lado', nuevaBarrera.lado, E.LADOS, v => { nuevaBarrera.lado = v; }),
    numero('Separación del borde (m)', nuevaBarrera.separacion, 0, 50, 0.5, v => { nuevaBarrera.separacion = v; }),
    botones(
      boton(marcar && marcar.que === 'barrera' ? (marcar.d0 == null ? '👆 Toca el inicio…' : '👆 Toca el final…') : '📍 Marcar en el camino', () => { marcar = marcar && marcar.que === 'barrera' ? null : { que: 'barrera', d0: null }; renderPanel(); }, marcar && marcar.que === 'barrera' ? 'activa' : 'primario', 'Toca el camino donde empieza y donde acaba. Si tocas fuera del camino, a un lado, se pone solo en ese lado.'),
      boton('➕ En todo el camino', () => { puntoDeshacer(); c.barreras = c.barreras || []; c.barreras.push({ tipo: nuevaBarrera.tipo, lado: nuevaBarrera.lado, desde: 0, hasta: total, separacion: nuevaBarrera.separacion }); terminarEdicionCamino(); })));
}
// Clic con «Marcar en el camino»: primer toque = inicio, segundo = final
function clicMarcar(p) {
  const c = caminoActivo && E.buscarCamino(esc, caminoActivo);
  if (!c || !p) return;
  const pr = E.proyectarEnCamino(c, p.x, p.z);
  if (!pr || pr.dist > c.ancho / 2 + 25) { aviso('Toca sobre el camino o muy cerca'); return; }
  if (marcar.d0 == null) {
    marcar.d0 = pr.d;
    marcar.lado = pr.dist > c.ancho / 2 ? (pr.lado > 0 ? 'izq' : 'der') : null;
    aviso('Inicio a ' + Math.round(pr.d) + ' m. Ahora toca el final.');
    renderPanel(); return;
  }
  let d0 = marcar.d0, d1 = pr.d;
  if (!c.cerrado && d1 < d0) [d0, d1] = [d1, d0];
  puntoDeshacer();
  if (marcar.que === 'tramo') { c.tramos = c.tramos || []; c.tramos.push({ desde: Math.round(d0), hasta: Math.round(d1), tipo: nuevaBarrera.tramo }); }
  else { c.barreras = c.barreras || []; c.barreras.push({ tipo: nuevaBarrera.tipo, lado: marcar.lado || nuevaBarrera.lado, desde: Math.round(d0), hasta: Math.round(d1), separacion: nuevaBarrera.separacion }); }
  aviso((marcar.que === 'tramo' ? 'Tramo' : 'Barrera') + ' de ' + Math.round(d0) + ' a ' + Math.round(d1) + ' m');
  marcar = null;
  terminarEdicionCamino();
}
function panelColocar() {
  cuerpo.append(titulo('➕ Colocar'));
  const CATS_CASA = [
    ['glb', 'Medieval y Cabañas (GLB con variantes)'],
    ['andaluza', 'Pueblo Andaluz (encaladas GLB con flores)'],
    ['madera', 'Cabañas artesanales de madera'],
    ['piedra', 'Casas de piedra, posada, torre y enana']
  ];
  for (const g of E.GRUPOS) {
    const tipos = Object.values(E.TIPOS).filter(t => t.grupo === g.id && t.id !== 'casa_pueblo');
    if (!tipos.length && g.id !== 'casas') continue;
    cuerpo.append(h('h3', null, g.nombre));
    if (tipos.length) {
      cuerpo.append(h('div', { class: 'paleta' }, tipos.map(t => h('button', {
        class: t.id === colocar.tipo ? 'activa' : '',
        on: { click: () => { if (colocar.tipo !== t.id) colocar.props = {}; colocar.tipo = t.id; renderPanel(); } }
      }, h('span', { class: 'ico' }, t.icono), t.nombre))));
    }
    // Paleta directa de TODAS las casas del Creador de Pueblos para elegir y plantar en 1 clic
    if (g.id === 'casas' && E.CASAS_PUEBLO) {
      for (const [catId, catNombre] of CATS_CASA) {
        const items = Object.entries(E.CASAS_PUEBLO).filter(([, v]) => v.categoria === catId);
        if (!items.length) continue;
        cuerpo.append(h('div', { class: 'casas-cat' }, catNombre));
        cuerpo.append(h('div', { class: 'casas-paleta' }, items.map(([id, defC]) => {
          const activa = colocar.tipo === 'casa_pueblo' && (colocar.props.modelo || 'casa_entramado') === id;
          return h('button', {
            class: activa ? 'activa' : '',
            title: defC.desc || defC.nombre,
            on: {
              click: () => {
                if (colocar.tipo !== 'casa_pueblo') colocar.props = { aleatorio: true };
                colocar.tipo = 'casa_pueblo';
                colocar.props.modelo = id;
                colocar.props.huella = defC.huella.slice();
                renderPanel();
              }
            }
          }, h('span', { class: 'ico' }, defC.icono),
            h('span', { class: 'txt' }, h('b', null, defC.corto || defC.nombre), h('small', null, defC.huella[0].toFixed(0) + '×' + defC.huella[1].toFixed(0) + ' m')));
        })));
      }
    }
  }
  const def = E.TIPOS[colocar.tipo];
  const nombreActivo = colocar.tipo === 'casa_pueblo' && E.CASAS_PUEBLO && E.CASAS_PUEBLO[colocar.props.modelo]
    ? E.CASAS_PUEBLO[colocar.props.modelo].nombre
    : def.nombre;
  cuerpo.append(titulo('Al colocar: ' + nombreActivo));
  if (colocar.tipo === 'glb' || colocar.tipo === 'enemigo') {
    cuerpo.append(ayuda('Modelo: <b>' + (colocar.props.modelo ? nombreModelo(colocar.props.modelo) : 'ninguno') + '</b>'),
      botones(boton('🧊 Elegir modelo…', async () => { const r = await elegirModelo(colocar.tipo === 'enemigo' ? 'enemigos' : null); if (r) { colocar.props.modelo = r; renderPanel(); } }, 'primario')));
  }
  if (colocar.tipo === 'pueblo') {
    if (!colocar.props.cfg) colocar.props.cfg = { style: 'andaluz', size: 3, casas: 'variada', trazado: 'manzanas', casaVar: 'alta', hasWalls: false, hasRiver: false };
    const camposPuebloColocar = def.campos.filter(c => c.k.startsWith('cfg.') && c.k !== 'cfg.seed');
    for (const c of camposPuebloColocar) {
      const v = E.leerRuta(colocar.props, c.k) ?? E.leerRuta(def.props, c.k);
      cuerpo.append(controlCampo(c, v, nv => {
        E.escribirRuta(colocar.props, c.k, nv);
        if (c.k === 'cfg.size') colocar.props.radio = E.radioPueblo(nv);
        if (c.k === 'cfg.style' && nv === 'andaluz') { colocar.props.cfg.casas = 'andaluza'; renderPanel(); }
      }));
    }
    cuerpo.append(ayuda('Al tocar el terreno se allana la parcela y se genera el pueblo real en 3D. Después puedes editar todas las calles, edificios y solares sin salir del editor.'));
  } else {
    for (const c of def.campos.filter(c => !['glb', 'modelo', 'texto'].includes(c.t) && !c.k.startsWith('cfg.') && c.k !== 'nivel' && c.k !== 'semilla' && !(colocar.tipo === 'casa_pueblo' && c.k === 'modelo'))) {
      const v = E.leerRuta(colocar.props, c.k) ?? E.leerRuta(def.props, c.k);
      cuerpo.append(controlCampo(c, v, nv => E.escribirRuta(colocar.props, c.k, nv)));
    }
    cuerpo.append(ayuda('Toca el terreno para colocar. Seguirás colocando hasta que cambies de herramienta.'));
  }
}
function controlCampo(c, v, fn) {
  switch (c.t) {
    case 'num': return numero(c.n, v, c.min, c.max, c.paso, fn);
    case 'rango': return deslizador(c.n, v, c.min, c.max, c.paso, (nv, fin) => { if (fin) fn(nv); });
    case 'color': return color(c.n, v, (nv, fin) => { if (fin) fn(nv); });
    case 'bool': return casilla(c.n, v, fn);
    case 'sel': return selector(c.n, v, c.op, fn);
    case 'texto': return texto(c.n, v, fn, c.k === 'notas');
    case 'textura': {
      const cont = h('div', { class: 'campo ancho' });
      if (window.TexturasLib) {
        window.TexturasLib.selector(cont, { etiqueta: c.n, valor: v || null, alCambiar: nv => fn(nv || '') });
        cont.append(boton('Sin textura', () => fn('')));
      } else cont.append(h('label', null, c.n + ': ' + (v || '—')));
      return cont;
    }
    case 'glb': case 'modelo': return h('div', { class: 'campo ancho' }, h('label', null, c.n + ': ' + (v ? nombreModelo(v) : '—')),
      boton('🧊 Elegir modelo…', async () => { const r = await elegirModelo(c.grupo || null); if (r) fn(r); }));
    default: return texto(c.n, v, fn);
  }
}

// --- Pestaña Selección ---
let camposPos = null;
function panelSeleccion() {
  const el = sel && E.buscarElemento(esc, sel);
  if (!el) {
    const c = sel && E.buscarCamino(esc, sel);
    if (c) { cuerpo.append(ayuda('Camino seleccionado: se edita con la herramienta 🛣 Caminos.'), botones(boton('Editar camino', () => usarHerramienta('caminos'), 'primario'))); return; }
    cuerpo.append(h('div', { class: 'vacio' }, 'Nada seleccionado. Con 👆 Ver, toca un elemento.'));
    return;
  }
  const def = E.TIPOS[el.tipo] || { campos: [], nombre: el.tipo };
  const area = def.forma === 'area';
  const rehacerEl = () => { escena.actualizarElemento(el); if (herramienta === 'ver') { const g = escena.objetos.get(el.id); if (g) tc.attach(g); } marcarSeleccion(); programarGuardado(); };
  cuerpo.append(titulo(def.icono + ' ' + def.nombre), texto('Nombre', el.nombre, v => { el.nombre = v; rehacerEl(); renderPanel(); }));
  // Posición
  const px = numero('X', +el.x.toFixed(2), null, null, 0.5, v => { puntoDeshacer(); el.x = v; rehacerEl(); });
  const pz = numero('Z', +el.z.toFixed(2), null, null, 0.5, v => { puntoDeshacer(); el.z = v; rehacerEl(); });
  const py = numero(area ? 'Altura extra' : 'Sobre el suelo (m)', el.y || 0, -500, 2000, 0.1, v => { puntoDeshacer(); el.y = v; rehacerEl(); });
  camposPos = { px, pz, py };
  cuerpo.append(titulo('Posición'), px, pz, py);
  if (!area) {
    cuerpo.append(deslizador('Giro', el.rotY || 0, -180, 180, 1, (v, fin) => { el.rotY = v; escena.colocar(el); marcarSeleccion(); if (fin) { if (el.tipo === 'cascada') rehacerEl(); else programarGuardado(); } }, v => v + '°'),
      numero('Escala', el.escala || 1, 0.01, 1000, 0.05, v => { puntoDeshacer(); el.escala = v; escena.colocar(el); marcarSeleccion(); programarGuardado(); }));
  }
  cuerpo.append(titulo('Propiedades'));
  const CAMPOS_LUZ_CUEVA = new Set(['iluminacion', 'luzPuerta', 'alcanceLuzPuerta', 'hazPuerta', 'intensidadAntorchas', 'alcanceAntorchas', 'densidadAntorchas', 'luzAmbienteCueva']);
  for (const c of def.campos) {
    if (el.tipo === 'cueva' && CAMPOS_LUZ_CUEVA.has(c.k)) continue;
    cuerpo.append(controlCampo(c, E.leerRuta(el.props, c.k), nv => {
      puntoDeshacer();
      E.escribirRuta(el.props, c.k, nv);
      if (el.tipo === 'pueblo' && c.k === 'cfg.size') el.props.radio = E.radioPueblo(nv);
      if (el.tipo === 'pueblo' && c.k === 'cfg.style' && nv === 'andaluz') el.props.cfg.casas = 'andaluza';
      if (el.tipo === 'casa_pueblo' && c.k === 'modelo' && E.CASAS_PUEBLO && E.CASAS_PUEBLO[nv]) {
        el.props.huella = E.CASAS_PUEBLO[nv].huella.slice();
      }
      if (el.tipo === 'cueva' && (c.k === 'numBovedas' || c.k === 'semilla' || c.k === 'puentesAbismo')) {
        el.props.bovedas = E.generarBovedasCueva(el.props.numBovedas || 4, el.props.semilla || 1, el.props.ancho || 6.5, el.props.alto || 5.0, {
          puentesAbismo: el.props.puentesAbismo !== false,
          perfilBoveda: el.props.perfilBoveda
        });
      }
      rehacerEl(); renderPanel();
    }));
  }
  // Acciones por tipo
  if (el.tipo === 'casa_pueblo') {
    cuerpo.append(botones(
      boton('🎲 Nueva variante', () => {
        puntoDeshacer();
        el.props.variante = ((el.props.variante || 0) + 1 + Math.floor(Math.random() * 5)) % 12;
        el.props.semilla = Math.floor(Math.random() * 99998) + 1;
        el.props.tejado = ''; el.props.piedra = ''; el.props.madera = '';
        rehacerEl(); renderPanel();
      }, 'primario'),
      boton('↔ Espejo', () => {
        puntoDeshacer();
        el.props.espejo = !el.props.espejo;
        rehacerEl(); renderPanel();
      })
    ));
  }
  if (el.tipo === 'arbol') {
    cuerpo.append(botones(boton('🎲 Nueva forma aleatoria', () => {
      puntoDeshacer();
      el.props.semilla = Math.floor(Math.random() * 99998) + 1;
      el.rotY = Math.floor(Math.random() * 360) - 180;
      if (el.props.variacion == null || el.props.variacion === 0) el.props.variacion = 0.75;
      rehacerEl();
      renderPanel();
    }, 'primario')));
  }
  if (el.tipo === 'bosque') {
    cuerpo.append(botones(boton('🎲 Reordenar bosque al azar', () => {
      puntoDeshacer();
      el.props.semilla = Math.floor(Math.random() * 99998) + 1;
      rehacerEl();
      renderPanel();
    }, 'primario')));
  }
  if (el.tipo === 'cueva') panelDisenoCueva(el, rehacerEl);
  if (el.tipo === 'cascada') panelDisenoCascada(el, rehacerEl);
  if (el.tipo === 'puerta_monumental') panelDisenoPuerta(el, rehacerEl);
  if (el.tipo === 'puente_colgante') panelDisenoPuenteColgante(el, rehacerEl);
  if (el.tipo === 'hoguera') panelDisenoHoguera(el, rehacerEl);
  if (el.tipo === 'cristal_magico') panelDisenoCristal(el, rehacerEl);
  if (el.tipo === 'fumarola_lava') panelDisenoFumarola(el, rehacerEl);
  if (el.tipo === 'ruina') panelDisenoRuina(el, rehacerEl);
  if (el.tipo === 'fauna') panelDisenoFauna(el, rehacerEl);
  if (el.tipo === 'portal_magico') panelDisenoPortal(el, rehacerEl);
  if (el.tipo === 'cofre_tesoro') panelDisenoCofre(el, rehacerEl);
  if (el.tipo === 'monolito') panelDisenoMonolito(el, rehacerEl);
  if (el.tipo === 'molino') panelDisenoMolino(el, rehacerEl);
  if (['arco_roca', 'roca', 'rocas', 'riscos', 'caja', 'plataforma', 'muro', 'rampa', 'cilindro', 'esfera', 'casa'].includes(el.tipo)) {
    panelPolyHavenUniversal(el, rehacerEl);
  }
  if (el.tipo === 'pueblo') {
    const cfg = el.props.cfg || (el.props.cfg = E.cfgPuebloPorDefecto(1, 3));
    const actCfg = (k, v) => { puntoDeshacer(); cfg[k] = v; rehacerEl(); };
    const enBorrado = borrarEnPueblo === el.id;
    const opsActivas = (cfg.edits && Array.isArray(cfg.edits.ops) && (!window.PuebloEdits || cfg.edits.base === window.PuebloEdits.baseKey(cfg))) ? cfg.edits.ops : [];
    const numBorrados = opsActivas.filter(o => o.op && o.op.startsWith('quitar-')).length;
    cuerpo.append(
      titulo('Estudio de Pueblos integrado'),
      ayuda('Todos los ajustes de urbanismo se reconstruyen en vivo en la escena 3D. Puedes borrar cualquier elemento individualmente con un clic o abrir el Estudio.'),
      botones(
        boton('🏗 Estudio de Pueblos (calles y solares)', () => { salirBorradoPueblo(false); abrirCreadorPueblos(el); }, 'primario'),
        boton('🎲 Regenerar al azar', () => { puntoDeshacer(); cfg.seed = Math.floor(Math.random() * 99998) + 1; rehacerEl(); renderPanel(); })
      ),
      titulo('Eliminar elementos del pueblo en 3D'),
      botones(
        boton(enBorrado ? '✅ Terminar borrado en 3D' : '🗑 Borrar elementos (clic en 3D)', () => {
          if (enBorrado) {
            salirBorradoPueblo(true);
            renderPanel();
            aviso('Modo borrado individual desactivado');
          } else {
            if (herramienta !== 'ver') usarHerramienta('ver');
            escena.setPueblosReales(true);
            if (!escena.pueblosVivos || !escena.pueblosVivos.get(el.id)) {
              enfocar(el.x, el.z, Math.max(45, (el.props.radio || 80) * 0.85));
              reconstruirPuebloYa(el);
            }
            borrarEnPueblo = el.id;
            tc.detach();
            $('modos-transform').hidden = true;
            renderPanel();
            aviso('Haz clic sobre cualquier puesto, casa, edificio, banco, fuente, farola, árbol, muralla o calle para quitarlo');
          }
        }, enBorrado ? 'peligro' : 'primario'),
        ...(numBorrados > 0 ? [
          boton('↩ Deshacer último', () => {
            puntoDeshacer();
            for (let i = cfg.edits.ops.length - 1; i >= 0; i--) {
              if (cfg.edits.ops[i].op && cfg.edits.ops[i].op.startsWith('quitar-')) { cfg.edits.ops.splice(i, 1); break; }
            }
            reconstruirPuebloYa(el);
            programarGuardado();
            renderPanel();
            aviso('Último borrado deshecho');
          }),
          boton(`🔄 Restaurar (${numBorrados})`, () => {
            puntoDeshacer();
            cfg.edits.ops = cfg.edits.ops.filter(o => !o.op || !o.op.startsWith('quitar-'));
            reconstruirPuebloYa(el);
            programarGuardado();
            renderPanel();
            aviso('Elementos del pueblo restaurados');
          })
        ] : [])
      ),
      ayuda(enBorrado
        ? 'Modo activo: pasa el ratón sobre el pueblo para ver el aro rojo y haz clic izquierdo para eliminar ese elemento individual. Pulsa Esc para salir.'
        : (numBorrados > 0 ? `${numBorrados} elemento(s) eliminado(s) en este pueblo.` : 'Permite eliminar puestos, bancos, fuente, iglesia, taberna, herrería, casas, farolas, árboles, vallas, rocas, murallas o calles.')),
      titulo('Urbanismo y arquitectura en vivo'),
      deslizador('Densidad de viviendas', cfg.houseDensity ?? 85, 30, 100, 5, (v, fin) => { if (fin) actCfg('houseDensity', v); }, v => v + '%'),
      deslizador('Edificios especiales / gremios', cfg.specialCount ?? 6, 2, 10, 1, (v, fin) => { if (fin) actCfg('specialCount', v); }),
      deslizador('Plantas máximas', cfg.maxFloors ?? 3, 1, 3, 1, (v, fin) => { if (fin) actCfg('maxFloors', v); }),
      deslizador('Anchura de calles', cfg.roadWidth ?? 7.0, 5, 10, 0.5, (v, fin) => { if (fin) actCfg('roadWidth', v); }, v => v.toFixed(1) + ' m'),
      deslizador('Sinuosidad de calles', cfg.curve ?? 6.0, 0, 14, 0.5, (v, fin) => { if (fin) actCfg('curve', v); }),
      deslizador('Árboles del pueblo', cfg.treeDensity ?? 60, 0, 100, 5, (v, fin) => { if (fin) actCfg('treeDensity', v); }, v => v + '%'),
      selector('Textura de calles', cfg.streetTexture || 'auto', [
        ['auto', 'Automática por semilla'], ['atlas', 'Clásica del estilo'], ['t01', 'Adoquín río'], ['t02', 'Loseta cuadrada'],
        ['t03', 'Tierra y grava'], ['t04', 'Sendero rocoso'], ['t05', 'Calzada con musgo'], ['t06', 'Empedrado rústico'],
        ['t07', 'Camino polvoriento'], ['t08', 'Calzada antigua'], ['t09', 'Lajas grandes'], ['t10', 'Piedra rota']
      ], v => actCfg('streetTexture', v)),
      casilla('Farolas en calles y plazas', cfg.hasLamps !== false, v => actCfg('hasLamps', v)),
      casilla('Vallas y setos en solares', cfg.hasFences !== false, v => actCfg('hasFences', v)),
      casilla('Jardines y huertos', cfg.hasGardens !== false, v => actCfg('hasGardens', v)),
      casilla('Mobiliario urbano (fuentes, barriles…)', cfg.hasProps !== false, v => actCfg('hasProps', v)),
      casilla('Puestos de mercado en la plaza', cfg.puestos !== false, v => actCfg('puestos', v)),
      casilla('Detalles mágicos / cristales', !!cfg.hasMagic, v => actCfg('hasMagic', v)),
      titulo('Terreno y salidas hacia los caminos'),
      selector('Adaptación del terreno', cfg.terrenoModo || 'adaptado', [
        ['adaptado', 'Pendiente natural (≤20%) + terrazas'],
        ['terrazas', 'Terrazas escalonadas (bancales)'],
        ['plano', 'Explanada plana (clásico)']
      ], v => {
        puntoDeshacer();
        el.props.cfg.terrenoModo = v;
        const reg = E.prepararPueblo(esc, el, { modo: v });
        escena.actualizarTerreno();
        tocarZona(reg);
        rehacerEl();
        programarGuardado();
      }),
      ayuda('Conserva las pendientes naturales ≤20%. Donde el terreno supera el 20%, excava terrazas en la ladera con muros de piedra y rodeos en las calles.'),
      botones(
        boton('⛏ Adaptar terreno aquí', () => { puntoDeshacer(); const reg = E.prepararPueblo(esc, el); escena.actualizarTerreno(); tocarZona(reg); rehacerEl(); programarGuardado(); }),
        boton('👁 Activar pueblo 3D real', () => { escena.setPueblosReales(true); rehacerEl(); enfocar(el.x, el.z, Math.max(70, (el.props.radio || 80) * 1.4)); })
      ),
      ayuda((el.props.cfg.exits || []).length ? 'Salidas: ' + el.props.cfg.exits.map(x => Math.round(x.angle) + '° → ' + (x.to || '')).join(' · ') : 'Sin salidas. Haz llegar un camino al pueblo y pulsa «Crear salidas».'),
      botones(
        boton('🔗 Crear salidas', () => { puntoDeshacer(); const n = E.conectarCaminosPueblo(esc, el); escena.construirCaminos(); rehacerEl(); renderPanel(); aviso(n ? n + ' camino(s) unidos: salida donde llega cada uno' : 'Ningún camino llega a este pueblo'); }, '', 'Pone una salida del pueblo donde llega cada camino y lleva el camino hasta ella'),
        boton('↪ Llevar caminos a las salidas', () => { puntoDeshacer(); const n = E.conectarCaminosPueblo(esc, el, { desdeSalidas: true }); escena.construirCaminos(); programarGuardado(); aviso(n ? n + ' camino(s) llevados a sus salidas' : 'Ningún camino llega a este pueblo'); }, '', 'Mantiene las salidas del pueblo y lleva cada camino a la más cercana')),
      numero('Radio (m)', el.props.radio, 20, 1000, 1, v => { puntoDeshacer(); el.props.radio = v; rehacerEl(); })
    );
  }
  if (el.tipo === 'mazmorra') {
    cuerpo.append(titulo('Interior'), ayuda('La entrada se coloca aquí; el interior (salas, jefe, élites, trampas) se diseña en el Creador de Mazmorras.'),
      botones(boton('🕳 Abrir en el Creador de Mazmorras', () => abrirCreadorMazmorras(el), 'primario')));
  }
  if (el.tipo === 'zona') panelEnemigosZona(el, rehacerEl);
  if (el.tipo === 'lago') cuerpo.append(botones(boton('⛏ Excavar lecho', () => excavarLago(el, true))), ayuda('Excava un vaso de orilla irregular (cambia «Semilla de la forma» para otra orilla) y pone el agua un poco por debajo de la orilla más baja.'));
  if (el.tipo === 'puente') cuerpo.append(botones(boton('↔ Alinear con el camino', () => { puntoDeshacer(); el.props.largo = 0; el.props.ancho = 0; if (!E.ajustarPuenteACamino(esc, el)) aviso('No hay ningún camino cerca'); rehacerEl(); renderPanel(); })),
    ayuda('El puente se centra en el camino más cercano, se gira a lo largo de él y se estira al ancho de la calzada. El camino sube en rampa hasta su tablero.'));
  if (el.tipo === 'camara') cuerpo.append(botones(boton('👁 Ver desde aquí', () => {
    const y = E.alturaEn(esc, el.x, el.z) + (el.y || 0) + el.props.altura, a = (el.rotY || 0) * DEG, inc = el.props.inclinacion * DEG;
    camara.position.set(el.x, y, el.z);
    orbita.target.set(el.x + Math.sin(a) * Math.cos(inc) * 20, y + Math.sin(inc) * 20, el.z + Math.cos(a) * Math.cos(inc) * 20); orbita.update();
  }), boton('📍 Poner aquí la vista actual', () => {
    puntoDeshacer();
    el.x = camara.position.x; el.z = camara.position.z;
    el.props.altura = Math.round((camara.position.y - E.alturaEn(esc, el.x, el.z)) * 10) / 10; el.y = 0;
    const d = orbita.target.clone().sub(camara.position).normalize();
    el.rotY = Math.round(Math.atan2(d.x, d.z) / DEG); el.props.inclinacion = Math.round(Math.asin(d.y) / DEG);
    rehacerEl(); renderPanel();
  })));
  cuerpo.append(titulo('Acciones'), botones(
    boton('◎ Enfocar', () => enfocar(el.x, el.z, Math.max(40, E.radioElemento(el) * 3))),
    boton('⧉ Duplicar', () => duplicarSel()),
    boton('⬇ Al suelo', () => { puntoDeshacer(); el.y = 0; rehacerEl(); renderPanel(); }),
    boton('🗑 Borrar', () => { puntoDeshacer(); borrar(el.id); }, 'peligro')));
  cuerpo.append(ayuda('Id: <code>' + el.id + '</code>'));
}

// --- Diseñador interactivo de Cuevas Multibóveda + Selector de todo Poly Haven ---
function panelDisenoCueva(el, rehacerEl) {
  const p = el.props;
  if (!Array.isArray(p.bovedas) || !p.bovedas.length) {
    p.bovedas = E.obtenerBovedasCueva(el);
  }
  const esp = E.calcularEspinaCueva(el, { conEscala: true });

  cuerpo.append(titulo('Excavación y bóvedas'),
    ayuda(`${p.bovedas.length} bóveda(s) · recorrido total ~${Math.round(esp.longitudTotal)} m. Pica en una ladera para perforar automáticamente o envuélvela con un macizo.`),
    botones(
      boton('⛏ Estilo Moria', () => {
        puntoDeshacer();
        E.aplicarEstiloMoriaCueva(el);
        rehacerEl(); escena.pradera.invalidar(); renderPanel();
        aviso('Estilo Moria aplicado: bóvedas monumentales, columnata octogonal, braseros con llama real y gotas cayendo. Pulsa ⛰ Envolver con montaña si quieres encajarla en el macizo.');
      }, 'primario'),
      boton('🎲 Bóvedas aleatorias', () => {
        puntoDeshacer();
        const nuevaSem = Math.floor(Math.random() * 9000) + 100;
        p.semilla = nuevaSem;
        const nB = E.clamp(parseInt(p.numBovedas, 10) || p.bovedas.length || 4, 1, 6);
        p.numBovedas = nB;
        p.bovedas = E.generarBovedasCueva(nB, nuevaSem, p.ancho || 6.5, p.alto || 5.0, {
          puentesAbismo: p.puentesAbismo !== false,
          perfilBoveda: p.perfilBoveda
        });
        rehacerEl(); escena.pradera.invalidar(); renderPanel();
        aviso(`Generadas ${nB} bóvedas aleatorias (semilla ${nuevaSem})`);
      }),
      boton('⛰ Envolver con montaña', () => {
        puntoDeshacer();
        const reg = E.envolverCuevaConMontana(esc, el);
        escena.actualizarTerreno();
        tocarZona(reg);
        rehacerEl();
        escena.pradera.invalidar();
        programarGuardado();
        aviso('Macizo rocoso esculpido sobre las bóvedas con boca despejada');
      }),
      boton('👁 Ver la boca', () => {
        const yB = E.alturaEn(esc, el.x, el.z) + (el.y || 0);
        const a = (el.rotY || 0) * DEG;
        const fx = Math.sin(a), fz = Math.cos(a); // +Z local en mundo (delante de la boca)
        const distVer = Math.max(15, (p.ancho || 6.5) * 1.45);
        camara.position.set(el.x + fx * distVer, yB + Math.max(3.5, (p.alto || 5) * 0.65), el.z + fz * distVer);
        orbita.target.set(el.x - fx * 8, yB + Math.max(2.0, (p.alto || 5) * 0.45), el.z - fz * 8);
        orbita.update();
      }),
      boton('🚪 Poner puerta en la entrada', () => {
        puntoDeshacer();
        const bov0 = (Array.isArray(p.bovedas) && p.bovedas[0]) || { ancho: p.ancho || 8, alto: p.alto || 6 };
        const sC = el.escala || 1;
        const esM = p.perfilBoveda === 'moria' || p.columnas === 'moria' || p.detallesPared === 'moria';
        const anchoP = Math.round(E.clamp((bov0.ancho || p.ancho || 8) * sC * 0.78, 3.6, 20) * 10) / 10;
        const altoP = Math.round(E.clamp((bov0.alto || p.alto || 6) * sC * 0.84, 3.6, 20) * 10) / 10;
        const aC = (el.rotY || 0) * DEG;
        const px = Math.round((el.x + Math.sin(aC) * 0.6) * 10) / 10;
        const pz = Math.round((el.z + Math.cos(aC) * 0.6) * 10) / 10;
        const yBoca = E.alturaEn(esc, el.x, el.z) + (el.y || 0);
        const yTerrP = E.alturaEn(esc, px, pz);
        const puerta = E.crearElemento(esc, 'puerta_monumental', px, pz, {
          estilo: esM ? 'durin' : 'enana',
          ancho: anchoP,
          alto: altoP,
          grosor: Math.round(E.clamp(anchoP * 0.28, 1.8, 3.8) * 10) / 10,
          piedra: p.piedra || 'auto',
          marcoPolyHaven: (p.paredModo === 'polyhaven' && p.paredPolyHaven) ? p.paredPolyHaven : '',
          modoApertura: 'manual',
          abierta: false,
          velocidad: 0.9,
          runasBrillo: 1.45,
          antorchas: true,
          sonido: true,
          semilla: (p.semilla || 1) + 13
        });
        puerta.nombre = esM ? 'Puertas de Durin' : ('Puerta de ' + (el.nombre || 'la cueva'));
        puerta.rotY = el.rotY || 0;
        puerta.y = Math.round((yBoca - yTerrP) * 10) / 10;
        escena.actualizarElemento(puerta);
        if (escena.reconstruirSDK) escena.reconstruirSDK();
        seleccionar(puerta.id);
        programarGuardado();
        aviso(`🚪 ${puerta.nombre} encajada en la boca. Pulsa «Abrir / Cerrar» o entra en «▶ Probar» y pulsa [E].`);
      })
    )
  );

  // Graduación de iluminación de la cueva: entrada desde la puerta + antorchas/braseros + relleno ambiental
  const esMoriaCueva = p.perfilBoveda === 'moria' || p.columnas === 'moria' || p.detallesPared === 'moria';
  const defLuz = E.TIPOS.cueva.campos.find(c => c.k === 'iluminacion');
  const valLuzPuerta = p.luzPuerta != null ? p.luzPuerta : (p.iluminacion === 'oscura' ? 0 : (p.iluminacion === 'puerta' ? 1.65 : 1.25));
  const valAlcPuerta = p.alcanceLuzPuerta != null ? p.alcanceLuzPuerta : 32;
  const valIntAnt = p.intensidadAntorchas != null ? p.intensidadAntorchas : 1.0;
  const valAlcAnt = p.alcanceAntorchas != null ? p.alcanceAntorchas : 1.0;
  const valDensAnt = p.densidadAntorchas != null ? p.densidadAntorchas : 1.0;
  const valAmbCueva = p.luzAmbienteCueva != null ? p.luzAmbienteCueva : (p.iluminacion === 'oscura' || p.iluminacion === 'puerta' ? 0 : (p.iluminacion === 'natural' ? 0.48 : 0.06));

  cuerpo.append(
    titulo('Iluminación (Puerta y Antorchas)'),
    ayuda('Gradúa la luz exterior que entra por la puerta/boca y las antorchas interiores. La luz de la puerta sigue automáticamente la hora del día.'),
    botones(
      boton('🚪 Solo puerta', () => {
        puntoDeshacer();
        p.iluminacion = 'puerta';
        p.luzPuerta = 1.75;
        p.alcanceLuzPuerta = 42;
        p.hazPuerta = true;
        p.intensidadAntorchas = 0;
        p.luzAmbienteCueva = 0;
        rehacerEl(); renderPanel();
        aviso('Iluminación solo desde la puerta activada');
      }),
      boton('🔥 Puerta + Antorchas', () => {
        puntoDeshacer();
        p.iluminacion = esMoriaCueva ? 'braseros_moria' : 'antorchas';
        p.luzPuerta = 1.4;
        p.alcanceLuzPuerta = 36;
        p.hazPuerta = true;
        p.intensidadAntorchas = 1.1;
        p.alcanceAntorchas = 1.1;
        p.densidadAntorchas = 1.0;
        p.luzAmbienteCueva = 0.06;
        rehacerEl(); renderPanel();
        aviso('Puerta + antorchas equilibradas');
      }),
      boton('🌑 Dramática', () => {
        puntoDeshacer();
        p.iluminacion = esMoriaCueva ? 'braseros_moria' : 'antorchas';
        p.luzPuerta = 1.2;
        p.alcanceLuzPuerta = 26;
        p.hazPuerta = true;
        p.intensidadAntorchas = 0.85;
        p.alcanceAntorchas = 0.85;
        p.luzAmbienteCueva = 0;
        rehacerEl(); renderPanel();
        aviso('Penumbra dramática: sin relleno artificial, solo puerta y fuego');
      })
    ),
    selector('Modo de fuentes', p.iluminacion || 'antorchas', defLuz ? defLuz.op : [], v => {
      puntoDeshacer();
      p.iluminacion = v;
      if (v === 'puerta') { p.luzPuerta = Math.max(1.2, valLuzPuerta); p.intensidadAntorchas = 0; p.luzAmbienteCueva = 0; }
      else if (v === 'oscura') { p.luzPuerta = 0; p.intensidadAntorchas = 0; p.luzAmbienteCueva = 0; }
      else if ((v === 'antorchas' || v === 'braseros_moria') && valIntAnt < 0.2) { p.intensidadAntorchas = 1.0; }
      rehacerEl(); renderPanel();
    }),
    (() => {
      const mkLuz = (etiqueta, clave, valInit, min, max, step, fmt) => {
        let desh = false;
        return deslizador(etiqueta, valInit, min, max, step, (v, fin) => {
          if (!desh) { puntoDeshacer(); desh = true; }
          p[clave] = v;
          const wrap = escena.objetos.get(el.id);
          const grp = wrap && wrap.children && wrap.children[0];
          if (!fin && grp && grp.userData && typeof grp.userData.actualizarGraduacionLuz === 'function') {
            grp.userData.actualizarGraduacionLuz(p);
          }
          if (fin) { desh = false; rehacerEl(); }
        }, fmt);
      };
      const frag = document.createDocumentFragment();
      frag.append(
        mkLuz('Luz desde la puerta', 'luzPuerta', valLuzPuerta, 0, 2.5, 0.05, v => Math.round(v * 100) + '%'),
        mkLuz('Alcance luz de puerta', 'alcanceLuzPuerta', valAlcPuerta, 6, 85, 1, v => Math.round(v) + ' m'),
        casilla('Haz volumétrico entrando por la puerta', p.hazPuerta !== false, v => {
          puntoDeshacer(); p.hazPuerta = v; rehacerEl();
        }),
        mkLuz('Intensidad antorchas / braseros', 'intensidadAntorchas', valIntAnt, 0, 2.5, 0.05, v => Math.round(v * 100) + '%'),
        mkLuz('Alcance de antorchas', 'alcanceAntorchas', valAlcAnt, 0.4, 2.2, 0.05, v => Math.round(v * 100) + '%'),
        mkLuz('Cantidad de antorchas', 'densidadAntorchas', valDensAnt, 0.25, 2.0, 0.05, v => Math.round(v * 100) + '%'),
        mkLuz('Relleno ambiental interior', 'luzAmbienteCueva', valAmbCueva, 0, 1.5, 0.05, v => v <= 0.01 ? '0% (puro)' : Math.round(v * 100) + '%')
      );
      return frag;
    })()
  );

  // Tarjetas Poly Haven para Paredes, Suelo, Columnas y Detalles en paredes
  cuerpo.append(titulo('Materiales Poly Haven (todo el catálogo)'),
    tarjetaPolyHaven('Paredes y bóveda', p.paredPolyHaven || 'rock_wall_04', (p.paredModo || 'polyhaven') === 'polyhaven', async () => {
      const elegido = await elegirTexturaPolyHaven(p.paredPolyHaven || 'rock_wall_04', '🌐 Paredes de la cueva · Poly Haven');
      if (!elegido) return;
      puntoDeshacer();
      p.paredModo = 'polyhaven';
      p.paredPolyHaven = elegido;
      rehacerEl(); renderPanel();
      aviso('Paredes Poly Haven: ' + elegido);
    }),
    tarjetaPolyHaven('Suelo Poly Haven', p.sueloPolyHaven || 'floor_tiles_06', p.suelo === 'polyhaven', async () => {
      const elegido = await elegirTexturaPolyHaven(p.sueloPolyHaven || 'floor_tiles_06', '🌐 Suelo de la cueva · Poly Haven');
      if (!elegido) return;
      puntoDeshacer();
      p.suelo = 'polyhaven';
      p.sueloPolyHaven = elegido;
      rehacerEl(); renderPanel();
      aviso('Suelo Poly Haven: ' + elegido);
    }),
    tarjetaPolyHaven('Columnas interiores', p.columnaPolyHaven || p.paredPolyHaven || 'stone_wall', !!p.columnaPolyHaven, async () => {
      const elegido = await elegirTexturaPolyHaven(p.columnaPolyHaven || 'stone_wall', '🌐 Columnas de la cueva · Poly Haven');
      if (!elegido) return;
      puntoDeshacer();
      p.columnaPolyHaven = elegido;
      if (!p.columnas || p.columnas === 'ninguna') p.columnas = 'mixto';
      rehacerEl(); renderPanel();
      aviso('Columnas Poly Haven: ' + elegido);
    }, p.columnaPolyHaven ? () => {
      puntoDeshacer();
      p.columnaPolyHaven = '';
      rehacerEl(); renderPanel();
      aviso('Columnas heredando el material de la cueva');
    } : null, 'Heredar'),
    tarjetaPolyHaven('Detalles en paredes', p.detallePolyHaven || p.paredPolyHaven || 'stone_wall', !!p.detallePolyHaven, async () => {
      const elegido = await elegirTexturaPolyHaven(p.detallePolyHaven || 'stone_wall', '🌐 Detalles de pared · Poly Haven');
      if (!elegido) return;
      puntoDeshacer();
      p.detallePolyHaven = elegido;
      if (!p.detallesPared || p.detallesPared === 'ninguno') p.detallesPared = 'santuario';
      rehacerEl(); renderPanel();
      aviso('Detalles en pared Poly Haven: ' + elegido);
    }, p.detallePolyHaven ? () => {
      puntoDeshacer();
      p.detallePolyHaven = '';
      rehacerEl(); renderPanel();
      aviso('Detalles heredando el material de la cueva');
    } : null, 'Heredar')
  );

  // Editor individual de cada bóveda (tamaños, giro y suelo por cámara)
  cuerpo.append(titulo(`Bóvedas (${p.bovedas.length})`));
  const OPTS_SUELO = [
    ['heredar', 'Igual que el suelo base'],
    ['empedrado', 'Senda empedrada (camino)'],
    ['lajas', 'Lajas irregulares'],
    ['grava', 'Camino de grava'],
    ['tierra_piedras', 'Camino de tierra y piedras'],
    ['rocas_sueltas', 'Rocas y gravilla'],
    ['losas_enanas', 'Losas desgastadas (Moria)'],
    ['adoquin', 'Adoquín (camino)'],
    ['baldosas', 'Baldosas agrietadas'],
    ['natural', 'Roca natural'],
    ['tierra', 'Tierra húmeda y cascotes'],
    ['marmol', 'Mármol pulido'],
    ['agua', 'Agua subterránea'],
    ['abismo_viaducto', '🌉 Abismo con viaducto de piedra'],
    ['abismo_colgante', '🌉 Abismo con puente colgante'],
    ['abismo_hierro', '🌉 Abismo con pasarela de hierro'],
    ['polyhaven', 'Textura Poly Haven']
  ];

  p.bovedas.forEach((bov, idx) => {
    const card = h('div', { class: 'boveda-card' });
    const head = h('div', { class: 'boveda-head' },
      h('span', {}, `${idx + 1}. ${bov.nombre || ('Bóveda ' + (idx + 1))}`)
    );
    if (p.bovedas.length > 1) {
      head.append(boton('✕', () => {
        puntoDeshacer();
        p.bovedas.splice(idx, 1);
        p.numBovedas = p.bovedas.length;
        rehacerEl(); escena.pradera.invalidar(); renderPanel();
      }, 'peligro', 'Quitar esta bóveda'));
    }
    const mkNum = (lab, prop, min, max, step) => {
      const inp = h('input', { type: 'number', min, max, step, value: bov[prop] != null ? bov[prop] : 0 });
      inp.addEventListener('change', () => {
        puntoDeshacer();
        bov[prop] = E.clamp(parseFloat(inp.value) || 0, min, max);
        rehacerEl(); escena.pradera.invalidar();
      });
      return h('label', {}, lab, inp);
    };
    const selS = h('select', {}, ...OPTS_SUELO.map(([v, t]) => {
      const o = h('option', { value: v }, t);
      if ((bov.suelo || 'heredar') === v) o.selected = true;
      return o;
    }));
    selS.addEventListener('change', () => {
      puntoDeshacer();
      bov.suelo = selS.value;
      rehacerEl();
    });
    const grid = h('div', { class: 'boveda-grid' },
      mkNum('Ancho (m)', 'ancho', 4, 44, 0.5),
      mkNum('Alto (m)', 'alto', 3, 34, 0.5),
      mkNum('Largo (m)', 'largo', 5, 54, 0.5),
      mkNum('Giro (°)', 'giro', -55, 55, 2),
      h('label', { class: 'boveda-suelo' }, 'Suelo de esta bóveda', selS)
    );
    card.append(head, grid);
    cuerpo.append(card);
  });

  if (p.bovedas.length < 6) {
    cuerpo.append(botones(
      boton('➕ Añadir bóveda', () => {
        puntoDeshacer();
        const ult = p.bovedas[p.bovedas.length - 1] || { ancho: 10, alto: 6.5, largo: 12 };
        const giroAlt = (p.bovedas.length % 2 === 0 ? 1 : -1) * 18;
        p.bovedas.push({
          nombre: 'Bóveda ' + (p.bovedas.length + 1),
          ancho: Math.round(E.clamp(ult.ancho * 0.95, 6, 36) * 2) / 2,
          alto: Math.round(E.clamp(ult.alto * 0.96, 4.5, 28) * 2) / 2,
          largo: Math.round(E.clamp(ult.largo, 8, 42) * 2) / 2,
          giro: giroAlt,
          suelo: 'heredar'
        });
        p.numBovedas = p.bovedas.length;
        rehacerEl(); escena.pradera.invalidar(); renderPanel();
      }),
      boton('🌉 Añadir abismo + puente', () => {
        puntoDeshacer();
        const ult = p.bovedas[p.bovedas.length - 1] || { ancho: 12, alto: 10, largo: 18 };
        const esM = p.perfilBoveda === 'moria' || p.columnas === 'moria';
        p.bovedas.push({
          nombre: esM ? 'Puente del Abismo' : 'Sima del Puente',
          ancho: Math.round(E.clamp(Math.max(ult.ancho * 1.15, 13.5), 11, 36) * 2) / 2,
          alto: Math.round(E.clamp(Math.max(ult.alto * 1.12, 11.5), 9, 30) * 2) / 2,
          largo: Math.round(E.clamp(Math.max(ult.largo * 1.1, 20), 16, 40) * 2) / 2,
          giro: 0,
          suelo: esM ? 'abismo_viaducto' : 'abismo_colgante'
        });
        p.numBovedas = p.bovedas.length;
        rehacerEl(); escena.pradera.invalidar(); renderPanel();
        aviso('Bóveda con abismo profundo y puente interior añadida');
      })
    ));
  }
}

// --- Diseñador interactivo de Puertas Monumentales (abrir/cerrar en vivo, estilos y Poly Haven) ---
function panelDisenoPuerta(el, rehacerEl) {
  const p = el.props;
  const aplicarEstilo = (est, nombreDef) => {
    puntoDeshacer();
    p.estilo = est;
    if (est === 'durin') {
      p.runasBrillo = Math.max(1.2, p.runasBrillo || 1.35);
      p.antorchas = true;
    }
    if (!el.nombre || /^Puerta/i.test(el.nombre) || /^Portón/i.test(el.nombre) || /^Verja/i.test(el.nombre)) {
      el.nombre = nombreDef;
    }
    rehacerEl(); renderPanel();
    aviso('Estilo aplicado: ' + nombreDef);
  };

  cuerpo.append(
    titulo('Control de apertura y estilos'),
    ayuda('Prueba la animación aquí mismo o acércate en «▶ Probar» y pulsa [E] (o el botón en pantalla). Las colisiones se abren y cierran dinámicamente con las hojas.'),
    botones(
      boton('🚪 Abrir / Cerrar ahora', () => {
        const wrap = escena.objetos.get(el.id);
        const grp = wrap && wrap.children && wrap.children[0];
        if (grp && grp.userData && typeof grp.userData.alternar === 'function') {
          const est = grp.userData.puertaEstado;
          if (est && est.modoApertura === 'cerrada') {
            grp.userData.setAbierta(!est.abierta, true);
          } else {
            grp.userData.alternar();
          }
          aviso(est && est.abierta ? '🚪 Abriendo puerta monumental…' : '🚪 Cerrando puerta monumental…');
        }
      }, 'primario'),
      boton('✨ Durin', () => aplicarEstilo('durin', 'Puertas de Durin')),
      boton('⚒ Enana', () => aplicarEstilo('enana', 'Portón Enano')),
      boton('🏰 Verja', () => aplicarEstilo('fortaleza', 'Verja de Fortaleza')),
      boton('🪵 Roble', () => aplicarEstilo('madera', 'Portón de Roble'))
    ),
    tarjetaPolyHaven(
      'Piedra del marco (Poly Haven)',
      p.marcoPolyHaven || (p.estilo === 'enana' ? 'medieval_blocks_05' : (p.estilo === 'fortaleza' ? 'rustic_stone_wall_02' : 'stone_wall')),
      true,
      async () => {
        const elegido = await elegirTexturaPolyHaven(p.marcoPolyHaven || 'stone_wall', '🌐 Marco de puerta · Poly Haven');
        if (!elegido) return;
        puntoDeshacer();
        p.marcoPolyHaven = elegido;
        rehacerEl(); renderPanel();
        aviso('Marco Poly Haven: ' + elegido);
      },
      p.marcoPolyHaven ? () => {
        puntoDeshacer();
        p.marcoPolyHaven = '';
        rehacerEl(); renderPanel();
        aviso('Marco restaurado al Poly Haven por defecto del estilo');
      } : null,
      'Por defecto del estilo'
    ),
    p.estilo !== 'fortaleza' ? tarjetaPolyHaven(
      'Hojas de la puerta (Poly Haven)',
      p.hojaPolyHaven || (p.estilo === 'durin' ? 'rock_wall_04' : (p.estilo === 'enana' ? 'stone_tile_wall' : 'dark_wood')),
      true,
      async () => {
        const defH = p.estilo === 'madera' ? 'dark_wood' : 'rock_wall_04';
        const elegido = await elegirTexturaPolyHaven(p.hojaPolyHaven || defH, '🌐 Hojas de puerta · Poly Haven');
        if (!elegido) return;
        puntoDeshacer();
        p.hojaPolyHaven = elegido;
        rehacerEl(); renderPanel();
        aviso('Hojas Poly Haven: ' + elegido);
      },
      p.hojaPolyHaven ? () => {
        puntoDeshacer();
        p.hojaPolyHaven = '';
        rehacerEl(); renderPanel();
        aviso('Hojas restauradas al Poly Haven por defecto del estilo');
      } : null,
      'Por defecto del estilo'
    ) : document.createTextNode('')
  );
}

// --- Diseñador interactivo de Puentes Colgantes / Viaductos ---
function panelDisenoPuenteColgante(el, rehacerEl) {
  const p = el.props;
  const aplicarEstilo = (est, nombreDef, flechaDef) => {
    puntoDeshacer();
    p.estilo = est;
    p.flecha = flechaDef;
    if (!el.nombre || /^Puente/i.test(el.nombre) || /^Viaducto/i.test(el.nombre) || /^Pasarela/i.test(el.nombre)) {
      el.nombre = nombreDef;
    }
    rehacerEl(); renderPanel();
    aviso('Estilo aplicado: ' + nombreDef);
  };

  cuerpo.append(
    titulo('Estilos y nivelación de orillas'),
    ayuda('El tablero es 100% transitable a pie o en vehículo siguiendo la curvatura real del puente. Usa «Nivelar con orillas» para encajarlo automáticamente sobre un barranco o río.'),
    botones(
      boton('↔ Nivelar con orillas', () => {
        puntoDeshacer();
        const ang = (el.rotY || 0) * Math.PI / 180;
        const halfL = (p.largo || 22) * (el.escala || 1) * 0.5;
        const dx = Math.sin(ang) * halfL;
        const dz = Math.cos(ang) * halfL;
        const hA = E.alturaEn(esc, el.x + dx, el.z + dz);
        const hB = E.alturaEn(esc, el.x - dx, el.z - dz);
        const hCentro = E.alturaEn(esc, el.x, el.z);
        el.y = Math.round((Math.max(hA, hB) - hCentro + 0.12) * 100) / 100;
        rehacerEl(); renderPanel();
        aviso('Puente nivelado con las dos orillas (ΔY ' + el.y.toFixed(2) + ' m)');
      }, 'primario'),
      boton('🪢 Cuerda', () => aplicarEstilo('cuerda', 'Puente Colgante', 1.8)),
      boton('⚒ Viaducto enano', () => aplicarEstilo('piedra_enana', 'Viaducto Enano', 1.2)),
      boton('⛓ Hierro', () => aplicarEstilo('hierro', 'Pasarela de Hierro', 1.4))
    ),
    tarjetaPolyHaven(
      'Piedra de estribos / arcos (Poly Haven)',
      p.piedraPolyHaven || (p.estilo === 'piedra_enana' ? 'medieval_blocks_05' : (p.estilo === 'hierro' ? 'rustic_stone_wall_02' : 'stone_wall')),
      true,
      async () => {
        const elegido = await elegirTexturaPolyHaven(p.piedraPolyHaven || 'stone_wall', '🌐 Piedra del puente · Poly Haven');
        if (!elegido) return;
        puntoDeshacer();
        p.piedraPolyHaven = elegido;
        rehacerEl(); renderPanel();
        aviso('Piedra del puente: ' + elegido);
      },
      p.piedraPolyHaven ? () => {
        puntoDeshacer();
        p.piedraPolyHaven = '';
        rehacerEl(); renderPanel();
      } : null,
      'Por defecto del estilo'
    ),
    p.estilo === 'cuerda' ? tarjetaPolyHaven(
      'Tablones de madera (Poly Haven)',
      p.maderaPolyHaven || 'dark_wood',
      true,
      async () => {
        const elegido = await elegirTexturaPolyHaven(p.maderaPolyHaven || 'dark_wood', '🌐 Tablones · Poly Haven');
        if (!elegido) return;
        puntoDeshacer();
        p.maderaPolyHaven = elegido;
        rehacerEl(); renderPanel();
        aviso('Madera de tablones: ' + elegido);
      },
      p.maderaPolyHaven && p.maderaPolyHaven !== 'dark_wood' ? () => {
        puntoDeshacer();
        p.maderaPolyHaven = 'dark_wood';
        rehacerEl(); renderPanel();
      } : null,
      'Restaurar madera oscura'
    ) : document.createTextNode('')
  );
}

// --- Diseñador interactivo de Hogueras / Campamentos ---
function panelDisenoHoguera(el, rehacerEl) {
  const p = el.props;
  const aplicar = (cfg, nombreDef) => {
    puntoDeshacer();
    Object.assign(p, cfg);
    if (!el.nombre || /^Hoguera/i.test(el.nombre) || /^Campamento/i.test(el.nombre) || /^Brasero/i.test(el.nombre) || /^Gran pira/i.test(el.nombre)) {
      el.nombre = nombreDef;
    }
    rehacerEl(); renderPanel();
    aviso('Preset aplicado: ' + nombreDef);
  };

  cuerpo.append(
    titulo('Presets de campamento y fuego'),
    ayuda('Emite luz cálida parpadeante, chispas, humo y sonido crepitante al acercarte con el audio activado.'),
    botones(
      boton('🏕 Campamento', () => aplicar({ estilo: 'campamento', tam: 1.15, intensidad: 11, alcance: 28, caldero: true, asientos: true, humo: true, colorLlama: '#ff7a1c' }, 'Campamento'), 'primario'),
      boton('🔥 Brasero piedra', () => aplicar({ estilo: 'brasero_piedra', tam: 1.25, intensidad: 13, alcance: 32, caldero: false, asientos: false, humo: true, colorLlama: '#ff8a24' }, 'Brasero de Piedra')),
      boton('🌋 Gran pira', () => aplicar({ estilo: 'gran_pira', tam: 1.85, intensidad: 22, alcance: 52, caldero: false, asientos: true, humo: true, colorLlama: '#ff6414' }, 'Gran Pira'))
    )
  );
}

// --- Diseñador interactivo de Cristales Luminosos ---
function panelDisenoCristal(el, rehacerEl) {
  const p = el.props;
  const aplicarColor = (col, nom) => {
    puntoDeshacer();
    p.color = col;
    rehacerEl(); renderPanel();
    aviso('Mineral aplicado: ' + nom);
  };

  cuerpo.append(
    titulo('Variedades minerales'),
    ayuda('Ideales para iluminar grutas, minas de Moria, santuarios o vetas ocultas con luz mineral pulsante.'),
    botones(
      boton('💎 Mithril', () => aplicarColor('mithril', 'Mithril azul glaciar'), p.color === 'mithril' ? 'primario' : ''),
      boton('🔮 Amatista', () => aplicarColor('amatista', 'Amatista violeta'), p.color === 'amatista' ? 'primario' : ''),
      boton('💚 Esmeralda', () => aplicarColor('esmeralda', 'Esmeralda'), p.color === 'esmeralda' ? 'primario' : ''),
      boton('✨ Ámbar', () => aplicarColor('ambar', 'Ámbar solar'), p.color === 'ambar' ? 'primario' : ''),
      boton('❤️ Rubí', () => aplicarColor('rubi', 'Rubí volcánico'), p.color === 'rubi' ? 'primario' : ''),
      boton('🎲 Variar forma', () => {
        puntoDeshacer();
        p.semilla = Math.floor(Math.random() * 9000) + 100;
        rehacerEl(); renderPanel();
      })
    )
  );
}

function panelDisenoFumarola(el, rehacerEl) {
  const p = el.props;
  const aplicar = (est, largo, ancho, nom) => {
    puntoDeshacer();
    p.estilo = est;
    p.largo = largo;
    p.ancho = ancho;
    rehacerEl(); renderPanel();
    aviso('Formación volcánica: ' + nom);
  };
  cuerpo.append(
    titulo('Presets volcánicos'),
    ayuda('Se adaptan automáticamente a la pendiente del terreno con magma pulsante, humo y cenizas ascendentes.'),
    botones(
      boton('🔥 Grieta de lava', () => aplicar('grieta_lava', 14, 3.0, 'Grieta de lava'), p.estilo === 'grieta_lava' ? 'primario' : ''),
      boton('💨 Fumarola sulfurosa', () => aplicar('fumarola', 10, 2.8, 'Fumarola hidrotermal'), p.estilo === 'fumarola' ? 'primario' : ''),
      boton('🌋 Cráter burbujeante', () => aplicar('crater_lava', 16, 4.0, 'Cráter de lava'), p.estilo === 'crater_lava' ? 'primario' : ''),
      boton('🎲 Variar rocas', () => {
        puntoDeshacer();
        p.semilla = Math.floor(Math.random() * 9000) + 100;
        rehacerEl(); renderPanel();
      })
    )
  );
}

function panelDisenoRuina(el, rehacerEl) {
  const p = el.props;
  const aplicar = (est, ancho, alto, nom) => {
    puntoDeshacer();
    p.estilo = est;
    p.ancho = ancho;
    p.alto = alto;
    rehacerEl(); renderPanel();
    aviso('Ruina aplicada: ' + nom);
  };
  cuerpo.append(
    titulo('Arquitectura en ruinas'),
    ayuda('Estructuras semiderruidas con mampostería PBR de Poly Haven, musgo 3D, hiedra animada y colisiones transitables.'),
    botones(
      boton('🏛 Arco roto', () => aplicar('arco_roto', 12, 9.0, 'Arco monumental roto'), p.estilo === 'arco_roto' ? 'primario' : ''),
      boton('🏰 Torre vigía', () => aplicar('torre_vigia', 11, 10.5, 'Torre vigía visitable'), p.estilo === 'torre_vigia' ? 'primario' : ''),
      boton('🧱 Muralla rota', () => aplicar('muralla', 16, 7.5, 'Muralla con brecha'), p.estilo === 'muralla' ? 'primario' : ''),
      boton('⛩ Santuario', () => aplicar('templo_ruinas', 13, 8.5, 'Columnata y altar'), p.estilo === 'templo_ruinas' ? 'primario' : ''),
      boton('🎲 Variar escombros', () => {
        puntoDeshacer();
        p.semilla = Math.floor(Math.random() * 9000) + 100;
        rehacerEl(); renderPanel();
      })
    ),
    titulo('Mampostería PBR (Poly Haven)'),
    tarjetaPolyHaven(
      'Piedra de las ruinas',
      p.piedraPolyHaven || 'medieval_blocks_05',
      true,
      () => abrirModalPolyHaven('Elegir piedra PBR para la ruina', p.piedraPolyHaven || 'medieval_blocks_05', id => {
        puntoDeshacer();
        p.piedraPolyHaven = id;
        rehacerEl(); renderPanel();
        aviso('Piedra Poly Haven aplicada: ' + id);
      })
    )
  );
}

function panelDisenoFauna(el, rehacerEl) {
  const p = el.props;
  const aplicar = (esp, cant, rad, alt, nom) => {
    puntoDeshacer();
    p.especie = esp;
    p.cantidad = cant;
    p.radio = rad;
    p.altura = alt;
    rehacerEl(); renderPanel();
    aviso('Fauna aplicada: ' + nom);
  };
  cuerpo.append(
    titulo('Fauna ambiental ligera'),
    ayuda('Animación instanciada en GPU con coste mínimo: los peces se anclan solos bajo la superficie del agua más cercana.'),
    botones(
      boton('🦅 Pájaros', () => aplicar('pajaros', 14, 34, 24, 'Bandada de pájaros'), p.especie === 'pajaros' ? 'primario' : ''),
      boton('🦇 Murciélagos', () => aplicar('murcielagos', 14, 14, 6.5, 'Murciélagos de bóveda'), p.especie === 'murcielagos' ? 'primario' : ''),
      boton('✨ Luciérnagas', () => aplicar('luciernagas', 20, 16, 3.2, 'Enjambre de luciérnagas'), p.especie === 'luciernagas' ? 'primario' : ''),
      boton('🐟 Peces', () => aplicar('peces', 16, 14, 1.0, 'Banco de peces'), p.especie === 'peces' ? 'primario' : '')
    )
  );
}

function panelDisenoPortal(el, rehacerEl) {
  const p = el.props;
  const aplicar = (estilo, color, ph, nom) => {
    puntoDeshacer();
    p.estilo = estilo; p.color = color; p.piedraPolyHaven = ph;
    rehacerEl(); renderPanel();
    aviso('Portal configurado: ' + nom);
  };
  cuerpo.append(
    titulo('Portal mágico de teletransporte'),
    ayuda('Coloca 2 portales con el mismo «Canal» y pulsa [E] en Modo Prueba para saltar entre ellos.'),
    botones(
      boton('🌀 Arcano azul', () => aplicar('arcano', '#46c8ff', 'stone_wall', 'Arco arcano'), p.estilo === 'arcano' ? 'primario' : ''),
      boton('🔥 Rúnico enano', () => aplicar('runico_enano', '#ffb238', 'medieval_blocks_05', 'Pórtico enano'), p.estilo === 'runico_enano' ? 'primario' : ''),
      boton('🌿 Feérico', () => aplicar('feerico', '#4cffb8', 'mossy_rock', 'Portal feérico'), p.estilo === 'feerico' ? 'primario' : '')
    ),
    tarjetaPolyHaven(
      'Piedra del arco',
      p.piedraPolyHaven || 'stone_wall',
      true,
      () => abrirModalPolyHaven('Elegir piedra PBR para el portal', p.piedraPolyHaven || 'stone_wall', id => {
        puntoDeshacer(); p.piedraPolyHaven = id; rehacerEl(); renderPanel();
      })
    )
  );
}

function panelDisenoCofre(el, rehacerEl) {
  const p = el.props;
  const aplicar = (estilo, botin, nom) => {
    puntoDeshacer();
    p.estilo = estilo; p.botin = botin;
    rehacerEl(); renderPanel();
    aviso('Cofre configurado: ' + nom);
  };
  cuerpo.append(
    titulo('Cofre del tesoro interactivo'),
    ayuda('Acércate en Modo Prueba y pulsa [E] para levantar la tapa y descubrir el tesoro con haz dorado.'),
    botones(
      boton('👑 Real (Oro)', () => aplicar('real', 'oro', 'Cofre real'), p.estilo === 'real' ? 'primario' : ''),
      boton('☠️ Pirata (Reliquia)', () => aplicar('pirata', 'reliquia', 'Cofre pirata'), p.estilo === 'pirata' ? 'primario' : ''),
      boton('💎 Enano (Gemas)', () => aplicar('enano', 'gemas', 'Arca enana'), p.estilo === 'enano' ? 'primario' : '')
    )
  );
}

function panelDisenoMonolito(el, rehacerEl) {
  const p = el.props;
  const aplicar = (estilo, ph, nom) => {
    puntoDeshacer();
    p.estilo = estilo; p.piedraPolyHaven = ph;
    rehacerEl(); renderPanel();
    aviso('Monumento aplicado: ' + nom);
  };
  cuerpo.append(
    titulo('Monolito, estatua o fuente PBR'),
    ayuda('Interactivo en Modo Prueba: pulsa [E] cerca para activar una bendición de velocidad y salto (+35%, 15 s).'),
    botones(
      boton('🗿 Obelisco rúnico', () => aplicar('obelisco_runico', 'stone_wall', 'Obelisco rúnico'), p.estilo === 'obelisco_runico' ? 'primario' : ''),
      boton('⚔️ Estatua guardián', () => aplicar('estatua_guardian', 'medieval_blocks_05', 'Estatua del guardián'), p.estilo === 'estatua_guardian' ? 'primario' : ''),
      boton('🪨 Círculo menhires', () => aplicar('menhir_circulo', 'mossy_rock', 'Círculo de menhires'), p.estilo === 'menhir_circulo' ? 'primario' : ''),
      boton('⛲ Fuente antigua', () => aplicar('fuente_antigua', 'stone_wall', 'Fuente antigua'), p.estilo === 'fuente_antigua' ? 'primario' : '')
    ),
    tarjetaPolyHaven(
      'Piedra del monumento',
      p.piedraPolyHaven || 'stone_wall',
      true,
      () => abrirModalPolyHaven('Elegir piedra PBR para el monumento', p.piedraPolyHaven || 'stone_wall', id => {
        puntoDeshacer(); p.piedraPolyHaven = id; rehacerEl(); renderPanel();
      })
    )
  );
}

function panelDisenoMolino(el, rehacerEl) {
  const p = el.props;
  const aplicar = (estilo, alto, rAsp, ph, tej, nom) => {
    puntoDeshacer();
    p.estilo = estilo; p.alto = alto; p.radioAspas = rAsp; p.piedraPolyHaven = ph; p.tejadoPolyHaven = tej;
    rehacerEl(); renderPanel();
    aviso('Mecanismo aplicado: ' + nom);
  };
  const tejAct = p.tejadoPolyHaven || (p.estilo === 'noria' ? 'clay_roof_tiles_02' : 'roof_slates_02');
  cuerpo.append(
    titulo('Molino de viento / Noria hidráulica'),
    ayuda('Hito arquitectónico medieval animado con tejado PBR de pizarra o teja y vigas de madera.'),
    botones(
      boton('🌬 Molino de viento', () => aplicar('viento', 13, 5.8, 'medieval_blocks_05', 'roof_slates_02', 'Molino de viento'), p.estilo === 'viento' ? 'primario' : ''),
      boton('💧 Noria de río', () => aplicar('noria', 7.5, 5.2, 'rustic_stone_wall_02', 'clay_roof_tiles_02', 'Noria de agua'), p.estilo === 'noria' ? 'primario' : '')
    ),
    tarjetaPolyHaven(
      'Mampostería del molino',
      p.piedraPolyHaven || 'medieval_blocks_05',
      true,
      () => abrirModalPolyHaven('Elegir piedra PBR para el molino', p.piedraPolyHaven || 'medieval_blocks_05', id => {
        puntoDeshacer(); p.piedraPolyHaven = id; rehacerEl(); renderPanel();
      })
    ),
    tarjetaPolyHaven(
      'Tejado PBR (pizarra / teja)',
      tejAct,
      true,
      () => abrirModalPolyHaven('Elegir textura PBR para el tejado', tejAct, id => {
        puntoDeshacer(); p.tejadoPolyHaven = id; rehacerEl(); renderPanel();
      })
    )
  );
}

// Tarjeta reutilizable de vista previa y selección de texturas PBR de Poly Haven
function tarjetaPolyHaven(etiqueta, phId, activo, alElegir, alQuitar, txtQuitar) {
  const idAct = phId || 'rock_wall_04';
  const cur = POLYHAVEN_CURADOS.find(x => x.id === idAct);
  const img = h('img', { src: urlMiniaturaPolyHaven(idAct), alt: idAct });
  img.onerror = () => { img.style.opacity = '0.25'; };
  const fila = h('div', { class: 'ph-preview' },
    img,
    h('div', { class: 'info' },
      h('b', {}, etiqueta + (activo ? '' : ' (heredado / base)')),
      h('small', {}, cur ? `${cur.nombre} · ${idAct}` : idAct)
    ),
    boton('🌐 Elegir…', alElegir, activo ? 'primario' : '')
  );
  if (alQuitar) {
    fila.append(boton('✕', alQuitar, '', txtQuitar || 'Quitar textura Poly Haven'));
  }
  return fila;
}

// --- Diseñador interactivo de Cascadas (rocas aleatorias + Poly Haven en rocas y agua) ---
function panelDisenoCascada(el, rehacerEl) {
  const p = el.props;
  cuerpo.append(
    titulo('Rocas y texturas de cascada'),
    ayuda('Por defecto las rocas heredan la piedra y el tono de la montaña. Puedes variar su distribución o aplicar cualquier textura Poly Haven tanto a las rocas como al agua.'),
    botones(
      boton('🎲 Variar rocas', () => {
        puntoDeshacer();
        p.semilla = Math.floor(Math.random() * 9000) + 100;
        rehacerEl(); renderPanel();
        aviso('Nueva distribución aleatoria de rocas (semilla ' + p.semilla + ')');
      }, 'primario'),
      boton('⛰ Color montaña', () => {
        puntoDeshacer();
        p.rocaModo = 'montana';
        p.rocaPolyHaven = '';
        rehacerEl(); renderPanel();
        aviso('Rocas adaptadas al color y piedra de la montaña');
      }),
      boton('🧲 Pegar a la ladera', () => {
        puntoDeshacer();
        // Detectar dirección de la montaña más alta en un radio alrededor de la cascada y orientar el salto cuesta abajo
        const rM = Math.max(8, Math.min(24, (p.alto || 12) * 0.65));
        let mejorAng = null, mejorH = -Infinity;
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          const h = E.alturaEn(esc, el.x + Math.sin(a) * rM, el.z + Math.cos(a) * rM);
          if (h > mejorH) { mejorH = h; mejorAng = a; }
        }
        if (mejorAng != null) {
          // Si la montaña está en dirección mejorAng, +Z local (caída) apunta en sentido opuesto (mejorAng + π)
          let deg = Math.round(((mejorAng + Math.PI) / DEG) % 360);
          if (deg > 180) deg -= 360;
          if (deg < -180) deg += 360;
          el.rotY = deg;
        }
        el.y = 0;
        rehacerEl(); renderPanel();
        aviso('Cascada orientada y pegada a la pared de la montaña');
      })
    ),
    tarjetaPolyHaven('Rocas de la cascada', p.rocaPolyHaven || 'rock_boulder_dry', (p.rocaModo === 'polyhaven' && !!p.rocaPolyHaven), async () => {
      const elegido = await elegirTexturaPolyHaven(p.rocaPolyHaven || 'rock_boulder_dry', '🌐 Rocas de cascada · Poly Haven');
      if (!elegido) return;
      puntoDeshacer();
      p.rocaModo = 'polyhaven';
      p.rocaPolyHaven = elegido;
      rehacerEl(); renderPanel();
      aviso('Rocas de cascada Poly Haven: ' + elegido);
    }, (p.rocaModo === 'polyhaven' || p.rocaPolyHaven) ? () => {
      puntoDeshacer();
      p.rocaModo = 'montana';
      p.rocaPolyHaven = '';
      rehacerEl(); renderPanel();
      aviso('Rocas restauradas al tono de la montaña');
    } : null, 'Usar color de la montaña'),
    tarjetaPolyHaven('Textura del agua', p.aguaPolyHaven || 'rock_wall_04', !!p.aguaPolyHaven, async () => {
      const elegido = await elegirTexturaPolyHaven(p.aguaPolyHaven || 'snow_02', '🌐 Textura de agua · Poly Haven');
      if (!elegido) return;
      puntoDeshacer();
      p.aguaPolyHaven = elegido;
      rehacerEl(); renderPanel();
      aviso('Textura de agua Poly Haven: ' + elegido);
    }, p.aguaPolyHaven ? () => {
      puntoDeshacer();
      p.aguaPolyHaven = '';
      rehacerEl(); renderPanel();
      aviso('Agua restaurada al estilo procedural seleccionado');
    } : null, 'Usar estilo de agua')
  );
}

// --- Selector Poly Haven universal para arcos, rocas, riscos y formas ---
function panelPolyHavenUniversal(el, rehacerEl) {
  const p = el.props;
  const defId = (el.tipo === 'casa' || el.tipo === 'muro' || el.tipo === 'caja') ? 'stone_wall' : 'rock_wall_04';
  cuerpo.append(
    titulo('Textura Poly Haven PBR'),
    tarjetaPolyHaven('Superficie Poly Haven', p.polyHaven || defId, !!p.polyHaven, async () => {
      const elegido = await elegirTexturaPolyHaven(p.polyHaven || defId, '🌐 Textura Poly Haven · ' + (el.nombre || el.tipo));
      if (!elegido) return;
      puntoDeshacer();
      p.polyHaven = elegido;
      rehacerEl(); renderPanel();
      aviso('Poly Haven aplicado: ' + elegido);
    }, p.polyHaven ? () => {
      puntoDeshacer();
      p.polyHaven = '';
      rehacerEl(); renderPanel();
      aviso('Textura Poly Haven retirada');
    } : null, 'Quitar textura Poly Haven')
  );
}

function elegirTexturaPolyHaven(actualId, tituloDlg) {
  return new Promise(resolve => {
    const dlg = $('dlg-polyhaven');
    if (!dlg) return resolve(null);
    $('ph-titulo').textContent = tituloDlg || '🌐 Texturas PBR · Poly Haven';
    const inpBuscar = $('ph-buscar');
    const inpManual = $('ph-id-manual');
    const btnManual = $('ph-usar-id');
    const catsEl = $('ph-cats');
    const estEl = $('ph-estado');
    const gridEl = $('ph-grid');
    inpBuscar.value = '';
    inpManual.value = actualId || '';

    let catActiva = 'todas';
    let catalogo = POLYHAVEN_CURADOS.slice();
    let resuelto = false;

    const cerrarCon = val => {
      if (resuelto) return;
      resuelto = true;
      dlg.close();
      resolve(val || null);
    };

    const CATS = [
      ['todas', 'Todas'],
      ['roca', 'Roca'],
      ['piedra', 'Piedra'],
      ['ladrillo', 'Ladrillo'],
      ['baldosas', 'Baldosas'],
      ['suelo', 'Suelo'],
      ['madera', 'Madera']
    ];

    const pintarCats = () => {
      catsEl.innerHTML = '';
      for (const [k, lab] of CATS) {
        const b = boton(lab, () => { catActiva = k; pintarCats(); pintarGrid(); }, catActiva === k ? 'activa' : '');
        catsEl.append(b);
      }
    };

    const pintarGrid = () => {
      const q = (inpBuscar.value || '').trim().toLowerCase();
      const filtrados = catalogo.filter(it => {
        if (catActiva !== 'todas' && it.cat !== catActiva) return false;
        if (!q) return true;
        return it.id.toLowerCase().includes(q)
          || (it.nombre || '').toLowerCase().includes(q)
          || (it.tags || []).some(t => String(t).toLowerCase().includes(q));
      });
      const limite = q ? 120 : 84;
      const visibles = filtrados.slice(0, limite);
      estEl.textContent = `${filtrados.length} textura(s) disponibles${filtrados.length > limite ? ` (mostrando ${limite}; usa el buscador para afinar)` : ''} · Poly Haven CC0 2K PBR`;
      gridEl.innerHTML = '';
      if (!visibles.length) {
        gridEl.append(h('div', { class: 'vacio' }, 'Sin coincidencias. También puedes escribir cualquier ID de polyhaven.com arriba y pulsar «Aplicar».'));
        return;
      }
      for (const it of visibles) {
        const img = h('img', { src: urlMiniaturaPolyHaven(it.id), alt: it.id, loading: 'lazy' });
        const card = h('button', {
          type: 'button',
          class: 'ph-card' + (it.id === actualId ? ' sel' : ''),
          onclick: () => cerrarCon(it.id)
        }, img, h('b', {}, it.nombre || it.id), h('small', {}, it.id));
        gridEl.append(card);
      }
    };

    inpBuscar.oninput = pintarGrid;
    btnManual.onclick = () => {
      const id = (inpManual.value || '').trim().replace(/^.*\//, '');
      if (id) cerrarCon(id);
    };
    dlg.onclose = () => { if (!resuelto) { resuelto = true; resolve(null); } };

    pintarCats();
    pintarGrid();
    dlg.showModal();

    cargarCatalogoPolyHaven().then(lista => {
      if (Array.isArray(lista) && lista.length) {
        catalogo = lista;
        pintarGrid();
      }
    }).catch(() => {});
  });
}
function actualizarCamposPosicion() {
  const el = sel && E.buscarElemento(esc, sel);
  if (!el || !camposPos || pestana !== 'seleccion') return;
  camposPos.px.querySelector('input').value = el.x.toFixed(2);
  camposPos.pz.querySelector('input').value = el.z.toFixed(2);
  camposPos.py.querySelector('input').value = (el.y || 0).toFixed(2);
}
function panelEnemigosZona(el, rehacerEl) {
  el.props.enemigos = el.props.enemigos || [];
  cuerpo.append(titulo('Enemigos de la zona'));
  const l = h('div', { class: 'lista' });
  if (!el.props.enemigos.length) l.append(h('div', { class: 'vacio' }, 'Sin enemigos. Añade modelos de la biblioteca RPG o importados.'));
  el.props.enemigos.forEach((en, i) => {
    const cant = h('input', { type: 'number', min: 1, max: 20, value: en.cantidad || 1, style: 'width:56px', title: 'Cantidad' });
    cant.addEventListener('change', () => { puntoDeshacer(); en.cantidad = E.clamp(parseInt(cant.value, 10) || 1, 1, 20); rehacerEl(); });
    const alto = h('input', { type: 'number', min: 0.3, max: 60, step: 0.1, value: en.alto || 2.4, style: 'width:60px', title: 'Altura (m)' });
    alto.addEventListener('change', () => { puntoDeshacer(); en.alto = parseFloat(alto.value) || 2.4; rehacerEl(); });
    l.append(h('div', { class: 'item' }, h('span', { class: 't' }, nombreModelo(en.modelo)), cant, alto, boton('✕', () => { puntoDeshacer(); el.props.enemigos.splice(i, 1); rehacerEl(); renderPanel(); })));
  });
  cuerpo.append(l, botones(boton('➕ Añadir enemigo…', async () => {
    const r = await elegirModelo('enemigos');
    if (!r) return;
    puntoDeshacer(); el.props.enemigos.push({ modelo: r, cantidad: 3, alto: 2.4 }); rehacerEl(); renderPanel();
  })), ayuda('Cantidad y altura (m) de cada uno. Se muestran como mucho 40 por zona.'));
}
function duplicarSel() {
  const el = sel && E.buscarElemento(esc, sel);
  if (!el) return;
  puntoDeshacer();
  const n = E.duplicarElemento(esc, el.id);
  escena.actualizarElemento(n); seleccionar(n.id); programarGuardado();
}

// --- Pestaña Escenario ---
function opcionesTam(actual) {
  const op = [[256, '256 m'], [512, '512 m'], [1024, '1 km'], [1536, '1,5 km'], [2048, '2 km'], [4096, '4 km'], [8192, '8 km'], [16384, '16 km']];
  if (!op.some(o => o[0] === actual)) op.push([actual, actual + ' m']);
  return op;
}
function panelEscenario() {
  const t = esc.terreno, g = t.gen;
  cuerpo.append(titulo('Escenario'),
    texto('Nombre', esc.nombre, v => { esc.nombre = v || 'Escenario'; refrescarTodo(); programarGuardado(); }),
    texto('Descripción', esc.descripcion, v => { esc.descripcion = v; programarGuardado(); }, true),
    ayuda('Plantilla de origen: ' + ((E.PLANTILLAS[esc.plantilla] || {}).nombre || esc.plantilla) + ' · ' + t.tam + ' m × ' + t.tam + ' m · rejilla ' + t.res + '² (' + E.paso(esc).toFixed(1) + ' m entre puntos)'));

  const foto = escena.getFotorrealismo();
  const todoFoto = esTodoFotorrealista(foto), sinFoto = esSinRealismo(foto);
  const perfilesOpts = Object.values(PERFILES_RENDIMIENTO).map(p => [p.id, p.nombre]);
  const packsOpts = BIOMAS_PBR.map(b => [b.id, b.nombre]);
  cuerpo.append(titulo('Fotorrealismo (5 pilares)'),
    botones(
      boton('⬜ Sin Realismo', () => { escena.setModoFotorrealismo(false); renderPanel(); programarGuardado(); }, sinFoto ? 'activa' : '', 'Desactiva los 5 pilares para comparar'),
      boton('✨ Fotorrealista', () => { escena.setModoFotorrealismo(true); renderPanel(); programarGuardado(); }, todoFoto ? 'primario' : '', 'Activa los 5 pilares del motor')
    ),
    botones(
      boton(overlaySplit.activo ? '◧ Cerrar pantalla dividida' : '◧ Comparar en pantalla dividida', () => {
        overlaySplit.setActivo(!overlaySplit.activo);
        renderPanel();
      }, overlaySplit.activo ? 'activa' : '', 'Arrastra la barra vertical en vivo: Sin Realismo (izq.) vs Fotorrealista (der.)')
    ),
    ...PILARES_META.map(p => {
      const fila = casilla(p.nombre, foto[p.id], v => { escena.setFotorrealismo({ [p.id]: v }); renderPanel(); programarGuardado(); });
      fila.title = p.desc;
      return fila;
    }),
    selector('Perfil de rendimiento', foto.perfil || 'equilibrado', perfilesOpts, v => {
      escena.setPerfilRendimiento(v); renderPanel(); programarGuardado();
      aviso('Perfil: ' + (PERFILES_RENDIMIENTO[v] || {}).nombre);
    }),
    casilla('Auto-ajuste por FPS (mantiene fluidez)', !!foto.autoFps, v => {
      escena.setFotorrealismo({ autoFps: v }); renderPanel(); programarGuardado();
    }),
    casilla('Sombras en cascada (CSM 3 rangos)', foto.csm !== false, v => {
      escena.setFotorrealismo({ csm: v }); renderPanel(); programarGuardado();
    }),
    casilla('Bloom cinematográfico (EffectComposer)', foto.bloom !== false, v => {
      escena.setFotorrealismo({ bloom: v }); renderPanel(); programarGuardado();
    }),
    casilla('Oclusión ambiental (SSAO)', !!foto.ssao, v => {
      escena.setFotorrealismo({ ssao: v }); renderPanel(); programarGuardado();
    }),
    selector('Pack PBR 2K (Poly Haven)', foto.packPbr || 'auto', packsOpts, v => {
      escena.setFotorrealismo({ packPbr: v }); renderPanel(); programarGuardado();
    }),
    botones(
      boton('🧹 Vaciar caché PBR local', async () => {
        await limpiarCachePolyHaven();
        aviso('Caché local IndexedDB de texturas PBR vaciada');
        renderPanel();
      }, '', 'Borra las texturas 2K guardadas en IndexedDB')
    ),
    ayuda(estadoPolyHaven() + ' · Terreno triplanar PBR + height-blending · Se guarda en <code>.escenario.json</code> para el motor del juego.'));

  cuerpo.append(titulo('Ambiente'),
    deslizador('Hora del día', esc.ambiente.hora, 0, 24, 0.25, (v, fin) => { esc.ambiente.hora = v; escena.setHora(v); if (fin) programarGuardado(); }, v => { const hh = Math.floor(v), mm = Math.round((v - hh) * 60); return hh + ':' + String(mm).padStart(2, '0'); }),
    deslizador('Brillo / exposición', esc.ambiente.exposicion == null ? 1.0 : esc.ambiente.exposicion, 0.35, 2.0, 0.05, (v, fin) => { escena.setIluminacion({ exposicion: v }); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    deslizador('Intensidad del sol', esc.ambiente.intensidadSol == null ? 1.0 : esc.ambiente.intensidadSol, 0, 2.2, 0.05, (v, fin) => { escena.setIluminacion({ intensidadSol: v }); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    deslizador('Luz ambiental / sombras', esc.ambiente.intensidadAmbiente == null ? 1.0 : esc.ambiente.intensidadAmbiente, 0, 2.2, 0.05, (v, fin) => { escena.setIluminacion({ intensidadAmbiente: v }); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    selector('Cielo', esc.ambiente.cielo === 'foto' ? 'foto' : esc.ambiente.cielo === 'procedural' ? 'procedural' : 'dinamico', [['dinamico', 'Dinámico (nubes animadas + sol HDR + estrellas)'], ['foto', 'Fotos 360° (con deriva y halo solar)'], ['procedural', 'Atmósfera clásica (Sky)']], v => { esc.ambiente.cielo = v; escena.setCielo(v); renderPanel(); programarGuardado(); }),
        deslizador('Nubes', esc.ambiente.nubes == null ? 0.45 : esc.ambiente.nubes, 0, 1, 0.01, (v, fin) => { esc.ambiente.nubes = v; escena.setNubes(v); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    deslizador('Niebla', esc.ambiente.niebla, 0, 1, 0.01, (v, fin) => { esc.ambiente.niebla = v; escena.setNiebla(v); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    selector('Clima dinámico', esc.ambiente.clima || 'despejado', E.CLIMAS, v => { esc.ambiente.clima = v; escena.setClima(v); renderPanel(); programarGuardado(); }),
    deslizador('Intensidad del clima', esc.ambiente.climaIntensidad == null ? 0.55 : esc.ambiente.climaIntensidad, 0.1, 1, 0.05, (v, fin) => { esc.ambiente.climaIntensidad = v; escena.setClima(esc.ambiente.clima || 'despejado', v, esc.ambiente.viento); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    deslizador('Viento', esc.ambiente.viento == null ? 0.35 : esc.ambiente.viento, 0, 1, 0.05, (v, fin) => { esc.ambiente.viento = v; escena.setClima(esc.ambiente.clima || 'despejado', esc.ambiente.climaIntensidad, v); if (fin) programarGuardado(); }, v => Math.round(v * 100) + '%'),
    casilla('Audio ambiental y de superficie', !!(escena.audio && escena.audio.activo), v => { escena.setAudioActivo(v); }),
    selector('Bioma (colores automáticos)', t.bioma, Object.entries(E.BIOMAS).map(([k, b]) => [k, b.nombre]), v => { puntoDeshacer(); t.bioma = v; escena.actualizarTerreno(null, true); escena.construirAgua(); escena.reconstruirElementos(); escena.setHora(esc.ambiente.hora); escena.setFotorrealismo({ packPbr: escena.getFotorrealismo().packPbr }, { sinReconstruir: true }); programarGuardado(); }),
    selector('Roca de las paredes y riscos', t.rocaPared || 'auto', E.ROCAS_PARED, v => { puntoDeshacer(); t.rocaPared = v; escena.actualizarTerreno(null, true); escena.reconstruirElementos(); programarGuardado(); }),
    selector('Bordes en el visor', t.bordes, [['cortado', 'Bloque (se ve el borde)'], ['infinito', 'Mar o niebla hasta el horizonte']], v => { t.bordes = v; programarGuardado(); }));

  escena.reconstruirSDK();
  const nCol = escena.sdk ? escena.sdk.colisionadores.length : 0;
  const nTrg = escena.sdk ? escena.sdk.triggers.length : 0;
  cuerpo.append(titulo('SDK del Mundo (Prueba rápida)'),
    ayuda(`<b>${nCol}</b> colisionadores unificados · <b>${nTrg}</b> volúmenes Trigger/zonas listos para exportar al juego base.`),
    botones(
      boton('🚶 Probar a pie', () => alternarPrueba('personaje'), 'primario', 'Validar escalas, saltos, colisiones y triggers con personaje'),
      boton('🚗 Probar en 4×4', () => alternarPrueba('vehiculo'), '', 'Validar pendientes y agarre real de superficies (asfalto, grava, barro, nieve)'),
      boton('⚡ Nuevo Trigger', () => {
        colocar.tipo = 'trigger'; colocar.props = E.copiaProfunda(E.TIPOS.trigger.props);
        usarHerramienta('colocar');
        aviso('Toca el terreno para colocar un Volumen Trigger');
      }, '', 'Colocar una zona de evento con etiquetas y metadatos')
    ));

  cuerpo.append(titulo('Agua'),
    casilla('Agua (mar / nivel general)', t.agua.activa, v => { puntoDeshacer(); t.agua.activa = v; escena.construirAgua(); escena.actualizarTerreno(null, true); escena.construirCaminos(); programarGuardado(); }));
  if (t.agua.activa) {
    const r = E.rangoAlturas(esc);
    cuerpo.append(deslizador('Nivel del agua', t.agua.nivel, Math.floor(r.min - 5), Math.ceil(r.max + 5), 0.5, (v, fin) => { t.agua.nivel = v; if (escena.agua) escena.agua.position.y = v; if (fin) { escena.actualizarTerreno(null, true); escena.construirCaminos(); programarGuardado(); } }, v => v + ' m'),
      color('Color', t.agua.color || (E.BIOMAS[t.bioma] || E.BIOMAS.templado).agua, (v, fin) => { t.agua.color = v; if (escena.agua) escena.agua.material.color.set(v); if (fin) programarGuardado(); }));
  }

  cuerpo.append(titulo('Generar terreno'),
    ayuda('Vuelve a crear el relieve con estos parámetros. <b>Sustituye lo esculpido</b> (se puede deshacer).'),
    selector('Forma', g.tipo, E.TIPOS_TERRENO, v => { g.tipo = v; }),
    numero('Tamaño de los accidentes (m)', g.escala, 10, 20000, 10, v => { g.escala = v; }),
    numero('Altura (m)', g.altura, 0, 3000, 1, v => { g.altura = v; }),
    numero('Detalle (octavas)', g.octavas, 1, 8, 1, v => { g.octavas = v; }),
    numero('Riscos en las laderas altas (0–1)', g.riscos || 0, 0, 1, 0.05, v => { g.riscos = v; }),
    numero('Desplazamiento vertical (m)', g.base || 0, -1000, 1000, 1, v => { g.base = v; }),
    numero('Semilla', g.semilla, 1, 99999, 1, v => { g.semilla = v; }),
    botones(boton('🎲 Semilla', () => { g.semilla = Math.floor(Math.random() * 99999) + 1; renderPanel(); }),
      boton('⛰ Generar', () => { puntoDeshacer(); E.generarTerreno(esc); escena.actualizarTerreno(); escena.construirAgua(); escena.construirCaminos(); escena.reconstruirElementos(); programarGuardado(); }, 'primario')));

  cuerpo.append(titulo('Tamaño y detalle'),
    selector('Tamaño del terreno', t.tam, opcionesTam(t.tam), v => {
      v = +v; if (v === t.tam) return;
      if (!confirm('Cambiar el tamaño recorta o amplía el terreno alrededor del centro (lo de fuera se rellena estirando el borde). ¿Seguir?')) return renderPanel();
      puntoDeshacer(); E.remuestrear(esc, t.res, v); escena.construir(esc); encuadre(); renderPanel(); programarGuardado();
    }),
    selector('Detalle de la rejilla', t.res, [[65, 'Muy bajo (65²)'], [129, 'Bajo (129²)'], [257, 'Medio (257²)'], [513, 'Alto (513²)']], v => {
      v = +v; if (v === t.res) return; puntoDeshacer(); E.remuestrear(esc, v, t.tam); escena.construir(esc); renderPanel(); programarGuardado();
    }));

  cuerpo.append(titulo('Vista'),
    casilla('Pueblos completos (cerca de la cámara)', escena.o.pueblosReales !== false, v => { escena.setPueblosReales(v); try { localStorage.setItem('escenarios.pueblosReales', v ? '1' : '0'); } catch (e) { /* nada */ } }));
  cuerpo.append(titulo('Enlaces con el Creador RPG'),
    ayuda('Dirección donde está publicado <b>Creador-de-mundos-Rpg</b>: de ahí salen los modelos de la biblioteca y se abren el Creador de Pueblos y el de Mazmorras.'),
    texto('Dirección', esc.enlaces.rpgBase, v => { esc.enlaces.rpgBase = v.trim() || E.RPG_BASE; escena.modelos.clear(); escena.reconstruirElementos(); programarGuardado(); }));
  try {
    if (new URL(esc.enlaces.rpgBase, location.href).origin !== location.origin) {
      cuerpo.append(h('div', { class: 'aviso' }, 'Esta app y el Creador RPG están en sitios distintos: los modelos se cargan igual, pero al guardar en el Creador de Pueblos o de Mazmorras no se podrá volver aquí con los cambios. Publica ambos repositorios en GitHub Pages del mismo usuario para que funcione la vuelta.'));
    }
  } catch (e) { /* dirección no válida */ }

  cuerpo.append(titulo('Modelos importados'));
  const lm = h('div', { class: 'lista' }, h('div', { class: 'vacio' }, '…'));
  cuerpo.append(lm);
  A.listarModelos().then(ms => {
    lm.innerHTML = '';
    if (!ms.length) lm.append(h('div', { class: 'vacio' }, 'Ninguno. Se importan desde ➕ Colocar → Modelo GLB.'));
    for (const m of ms) {
      const usos = esc.elementos.filter(e => e.props && e.props.modelo === 'local:' + m.id).length;
      lm.append(h('div', { class: 'item' }, h('span', { class: 't' }, m.nombre, h('small', null, (m.tam / 1048576).toFixed(1) + ' MB · ' + usos + ' usos aquí')),
        boton('✕', async () => { if (!confirm('¿Borrar «' + m.nombre + '» del navegador? Los elementos que lo usan mostrarán un aviso.')) return; await A.borrarModelo(m.id); renderPanel(); })));
    }
  });
}

// ---------------------------------------------------------------------------
// Selector de modelos
// ---------------------------------------------------------------------------
function nombreModelo(ruta) {
  if (!ruta) return '—';
  if (ruta.startsWith('local:')) return (esc.glbs[ruta.slice(6)] || {}).nombre || 'Modelo importado';
  if (ruta.startsWith('rpg:')) { const m = CAT.find(c => c.ruta === ruta.slice(4)); return m ? m.nombre : ruta.slice(4).split('/').pop(); }
  const ed = EDIFICIOS.find(e => e.ruta === ruta); if (ed) return ed.nombre;
  return ruta.split('/').pop();
}
let resolverModelo = null;
function elegirModelo(grupo) {
  const dlg = $('dlg-modelo');
  const grupos = [['', 'Todos']].concat([...new Set(CAT.map(c => c.grupo))].map(g => [g, g[0].toUpperCase() + g.slice(1)]));
  $('mod-grupo').innerHTML = grupos.map(([v, t]) => `<option value="${v}" ${v === (grupo || '') ? 'selected' : ''}>${t}</option>`).join('');
  $('mod-buscar').value = '';
  pintarListaRpg(); pintarListaLocales();
  pestanaModelo(grupo ? 'rpg' : 'locales');
  dlg.showModal();
  return new Promise(ok => { resolverModelo = ok; });
}
function terminarModelo(r) { const f = resolverModelo; resolverModelo = null; $('dlg-modelo').close(); if (f) f(r); }
$('dlg-modelo').addEventListener('close', () => { if (resolverModelo) { const f = resolverModelo; resolverModelo = null; f(null); } });
function pestanaModelo(t) {
  document.querySelectorAll('#mod-tabs button').forEach(b => b.classList.toggle('activa', b.dataset.t === t));
  for (const k of ['locales', 'rpg', 'url']) $('mod-' + k).hidden = k !== t;
}
document.querySelectorAll('#mod-tabs button').forEach(b => b.addEventListener('click', () => pestanaModelo(b.dataset.t)));
function pintarListaRpg() {
  const q = $('mod-buscar').value.trim().toLowerCase(), g = $('mod-grupo').value;
  const l = $('mod-lista-rpg'); l.innerHTML = '';
  // primero los edificios de esta app (iglesia…), luego la biblioteca del Creador RPG
  const propios = EDIFICIOS.map(e => ({ ruta: e.ruta, nombre: e.nombre, grupo: 'edificios', sub: 'esta app', propio: true }));
  const res = propios.concat(CAT).filter(c => (!g || c.grupo === g) && (!q || (c.nombre + ' ' + c.ruta).toLowerCase().includes(q))).slice(0, 200);
  if (!res.length) l.append(h('div', { class: 'vacio' }, 'Sin resultados'));
  for (const c of res) l.append(h('div', { class: 'item' }, h('span', { class: 't' }, c.nombre, h('small', null, (c.sub ? c.sub + ' · ' : '') + c.grupo)), boton('Usar', () => terminarModelo(c.propio ? c.ruta : 'rpg:' + c.ruta), 'primario')));
}
$('mod-buscar').addEventListener('input', pintarListaRpg);
$('mod-grupo').addEventListener('change', pintarListaRpg);
async function pintarListaLocales() {
  const l = $('mod-lista-locales'); l.innerHTML = '';
  const ms = await A.listarModelos();
  if (!ms.length) l.append(h('div', { class: 'vacio' }, 'Aún no has importado modelos.'));
  for (const m of ms) l.append(h('div', { class: 'item' }, h('span', { class: 't' }, m.nombre, h('small', null, (m.tam / 1048576).toFixed(1) + ' MB')), boton('Usar', () => { esc.glbs[m.id] = { nombre: m.nombre, tam: m.tam }; terminarModelo('local:' + m.id); }, 'primario')));
}
$('mod-importar').addEventListener('click', () => $('fichero-glb').click());
$('fichero-glb').addEventListener('change', async e => {
  const fs = Array.from(e.target.files || []); e.target.value = '';
  for (const f of fs) {
    const bytes = await f.arrayBuffer();
    const id = 'm' + E.hashTexto(f.name + ':' + f.size + ':' + new Uint8Array(bytes.slice(0, 4096)).join(',')).toString(36);
    await A.guardarModelo(id, f.name.replace(/\.glb$/i, ''), bytes);
  }
  if (fs.length) aviso(fs.length + ' modelo(s) importado(s)');
  pintarListaLocales();
});
$('mod-url-ok').addEventListener('click', () => { const u = $('mod-url-inp').value.trim(); if (u) terminarModelo(u); });

// ---------------------------------------------------------------------------
// Conexión con el Creador de Pueblos y el Creador de Mazmorras (Creador-de-mundos-Rpg)
// ---------------------------------------------------------------------------
function baseRpg() { return (esc.enlaces.rpgBase || E.RPG_BASE).replace(/\/?$/, '/'); }
function volverAqui() { return location.origin + location.pathname + '?id=' + encodeURIComponent(esc.id); }
const estudioPueblos = $('estudio-pueblos');
const estudioPueblosFrame = $('estudio-pueblos-frame');
const estudioPueblosNombre = $('estudio-pueblos-nombre');
function cerrarEstudioPueblos() {
  if (!estudioPueblos) return;
  estudioPueblos.hidden = true;
  if (estudioPueblosFrame) estudioPueblosFrame.src = 'about:blank';
}
if ($('estudio-pueblos-cerrar')) $('estudio-pueblos-cerrar').addEventListener('click', cerrarEstudioPueblos);

window.addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.tipo === 'pueblo-cancelado') {
    cerrarEstudioPueblos();
    return;
  }
  if (e.data.tipo === 'pueblo-guardado' && e.data.cfg) {
    const el = E.buscarElemento(esc, e.data.townId);
    cerrarEstudioPueblos();
    if (el) {
      puntoDeshacer();
      el.props.cfg = Object.assign({}, el.props.cfg, e.data.cfg);
      el.props.radio = Math.max(el.props.radio || 0, E.radioPueblo(el.props.cfg.size));
      if (E.conectarCaminosPueblo(esc, el, { desdeSalidas: true })) escena.construirCaminos();
      escena.setPueblosReales(true);
      escena.actualizarElemento(el);
      seleccionar(el.id);
      enfocar(el.x, el.z, Math.max(70, el.props.radio * 1.6));
      renderPanel();
      programarGuardado();
      aviso('Diseño de «' + el.nombre + '» aplicado en vivo');
    }
  }
});

async function abrirCreadorPueblos(el) {
  await guardarYa();
  if (!(el.props.cfg.exits || []).length && E.conectarCaminosPueblo(esc, el)) { escena.construirCaminos(); await guardarYa(); }
  const payload = { sessionId: 'esc:' + esc.id, townId: el.id, name: el.nombre, cfg: el.props.cfg, volver: volverAqui(), claveRetorno: RET_PUEBLO, salidasEditables: true };
  const url = 'creador-de-pueblos.html#mundo=' + encodeURIComponent(JSON.stringify(payload));
  if (estudioPueblos && estudioPueblosFrame) {
    if (estudioPueblosNombre) estudioPueblosNombre.textContent = '· ' + (el.nombre || 'Pueblo');
    estudioPueblosFrame.src = url;
    estudioPueblos.hidden = false;
  } else {
    location.href = url;
  }
}
async function abrirCreadorMazmorras(el) {
  await guardarYa();
  const d = Object.assign({ id: el.id, name: el.nombre }, el.props.dungeon || {});
  const payload = { sessionId: 'esc:' + esc.id, dungeonId: el.id, dungeon: d, volver: volverAqui(), claveRetorno: RET_MAZMORRA };
  location.href = baseRpg() + 'creador-de-mazmorras.html#mundo=' + encodeURIComponent(JSON.stringify(payload));
}
function leerRetornos() {
  const r = [];
  for (const k of [RET_PUEBLO, RET_MAZMORRA]) {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { v = null; }
    if (v && typeof v.sessionId === 'string' && v.sessionId.startsWith('esc:')) r.push({ k, v });
  }
  return r;
}
function aplicarRetornos() {
  for (const { k, v } of leerRetornos()) {
    if (v.sessionId !== 'esc:' + esc.id) continue;
    localStorage.removeItem(k);
    if (k === RET_PUEBLO) {
      const el = E.buscarElemento(esc, v.townId);
      if (el && v.cfg) {
        puntoDeshacer();
        el.props.cfg = Object.assign({}, el.props.cfg, v.cfg);
        el.props.radio = Math.max(el.props.radio || 0, E.radioPueblo(el.props.cfg.size));
        if (E.conectarCaminosPueblo(esc, el, { desdeSalidas: true })) escena.construirCaminos();
        escena.actualizarElemento(el); seleccionar(el.id); enfocar(el.x, el.z, el.props.radio * 2.2);
        aviso('Diseño de «' + el.nombre + '» actualizado');
      }
    } else {
      const el = E.buscarElemento(esc, v.dungeonId);
      if (el && v.dungeon) {
        puntoDeshacer();
        el.props.dungeon = v.dungeon;
        if (v.dungeon.nivel) el.props.nivel = v.dungeon.nivel;
        escena.actualizarElemento(el); seleccionar(el.id); enfocar(el.x, el.z, 50);
        aviso('Mazmorra «' + el.nombre + '» actualizada');
      }
    }
    programarGuardado();
  }
}

// ---------------------------------------------------------------------------
// Barra superior: nuevo, escenarios, exportar, importar, visor
// ---------------------------------------------------------------------------
$('inp-nombre').addEventListener('change', e => { esc.nombre = e.target.value.trim() || 'Escenario'; refrescarTodo(); programarGuardado(); });
$('btn-deshacer').addEventListener('click', hacerDeshacer);
$('btn-rehacer').addEventListener('click', hacerRehacer);
$('btn-foto').addEventListener('click', () => {
  const activar = !esTodoFotorrealista(escena.getFotorrealismo());
  escena.setModoFotorrealismo(activar);
  if (pestana === 'escenario') renderPanel();
  programarGuardado();
  aviso(activar ? 'Modo Fotorrealista (5/5 pilares activos)' : 'Modo Sin Realismo (0/5 pilares)');
});
$('btn-comparar').addEventListener('click', () => {
  const act = !overlaySplit.activo;
  overlaySplit.setActivo(act);
  aviso(act ? 'Comparador dividido activo: arrastra la barra vertical' : 'Comparador dividido desactivado');
});
$('btn-probar').addEventListener('click', () => alternarPrueba());
$('btn-visor').addEventListener('click', async () => { if (prueba.activo) prueba.detener(); await guardarYa(); location.href = 'visor.html?id=' + encodeURIComponent(esc.id); });

let plantillaElegida = 'mundo_prueba';
// Plantillas con tamaño y detalle fijos (el nivel de plataformas): se muestran y no se pueden cambiar
function fijarTamano(p) {
  const t = $('nv-tam'), r = $('nv-res');
  if (p && p.fijo) {
    if (![...t.options].some(o => o.value === String(p.fijo.tam))) t.append(h('option', { value: String(p.fijo.tam) }, p.fijo.tam + ' m'));
    t.value = String(p.fijo.tam); r.value = String(p.fijo.res);
  }
  t.disabled = r.disabled = !!(p && p.fijo);
  const plat = p && (p.id === 'plataformas' || p.id === 'mundo-plataformas');
  $('nv-plataformas').hidden = !plat; // bioma y dificultad del nivel de plataformas
  $('nv-mundo').hidden = !(p && p.id === 'mundo-plataformas'); // forma y peligros del mundo de plataformas
  $('nv-dificultad').options[0].textContent = p && p.id === 'mundo-plataformas' ? '0,5 (por defecto)' : 'La de siempre';
  t.title = r.title = p && p.fijo ? 'Esta plantilla necesita este tamaño y detalle para que sus saltos se puedan pasar' : '';
}
$('btn-nuevo').addEventListener('click', () => {
  const cont = $('plantillas'); cont.innerHTML = '';
  for (const p of Object.values(E.PLANTILLAS)) {
    cont.append(h('button', { type: 'button', class: p.id === plantillaElegida ? 'activa' : '', on: { click: () => { plantillaElegida = p.id; if (p.resMin) $('nv-res').value = String(p.resMin); fijarTamano(p); cont.querySelectorAll('button').forEach(b => b.classList.remove('activa')); cont.querySelector('[data-p="' + p.id + '"]').classList.add('activa'); } }, 'data-p': p.id },
      h('span', { class: 'ico' }, p.icono), h('b', null, p.nombre), h('span', null, p.desc)));
  }
  fijarTamano(E.PLANTILLAS[plantillaElegida]);
  $('dlg-nuevo').showModal();
});
$('nv-crear').addEventListener('click', async ev => {
  ev.preventDefault();
  await guardarYa();
  const tam = parseInt($('nv-tam').value, 10) || undefined, res = parseInt($('nv-res').value, 10), semilla = parseInt($('nv-semilla').value, 10) || undefined;
  const plat = plantillaElegida === 'plataformas' || plantillaElegida === 'mundo-plataformas';
  const extra = plat ? { bioma: $('nv-bioma').value, dificultad: $('nv-dificultad').value === '' ? null : +$('nv-dificultad').value } : {};
  if (plantillaElegida === 'mundo-plataformas') { if ($('nv-forma').value) extra.forma = $('nv-forma').value; if ($('nv-peligros').value === 'no') extra.peligros = []; }
  const nuevo = E.crear(Object.assign({ plantilla: plantillaElegida, nombre: $('nv-nombre').value.trim() || undefined, tam, res, semilla }, extra));
  $('dlg-nuevo').close();
  abrirEscenario(nuevo);
  await guardarYa();
  if (nuevo.juego && nuevo.juego.tipo === 'plataformas') aviso(nuevo.juego.jugable
    ? `Nivel comprobado: se puede pasar (${nuevo.juego.recorrido} m de recorrido, ${nuevo.juego.desnivel} m de desnivel)`
    : 'Ojo: este nivel no ha pasado la comprobación: ' + nuevo.juego.problemas.join(', '));
  else aviso('Escenario creado');
});

$('btn-sesiones').addEventListener('click', async () => {
  await guardarYa();
  const l = $('lista-sesiones'); l.innerHTML = '';
  const lista = await A.listar();
  if (!lista.length) l.append(h('div', { class: 'vacio' }, 'No hay escenarios guardados.'));
  for (const s of lista) {
    const f = new Date(s.actualizado);
    l.append(h('div', { class: 'item' + (s.id === esc.id ? ' sel' : '') },
      h('span', { class: 't' }, s.nombre, h('small', null, ((E.PLANTILLAS[s.plantilla] || {}).icono || '') + ' ' + (s.tam || '?') + ' m · ' + (s.elementos || 0) + ' elementos · ' + f.toLocaleString())),
      boton('Abrir', async () => { const d = await A.cargarEscenario(s.id); if (!d) return aviso('No se encontró'); abrirEscenario(E.deserializar(d).escenario); $('dlg-sesiones').close(); }, 'primario'),
      boton('⧉', async () => { const d = await A.cargarEscenario(s.id); const o = E.deserializar(d).escenario; o.id = 'esc-' + Date.now().toString(36); o.nombre += ' (copia)'; await A.guardarEscenario(E.serializar(o)); $('btn-sesiones').click(); }, '', 'Duplicar'),
      boton('✕', async () => {
        if (!confirm('¿Borrar «' + s.nombre + '»? No se puede deshacer.')) return;
        await A.borrarEscenario(s.id);
        if (s.id === esc.id) { const resto = (await A.listar())[0]; abrirEscenario(resto ? E.deserializar(await A.cargarEscenario(resto.id)).escenario : E.crear({ plantilla: 'vacio' })); }
        $('btn-sesiones').click();
      }, 'peligro', 'Borrar')));
  }
  if (!$('dlg-sesiones').open) $('dlg-sesiones').showModal();
});

$('btn-exportar').addEventListener('click', async () => {
  await guardarYa();
  const usados = [...new Set(esc.elementos.flatMap(e => [e.props && e.props.modelo].concat((e.props && e.props.enemigos || []).map(x => x.modelo))).filter(m => m && m.startsWith('local:')).map(m => m.slice(6)))];
  let modelos = null;
  if (usados.length && confirm('El escenario usa ' + usados.length + ' modelo(s) importado(s). ¿Incluirlos dentro del archivo? (Aceptar = archivo completo, más grande; Cancelar = solo referencias)')) {
    modelos = {};
    for (const id of usados) { const b = await A.cargarModelo(id); if (b) { modelos[id] = E.bytesABase64(new Uint8Array(b)); esc.glbs[id] = esc.glbs[id] || { nombre: id, tam: b.byteLength }; } }
  }
  const datos = E.serializar(esc, { modelos });
  const blob = new Blob([JSON.stringify(datos)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (esc.nombre || 'escenario').replace(/[^\w\-áéíóúñü ]+/gi, '').trim().replace(/\s+/g, '-').toLowerCase() + '.escenario.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('btn-importar').addEventListener('click', () => $('fichero-escenario').click());
$('ses-importar').addEventListener('click', () => { $('dlg-sesiones').close(); $('fichero-escenario').click(); });
$('ses-exportar').addEventListener('click', () => { $('dlg-sesiones').close(); $('btn-exportar').click(); });
$('fichero-escenario').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const { escenario, modelos } = E.deserializar(await f.text());
    for (const [id, b64] of Object.entries(modelos)) await A.guardarModelo(id, (escenario.glbs[id] || {}).nombre || id, E.base64ABytes(b64).buffer);
    const existe = (await A.listar()).some(s => s.id === escenario.id);
    if (existe && !confirm('Ya tienes un escenario con este identificador. ¿Sustituirlo? (Cancelar = importar como copia)')) escenario.id = 'esc-' + Date.now().toString(36);
    await guardarYa();
    abrirEscenario(escenario);
    await guardarYa();
    aviso('Importado «' + escenario.nombre + '»');
  } catch (err) { console.error(err); alert('No se pudo importar: ' + err.message); }
});

// Panel plegable en el móvil
function abrirPanelMovil() { $('panel').classList.remove('plegado'); document.body.classList.add('panel-abierto'); }
$('panel-asa').addEventListener('click', () => { const p = $('panel'); p.classList.toggle('plegado'); document.body.classList.toggle('panel-abierto', !p.classList.contains('plegado')); });
if (matchMedia('(max-width: 760px)').matches) { $('panel').classList.add('plegado'); }

// ---------------------------------------------------------------------------
// Teclado
// ---------------------------------------------------------------------------
window.addEventListener('keydown', e => {
  if (prueba.activo) return;
  if (e.target.matches('input, textarea, select') || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? hacerRehacer() : hacerDeshacer(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); hacerRehacer(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); duplicarSel(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); guardarYa(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const hs = ['ver', 'esculpir', 'pintar', 'caminos', 'colocar', 'borrar'];
  if (k >= '1' && k <= '6') return usarHerramienta(hs[+k - 1]);
  if (k === 'escape') {
    if (borrarEnPueblo) { salirBorradoPueblo(true); renderPanel(); aviso('Modo borrado individual desactivado'); return; }
    if (caminoActivo) { caminoActivo = null; dibujarAsas(); renderPanel(); } else seleccionar(null);
    return;
  }
  if (k === 'delete' || k === 'backspace') { if (sel) { puntoDeshacer(); borrar(sel); } return; }
  if (k === 'f') { const el = sel && E.buscarElemento(esc, sel); if (el) enfocar(el.x, el.z, Math.max(40, E.radioElemento(el) * 3)); return; }
  if (k === 'enter' && caminoActivo) { caminoActivo = null; dibujarAsas(); renderPanel(); return; }
  const m = { g: 'translate', r: 'rotate', s: 'scale' }[k];
  if (m && herramienta === 'ver') { modoTransform = m; const el = sel && E.buscarElemento(esc, sel); if (el) ajustarTransform(E.TIPOS[el.tipo] || {}); }
});
window.addEventListener('beforeunload', () => { if (esc) { clearTimeout(guardarT); A.guardarEscenario(E.serializar(esc)); } });

// ---------------------------------------------------------------------------
// Arranque: ?id=… → escenario guardado; si no, el último abierto; si no, uno de ejemplo
// ---------------------------------------------------------------------------
(async function arrancar() {
  redimensionar();
  usarHerramienta('ver');
  const urlId = new URLSearchParams(location.search).get('id');
  const ret = leerRetornos()[0];
  let id = urlId;
  if (ret) id = ret.v.sessionId.slice(4);

  // Al estrenar el Mundo de Prueba (Todo en Uno) con praderas floridas y elementos Plan 1+2+3, abre el escenario de exhibición una vez (sin borrar los escenarios previos del usuario)
  const claveDemo = 'escenarios.demo.mundoPrueba1';
  if (!id && !ret && !localStorage.getItem(claveDemo)) {
    localStorage.setItem(claveDemo, '1');
    abrirEscenario(E.crear({ plantilla: 'mundo_prueba', semilla: 77, nombre: 'Mundo de Prueba (Todo en Uno)' }));
    await guardarYa();
    aviso('Mundo de Prueba (Todo en Uno) listo: pulsa 🎮 Probar y usa [E] en portales, cofres, puertas, fuente y monolitos.');
    return;
  }

  if (!id) id = localStorage.getItem(CLAVE_ACTUAL);
  let datos = null;
  try { if (id) datos = await A.cargarEscenario(id); } catch (e) { console.error(e); }
  if (!datos) { const l = await A.listar().catch(() => []); if (l[0]) datos = await A.cargarEscenario(l[0].id); }
  if (datos) {
    try { abrirEscenario(E.deserializar(datos).escenario); } catch (e) { console.error(e); datos = null; }
  }
  if (!datos) {
    abrirEscenario(E.crear({ plantilla: 'mundo_prueba', semilla: 77, nombre: 'Mundo de Prueba (Todo en Uno)' }));
    await guardarYa();
    aviso('Mundo de Prueba (Todo en Uno) creado. ✨ Nuevo para empezar otro.');
  }
  aplicarRetornos();
})();

// Acceso público de API y depuración desde la consola / integraciones
window.__editor = { get esc() { return esc; }, escena, camara, orbita, prueba, get sdk() { return escena.sdk; }, THREE, abrir: abrirEscenario, guardar: guardarYa, enfocar, seleccionar, usarHerramienta, alternarPrueba };
crearMundoAPI({
  modo: 'editor', E, A,
  getEsc: () => esc,
  getEscena: () => escena,
  camara, orbita, prueba,
  abrir: abrirEscenario, guardar: guardarYa, enfocar, seleccionar, alternarPrueba
});

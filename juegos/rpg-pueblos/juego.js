// Demo de RPG sobre un escenario de Mundos: recorre los pueblos, limpia las zonas de combate y derrota al jefe.
// El mundo (terreno, agua, pueblos, zonas, cripta) sale de mundo.escenario.json; el dibujo lo hace Escena3D.
import * as THREE from 'three';
import { Escena3D } from '../../js/escena-3d.js';

const E = window.Escenario;
const DEG = Math.PI / 180;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const necesarioXp = n => 40 + n * 35;

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('lienzo').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camara = new THREE.PerspectiveCamera(60, 1, 0.5, 8000);
function ajustarVista() {
  renderer.setSize(innerWidth, innerHeight);
  camara.aspect = innerWidth / innerHeight;
  camara.updateProjectionMatrix();
}
addEventListener('resize', ajustarVista);
ajustarVista();

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------
const jugador = {
  x: 0, z: 0, y: 0, rot: 0, g: null, swing: 0, cd: 0, muerto: false,
  hp: 100, hpMax: 100, xp: 0, nivel: 1, oro: 0, golpeUltimo: -99
};
const teclas = new Set();
const flotantes = [];
const pendientes = [];           // { zona, en }: enemigos que vuelven a aparecer
const visitados = new Set();     // ids de pueblos visitados
const zonasVistas = new Set();   // ids de zonas ya anunciadas
let enemigos = [];
let esc, escena, inicio, mazmorra = null;
let pueblos = [], zonas = [];
let jefeVivo = true, victoria = false, lugarActual = '';
let camYaw = 0, camPitch = 0.4, camDist = 12, camIniciada = false;
let tiempo = 0, hudT = 0;
let arrastre = null;
const _v = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Carga del mundo
// ---------------------------------------------------------------------------
async function arrancar() {
  const datos = E.deserializar(JSON.parse(await (await fetch('mundo.escenario.json')).text()));
  esc = datos.escenario;
  escena = new Escena3D({
    scene, renderer, editor: false, calidad: 'media', controles: null, detalleTerreno: 'adaptativo',
    etiquetas: false, mostrarAreas: false, pradera: true, texturasSuelo: true, pueblosReales: true,
    alAviso: m => console.warn('[escena]', m),
    cargarModeloLocal: () => Promise.reject(new Error('sin modelos locales'))
  });
  escena.construir(esc);
  escena.setMostrarAreas(false);
  $('titulo').textContent = esc.nombre;

  pueblos = esc.elementos.filter(e => e.tipo === 'pueblo');
  zonas = esc.elementos.filter(e => e.tipo === 'zona');
  mazmorra = esc.elementos.find(e => e.tipo === 'mazmorra') || null;
  inicio = esc.elementos.find(e => e.tipo === 'inicio') || { x: 0, z: 0, rotY: 0 };

  jugador.x = inicio.x; jugador.z = inicio.z; jugador.rot = (inicio.rotY || 0) * DEG;
  jugador.g = crearJugador();
  for (const z of zonas) poblarZona(z);

  $('carga').hidden = true;
  msg(`Bienvenido a ${esc.nombre}. Visita los pueblos y derrota al jefe de la zona 3.`);
  ultimo = performance.now();
  requestAnimationFrame(bucle);
}

function crearJugador() {
  const g = new THREE.Group();
  const tela = new THREE.MeshStandardMaterial({ color: '#2e86de', roughness: 0.7 });
  const piel = new THREE.MeshStandardMaterial({ color: '#f5cba7', roughness: 0.8 });
  const acero = new THREE.MeshStandardMaterial({ color: '#d5dbdb', metalness: 0.6, roughness: 0.3 });
  const cuerpo = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1.2, 12), tela);
  cuerpo.position.y = 0.9;
  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), piel);
  cabeza.position.y = 1.9;
  const nariz = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 8), tela); // la punta mira a +z
  nariz.rotation.x = Math.PI / 2; nariz.position.set(0, 1.25, 0.55);
  const espada = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.1), acero);
  espada.position.set(0.5, 1.0, 0.55);
  for (const m of [cuerpo, cabeza, nariz, espada]) m.castShadow = true;
  g.add(cuerpo, cabeza, nariz, espada);
  g.userData.espada = espada;
  scene.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Terreno y agua (consultas sobre el escenario)
// ---------------------------------------------------------------------------
function hayAgua(x, z) {
  const n = E.aguaEn(esc, x, z);
  return Number.isFinite(n) && n > E.alturaEn(esc, x, z) - 0.3;
}

function libre(x, z) {
  if (pueblos.some(p => dist(x, z, p.x, p.z) < p.props.radio + 10)) return false;
  return !hayAgua(x, z);
}

function puntoEn(cx, cz, r) {
  for (let i = 0; i < 40; i++) {
    const a = rand(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (libre(x, z)) return { x, z };
  }
  return { x: cx, z: cz };
}

// Mueve un personaje hacia (tx, tz) hasta `paso` metros, sin entrar en el agua
function mover(p, tx, tz, paso) {
  const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  if (d < 1e-3) return;
  p.rot = Math.atan2(dx, dz);
  const k = Math.min(d, paso) / d;
  const nx = p.x + dx * k, nz = p.z + dz * k;
  if (!hayAgua(nx, nz)) { p.x = nx; p.z = nz; }
}

// ---------------------------------------------------------------------------
// Enemigos
// ---------------------------------------------------------------------------
function nivelAleatorio(z) {
  return Math.round(rand(z.props.nivelMin, z.props.nivelMax));
}

function poblarZona(z) {
  if (z.props.subtipo === 'segura') return;
  if (z.props.subtipo === 'jefe') {
    for (let i = 0; i < 2; i++) crearEnemigo(z, z.props.nivelMin, false);
    crearEnemigo(z, z.props.nivelMax, true);
    return;
  }
  const n = clamp(Math.round(3 + z.props.radio / 25), 3, 6);
  for (let i = 0; i < n; i++) crearEnemigo(z, nivelAleatorio(z), false);
}

function crearEnemigo(z, nivel, jefe) {
  const casa = puntoEn(z.x, z.z, z.props.radio * 0.8);
  const s = jefe ? 2.4 : 1;
  const mat = new THREE.MeshStandardMaterial({ color: jefe ? '#4a235a' : z.props.subtipo === 'elite' ? '#7d3c98' : '#b03a2e', roughness: 0.6 });
  const g = new THREE.Group();
  const cuerpo = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75 * s), mat);
  cuerpo.position.y = 0.9 * s; cuerpo.castShadow = true;
  const ojos = new THREE.MeshBasicMaterial({ color: '#ffd54a' });
  for (const sx of [-0.25, 0.25]) {
    const o = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 8, 6), ojos);
    o.position.set(sx * s, 1.0 * s, 0.62 * s);
    g.add(o);
  }
  g.add(cuerpo);
  scene.add(g);
  const hpMax = Math.round((26 + nivel * 14) * (jefe ? 2.5 : 1));
  const e = {
    g, mat, s, x: casa.x, z: casa.z, home: casa, zona: z, nivel, jefe,
    hp: hpMax, hpMax, muerto: false, persigue: false,
    cd: rand(0.5, 1.5), tVagar: rand(1, 4), meta: null, flash: 0, rot: 0
  };
  enemigos.push(e);
  colocar(e);
  return e;
}

function colocar(e) {
  e.g.position.set(e.x, E.alturaEn(esc, e.x, e.z), e.z);
  e.g.rotation.y = e.rot;
  e.mat.emissive.setRGB(e.flash > 0 ? 0.5 : 0, 0.05 * (e.flash > 0 ? 1 : 0), 0);
}

function herir(e, dano) {
  e.hp -= dano;
  e.flash = 0.15;
  e.persigue = true;
  flotante(e.x, E.alturaEn(esc, e.x, e.z) + 2.2 * e.s, e.z, String(dano), 'dano-jug');
  if (e.hp <= 0) matar(e);
}

function matar(e) {
  e.muerto = true;
  scene.remove(e.g);
  e.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  const xp = e.jefe ? 150 : 8 + e.nivel * 5;
  const oro = e.jefe ? 60 : 2 + e.nivel * 2;
  jugador.oro += oro;
  ganarXp(xp);
  if (e.jefe) {
    jefeVivo = false; victoria = true;
    msg(`⚔ ¡El jefe de ${e.zona.nombre} cae! +${xp} XP, +${oro} oro`);
    msg('🏆 ¡Victoria! Las tierras de Valdris vuelven a estar en paz. La cripta se puede abrir (E).');
  } else {
    msg(`Derrotas a un enemigo de nivel ${e.nivel}. +${xp} XP`);
    pendientes.push({ zona: e.zona, en: tiempo + 35 });
  }
}

function atacar() {
  if (jugador.muerto || jugador.cd > 0) return;
  jugador.cd = 0.45;
  jugador.swing = 0.25;
  const fx = Math.sin(jugador.rot), fz = Math.cos(jugador.rot);
  for (const e of enemigos) {
    if (e.muerto) continue;
    const dx = e.x - jugador.x, dz = e.z - jugador.z, d = Math.hypot(dx, dz);
    if (d < 1e-3 || d > 2.8 + (e.jefe ? 1.6 : 0.6)) continue;
    if ((dx * fx + dz * fz) / d < 0.3) continue;   // dentro del arco de la espada
    herir(e, Math.round((9 + 2 * (jugador.nivel - 1)) * rand(0.85, 1.2)));
  }
}

function ia(e, dt) {
  e.cd -= dt;
  e.flash = Math.max(0, e.flash - dt);
  const dJ = dist(e.x, e.z, jugador.x, jugador.z);
  const lejosDeCasa = dist(e.x, e.z, e.home.x, e.home.z) > (e.jefe ? 55 : 32);
  if (jugador.muerto || lejosDeCasa) e.persigue = false;
  else if (dJ < (e.jefe ? 26 : 14)) e.persigue = true;

  if (e.persigue) {
    if (dJ > 1.7) mover(e, jugador.x, jugador.z, (e.jefe ? 3.4 : 2.6) * dt);
    else {
      e.rot = Math.atan2(jugador.x - e.x, jugador.z - e.z);
      if (e.cd <= 0) {
        e.cd = e.jefe ? 2.2 : 1.9;
        recibirGolpe(Math.round((3 + e.nivel * 2.2) * rand(0.8, 1.2)));
      }
    }
  } else if (!e.jefe) {               // los normales deambulan cerca de su sitio; el jefe espera
    e.tVagar -= dt;
    if (e.tVagar <= 0) {
      const p = puntoEn(e.home.x, e.home.z, 6);
      e.meta = p; e.tVagar = rand(3, 6);
    }
    if (e.meta) mover(e, e.meta.x, e.meta.z, 1.1 * dt);
  }
  colocar(e);
}

// ---------------------------------------------------------------------------
// Jugador: daño, nivel, muerte
// ---------------------------------------------------------------------------
function recibirGolpe(dano) {
  if (jugador.muerto) return;
  jugador.hp -= dano;
  jugador.golpeUltimo = tiempo;
  flotante(jugador.x, jugador.y + 2.4, jugador.z, '-' + dano, 'recibido');
  if (jugador.hp <= 0) morirJugador();
}

function morirJugador() {
  jugador.muerto = true;
  jugador.hp = 0;
  jugador.oro = Math.floor(jugador.oro * 0.9);
  msg('☠ Has caído. Despiertas en el punto de inicio (−10 % de oro).');
  setTimeout(() => {
    jugador.x = inicio.x; jugador.z = inicio.z; jugador.rot = (inicio.rotY || 0) * DEG;
    jugador.hp = jugador.hpMax; jugador.muerto = false;
  }, 2500);
}

function ganarXp(n) {
  jugador.xp += n;
  while (jugador.xp >= necesarioXp(jugador.nivel)) {
    jugador.xp -= necesarioXp(jugador.nivel);
    jugador.nivel++;
    jugador.hpMax += 12;
    jugador.hp = jugador.hpMax;
    msg(`⬆ ¡Nivel ${jugador.nivel}! Vida completa.`);
  }
}

function moverJugador(dt) {
  const adelante = (teclas.has('KeyW') || teclas.has('ArrowUp') ? 1 : 0) - (teclas.has('KeyS') || teclas.has('ArrowDown') ? 1 : 0);
  const lado = (teclas.has('KeyD') || teclas.has('ArrowRight') ? 1 : 0) - (teclas.has('KeyA') || teclas.has('ArrowLeft') ? 1 : 0);
  // Ejes según la cámara: «adelante» es hacia donde mira la cámara
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
  const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  let vx = fx * adelante + rx * lado, vz = fz * adelante + rz * lado;
  const largo = Math.hypot(vx, vz);
  if (largo < 1e-4) return;
  vx /= largo; vz /= largo;
  const corre = teclas.has('ShiftLeft') || teclas.has('ShiftRight');
  const paso = (corre ? 11 : 6.5) * dt;
  const lim = esc.terreno.tam / 2 - 6;
  const nx = clamp(jugador.x + vx * paso, -lim, lim), nz = clamp(jugador.z + vz * paso, -lim, lim);
  if (!hayAgua(nx, nz)) { jugador.x = nx; jugador.z = nz; }
  jugador.rot = Math.atan2(vx, vz);
}

// ---------------------------------------------------------------------------
// Lugares e interacción
// ---------------------------------------------------------------------------
function comprobarLugar() {
  let lugar = 'Campo abierto';
  const enPueblo = pueblos.find(p => dist(jugador.x, jugador.z, p.x, p.z) < p.props.radio);
  if (enPueblo) {
    lugar = '🏘 ' + enPueblo.nombre;
    if (!visitados.has(enPueblo.id)) {
      visitados.add(enPueblo.id);
      ganarXp(40);
      msg(`Llegas a ${enPueblo.nombre}. +40 XP. Pulsa E para descansar en la posada.`);
    }
  } else {
    const enZona = zonas.find(z => dist(jugador.x, jugador.z, z.x, z.z) < z.props.radio);
    if (enZona) {
      lugar = `⚔ ${enZona.nombre} · nivel ${enZona.props.nivelMin}–${enZona.props.nivelMax}`;
      if (!zonasVistas.has(enZona.id)) {
        zonasVistas.add(enZona.id);
        if (jugador.nivel < enZona.props.nivelMin) msg(`⚠ Zona para nivel ${enZona.props.nivelMin} o más. Ten cuidado.`);
      }
    }
  }
  if (lugar !== lugarActual) {
    lugarActual = lugar;
    $('lugar').textContent = lugar;
  }
}

function interactuar() {
  if (jugador.muerto) return;
  const enPueblo = pueblos.find(p => dist(jugador.x, jugador.z, p.x, p.z) < p.props.radio);
  if (enPueblo) {
    jugador.hp = jugador.hpMax;
    msg(`🛏 Descansas en la posada de ${enPueblo.nombre}. Vida completa.`);
    return;
  }
  if (mazmorra && dist(jugador.x, jugador.z, mazmorra.x, mazmorra.z) < 9) {
    if (victoria) msg('🕳 La cripta se abre… pero su interior aún no está hecho (esto es una demo).');
    else msg('🔒 La cripta está sellada. Derrota antes al jefe de la zona 3.');
  }
}

// ---------------------------------------------------------------------------
// Cámara, textos flotantes y HUD
// ---------------------------------------------------------------------------
function actualizarCamara(dt) {
  const cp = Math.cos(camPitch);
  const objetivo = new THREE.Vector3(jugador.x, jugador.y + 1.8, jugador.z);
  const deseada = new THREE.Vector3(
    objetivo.x + Math.sin(camYaw) * cp * camDist,
    objetivo.y + Math.sin(camPitch) * camDist,
    objetivo.z + Math.cos(camYaw) * cp * camDist
  );
  const minimo = E.alturaEn(esc, deseada.x, deseada.z) + 1.5;
  if (deseada.y < minimo) deseada.y = minimo;
  if (!camIniciada) { camara.position.copy(deseada); camIniciada = true; }
  else camara.position.lerp(deseada, 1 - Math.exp(-dt * 12));
  camara.lookAt(objetivo);
}

function flotante(x, y, z, texto, clase) {
  const el = document.createElement('div');
  el.className = 'flot ' + clase;
  el.textContent = texto;
  $('flotantes').appendChild(el);
  flotantes.push({ el, x, y, z, t: 0 });
}

function actualizarFlotantes(dt) {
  for (let i = flotantes.length - 1; i >= 0; i--) {
    const f = flotantes[i];
    f.t += dt; f.y += dt * 1.2;
    if (f.t > 0.9) { f.el.remove(); flotantes.splice(i, 1); continue; }
    _v.set(f.x, f.y, f.z).project(camara);
    f.el.style.display = _v.z > 1 ? 'none' : '';
    f.el.style.transform = `translate(${(_v.x * 0.5 + 0.5) * innerWidth}px, ${(-_v.y * 0.5 + 0.5) * innerHeight}px)`;
    f.el.style.opacity = String(1 - f.t / 0.9);
  }
}

function msg(texto) {
  const log = $('log');
  const d = document.createElement('div');
  d.textContent = texto;
  log.prepend(d);
  while (log.children.length > 5) log.lastElementChild.remove();
  setTimeout(() => d.classList.add('vieja'), 6000);
}

function actualizarHUD() {
  $('nivel').textContent = jugador.nivel;
  $('oro').textContent = jugador.oro;
  $('barra-hp').style.width = (100 * jugador.hp / jugador.hpMax) + '%';
  $('txt-hp').textContent = `${Math.ceil(jugador.hp)} / ${jugador.hpMax}`;
  $('barra-xp').style.width = (100 * jugador.xp / necesarioXp(jugador.nivel)) + '%';
  $('objetivos').innerHTML = `Pueblos visitados: ${visitados.size}/${pueblos.length}<br>` +
    `Jefe: ${jefeVivo ? 'sin derrotar' : 'derrotado ✔'}`;
}

// ---------------------------------------------------------------------------
// Bucle
// ---------------------------------------------------------------------------
function actualizar(dt) {
  tiempo += dt;
  if (!jugador.muerto) moverJugador(dt);
  jugador.y = E.alturaEn(esc, jugador.x, jugador.z);
  jugador.g.position.set(jugador.x, jugador.y, jugador.z);
  jugador.g.rotation.y = jugador.rot;
  jugador.cd = Math.max(0, jugador.cd - dt);
  jugador.swing = Math.max(0, jugador.swing - dt);
  jugador.g.userData.espada.rotation.x = jugador.swing > 0 ? -Math.sin(jugador.swing / 0.25 * Math.PI) * 1.3 : 0;
  if (!jugador.muerto && tiempo - jugador.golpeUltimo > 5 && jugador.hp < jugador.hpMax) {
    jugador.hp = Math.min(jugador.hpMax, jugador.hp + 3 * dt);
  }

  for (const e of enemigos) if (!e.muerto) ia(e, dt);
  if (enemigos.some(e => e.muerto)) enemigos = enemigos.filter(e => !e.muerto);

  for (let i = pendientes.length - 1; i >= 0; i--) {
    if (tiempo >= pendientes[i].en) {
      const p = pendientes.splice(i, 1)[0];
      crearEnemigo(p.zona, nivelAleatorio(p.zona), false);
    }
  }

  comprobarLugar();
  actualizarCamara(dt);
  actualizarFlotantes(dt);
  hudT -= dt;
  if (hudT <= 0) { hudT = 0.1; actualizarHUD(); }
}

let ultimo = 0;
function bucle(t) {
  const dt = Math.min(0.05, (t - ultimo) / 1000);
  ultimo = t;
  if (esc) {
    actualizar(dt);
    escena.actualizar(dt, camara);
    escena.render(camara);
  }
  requestAnimationFrame(bucle);
}

// ---------------------------------------------------------------------------
// Controles
// ---------------------------------------------------------------------------
const TECLAS_BLOQUEADAS = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => {
  if (TECLAS_BLOQUEADAS.includes(e.code)) e.preventDefault();
  teclas.add(e.code);
  if (e.code === 'Space' && !e.repeat) atacar();
  if (e.code === 'KeyE' && !e.repeat) interactuar();
});
addEventListener('keyup', e => teclas.delete(e.code));
addEventListener('blur', () => teclas.clear());

renderer.domElement.addEventListener('pointerdown', e => { arrastre = { x: e.clientX, y: e.clientY, mov: 0 }; });
addEventListener('pointermove', e => {
  if (!arrastre) return;
  const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
  arrastre.x = e.clientX; arrastre.y = e.clientY;
  arrastre.mov += Math.abs(dx) + Math.abs(dy);
  if (arrastre.mov > 4) {
    camYaw -= dx * 0.006;
    camPitch = clamp(camPitch + dy * 0.004, 0.08, 1.25);
  }
});
addEventListener('pointerup', () => {
  if (arrastre && arrastre.mov <= 4) atacar();   // un clic sin arrastrar ataca
  arrastre = null;
});
renderer.domElement.addEventListener('wheel', e => {
  camDist = clamp(camDist + e.deltaY * 0.01, 4, 30);
  e.preventDefault();
}, { passive: false });

// Acceso de depuración a la partida (consola o pruebas automatizadas)
window.juego = {
  jugador, atacar, interactuar,
  get enemigos() { return enemigos; }, get zonas() { return zonas; }, get pueblos() { return pueblos; }
};

arrancar().catch(err => {
  console.error(err);
  $('carga').textContent = 'No se pudo cargar el mundo: ' + err.message;
});

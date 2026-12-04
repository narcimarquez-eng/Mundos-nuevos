// Valle de Montemayor: el juego.
//
// Una aventura de explorar sin pelea: se anda, se trepa, se plancha con la cometa y
// se hacen tres recados. El escenario es la plantilla diseñada `aventura`
// (js/aventura-disenada.js); aquí va solo lo que lo convierte en juego: el jugador,
// la cámara, el planeo, los coleccionables, las conversaciones y la partida guardada.
//
// La física del personaje es la misma receta del modo Prueba del visor
// (js/modo-prueba.js): gravedad 21 m/s², salto 8,4 m/s, margen de coyote y de salto
// adelantado, y `MundoSDK.resolverCapsula` para el suelo y los choques.

import * as THREE from 'three';
import { Escena3D } from './escena-3d.js';
import { cargarGeneradorPueblos } from './pueblos3d.js';

const E = window.Escenario;
const DEG = Math.PI / 180;
const $ = (id) => document.getElementById(id);

// Constantes del juego, juntas para poder tocarlas sin bucear
const GRAVEDAD = 21;
const SALTO = 8.4;
const VEL_ANDAR = 5.6;
const VEL_CORRER = 10.2;
const COYOTE = 0.14;
const BUFFER_SALTO = 0.16;
const PLANEO_CAIDA = 2.2;        // m/s de bajada con la cometa abierta
const PLANEO_VEL = 11.0;         // m/s hacia delante planeando → unos 5:1 de planeo
const PLANEO_DESDE = -1.2;       // solo se abre cuando ya se está cayendo
const AGUA_AHOGA = 1.7;          // más hondo que esto y te saca a la orilla
const ALCANCE_HABLAR = 3.2;
const ALCANCE_COGER = 2.4;
const GUARDADO = 'montemayor.partida';

// ---------------------------------------------------------------------------
// 1. El jugador: un zagal de pueblo, por piezas, con el pivote en los pies
// ---------------------------------------------------------------------------

function crearJugador() {
  const g = new THREE.Group();
  g.name = 'jugador';

  const mCamisa = new THREE.MeshStandardMaterial({ color: '#e4dfd0', roughness: 0.86 });
  const mChaleco = new THREE.MeshStandardMaterial({ color: '#2f6b5e', roughness: 0.82 });
  const mPantalon = new THREE.MeshStandardMaterial({ color: '#5a4a32', roughness: 0.9 });
  const mPiel = new THREE.MeshStandardMaterial({ color: '#d8a781', roughness: 0.72 });
  const mPelo = new THREE.MeshStandardMaterial({ color: '#2a1b10', roughness: 0.9 });
  const mBota = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.7 });

  const cuerpo = new THREE.Group();
  g.add(cuerpo);

  const pierna = (sx) => {
    const p = new THREE.Group();
    p.position.set(sx * 0.11, 0.72, 0);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.07, 0.60, 10), mPantalon);
    m.position.y = -0.30; m.castShadow = true;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.24), mBota);
    b.position.set(0, -0.65, 0.03); b.castShadow = true;
    p.add(m, b);
    return p;
  };
  const piernaIzq = pierna(-1), piernaDer = pierna(1);
  cuerpo.add(piernaIzq, piernaDer);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.30, 6, 14), mCamisa);
  torso.position.y = 1.03; torso.castShadow = true; torso.scale.z = 0.78;
  const chaleco = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.185, 0.34, 14, 1, true), mChaleco);
  chaleco.position.y = 1.06; chaleco.scale.z = 0.80; chaleco.castShadow = true;
  cuerpo.add(torso, chaleco);

  const brazo = (sx) => {
    const b = new THREE.Group();
    b.position.set(sx * 0.235, 1.22, 0);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 0.46, 8), mCamisa);
    m.position.y = -0.23; m.castShadow = true;
    const mano = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 7), mPiel);
    mano.position.y = -0.48;
    b.add(m, mano);
    return b;
  };
  const brazoIzq = brazo(-1), brazoDer = brazo(1);
  cuerpo.add(brazoIzq, brazoDer);

  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), mPiel);
  cabeza.position.y = 1.45; cabeza.scale.set(1, 1.08, 1.02); cabeza.castShadow = true;
  const pelo = new THREE.Mesh(new THREE.SphereGeometry(0.162, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), mPelo);
  pelo.position.y = 1.46;
  cuerpo.add(cabeza, pelo);

  // La cometa a la espalda: aparece cuando Rosario la presta y se abre al planear
  const cometa = new THREE.Group();
  const matPano = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.85, side: THREE.DoubleSide });
  const matCana = new THREE.MeshStandardMaterial({ color: '#6a4420', roughness: 0.8 });
  const pano = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), matPano);
  pano.castShadow = true;
  const canaL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 6), matCana);
  canaL.rotation.z = Math.PI / 2;
  const canaT = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.1, 6), matCana);
  cometa.add(pano, canaL, canaT);
  cometa.visible = false;
  g.add(cometa);

  g.userData.partes = { cuerpo, piernaIzq, piernaDer, brazoIzq, brazoDer, cometa };
  return g;
}

// ---------------------------------------------------------------------------
// 2. La partida: qué se lleva hecho
// ---------------------------------------------------------------------------

function partidaNueva() {
  return {
    caracolas: 0,
    gemas: [],                 // ids de las gemas cogidas
    campana: false,
    planeador: false,
    recados: { caracolas: 'sin_empezar', cometa: 'sin_empezar', campana: 'sin_empezar' },
    cogidos: [],               // ids de elementos ya recogidos
    final: false
  };
}

function cargarPartida() {
  try {
    const p = JSON.parse(localStorage.getItem(GUARDADO) || 'null');
    if (p && p.recados) return Object.assign(partidaNueva(), p);
  } catch (e) { /* partida corrupta: se empieza de cero */ }
  return partidaNueva();
}

// ---------------------------------------------------------------------------
// 3. El juego
// ---------------------------------------------------------------------------

export class JuegoAventura {
  constructor(opts) {
    this.lienzo = opts.lienzo;
    this.partida = cargarPartida();

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.lienzo.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camara = new THREE.PerspectiveCamera(62, 1, 0.3, 30000);

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.camYaw = 0; this.camPitch = 0.26;
    this.enSuelo = true; this.coyote = 0; this.saltoBuf = 0;
    this.planeando = false;
    this.fasePaso = 0;
    this.ultimoSeco = new THREE.Vector3();
    this.cerca = null;            // el npc o el objeto que se tiene al lado
    this.dialogo = null;          // {texto, titulo} mientras hay conversación abierta

    this.teclas = new Set();
    this._arrastre = null;
    this._tAviso = 0;

    this.jugador = crearJugador();
    this.scene.add(this.jugador);

    this._enlazarEntrada();
    new ResizeObserver(() => this._redimensionar()).observe(this.lienzo);
  }

  // -------------------------------------------------------------------------
  // Arranque
  // -------------------------------------------------------------------------
  async iniciar() {
    // El generador de pueblos son siete scripts y tarda lo suyo. Si se deja que lo cargue
    // la escena cuando le apetezca, los primeros treinta segundos de partida se juegan
    // sobre la maqueta de cartón que el motor pone mientras tanto: cajas blancas y calles
    // sin textura. Así que se pide antes de empezar y se espera.
    this._cargando('Levantando Montemayor…');
    await cargarGeneradorPueblos().catch((e) => console.warn('Sin generador de pueblos:', e.message));

    this.esc = E.crear({ plantilla: 'aventura' });
    this.escena = new Escena3D({
      scene: this.scene,
      renderer: this.renderer,
      editor: false,
      calidad: 'alta',
      etiquetas: false,
      mostrarAreas: false,
      // Todo lo bueno que ya trae el motor, dicho a las claras y no por omisión:
      pueblosReales: true,      // casas, calles y murallas del generador de pueblos
      texturasSuelo: true,      // terreno y caminos con sus texturas, no colores planos
      pradera: true,            // hierba, trigo y flores
      arbolesRealistas: true,   // árboles con modelo 3D
      luzCielo: true,
      alAviso: (t) => console.warn(t),
      alCargar: (n) => { if (n) this._cargando('Cargando ' + n + ' modelo' + (n === 1 ? '' : 's') + '…'); else this._cargando(''); }
    });
    this.escena.construir(this.esc);
    this.escena.reconstruirSDK();
    this.sdk = this.escena.sdk;

    this._indexarElementos();
    this._quitarYaCogidos();
    this._colocarEnSalida();
    this._ocultarAyudasDelEditor();
    this._pintarHUD();

    // Dar una vuelta al bucle de la escena con la cámara ya en su sitio: así el pueblo
    // se construye antes del primer fotograma que ve el jugador.
    this.escena.actualizar(0.5, this.camara);
    this._cargando('');

    this._tPrev = performance.now();
    requestAnimationFrame((t) => this._bucle(t));
    this._decir('Valle de Montemayor', 'Busca a Curro en la plaza. WASD para andar, ratón para mirar, E para hablar.');
  }

  _indexarElementos() {
    const el = this.esc.elementos;
    this.npcs = el.filter((e) => e.tipo === 'npc');
    this.recogibles = el.filter((e) => e.props && (e.props.papel === 'caracola' || e.props.papel === 'campana'));
    this.gemas = el.filter((e) => e.tipo === 'gema');
    this.cometaEl = el.find((e) => e.tipo === 'potenciador' && e.props && e.props.tipo === 'planeador') || null;
    this.tirolina = el.find((e) => e.tipo === 'tirolina') || null;
  }

  _quitarYaCogidos() {
    for (const id of this.partida.cogidos) {
      const el = this.esc.elementos.find((e) => e.id === id);
      if (el) this.escena.quitarElemento(id);
    }
    if (this.partida.planeador) this.jugador.userData.partes.cometa.visible = false;
  }

  _colocarEnSalida() {
    const ini = this.esc.elementos.find((e) => e.tipo === 'inicio');
    const x = ini ? ini.x : 0, z = ini ? ini.z : 0;
    const info = this.sdk.alturaSueloBajo(x, E.alturaEn(this.esc, x, z) + 3, z, 0.45, 2);
    this.pos.set(x, info.altura + 0.05, z);
    this.ultimoSeco.copy(this.pos);
    this.yaw = this.camYaw = (ini && ini.rotY ? ini.rotY : 180) * DEG;
    this._colocarCamara(1);
  }

  // El poste del punto de salida y los trípodes de cámara son señales para quien monta
  // el escenario en el editor. Dentro del juego sobran: se quitan de la vista.
  _ocultarAyudasDelEditor() {
    for (const el of this.esc.elementos) {
      if (el.tipo === 'inicio' || el.tipo === 'camara') this.escena.quitarElemento(el.id);
    }
  }

  // -------------------------------------------------------------------------
  // Entrada
  // -------------------------------------------------------------------------
  _enlazarEntrada() {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === ' ') { this.saltoBuf = BUFFER_SALTO; e.preventDefault(); }
      if (k === 'e') this._interactuar();
      if (k === 'escape' && this.dialogo) this._cerrarDialogo();
      this.teclas.add(k);
    });
    window.addEventListener('keyup', (e) => this.teclas.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.teclas.clear());

    const lienzo = this.renderer.domElement;
    lienzo.addEventListener('pointerdown', (e) => {
      this._arrastre = { id: e.pointerId, x: e.clientX, y: e.clientY };
      lienzo.setPointerCapture(e.pointerId);
    });
    lienzo.addEventListener('pointermove', (e) => {
      if (!this._arrastre || e.pointerId !== this._arrastre.id) return;
      this.camYaw -= (e.clientX - this._arrastre.x) * 0.0045;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + (e.clientY - this._arrastre.y) * 0.0035, -0.42, 1.05);
      this._arrastre.x = e.clientX; this._arrastre.y = e.clientY;
    });
    const soltar = (e) => { if (this._arrastre && e.pointerId === this._arrastre.id) this._arrastre = null; };
    lienzo.addEventListener('pointerup', soltar);
    lienzo.addEventListener('pointercancel', soltar);

    const btn = $('btn-accion');
    if (btn) btn.addEventListener('click', () => this._interactuar());
  }

  _redimensionar() {
    const r = this.lienzo.getBoundingClientRect();
    this.renderer.setSize(r.width, r.height, false);
    this.camara.aspect = r.width / Math.max(1, r.height);
    this.camara.updateProjectionMatrix();
  }

  // -------------------------------------------------------------------------
  // Bucle
  // -------------------------------------------------------------------------
  _bucle(t) {
    const dt = Math.min(0.05, (t - this._tPrev) / 1000);
    this._tPrev = t;
    if (this.esc && this.escena) {
      if (!this.dialogo) this._mover(dt);
      this._mirarAlrededor();
      this._colocarCamara(dt);
      this.escena.setFoco(this.pos.x, this.pos.z, 80);
      this.escena.actualizar(dt, this.camara);
      this.escena.render(this.camara);
      if (this._tAviso > 0) {
        this._tAviso -= dt;
        if (this._tAviso <= 0) { const a = $('aviso'); if (a) a.hidden = true; }
      }
    }
    requestAnimationFrame((tt) => this._bucle(tt));
  }

  _mover(dt) {
    const T = this.teclas;
    const fwd = (T.has('w') || T.has('arrowup') ? 1 : 0) - (T.has('s') || T.has('arrowdown') ? 1 : 0);
    const lat = (T.has('d') || T.has('arrowright') ? 1 : 0) - (T.has('a') || T.has('arrowleft') ? 1 : 0);
    const correr = T.has('shift');

    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    let mx = fx * fwd + (-fz) * lat, mz = fz * fwd + fx * lat;
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-4) { mx /= ml; mz /= ml; }

    // La cometa: se abre en el aire, cayendo y con el espacio apretado
    const quierePlanear = this.partida.planeador && T.has(' ') && !this.enSuelo && this.vel.y < PLANEO_DESDE;
    if (quierePlanear !== this.planeando) {
      this.planeando = quierePlanear;
      this.jugador.userData.partes.cometa.visible = quierePlanear;
      if (quierePlanear) this._avisar('🪁 Cometa abierta');
    }

    const sup = this.superficie;
    const modAgua = (sup && sup.enAgua) ? Math.max(0.45, 1 - sup.profundidadAgua * 0.35) : 1;
    const velMax = this.planeando ? PLANEO_VEL : (correr ? VEL_CORRER : VEL_ANDAR) * modAgua;
    const grip = sup ? sup.grip : 0.85;
    const acel = this.planeando ? 3.5 : (this.enSuelo ? 18 * grip : 6);

    const k = 1 - Math.exp(-acel * dt);
    if (this.planeando && ml < 0.05) {
      // Planeando sin tocar nada se sigue hacia donde se mira: una cometa no se para en el aire
      this.vel.x += (Math.sin(this.yaw) * velMax - this.vel.x) * k;
      this.vel.z += (Math.cos(this.yaw) * velMax - this.vel.z) * k;
    } else {
      this.vel.x += (mx * velMax - this.vel.x) * k;
      this.vel.z += (mz * velMax - this.vel.z) * k;
    }

    if (this.enSuelo) this.coyote = COYOTE; else this.coyote = Math.max(0, this.coyote - dt);
    if (this.saltoBuf > 0) this.saltoBuf = Math.max(0, this.saltoBuf - dt);
    if (this.saltoBuf > 0 && this.coyote > 0) {
      this.vel.y = SALTO;
      this.enSuelo = false; this.coyote = 0; this.saltoBuf = 0;
    }

    if (this.planeando) {
      // Caída frenada: la cometa no quita la gravedad, la contiene
      this.vel.y += (-PLANEO_CAIDA - this.vel.y) * (1 - Math.exp(-6 * dt));
    } else {
      this.vel.y -= GRAVEDAD * dt;
    }

    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    const col = this.sdk.resolverCapsula(this.pos, this.vel, { radio: 0.42, alto: 1.68, pasoAlto: 0.70 });
    this.enSuelo = col.enSuelo;
    this.superficie = col.suelo;
    if (col.impulso > 0) { this.vel.y = Math.sqrt(2 * GRAVEDAD * col.impulso); this.enSuelo = false; }
    if (this.enSuelo && this.planeando) {
      this.planeando = false;
      this.jugador.userData.partes.cometa.visible = false;
    }

    // Agua honda: el lago no se vadea, es lo que obliga a planear hasta la isla
    if (col.suelo && col.suelo.enAgua && col.suelo.profundidadAgua > AGUA_AHOGA) {
      this.pos.copy(this.ultimoSeco);
      this.vel.set(0, 0, 0);
      this._avisar('💧 Demasiado hondo. A la isla solo se llega con la cometa.');
    } else if (this.enSuelo && !(col.suelo && col.suelo.enAgua)) {
      this.ultimoSeco.copy(this.pos);
    }

    // Giro del muñeco y ciclo de paso
    if (ml > 0.05 || this.planeando) {
      const objetivo = this.planeando && ml < 0.05 ? this.yaw : Math.atan2(mx, mz);
      let d = ((objetivo - this.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * (1 - Math.exp(-12 * dt));
    }
    this._animarJugador(dt, Math.hypot(this.vel.x, this.vel.z));

    this.jugador.position.copy(this.pos);
    this.jugador.rotation.y = this.yaw;
  }

  _animarJugador(dt, velH) {
    const p = this.jugador.userData.partes;
    if (this.planeando) {
      const kk = 1 - Math.exp(-8 * dt);
      p.brazoIzq.rotation.x += (-2.5 - p.brazoIzq.rotation.x) * kk;
      p.brazoDer.rotation.x += (-2.5 - p.brazoDer.rotation.x) * kk;
      p.piernaIzq.rotation.x += (0.3 - p.piernaIzq.rotation.x) * kk;
      p.piernaDer.rotation.x += (0.3 - p.piernaDer.rotation.x) * kk;
      p.cometa.position.set(0, 1.9, -0.35);
      p.cometa.rotation.set(-0.5, 0, 0);
    } else if (this.enSuelo && velH > 0.35) {
      this.fasePaso += velH * dt * 1.5;
      const amp = Math.min(0.62, velH * 0.085);
      const s = Math.sin(this.fasePaso);
      p.piernaIzq.rotation.x = s * amp;
      p.piernaDer.rotation.x = -s * amp;
      p.brazoIzq.rotation.x = -s * amp * 0.8;
      p.brazoDer.rotation.x = s * amp * 0.8;
      p.cuerpo.position.y = Math.abs(Math.cos(this.fasePaso)) * 0.045;
    } else {
      const kk = 1 - Math.exp(-10 * dt);
      p.piernaIzq.rotation.x *= (1 - kk);
      p.piernaDer.rotation.x *= (1 - kk);
      p.brazoIzq.rotation.x *= (1 - kk);
      p.brazoDer.rotation.x *= (1 - kk);
      p.cuerpo.position.y *= (1 - kk);
    }
  }

  _colocarCamara(dt) {
    const dist = this.planeando ? 7.5 : 5.4;
    const alto = this.planeando ? 2.6 : 1.9;
    const cx = this.pos.x - Math.sin(this.camYaw) * dist * Math.cos(this.camPitch);
    const cz = this.pos.z - Math.cos(this.camYaw) * dist * Math.cos(this.camPitch);
    const cy = this.pos.y + alto + Math.sin(this.camPitch) * dist;
    // Que no se meta en el monte: se acorta el brazo hasta el primer choque
    const objetivo = new THREE.Vector3(cx, cy, cz);
    const suelo = E.sueloEn(this.esc, cx, cz) + 0.6;
    if (objetivo.y < suelo) objetivo.y = suelo;
    const k = 1 - Math.exp(-(dt >= 1 ? 60 : 9) * dt);
    this.camara.position.lerp(objetivo, k);
    this.camara.lookAt(this.pos.x, this.pos.y + 1.35, this.pos.z);
  }

  // -------------------------------------------------------------------------
  // Lo que hay al lado: personajes, caracolas, gemas, la cometa, la tirolina
  // -------------------------------------------------------------------------
  _mirarAlrededor() {
    let mejor = null, mejorD = Infinity;
    const probar = (el, alcance, clase) => {
      if (!el || this.partida.cogidos.indexOf(el.id) >= 0) return;
      const d = Math.hypot(el.x - this.pos.x, el.z - this.pos.z);
      if (d < alcance && d < mejorD) { mejor = { el, clase }; mejorD = d; }
    };
    for (const n of this.npcs) probar(n, ALCANCE_HABLAR, 'npc');
    for (const c of this.recogibles) probar(c, ALCANCE_COGER, 'coger');
    for (const g of this.gemas) probar(g, ALCANCE_COGER, 'coger');
    if (this.partida.recados.cometa === 'encargado') probar(this.cometaEl, ALCANCE_COGER, 'cometa');
    if (this.tirolina && this.partida.campana) probar(this.tirolina, ALCANCE_HABLAR, 'tirolina');
    this.cerca = mejor;
    this._pintarPista();
  }

  _interactuar() {
    if (this.dialogo) { this._cerrarDialogo(); return; }
    if (!this.cerca) return;
    const { el, clase } = this.cerca;
    if (clase === 'npc') this._hablar(el);
    else if (clase === 'tirolina') this._usarTirolina(el);
    else this._coger(el, clase);
  }

  _coger(el, clase) {
    this.partida.cogidos.push(el.id);
    this.escena.quitarElemento(el.id);
    const papel = el.props && el.props.papel;
    if (papel === 'caracola') {
      this.partida.caracolas++;
      this._avisar('🐚 Caracola ' + this.partida.caracolas + ' de 6');
    } else if (papel === 'campana') {
      this.partida.campana = true;
      this._decir('La campana de la ermita', 'Pesa lo suyo. El Ermitaño la espera arriba, en la cumbre.');
    } else if (clase === 'cometa') {
      this.partida.planeador = true;
      this.partida.recados.cometa = 'hecho';
      this._decir('La cometa de Rosario', 'Ya es tuya. En el aire, mantén pulsado ESPACIO para abrirla y planear. Desde la cresta alcanzas la isla.');
    } else if (el.tipo === 'gema') {
      this.partida.gemas.push(el.id);
      this._avisar('💎 Gema ' + this.partida.gemas.length + ' de ' + this.gemas.length);
    }
    this._guardar();
    this._pintarHUD();
  }

  _hablar(el) {
    const p = el.props || {};
    const recado = p.recado;
    const estado = recado ? this.partida.recados[recado] : null;

    if (!recado) { this._decir(el.nombre, p.dialogo || '…'); return; }

    if (estado === 'sin_empezar') {
      // Cada recado tiene su llave: no se encarga antes de tiempo
      if (recado === 'cometa' && this.partida.recados.caracolas !== 'hecho') {
        this._decir(el.nombre, 'Habla antes con Curro, que él sabrá.');
        return;
      }
      if (recado === 'campana' && !this.partida.planeador) {
        this._decir(el.nombre, p.dialogo || 'Sube cuando tengas con qué bajar.');
        return;
      }
      this.partida.recados[recado] = 'encargado';
      this._decir(el.nombre, p.peticion || p.dialogo || '…');
      this._guardar(); this._pintarHUD();
      return;
    }

    if (estado === 'encargado') {
      const faltan = this._loQueFalta(p);
      if (faltan > 0) {
        this._decir(el.nombre, (p.peticion || '') + ' (Te faltan ' + faltan + ')');
        return;
      }
      this._cobrar(el, p, recado);
      return;
    }

    this._decir(el.nombre, p.dialogo || 'Gracias, zagal.');
  }

  _loQueFalta(p) {
    if (p.pide === 'caracola') return Math.max(0, (p.cantidad || 0) - this.partida.caracolas);
    if (p.pide === 'campana') return this.partida.campana ? 0 : 1;
    return 0;
  }

  _cobrar(el, p, recado) {
    this.partida.recados[recado] = 'hecho';
    if (p.da === 'final') {
      this.partida.final = true;
      this.partida.campana = false;
      this._decir(el.nombre, (p.entrega || '') + '\n\n🔔 Has terminado la aventura. Te quedan ' +
        (this.gemas.length - this.partida.gemas.length) + ' gemas escondidas por el valle.');
    } else {
      this._decir(el.nombre, p.entrega || '…');
    }
    this._guardar();
    this._pintarHUD();
  }

  _usarTirolina(el) {
    const h = el.props && el.props.hasta;
    if (!h) return;
    const info = this.sdk.alturaSueloBajo(h.x, E.alturaEn(this.esc, h.x, h.z) + 3, h.z, 0.45, 2);
    this.pos.set(h.x, info.altura + 0.05, h.z);
    this.vel.set(0, 0, 0);
    this.ultimoSeco.copy(this.pos);
    this._avisar('🛷 Tirolina del Pastor: abajo en un suspiro');
  }

  // -------------------------------------------------------------------------
  // Pantalla
  // -------------------------------------------------------------------------
  _pintarHUD() {
    const r = this.partida.recados;
    const marcador = $('marcador');
    if (marcador) {
      marcador.innerHTML =
        '<span>🐚 ' + this.partida.caracolas + '/6</span>' +
        '<span>💎 ' + this.partida.gemas.length + '/' + (this.gemas ? this.gemas.length : 5) + '</span>' +
        (this.partida.planeador ? '<span>🪁</span>' : '') +
        (this.partida.campana ? '<span>🔔</span>' : '');
    }
    const tarea = $('tarea');
    if (tarea) {
      let t = 'Busca a Curro en la plaza de Montemayor.';
      if (this.partida.final) t = '¡Aventura terminada! Quedan gemas por el valle.';
      else if (r.campana === 'encargado' && this.partida.campana) t = 'Lleva la campana al Ermitaño, en la cumbre.';
      else if (r.campana === 'encargado') t = 'Busca la campana en la isla del lago. Solo se llega planeando.';
      else if (this.partida.planeador) t = 'Sube a la cumbre y habla con el Ermitaño.';
      else if (r.cometa === 'encargado') t = 'Coge la cometa, junto al molino de Rosario.';
      else if (r.caracolas === 'hecho') t = 'Sube al molino y habla con Rosario.';
      else if (r.caracolas === 'encargado') t = 'Recoge 6 caracolas en la orilla del lago. Llevas ' + this.partida.caracolas + '.';
      tarea.textContent = t;
    }
  }

  _pintarPista() {
    const pista = $('pista');
    if (!pista) return;
    if (this.dialogo || !this.cerca) { pista.hidden = true; return; }
    const { el, clase } = this.cerca;
    pista.hidden = false;
    pista.textContent = (clase === 'npc' ? 'E · Hablar con ' + el.nombre
      : clase === 'tirolina' ? 'E · Tirarse por la tirolina'
      : 'E · Coger ' + el.nombre);
  }

  _decir(titulo, texto) {
    this.dialogo = { titulo, texto };
    const d = $('dialogo');
    if (!d) return;
    d.hidden = false;
    d.innerHTML = '<h2></h2><p></p><footer>E o ESC para cerrar</footer>';
    d.querySelector('h2').textContent = titulo;
    d.querySelector('p').textContent = texto;
    const p = $('pista'); if (p) p.hidden = true;
  }

  _cerrarDialogo() {
    this.dialogo = null;
    const d = $('dialogo'); if (d) d.hidden = true;
  }

  _cargando(texto) {
    const c = $('carga');
    if (!c) return;
    c.hidden = !texto;
    c.textContent = texto ? '⏳ ' + texto : '';
  }

  _avisar(texto) {
    const a = $('aviso');
    if (!a) return;
    a.textContent = texto;
    a.hidden = false;
    this._tAviso = 2.6;
  }

  _guardar() {
    try { localStorage.setItem(GUARDADO, JSON.stringify(this.partida)); } catch (e) { /* sin guardado */ }
  }

  reiniciar() {
    localStorage.removeItem(GUARDADO);
    location.reload();
  }
}

// Modo Prueba Rápida ("▶ Probar aquí") para el Editor y el Visor.
// Usa exclusivamente la capa SDK del Mundo (MundoSDK + SistemaClima + AudioEntorno) para validar escalas,
// pendientes, agarre de superficies, colisiones de edificios/rocas y volúmenes Trigger antes de exportar el escenario.
import * as THREE from 'three';

const DEG = Math.PI / 180;

// Helpers matemáticos reutilizables fuera del bucle (cero GC por fotograma)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camObj = new THREE.Vector3();
const _camLook = new THREE.Vector3();

function crearSombraContacto(rx, rz) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.52)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(rx * 2, rz * 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.7 })
  );
  m.position.y = 0.03;
  m.renderOrder = 3;
  return m;
}

// ---------------------------------------------------------------------------
// 1. Modelo compuesto 3D de Personaje Explorador (9 piezas, pivote en los pies)
// ---------------------------------------------------------------------------
function crearPersonajeCompuesto() {
  const g = new THREE.Group();
  g.name = 'prueba-personaje';

  const matChaqueta = new THREE.MeshStandardMaterial({ color: '#d4742c', roughness: 0.78, metalness: 0.05 });
  const matPantalon = new THREE.MeshStandardMaterial({ color: '#2b3847', roughness: 0.88, metalness: 0.04 });
  const matBota     = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.65, metalness: 0.10 });
  const matPiel     = new THREE.MeshStandardMaterial({ color: '#e0b394', roughness: 0.72, metalness: 0.02 });
  const matMochila  = new THREE.MeshStandardMaterial({ color: '#4c5c3e', roughness: 0.85, metalness: 0.06 });
  const matMetal    = new THREE.MeshStandardMaterial({ color: '#c4cbd4', roughness: 0.24, metalness: 0.85 });
  const matVisor    = new THREE.MeshStandardMaterial({ color: '#1b2733', roughness: 0.16, metalness: 0.65 });

  const cuerpo = new THREE.Group();
  g.add(cuerpo);

  // Piernas con pivote en la cadera para ciclo de paso
  const crearPierna = (sx) => {
    const p = new THREE.Group();
    p.position.set(sx * 0.14, 0.82, 0);
    const muslo = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.08, 0.68, 10), matPantalon);
    muslo.position.y = -0.34; muslo.castShadow = true;
    const bota = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.28), matBota);
    bota.position.set(0, -0.73, 0.04); bota.castShadow = true;
    p.add(muslo, bota);
    return p;
  };
  const piernaIzq = crearPierna(-1);
  const piernaDer = crearPierna(1);
  cuerpo.add(piernaIzq, piernaDer);

  // Torso biselado (ExtrudeGeometry)
  const formaTorso = new THREE.Shape();
  formaTorso.moveTo(-0.22, 0); formaTorso.lineTo(0.22, 0);
  formaTorso.lineTo(0.26, 0.56); formaTorso.lineTo(-0.26, 0.56); formaTorso.closePath();
  const geoTorso = new THREE.ExtrudeGeometry(formaTorso, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  geoTorso.center();
  const torso = new THREE.Mesh(geoTorso, matChaqueta);
  torso.position.set(0, 1.12, 0); torso.castShadow = true;
  cuerpo.add(torso);

  // Mochila técnica con hebilla metálica
  const mochila = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.2), matMochila);
  mochila.position.set(0, 1.14, -0.22); mochila.castShadow = true;
  const hebilla = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.04), matMetal);
  hebilla.position.set(0, 1.24, -0.33);
  cuerpo.add(mochila, hebilla);

  // Brazos
  const crearBrazo = (sx) => {
    const b = new THREE.Group();
    b.position.set(sx * 0.32, 1.36, 0);
    const manga = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.52, 8), matChaqueta);
    manga.position.y = -0.25; manga.castShadow = true;
    const mano = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), matPiel);
    mano.position.y = -0.54;
    b.add(manga, mano);
    return b;
  };
  const brazoIzq = crearBrazo(-1);
  const brazoDer = crearBrazo(1);
  cuerpo.add(brazoIzq, brazoDer);

  // Cabeza + casco/visera de explorador
  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 14), matPiel);
  cabeza.position.set(0, 1.60, 0); cabeza.castShadow = true;
  const casco = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), matMetal);
  casco.position.set(0, 1.62, 0); casco.castShadow = true;
  const visera = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.12), matVisor);
  visera.position.set(0, 1.62, 0.16);
  cuerpo.add(cabeza, casco, visera);

  g.add(crearSombraContacto(0.65, 0.65));
  g.userData.partes = { cuerpo, piernaIzq, piernaDer, brazoIzq, brazoDer };
  return g;
}

// ---------------------------------------------------------------------------
// 2. Modelo compuesto 3D de Vehículo Rally 4×4 (11 piezas, pivote en el suelo)
// ---------------------------------------------------------------------------
function crearVehiculoCompuesto() {
  const g = new THREE.Group();
  g.name = 'prueba-vehiculo';

  const chasis = new THREE.Group();
  g.add(chasis);

  const matCarroceria = new THREE.MeshStandardMaterial({ color: '#d8422b', roughness: 0.28, metalness: 0.42 });
  const matCapo       = new THREE.MeshStandardMaterial({ color: '#1f252d', roughness: 0.52, metalness: 0.35 });
  const matCristal    = new THREE.MeshStandardMaterial({ color: '#182430', roughness: 0.12, metalness: 0.80 });
  const matDefensa    = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.72, metalness: 0.30 });
  const matNeumatico  = new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.92, metalness: 0.05 });
  const matLlanta     = new THREE.MeshStandardMaterial({ color: '#cfd6df', roughness: 0.25, metalness: 0.85 });
  const matFaro       = new THREE.MeshStandardMaterial({ color: '#fff8d6', emissive: '#ffebb0', emissiveIntensity: 1.6, roughness: 0.15 });
  const matFreno      = new THREE.MeshStandardMaterial({ color: '#c41c1c', emissive: '#ff1e1e', emissiveIntensity: 0.6, roughness: 0.2 });

  // Carrocería principal biselada (ExtrudeGeometry lateral)
  const perfil = new THREE.Shape();
  perfil.moveTo(-2.1, 0.45);
  perfil.lineTo(2.15, 0.45);
  perfil.lineTo(2.18, 0.98);
  perfil.lineTo(1.25, 1.12);
  perfil.lineTo(0.65, 1.62);
  perfil.lineTo(-1.05, 1.62);
  perfil.lineTo(-1.68, 1.16);
  perfil.lineTo(-2.12, 1.05);
  perfil.closePath();
  const geoCuerpo = new THREE.ExtrudeGeometry(perfil, { depth: 1.72, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.07, bevelSegments: 2 });
  geoCuerpo.center();
  geoCuerpo.rotateY(-Math.PI / 2); // +Z = delante
  const cuerpoMesh = new THREE.Mesh(geoCuerpo, matCarroceria);
  cuerpoMesh.position.set(0, 1.06, 0);
  cuerpoMesh.castShadow = true; cuerpoMesh.receiveShadow = true;
  chasis.add(cuerpoMesh);

  // Cabina acristalada
  const parabrisas = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 1.66), matCristal);
  parabrisas.position.set(0, 1.36, -0.18);
  chasis.add(parabrisas);

  // Toma de aire del capó + barras antivuelco / alerón trasero
  const toma = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.72), matCapo);
  toma.position.set(0, 1.14, 1.25); toma.castShadow = true;
  const aleron = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.08, 0.34), matCapo);
  aleron.position.set(0, 1.48, -1.92); aleron.castShadow = true;
  const defensaDel = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.26, 0.24), matDefensa);
  defensaDel.position.set(0, 0.54, 2.18);
  const defensaTra = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.26, 0.24), matDefensa);
  defensaTra.position.set(0, 0.54, -2.14);
  chasis.add(toma, aleron, defensaDel, defensaTra);

  // Faros delanteros y pilotos traseros
  for (const sx of [-0.62, 0.62]) {
    const faro = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.08), matFaro);
    faro.position.set(sx, 0.88, 2.22);
    const piloto = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.08), matFreno);
    piloto.position.set(sx, 0.90, -2.18);
    chasis.add(faro, piloto);
  }

  // 4 ruedas independientes (pivote de dirección delante + giro de rodadura)
  const ruedas = [];
  const geoGoma = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 18).rotateZ(Math.PI / 2);
  const geoLlanta = new THREE.CylinderGeometry(0.24, 0.24, 0.36, 10).rotateZ(Math.PI / 2);
  const geoBuje = new THREE.BoxGeometry(0.38, 0.08, 0.36);

  const posiciones = [
    { x: -0.98, z:  1.38, delantera: true },
    { x:  0.98, z:  1.38, delantera: true },
    { x: -0.98, z: -1.35, delantera: false },
    { x:  0.98, z: -1.35, delantera: false }
  ];
  for (const pr of posiciones) {
    const pivote = new THREE.Group();
    pivote.position.set(pr.x, 0.42, pr.z);
    const giro = new THREE.Group();
    const goma = new THREE.Mesh(geoGoma, matNeumatico); goma.castShadow = true;
    const llanta = new THREE.Mesh(geoLlanta, matLlanta);
    const buje = new THREE.Mesh(geoBuje, matDefensa);
    giro.add(goma, llanta, buje);
    pivote.add(giro);
    g.add(pivote);
    ruedas.push({ pivote, giro, delantera: pr.delantera, x: pr.x, z: pr.z });
  }

  g.add(crearSombraContacto(1.55, 2.55));
  g.userData.partes = { chasis, ruedas, matFreno };
  return g;
}

// ---------------------------------------------------------------------------
// 3. Controlador del Modo Prueba (no destructivo)
// ---------------------------------------------------------------------------
export class ModoPrueba {
  constructor(opts) {
    this.escena = opts.escena;
    this.camara = opts.camara;
    this.orbita = opts.orbita;
    this.contenedor = opts.contenedor;
    this.domCanvas = opts.domCanvas;
    this.alSalir = opts.alSalir || null;
    this.alAviso = opts.alAviso || null;

    this.activo = false;
    this.tipo = 'personaje'; // 'personaje' | 'vehiculo'
    this.verDebug = false;
    this.mallaDebug = null;

    this.personaje = crearPersonajeCompuesto();
    this.vehiculo = crearVehiculoCompuesto();
    this.personaje.visible = false;
    this.vehiculo.visible = false;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;          // orientación del actor (rad, 0 = +Z)
    this.camYaw = 0;       // órbita de cámara detrás del actor
    this.camPitch = 0.28;
    this.enSuelo = true;
    this.coyote = 0;
    this.saltoBuf = 0;
    this.fasePaso = 0;
    this.velRueda = 0;
    this.volante = 0;
    this.superficieActual = null;
    this._tPolvo = 0;
    this._snapCam = null;

    this.teclas = new Set();
    this._arrastre = null;
    this._ultimoTrigger = '';
    this._tBanner = 0;
    this._hud = null;
    this._desuscribir = null;

    this._onKeyDown = e => this._keyDown(e);
    this._onKeyUp = e => this._keyUp(e);
    this._onBlur = () => this.teclas.clear();
    this._onPointerDown = e => this._pointerDown(e);
    this._onPointerMove = e => this._pointerMove(e);
    this._onPointerUp = e => this._pointerUp(e);
  }

  iniciar(tipoInicial) {
    if (this.activo || !this.escena || !this.escena.esc) return;
    const esc = this.escena.esc;
    const E = window.Escenario;
    this.escena.reconstruirSDK();
    const sdk = this.escena.sdk;
    sdk.reiniciarTriggers('prueba');

    this.activo = true;
    this.tipo = tipoInicial === 'vehiculo' ? 'vehiculo' : 'personaje';

    // Guardar cámara exacta del editor/visor para restaurarla al salir
    this._snapCam = {
      pos: this.camara.position.clone(),
      rot: this.camara.rotation.clone(),
      target: this.orbita ? this.orbita.target.clone() : null,
      orbitaOn: this.orbita ? this.orbita.enabled : false
    };
    if (this.orbita) this.orbita.enabled = false;

    // Punto de aparición: elemento 'inicio', primer punto de un camino o centro de cámara/mundo
    const ini = esc.elementos.find(e => e.tipo === 'inicio');
    let sx = 0, sz = 0, syaw = 0;
    if (ini) {
      sx = ini.x; sz = ini.z; syaw = (ini.rotY || 0) * DEG;
    } else if (esc.caminos && esc.caminos[0] && esc.caminos[0].puntos.length >= 2) {
      const p0 = esc.caminos[0].puntos[0], p1 = esc.caminos[0].puntos[1];
      sx = p0.x; sz = p0.z; syaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    } else if (this.orbita) {
      sx = E.clamp(this.orbita.target.x, -esc.terreno.tam * 0.45, esc.terreno.tam * 0.45);
      sz = E.clamp(this.orbita.target.z, -esc.terreno.tam * 0.45, esc.terreno.tam * 0.45);
    }
    const info = sdk.alturaSueloBajo(sx, E.alturaEn(esc, sx, sz) + 2, sz, 0.5, 2);
    this.pos.set(sx, info.altura + 0.05, sz);
    this.vel.set(0, 0, 0);
    this.yaw = syaw;
    this.camYaw = syaw;
    this.camPitch = 0.24;
    this.enSuelo = true;
    this.volante = 0;
    this.velRueda = 0;

    if (!this.personaje.parent) this.escena.scene.add(this.personaje);
    if (!this.vehiculo.parent) this.escena.scene.add(this.vehiculo);
    this._sincronizarModelo();

    // Escuchar eventos de volúmenes Trigger del SDK
    if (this._desuscribir) this._desuscribir();
    this._desuscribir = sdk.alEvento(ev => this._alEventoTrigger(ev));

    // Activar audio ambiental/superficie con la interacción del usuario
    if (this.escena.audio) this.escena.audio.setActivo(true);

    // Eventos de entrada
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    if (this.domCanvas) {
      this.domCanvas.addEventListener('pointerdown', this._onPointerDown);
      this.domCanvas.addEventListener('pointermove', this._onPointerMove);
      this.domCanvas.addEventListener('pointerup', this._onPointerUp);
      this.domCanvas.addEventListener('pointercancel', this._onPointerUp);
    }

    this._crearHUD();
    this._posicionarCamara(1);
    if (this.alAviso) this.alAviso('Modo Prueba activo · WASD mover · Ratón girar cámara · Tab cambiar a pie/vehículo · Esc salir');
  }

  detener() {
    if (!this.activo) return;
    this.activo = false;
    this.teclas.clear();
    this._arrastre = null;

    this.personaje.visible = false;
    this.vehiculo.visible = false;
    this.setDebug(false);

    if (this._desuscribir) { this._desuscribir(); this._desuscribir = null; }
    if (this.escena && this.escena.audio) this.escena.audio.silenciarMotor();

    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    if (this.domCanvas) {
      this.domCanvas.removeEventListener('pointerdown', this._onPointerDown);
      this.domCanvas.removeEventListener('pointermove', this._onPointerMove);
      this.domCanvas.removeEventListener('pointerup', this._onPointerUp);
      this.domCanvas.removeEventListener('pointercancel', this._onPointerUp);
    }

    if (this._hud) { this._hud.remove(); this._hud = null; }

    // Restaurar cámara exacta
    if (this._snapCam) {
      this.camara.position.copy(this._snapCam.pos);
      this.camara.rotation.copy(this._snapCam.rot);
      if (this.orbita && this._snapCam.target) {
        this.orbita.target.copy(this._snapCam.target);
        this.orbita.enabled = this._snapCam.orbitaOn;
        this.orbita.update();
      }
      this._snapCam = null;
    }

    if (this.alSalir) this.alSalir();
  }

  setTipo(t) {
    this.tipo = t === 'vehiculo' ? 'vehiculo' : 'personaje';
    this.vel.set(0, 0, 0);
    this.volante = 0;
    if (this.tipo !== 'vehiculo' && this.escena && this.escena.audio) this.escena.audio.silenciarMotor();
    this._sincronizarModelo();
    this._refrescarBotonesHUD();
  }

  setDebug(v) {
    this.verDebug = !!v;
    if (this.mallaDebug) {
      this.escena.scene.remove(this.mallaDebug);
      this.mallaDebug.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      this.mallaDebug = null;
    }
    if (this.verDebug && this.escena && this.escena.sdk) {
      this.mallaDebug = this.escena.sdk.crearMallaDebug(THREE);
      this.escena.scene.add(this.mallaDebug);
    }
    this._refrescarBotonesHUD();
  }

  _sincronizarModelo() {
    this.personaje.visible = this.activo && this.tipo === 'personaje';
    this.vehiculo.visible = this.activo && this.tipo === 'vehiculo';
  }

  _alEventoTrigger(ev) {
    if (ev.fase !== 'enter') return;
    const t = ev.trigger;
    const msg = `⚡ ${t.nombre} [${t.etiqueta}]${t.accion ? ' · ' + t.accion : ''}`;
    this._ultimoTrigger = msg;
    this._tBanner = 3.2;
    if (this.escena.audio) this.escena.audio.reproducirTrigger(t.etiqueta);

    // Acciones de demostración integradas en el SDK del mundo (ej. clima:tormenta, hora:21)
    if (t.accion && typeof t.accion === 'string') {
      const mClima = /^clima:(\w+)/i.exec(t.accion.trim());
      if (mClima) this.escena.setClima(mClima[1].toLowerCase());
      const mHora = /^hora:(\d+(?:\.\d+)?)/i.exec(t.accion.trim());
      if (mHora) this.escena.setHora(parseFloat(mHora[1]) % 24);
    }
    this._refrescarBannerHUD();
  }

  // -------------------------------------------------------------------------
  // Entrada
  // -------------------------------------------------------------------------
  _keyDown(e) {
    if (!this.activo) return;
    if (e.target && e.target.matches && e.target.matches('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); e.stopPropagation(); this.detener(); return; }
    if (k === 'tab') { e.preventDefault(); this.setTipo(this.tipo === 'personaje' ? 'vehiculo' : 'personaje'); return; }
    if (k === ' ') { this.saltoBuf = 0.16; e.preventDefault(); }
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    this.teclas.add(k);
  }
  _keyUp(e) { this.teclas.delete(e.key.toLowerCase()); }
  _pointerDown(e) {
    if (!this.activo) return;
    this._arrastre = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { this.domCanvas.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
  }
  _pointerMove(e) {
    if (!this._arrastre || e.pointerId !== this._arrastre.id) return;
    const s = e.pointerType === 'touch' ? 0.0065 : 0.0045;
    this.camYaw -= (e.clientX - this._arrastre.x) * s;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + (e.clientY - this._arrastre.y) * s, -0.12, 1.15);
    this._arrastre.x = e.clientX; this._arrastre.y = e.clientY;
  }
  _pointerUp(e) { if (this._arrastre && e.pointerId === this._arrastre.id) this._arrastre = null; }

  // -------------------------------------------------------------------------
  // Bucle físico por fotograma
  // -------------------------------------------------------------------------
  actualizar(dt) {
    if (!this.activo || !this.escena || !this.escena.sdk) return;
    const sdk = this.escena.sdk;

    if (this.tipo === 'personaje') this._actualizarPersonaje(dt, sdk);
    else this._actualizarVehiculo(dt, sdk);

    // Evaluar volúmenes Trigger + fuerzas de viento del escenario
    const resTr = sdk.actualizarTriggers('prueba', this.pos, this.tipo === 'vehiculo' ? 1.4 : 0.5);
    for (const tr of resTr.activos) {
      if (tr.tipo === 'viento' && tr.direccion) {
        this.vel.x += tr.direccion[0] * tr.fuerza * dt;
        this.vel.y += tr.direccion[1] * tr.fuerza * dt;
        this.vel.z += tr.direccion[2] * tr.fuerza * dt;
      }
    }

    // Cámara suave con amortiguación exponencial
    this._posicionarCamara(dt);

    // Foco de sombras CSM alrededor del actor
    this.escena.setFoco(this.pos.x, this.pos.z, this.tipo === 'vehiculo' ? 110 : 70);

    // Telemetría compacta
    if (this._tBanner > 0) {
      this._tBanner = Math.max(0, this._tBanner - dt);
      if (this._tBanner === 0) this._refrescarBannerHUD();
    }
    this._actualizarLecturasHUD();
  }

  _actualizarPersonaje(dt, sdk) {
    const fwd = (this.teclas.has('w') || this.teclas.has('arrowup') ? 1 : 0) - (this.teclas.has('s') || this.teclas.has('arrowdown') ? 1 : 0);
    const lat = (this.teclas.has('d') || this.teclas.has('arrowright') ? 1 : 0) - (this.teclas.has('a') || this.teclas.has('arrowleft') ? 1 : 0);
    const correr = this.teclas.has('shift');

    // Dirección en el plano XZ respecto a camYaw (camYaw 0 mira hacia +Z)
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const rx = -fz, rz = fx;
    let mx = fx * fwd + rx * lat, mz = fz * fwd + rz * lat;
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-4) { mx /= ml; mz /= ml; }

    const sup = this.superficieActual;
    const modAgua = (sup && sup.enAgua) ? Math.max(0.45, 1 - sup.profundidadAgua * 0.35) : 1;
    const velMax = (correr ? 10.5 : 5.6) * modAgua;
    const grip = sup ? sup.grip : 0.85;
    const acel = (this.enSuelo ? 18 * grip : 6);

    const kVel = 1 - Math.exp(-acel * dt);
    this.vel.x += (mx * velMax - this.vel.x) * kVel;
    this.vel.z += (mz * velMax - this.vel.z) * kVel;

    // Salto con coyote-time y buffer
    if (this.enSuelo) this.coyote = 0.14; else this.coyote = Math.max(0, this.coyote - dt);
    if (this.saltoBuf > 0) this.saltoBuf = Math.max(0, this.saltoBuf - dt);
    if (this.saltoBuf > 0 && this.coyote > 0) {
      this.vel.y = 8.4;
      this.enSuelo = false;
      this.coyote = 0;
      this.saltoBuf = 0;
      if (this.escena.clima) this.escena.clima.emitirEstela(this.pos.x, this.pos.y, this.pos.z, sup ? sup.colorPolvo : '#ccc', 6, 1.5, 1.8);
    }

    // Gravedad
    this.vel.y -= 21 * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    const col = sdk.resolverCapsula(this.pos, this.vel, { radio: 0.45, alto: 1.78, pasoAlto: 0.72 });
    this.enSuelo = col.enSuelo;
    this.superficieActual = col.suelo;
    if (col.impulso > 0) {
      this.vel.y = Math.sqrt(2 * 21 * col.impulso);
      this.enSuelo = false;
    }

    // Giro suave hacia la dirección de avance
    const velH = Math.hypot(this.vel.x, this.vel.z);
    if (ml > 0.05) {
      const targetYaw = Math.atan2(mx, mz);
      let diff = ((targetYaw - this.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1 - Math.exp(-12 * dt));
    }

    // Animación procedural de piernas/brazos + pisadas sincronizadas con el material real del terreno
    const p = this.personaje.userData.partes;
    if (this.enSuelo && velH > 0.35) {
      const prev = Math.floor(this.fasePaso / Math.PI);
      this.fasePaso += velH * dt * 1.45;
      const cur = Math.floor(this.fasePaso / Math.PI);
      const amp = Math.min(0.65, velH * 0.085);
      const s = Math.sin(this.fasePaso);
      p.piernaIzq.rotation.x = s * amp;
      p.piernaDer.rotation.x = -s * amp;
      p.brazoIzq.rotation.x = -s * amp * 0.8;
      p.brazoDer.rotation.x = s * amp * 0.8;
      p.cuerpo.position.y = Math.abs(Math.cos(this.fasePaso)) * 0.05;
      if (cur !== prev) {
        if (this.escena.audio && col.suelo) this.escena.audio.reproducirPaso(col.suelo.sonido, correr);
        if (this.escena.clima && col.suelo && (col.suelo.enAgua || correr)) {
          this.escena.clima.emitirEstela(this.pos.x, this.pos.y, this.pos.z, col.suelo.colorPolvo, col.suelo.enAgua ? 5 : 2, col.suelo.enAgua ? 1.8 : 0.9, 1.2);
        }
      }
    } else {
      const k = 1 - Math.exp(-10 * dt);
      p.piernaIzq.rotation.x *= (1 - k);
      p.piernaDer.rotation.x *= (1 - k);
      p.brazoIzq.rotation.x *= (1 - k);
      p.brazoDer.rotation.x *= (1 - k);
      p.cuerpo.position.y *= (1 - k);
    }

    this.personaje.position.copy(this.pos);
    this.personaje.rotation.set(0, this.yaw, 0);
  }

  _actualizarVehiculo(dt, sdk) {
    const gas = (this.teclas.has('w') || this.teclas.has('arrowup') ? 1 : 0);
    const freno = (this.teclas.has('s') || this.teclas.has('arrowdown') ? 1 : 0);
    const giro = (this.teclas.has('a') || this.teclas.has('arrowleft') ? 1 : 0) - (this.teclas.has('d') || this.teclas.has('arrowright') ? 1 : 0);
    const mano = this.teclas.has(' ');
    const turbo = this.teclas.has('shift');

    const sup = this.superficieActual || sdk.consultarPunto(this.pos.x, this.pos.z);
    const grip = sup.grip || 0.75;
    const rodadura = sup.rodadura || 0.15;

    // Descomponer velocidad en eje longitudinal y lateral del coche
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = fz, rz = -fx;
    let vFwd = this.vel.x * fx + this.vel.z * fz;
    let vLat = this.vel.x * rx + this.vel.z * rz;

    // Aceleración / freno / marcha atrás según agarre real de la superficie
    const empuje = (turbo ? 24 : 17.5) * (0.55 + 0.55 * grip);
    if (gas) vFwd += empuje * dt;
    if (freno) {
      if (vFwd > 1.2) vFwd = Math.max(0, vFwd - 28 * grip * dt);
      else vFwd -= 11 * dt;
    }
    if (mano) vFwd *= Math.exp(-5.5 * dt);

    // Resistencia de rodadura (barro/arena/agua frenan de verdad) + pendiente del terreno
    const pendFwd = -(sup.normal.x * fx + sup.normal.z * fz);
    vFwd -= pendFwd * 15 * dt;
    const arrastre = 0.25 + rodadura * 2.4 + (sup.enAgua ? 2.2 : 0);
    vFwd *= Math.exp(-arrastre * dt);
    vFwd = THREE.MathUtils.clamp(vFwd, -14, turbo ? 42 : 31);

    // Dirección suave sensible a la velocidad
    const targetVol = giro * 0.52;
    this.volante += (targetVol - this.volante) * (1 - Math.exp(-10 * dt));
    const factorDir = THREE.MathUtils.clamp(Math.abs(vFwd) / 6.5, 0, 1) * Math.sign(vFwd || 1);
    const tasaGiro = this.volante * 2.45 * factorDir * (0.6 + 0.45 * grip) / (1 + Math.abs(vFwd) * 0.03);
    this.yaw += tasaGiro * dt;

    // Agarre lateral (bajo en hielo/barro/grava → derrape realista)
    const gripLat = (mano ? 1.8 : 7.5) * grip;
    vLat *= Math.exp(-gripLat * dt);

    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
    const nrx = nfz, nrz = -nfx;
    this.vel.x = nfx * vFwd + nrx * vLat;
    this.vel.z = nfz * vFwd + nrz * vLat;
    this.vel.y -= 24 * dt;

    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    const col = sdk.resolverCapsula(this.pos, this.vel, { radio: 1.45, alto: 1.7, pasoAlto: 0.55 });
    this.enSuelo = col.enSuelo;
    this.superficieActual = col.suelo;

    // Orientar el chasis a la normal del terreno + balanceo de suspensión
    const p = this.vehiculo.userData.partes;
    const pitchTerreno = Math.asin(THREE.MathUtils.clamp(-(col.suelo.normal.x * nfx + col.suelo.normal.z * nfz), -0.6, 0.6));
    const rollTerreno = Math.asin(THREE.MathUtils.clamp(col.suelo.normal.x * nrx + col.suelo.normal.z * nrz, -0.6, 0.6));
    const kTilt = 1 - Math.exp(-9 * dt);
    this.vehiculo.position.copy(this.pos);
    this.vehiculo.rotation.order = 'YXZ';
    this.vehiculo.rotation.y = this.yaw;
    this.vehiculo.rotation.x += (pitchTerreno - this.vehiculo.rotation.x) * kTilt;
    this.vehiculo.rotation.z += (rollTerreno - this.vehiculo.rotation.z) * kTilt;

    // Balanceo de carrocería y luces de freno
    p.chasis.rotation.z += (THREE.MathUtils.clamp(vLat * 0.028, -0.14, 0.14) - p.chasis.rotation.z) * kTilt;
    p.chasis.rotation.x += (((freno ? 0.045 : 0) - (gas ? 0.03 : 0)) - p.chasis.rotation.x) * kTilt;
    p.matFreno.emissiveIntensity = (freno || mano) ? 2.4 : 0.45;

    // Giro de ruedas
    this.velRueda += (vFwd / 0.42) * dt;
    for (const r of p.ruedas) {
      r.giro.rotation.x = this.velRueda;
      if (r.delantera) r.pivote.rotation.y = this.volante;
    }

    // Cámara sigue suavemente detrás del coche si el usuario no arrastra
    if (!this._arrastre && Math.abs(vFwd) > 1.5) {
      let diff = ((this.yaw - this.camYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * (1 - Math.exp(-3.4 * dt));
    }

    // Estela de polvo o salpicaduras tras ruedas traseras
    this._tPolvo += dt;
    const derrape = Math.abs(vLat) > 2.2;
    if (this.enSuelo && (Math.abs(vFwd) > 5 || derrape) && this._tPolvo > 0.045 && this.escena.clima) {
      this._tPolvo = 0;
      const esSuelta = col.suelo.enAgua || ['tierra', 'grava', 'arena', 'barro', 'nieve', 'hierba', 'ceniza'].includes(col.suelo.superficie) || derrape;
      if (esSuelta) {
        for (const sx of [-0.95, 0.95]) {
          const wx = this.pos.x - nfx * 1.45 + nrx * sx;
          const wz = this.pos.z - nfz * 1.45 + nrz * sx;
          this.escena.clima.emitirEstela(wx, this.pos.y + 0.12, wz, col.suelo.colorPolvo, col.suelo.enAgua ? 3 : 2, col.suelo.enAgua ? 2.2 : 1.1, derrape ? 2.4 : 1.2);
        }
      }
    }

    // Audio de motor
    if (this.escena.audio) this.escena.audio.actualizarMotor(vFwd, !!gas);
  }

  _posicionarCamara(dt) {
    const dist = this.tipo === 'vehiculo' ? 8.2 : 5.2;
    const altObj = this.tipo === 'vehiculo' ? 1.7 : 1.5;
    const horiz = Math.cos(this.camPitch) * dist;
    const vert = Math.sin(this.camPitch) * dist;

    _camObj.set(
      this.pos.x - Math.sin(this.camYaw) * horiz,
      this.pos.y + altObj + vert,
      this.pos.z - Math.cos(this.camYaw) * horiz
    );

    // Evitar que la cámara se entierre bajo el terreno
    const sueloCam = window.Escenario.sueloEn(this.escena.esc, _camObj.x, _camObj.z) + 0.8;
    if (_camObj.y < sueloCam) _camObj.y = sueloCam;

    _camLook.set(this.pos.x, this.pos.y + altObj, this.pos.z);

    if (dt >= 0.99) {
      this.camara.position.copy(_camObj);
    } else {
      const k = 1 - Math.exp(-10 * dt);
      this.camara.position.lerp(_camObj, k);
    }
    this.camara.lookAt(_camLook);
  }

  // -------------------------------------------------------------------------
  // HUD inferior compacto (sin tapar el centro 3D, sin backdrop-filter)
  // -------------------------------------------------------------------------
  _crearHUD() {
    if (this._hud) this._hud.remove();
    const hud = document.createElement('div');
    hud.id = 'prueba-hud';
    hud.style.cssText = 'position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:35;display:flex;flex-direction:column;align-items:center;gap:6px;max-width:min(760px,94vw);pointer-events:none;font:13px/1.3 system-ui,sans-serif;';

    const banner = document.createElement('div');
    banner.className = 'prueba-banner';
    banner.style.cssText = 'display:none;background:rgba(16,26,38,0.94);border:1px solid #3fa7d6;color:#d6f0ff;padding:6px 14px;border-radius:8px;font-weight:600;white-space:nowrap;';

    const dock = document.createElement('div');
    dock.style.cssText = 'pointer-events:auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;background:rgba(15,19,26,0.92);border:1px solid #2f3a48;border-radius:12px;padding:7px 12px;color:#e6ebf2;box-shadow:0 8px 24px rgba(0,0,0,0.45);';

    const btnPie = document.createElement('button');
    btnPie.textContent = '🚶 A pie';
    btnPie.title = 'Cambiar a personaje (Tab)';
    btnPie.addEventListener('click', () => this.setTipo('personaje'));

    const btnCoche = document.createElement('button');
    btnCoche.textContent = '🚗 Vehículo';
    btnCoche.title = 'Cambiar a vehículo 4×4 (Tab)';
    btnCoche.addEventListener('click', () => this.setTipo('vehiculo'));

    const datos = document.createElement('div');
    datos.style.cssText = 'display:flex;gap:10px;align-items:center;font-variant-numeric:tabular-nums;color:#c9d3df;padding:0 4px;';
    datos.innerHTML = '<span data-k="vel">0 km/h</span><span>·</span><span data-k="sup">—</span><span>·</span><span data-k="alt">0 m</span>';

    const btnDebug = document.createElement('button');
    btnDebug.textContent = '🧊 Colisionadores';
    btnDebug.title = 'Ver colisionadores del SDK del mundo';
    btnDebug.addEventListener('click', () => this.setDebug(!this.verDebug));

    const btnAudio = document.createElement('button');
    btnAudio.title = 'Activar o silenciar audio ambiental y de superficie';
    btnAudio.addEventListener('click', () => {
      if (this.escena.audio) this.escena.audio.setActivo(!this.escena.audio.activo);
      this._refrescarBotonesHUD();
    });

    const btnSalir = document.createElement('button');
    btnSalir.textContent = '■ Detener';
    btnSalir.className = 'peligro';
    btnSalir.title = 'Volver al editor (Esc)';
    btnSalir.addEventListener('click', () => this.detener());

    dock.append(btnPie, btnCoche, datos, btnDebug, btnAudio, btnSalir);
    hud.append(banner, dock);
    (this.contenedor || document.body).appendChild(hud);
    this._hud = hud;
    this._refs = { banner, btnPie, btnCoche, btnDebug, btnAudio, vel: datos.querySelector('[data-k="vel"]'), sup: datos.querySelector('[data-k="sup"]'), alt: datos.querySelector('[data-k="alt"]') };
    this._refrescarBotonesHUD();
  }

  _refrescarBotonesHUD() {
    if (!this._refs) return;
    this._refs.btnPie.className = this.tipo === 'personaje' ? 'activa' : '';
    this._refs.btnCoche.className = this.tipo === 'vehiculo' ? 'activa' : '';
    this._refs.btnDebug.className = this.verDebug ? 'activa' : '';
    const on = !!(this.escena && this.escena.audio && this.escena.audio.activo);
    this._refs.btnAudio.textContent = on ? '🔊 Audio' : '🔇 Audio';
    this._refs.btnAudio.className = on ? 'activa' : '';
  }

  _refrescarBannerHUD() {
    if (!this._refs) return;
    const vis = this._tBanner > 0 && !!this._ultimoTrigger;
    this._refs.banner.style.display = vis ? 'block' : 'none';
    if (vis) this._refs.banner.textContent = this._ultimoTrigger;
  }

  _actualizarLecturasHUD() {
    if (!this._refs) return;
    const kmh = Math.round(Math.hypot(this.vel.x, this.vel.z) * 3.6);
    this._refs.vel.textContent = kmh + ' km/h';
    const s = this.superficieActual;
    if (s) {
      const gripPct = Math.round(s.grip * 100);
      this._refs.sup.textContent = `${s.nombreSuperficie} (${gripPct}% agarre)${s.enAgua ? ' · 💧' : ''}`;
      this._refs.alt.textContent = `${Math.round(this.pos.y)} m · ${Math.round(s.pendienteGrados)}°`;
    }
  }
}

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
    this.joy = { x: 0, y: 0, activo: false, id: null };
    this._tactilCorrer = false;
    this._tactilMano = false;
    this._tactilVisible = true;
    try {
      if (localStorage.getItem('escenarios.prueba.tactil') === '0') this._tactilVisible = false;
    } catch (e) { /* nada */ }
    this.luzNormal = true;
    this._horaOriginal = null;
    this.luzExplorador = new THREE.PointLight('#ffebd0', 0, 22, 1.55);
    this.luzExplorador.visible = false;
    this._arrastre = null;
    this._ultimoTrigger = '';
    this._tBanner = 0;
    this._puertaCercana = null;
    this._ultimoTxtPuerta = '';
    this._hud = null;
    this._tactilEl = null;
    this._desuscribir = null;

    this._onKeyDown = e => this._keyDown(e);
    this._onKeyUp = e => this._keyUp(e);
    this._onBlur = () => { this.teclas.clear(); this._resetTactil(); };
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
    this._tactilCorrer = false;
    this._puertaCercana = null;
    this._interactuable = null;
    this._ultimoTxtPuerta = '';
    this._tBendicion = 0;
    this._cdPortal = 0;
    this._resetTactil();

    if (!this.personaje.parent) this.escena.scene.add(this.personaje);
    if (!this.vehiculo.parent) this.escena.scene.add(this.vehiculo);
    if (!this.luzExplorador.parent) this.escena.scene.add(this.luzExplorador);
    this._horaOriginal = this.escena.hora;
    this._iluminacionOriginal = this.escena.getIluminacion ? this.escena.getIluminacion() : null;
    this.luzNormal = true;
    this._apoyoCueva = 0.0;
    this._panelLuzAbierto = false;
    this._aplicarLuzNormal();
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
    if (this.alAviso) this.alAviso('Modo Prueba activo · Ruleta táctil o WASD para mover · Arrastra para girar cámara · Tab a pie/4×4');
  }

  detener() {
    if (!this.activo) return;
    this.activo = false;
    this.teclas.clear();
    this._resetTactil();
    this._arrastre = null;
    this._puertaCercana = null;
    this._interactuable = null;
    this._ultimoTxtPuerta = '';
    this._tBendicion = 0;
    this._cdPortal = 0;

    this.personaje.visible = false;
    this.vehiculo.visible = false;
    this.luzExplorador.intensity = 0;
    this.luzExplorador.visible = false;
    if (this._iluminacionOriginal && this.escena && this.escena.setIluminacion) {
      this.escena.setIluminacion(this._iluminacionOriginal, { persistir: false });
      this._iluminacionOriginal = null;
    }
    if (this._horaOriginal != null && this.escena) {
      this.escena.setHora(this._horaOriginal);
      this._horaOriginal = null;
    }
    this._panelLuzAbierto = false;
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
    if (this._tactilEl) { this._tactilEl.remove(); this._tactilEl = null; }
    this._refs = null;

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

  _aplicarLuzNormal() {
    if (!this.escena) return;
    if (this.luzNormal) {
      const h = this._horaOriginal != null ? this._horaOriginal : this.escena.hora;
      if (h == null || h < 8.5 || h > 16.5) this.escena.setHora(11.5);
      this.luzExplorador.visible = this._apoyoCueva > 0.01;
    } else {
      if (this._iluminacionOriginal && this.escena.setIluminacion) {
        this.escena.setIluminacion(this._iluminacionOriginal, { persistir: false });
      }
      if (this._horaOriginal != null) this.escena.setHora(this._horaOriginal);
      this.luzExplorador.intensity = 0;
      this.luzExplorador.visible = false;
    }
    this._sincronizarPanelLuz();
  }

  setLuzNormal(v) {
    this.luzNormal = !!v;
    this._aplicarLuzNormal();
    this._refrescarBotonesHUD();
  }

  setPanelLuzAbierto(v) {
    this._panelLuzAbierto = !!v;
    if (this._refs && this._refs.panelLuz) {
      this._refs.panelLuz.hidden = !this._panelLuzAbierto;
      if (this._panelLuzAbierto) this._sincronizarPanelLuz();
    }
    this._refrescarBotonesHUD();
  }

  _sincronizarPanelLuz() {
    if (!this._refs || !this._refs.slHora || !this.escena) return;
    const h = this.escena.hora != null ? this.escena.hora : 12;
    const il = this.escena.getIluminacion ? this.escena.getIluminacion() : { exposicion: 1, intensidadAmbiente: 1 };
    const hh = Math.floor(h), mm = Math.round((h - hh) * 60) % 60;
    this._refs.slHora.value = h;
    this._refs.valHora.textContent = hh + ':' + String(mm).padStart(2, '0');
    this._refs.slExp.value = il.exposicion;
    this._refs.valExp.textContent = Math.round(il.exposicion * 100) + '%';
    this._refs.slAmb.value = il.intensidadAmbiente;
    this._refs.valAmb.textContent = Math.round(il.intensidadAmbiente * 100) + '%';
    this._refs.slLinterna.value = this._apoyoCueva;
    this._refs.valLinterna.textContent = this._apoyoCueva <= 0.01 ? '0% (solo puerta/antorchas)' : Math.round(this._apoyoCueva * 100) + '%';
  }

  _resetTactil() {
    this.joy.x = 0;
    this.joy.y = 0;
    this.joy.activo = false;
    this.joy.id = null;
    this._tactilMano = false;
    if (this._refs && this._refs.palanca) this._refs.palanca.style.transform = '';
    if (this._refs && this._refs.ruleta) this._refs.ruleta.classList.remove('activa');
    if (this._refs && this._refs.btnAccion1) this._refs.btnAccion1.classList.remove('activa');
  }

  setTactilVisible(v) {
    this._tactilVisible = !!v;
    try { localStorage.setItem('escenarios.prueba.tactil', this._tactilVisible ? '1' : '0'); } catch (e) { /* nada */ }
    if (!this._tactilVisible) this._resetTactil();
    if (this._tactilEl) this._tactilEl.hidden = !this._tactilVisible;
    this._refrescarBotonesHUD();
  }

  setTipo(t) {
    this.tipo = t === 'vehiculo' ? 'vehiculo' : 'personaje';
    this.vel.set(0, 0, 0);
    this.volante = 0;
    this._tactilMano = false;
    this._tactilCorrer = false;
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
    if (k === 'e') { e.preventDefault(); this._interactuarPuerta(); return; }
    if (k === ' ') { this.saltoBuf = 0.16; e.preventDefault(); }
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    this.teclas.add(k);
  }
  _keyUp(e) { this.teclas.delete(e.key.toLowerCase()); }
  _pointerDown(e) {
    if (!this.activo || this._arrastre) return;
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

    // Interacción, proximidad de runas y apertura automática de puertas monumentales
    this._actualizarPuertas();

    // Cámara suave con amortiguación exponencial
    this._posicionarCamara(dt);

    // Luz de apoyo graduable del explorador dentro de cuevas (0% = solo puerta y antorchas; 100% = inspección clara)
    if (this.luzExplorador) {
      const enCueva = !!(this.superficieActual && this.superficieActual.enCueva) ||
        !!(sdk.estaEnCueva && sdk.estaEnCueva(this.pos.x, this.pos.y + 0.8, this.pos.z, 2.2));
      this.luzExplorador.position.set(
        this.pos.x + Math.sin(this.camYaw) * 0.9,
        this.pos.y + (this.tipo === 'vehiculo' ? 2.8 : 2.3),
        this.pos.z + Math.cos(this.camYaw) * 0.9
      );
      const objInt = (enCueva && this._apoyoCueva > 0.01) ? (22.0 * this._apoyoCueva) : 0.0;
      const kLuz = 1 - Math.exp(-6 * dt);
      this.luzExplorador.intensity += (objInt - this.luzExplorador.intensity) * kLuz;
      this.luzExplorador.visible = this.luzExplorador.intensity > 0.05;
    }

    // Foco de sombras CSM alrededor del actor
    this.escena.setFoco(this.pos.x, this.pos.z, this.tipo === 'vehiculo' ? 110 : 70);

    if (this._tBendicion > 0) this._tBendicion = Math.max(0, this._tBendicion - dt);
    if (this._cdPortal > 0) this._cdPortal = Math.max(0, this._cdPortal - dt);

    // Telemetría compacta
    if (this._tBanner > 0) {
      this._tBanner = Math.max(0, this._tBanner - dt);
      if (this._tBanner === 0) this._refrescarBannerHUD();
    }
    this._actualizarLecturasHUD();
  }

  _actualizarPuertas() {
    if (!this.escena || !this.escena.objetos) return;
    let mejor = null; // { tipo, grp, wrap, txt, dist }
    let mejorDist = Infinity;

    for (const wrap of this.escena.objetos.values()) {
      const grp = wrap && wrap.children && wrap.children[0];
      if (!grp || !grp.userData) continue;
      const escS = wrap.scale ? wrap.scale.x : 1;
      const dx = this.pos.x - wrap.position.x;
      const dz = this.pos.z - wrap.position.z;
      const distXZ = Math.hypot(dx, dz);

      if (grp.userData.esPuertaMonumental && grp.userData.puertaEstado) {
        const est = grp.userData.puertaEstado;
        const dy = Math.abs((this.pos.y + 1.0) - (wrap.position.y + est.alto * 0.35));
        const radio = (est.radioInteraccion || 6.5) * escS;
        const dist = Math.hypot(distXZ, Math.max(0, dy - est.alto * 0.5));
        const prox = THREE.MathUtils.clamp(1 - (dist - 2.0) / Math.max(3.5, radio * 1.45), 0, 1);
        if (typeof grp.userData.setProximidad === 'function') grp.userData.setProximidad(prox);

        if (est.modoApertura === 'automatica') {
          if (dist < radio && !est.abierta) grp.userData.setAbierta(true, false);
          else if (dist > radio * 1.48 && est.abierta) grp.userData.setAbierta(false, false);
        } else if (est.modoApertura === 'manual' && dist < radio && dist < mejorDist) {
          const accion = est.abierta ? 'Cerrar' : 'Abrir';
          mejor = { tipo: 'puerta', grp, wrap, txt: `🚪 [E] ${accion} ${est.nombre || 'Puerta'}` };
          mejorDist = dist;
        }
      } else if (grp.userData.esPortalMagico && grp.userData.portalEstado) {
        const est = grp.userData.portalEstado;
        const dy = Math.abs(this.pos.y - wrap.position.y);
        const radio = (est.radioInteraccion || 4.0) * escS;
        const dist = Math.hypot(distXZ, Math.max(0, dy - 2.0));
        if (dist < radio && dist < mejorDist) {
          mejor = { tipo: 'portal', grp, wrap, txt: `🌀 [E] Teletransportar (${est.canal || 'santuario'})` };
          mejorDist = dist;
        }
      } else if (grp.userData.esCofreTesoro && grp.userData.cofreEstado) {
        const est = grp.userData.cofreEstado;
        const dy = Math.abs(this.pos.y - wrap.position.y);
        const radio = (est.radioInteraccion || 3.1) * escS;
        const dist = Math.hypot(distXZ, Math.max(0, dy - 1.2));
        if (dist < radio && dist < mejorDist) {
          const accion = est.abierto ? 'Cerrar' : 'Abrir';
          mejor = { tipo: 'cofre', grp, wrap, txt: `🧰 [E] ${accion} ${est.nombre || 'Cofre'}` };
          mejorDist = dist;
        }
      } else if (grp.userData.esMonolito && grp.userData.monolitoEstado) {
        const est = grp.userData.monolitoEstado;
        const dy = Math.abs(this.pos.y - wrap.position.y);
        const radio = (est.radioInteraccion || 4.2) * escS;
        const dist = Math.hypot(distXZ, Math.max(0, dy - 2.0));
        if (dist < radio && dist < mejorDist) {
          const verbo = est.estilo === 'fuente_antigua' ? 'Beber de' : 'Activar bendición ·';
          mejor = { tipo: 'monolito', grp, wrap, txt: `✨ [E] ${verbo} ${est.nombre || 'Monolito'}` };
          mejorDist = dist;
        }
      }
    }

    this._interactuable = mejor;
    this._puertaCercana = (mejor && mejor.tipo === 'puerta') ? mejor.grp : null;
    const btn = this._refs && this._refs.btnPuerta;
    if (!btn) return;
    if (mejor) {
      if (this._ultimoTxtPuerta !== mejor.txt) {
        btn.textContent = mejor.txt;
        this._ultimoTxtPuerta = mejor.txt;
      }
      if (btn.hidden) btn.hidden = false;
    } else if (!btn.hidden) {
      btn.hidden = true;
      this._ultimoTxtPuerta = '';
    }
  }

  _interactuarPuerta() {
    const it = this._interactuable;
    if (!it || !it.grp || !it.grp.userData) return;

    if (it.tipo === 'puerta') {
      const est = it.grp.userData.puertaEstado;
      if (!est || est.modoApertura === 'cerrada' || typeof it.grp.userData.alternar !== 'function') return;
      it.grp.userData.alternar();
      this._ultimoTrigger = `🚪 ${est.abierta ? 'Abriendo' : 'Cerrando'} ${est.nombre || 'Puerta monumental'}`;
      this._tBanner = 2.2;
    } else if (it.tipo === 'cofre') {
      const est = it.grp.userData.cofreEstado;
      if (typeof it.grp.userData.alternar !== 'function') return;
      const abierto = it.grp.userData.alternar();
      const etqBotin = est && est.botin === 'gemas' ? 'gemas arcanas' : (est && est.botin === 'reliquia' ? 'reliquia dorada' : 'oro y rubíes');
      this._ultimoTrigger = abierto
        ? `🧰 ¡${(est && est.nombre) || 'Cofre'} abierto! Hallaste ${etqBotin}`
        : `🧰 ${(est && est.nombre) || 'Cofre'} cerrado`;
      this._tBanner = 2.8;
    } else if (it.tipo === 'monolito') {
      const est = it.grp.userData.monolitoEstado;
      if (typeof it.grp.userData.activarBendicion === 'function') it.grp.userData.activarBendicion();
      this._tBendicion = 15.0;
      this._ultimoTrigger = `✨ Bendición de ${(est && est.nombre) || 'Monolito'} (+35% velocidad y salto · 15 s)`;
      this._tBanner = 3.2;
    } else if (it.tipo === 'portal') {
      if (this._cdPortal > 0) return;
      const est = it.grp.userData.portalEstado;
      const canal = (est && est.canal) || 'santuario';
      let destino = null;
      let fallback = null;
      for (const wrap of this.escena.objetos.values()) {
        const gDest = wrap && wrap.children && wrap.children[0];
        if (!gDest || !gDest.userData || !gDest.userData.esPortalMagico || gDest === it.grp) continue;
        const eDest = gDest.userData.portalEstado;
        if (eDest && eDest.canal === canal) { destino = { wrap, grp: gDest, est: eDest }; break; }
        if (!fallback) fallback = { wrap, grp: gDest, est: eDest };
      }
      const dest = destino || fallback;
      if (!dest) {
        this._ultimoTrigger = `🌀 Portal "${canal}" sin pareja: coloca otro portal con el mismo canal`;
        this._tBanner = 3.0;
      } else {
        const rot = dest.wrap.rotation ? dest.wrap.rotation.y : 0;
        const distSalida = 3.0;
        const tx = dest.wrap.position.x + Math.sin(rot) * distSalida;
        const tz = dest.wrap.position.z + Math.cos(rot) * distSalida;
        const sdk = this.escena.sdk;
        const ty = sdk && sdk.sueloEn ? sdk.sueloEn(tx, tz, dest.wrap.position.y + 4).y : dest.wrap.position.y;
        this.pos.set(tx, ty + 0.15, tz);
        this.vel.set(0, 0, 0);
        this.yaw = rot;
        this.camYaw = rot;
        this._cdPortal = 0.9;
        if (typeof it.grp.userData.activarPulso === 'function') it.grp.userData.activarPulso();
        if (typeof dest.grp.userData.activarPulso === 'function') dest.grp.userData.activarPulso();
        this._ultimoTrigger = `🌀 Teletransportado a ${(dest.est && dest.est.nombre) || 'Portal destino'} (${canal})`;
        this._tBanner = 2.8;
      }
    }

    this._refrescarBannerHUD();
    this._ultimoTxtPuerta = '';
    this._actualizarPuertas();
  }

  _actualizarPersonaje(dt, sdk) {
    const keyFwd = (this.teclas.has('w') || this.teclas.has('arrowup') ? 1 : 0) - (this.teclas.has('s') || this.teclas.has('arrowdown') ? 1 : 0);
    const keyLat = (this.teclas.has('d') || this.teclas.has('arrowright') ? 1 : 0) - (this.teclas.has('a') || this.teclas.has('arrowleft') ? 1 : 0);
    const fwd = THREE.MathUtils.clamp(keyFwd - this.joy.y, -1, 1);
    const lat = THREE.MathUtils.clamp(keyLat + this.joy.x, -1, 1);
    const correr = this.teclas.has('shift') || this._tactilCorrer;

    // Dirección en el plano XZ respecto a camYaw (camYaw 0 mira hacia +Z)
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const rx = -fz, rz = fx;
    let mx = fx * fwd + rx * lat, mz = fz * fwd + rz * lat;
    const ml = Math.hypot(mx, mz);
    const mag = Math.min(1, ml);
    if (ml > 1e-4) { mx /= ml; mz /= ml; }

    const sup = this.superficieActual;
    const modAgua = (sup && sup.enAgua) ? Math.max(0.45, 1 - sup.profundidadAgua * 0.35) : 1;
    const modBendVel = this._tBendicion > 0 ? 1.35 : 1.0;
    const velMax = (correr ? 10.5 : 5.6) * modAgua * modBendVel * mag;
    const grip = sup ? sup.grip : 0.85;
    const acel = (this.enSuelo ? 18 * grip : 6);

    const kVel = 1 - Math.exp(-acel * dt);
    this.vel.x += (mx * velMax - this.vel.x) * kVel;
    this.vel.z += (mz * velMax - this.vel.z) * kVel;

    // Salto con coyote-time y buffer
    if (this.enSuelo) this.coyote = 0.14; else this.coyote = Math.max(0, this.coyote - dt);
    if (this.saltoBuf > 0) this.saltoBuf = Math.max(0, this.saltoBuf - dt);
    if (this.saltoBuf > 0 && this.coyote > 0) {
      this.vel.y = 8.4 * (this._tBendicion > 0 ? 1.18 : 1.0);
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
    const keyGas = (this.teclas.has('w') || this.teclas.has('arrowup') ? 1 : 0);
    const keyFreno = (this.teclas.has('s') || this.teclas.has('arrowdown') ? 1 : 0);
    const keyGiro = (this.teclas.has('a') || this.teclas.has('arrowleft') ? 1 : 0) - (this.teclas.has('d') || this.teclas.has('arrowright') ? 1 : 0);
    const joyGas = this.joy.activo && this.joy.y < -0.10 ? Math.min(1, (-this.joy.y - 0.10) / 0.90) : 0;
    const joyFreno = this.joy.activo && this.joy.y > 0.12 ? Math.min(1, (this.joy.y - 0.12) / 0.88) : 0;
    const gas = Math.max(keyGas, joyGas);
    const freno = Math.max(keyFreno, joyFreno);
    const giro = THREE.MathUtils.clamp(keyGiro - this.joy.x, -1, 1);
    const mano = this.teclas.has(' ') || this._tactilMano;
    const turbo = this.teclas.has('shift') || this._tactilCorrer;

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
    if (gas > 0) vFwd += empuje * gas * dt;
    if (freno > 0) {
      if (vFwd > 1.2) vFwd = Math.max(0, vFwd - 28 * grip * freno * dt);
      else vFwd -= 11 * freno * dt;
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
    const sdk = this.escena && this.escena.sdk;
    const enCuevaJug = sdk && sdk.estaEnCueva ? sdk.estaEnCueva(this.pos.x, this.pos.y + 0.6, this.pos.z, 1.8) : null;
    const dist = enCuevaJug
      ? (this.tipo === 'vehiculo' ? 5.0 : 3.2)
      : (this.tipo === 'vehiculo' ? 8.2 : 5.2);
    const altObj = enCuevaJug
      ? (this.tipo === 'vehiculo' ? 1.45 : 1.35)
      : (this.tipo === 'vehiculo' ? 1.7 : 1.5);
    const pitchUso = enCuevaJug ? THREE.MathUtils.clamp(this.camPitch, -0.25, 0.36) : this.camPitch;
    const horiz = Math.cos(pitchUso) * dist;
    const vert = Math.sin(pitchUso) * dist;

    _camObj.set(
      this.pos.x - Math.sin(this.camYaw) * horiz,
      this.pos.y + altObj + vert,
      this.pos.z - Math.cos(this.camYaw) * horiz
    );

    const enCuevaCam = sdk && sdk.estaEnCueva ? sdk.estaEnCueva(_camObj.x, _camObj.y, _camObj.z, 2.2) : null;
    if (enCuevaCam) {
      // Mantener la cámara dentro de las paredes y bóveda de la cueva, nunca sobre la montaña
      const q = enCuevaCam.q;
      const limCam = Math.max(0.4, q.halfW - 0.55);
      if (q.sDist >= 0.6 && q.dist > limCam) {
        const inv = 1 / Math.max(1e-4, q.dist);
        _camObj.x = q.px + (_camObj.x - q.px) * inv * limCam;
        _camObj.z = q.pz + (_camObj.z - q.pz) * inv * limCam;
      }
      _camObj.y = THREE.MathUtils.clamp(_camObj.y, enCuevaCam.ySuelo + 0.55, Math.max(enCuevaCam.ySuelo + 1.1, enCuevaCam.yTecho - 0.42));
    } else if (enCuevaJug) {
      // Cruzando el umbral de la boca: no subir por el acantilado que corona el portal
      const sueloCam = window.Escenario.sueloEn(this.escena.esc, _camObj.x, _camObj.z) + 0.65;
      if (sueloCam < enCuevaJug.yTecho + 1.2) {
        if (_camObj.y < sueloCam) _camObj.y = sueloCam;
      } else {
        _camObj.y = THREE.MathUtils.clamp(_camObj.y, enCuevaJug.ySuelo + 0.65, Math.max(enCuevaJug.ySuelo + 1.2, enCuevaJug.yTecho - 0.35));
      }
    } else {
      // Exterior: evitar que la cámara se entierre bajo el terreno
      const sueloCam = window.Escenario.sueloEn(this.escena.esc, _camObj.x, _camObj.z) + 0.8;
      if (_camObj.y < sueloCam) _camObj.y = sueloCam;
    }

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
  // HUD compacto + Ruleta táctil analógica y botones de acción
  // -------------------------------------------------------------------------
  _crearHUD() {
    if (this._hud) this._hud.remove();
    if (this._tactilEl) this._tactilEl.remove();
    const padre = this.contenedor || document.body;

    const hud = document.createElement('div');
    hud.id = 'prueba-hud';

    const banner = document.createElement('div');
    banner.className = 'prueba-banner';

    const btnPuerta = document.createElement('button');
    btnPuerta.type = 'button';
    btnPuerta.className = 'prueba-puerta-btn';
    btnPuerta.hidden = true;
    btnPuerta.addEventListener('pointerdown', e => e.stopPropagation());
    btnPuerta.addEventListener('click', e => {
      e.stopPropagation();
      this._interactuarPuerta();
    });

    const dock = document.createElement('div');
    dock.className = 'prueba-dock';

    const btnPie = document.createElement('button');
    btnPie.textContent = '🚶 A pie';
    btnPie.title = 'Cambiar a personaje (Tab)';
    btnPie.addEventListener('click', () => this.setTipo('personaje'));

    const btnCoche = document.createElement('button');
    btnCoche.textContent = '🚗 Vehículo';
    btnCoche.title = 'Cambiar a vehículo 4×4 (Tab)';
    btnCoche.addEventListener('click', () => this.setTipo('vehiculo'));

    const datos = document.createElement('div');
    datos.className = 'prueba-datos';
    datos.innerHTML = '<span data-k="vel">0 km/h</span><span>·</span><span data-k="sup">—</span><span>·</span><span data-k="alt">0 m</span>';

    const btnRuleta = document.createElement('button');
    btnRuleta.textContent = '🕹 Ruleta';
    btnRuleta.title = 'Mostrar u ocultar la ruleta táctil y botones en pantalla';
    btnRuleta.addEventListener('click', () => this.setTactilVisible(!this._tactilVisible));

    const btnLuz = document.createElement('button');
    btnLuz.textContent = '☀ Luz';
    btnLuz.title = 'Graduar iluminación en vivo (hora, brillo, ambiente y luz en cuevas)';
    btnLuz.addEventListener('click', () => this.setPanelLuzAbierto(!this._panelLuzAbierto));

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

    // Panel compacto desplegable de graduación de iluminación en vivo
    const panelLuz = document.createElement('div');
    panelLuz.className = 'prueba-luz-panel';
    panelLuz.hidden = !this._panelLuzAbierto;
    const detenerProp = e => e.stopPropagation();
    panelLuz.addEventListener('pointerdown', detenerProp);
    panelLuz.addEventListener('pointermove', detenerProp);

    const crearFilaLuz = (etiqueta, min, max, step, valInit, onInput) => {
      const fila = document.createElement('div');
      fila.className = 'prueba-luz-fila';
      const lab = document.createElement('label');
      lab.textContent = etiqueta;
      const val = document.createElement('span');
      val.className = 'val';
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(valInit);
      inp.addEventListener('input', () => onInput(parseFloat(inp.value)));
      fila.append(lab, val, inp);
      return { fila, inp, val };
    };

    const fHora = crearFilaLuz('Hora del día', 0, 24, 0.2, this.escena.hora || 11.5, v => {
      this.escena.setHora(v);
      this._sincronizarPanelLuz();
    });
    const fExp = crearFilaLuz('Brillo general', 0.35, 1.9, 0.05, 1.0, v => {
      if (this.escena.setIluminacion) this.escena.setIluminacion({ exposicion: v }, { persistir: false });
      this._sincronizarPanelLuz();
    });
    const fAmb = crearFilaLuz('Luz ambiental', 0, 2.0, 0.05, 1.0, v => {
      if (this.escena.setIluminacion) this.escena.setIluminacion({ intensidadAmbiente: v }, { persistir: false });
      this._sincronizarPanelLuz();
    });
    const fLint = crearFilaLuz('Apoyo en cuevas', 0, 1.0, 0.05, this._apoyoCueva, v => {
      this._apoyoCueva = v;
      this._sincronizarPanelLuz();
    });

    const filaPre = document.createElement('div');
    filaPre.className = 'prueba-luz-presets';
    const mkPre = (txt, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = txt;
      b.addEventListener('click', fn);
      return b;
    };
    filaPre.append(
      mkPre('🔥 Solo puerta y antorchas', () => {
        this._apoyoCueva = 0;
        if (this.escena.setIluminacion) this.escena.setIluminacion({ exposicion: 1.0, intensidadAmbiente: 1.0 }, { persistir: false });
        if ((this.escena.hora || 0) < 8.5 || (this.escena.hora || 0) > 16.5) this.escena.setHora(11.5);
        this._sincronizarPanelLuz();
      }),
      mkPre('☀ Día claro', () => {
        this._apoyoCueva = 0.45;
        if (this.escena.setIluminacion) this.escena.setIluminacion({ exposicion: 1.1, intensidadAmbiente: 1.15 }, { persistir: false });
        this.escena.setHora(12.0);
        this._sincronizarPanelLuz();
      }),
      mkPre('↺ Escena', () => {
        this._apoyoCueva = 0;
        if (this._iluminacionOriginal && this.escena.setIluminacion) this.escena.setIluminacion(this._iluminacionOriginal, { persistir: false });
        if (this._horaOriginal != null) this.escena.setHora(this._horaOriginal);
        this._sincronizarPanelLuz();
      })
    );
    panelLuz.append(fHora.fila, fExp.fila, fAmb.fila, fLint.fila, filaPre);

    dock.append(btnPie, btnCoche, datos, btnRuleta, btnLuz, btnDebug, btnAudio, btnSalir);
    hud.append(banner, btnPuerta, panelLuz, dock);
    padre.appendChild(hud);
    this._hud = hud;

    // Capa de controles táctiles: ruleta analógica a la izquierda + acciones a la derecha
    const tactil = document.createElement('div');
    tactil.id = 'prueba-tactil';
    tactil.hidden = !this._tactilVisible;

    const ruleta = document.createElement('div');
    ruleta.className = 'prueba-ruleta';
    ruleta.setAttribute('aria-label', 'Ruleta táctil de movimiento');
    ruleta.innerHTML = '<span class="marca n">▲</span><span class="marca s">▼</span><span class="marca o">◄</span><span class="marca e">►</span>';
    const palanca = document.createElement('div');
    palanca.className = 'prueba-palanca';
    ruleta.appendChild(palanca);

    const moverRuleta = e => {
      const r = ruleta.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      const R = Math.max(20, r.width * 0.44);
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      palanca.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      const nx = dx / R;
      const ny = dy / R;
      const mag = Math.hypot(nx, ny);
      if (mag < 0.08) {
        this.joy.x = 0;
        this.joy.y = 0;
      } else {
        const esc = (mag - 0.08) / 0.92;
        this.joy.x = (nx / mag) * esc;
        this.joy.y = (ny / mag) * esc;
      }
      this.joy.activo = true;
    };

    ruleta.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      this.joy.id = e.pointerId;
      try { ruleta.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
      ruleta.classList.add('activa');
      moverRuleta(e);
    });
    ruleta.addEventListener('pointermove', e => {
      if (e.pointerId !== this.joy.id) return;
      e.preventDefault();
      e.stopPropagation();
      moverRuleta(e);
    });
    const soltarRuleta = e => {
      if (e.pointerId !== this.joy.id) return;
      e.stopPropagation();
      this.joy.id = null;
      this.joy.x = 0;
      this.joy.y = 0;
      this.joy.activo = false;
      palanca.style.transform = '';
      ruleta.classList.remove('activa');
    };
    ruleta.addEventListener('pointerup', soltarRuleta);
    ruleta.addEventListener('pointercancel', soltarRuleta);
    ruleta.addEventListener('contextmenu', e => e.preventDefault());

    // Botones de acción en esquina inferior derecha (Saltar/Correr a pie · Freno/Turbo en 4×4)
    const acciones = document.createElement('div');
    acciones.className = 'prueba-acciones';

    const btnAccion2 = document.createElement('button');
    btnAccion2.type = 'button';
    btnAccion2.className = 'prueba-accion-btn';
    btnAccion2.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      this._tactilCorrer = !this._tactilCorrer;
      this._refrescarBotonesHUD();
    });
    btnAccion2.addEventListener('contextmenu', e => e.preventDefault());

    const btnAccion1 = document.createElement('button');
    btnAccion1.type = 'button';
    btnAccion1.className = 'prueba-accion-btn';
    let idAcc1 = null;
    btnAccion1.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      idAcc1 = e.pointerId;
      try { btnAccion1.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
      btnAccion1.classList.add('activa');
      if (this.tipo === 'personaje') this.saltoBuf = 0.16;
      else this._tactilMano = true;
    });
    const soltarAcc1 = e => {
      if (e.pointerId !== idAcc1) return;
      e.stopPropagation();
      idAcc1 = null;
      this._tactilMano = false;
      btnAccion1.classList.remove('activa');
    };
    btnAccion1.addEventListener('pointerup', soltarAcc1);
    btnAccion1.addEventListener('pointercancel', soltarAcc1);
    btnAccion1.addEventListener('contextmenu', e => e.preventDefault());

    acciones.append(btnAccion2, btnAccion1);
    tactil.append(ruleta, acciones);
    padre.appendChild(tactil);
    this._tactilEl = tactil;

    this._refs = {
      banner, btnPuerta, panelLuz, btnPie, btnCoche, btnRuleta, btnLuz, btnDebug, btnAudio,
      slHora: fHora.inp, valHora: fHora.val,
      slExp: fExp.inp, valExp: fExp.val,
      slAmb: fAmb.inp, valAmb: fAmb.val,
      slLinterna: fLint.inp, valLinterna: fLint.val,
      ruleta, palanca, btnAccion1, btnAccion2,
      vel: datos.querySelector('[data-k="vel"]'),
      sup: datos.querySelector('[data-k="sup"]'),
      alt: datos.querySelector('[data-k="alt"]')
    };
    this._sincronizarPanelLuz();
    this._refrescarBotonesHUD();
  }

  _refrescarBotonesHUD() {
    if (!this._refs) return;
    this._refs.btnPie.className = this.tipo === 'personaje' ? 'activa' : '';
    this._refs.btnCoche.className = this.tipo === 'vehiculo' ? 'activa' : '';
    this._refs.btnRuleta.className = this._tactilVisible ? 'activa' : '';
    if (this._refs.btnLuz) {
      this._refs.btnLuz.className = this._panelLuzAbierto ? 'activa' : '';
      this._refs.btnLuz.textContent = '☀ Luz';
    }
    this._refs.btnDebug.className = this.verDebug ? 'activa' : '';
    const on = !!(this.escena && this.escena.audio && this.escena.audio.activo);
    this._refs.btnAudio.textContent = on ? '🔊 Audio' : '🔇 Audio';
    this._refs.btnAudio.className = on ? 'activa' : '';
    if (this._refs.btnAccion1) {
      this._refs.btnAccion1.innerHTML = this.tipo === 'personaje'
        ? '⬆<small>Saltar</small>'
        : '🛑<small>Freno</small>';
    }
    if (this._refs.btnAccion2) {
      this._refs.btnAccion2.innerHTML = this.tipo === 'personaje'
        ? '🏃<small>Correr</small>'
        : '🔥<small>Turbo</small>';
      this._refs.btnAccion2.classList.toggle('activa', this._tactilCorrer);
    }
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

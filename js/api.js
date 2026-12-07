// API pública unificada (window.MundoAPI) para controlar el Creador y Visor de Escenarios 3D
// desde scripts, consolas, integraciones de juegos o herramientas externas.
import { PRESETS_EZ_TREE, crearArbolEzGroup } from './arboles-ez.js';

export const API_VERSION = '2.0.0';

/**
 * Construye el catálogo completo de capacidades del motor a partir de window.Escenario.
 */
export function obtenerCapacidades(E) {
  if (!E) return null;
  const plantillas = Object.values(E.PLANTILLAS || {}).map(p => ({
    id: p.id, nombre: p.nombre, icono: p.icono || '', desc: p.desc || '',
    tam: p.tam || (p.fijo && p.fijo.tam) || 512, bioma: p.bioma || 'templado'
  }));
  const tipos = Object.values(E.TIPOS || {}).map(t => ({
    id: t.id, nombre: t.nombre, icono: t.icono || '', grupo: t.grupo || 'otros',
    forma: t.forma || 'punto', props: t.props || {},
    campos: (t.campos || []).map(c => ({ clave: c.k, nombre: c.n, tipo: c.t }))
  }));
  const especiesArboles = (E.ESPECIES || []).map(([id, nombre]) => {
    const glb = (E.ARBOLES_GLB && E.ARBOLES_GLB[id]) || (E.ARBOLES_EZ && E.ARBOLES_EZ[id]);
    return {
      id,
      nombre,
      motor: glb ? (glb.ezTree ? 'ez-tree' : 'glb') : (id === 'mixto' ? 'bioma' : 'procedural-sencillo'),
      altoDefecto: glb ? glb.alto : 10
    };
  });
  return {
    version: API_VERSION,
    formato: E.FORMATO,
    versionFormato: E.VERSION,
    plantillas,
    tiposElementos: tipos,
    especiesArboles,
    presetsEzTree: Object.keys(PRESETS_EZ_TREE),
    biomas: Object.keys(E.BIOMAS || {}),
    materialesTerreno: E.MATERIALES || [],
    rocasPared: E.ROCAS_PARED || [],
    tiposTerreno: E.TIPOS_TERRENO || [],
    tiposCamino: E.TIPOS_CAMINO || [],
    climas: E.CLIMAS || [],
    praderaAuto: ['hierba', 'flores', 'hierbaAlta', 'juncos', 'trigo', 'bambu'],
    interaccionesModoPrueba: [
      'puerta_monumental (abrir/cerrar con [E])',
      'portal_magico (teletransporte enlazado por canal con [E])',
      'cofre_tesoro (abrir y recoger botín con [E])',
      'monolito / fuente_antigua / estatua_guardian (bendición de velocidad y salto con [E])'
    ]
  };
}

/**
 * Crea y registra la fachada `window.MundoAPI` conectada al estado vivo del editor o del visor.
 */
export function crearMundoAPI(ctx) {
  const E = ctx.E || (typeof window !== 'undefined' ? window.Escenario : null);
  const A = ctx.A || (typeof window !== 'undefined' ? window.Almacen : null);
  const getEsc = () => (typeof ctx.getEsc === 'function' ? ctx.getEsc() : ctx.esc);
  const getEscena = () => (typeof ctx.getEscena === 'function' ? ctx.getEscena() : ctx.escena);

  const api = {
    version: API_VERSION,
    modo: ctx.modo || 'editor',

    capacidades() {
      return obtenerCapacidades(E);
    },

    escenario: {
      actual: () => getEsc(),
      plantillas: () => Object.values((E && E.PLANTILLAS) || {}),
      tipos: () => Object.values((E && E.TIPOS) || {}),
      crear(opts) {
        const nuevo = E.crear(opts || {});
        if (ctx.abrir) ctx.abrir(nuevo);
        return nuevo;
      },
      cargar(json) {
        const obj = typeof json === 'string' ? JSON.parse(json) : json;
        const { escenario } = E.deserializar(obj);
        if (ctx.abrir) ctx.abrir(escenario);
        return escenario;
      },
      exportar(opts) {
        const esc = getEsc();
        if (!esc) return null;
        return E.serializar(esc, opts);
      },
      async guardar() {
        if (ctx.guardar) return ctx.guardar();
        const esc = getEsc();
        if (A && esc) return A.guardarEscenario(E.serializar(esc));
        return null;
      },
      async listarGuardados() {
        return A ? A.listar() : [];
      }
    },

    terreno: {
      alturaEn: (x, z) => E.alturaEn(getEsc(), x, z),
      pendienteEn: (x, z) => E.pendienteEn(getEsc(), x, z),
      materialEn: (x, z) => E.materialEn(getEsc(), x, z),
      vegetacionEn: (x, z) => E.vegetacionEn(getEsc(), x, z),
      esculpir(opts) {
        const esc = getEsc();
        E.esculpir(esc, opts);
        const s = getEscena();
        if (s) s.actualizarTerreno();
        return true;
      },
      pintar(opts) {
        const esc = getEsc();
        E.pintar(esc, opts);
        const s = getEscena();
        if (s) s.actualizarTerreno();
        return true;
      },
      pintarVegetacion(opts) {
        const esc = getEsc();
        E.pintarVegetacion(esc, opts);
        const s = getEscena();
        if (s && s.pradera) s.pradera.invalidar();
        return true;
      },
      configurarPraderaAuto(cfg) {
        const esc = getEsc();
        if (!esc) return null;
        esc.terreno.praderaAuto = Object.assign(
          { hierba: true, flores: true, hierbaAlta: true, juncos: true, trigo: false, bambu: false },
          esc.terreno.praderaAuto || {},
          cfg || {}
        );
        const s = getEscena();
        if (s && s.pradera) s.pradera.invalidar();
        return esc.terreno.praderaAuto;
      },
      generar(opts) {
        const esc = getEsc();
        E.generarTerreno(esc, opts || {});
        const s = getEscena();
        if (s) s.construir(esc);
        return true;
      },
      reconstruir() {
        const esc = getEsc(), s = getEscena();
        if (esc && s) s.construir(esc);
      }
    },

    elementos: {
      listar(filtro) {
        const esc = getEsc();
        if (!esc) return [];
        if (!filtro) return esc.elementos.slice();
        if (typeof filtro === 'string') return esc.elementos.filter(el => el.tipo === filtro);
        if (typeof filtro === 'function') return esc.elementos.filter(filtro);
        return esc.elementos.slice();
      },
      obtener(id) {
        const esc = getEsc();
        return esc ? esc.elementos.find(el => el.id === id) || null : null;
      },
      crear(tipo, x, z, props) {
        const esc = getEsc();
        const el = E.crearElemento(esc, tipo, x, z, props || {});
        const s = getEscena();
        if (s) {
          s.actualizarElemento(el);
          if (s.sdk) s.sdk.reconstruir();
        }
        return el;
      },
      actualizar(id, cambios) {
        const el = api.elementos.obtener(id);
        if (!el) return null;
        if (cambios) {
          for (const [k, v] of Object.entries(cambios)) {
            if (k === 'props' && v && typeof v === 'object') Object.assign(el.props, v);
            else el[k] = v;
          }
        }
        const s = getEscena();
        if (s) {
          s.actualizarElemento(el);
          if (s.sdk) s.sdk.reconstruir();
        }
        return el;
      },
      eliminar(id) {
        const esc = getEsc();
        if (!esc) return false;
        const idx = esc.elementos.findIndex(el => el.id === id);
        if (idx < 0) return false;
        esc.elementos.splice(idx, 1);
        const s = getEscena();
        if (s) {
          s.quitarElemento(id);
          if (s.sdk) s.sdk.reconstruir();
        }
        return true;
      },
      seleccionar(id) {
        if (ctx.seleccionar) ctx.seleccionar(id || null);
      },
      enfocar(id) {
        const el = typeof id === 'string' ? api.elementos.obtener(id) : id;
        if (el && ctx.enfocar) ctx.enfocar(el);
      }
    },

    caminos: {
      listar: () => (getEsc()?.caminos || []).slice(),
      crear(opts) {
        const esc = getEsc();
        const c = E.crearCamino(esc, opts || {});
        const s = getEscena();
        if (s) s.reconstruirCaminos();
        return c;
      },
      muestrear: (camino, paso) => E.muestrearCamino(camino, paso || 2),
      ajustarTerreno(camino, opts) {
        const esc = getEsc();
        E.ajustarTerrenoACamino(esc, camino, opts || {});
        const s = getEscena();
        if (s) { s.actualizarTerreno(); s.reconstruirCaminos(); }
      },
      puentesNaturales(opts) {
        const esc = getEsc();
        const rng = E.crearAzar((opts && opts.semilla) || 42);
        const creados = E.colocarPuentesNaturales(esc, rng, opts || {});
        const s = getEscena();
        if (s) s.reconstruirElementos();
        return creados;
      }
    },

    ambiente: {
      obtener: () => getEsc()?.ambiente || null,
      configurar(opts) {
        const esc = getEsc();
        if (!esc || !opts) return null;
        Object.assign(esc.ambiente, opts);
        const s = getEscena();
        if (s) s.aplicarAmbiente();
        return esc.ambiente;
      }
    },

    fotorrealismo: {
      estado: () => getEscena()?.fotorrealismo?.estado?.() || null,
      activar(activo) {
        const s = getEscena();
        if (s && s.setFotorrealismo) s.setFotorrealismo(activo !== false);
        return api.fotorrealismo.estado();
      },
      configurar(opts) {
        const s = getEscena();
        if (s && s.setFotorrealismo) s.setFotorrealismo(opts);
        return api.fotorrealismo.estado();
      },
      compararDividido(activo, fraccion) {
        const s = getEscena();
        if (s && s.setComparadorDividido) s.setComparadorDividido(!!activo, fraccion);
      }
    },

    camara: {
      obtener() {
        const cam = ctx.camara, orb = ctx.orbita;
        if (!cam) return null;
        return {
          posicion: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
          objetivo: orb ? { x: orb.target.x, y: orb.target.y, z: orb.target.z } : null,
          fov: cam.fov
        };
      },
      mover(pos, objetivo) {
        const cam = ctx.camara, orb = ctx.orbita;
        if (!cam) return false;
        if (pos) cam.position.set(pos.x, pos.y, pos.z);
        if (objetivo && orb) { orb.target.set(objetivo.x, objetivo.y, objetivo.z); orb.update(); }
        return true;
      },
      capturaPNG() {
        const s = getEscena();
        if (!s || !s.renderer) return null;
        if (ctx.camara) s.render(ctx.camara);
        return s.renderer.domElement.toDataURL('image/png');
      }
    },

    juego: {
      sdk: () => getEscena()?.sdk || null,
      entrarModoPrueba(modo) {
        if (ctx.alternarPrueba && !ctx.prueba?.activo) ctx.alternarPrueba(modo);
        else if (ctx.usarModo) ctx.usarModo('prueba');
      },
      salirModoPrueba() {
        if (ctx.alternarPrueba && ctx.prueba?.activo) ctx.alternarPrueba();
        else if (ctx.usarModo) ctx.usarModo('orbita');
      },
      consultarPunto(x, z) {
        const sdk = getEscena()?.sdk;
        return sdk ? sdk.consultarPunto(x, z) : null;
      },
      raycast(origen, dir, maxDist) {
        const sdk = getEscena()?.sdk;
        return sdk ? sdk.raycast(origen, dir, maxDist) : null;
      },
      puertas() {
        const esc = getEsc();
        return esc ? esc.elementos.filter(el => el.tipo === 'puerta_monumental') : [];
      },
      alternarPuerta(id) {
        const el = api.elementos.obtener(id);
        if (!el || el.tipo !== 'puerta_monumental') return false;
        el.props.abierta = !el.props.abierta;
        const s = getEscena();
        if (s && s.alternarPuertaMonumental) s.alternarPuertaMonumental(id, el.props.abierta);
        return el.props.abierta;
      }
    },

    arboles: {
      especies: () => obtenerCapacidades(E)?.especiesArboles || [],
      presetsEzTree: () => JSON.parse(JSON.stringify(PRESETS_EZ_TREE)),
      crearArbolEz: (preset, opts) => crearArbolEzGroup(preset || 'cerezo', opts)
    }
  };

  if (typeof window !== 'undefined') window.MundoAPI = api;
  return api;
}

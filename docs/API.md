# API del Creador y Visor de Escenarios 3D (`v2.0.0`)

El programa expone **cuatro capas de API** pensadas para automatizar mundos, integrarlos en videojuegos (RPG, rally, plataformas, FPS, aventura) o consultar sus capacidades desde otros servicios:

1. **API de Navegador Unificada (`window.MundoAPI`)** — disponible automáticamente en el **Editor** (`index.html`) y el **Visor** (`visor.html`).
2. **Núcleo Isomórfico sin DOM (`Escenario` · `js/escenario-core.js`)** — funciona en navegador y en Node.js (`require('./js/escenario-core.js')`) sin depender de Three.js.
3. **SDK Físico y Espacial de Juego (`MundoSDK` · `js/mundo-sdk.js`)** — colisionadores, altura pisable sobre puentes/cuevas/ruinas/molinos, fricción de superficies, triggers y raycast.
4. **API HTTP REST de Descubrimiento (`/api/*` · `server.js`)** — endpoints JSON de solo lectura para consultar plantillas, tipos de elementos, especies de árboles y capacidades activas.

---

## 1. API de Navegador (`window.MundoAPI`)

Disponible en cuanto carga el editor o el visor. Puedes usarla desde la consola del navegador o desde módulos externos.

### Resumen de módulos

| Espacio de nombres | Métodos principales |
|---|---|
| `MundoAPI` | `version`, `modo` (`'editor'` \| `'visor'`), `capacidades()` |
| `MundoAPI.escenario` | `actual()`, `crear(opts)`, `cargar(json)`, `exportar(opts)`, `guardar()`, `listarGuardados()`, `plantillas()`, `tipos()` |
| `MundoAPI.terreno` | `alturaEn(x, z)`, `pendienteEn(x, z)`, `materialEn(x, z)`, `vegetacionEn(x, z)`, `esculpir(opts)`, `pintar(opts)`, `pintarVegetacion(opts)`, `configurarPraderaAuto(cfg)`, `generar(opts)`, `reconstruir()` |
| `MundoAPI.elementos` | `listar(filtro)`, `obtener(id)`, `crear(tipo, x, z, props)`, `actualizar(id, cambios)`, `eliminar(id)`, `seleccionar(id)`, `enfocar(id)` |
| `MundoAPI.caminos` | `listar()`, `crear(opts)`, `muestrear(camino, paso)`, `ajustarTerreno(camino, opts)`, `puentesNaturales(opts)` |
| `MundoAPI.ambiente` | `obtener()`, `configurar({ hora, niebla, nubes, cielo, clima, climaIntensidad, viento, exposicion, solIntensidad, luzAmbiente })` |
| `MundoAPI.fotorrealismo` | `estado()`, `activar(bool)`, `configurar(opts)`, `compararDividido(activo, fraccion)` |
| `MundoAPI.camara` | `obtener()`, `mover(pos, objetivo)`, `capturaPNG()` |
| `MundoAPI.juego` | `sdk()`, `entrarModoPrueba(modo)`, `salirModoPrueba()`, `consultarPunto(x, z)`, `raycast(origen, dir, maxDist)`, `puertas()`, `alternarPuerta(id)` |
| `MundoAPI.arboles` | `especies()`, `presetsEzTree()`, `crearArbolEz(preset, opts)` |

### Ejemplos prácticos con `window.MundoAPI`

#### Crear el Mundo de Prueba (Todo en Uno) y plantar cerezos y almendros en flor
```js
// Abrir el mundo de exhibición completo
MundoAPI.escenario.crear({ plantilla: 'mundo_prueba', semilla: 77 });

// Plantar árboles EZ-Tree con texturas reales PBR y forma orgánica aleatoria
const sakura = MundoAPI.elementos.crear('arbol', -6, 48, {
  nombre: 'Cerezo Imperial',
  especie: 'cerezo',
  alto: 12.5,
  semilla: 404,
  variacion: 0.8
});

const sauce = MundoAPI.elementos.crear('arbol', 34, 20, {
  nombre: 'Sauce del Lago',
  especie: 'sauce_lloron',
  alto: 13.8,
  semilla: 813,
  variacion: 0.85
});

// Plantar un bosque variado con 4 arquetipos de ramificación, inclinación natural y matices RGB
MundoAPI.elementos.crear('bosque', -40, 40, {
  nombre: 'Robledal Monumental',
  radio: 28,
  especie: 'roble_real',
  densidad: 5.5,
  variacion: 0.85,
  sotobosque: 'flores',
  semilla: 108
});
```

#### Elegir exactamente qué especies de hierba/flores crecen automáticamente en el terreno
```js
// Por ejemplo: solo flores silvestres y hierba baja, sin juncos ni hierba alta
MundoAPI.terreno.configurarPraderaAuto({
  hierba: true,
  flores: true,
  hierbaAlta: false,
  juncos: false,
  trigo: false,
  bambu: false
});

// Pintar un corro manual de flores de alta densidad
MundoAPI.terreno.pintarVegetacion({ x: 0, z: 32, radio: 14, tipo: 'flores', densidad: 0.95 });
```

#### Crear elementos monumentales e interactivos (Planes 1, 2 y 3)
```js
// Cueva de 4 bóvedas con abismo + viaducto + luz natural
const cueva = MundoAPI.elementos.crear('cueva', 0, -25, {
  numBovedas: 4,
  paredModo: 'polyhaven',
  paredPolyHaven: 'rock_wall_04',
  iluminacion: 'antorchas',
  intensidadAntorchas: 1.25,
  luzPuerta: 1.4
});

// Par de portales mágicos enlazados por el mismo canal
MundoAPI.elementos.crear('portal_magico', -12, 30, {
  estilo: 'arcano', color: '#46c8ff', canal: 'valle', ancho: 3.6, alto: 5.4
});
MundoAPI.elementos.crear('portal_magico', 42, 15, {
  estilo: 'feerico', color: '#4cffb8', canal: 'valle', ancho: 3.6, alto: 5.4
});

// Cofre del tesoro, fuente/monolito y molino con tejado PBR de pizarra
MundoAPI.elementos.crear('cofre_tesoro', 8, 35, { estilo: 'real', botin: 'oro' });
MundoAPI.elementos.crear('monolito', 0, 35, { estilo: 'fuente_antigua' });
MundoAPI.elementos.crear('molino', 36, 40, {
  estilo: 'viento', alto: 13.5, radioAspas: 5.8,
  piedraPolyHaven: 'medieval_blocks_05',
  tejadoPolyHaven: 'roof_slates_02'
});
```

#### Cambiar atmósfera, fotorrealismo y entrar al Modo Prueba
```js
MundoAPI.ambiente.configurar({ hora: 17.4, clima: 'luciernagas', viento: 0.45, niebla: 0.22 });
MundoAPI.fotorrealismo.activar(true);
MundoAPI.fotorrealismo.compararDividido(true, 0.5); // Comparador antes/después
MundoAPI.juego.entrarModoPrueba('pie');             // 'pie' o 'vehiculo'
```

---

## 2. Núcleo Isomórfico (`js/escenario-core.js`)

Puede ejecutarse tanto en el navegador (`window.Escenario`) como en **Node.js** para generar mapas en servidor, validar física o exportar `.escenario.json`:

```js
const Escenario = require('./js/escenario-core.js');

const esc = Escenario.crear({ plantilla: 'mundo_prueba', semilla: 77 });
console.log('Altura en (0, 30):', Escenario.alturaEn(esc, 0, 30));
console.log('Material en (0, 30):', Escenario.materialEn(esc, 0, 30));
console.log('Vegetación en (0, 30):', Escenario.vegetacionEn(esc, 0, 30));

// Serializar / deserializar a JSON portable
const json = Escenario.serializar(esc);
const { escenario: restaurado } = Escenario.deserializar(json);
```

### Funciones principales de `Escenario`
- **Ciclo de vida**: `crear(opts)`, `serializar(esc, opts)`, `deserializar(datos)`, `registrarTipo(def)`, `registrarPlantilla(def)`, `registrarArbolGlb(id, def)`
- **Terreno**: `alturaEn(esc, x, z)`, `pendienteEn(esc, x, z)`, `materialEn(esc, x, z)`, `vegetacionEn(esc, x, z)`, `rangoAlturas(esc)`, `generarTerreno(esc, opts)`, `esculpir(esc, opts)`, `pintar(esc, opts)`, `pintarVegetacion(esc, opts)`
- **Caminos y agua**: `crearCamino(esc, opts)`, `muestrearCamino(camino, paso)`, `caminoEn(esc, x, z)`, `ajustarTerrenoACamino(esc, camino, opts)`, `excavarLago(esc, lago)`, `nivelesRio(esc, camino)`, `puentesDeCamino(esc, camino)`, `colocarPuentesNaturales(esc, rng, opts)`
- **Cuevas y pueblos**: `envolverCuevaConMontana(esc, cueva, opts)`, `atravesarPueblo(esc, pueblo, camino)`, `puntoSalidaPueblo(pueblo, angulo)`
- **Plataformas**: `nivelPlataformas(esc, rng, opts)`, `comprobarNivelPlataformas(esc)`, `estadoPeligro(el, t)`, `saltoCabe(salto)`

---

## 3. SDK de Física y Colisiones (`js/mundo-sdk.js`)

Diseñado para conectar cualquier personaje, vehículo o IA de juego con el terreno, cuevas, puentes, puertas, ruinas, portales, cofres, monolitos y molinos:

```js
import { MundoSDK } from './js/mundo-sdk.js';

const sdk = new MundoSDK(esc, { escena3D, core: window.Escenario });

// Consultar suelo, agarre, sonido de pisada y agua en (x, z)
const info = sdk.consultarPunto(12, 34);
// -> { altura, pendiente, material, grip, rodadura, sonido, polvo, agua, camino }

// Resolver colisión de cápsula de jugador con gravedad, escalones, puentes y cuevas
const res = sdk.resolverCapsula(pos, vel, { radio: 0.42, alto: 1.75, dt: 1 / 60 });

// Comprobar si una entidad está dentro de una cueva (para linterna, eco o cámara)
const dentro = sdk.estaEnCueva(pos.x, pos.y, pos.z);

// Raycast contra terreno y colisionadores sólidos
const hit = sdk.raycast(origen, direccion, 80);

// Triggers y eventos de zona
sdk.alEvento(ev => console.log('Evento trigger:', ev));
sdk.actualizarTriggers('jugador', pos, 0.5);
```

---

## 4. Motor de Árboles EZ-Tree (`js/arboles-ez.js`)

Basado en el algoritmo de `@dgreenheck/ez-tree` (MIT, Daniel Greenheck), adaptado a módulos ES nativos con **texturas fotográficas PBR 1K reales** (`assets/arboles/bark/` y `assets/arboles/leaves/`), texturas botánicas de floración, **4 variantes de ramificación por especie (`VARIANTES_EZ = 4`)** y doble nivel de detalle (`cerca` + `medio`) integrado en `js/vegetacion.js`:

```js
import { PRESETS_EZ_TREE, VARIANTES_EZ, generarEspecieEzTreeAsync, crearArbolEzGroup } from './js/arboles-ez.js';

// Crear ejemplares 3D individuales (asíncrono para cargar texturas PBR 1K reales)
const roble3D = await crearArbolEzGroup('roble_real', { alto: 16.5, variante: 2, seed: 35729 });
const cerezo3D = await crearArbolEzGroup('cerezo', { alto: 12, variante: 1 });
scene.add(roble3D, cerezo3D);
```

Especies EZ-Tree incluidas de serie (8 especies):
- **`cerezo`** — *Cerezo en flor (Sakura)*: corteza oscura satinada con relieve normal real y racimos densos de flores de 5 pétalos rosa sakura.
- **`almendro`** — *Almendro en flor*: corteza PBR 1K agrietada gris-parda, copa abierta y flores blancas con rubor rosado.
- **`roble_real`** — *Roble monumental*: corteza PBR 1K real de roble (`color/normal/roughness/ao`) y hojas reales recortadas de roble.
- **`abedul_real`** — *Abedul blanco*: corteza PBR 1K blanca de abedul con lenticelas oscuras y follaje luminoso real.
- **`sauce_lloron`** — *Sauce llorón*: corteza PBR 1K real y ramas colgantes péndulas con follaje real.
- **`arce_rojo`** — *Arce rojo (Otoño)*: corteza PBR 1K y follaje real teñido en tonos carmesí, naranja y cobre.
- **`olivo`** — *Olivo centenario*: tronco retorcido y nudoso mediterráneo con follaje real verde plateado.
- **`cipres`** — *Ciprés mediterráneo*: corteza PBR 1K de pino y porte columnar fusiforme con hojas reales de conífera.

Propiedades de aleatoriedad en `arbol` y `bosque`:
- `semilla`: entero `0..99999` (`0` en `arbol` genera una semilla automática determinista a partir de su ID; al plantar manualmente en el editor se asigna una semilla y orientación aleatorias).
- `variacion`: `0..1` (por defecto `0.7` en `arbol`, `0.75` en `bosque`) controla la diversidad de arquetipos de ramificación, proporción ancho/alto de copa, inclinación orgánica del tronco y variación cromática botánica RGB.

---

## 5. API HTTP REST (`server.js`)

Al ejecutar el servidor (`npm start` o `node server.js` en el puerto `3000`), quedan disponibles los siguientes endpoints JSON:

| Endpoint | Método | Descripción |
|---|---|---|
| `/api/info` | `GET` | Metadatos del programa, versión de la API y mapa de rutas. |
| `/api/capacidades` | `GET` | Manifiesto completo de plantillas, elementos, especies arbóreas, biomas, materiales, climas, vegetación e interacciones. |
| `/api/plantillas` | `GET` | Lista detallada de todas las plantillas de mundos con descripción, tamaño y bioma. |
| `/api/elementos` | `GET` | Catálogo completo de todos los tipos de elementos 3D, propiedades por defecto y campos editables. |
| `/api/arboles` | `GET` | Lista de especies de árboles (`.glb`, `ez-tree` y sencillos) con altura por defecto y mezclas por bioma. |

Ejemplo con `curl`:
```bash
curl http://localhost:3000/api/capacidades
curl http://localhost:3000/api/arboles
```

# Mundos 3D · Creador de Escenarios

Editor y visor de **escenarios 3D** para cualquier tipo de juego: un circuito de rally, un mundo RPG, un nivel de plataformas, una isla, un desierto… La app solo genera y muestra **el escenario**: no hay personaje, misiones ni combate. Es un lienzo vacío al que se le pone relieve, suelo, agua, caminos y objetos, y que está preparado para recibir pueblos, zonas de combate, mazmorras y cualquier modelo `.glb`.

Viene de la parte de edición del [Creador de Mundos RPG](https://github.com/narcimarquez-eng/Creador-de-mundos-Rpg) y sigue conectado con él: el Creador de Pueblos, el Creador de Mazmorras y los modelos de enemigos, cabañas y piezas se usan desde aquí.

| Archivo | Qué es |
|---|---|
| `index.html` + `js/editor.js` | **Editor de escenarios**. |
| `visor.html` + `js/visor.js` | **Visor**: recorre el escenario con cámara libre, a pie o siguiendo un camino. |
| `js/escenario-core.js` | Núcleo sin interfaz (terreno, pinceles, caminos, tipos de elemento, plantillas, guardado). Funciona en el navegador y en Node: el juego puede cargarlo para leer el escenario (`alturaEn`, `muestrearCamino`…). |
| `js/rally-disenado.js` | Circuitos de rally **diseñados** (no aleatorios): trazado por vértices y radios con curvas de transición, relieve con formas, puentes y vados, barreras según la curva y el desnivel, bosques, pueblos… Registra seis plantillas. Se carga después del núcleo. |
| `js/escena-3d.js` | Dibujo 3D con three.js, compartido por editor y visor. Un dibujo por tipo de elemento (`registrarDibujo`). |
| `js/vegetacion.js` | Árboles con modelo `.glb`: instancias, niveles de detalle, impostores y viento. |
| `js/pradera.js`, `js/pradera-atlas.js` | Hierba, trigo, flores, hierba alta y bambú alrededor de la cámara (el atlas viene del Creador RPG). |
| `glb/edificios/`, `modelos-fuente/edificios/`, `tools/preparar-edificios.mjs` | Edificios propios (la iglesia de Moguer): el original y la versión ligera (mallas unidas por material, texturas WebP). Salen los primeros en «Modelo .glb» del editor, ya con su altura real. |
| `glb/arboles/`, `modelos-fuente/arboles/`, `tools/preparar-arboles.mjs` | Árboles preparados para el visor, sus originales y la herramienta que los prepara. |
| `js/almacen.js` | Guardado en el navegador (IndexedDB): escenarios y modelos importados. |
| `js/catalogo-rpg.js` | Lista de los 342 modelos `.glb` del Creador RPG (enemigos, cabañas, piezas, muelles, puentes, mazmorras). Se regenera con `npm run catalogo` (necesita el otro repositorio al lado). |
| `docs/FORMATO-ESCENARIO.md` | El archivo `.escenario.json` y cómo añadir tipos nuevos. |
| `test/` | Pruebas del núcleo: `npm test`. |

## Cómo usarlo

Abre `index.html` servido por web (GitHub Pages o `npx serve .`); usa módulos y three.js desde jsDelivr, así que no basta con abrirlo como archivo.

El escenario de ejemplo (el circuito de rally) **atraviesa un pueblo andaluz**: la pista entra por una salida, rodea la fuente de la plaza y sale por la opuesta (dentro del pueblo se corre sobre sus calles empedradas y no hay barreras). En el centro, junto a la plaza y con la fachada mirando a ella, está la **Iglesia de Nuestra Señora de la Granada de Moguer** a escala real (torre de 48 m), para mirar el pueblo con perspectiva. Además trae **dos riachuelos** (uno desemboca en el lago grande), **tres lagos** de distinto tamaño, **puentes** sobre la pista (el muelle de Riotinto y el romano) y un vado, hierba, bosques y barreras.

1. **✨ Nuevo** → elige una plantilla: Lienzo vacío, Mundo RPG, Circuito de rally, Plataformas en el terreno, Plataformas flotantes, Archipiélago, Cordillera, Desierto, Volcán o una de **relieve llamativo** (Gran Cañón, Costa de acantilados, Desfiladeros, Valle de las mesas, Tepuis). Tamaño de 256 m a 8 km y tres niveles de detalle del terreno.

### Nivel de plataformas en el terreno
Hay dos plantillas de plataformas: **Plataformas en el terreno** (`plataformas`), el nivel de siempre (con bioma y dificultad opcionales), y **Mundo de plataformas** (`mundo-plataformas`), la misma con `mundo: true`: la fase del juego, con salida en el pueblo, tejados, formas de nivel, gemas, habilidades y peligros; en el editor, al crear un escenario, se eligen además la forma del nivel y si lleva peligros. `Escenario.crear({ plantilla: 'mundo-plataformas', … })` da el mismo nivel que `{ plantilla: 'plataformas', mundo: true, … }`.

La plantilla **Plataformas en el terreno** (`Escenario.nivelPlataformas`) talla un nivel en el propio relieve: una ruta que sube del valle a una cumbre por el borde de un macizo, con un cortado de 10–22 m a cada lado (si caes, no se sube andando: no se puede rodear un obstáculo por abajo) y laderas de hierba que bajan al valle. Por el camino:
- **Escalones** de roca de 1,5–2 m, **rampas** y rellanos con una senda de tierra.
- **Grietas** de 3,4–4,6 m que hay que saltar, y **barrancos** que cortan el macizo de lado a lado.
- **Abismos** que se cruzan con **plataformas flotantes** (plataformas puras, pero para llegar a la otra parte del terreno) que suben poco a poco.
- **Pilares** de roca que salen del fondo de un tajo, a distintas alturas.
- Una **pared** de 9–13 m con **repisas** de madera en zigzag para subir a lo alto.
- **Agua en cada nivel**: un **río** al fondo de un cañón que corta la cresta, que se cruza saltando por pilares de roca que salen del agua, y una **poza** encajada entre paredes que no se pueden saltar, que se cruza por piedras (caer al agua es caer). A veces, otro río en lugar de una grieta.
- Salida, puntos de control tras cada bloque, monedas sobre los saltos, la meta en la cumbre y un punto de vista desde el valle.
- **Alrededores**: montañas en los bordes del mapa (hierba donde la pendiente lo permite y roca en lo empinado), un pueblo en el valle (andaluz o europeo), dos lagos, un río que baja de las montañas al lago grande y bosques; todo a más de ~150 m de la ruta para no abrir atajos.
- **Plataformas con el aspecto del decorado** (`props.estilo` de la plataforma): `islote` (roca con la misma piedra de las paredes del terreno y césped con la foto de la hierba del suelo), `piedra` (piedra plana para el agua) y `madera` (tablones, las repisas de la pared). Sin estilo siguen siendo cajas de colores. La lámina de agua es un elemento nuevo, `agua` (rectángulo a una altura, quieta o con corriente).

El orden de los bloques y sus medidas cambian con la semilla. **Cada semilla da un nivel jugable**: al generarlo se comprueba (`Escenario.comprobarNivelPlataformas`) que todo se puede pasar con un salto de **5 m en horizontal y 2,4 m de subida** (`Escenario.SALTO`): grietas, cadenas de plataformas, pilares y repisas a menos de un salto, nada de escalones imposibles al caminar, tajos que no se pueden rodear y una ruta que no pasa cerca de sí misma. Si algo falla, se rehace con otra variante de la misma semilla (la misma semilla da siempre el mismo nivel). El resultado queda en `esc.juego` (`{ tipo: 'plataformas', salto, jugable, recorrido, desnivel, ruta, saltos, tramos }`) y el editor lo avisa al crear. Probado con 500 semillas: todas jugables (6 necesitaron rehacerse una vez).

#### Bioma y dificultad
`Escenario.crear({ plantilla: 'plataformas', semilla, bioma, dificultad, estricto })`. Sin `bioma` ni `dificultad` (o con `bioma: 'templado'` y `dificultad: null`) sale **exactamente el mismo nivel de siempre** para cada semilla (`test/plataformas.test.js` lo comprueba con una huella de alturas, materiales y elementos de varias semillas). En el editor, «✨ Nuevo» ofrece los dos campos al elegir esta plantilla.
- **`bioma`**: `templado` (por defecto, el de siempre), `otono`, `desierto`, `nevado` o `volcanico` (y `tropical`). Cambia los suelos pintados del nivel (laderas de hierba, hierba seca, arena, nieve o ceniza; senda; lecho del río), los suelos automáticos del valle, la roca de las paredes (`rocaPared`: pizarra oscura en el volcán, arenisca en el desierto…), la hierba automática (nada en desierto y volcán, casi nada en la nieve), los árboles (palmeras y cactus en el desierto, pinsapos y abetos en la nieve, liquidámbar en otoño, árboles secos en el volcán), el sotobosque, el color del agua, el estilo del pueblo (desierto o andaluz, nórdico o enano…), la nieve (`cotaNieve`: en el nevado, nieve en la cumbre y las laderas y hielo en los picos más altos) y el ambiente (hora, niebla y nubes). Los islotes llevan la piedra del bioma y su suelo encima (`props.suelo`). En el **volcánico** el río, la poza y los lagos son **lava** (`props.lava = true` en los elementos `agua` y `lago`, roja y brillante en 3D): para el juego es lo mismo que el agua, caer es caer. El bioma no cambia la forma del nivel: con la misma semilla y dificultad la ruta es la misma.
- **`dificultad`** (0–1; `null` = la de siempre): escala de forma gradual el número de bloques de obstáculos (1 bloque de agua con 0 … los 6 con 1), la longitud de la ruta (~200 m con 0, ~600 m con 1), los huecos de grietas, abismos, pilares, ríos y piedras (de ~2,5 m con 0 a cerca del alcance con 1, medidos de borde a borde), el tamaño de las plataformas, piedras y pilares (más grandes en fácil), la altura de la pared (con repisas que suben 2,0–2,1 m cada una y tablero fino: entre dos repisas de la misma columna quedan ≥ 3,6 m libres) y de los escalones, las subidas entre plataformas y la anchura transitable (`ANCHO`: 11 m de media anchura con 0, 6,5 m con 1). **Con 0 sale un nivel corto y amable** para la primera fase: escalones bajos, una grieta estrecha, un bloque de agua con piedras grandes y unas pocas plataformas grandes antes de la cumbre.
- **`estricto`**: comprobación estricta de los saltos (ver abajo). Por defecto, sí con `dificultad` y no sin ella.

#### Mundo pequeño (`mundo: true`)
`Escenario.crear({ plantilla: 'plataformas', semilla, bioma, dificultad, mundo: true })` hace de cada fase un mundo pequeño (sin `dificultad`, 0,5). Con las opciones de siempre no cambia nada.
- **Formas de nivel** (`esc.juego.forma`, por semilla o con la opción `forma`): **espiral** alrededor de una montaña (de ~165 m a ~100 m de radio), **lago** (anillo alrededor de un lago grande), **valle** (serpentea de un lado a otro), **zigzag** (lazos de 180° por una ladera), **cresta** (una S larga por el filo, con cortados más hondos) y **terrazas** (espiral cuadrada alrededor de una meseta). La montaña grande va en el centro de la espiral y de las terrazas, y en las demás en el sitio más apartado de la ruta cerca del final. El pueblo, junto a la salida (más pequeño si no cabe). Con 30 semillas lejanas por bioma, ninguna forma pasa del 30 %.
- **Cada semilla, su recorrido**: tras los tejados, el primer bloque (más suave que el resto) sale de nueve comienzos fáciles distintos; los bloques del medio van en orden variado, con dificultad que crece a lo largo de la ruta (del 75 % al 100 % de la del nivel); y el **gran final** se elige entre ocho (abismo de islotes, pared con repisas, cadena de pilares, plataformas móviles, escalera de roca en peldaños, trampolín o géiser, tirolina hasta un pico, grieta y abismo) y los de las habilidades del mundo (chimenea, planeo, escalón alto, grieta larga), con medidas que cambian. La cumbre es una **meseta** ancha, un **pico** estrecho o un **mirador** con vallas sobre el valle (`cumbre` en el último tramo de `esc.juego.tramos`). Con 30 semillas lejanas por bioma y dificultad salen ≥ 13 finales distintos (ninguno en más del 25 %) y ≥ 17 comienzos (`npm run test:lento`). El decorado no toca la ruta: el arroyo que baja al lago grande se deshace y se traza por otro sitio si su cauce llega a la ruta o a su cortado, y la comprobación del mundo pequeño rechaza cualquier llano o rampa cuyo terreno no siga el perfil.
- **Peligros y enemigos** (elemento `peligro`, `esc.juego.peligros`): bichos que patrullan (escarabajos, erizos, escorpiones…), rocas, castañas, rodadoras o bolas de nieve que bajan rodando por las rampas, pinchos fijos o que salen y se esconden (madera, cactus, hielo, obsidiana), troncos y hachas que se balancean sobre el camino y llamaradas en el volcán. Cada mundo estrena una clase; ninguno con dificultad < 0,15 y hasta 9 con 1. Siempre evitables (huecos de ≥ 1,2 s o se saltan) y lejos de los bordes de los saltos. Los que no son bichos van en **pasos estrechos** (tramo `paso` de 7–10 m: un puente de roca sobre el vacío, un pasillo entre paredes o una cornisa) donde no se pueden rodear: pinchos y llamaradas de lado a lado, un tronco que baja rodando, un hacha o un tronco que se balancea colgado de la pared. Se mueven con `Escenario.estadoPeligro(el, t)`, la misma función que usa el juego, y se ponen sobre el nivel ya hecho, sin cambiarlo. Detalles y fórmulas en [docs/FORMATO-ESCENARIO.md](docs/FORMATO-ESCENARIO.md).
- **El pueblo es el principio del camino**: la salida está en una calle junto a la plaza, el pueblo se orienta con la calle de los tejados y una de sus salidas va por ella; la ruta dentro del pueblo queda reservada (`props.huella` de la salida, las casas y el acceso, y elementos `solar`), así que sus casas y árboles quedan a los lados. Se allana a la altura de la calle sin tocar la ruta. A la primera casa se sube por un acceso que cambia con la semilla: **rampa**, **escalera de piedra**, **escalera de mano**, **andamio** de madera o piezas que suben como peldaños (**cajas y barriles**, un **carro con toldo**, un **porche**, **pacas de paja**, el **muro de un huerto** con escalones, un **pozo** con tejadillo o un **balcón**), estas de frente, por el costado o en la esquina. Las azoteas llevan pretil, macetas, chimeneas, depósitos o tendederos en las esquinas (fuera de por donde se salta) y su suelo cambia de una casa a otra (losas, baldosas, ladrillo); los muros acaban bajo la losa, sin caras a la misma altura que parpadeen.
- **Tejados**: el primer tramo es una calle con 3–5 casas de azotea (elementos `casa`: paredes y tejas del estilo del pueblo, zócalo, puerta con dintel, ventanas con contraventanas, macetas, cornisa de tejas) de la más baja (un cobertizo) a la más alta; al fondo, un muro de roca que solo se sube desde el último tejado. Las casas se exportan como sólidos exactos en `esc.juego.solidos`.
- **Decorado cerca**: árboles, matorrales, pedregales y riscos a 10–60 m de la ruta (su borde, a más de ANCHO + 3 m del eje y siempre más bajo que ella), lagos y un arroyo cerca. El valle, lleno: bosques en manchas, huertos con muros de piedra, prados de trigo y flores, caminos de tierra del pueblo a los lagos, y montañas altas y cercanas que lo cierran. La niebla, algo más corta.
- **Tres gemas** (elemento `gema`) por fase, cada una al final de un ramal de 2–3 islotes que sale del borde de un llano hacia el cortado. Los ramales salen de llanos, rampas o peldaños a más de 15 m de la meta y de cada punto de control (y a más de 20 m unos de otros). Sus saltos se comprueban como los de la ruta y se exportan en `esc.juego.gemas` con el punto del que sale el ramal. La meta está en el último punto de la ruta.
- **Cada mundo estrena sus obstáculos** y repite algunos de los anteriores (según el bioma: templado/prado, otoño, desierto, nevado, volcánico): **plataformas móviles** (vaivén en contrafase, `props.movimiento`), **plataformas que caen** (`props.cae`), **trampolines** (seta o tronco) y **géiseres** (con su ciclo de encendido) al pie de un muro que no se sube saltando, **tirolina** sobre un tajo largo (la ruta baja), **nado** en un remanso entre paredes (`agua` con `nadable`), **viento** que sube sobre los tajos del desierto o de lado en la nieve (ayuda, no hace falta) y un **potenciador** del mundo (pluma, botas, brújula o cometa). Lo que estrena cada uno: prado, trampolín y plataformas móviles; otoño, plataformas que caen y nado; desierto, tirolina y viento que sube; nevado, ráfagas de lado (y repite trampolín y tirolina); volcánico, géiseres y lava. Los formatos, en `docs/FORMATO-ESCENARIO.md`.
- **Habilidades** (`habilidades: [...]`; sin la lista, las del mundo): el nivel solo pone obstáculos que se pasan con ellas. Prado: salto largo (grietas de 5,4–6,4 m); otoño: + salto de pared (chimeneas de ~3–4 m de ancho y 8–16 m de alto); desierto: + deslizar (toboganes de arena de 25–32°); nevado: + doble salto (escalones de 3–3,9 m, grietas largas subiendo); volcánico: + planeador (tajos de 10–22 m bajando 6–12 m). Cada salto que lo necesita lleva `requiere`; las medidas están en `Escenario.HABILIDADES` y la tabla, en `docs/FORMATO-ESCENARIO.md`. Antes de un tobogán o un planeo hay una rampa que sube lo que luego se baja, y en el mundo pequeño el valle es más llano: la ruta va siempre por encima, con cortados.
- Probado en `npm run test:lento` con 200 semillas por dificultad (0, 0,5 y 1, el bioma va cambiando, con las habilidades de cada mundo): todas jugables con la comprobación estricta y con sus tres gemas alcanzables (3600 niveles en total con los de siempre, 1,16 intentos de media).

#### Comprobación estricta y envolvente del salto
Con la comprobación estricta, cada salto obligatorio se mide **de verdad en el plano XZ**, de borde a borde: el borde del suelo del terreno (buscado en la rejilla a menos de ANCHO/2 del eje; en las grietas, en una franja de ±1,5 m alrededor del eje), las plataformas con la forma con que se dibujan (islotes y piedras como elipses, repisas de madera como cajas giradas) y los pilares como círculos, con su desplazamiento lateral (`lat` de hasta ±3 m), que a lo largo de la ruta no se ve. Y un salto largo **y** alto tiene que caber en la parábola: el alcance baja con la subida según la envolvente `Escenario.SALTO.alcance(subida) = largo · (1 − perdida · max(0, subida) / alto)` con `perdida = 0,35` (5 m en llano o bajando, 4,27 m subiendo 1 m, 3,25 m subiendo 2,4 m; nada por encima de 2,4 m). `Escenario.saltoCabe(salto)` lo dice para un salto de `esc.juego.saltos`.

La comprobación de siempre (a lo largo de la ruta) no cambia, para no cambiar niveles ya publicados. **Muchas semillas antiguas no pasarían la estricta**: de las semillas 1–500 con las opciones por defecto **no la pasa ninguna**. Casi siempre es el abismo de plataformas flotantes (en todas; además la poza en ~45 %, y a veces el río, los pilares o la pared): los islotes, redondos y con desplazamiento lateral, quedan de media 1,3 m más lejos de lo que permite la envolvente (hasta 3,1 m). Eran jugables con la medida antigua y un salto algo más largo, pero si el juego usa la física justa de `SALTO` conviene pedir una `dificultad` (con `estricto: true` y sin dificultad, el nivel de siempre se rehace hasta 12 veces y casi siempre acaba con `jugable: false`). `esc.juego.saltos.every(Escenario.saltoCabe)` lo comprueba en cualquier nivel.

Probado con 200 semillas por cada dificultad (0, 0,5 y 1) y cada bioma (3000 niveles, `npm run test:lento`, unos 10 minutos con 4 hilos): **todos jugables** con la comprobación estricta, 1,16 intentos de media (como mucho se rehace unas pocas veces; hasta 12 en modo estricto). `npm test` repite unas 20.

#### Ruta para el juego
`esc.juego` lleva además la ruta muestreada cada metro (`ruta`), los saltos obligatorios (`saltos`) y los tramos (`tramos`), en centímetros, para que un bot recorra el nivel o para pruebas de física. El formato está en `docs/FORMATO-ESCENARIO.md`.

La plantilla usa siempre **640 m y detalle alto (513²)**: las grietas y repisas se tallan en la rejilla del terreno, de 1,25 m, y con más metros por punto no saldrían. En «Nuevo» esos dos campos se bloquean al elegirla. `test/plataformas.test.js` repite las comprobaciones con varias semillas y tamaños pedidos. La plantilla clásica de plataformas sobre un lago sigue como **Plataformas flotantes**.

2. **Herramientas** (barra izquierda, teclas `1`–`6`):
   - 👆 **Ver**: gira (arrastrar), desplaza (botón derecho) y acerca (rueda). Toca un elemento para seleccionarlo y moverlo, girarlo o escalarlo con las flechas (`G` `R` `S`). `F` enfoca, `Ctrl+D` duplica, `Supr` borra.
   - ⛰ **Relieve**: subir, bajar, suavizar, aplanar, llevar a una altura fija o hacer rugoso, con radio y fuerza. Y para relieve llamativo: **⏫ Acantilado** (levanta una meseta con pared vertical en el borde; arrastrando se alarga), **🏞 Cañón** (excava un cauce de fondo plano con paredes en escalones; se elige la profundidad y las repisas) y **🪜 Terrazas** (convierte una ladera en escalones). La altura se mide desde donde empieza el trazo.
   - 🖌 **Pintar**: hierba, tierra, roca, arena, nieve, asfalto, barro, grava, musgo, ceniza, hielo, baldosa o «automático» (según altura, pendiente y bioma).
   - 🛣 **Caminos**: toca para poner puntos y sale una curva suave. Tierra, grava, asfalto (con líneas blancas), empedrado, arena, barro o nieve; ancho; circuito cerrado. «⛏ Ajustar terreno» allana el suelo bajo el camino con taludes suaves (ideal para pistas de rally). Arrastra un punto para moverlo, toca sobre el camino para insertar uno y botón derecho sobre un punto para quitarlo.
     Cada camino tiene además **superficie por tramos** (p. ej. un tramo de asfalto o un charco de barro dentro de una pista de grava; el color cambia con una transición suave y las líneas blancas salen solas en el asfalto) y **vallas y barreras**: cinta de balizar, valla de madera, guardarraíl, muro de neumáticos, muro de hormigón, balas de paja, conos y vallas publicitarias, en un lado o en los dos, a la distancia del borde que quieras. Se añaden en todo el camino o con «📍 Marcar en el camino»: un toque donde empieza y otro donde acaba (si el primer toque cae fuera del camino, a un lado, solo se pone en ese lado). Siguen el desnivel del terreno y se dibujan por instancias.
   - ➕ **Colocar**: formas básicas (caja, plataforma, rampa, cilindro, esfera, muro), naturaleza (árbol, roca, bosque, pedregal, lago), marcas de juego (inicio, meta, puntos de control, coleccionables, luces, carteles, puntos de vista), modelos GLB y RPG (pueblo, zona de combate, mazmorra, enemigo).
   - 🗑 **Borrar**.
3. **Panel derecho**: *Herramienta* (opciones de la herramienta), *Selección* (propiedades del elemento) y *Escenario* (hora, niebla, bioma, agua, generar terreno, tamaño, enlaces).
4. **Guardado**: automático en el navegador. **📁 Escenarios** para abrir, duplicar o borrar; **💾 Exportar** / **📂 Importar** un `.escenario.json` (con los modelos importados dentro si quieres). `Ctrl+Z` / `Ctrl+Y` deshacen y rehacen.
5. **▶ Visor** abre el escenario.

### Relieve llamativo
Acantilados, cañones y desfiladeros, generados (pestaña *Escenario* → *Generar terreno* → *Forma*) o con plantilla:

| Forma / plantilla | Qué sale |
|---|---|
| **Cañones con repisas** · 🏜 Gran Cañón | Altiplano cortado por una red de cañones sinuosos de fondo plano y paredes en tres escalones, con agujas en el fondo. |
| **Desfiladeros entre montañas** · ⛰ Desfiladeros | Crestas cortadas por gargantas estrechas y profundas, de paredes verticales. |
| **Mesas y agujas de roca** · 🗿 Valle de las mesas | Llanura con mesas en terrazas (pared vertical y talud de derrubios al pie) y columnas de roca sueltas. |
| **Costa de acantilados** · 🌊 Costa de acantilados | Tierra que cae en vertical al mar (nivel 0) y farallones en el agua junto a la costa. |
| **Tepuis (mesetas gigantes)** · 🗻 Tepuis | Mesetas de cientos de metros con paredes verticales sobre la selva. |

Las paredes se miden en metros (la distancia al borde sale del gradiente del ruido), así quedan verticales sea cual
sea el tamaño de los accidentes; con detalle **alto** (513²), que estas plantillas proponen solas, una pared ocupa uno o
dos puntos de la rejilla. En el 3D la textura de las paredes se proyecta de lado (no se estira) con franjas de estratos,
y en el desierto, la selva y el volcán la roca toma el color del bioma. Pruebas en `test/relieve.test.js`.

### Cielo con fotos 360°
Por defecto el cielo son **fotos panorámicas de nubes reales** (las mismas del Creador de Mundos RPG,
`assets/cielos/dia|atardecer|noche.webp`), mezcladas según la hora y giradas para que el sol de la foto caiga donde
está el sol de la escena; bajo el horizonte se funden con la niebla y el agua las refleja (`js/cielo-foto.js`). En
*Escenario* → *Ambiente* → **Cielo** (y en los ajustes del visor) se puede volver al cielo **calculado**, el de
three.js con nubes ajustables (el deslizador «Nubes» solo cuenta en ese). Se guarda en `ambiente.cielo`
(`foto` o `procedural`).

**Luz y sombras del cielo**: el cielo (de fotos o calculado) se convierte en luz ambiente para el terreno, las rocas
y los árboles (las caras a la sombra de un cañón ya no salen negras; `luzCielo: false` en las opciones de Escena3D
la quita), y por el terreno pasan **sombras de nubes** que se mueven con el viento (`ambiente.sombrasNubes`: 0–1,
o `false` para quitarlas).

### Riscos y tipos de roca
- **Roca con foto real en el terreno**: seis suelos nuevos con las mismas fotos que las rocas 3D (`assets/rocas/`):
  **granito con líquenes, caliza gris, roca con musgo, roca en estratos, arenisca ocre y pizarra oscura**. Se pintan
  con 🖌 Pintar y salen solos en las paredes, riscos y cumbres de roca. En *Escenario* → **Roca de las paredes y
  riscos** se elige cuál: según el bioma (templado: granito; desierto: arenisca; nevado: caliza; volcánico: pizarra;
  tropical: musgo; otoñal: estratos), **mezcla** de las dos del bioma por manchas de ~150 m, una piedra concreta o la
  roca genérica de antes.
- **Riscos en el relieve**: en *Generar terreno*, «Riscos en las laderas altas» (0–1) rompe las laderas empinadas de
  la mitad alta en bandas de roca con paredes verticales y peñascos que asoman. Los valles y llanos no cambian.
- **🪨 Riscos (área)** (➕ Colocar → Naturaleza): peñascos 3D en los sitios más empinados y altos del área: una
  columna de roca de caras planas (o un bloque), lajas apoyadas alrededor y derrubios ladera abajo, de la piedra que se
  elija o de la misma que las paredes del terreno. Se eligen cuántos y su altura; no se ponen sobre los caminos.
- **Cordillera** y **Desfiladeros** ya traen riscos en las laderas, áreas de riscos en las cumbres y mezcla de rocas.

### Circuitos de rally diseñados
Formas de relieve llamativo para los diseños: `canon` (puede seguir la carretera: `ruta: [desde, hasta]`, con rampas
para bajar y subir y paredes en escalones), `mesa` (pared vertical con talud de derrubios), `acantilado` (escalón;
con `ruta` y `aparte` va paralelo a la carretera y el lado bajo es el contrario a ella) y `relieve.riscos`; además
`riscos` (áreas de peñascos 3D) y `rocaPared`. La sexta plantilla, **🏞 Cañón de los Riscos**, los usa todos: bajada al
fondo de un cañón de paredes en escalones, mesas y agujas, horquilla entre riscos y el borde de un acantilado de 40 m
con guardarraíl.
Cinco plantillas hechas a mano, como las haría un organizador (`js/rally-disenado.js`). Cada una es siempre igual
(no dependen de la semilla):

| Plantilla | Carácter |
|---|---|
| 🌾 **Campos de Castilla** | Tierra y grava rápidas entre trigales y dehesa al atardecer: salto en la recta de salida, subida al cerro, puente de piedra, horquilla al final de una recta larga, vado en la vaguada y pueblo blanco junto a la carretera. |
| ⛰ **Puerto del Pinsapar** | Puerto de montaña: subida de asfalto con tres horquillas encadenadas (los tramos entre ellas suben en diagonal), cresta con vistas y bajada de grava entre pinsapos hasta el puente romano. |
| 🌲 **Bosque Boreal** | Nieve entre pinsapos, curvas medias enlazadas y cuatro lomos largos para volar; puente de madera, vado y aldea nórdica. |
| 🏜 **Rambla de Tabernas** | Desierto: saltos en las dunas, el cañón entre dos mesetas de paredes de roca, la rambla seca y un oasis con palmeras junto al poblado. |
| 🌊 **Costa de los Acantilados** | Asfalto al borde del acantilado sobre el mar, puente de hierro sobre la cala y vuelta por grava entre pinos piñoneros. |

Cómo se describe un circuito (`registrarCircuito({...})`):
- **Trazado**: una poligonal de vértices con el radio de la curva en cada uno, como se diseñan las carreteras; las
  curvas se enlazan con **transiciones** (la curvatura cambia poco a poco) y la vuelta cierra exacta.
- **Relieve**: una base suave (solo detalle) más **formas** pensadas para el trazado: `colina`, `meseta`, `cresta`,
  `vaguada`, `inclinar`.
- **Rasante**: la del terreno suavizada, más los **cambios de rasante y saltos** que se piden (`rasante: [{ en, alto, largo }]`).
- **Ríos**: se excavan primero; en cada cruce, **puente** (la carretera sigue en terraplén a la altura de las orillas y
  el tablero queda a nivel, sin rampa de salto) o **vado** (la carretera baja al agua, 30 cm por debajo, con rampas suaves).
- **Barreras con criterio**: paja (o lo que se diga) por fuera de las curvas cerradas, guardarraíl donde el terreno cae
  a un lado, neumáticos en la salida, cinta donde está el público.
- **Controles** en el tramo más recto cerca de donde se piden (nunca en plena curva, en un puente o en un vado).
- **Entorno**: pasillos de bosque con espacio libre junto a la pista (`holgura`), hileras de árboles, pueblos junto a la
  carretera (nunca encima) con su camino de acceso, campos de trigo o flores, ramblas, rocas, arcenes.

`test/rally-disenado.test.js` comprueba en cada uno que la vuelta cierra, los controles van en orden, la carretera no
pasa bajo el agua (salvo los vados), los puentes están a nivel y los pueblos no pisan la pista.

### Árboles con modelo 3D
Las **rocas** (sueltas, en pedregales y entre los árboles de los bosques) llevan **fotos de roca real** (`assets/rocas/`, sacadas del atlas del terreno: ambientCG, CC0) proyectadas desde los tres ejes, sin costuras, con su relieve. Las formas se hacen por código y varían: **canto rodado, losa, bloque fracturado, aguja y roca partida**. En cada roca o pedregal se elige la forma («Variadas» las mezcla) y la piedra: granito con líquenes, caliza gris, con musgo, en estratos, arenisca ocre o pizarra oscura («Mezcla» combina dos parecidas). El color tiñe la foto; el gris de siempre la deja tal cual. Ninguna librería traía modelos de piedra, por eso las formas son generadas (`js/rocas.js`).

Los árboles y bosques usan modelos `.glb` reales: **liquidámbar**, **pinsapo**, **pino piñonero** y **palmera datilera** (`glb/arboles/`). «Mezcla según el bioma» los combina solos (templado: liquidámbar, pinsapo y pino; tropical: palmera…), y siguen existiendo las especies sencillas dibujadas por código.

Todos los árboles de todos los bosques se dibujan por instancias, con tres niveles de detalle:

| Distancia (calidad media) | Qué se dibuja |
|---|---|
| hasta 45 m | el modelo completo, con sombras |
| 45–150 m | la versión media (~30–50 % de los triángulos) |
| 150 m – 3 km | un impostor: una tarjeta con la foto del árbol desde 8 ángulos, hecha al cargar |

Los que quedan fuera de la vista no se dibujan. Las copas se mueven con el viento y se iluminan como un volumen (normales de copa y algo de translucidez). En la calidad baja y alta del visor las distancias cambian (`DISTANCIAS` en `js/vegetacion.js`), y en ⚙ Ajustes se pueden desactivar los árboles con modelo para usar los sencillos.

**Añadir un árbol nuevo:** deja el `.glb` en `modelos-fuente/arboles/` (dos mallas: tronco opaco y copa con transparencia recortada, como los de Blender que ya hay), ejecuta `cd tools && npm install && node preparar-arboles.mjs` y añádelo a `ARBOLES_GLB` en `js/escenario-core.js`. La herramienta pasa las texturas a WebP de 1024 px, comprime la geometría y crea la versión media (12,6 MB de los cuatro originales → 3,8 MB).

### Texturas reales
- **Terreno:** cada material del suelo es una textura de ambientCG (CC0, `assets/terreno/atlas.jpg`): hierba, hierba seca, tierra, roca, arena, nieve, asfalto, barro, grava, musgo, ceniza, hielo y adoquín. Se mezclan suavemente donde cambia el material y se repiten cada 4 m, muestreadas a dos escalas para que no se note la repetición (`js/suelos.js`).
- **Caminos:** fotos de la biblioteca del Creador de Pueblos (`assets/texturas/suelo`): la grava es «tierra con grava», la tierra «tierra con piedras», el empedrado y el adoquín sus fotos; asfalto, arena, barro y nieve del atlas. Los bordes se funden con el terreno y los tramos de superficie se mezclan en 3 m.
- **Vallas y objetos:** las vallas de madera, el muro, las balas de paja, el seto y el muro de piedra usan esas fotos. Las formas básicas (caja, plataforma, rampa, cilindro, muro) tienen un campo **Textura** con el selector de la biblioteca (tejados, madera, suelo, piedra, agua…); el color tiñe la foto y la textura se repite cada 1,5 m sin estirarse.
- Mientras cargan las texturas se ven los colores planos de antes.
- Licencias: `docs/ASSETS-CREADOR-RPG.md` (copiado del Creador RPG).

### Riachuelos
En 🛣 Caminos, tipo **Riachuelo (agua)**: el agua corre del primer punto al último y nunca sube. «⛏ Excavar cauce» hunde el terreno a lo largo del río; donde atraviesa una loma corta más hondo pero con laderas anchas, como un valle. Donde cruza un camino queda un **vado** con el agua por encima. El agua (también la del mar y los lagos, `js/agua.js`) refleja el cielo según la hora, cambia de color con la hondura (clara y transparente en la orilla, oscura en el centro), tiene espuma en el filo de la orilla y dos capas de ondas que se mueven río abajo con brillos del sol. No crece hierba ni árboles en el cauce. Para el juego, `Escenario.caminoEn` devuelve `riachuelo` y `Escenario.nivelesRio` la altura del agua.

### Lagos y puentes
- **Lagos** (➕ Colocar → Naturaleza → Lago): al colocarlo se excava un vaso de **orilla irregular** (cambia «Semilla de la forma» y pulsa «⛏ Excavar lecho» para otra), con playa de arena y fondo de barro. El agua queda un poco por debajo de la orilla más baja y, donde el terreno baja por fuera, se levanta un reborde para que no se salga (salvo donde entra un riachuelo). Hay de cualquier tamaño, de charca a lago grande.
- **Puentes** (➕ Colocar → Puentes, o «🌉 Puentes en los cruces» en el panel de un camino o riachuelo): los tres puentes del Creador de Pueblos (**romano de dos arcos**, **medieval con torreón**, **de madera con arcos**) y los del puerto de Huelva: el **muelle de Riotinto (Odiel)** y el **muelle recto de hierro**. Al colocarlo sobre un camino se centra en él, se gira a lo largo y se estira al ancho de la calzada y al largo necesario para salvar el cauce; la base queda a la altura de las orillas. El camino **sube en rampa hasta su tablero** y no se dibuja debajo del puente. «↔ Alinear con el camino» lo vuelve a ajustar. Los cruces sin puente quedan como vado.

### Pueblos completos en el escenario
Los pueblos se ven **completos** (casas, calles, plaza, murallas, farolas, árboles…, con el mismo generador que el Creador de Pueblos) cuando la cámara está a menos de 900 m; más lejos, la maqueta. El pueblo sigue el terreno del escenario (`terrainBase` del generador). Se puede desactivar en *Escenario → Vista* (editor) y en ⚙ Ajustes (visor). El río interno del pueblo (`hasRiver`) no se dibuja dentro del escenario: para agua, usa un riachuelo.

**Calzadas y salidas:** cada salida del pueblo es una calle recta desde la plaza hasta el borde de su terreno. En el panel del pueblo:
- «🔗 Crear salidas» pone una salida donde llega cada camino y lleva el camino hasta ella (quita los puntos que quedaban dentro).
- «↪ Llevar caminos a las salidas» mantiene las salidas y lleva cada camino a la más cercana.
- En el Creador de Pueblos, abierto desde el escenario, el campo **Salidas hacia el mundo** se puede cambiar (0° este, 90° sur, 180° oeste, 270° norte): al «Guardar y volver», los caminos se llevan solos a las nuevas salidas. Dentro del pueblo, las calles se dibujan a mano con la paleta de edición del creador.

### Pueblo andaluz
El Creador de Pueblos tiene el estilo **Pueblo Andaluz** y el tipo de casas **«Pueblo andaluz: casas encaladas»** con cuatro modelos (`modelos-fuente/casas/`, preparados con `node tools/preparar-casas.mjs`): casa de una planta en dos versiones, casa rústica con buganvilla y casa de dos plantas con balcones. Cerca de la plaza hay más casas de dos plantas y hacia las afueras más rústicas. Para que no parezcan copiadas, cada casa cambia:
- el **color del encalado** (blanco, crudo, albero, ocre, azulado, rosado…): solo se tiñe la cal de las paredes, no las tejas, la madera ni las rejas;
- las **flores** (geranios rojos, rosas, blancos, morados, naranjas), la **buganvilla**, las **macetas** (de barro o azules) y la **forja**;
- la **fachada en espejo** (la puerta y las ventanas al otro lado), además del tamaño y el giro de siempre.

Con el trazado **«casas adosadas»** salen calles de casas en hilera. En el estilo andaluz la plaza es de **adoquín de granito** con cintas de piedra clara (sin mosaico) y no hay puestos de mercado (`cfg.puestos` los fuerza en cualquier estilo). El pueblo del escenario de ejemplo es andaluz, grande (tamaño 5) y con todos los solares ocupados.

Un modelo `.glb` con `props.huella: [ancho, fondo]` (m) dentro de un pueblo le reserva ese solar: el pueblo no pone allí casas, calles, árboles ni farolas (se rehace solo si el modelo se mueve). Así está la iglesia del ejemplo.

`Escenario.atravesarPueblo(esc, pueblo, camino)` hace que un camino cruce un pueblo: le pone dos salidas (`cfg.exits`) donde el camino entra y sale de su terreno y desvía el trazado por la plaza. Dentro del terreno del pueblo la cinta del camino no se dibuja (se usan las calles del pueblo).

### Entorno: terreno, agua y vida
- **Terreno de montaña**: relieve fino en la roca (normales con ruido), grava al pie de los cortados, hierba seca en las crestas, manchas de color a gran escala para que las laderas no se vean lisas y luz rebotada en la cara a contraluz del sol (sigue la hora del día).
- **Agua**: reflejo del cielo con Fresnel (más espejo cuanto más rasante), brillo dorado del sol, color más hondo donde hay más profundidad y **espuma** fina y translúcida: una franja de 0,3–1 m pegada a las orillas, pilares, piedras y todo lo que asome del agua, que se rompe en hilos que se mueven con la corriente y no pasa de 1,5 m (atributo `aOrilla`: metros hasta tierra seca, calculado del terreno). Con el sol bajo, a contraluz, el agua refleja el cielo cálido que lo rodea.
- **Vida** (elementos `adorno`, solo se ven): en el mundo pequeño de plataformas, a los lados de la ruta (vallas, muretes, cantos, setas, troncos, hitos en la cumbre), en el pueblo (farolas, tendederos o banderines, pozo y carros) y en el valle (ruinas, vallas, troncos y setas en los bordes de los bosques, arbustos en flor). Cambian con el bioma: cactus y huesos en el desierto, fumarolas con humo en el volcánico.
- **Calidad baja** (móvil): sin relieve de roca ni detalle del agua (brillo, espuma, hondura) en los sombreadores y sin los adornos de `detalle: 2`.
- No hay reflejo del terreno ni de los objetos en el agua (ni plano ni en pantalla): solo el cielo.

### Terreno con detalle adaptativo (móvil)
`new Escena3D({ …, detalleTerreno: 'adaptativo' })` (en el visor, `visor.html?detalle=adaptativo`) dibuja el terreno por trozos de 64 × 64 celdas con cuatro niveles de detalle hechos de antemano (un punto de cada 1, 2, 4 y 8): completo a menos de 90 m de la cámara, la mitad hasta 200 m, un cuarto hasta 400 m y un octavo más lejos, con faldones verticales en los bordes que tapan las grietas entre trozos de distinto detalle. Las alturas, normales, colores y texturas salen de la malla completa, así que `Escenario.alturaEn` y el aspecto de cerca no cambian. Con `'completo'` (por defecto) todo es como siempre. En el nivel de plataformas (513²) visto desde la salida, el terreno pasa de 524 288 a ~171 000 triángulos y la escena entera de ~758 000 a ~304 000 (medido con Playwright, `renderer.info.render.triangles`).

### Usar una copia en otro sitio (`MUNDOS_BASE`)
Todas las rutas relativas que se piden desde el navegador (`assets/…`, `glb/…` y los `js/…` del generador de pueblos: cielo, suelos, rocas, agua, texturas, casas, árboles, pueblos) pasan por una base común, `globalThis.MUNDOS_BASE` (por defecto `''`, como siempre). Un juego que tenga una copia de `js/`, `css/`, `assets/` y `glb/` en `vendor/mundos/` solo tiene que poner, antes de cargar nada:
```html
<script>window.MUNDOS_BASE = 'vendor/mundos/';</script>
<script src="vendor/mundos/js/escenario-core.js"></script>
```
Las rutas absolutas (`https://…`, `/…`, `data:`, `blob:`) no se tocan. Para los `.glb` de los elementos sigue valiendo `globalThis.MUNDOS_ASSETS` (o la opción `baseAssets` de la escena), que manda sobre `MUNDOS_BASE`. Comprobado abriendo el visor con Playwright, tal cual y desde una copia en `vendor/mundos/`: ninguna petición da 404.

### Creador de Pueblos incluido
`creador-de-pueblos.html` y lo que necesita (`js/village-core.js`, `casas-glb.js`, `casa-madera.js`, `arboles.js`, `pueblo-edits.js`, `character.js`, `three-puente.js`, `puestos-datos.js`, `texturas-lib.js`, `glb/pueblo/`, los puentes de `glb/`, `assets/` y `enemigos-editor/`) son una copia de [Creador-de-mundos-Rpg](https://github.com/narcimarquez-eng/Creador-de-mundos-Rpg). «🏗 Abrir en el Creador de Pueblos» abre esta copia, así que la vuelta con el diseño funciona siempre, publiques donde publiques. Si cambia allí, hay que volver a copiar esos archivos.

### Hierba, trigo y flores
El suelo se cubre de matas de hierba, trigo, flores, hierba alta o bambú, dibujadas con los atlas del Creador RPG (`js/pradera-atlas.js`, texturas pintadas en un lienzo, sin archivos) y movidas por el viento.
- **Automática:** sobre los suelos de hierba, hierba seca y musgo crece hierba sola, con claros, praderas de flores y matorral alto. Su densidad se cambia en *🖌 Pintar → Hierba y flores* («Hierba automática en todo el escenario»; 0 la quita).
- **Pintada:** con el mismo pincel se pinta hierba, trigo, flores, hierba alta o bambú con su densidad, se vuelve a «Automático» o se pone «Sin vegetación». Mientras se pinta, el terreno se tiñe con lo que crece encima.
- No crece en caminos, lagos, agua, pendientes fuertes ni en la plaza de los pueblos.
- **Variedad:** el tamaño cambia por zonas (corros de hierba alta y claros de hierba corta) y la densidad por corros de unos 5 m. Junto a los caminos sale más corta, como pisada, y junto al agua más alta. Las flores van en matas sueltas pequeñas con alguna grande. Cada mata se inclina 5–15° al azar, algo más ladera abajo y hacia donde sopla el viento (nunca más de ~17°, para que no se note que son tarjetas planas); el trigo y el bambú casi rectos, la hierba alta algo más tumbada.
- **Bajo los bosques** crece su **sotobosque** (en las propiedades del bosque): «Natural» pone hierba de sombra, más rala y oscura, con pocas flores y una orla de hierba alta en el borde; también puede ser hierba, hierba alta, flores, como el prado de fuera o suelo limpio, con su densidad. Lo pintado a mano con el pincel manda sobre el sotobosque.
- Se dibuja solo alrededor de la cámara (calidad media: matas detalladas hasta 45 m y sencillas hasta 140 m; baja 26/85 m; alta 65/210 m), en teselas de 16 m que se calculan una vez. Desde muy arriba no se dibuja. En el visor se puede desactivar en ⚙ Ajustes.

### Modelos GLB
**➕ Colocar → Modelo GLB → Elegir modelo**:
- **Importados**: cualquier `.glb` (del estudio de armaduras, del editor de enemigos, de Blender…). Se guardan en el navegador.
- **Biblioteca RPG**: los modelos del Creador RPG (enemigos, cabañas, piezas del pueblo, muelles, puentes, mazmorras).
- **Dirección web**: cualquier `.glb` publicado.

Se pueden ajustar a una altura en metros. Las animaciones del modelo (si tiene) se reproducen en el visor.

### Pueblos, zonas y mazmorras (conexión con el Creador RPG)
- **🏘 Pueblo**: en el escenario se ve una maqueta (casas, calles, plaza, muralla) hecha con su configuración. **🏗 Abrir en el Creador de Pueblos** lleva el pueblo al Creador de Pueblos; con **💾 Guardar y volver** el diseño vuelve al escenario. La configuración es la misma que usa el Creador de Mundos, así que el juego puede regenerar el pueblo idéntico.
- **⚔ Zona de combate**: área con tipo (caza, élite, jefe, PvP, segura, arena), niveles y una lista de enemigos (modelos de la biblioteca o importados, con cantidad y altura).
- **🕳 Mazmorra**: entrada en el terreno; el interior se diseña en el **Creador de Mazmorras** con el mismo ir y volver.
- **🐉 Enemigo** suelto.

La dirección del Creador RPG se cambia en *Escenario → Enlaces*. Por defecto es `https://narcimarquez-eng.github.io/Creador-de-mundos-Rpg/`; de ahí salen la biblioteca de modelos y el Creador de Mazmorras. El Creador de Pueblos viene incluido (ver arriba). Para que la vuelta desde el Creador de Mazmorras funcione, las dos apps tienen que estar en el mismo sitio (por ejemplo, ambos repositorios en GitHub Pages del mismo usuario).

## Visor
- 🛰 **Órbita**: girar alrededor, acercar y desplazar.
- 🕊 **Vuelo libre**: WASD o flechas, arrastrar para mirar, Q/E para bajar y subir, Shift rápido, la rueda cambia la velocidad.
- 🚶 **Paseo**: a pie a 1,7 m del suelo.
- 🎬 **Recorrido**: la cámara sigue un camino (a ras como un conductor, en persecución o como un dron) a la velocidad que elijas; Espacio pausa.
- ⚙ **Ajustes**: hora del día y ciclo automático, niebla, nombres, contorno de las áreas, calidad, campo de visión y **vistas guardadas** (puntos de vista, inicio, pueblos, zonas, mazmorras).
- 📷 captura de pantalla.

En el móvil hay joystick para moverse y botones para subir y bajar.

## Para el juego
- Todo está en metros. El terreno es un mapa de alturas centrado en el origen; `Escenario.alturaEn(esc, x, z)` da la altura en cualquier punto.
- Los caminos son curvas por puntos de control: `Escenario.muestrearCamino(camino, paso)` da la línea para colocar coches, IA o checkpoints.
- `Escenario.caminoEn(esc, x, z)` dice qué camino pisa un punto, a qué distancia del inicio y con qué superficie (`grava`, `asfalto`, `barro`…): sirve para el agarre, el polvo y el sonido de las ruedas. `Escenario.superficieEn(camino, d)` y `Escenario.proyectarEnCamino(camino, x, z)` hacen lo mismo a partir del camino.
- Las marcas de juego (inicio, meta, controles, coleccionables) son elementos con posición y giro: el juego decide qué hacer con ellas.
- Para un tipo nuevo de elemento (un portal, un spawn de vehículos…) basta con `Escenario.registrarTipo()` y, si se quiere ver en 3D, `registrarDibujo()` en `js/escena-3d.js`. Ver `docs/FORMATO-ESCENARIO.md`.

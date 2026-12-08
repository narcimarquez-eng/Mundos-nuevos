# Atlas de cactus del desierto

`cactus-atlas.webp` (2048 × 1024, con transparencia) y `cactus-atlas.json` (39 piezas). Los usa `js/matorral-desierto.js`.

- **Origen**: `modelos-fuente/desierto/cactus-hoja-magenta.jpg`, una hoja de sprites hecha con Gemini sobre fondo
  magenta liso (las IA de imagen no dan canal alfa: si se pide «fondo transparente», pintan el tablero de ajedrez).
- **Cómo se hace**: `python3 tools/preparar-atlas-cactus.py` quita el fondo, recorta las piezas elegidas y las empaqueta.
- **Piezas** (`capa` en el JSON):
  - `cactus` (14): saguaros, candelabro, órgano, columnas, chollas, nopaleras y cereus, de 1,4 a 6 m.
  - `bajo` (17): biznagas, matas de cactus, mammillaria, agaves, aloes, haworthia y sedum, de 0,35 a 0,9 m.
  - `seco` (8): matorral seco, hierba seca, tocón, una mata con base de tierra y brotes.
- Cada pieza lleva `alto` (m), `ancho` (m, según la proporción de la foto) y `uv` = `[u0, v0, ancho, alto]` (v hacia arriba).
- No se usan las flores ni las tunas de la hoja: son rosas y fucsias, como el fondo, y no se recortan bien.
  Para usarlas, pedir otra hoja con fondo verde puro (#00FF00) solo con flores y frutos.

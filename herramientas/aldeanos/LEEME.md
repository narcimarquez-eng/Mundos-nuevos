# Cómo se hacen los aldeanos

Los tres vecinos del Valle de Montemayor (`glb/personajes/*.glb`) no están
modelados a mano: se construyen sobre el **cuerpo humano procedural** del
repositorio [`narcimarquez-eng/Armaduras-glb`](https://github.com/narcimarquez-eng/Armaduras-glb),
en `public/assets/aistudio/Creador-gemini-Humano-1.0.zip` (carpeta `js/`).

Ese generador hace un humano completo por código —anatomía, cara, pelo, barba—
con esqueleto y catorce animaciones horneadas (`idle`, `walk`, `run`, `jump`,
`swim`…). Aquí solo se le pone la ropa.

## Las piezas

| Archivo | Qué hace |
|---|---|
| `js/ropa-aldeanos.js` | La ropa: camisa, chaleco, faja, pantalón, falda, mandil, hábito, cuerda, sombrero, pañuelo, calzado, vara y cometa. Y quién lleva qué. |
| `index.html` | El banco de pruebas: arma un aldeano y lo devuelve en `.glb`. |
| `forjar.cjs` | Lo arranca sin abrir nada y guarda los tres `.glb`. |

## La regla que importa

**Ninguna prenda lleva medidas a ojo.** Antes de vestir, `medirHuesos()` recorre
el esqueleto y mide la caja de cada hueso contando solo su propia carne (no la de
los huesos que cuelgan de él). Cada prenda se corta a esa medida. Por eso la misma
camisa le vale al alcalde (ancho de hombros), a la molinera (más estrecha) y al
ermitaño (encorvado), que son tres cuerpos distintos.

Lo mismo con lo que llevan en la mano: la vara y la cometa se cuelgan de la muñeca
pero se les quita el giro del brazo (`quaternion.copy(muñeca.getWorldQuaternion().invert())`),
para que queden derechas aunque el brazo esté en pose A.

## Rehacerlos

Hace falta el generador descomprimido en `js/` (los seis archivos del zip:
`character.js`, `procedural.js`, `items.js`, `exporter.js`, `ui.js`, `viewer.js`)
y un servidor estático sobre esta carpeta:

```sh
python3 -m http.server 8099      # desde la carpeta que contiene aldeanos/
node forjar.cjs <carpeta-de-salida>
```

Cada aldeano sale de unos 2,5 MB y 85.000 triángulos, con sus catorce
animaciones dentro. Si algún día pesan demasiado, lo que hay que bajar son los
`radialSegments` del generador, no la ropa.

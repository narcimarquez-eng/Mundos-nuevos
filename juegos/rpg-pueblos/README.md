# Tierras de Valdris · demo RPG

Demo jugable sobre un escenario de Mundos: recorres a pie el mundo, visitas los cuatro pueblos
(donde descansas y ganas XP), limpias las zonas de combate y derrotas al jefe de la zona 3.

El mundo es `mundo.escenario.json`, generado con la plantilla «Mundo RPG» (semilla 7). El
terreno, el agua, los pueblos y los bosques los dibuja `js/escena-3d.js`; la lógica del juego
(movimiento, combate, enemigos, HUD) está en `juego.js`.

## Cómo se ejecuta

Como los módulos de three.js se cargan desde jsDelivr, hay que servirlo por HTTP desde la raíz
del repositorio (no basta con abrir el archivo):

```bash
npx serve .          # o: python3 -m http.server 8000
# y abre http://localhost:8000/juegos/rpg-pueblos/
```

## Controles

- **WASD** o flechas: mover (relativo a la cámara). **Shift**: correr.
- **Arrastrar con el ratón**: girar la cámara. **Rueda**: zoom.
- **Clic** o **Espacio**: atacar con la espada (alcance corto, delante de ti).
- **E**: descansar en la posada (dentro de un pueblo) o consultar la cripta.

## Regenerar el mundo

```bash
node -e "const fs=require('fs');const E=require('./js/escenario-core.js');
const e=E.crear({plantilla:'rpg',semilla:7,nombre:'Tierras de Valdris'});
fs.writeFileSync('juegos/rpg-pueblos/mundo.escenario.json', JSON.stringify(E.serializar(e)));"
```

Otra semilla da otro mapa; los nombres de pueblos y zonas salen de la plantilla.

## Qué es y qué no es

Es una demo para probar la idea: no hay inventario, misiones ni diálogos, y la cripta todavía
no tiene interior (al derrotar al jefe se puede abrir, pero no hay nada dentro).

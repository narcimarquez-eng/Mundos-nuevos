// Prueba lenta (npm run test:lento, varios minutos): 200 semillas por cada dificultad (0, 0,5 y 1) y por cada bioma, y
// 200 por dificultad del mundo pequeño (con sus gemas), todas jugables con la comprobación estricta. Se reparte entre hilos (worker_threads).
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const BIOMAS = ['templado', 'otono', 'desierto', 'nevado', 'volcanico'];
const DIFICULTADES = [0, 0.5, 1];
const N = +(process.env.SEMILLAS || 200);

const CODIGO = `
const { parentPort, workerData } = require('node:worker_threads');
const E = require(workerData.core);
const malos = [];
let intentos = 0;
for (const [sem, d, bioma, mundo] of workerData.casos) {
  const esc = E.crear({ plantilla: 'plataformas', semilla: sem, dificultad: d, bioma, mundo });
  const j = esc.juego;
  intentos += j.intentos;
  const fuera = j.saltos.filter(s => !E.saltoCabe(s, j.habilidades));
  const fueraGemas = (j.gemas || []).flatMap(g => g.saltos.filter(s => !E.saltoCabe(s, j.habilidades)));
  if (!j.jugable || fuera.length || fueraGemas.length || (mundo && j.gemas.length !== 3)) malos.push({ sem, d, bioma, mundo, problemas: j.problemas, fuera, fueraGemas });
}
parentPort.postMessage({ malos, intentos, n: workerData.casos.length });
`;

test(`${N} semillas por dificultad y bioma (y ${N} por dificultad del mundo pequeño): todas jugables (comprobación estricta)`, { timeout: 60 * 60 * 1000 }, async () => {
  const casos = [];
  for (const d of DIFICULTADES) for (const b of BIOMAS) for (let k = 0; k < N; k++) casos.push([1000 + k, d, b, false]);
  // mundo pequeño: otras N semillas por dificultad (el bioma va cambiando)
  for (const d of DIFICULTADES) for (let k = 0; k < N; k++) casos.push([5000 + k, d, BIOMAS[k % BIOMAS.length], true]);
  const hilos = Math.max(1, Math.min(8, os.cpus().length));
  const partes = Array.from({ length: hilos }, (_, i) => casos.filter((_, k) => k % hilos === i));
  const res = await Promise.all(partes.map(p => new Promise((ok, mal) => {
    const w = new Worker(CODIGO, { eval: true, workerData: { casos: p, core: path.join(__dirname, '../../js/escenario-core.js') } });
    w.on('message', ok); w.on('error', mal);
  })));
  const malos = res.flatMap(r => r.malos), intentos = res.reduce((a, r) => a + r.intentos, 0);
  console.log(`${casos.length} niveles, ${(intentos / casos.length).toFixed(2)} intentos de media`);
  assert.deepStrictEqual(malos, []);
});

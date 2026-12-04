// Construye los aldeanos con el cuerpo humano de Armaduras-glb y los guarda en .glb
const { chromium } = require('playwright');
const fs = require('fs');

const SALIDA = process.argv[2] || '/tmp/claude-0/s/048497497967/scratchpad/ver/aldeanos-humanos/salida';
const ENCARGO = [
  ['curro_alcalde', 1.74],
  ['rosario_molinera', 1.66],
  ['ermitano', 1.70]
];

(async () => {
  fs.mkdirSync(SALIDA, { recursive: true });
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 900, height: 700 } });
  p.on('pageerror', (e) => console.log('ERROR DE PÁGINA:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('consola:', m.text()); });
  await p.goto('http://127.0.0.1:8099/aldeanos-humanos/index.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.__listo, null, { timeout: 60000 });

  for (const [clave, alto] of ENCARGO) {
    const r = await p.evaluate(([c, a]) => window.__forjar(c, a).then(
      (x) => x, (e) => ({ error: String(e && e.message || e) })), [clave, alto]);
    if (r.error) { console.log(clave, 'FALLÓ:', r.error); continue; }
    fs.writeFileSync(SALIDA + '/' + clave + '.glb', Buffer.from(r.base64, 'base64'));
    console.log(clave, JSON.stringify(r.medidas));
  }
  await b.close();
})();

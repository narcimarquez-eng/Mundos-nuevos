const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Carga segura del núcleo puro (sin DOM/Three.js) para servir el manifiesto REST de capacidades
let core = null;
try {
  core = require('./js/escenario-core.js');
} catch (err) {
  console.warn('No se pudo precargar escenario-core para /api/*:', err.message);
}

app.use((req, res, next) => {
  if (req.path === '/server.js' || req.path.startsWith('/node_modules')) {
    return res.status(404).end();
  }
  next();
});

// --- API REST de descubrimiento y capacidades del Creador de Escenarios 3D ---
app.get('/api/info', (_req, res) => {
  res.json({
    nombre: 'Mundos 3D · Creador y Visor de Escenarios',
    versionAPI: '2.0.0',
    formato: core ? core.FORMATO : 'escenario-3d',
    versionFormato: core ? core.VERSION : 1,
    rutas: {
      editor: '/',
      visor: '/visor.html',
      pueblos: '/creador-de-pueblos.html',
      apiInfo: '/api/info',
      apiCapacidades: '/api/capacidades',
      apiPlantillas: '/api/plantillas',
      apiElementos: '/api/elementos',
      apiArboles: '/api/arboles'
    },
    apiNavegador: 'window.MundoAPI'
  });
});

app.get('/api/plantillas', (_req, res) => {
  if (!core) return res.status(503).json({ error: 'Núcleo no disponible' });
  const lista = Object.values(core.PLANTILLAS || {}).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    icono: p.icono || '',
    desc: p.desc || '',
    tam: p.tam || (p.fijo && p.fijo.tam) || 512,
    bioma: p.bioma || 'templado'
  }));
  res.json({ total: lista.length, plantillas: lista });
});

app.get('/api/elementos', (_req, res) => {
  if (!core) return res.status(503).json({ error: 'Núcleo no disponible' });
  const lista = Object.values(core.TIPOS || {}).map((t) => ({
    id: t.id,
    nombre: t.nombre,
    icono: t.icono || '',
    grupo: t.grupo || 'otros',
    forma: t.forma || 'punto',
    props: t.props || {},
    campos: (t.campos || []).map((c) => ({ clave: c.k, nombre: c.n, tipo: c.t }))
  }));
  res.json({ total: lista.length, grupos: core.GRUPOS || [], elementos: lista });
});

app.get('/api/arboles', (_req, res) => {
  if (!core) return res.status(503).json({ error: 'Núcleo no disponible' });
  const especies = (core.ESPECIES || []).map(([id, nombre]) => {
    const glb = (core.ARBOLES_GLB && core.ARBOLES_GLB[id]) || (core.ARBOLES_EZ && core.ARBOLES_EZ[id]);
    return {
      id,
      nombre,
      motor: glb ? (glb.ezTree ? 'ez-tree' : 'glb') : (id === 'mixto' ? 'bioma' : 'procedural-sencillo'),
      altoDefecto: glb ? glb.alto : 10
    };
  });
  res.json({ total: especies.length, especies, mezclaBioma: core.MEZCLA_BIOMA || {} });
});

app.get('/api/capacidades', (_req, res) => {
  if (!core) return res.status(503).json({ error: 'Núcleo no disponible' });
  res.json({
    versionAPI: '2.0.0',
    formato: core.FORMATO,
    versionFormato: core.VERSION,
    plantillas: Object.keys(core.PLANTILLAS || {}),
    elementos: Object.keys(core.TIPOS || {}),
    especiesArboles: (core.ESPECIES || []).map(([id, nombre]) => ({ id, nombre })),
    biomas: Object.keys(core.BIOMAS || {}),
    materialesTerreno: core.MATERIALES || [],
    rocasPared: core.ROCAS_PARED || [],
    tiposTerreno: core.TIPOS_TERRENO || [],
    tiposCamino: core.TIPOS_CAMINO || [],
    climas: core.CLIMAS || [],
    praderaAuto: ['hierba', 'flores', 'hierbaAlta', 'juncos', 'trigo', 'bambu'],
    interacciones: ['puerta_monumental', 'portal_magico', 'cofre_tesoro', 'monolito']
  });
});

app.use(
  express.static(__dirname, {
    dotfiles: 'ignore',
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.glb')) {
        res.setHeader('Content-Type', 'model/gltf-binary');
      }
    },
  })
);

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});


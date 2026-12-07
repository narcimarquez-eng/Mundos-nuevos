// Generador PBR de mapas de normales tangentes (Sobel multiescala) y mapas de rugosidad a partir de texturas fotográficas o canvas.
// Permite que piedra, madera, tejados, adoquines, estuco, telas y metales respondan con relieve real a la luz solar y al IBL.
(function (root) {
  'use strict';

  const cacheMapas = new Map();
  const cacheMicro = new Map();

  // Sintetiza normalMap (OpenGL Y-up) y roughnessMap a partir de un elemento <img> o <canvas>
  function sintetizarDesdeFuente(THREE, fuente, opts) {
    if (!fuente || typeof document === 'undefined') return null;
    const o = opts || {};
    const tam = o.tam || 256;
    const fuerza = o.fuerza != null ? o.fuerza : 2.8;
    const rugMin = o.rugMin != null ? o.rugMin : 0.56;
    const rugMax = o.rugMax != null ? o.rugMax : 0.94;
    const invertir = !!o.invertir;

    const cvSrc = document.createElement('canvas');
    cvSrc.width = cvSrc.height = tam;
    const ctxSrc = cvSrc.getContext('2d', { willReadFrequently: true });
    try {
      ctxSrc.drawImage(fuente, 0, 0, tam, tam);
    } catch (e) {
      return null;
    }
    let data;
    try {
      data = ctxSrc.getImageData(0, 0, tam, tam).data;
    } catch (e) {
      return null;
    }

    const n = tam * tam;
    const raw = new Float32Array(n);
    let minL = 1, maxL = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 4;
      let l = (data[k] * 0.299 + data[k + 1] * 0.587 + data[k + 2] * 0.114) / 255;
      if (invertir) l = 1 - l;
      raw[i] = l;
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
    const invR = 1 / Math.max(0.08, maxL - minL);
    const hBase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      hBase[i] = Math.max(0, Math.min(1, (raw[i] - minL) * invR));
    }

    // Suavizado ligero 3x3 para eliminar ruido JPEG preservando juntas, vetas y biseles
    const hSmooth = new Float32Array(n);
    const idxP = (x, y) => ((y + tam) % tam) * tam + ((x + tam) % tam);
    for (let y = 0; y < tam; y++) {
      for (let x = 0; x < tam; x++) {
        const c = hBase[idxP(x, y)] * 4 +
          hBase[idxP(x - 1, y)] * 2 + hBase[idxP(x + 1, y)] * 2 +
          hBase[idxP(x, y - 1)] * 2 + hBase[idxP(x, y + 1)] * 2 +
          hBase[idxP(x - 1, y - 1)] + hBase[idxP(x + 1, y - 1)] +
          hBase[idxP(x - 1, y + 1)] + hBase[idxP(x + 1, y + 1)];
        hSmooth[y * tam + x] = c / 16;
      }
    }

    const cvNorm = document.createElement('canvas');
    cvNorm.width = cvNorm.height = tam;
    const ctxN = cvNorm.getContext('2d');
    const imN = ctxN.createImageData(tam, tam);

    const cvRough = document.createElement('canvas');
    cvRough.width = cvRough.height = tam;
    const ctxR = cvRough.getContext('2d');
    const imR = ctxR.createImageData(tam, tam);

    const hS = (x, y) => hSmooth[idxP(x, y)];
    const hB = (x, y) => hBase[idxP(x, y)];

    for (let y = 0; y < tam; y++) {
      for (let x = 0; x < tam; x++) {
        // Sobel fino (micro-relieve) + Sobel paso 2 (biseles de piedra/tablones/tejas)
        const tl = hB(x - 1, y - 1), t = hB(x, y - 1), tr = hB(x + 1, y - 1);
        const l = hB(x - 1, y), r = hB(x + 1, y);
        const bl = hB(x - 1, y + 1), b = hB(x, y + 1), br = hB(x + 1, y + 1);
        const dx1 = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const dy1 = (bl + 2 * b + br) - (tl + 2 * t + tr);

        const tl2 = hS(x - 2, y - 2), t2 = hS(x, y - 2), tr2 = hS(x + 2, y - 2);
        const l2 = hS(x - 2, y), r2 = hS(x + 2, y);
        const bl2 = hS(x - 2, y + 2), b2 = hS(x, y + 2), br2 = hS(x + 2, y + 2);
        const dx2 = (tr2 + 2 * r2 + br2) - (tl2 + 2 * l2 + bl2);
        const dy2 = (bl2 + 2 * b2 + br2) - (tl2 + 2 * t2 + tr2);

        const dx = dx1 * 0.48 + dx2 * 0.52;
        const dy = dy1 * 0.48 + dy2 * 0.52;
        const nx = -dx * fuerza;
        const ny = dy * fuerza;
        const nz = 1.0;
        const inv = 1 / Math.hypot(nx, ny, nz);

        const o4 = (y * tam + x) * 4;
        imN.data[o4] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        imN.data[o4 + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        imN.data[o4 + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
        imN.data[o4 + 3] = 255;

        // Rugosidad física: juntas/grietas oscuras son mates (rugMax), caras salientes captan reflejo rasante (rugMin)
        const hVal = hSmooth[y * tam + x];
        const edgeBoost = Math.min(0.14, Math.hypot(dx, dy) * 0.12);
        const rough = Math.max(0.08, Math.min(0.99, rugMax + (rugMin - rugMax) * hVal + edgeBoost));
        const rByte = Math.round(rough * 255);
        imR.data[o4] = imR.data[o4 + 1] = imR.data[o4 + 2] = rByte;
        imR.data[o4 + 3] = 255;
      }
    }

    ctxN.putImageData(imN, 0, 0);
    ctxR.putImageData(imR, 0, 0);

    const makeTex = (cv) => {
      const tex = new THREE.CanvasTexture(cv);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      if (THREE.NoColorSpace) tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };
    return { normalMap: makeTex(cvNorm), roughnessMap: makeTex(cvRough), cvNorm, cvRough };
  }

  function clonarMapeo(THREE, baseTex, refTex) {
    if (!baseTex || !refTex) return baseTex;
    const sameParams =
      baseTex.wrapS === refTex.wrapS &&
      baseTex.wrapT === refTex.wrapT &&
      baseTex.flipY === refTex.flipY &&
      baseTex.channel === refTex.channel &&
      baseTex.repeat.x === refTex.repeat.x &&
      baseTex.repeat.y === refTex.repeat.y &&
      baseTex.offset.x === refTex.offset.x &&
      baseTex.offset.y === refTex.offset.y &&
      baseTex.rotation === refTex.rotation;
    if (sameParams) return baseTex;
    const t = new THREE.Texture();
    t.source = baseTex.source;
    t.wrapS = refTex.wrapS;
    t.wrapT = refTex.wrapT;
    t.flipY = refTex.flipY;
    if (refTex.channel != null) t.channel = refTex.channel;
    t.repeat.copy(refTex.repeat);
    t.offset.copy(refTex.offset);
    t.center.copy(refTex.center);
    t.rotation = refTex.rotation;
    t.anisotropy = 4;
    if (THREE.NoColorSpace) t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  }

  function aplicarSobreMaterial(THREE, mat, set, refTex, opts) {
    if (!mat || !set) return;
    const o = opts || {};
    const escala = o.escala != null ? o.escala : 1.0;
    const nMap = refTex ? clonarMapeo(THREE, set.normalMap, refTex) : set.normalMap;
    mat.normalMap = nMap;
    if (mat.normalScale && mat.normalScale.set) mat.normalScale.set(escala, escala);
    else mat.normalScale = new THREE.Vector2(escala, escala);
    if (o.conRugosidad !== false && set.roughnessMap) {
      const rMap = refTex ? clonarMapeo(THREE, set.roughnessMap, refTex) : set.roughnessMap;
      mat.roughnessMap = rMap;
      mat.roughness = o.roughnessFactor != null ? o.roughnessFactor : 1.0;
    }
    if (o.mantenerBump !== true) mat.bumpMap = null;
    if (o.env != null) mat.envMapIntensity = o.env;
    mat.needsUpdate = true;
  }

  // Aplica mapas de normales y rugosidad derivados de una textura fotográfica (síncrono si ya cargó, asíncrono si aún carga)
  function aplicarRelieveFoto(THREE, mat, tex, opts) {
    if (!THREE || !mat || !tex || typeof document === 'undefined') return;
    const o = opts || {};
    const fuerza = o.fuerza != null ? o.fuerza : 2.8;
    const rugMin = o.rugMin != null ? o.rugMin : 0.56;
    const rugMax = o.rugMax != null ? o.rugMax : 0.94;
    const tam = o.tam || 256;

    const ejecutar = () => {
      const img = tex.image;
      if (!img) return;
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      if (!w || !h) return;
      const srcId = (img.currentSrc || img.src || tex.uuid);
      const clave = `${srcId}|${fuerza}|${rugMin}|${rugMax}|${tam}|${o.invertir ? 1 : 0}`;
      let set = cacheMapas.get(clave);
      if (!set) {
        set = sintetizarDesdeFuente(THREE, img, { tam, fuerza, rugMin, rugMax, invertir: o.invertir });
        if (set) cacheMapas.set(clave, set);
      }
      if (set) aplicarSobreMaterial(THREE, mat, set, tex, o);
    };

    const img = tex.image;
    const lista = img && (img instanceof HTMLCanvasElement || (img.complete && (img.naturalWidth || img.width) > 0));
    if (lista) {
      ejecutar();
    } else if (img && typeof img.addEventListener === 'function') {
      img.addEventListener('load', ejecutar, { once: true });
    } else {
      // TextureLoader asigna tex.image inmediatamente en navegador, pero por si tarda un frame:
      let intentos = 0;
      const esperar = () => {
        if (tex.image) {
          if (tex.image instanceof HTMLCanvasElement || (tex.image.complete && (tex.image.naturalWidth || tex.image.width) > 0)) {
            ejecutar();
          } else if (typeof tex.image.addEventListener === 'function') {
            tex.image.addEventListener('load', ejecutar, { once: true });
          }
        } else if (++intentos < 20) {
          setTimeout(esperar, 80);
        }
      };
      setTimeout(esperar, 30);
    }
  }

  // Convierte un canvas procedural (atlas, lonas, piedra sintética) en normalMap + roughnessMap
  function desdeCanvas(THREE, canvas, opts) {
    if (!THREE || !canvas) return null;
    const o = opts || {};
    const clave = 'cv:' + (o.clave || Math.random()) + '|' + (o.fuerza || 2.8);
    if (o.clave && cacheMapas.has(clave)) return cacheMapas.get(clave);
    const set = sintetizarDesdeFuente(THREE, canvas, o);
    if (set && o.clave) cacheMapas.set(clave, set);
    return set;
  }

  // Micro-relieve procedural cacheado para metales forjados, bronce, terracota y rocas sin foto
  function microRelieve(THREE, tipo) {
    if (!THREE || typeof document === 'undefined') return null;
    const k = tipo || 'piedra';
    if (cacheMicro.has(k)) return cacheMicro.get(k);
    const tam = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = tam;
    const ctx = cv.getContext('2d');
    const im = ctx.createImageData(tam, tam);
    const hash = (x, y, s) => {
      let h = Math.imul((x & 127) + 374761393, 668265263) ^ Math.imul((y & 127) + 1274126177, 2246822519) ^ s;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const vnoise = (fx, fy, f, s) => {
      const px = fx * f, py = fy * f;
      const ix = Math.floor(px), iy = Math.floor(py);
      const tx = px - ix, ty = py - iy;
      const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty);
      const a = hash(ix, iy, s), b = hash(ix + 1, iy, s);
      const c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    for (let y = 0; y < tam; y++) {
      for (let x = 0; x < tam; x++) {
        const u = x / tam, v = y / tam;
        let h;
        if (k === 'metal') {
          // Hierro/bronce martilleado fino
          h = vnoise(u, v, 8, 11) * 0.55 + vnoise(u, v, 20, 29) * 0.30 + vnoise(u, v, 40, 71) * 0.15;
        } else if (k === 'terracota') {
          // Estrías horizontales de torno cerámico + grano mineral
          h = Math.sin(v * Math.PI * 24) * 0.16 + 0.5 + vnoise(u, v, 16, 43) * 0.35;
        } else {
          // Roca fracturada con facetas
          h = vnoise(u, v, 6, 17) * 0.55 + vnoise(u, v, 14, 53) * 0.30 + vnoise(u, v, 32, 97) * 0.15;
        }
        const byte = Math.max(0, Math.min(255, Math.round(h * 255)));
        const o4 = (y * tam + x) * 4;
        im.data[o4] = im.data[o4 + 1] = im.data[o4 + 2] = byte;
        im.data[o4 + 3] = 255;
      }
    }
    ctx.putImageData(im, 0, 0);
    const fuerza = k === 'metal' ? 1.8 : (k === 'terracota' ? 2.1 : 3.4);
    const set = sintetizarDesdeFuente(THREE, cv, {
      tam, fuerza,
      rugMin: k === 'metal' ? 0.26 : (k === 'terracota' ? 0.64 : 0.68),
      rugMax: k === 'metal' ? 0.54 : (k === 'terracota' ? 0.90 : 0.96)
    });
    if (set) {
      set.normalMap.repeat.set(k === 'metal' ? 3 : 2, k === 'metal' ? 3 : 2);
      set.roughnessMap.repeat.set(k === 'metal' ? 3 : 2, k === 'metal' ? 3 : 2);
      cacheMicro.set(k, set);
    }
    return set;
  }

  const api = { sintetizarDesdeFuente, aplicarRelieveFoto, desdeCanvas, microRelieve };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PBRRelieve = api;
})(typeof window !== 'undefined' ? window : globalThis);

// Saguaro 3D sencillo (especie «cactus» de los árboles y adorno «cactus»): tronco torneado con 12 costillas y punta en
// cúpula, y brazos que salen en curva y suben. La piel es una textura dibujada en un lienzo (costillas claras y surcos
// oscuros, areolas con espinas), alineada con las costillas de la malla. Alto: 10 m (se escala como los demás árboles).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COSTILLAS = 12;
const ALTO_TEX = 1.6;  // metros de tronco que cubre la textura en vertical (se repite)

// Radio con costillas: crestas en los múltiplos de 1/12 de vuelta (donde la textura pone las areolas)
const costilla = u => 1 + 0.085 * Math.cos(u * Math.PI * 2 * COSTILLAS);

// Pone el color de vértice: blanco, y la base algo seca y parda
function colorBase(g, ySuelo) {
  const P = g.attributes.position, c = new Float32Array(P.count * 3);
  for (let k = 0; k < P.count; k++) {
    const t = Math.min(1, Math.max(0, (P.getY(k) - ySuelo) / 0.9));
    c[k * 3] = 0.78 + 0.22 * t; c[k * 3 + 1] = 0.72 + 0.28 * t; c[k * 3 + 2] = 0.6 + 0.4 * t;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// Tronco: perfil torneado de radio r y alto h desde y = 0, con cúpula arriba
function tronco(r, h) {
  const perfil = [new THREE.Vector2(0.001, 0)], recto = h - r * 1.1;
  for (let k = 0; k <= 10; k++) perfil.push(new THREE.Vector2(r * (1.06 - 0.08 * k / 10), recto * k / 10));
  for (let k = 1; k <= 7; k++) { const a = k / 7 * Math.PI / 2; perfil.push(new THREE.Vector2(Math.max(0.002, r * 0.98 * Math.cos(a)), recto + r * 1.1 * Math.sin(a))); }
  const g = new THREE.LatheGeometry(perfil, 36);
  const P = g.attributes.position, uv = g.attributes.uv;
  for (let k = 0; k < P.count; k++) {
    const u = uv.getX(k), f = costilla(u);
    P.setX(k, P.getX(k) * f); P.setZ(k, P.getZ(k) * f);
    uv.setXY(k, u, P.getY(k) / ALTO_TEX);
  }
  g.computeVertexNormals();
  return g;
}

// Brazo: tubo con costillas por una curva que sale del tronco en horizontal y sube, terminado en cúpula
function brazo(r, origen, lado, salida, alto) {
  const p0 = origen.clone(), p1 = origen.clone().add(lado.clone().multiplyScalar(salida * 1.15));
  const p2 = p1.clone().add(new THREE.Vector3(0, alto * 0.55, 0)), p3 = p1.clone().add(new THREE.Vector3(0, alto, 0));
  p1.y -= r * 0.4;
  const curva = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
  const nT = 24, nR = 24;
  const g = new THREE.TubeGeometry(curva, nT, r, nR, false);
  const P = g.attributes.position, uv = g.attributes.uv, c = new THREE.Vector3(), v = new THREE.Vector3();
  const largo = curva.getLength();
  for (let i = 0; i <= nT; i++) {
    curva.getPointAt(i / nT, c);
    for (let j = 0; j <= nR; j++) {
      const k = i * (nR + 1) + j, u = j / nR;
      // el brazo se estrecha un poco donde nace y crece hacia la punta, como los de verdad
      const s = costilla(u) * (0.82 + 0.18 * Math.min(1, i / (nT * 0.35)));
      v.set(P.getX(k), P.getY(k), P.getZ(k)).sub(c).multiplyScalar(s).add(c);
      P.setXYZ(k, v.x, v.y, v.z);
      uv.setXY(k, u, i / nT * largo / ALTO_TEX);
    }
  }
  g.computeVertexNormals();
  // cúpula de la punta
  const perfil = [];
  for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI / 2; perfil.push(new THREE.Vector2(Math.max(0.002, r * Math.cos(a)), r * 1.05 * Math.sin(a))); }
  const cup = new THREE.LatheGeometry(perfil, nR);
  const Q = cup.attributes.position, uq = cup.attributes.uv;
  for (let k = 0; k < Q.count; k++) { const f = costilla(uq.getX(k)); Q.setX(k, Q.getX(k) * f); Q.setZ(k, Q.getZ(k) * f); uq.setXY(k, uq.getX(k), (largo + Q.getY(k)) / ALTO_TEX); }
  cup.computeVertexNormals();
  cup.translate(p3.x, p3.y, p3.z);
  return [g.toNonIndexed(), cup.toNonIndexed()];
}

let GEO = null;
export function geoSaguaro() {
  if (GEO) return GEO;
  const partes = [tronco(0.42, 10).toNonIndexed()];
  const brazos = [[0.95, 3.6, 0.85, 3.2, 0.29], [-0.6, 5.0, 0.7, 2.6, 0.26], [2.6, 4.3, 0.6, 1.9, 0.24]];
  for (const [ang, y, salida, alto, r] of brazos) {
    const lado = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    partes.push(...brazo(r, new THREE.Vector3(0, y, 0).add(lado.clone().multiplyScalar(0.2)), lado, salida, alto));
  }
  for (const p of partes) colorBase(p, 0);
  GEO = mergeGeometries(partes, false);
  return GEO;
}

// Piel del saguaro: una vuelta completa (12 costillas) en horizontal, ALTO_TEX metros en vertical; se repite en V
function texturaPiel() {
  const W = 768, H = 512, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), paso = W / COSTILLAS;
  let s = 12345; const rnd = () => ((s = Math.imul(s, 1103515245) + 12345 >>> 0) / 4294967296);
  // costillas: cresta clara en u = k/12, surco oscuro entre medias
  for (let px = 0; px < W; px++) {
    const f = (px / paso) % 1, d = Math.min(f, 1 - f) * 2;       // 0 en la cresta, 1 en el surco
    const l = Math.pow(1 - d, 0.8);
    x.fillStyle = `rgb(${Math.round(84 + 74 * l)},${Math.round(100 + 72 * l)},${Math.round(64 + 52 * l)})`; // verde oliva grisáceo, como las fotos del atlas
    x.fillRect(px, 0, 1, H);
  }
  // vetas verticales finas y manchas suaves
  for (let k = 0; k < 900; k++) {
    x.fillStyle = rnd() < 0.5 ? 'rgba(30,50,25,0.07)' : 'rgba(170,190,120,0.06)';
    x.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 10 + rnd() * 60);
  }
  // areolas con espinas a lo largo de cada cresta (repetibles en vertical: se dibujan también desplazadas H)
  const areola = (cx, cy) => {
    x.strokeStyle = 'rgba(225,212,175,0.85)'; x.lineWidth = 1;
    for (let e = 0; e < 7; e++) {
      const a = rnd() * Math.PI * 2, l = 5 + rnd() * 9;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l * 0.8); x.stroke();
    }
    x.fillStyle = '#d8ccae'; x.beginPath(); x.arc(cx, cy, 2.4, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(90,70,40,0.6)'; x.beginPath(); x.arc(cx, cy + 0.6, 1.1, 0, Math.PI * 2); x.fill();
  };
  for (let k = 0; k <= COSTILLAS; k++) {
    const cx = k * paso, desf = rnd() * 20;
    for (let cy = desf; cy < H; cy += 22 + rnd() * 6) for (const dy of [0, -H, H]) for (const dx of [0, -W, W]) if (cx + dx > -20 && cx + dx < W + 20) areola(cx + dx + (rnd() - 0.5) * 2, cy + dy);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let MAT = null;
export function materialCactus() {
  if (!MAT) MAT = new THREE.MeshStandardMaterial({ map: texturaPiel(), vertexColors: true, roughness: 0.78, metalness: 0 });
  return MAT;
}

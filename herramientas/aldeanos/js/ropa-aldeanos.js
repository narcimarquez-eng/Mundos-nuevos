import * as THREE from 'three';

// Ropa de aldeano para el cuerpo humano procedural del repositorio Armaduras-glb
// (Creador-gemini-Humano). Cada prenda se cuelga del hueso que le toca, así que se
// mueve con la animación: la camisa del torso, las perneras de los muslos, el
// sombrero de la cabeza, la vara de la muñeca.
//
// Nada va a ojo: antes de vestir se mide la caja de cada hueso (solo su propia
// carne, sin la de los huesos que cuelgan de él) y cada prenda se corta a esa
// medida. Así la misma ropa le vale al alcalde, a la molinera y al ermitaño,
// que tienen cuerpos distintos.

// ---------------------------------------------------------------------------
// Medición del cuerpo
// ---------------------------------------------------------------------------

function medirHuesos(rig) {
  const huesos = new Set(Object.values(rig));
  const M = {};
  const inv = new THREE.Matrix4();
  const aux = new THREE.Matrix4();
  Object.keys(rig).forEach((clave) => {
    const hueso = rig[clave];
    hueso.updateMatrixWorld(true);
    inv.copy(hueso.matrixWorld).invert();
    const caja = new THREE.Box3();
    let hay = false;
    hueso.traverse((o) => {
      if (o === hueso) return;
      if (huesos.has(o)) return;              // la carne de los hijos no cuenta
      let p = o.parent, deOtro = false;
      while (p && p !== hueso) { if (huesos.has(p)) { deOtro = true; break; } p = p.parent; }
      if (deOtro || !o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      aux.multiplyMatrices(inv, o.matrixWorld);
      caja.union(o.geometry.boundingBox.clone().applyMatrix4(aux));
      hay = true;
    });
    if (!hay) return;
    const t = new THREE.Vector3(); caja.getSize(t);
    const c = new THREE.Vector3(); caja.getCenter(c);
    M[clave] = {
      caja, centro: c, tam: t,
      radio: Math.max(t.x, t.z) / 2,
      alto: t.y, arriba: caja.max.y, abajo: caja.min.y
    };
  });
  return M;
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function tela(color, rugosidad) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: rugosidad === undefined ? 0.88 : rugosidad,
    metalness: 0.0,
    side: THREE.DoubleSide
  });
}

function poner(hueso, malla) {
  malla.castShadow = true;
  malla.receiveShadow = true;
  malla.userData.zone = 'items';
  hueso.add(malla);
  return malla;
}

// Funda: un tubo cerrado que envuelve un hueso de punta a punta, con holgura
function funda(hueso, m, mat, opciones) {
  if (!m) return null;
  const o = opciones || {};
  const holgura = o.holgura === undefined ? 1.14 : o.holgura;
  const desde = o.desde === undefined ? 0 : o.desde;     // 0 = arriba del hueso, 1 = abajo
  const hasta = o.hasta === undefined ? 1 : o.hasta;
  const yA = m.arriba - (m.arriba - m.abajo) * desde;
  const yB = m.arriba - (m.arriba - m.abajo) * hasta;
  const alto = Math.abs(yA - yB);
  if (alto < 0.004) return null;
  const rA = (o.rArriba === undefined ? m.radio : o.rArriba) * holgura;
  const rB = (o.rAbajo === undefined ? m.radio : o.rAbajo) * holgura;
  const g = new THREE.CylinderGeometry(rA, rB, alto, o.lados || 20, 1, false);
  const malla = new THREE.Mesh(g, mat);
  malla.position.set(m.centro.x, (yA + yB) / 2, m.centro.z * 0.6);
  if (o.aplastar) malla.scale.z = o.aplastar;
  return poner(hueso, malla);
}

// Lienzo de revolución para faldas y hábitos: cae desde la cintura hasta el suelo
function campana(hueso, mCintura, mat, opciones) {
  const o = opciones || {};
  const alto = o.alto;
  const g = new THREE.CylinderGeometry(o.rArriba, o.rAbajo, alto, o.lados || 28, 3, true);
  const malla = new THREE.Mesh(g, mat);
  malla.position.set(0, o.yArriba - alto / 2, 0);
  const tapa = new THREE.Mesh(new THREE.CircleGeometry(o.rAbajo, o.lados || 28), mat);
  tapa.rotation.x = Math.PI / 2;
  tapa.position.y = -alto / 2;
  malla.add(tapa);
  return poner(hueso, malla);
}

// ---------------------------------------------------------------------------
// Prendas
// ---------------------------------------------------------------------------

function camisa(rig, M, mat, o) {
  o = o || {};
  const t = M.torso;
  if (t) {
    const largo = t.alto * (o.largo === undefined ? 0.88 : o.largo);
    const r = t.radio;
    const perfil = [
      [0.00, r * 0.78], [0.10, r * 0.80], [0.34, r * 0.86],
      [0.62, r * 0.98], [0.86, r * 1.03], [0.97, r * 0.92], [1.00, r * 0.46]
    ].map((p) => new THREE.Vector2(p[1], -largo + largo * p[0]));
    const g = new THREE.LatheGeometry(perfil, 26);
    const malla = new THREE.Mesh(g, mat);
    malla.position.set(0, t.arriba - t.alto * 0.02, t.centro.z * 0.4);
    malla.scale.z = 0.92;
    poner(rig.torso, malla);
  }
  const manga = o.manga || 'remangada';
  if (manga !== 'ninguna') {
    ['upperArmL', 'upperArmR'].forEach((k) => funda(rig[k], M[k], mat, { holgura: 1.08, hasta: manga === 'corta' ? 0.55 : 1 }));
    if (manga === 'larga') {
      ['forearmL', 'forearmR'].forEach((k) => funda(rig[k], M[k], mat, { holgura: 1.09, hasta: 0.92 }));
    }
  }
}

function pantalon(rig, M, mat, o) {
  o = o || {};
  const t = M.torso;
  if (t) {
    const alto = t.alto * 0.34;
    const g = new THREE.CylinderGeometry(t.radio * 0.82, t.radio * 0.88, alto, 24, 2, false);
    const malla = new THREE.Mesh(g, mat);
    malla.position.set(0, t.abajo + alto * 0.44, t.centro.z * 0.4);
    malla.scale.z = 0.92;
    poner(rig.torso, malla);
  }
  ['thighL', 'thighR'].forEach((k) => funda(rig[k], M[k], mat, { holgura: 1.07 }));
  if (o.largo !== 'corto') {
    ['shinL', 'shinR'].forEach((k) => funda(rig[k], M[k], mat, { holgura: 1.06, hasta: 0.96 }));
  }
}

function faldaLarga(rig, M, mat, o) {
  o = o || {};
  const t = M.torso, mu = M.thighL;
  if (!t) return;
  const sueloY = (mu ? t.abajo - (mu.arriba - mu.abajo) : t.abajo - 0.5) - (o.sobresuelo || 0.06);
  const yArriba = t.abajo + t.alto * (o.cintura === undefined ? 0.34 : o.cintura);
  campana(rig.torso, t, mat, {
    alto: yArriba - sueloY,
    yArriba,
    rArriba: t.radio * 0.92,
    rAbajo: t.radio * (o.vuelo || 1.75),
    lados: 28
  });
}

function mandil(rig, M, mat) {
  const t = M.torso;
  if (!t) return;
  const peto = new THREE.Mesh(new THREE.BoxGeometry(t.radio * 1.25, t.alto * 0.40, 0.014), mat);
  peto.position.set(0, t.arriba - t.alto * 0.34, t.radio * 0.84);
  poner(rig.torso, peto);
  const faldonAlto = t.alto * 1.05;
  const faldon = new THREE.Mesh(new THREE.CylinderGeometry(t.radio * 0.94, t.radio * 2.05, faldonAlto, 22, 1, true, -1.00, 2.00), mat);
  faldon.position.set(0, t.abajo + t.alto * 0.32 - faldonAlto / 2, 0);
  poner(rig.torso, faldon);
}

function faja(rig, M, mat) {
  const t = M.torso;
  if (!t) return;
  const alto = t.alto * 0.16;
  const g = new THREE.CylinderGeometry(t.radio * 0.92, t.radio * 0.96, alto, 24, 1, true);
  const malla = new THREE.Mesh(g, mat);
  malla.position.set(0, t.abajo + t.alto * 0.26, t.centro.z * 0.4);
  malla.scale.z = 0.94;
  poner(rig.torso, malla);
}

function chaleco(rig, M, mat) {
  const t = M.torso;
  if (!t) return;
  // El chaleco sigue el mismo perfil que la camisa, un pelo más ancho, y le falta
  // el gajo de delante: así se ve la camisa por el medio, como un chaleco abierto.
  const largo = t.alto * 0.62;
  const r = t.radio;
  const perfil = [
    [0.00, r * 0.86], [0.26, r * 0.92], [0.58, r * 1.03],
    [0.86, r * 1.09], [1.00, r * 0.98]
  ].map((p) => new THREE.Vector2(p[1], -largo + largo * p[0]));
  const hueco = 0.95;   // radianes de abertura en el pecho
  const g = new THREE.LatheGeometry(perfil, 22, hueco / 2, Math.PI * 2 - hueco);
  const malla = new THREE.Mesh(g, mat);
  malla.position.set(0, t.arriba - t.alto * 0.10, t.centro.z * 0.4);
  // El torno empieza en +X, así que hay que girarlo para que la abertura caiga al pecho
  malla.rotation.y = -Math.PI / 2;
  malla.scale.x = 0.92;
  poner(rig.torso, malla);
}

function cuerda(rig, M, mat) {
  const t = M.torso;
  if (!t) return;
  const y = t.abajo + t.alto * 0.26;
  const aro = new THREE.Mesh(new THREE.TorusGeometry(t.radio * 1.16, t.radio * 0.085, 8, 26), mat);
  aro.rotation.x = Math.PI / 2;
  aro.scale.z = 0.92;
  aro.position.y = y;
  poner(rig.torso, aro);
  const nudo = new THREE.Mesh(new THREE.SphereGeometry(t.radio * 0.16, 10, 8), mat);
  nudo.position.set(t.radio * 0.30, y, t.radio * 1.05);
  poner(rig.torso, nudo);
  for (let i = 0; i < 2; i++) {
    const largo = t.alto * (0.30 + i * 0.10);
    const cabo = new THREE.Mesh(new THREE.CylinderGeometry(t.radio * 0.055, t.radio * 0.045, largo, 6), mat);
    cabo.position.set(t.radio * (0.22 + i * 0.22), y - largo / 2 - t.radio * 0.10, t.radio * 1.02);
    poner(rig.torso, cabo);
  }
}

function capucha(rig, M, mat) {
  const t = M.torso, h = M.head;
  if (!t || !h) return;
  const m = new THREE.Mesh(new THREE.SphereGeometry(h.radio * 1.05, 16, 12), mat);
  m.scale.set(0.95, 1.05, 0.70);
  m.position.set(0, t.arriba - h.radio * 0.75, -h.radio * 0.80);
  poner(rig.torso, m);
}

function sombreroCordobes(rig, M, mat, matCinta) {
  const h = M.head;
  if (!h) return;
  const g = new THREE.Group();
  const r = h.radio;
  const ala = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.62, r * 1.62, r * 0.10, 28), mat);
  ala.position.y = h.arriba - r * 0.62;
  g.add(ala);
  const copa = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.90, r * 0.98, r * 0.78, 24), mat);
  copa.position.y = h.arriba - r * 0.20;
  g.add(copa);
  const cinta = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, r * 0.20, 24), matCinta);
  cinta.position.y = h.arriba - r * 0.52;
  g.add(cinta);
  g.children.forEach((m) => { m.castShadow = true; m.userData.zone = 'items'; });
  g.rotation.x = -0.20;
  g.position.z = -r * 0.10;
  g.userData.zone = 'items';
  rig.head.add(g);
}

function panuelo(rig, M, mat) {
  const h = M.head;
  if (!h) return;
  const r = h.radio;
  const casquete = new THREE.Mesh(new THREE.SphereGeometry(r * 1.03, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), mat);
  casquete.position.y = h.centro.y + r * 0.10;
  poner(rig.head, casquete);
  const cinta = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, r * 0.26, 22), mat);
  cinta.position.y = h.centro.y + r * 0.34;
  poner(rig.head, cinta);
  const nudo = new THREE.Mesh(new THREE.SphereGeometry(r * 0.32, 10, 8), mat);
  nudo.position.set(0, h.centro.y + r * 0.22, -r * 0.98);
  poner(rig.head, nudo);
}

function calzado(rig, M, mat, cana) {
  ['ankleL', 'ankleR'].forEach((k) => {
    const m = M[k];
    if (!m) return;
    const bota = new THREE.Mesh(new THREE.BoxGeometry(m.tam.x * 1.14, m.alto * 0.95, m.tam.z * 1.06), mat);
    bota.position.set(m.centro.x, m.centro.y, m.centro.z);
    poner(rig[k], bota);
    if (cana) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(m.tam.x * 0.62, m.tam.x * 0.70, cana, 16), mat);
      c.position.set(m.centro.x, m.arriba + cana / 2 - m.alto * 0.15, m.centro.z * 0.25);
      poner(rig[k], c);
    }
  });
}

function sandalias(rig, M, mat) {
  ['ankleL', 'ankleR'].forEach((k) => {
    const m = M[k];
    if (!m) return;
    const suela = new THREE.Mesh(new THREE.BoxGeometry(m.tam.x * 1.08, m.alto * 0.18, m.tam.z * 1.02), mat);
    suela.position.set(m.centro.x, m.abajo + m.alto * 0.06, m.centro.z);
    poner(rig[k], suela);
    const tira = new THREE.Mesh(new THREE.BoxGeometry(m.tam.x * 1.08, m.alto * 0.22, m.tam.z * 0.18), mat);
    tira.position.set(m.centro.x, m.abajo + m.alto * 0.42, m.centro.z + m.tam.z * 0.12);
    poner(rig[k], tira);
  });
}

// La vara se cuelga de la muñeca pero se endereza: se le quita el giro del brazo
// para que quede vertical, como quien la apoya en el suelo.
function vara(rig, M, mat, largo, conPomo) {
  const g = new THREE.Group();
  const palo = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, largo, 10), mat);
  g.add(palo);
  if (conPomo) {
    const pomo = new THREE.Mesh(new THREE.SphereGeometry(0.030, 12, 10), mat);
    pomo.position.y = largo / 2;
    g.add(pomo);
  }
  g.children.forEach((m) => { m.castShadow = true; m.userData.zone = 'items'; });
  g.userData.zone = 'items';
  rig.wristR.add(g);
  rig.wristR.updateMatrixWorld(true);
  const q = new THREE.Quaternion();
  rig.wristR.getWorldQuaternion(q);
  g.quaternion.copy(q.invert());
  const m = M.wristR;
  const yMano = m ? m.centro.y : 0;
  g.position.set(0, yMano, 0);
  g.translateY(largo * 0.16);
  return g;
}

// La cometa recogida, colgando de la mano izquierda y también enderezada
function cometa(rig, M, matCana, matPano) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.60, 6), matCana));
  const trav = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.30, 6), matCana);
  trav.rotation.z = Math.PI / 2;
  trav.position.y = 0.08;
  g.add(trav);
  const pano = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.44, 0.009), matPano);
  pano.position.set(0, 0.02, -0.010);
  g.add(pano);
  const cola = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.18, 5), matPano);
  cola.position.y = -0.38;
  g.add(cola);
  g.children.forEach((m) => { m.castShadow = true; m.userData.zone = 'items'; });
  g.userData.zone = 'items';
  rig.wristL.add(g);
  rig.wristL.updateMatrixWorld(true);
  const q = new THREE.Quaternion();
  rig.wristL.getWorldQuaternion(q);
  g.quaternion.copy(q.invert());
  g.rotateY(Math.PI / 2);
  g.rotateZ(0.16);
  const m = M.wristL;
  g.position.set(0, m ? m.centro.y : 0, 0);
  g.translateY(-0.22);
  g.translateZ(-0.03);
  return g;
}

// ---------------------------------------------------------------------------
// Los tres vecinos del Valle de Montemayor
// ---------------------------------------------------------------------------

export const ALDEANOS = {
  curro_alcalde: {
    nombre: 'Curro, el alcalde',
    arquetipo: 'hombre',
    colores: { skin: '#c89a78', hair: '#2a1d14', beard: '#2a1d14', eyes: '#4a3524' },
    cara: { beardStyle: 'bigote', beardLength: 0.9 },
    pelo: { style: 'corto' },
    vestir(rig) {
      const M = medirHuesos(rig);
      const blanco = tela('#e8e4d8', 0.88);
      const pardo = tela('#4a3a24', 0.84);
      const granate = tela('#8e1f2a', 0.86);
      const oscuro = tela('#1d222c', 0.9);
      const cuero = tela('#3a2314', 0.7);
      const madera = tela('#6a4420', 0.72);
      pantalon(rig, M, oscuro, {});
      camisa(rig, M, blanco, { manga: 'remangada' });
      faja(rig, M, granate);
      chaleco(rig, M, pardo);
      calzado(rig, M, cuero, 0.09);
      sombreroCordobes(rig, M, tela('#14110e', 0.9), cuero);
      vara(rig, M, madera, 1.30, true);
    }
  },
  rosario_molinera: {
    nombre: 'Rosario, la del molino',
    arquetipo: 'mujer',
    colores: { skin: '#d9a888', hair: '#1f1409', beard: '#1f1409', eyes: '#4a3524', lips: '#b3786e' },
    cara: { beardStyle: 'ninguna', beardLength: 0 },
    pelo: { style: 'recogido', volume: 0.9 },
    vestir(rig) {
      const M = medirHuesos(rig);
      const blusa = tela('#e8e4d8', 0.9);
      const granate = tela('#7d1b26', 0.9);
      const lona = tela('#cfc6ae', 0.92);
      const pana = tela('#b9ae93', 0.9);
      const cuero = tela('#3a2314', 0.7);
      faldaLarga(rig, M, granate, { vuelo: 1.80 });
      camisa(rig, M, blusa, { manga: 'larga', largo: 0.70 });
      mandil(rig, M, lona);
      panuelo(rig, M, pana);
      calzado(rig, M, cuero, 0);
      cometa(rig, M, tela('#6a4420', 0.75), tela('#8a2a1c', 0.9));
    }
  },
  ermitano: {
    nombre: 'El Ermitaño',
    arquetipo: 'anciano',
    colores: { skin: '#c99e7e', hair: '#d8d4cc', beard: '#e2ded6', eyes: '#5a6472' },
    cara: { beardStyle: 'vikingo', beardLength: 1.45 },
    pelo: { style: 'rapado', volume: 0.7, height: 0.7, hairline: 0.5 },
    vestir(rig) {
      const M = medirHuesos(rig);
      const sayal = tela('#59401f', 0.93);
      const esparto = tela('#c3ac72', 0.9);
      const cuero = tela('#4a2f18', 0.72);
      const madera = tela('#6a4420', 0.74);
      faldaLarga(rig, M, sayal, { vuelo: 1.45, sobresuelo: 0.015, cintura: 0.40 });
      camisa(rig, M, sayal, { manga: 'larga', largo: 0.82 });
      cuerda(rig, M, esparto);
      capucha(rig, M, sayal);
      sandalias(rig, M, cuero);
      vara(rig, M, madera, 1.55, false);
    }
  }
};

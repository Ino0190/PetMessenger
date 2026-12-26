// Dotのくもっち。参照の姿どおり、見えるパーツは雲と黒い目だけ。
(function () {
  // 参照画像の正面輪郭をなぞった6つのふくらみ。
  function cloudOutline() {
    const shape = new THREE.Shape();
    const p = (x, y) => [(x - 459) / 370, (522 - y) / 370];
    const curve = (ax, ay, bx, by, x, y) => shape.bezierCurveTo(...p(ax, ay), ...p(bx, by), ...p(x, y));
    shape.moveTo(...p(293, 558));
    curve(272, 538, 260, 514, 264, 484);
    curve(268, 449, 291, 423, 322, 411);
    curve(337, 406, 341, 405, 345, 391);
    curve(355, 351, 387, 327, 428, 327);
    curve(454, 327, 474, 335, 493, 352);
    curve(504, 363, 510, 358, 527, 356);
    curve(584, 350, 622, 390, 624, 437);
    curve(626, 460, 616, 475, 624, 486);
    curve(644, 507, 657, 529, 654, 556);
    curve(651, 593, 629, 621, 593, 634);
    curve(578, 639, 577, 642, 572, 656);
    curve(558, 695, 523, 718, 488, 718);
    curve(459, 718, 440, 703, 421, 689);
    curve(411, 681, 398, 688, 384, 689);
    curve(334, 694, 298, 659, 294, 618);
    curve(290, 592, 302, 570, 293, 558);
    const points = shape.getPoints(8);
    points.pop(); // 閉じた曲線の先頭と末尾が同じ
    if (THREE.ShapeUtils.isClockWise(points)) points.reverse();
    return points;
  }
  function cloudSurface() {
    const outline = cloudOutline(), count = outline.length, steps = 48;
    // Keep the silhouette on the outermost ring only; a spherical core keeps
    // the valleys at the edges from forming furrows across the front and back.
    const circle = outline.map(p => p.clone().normalize().multiplyScalar(0.50));
    const t = 0.29, vertices = [0, 0, t], indices = [];
    for (let j = 1; j < steps; j++) {
      const angle = Math.PI * j / steps;
      const s = Math.sin(angle);
      const u = Math.max(0, Math.min(1, (s - 0.66) / 0.34));
      const blend = u * u * u * (10 + u * (-15 + 6 * u));
      for (let i = 0; i < count; i++) {
        const p = circle[i], q = outline[i];
        vertices.push((p.x + (q.x - p.x) * blend) * s,
          (p.y + (q.y - p.y) * blend) * s, Math.cos(angle) * t);
      }
    }
    const last = vertices.length / 3;
    vertices.push(0, 0, -t);
    const at = (ring, i) => 1 + (ring - 1) * count + i;
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      indices.push(0, at(1, i), at(1, next));
      for (let j = 1; j < steps - 1; j++) {
        indices.push(at(j, i), at(j + 1, i), at(j + 1, next), at(j, i), at(j + 1, next), at(j, next));
      }
      indices.push(at(steps - 1, i), last, at(steps - 1, next));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }
  function buildKumocchiPet(parent) {
    const head = new THREE.Group();
    head.position.y = 0.64; // 足はなく、床から少し浮いた姿
    parent.add(head);
    const puff = new THREE.Mesh(cloudSurface(), new THREE.MeshPhongMaterial({
      color: 0xe8eaf9, specular: 0xc7cde4, shininess: 27
    }));
    puff.castShadow = true;
    head.add(puff);
    const ink = new THREE.MeshPhongMaterial({ color: 0x131418, specular: 0x343841, shininess: 50 });
    const eyeGeometry = new THREE.SphereGeometry(1, 24, 16);
    function eye(side) {
      const m = new THREE.Mesh(eyeGeometry, ink);
      m.position.set(side * 0.107, 0.104, 0.279);
      m.scale.set(0.051, 0.078, 0.032);
      m.rotation.y = side * 0.12;
      m.userData.baseY = m.scale.y;
      head.add(m);
      return m;
    }
    // 既存アニメーションの受け口だけ残す。手足のメッシュは作らない。
    function pivot() { const g = new THREE.Group(); parent.add(g); return g; }
    return {
      head, eyeL: eye(-1), eyeR: eye(1),
      armL: pivot(), armR: pivot(), legL: pivot(), legR: pivot(),
      tail: null, whiteL: null, whiteR: null, armRestZ: 0.35
    };
  }
  window.buildKumocchiPet = buildKumocchiPet;
})();

// もちの姿（試作）。クマ・ネコ・イヌのような形のデータではなく、
// 球などのプリミティブを組み合わせて作る。色はクリーム色で固定。
// buildPetFromModel（room.js）から呼ばれ、既存のどうぶつと同じ形で
// 関節（頭・両うで・両足）と目を返すので、動きのコードはそのまま使える。
(function () {
  const MOCHI_BODY = 0xf0dfc2; // 体のクリーム色
  const MOCHI_FACE = 0xfbeed3; // フェイスプレートは少し明るく

  function buildMochiPet(parent) {
    const bodyMat = new THREE.MeshLambertMaterial({ color: MOCHI_BODY });
    const faceMat = new THREE.MeshLambertMaterial({ color: MOCHI_FACE });
    const eyeMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
    const cheekMat = new THREE.MeshLambertMaterial({ color: 0xf6a8a0, transparent: true, opacity: 0.65 });
    const mouthMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    function add(parentGroup, mesh, x, y, z) {
      mesh.position.set(x, y, z);
      parentGroup.add(mesh);
      return mesh;
    }

    // 体: 一体型。断面の曲線を回して作る（LatheGeometry）ので、
    // 頭と胴の境目がなく、上が細く下がふっくらした輪郭になる
    const profile = [
      [0.001, 0.10], [0.20, 0.10], [0.29, 0.16], [0.335, 0.30],
      [0.34, 0.48], [0.325, 0.68], [0.30, 0.84], [0.25, 0.96],
      [0.16, 1.04], [0.001, 1.07],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const curve = new THREE.SplineCurve(profile);
    const bodyGeo = new THREE.LatheGeometry(curve.getPoints(40), 28);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.scale.set(1, 1, 0.85); // 前後に少し平たく
    body.castShadow = true;
    parent.add(body);

    // 頭の関節: 体は一体型のまま、顔まわりだけが少し傾く
    const head = new THREE.Group();
    head.position.set(0, 0.72, 0);
    parent.add(head);

    // フェイスプレート: 平たくした楕円
    const face = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 18), faceMat), 0, 0.10, 0.20);
    face.scale.set(1.02, 0.82, 0.38);

    // 目: 黒い丸（まばたきで縦に縮めるので、中心に置いて baseY を持たせる）
    function makeEye(side) {
      const eye = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), eyeMat), side * 0.105, 0.12, 0.285);
      eye.scale.set(1, 1, 0.45);
      eye.userData.baseY = 1;
      // つや
      add(head, new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), shineMat), side * 0.105 - 0.011, 0.132, 0.302);
      return eye;
    }
    const eyeL = makeEye(-1);
    const eyeR = makeEye(1);

    // ほっぺ
    [-1, 1].forEach((side) => {
      const cheek = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), cheekMat), side * 0.145, 0.045, 0.272);
      cheek.scale.set(1.25, 0.75, 0.25);
    });

    // 口: 細いトーラスの下半分で、小さな笑い口
    const mouth = add(head, new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 8, 24, Math.PI), mouthMat), 0, 0.07, 0.295);
    mouth.rotation.z = Math.PI;
    mouth.scale.set(1, 0.7, 1);

    // うで: 体の脇に長く垂れる。肩の関節から回る
    function makeArm(side) {
      const g = new THREE.Group();
      g.position.set(side * 0.29, 0.62, 0.02);
      const arm = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), bodyMat);
      arm.scale.set(0.82, 2.35, 0.82);
      arm.position.y = -0.20;
      arm.castShadow = true;
      g.add(arm);
      g.rotation.z = side * 0.18;
      parent.add(g);
      return g;
    }
    const armL = makeArm(-1);
    const armR = makeArm(1);

    // 脚: 短い。付け根の関節から回る（歩くとき前後に振れる）
    function makeLeg(side) {
      const g = new THREE.Group();
      g.position.set(side * 0.13, 0.19, 0.03);
      const leg = new THREE.Mesh(new THREE.SphereGeometry(0.10, 16, 12), bodyMat);
      leg.scale.set(0.95, 1.25, 1);
      leg.position.y = -0.06;
      leg.castShadow = true;
      g.add(leg);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.10, 16, 12), bodyMat);
      foot.scale.set(1, 0.55, 1.25);
      foot.position.set(0, -0.14, 0.03);
      foot.castShadow = true;
      g.add(foot);
      parent.add(g);
      return g;
    }
    const legL = makeLeg(-1);
    const legR = makeLeg(1);

    return {
      head, armL, armR, legL, legR,
      tail: null, eyeL, eyeR, whiteL: null, whiteR: null,
      armRestZ: 0.18, // 腕が長いので、休むときの開きは既存のどうぶつより小さめ
    };
  }

  window.buildMochiPet = buildMochiPet;
  window.MOCHI_COLOR = '#f0dfc2';
})();

// bath_room.js — おふろの部屋。「おふろ」を押すと、画面が丸く閉じて別の部屋に移り、ねこ足の浴槽に入って、帰ってくる
//
// 部屋（roomGroup）とおふろの部屋（bathGroup）は、同じ場所に作って、見せる方を切りかえる。明かりとペットは、そのまま使う。
// bathGroup が入っている間は「おふろちゅう」（ほかの動き・送る・遊ぶ・来客は、待つか断る）。
// 浴槽の足は、本物の「ねこの足」の形にしてある。

let bathGroup = null;   // おふろの間だけ入っている、おふろの部屋
let bathRoom = null;    // 作った部屋（2回目からは、これを使い回す）
let bathView = null;    // おふろの部屋を見ている間の カメラの場所と見る点（room.js の camGoal が使う）
let bathSoak = false;   // おゆに つかっている（しっぽを しまう）
let bathBliss = false;  // きもちよくて、目を閉じている（room.js の まばたきが使う）
let bathTapAt = 0;      // 部屋を押した時刻（押すと、あわが ふえる）

const BATH_COLOR = 0xf6bccd;                       // 画面を閉じる色と、部屋の外の色
const BATH_YAW = Math.PI / 4;                      // 浴槽の向き（長い方が 画面の左右になり、正面がこちらを向く）
const TUB = { long: 1.45, rim: 0.80, water: 0.70, r: 0.47 };
// 時刻（秒）。閉じて移る → 飛びこむ → つかる → 出る → 閉じて戻る
const BATH_T = { close: 0.5, swap: 0.95, jump: 1.6, in: 2.2, foam: 2.6, hat: 3.3, bliss: 3.8, up: 6.1, out: 6.7, shake: 6.8, close2: 7.6, back: 8.05, end: 8.5 };

// 浴槽から見た場所（x = 長い方、z = 手前）を、部屋の場所にする
function bathPoint(x, y, z) {
  return new THREE.Vector3(x * Math.cos(BATH_YAW) + z * Math.sin(BATH_YAW), y, -x * Math.sin(BATH_YAW) + z * Math.cos(BATH_YAW));
}

function bathMat(color, extra) { return new THREE.MeshLambertMaterial(Object.assign({ color }, extra)); }
function bathMesh(geo, mat, x, y, z, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
// タイルの絵。cols × rows のます目に、色を順に置く
function tileTexture(colors, line, repeatX, repeatY) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    g.fillStyle = colors[(x + y) % colors.length];
    g.fillRect(x * 64, y * 64, 64, 64);
    g.strokeStyle = line; g.lineWidth = 4;
    g.strokeRect(x * 64, y * 64, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

// ねこの足。金色の足に、白い くつした と まるい指
function makeCatFoot() {
  const g = new THREE.Group();
  const fur = bathMat(0xe8a33d), sock = bathMat(0xfffaf2);
  const leg = bathMesh(new THREE.CylinderGeometry(0.105, 0.07, 0.24, 16), fur, 0, 0.22, -0.02, g);
  leg.rotation.x = -0.18;
  const paw = bathMesh(new THREE.SphereGeometry(0.1, 18, 14), sock, 0, 0.075, 0.03, g);
  paw.scale.set(1.05, 0.75, 1.25);
  [-0.06, 0, 0.06].forEach((x) => {
    const toe = bathMesh(new THREE.SphereGeometry(0.044, 12, 10), sock, x, 0.05, 0.125 - Math.abs(x) * 0.35, g);
    toe.scale.set(0.95, 1.05, 1.1);
  });
  const line = new THREE.MeshBasicMaterial({ color: 0xd9b9a0 }); // 指の間の すじ
  [-0.031, 0.031].forEach((x) => bathMesh(new THREE.BoxGeometry(0.006, 0.05, 0.02), line, x, 0.062, 0.158, g));
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function makeTub() {
  const tub = new THREE.Group();
  tub.rotation.y = BATH_YAW;
  const lathe = (pts, mat) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48), mat);
    m.scale.x = TUB.long;
    m.castShadow = true;
    tub.add(m);
    return m;
  };
  // 外がわは 桃色、ふちと内がわは 白
  lathe([[0.001, 0.22], [0.2, 0.225], [0.31, 0.27], [0.385, 0.37], [0.425, 0.5], [0.45, 0.64], [0.475, 0.75]], bathMat(0xf08fae, { side: THREE.DoubleSide }));
  lathe([[0.47, 0.745], [0.515, 0.755], [0.535, 0.785], [0.525, 0.815], [0.495, 0.825], [0.465, 0.81], [0.445, 0.76], [0.42, 0.62], [0.385, 0.46], [0.3, 0.33], [0.001, 0.3]], bathMat(0xffffff, { side: THREE.DoubleSide }));
  [[-0.47, 0.25, -0.35], [0.47, 0.25, 0.35], [-0.45, -0.22, Math.PI + 0.4], [0.45, -0.22, Math.PI - 0.4]].forEach(([x, z, ry]) => {
    const f = makeCatFoot();
    f.position.set(x, 0, z);
    f.rotation.y = ry;
    tub.add(f);
  });
  // おゆ
  const water = bathMesh(new THREE.CircleGeometry(0.435, 40), bathMat(0x8fd3ec, { transparent: true, opacity: 0.85 }), 0, TUB.water, 0, tub);
  water.rotation.x = -Math.PI / 2;
  water.scale.x = TUB.long;
  // じゃぐちと シャワー（左の はしに立つ）
  const gold = bathMat(0xe2b04a);
  const X = -0.86;
  bathMesh(new THREE.CylinderGeometry(0.028, 0.028, 2.0, 12), gold, X, 1.0, -0.1, tub).castShadow = true;
  bathMesh(new THREE.CylinderGeometry(0.07, 0.085, 0.04, 16), gold, X, 0.02, -0.1, tub);
  const spout = bathMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 12), gold, X + 0.12, 1.0, -0.1, tub);
  spout.rotation.z = Math.PI / 2;
  bathMesh(new THREE.CylinderGeometry(0.03, 0.036, 0.09, 12), gold, X + 0.25, 0.96, -0.1, tub);
  [-0.09, 0.09].forEach((z) => bathMesh(new THREE.SphereGeometry(0.042, 12, 10), bathMat(z < 0 ? 0xef6f6f : 0x6fa8ef), X, 1.0, -0.1 + z, tub));
  const arm = bathMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.86, 12), gold, X + 0.43, 2.0, -0.08, tub);
  arm.rotation.z = Math.PI / 2;
  bathMesh(new THREE.CylinderGeometry(0.05, 0.17, 0.09, 24), gold, X + 0.86, 1.95, -0.06, tub);
  // あわ（ふちに沿って もこもこ）。おゆに入ったあと、ふくらむ
  const foam = new THREE.Group();
  const foamMat = bathMat(0xffffff, { emissive: 0x99a4b5, emissiveIntensity: 0.25 });
  for (let i = 0; i < 46; i++) {
    const a = i * 2.39996, k = 0.62 + 0.3 * ((i * 7) % 10) / 10; // 黄金角で ばらまく（まん中は ペットのために あける）
    const s = 0.05 + 0.045 * ((i * 13) % 10) / 10;
    bathMesh(new THREE.SphereGeometry(s, 12, 10), foamMat, Math.cos(a) * 0.43 * k * TUB.long, TUB.water + 0.015, Math.sin(a) * 0.43 * k, foam);
  }
  tub.add(foam);
  // あひるの おもちゃ
  const duck = new THREE.Group();
  const yellow = bathMat(0xffd23f);
  bathMesh(new THREE.SphereGeometry(0.075, 16, 12), yellow, 0, 0.04, 0, duck).scale.set(1.25, 0.85, 1);
  bathMesh(new THREE.SphereGeometry(0.05, 16, 12), yellow, 0.055, 0.125, 0, duck);
  bathMesh(new THREE.ConeGeometry(0.022, 0.045, 10), bathMat(0xff8a3c), 0.115, 0.12, 0, duck).rotation.z = -Math.PI / 2;
  [-0.03, 0.03].forEach((z) => bathMesh(new THREE.SphereGeometry(0.009, 8, 6), bathMat(0x333333), 0.09, 0.14, z, duck));
  duck.position.set(0.47, TUB.water + 0.02, 0.1);
  duck.rotation.y = -0.9;
  tub.add(duck);
  tub.userData = { foam, duck, shower: new THREE.Vector3(X + 0.86, 1.9, -0.06) };
  return tub;
}

function buildBathRoom() {
  const g = new THREE.Group();
  const B = 1.85, F = 2.7, H = 3.1; // 奥と左の壁までの長さ・手前の床のはし・壁の高さ
  const W = B + F, mid = (F - B) / 2;
  // 床: 水色と白の タイル
  const floor = bathMesh(new THREE.PlaneGeometry(W, W), new THREE.MeshLambertMaterial({ map: tileTexture(['#d3e3e4', '#93c4cf'], '#b7d3d8', 5, 5) }), mid, 0, mid, g);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  // 壁: 下は白いタイル、上は うすい みどり
  const wall = (x, z, ry) => {
    const w = new THREE.Group();
    w.position.set(x, 0, z);
    w.rotation.y = ry;
    bathMesh(new THREE.PlaneGeometry(W, H), bathMat(0xbfe0d2), 0, H / 2, 0, w);
    bathMesh(new THREE.PlaneGeometry(W, 1.3), new THREE.MeshLambertMaterial({ map: tileTexture(['#ffffff', '#f7fbfb'], '#cfe0e2', 9, 2.6) }), 0, 0.65, 0.01, w);
    bathMesh(new THREE.BoxGeometry(W, 0.07, 0.05), bathMat(0xf08fae), 0, 1.32, 0.02, w);
    g.add(w);
    return w;
  };
  const back = wall(mid, -B, 0), left = wall(-B, mid, Math.PI / 2);
  // 丸い窓（奥の壁）
  const win = new THREE.Group();
  win.position.set(-0.1, 2.05, 0.03);
  bathMesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshBasicMaterial({ color: 0xd8f1fb }), 0, 0, 0, win);
  bathMesh(new THREE.TorusGeometry(0.43, 0.045, 12, 40), bathMat(0xffffff), 0, 0, 0.01, win);
  bathMesh(new THREE.BoxGeometry(0.03, 0.84, 0.02), bathMat(0xffffff), 0, 0, 0.01, win);
  bathMesh(new THREE.BoxGeometry(0.84, 0.03, 0.02), bathMat(0xffffff), 0, 0, 0.01, win);
  back.add(win);
  // タオルかけ（左の壁）
  bathMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.8, 10), bathMat(0xe2b04a), -0.35, 1.85, 0.09, left).rotation.z = Math.PI / 2;
  bathMesh(new THREE.BoxGeometry(0.55, 0.62, 0.05), bathMat(0xffd6e2), -0.35, 1.56, 0.09, left);
  [1.36, 1.44].forEach((y) => bathMesh(new THREE.BoxGeometry(0.552, 0.035, 0.054), bathMat(0xf08fae), -0.35, y, 0.09, left));
  // 足ふきマット（ペットが飛びこむ前と、出たあとに立つ所）
  const mat = bathMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 36), bathMat(0xe07f9f), 0, 0.015, 0, g);
  mat.position.copy(bathPoint(1.0, 0.015, 0.62));
  mat.receiveShadow = true;
  // 台と びん
  const stool = new THREE.Group();
  stool.position.copy(bathPoint(-0.95, 0, 0.62));
  stool.rotation.y = BATH_YAW;
  const wood = bathMat(0xc8956c);
  bathMesh(new THREE.CylinderGeometry(0.2, 0.2, 0.045, 24), wood, 0, 0.34, 0, stool).castShadow = true;
  [0, 1, 2].forEach((i) => bathMesh(new THREE.CylinderGeometry(0.02, 0.026, 0.33, 10), wood, Math.cos(i * 2.09) * 0.13, 0.165, Math.sin(i * 2.09) * 0.13, stool));
  bathMesh(new THREE.CylinderGeometry(0.052, 0.058, 0.2, 16), bathMat(0x8fc7f2), -0.06, 0.46, 0.02, stool);
  bathMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.07, 10), bathMat(0xffffff), -0.06, 0.59, 0.02, stool);
  bathMesh(new THREE.BoxGeometry(0.075, 0.02, 0.03), bathMat(0xffffff), -0.045, 0.62, 0.02, stool);
  bathMesh(new THREE.BoxGeometry(0.11, 0.045, 0.075), bathMat(0xfff0a8), 0.09, 0.385, 0.04, stool);
  g.add(stool);
  const tub = makeTub();
  g.add(tub);

  // 湯気
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const steamTex = new THREE.CanvasTexture(c), steam = [];
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, opacity: 0, depthWrite: false }));
    s.userData = { off: i / 9, x: -0.5 + ((i * 5) % 9) / 9, z: -0.2 + ((i * 7) % 9) / 9 * 0.35 };
    g.add(s); steam.push(s);
  }
  // 浮かぶあわ・水しぶき（使い回す）
  const pool = (n, geo, mat) => Array.from({ length: n }, () => { const m = new THREE.Mesh(geo, mat.clone()); m.visible = false; m.userData = { life: 0 }; g.add(m); return m; });
  const floats = pool(18, new THREE.SphereGeometry(1, 14, 12), new THREE.MeshPhongMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, shininess: 120, specular: 0xffffff, depthWrite: false }));
  const drops = pool(70, new THREE.SphereGeometry(0.018, 6, 5), new THREE.MeshBasicMaterial({ color: 0x9fdcf5, transparent: true, opacity: 0.85 }));
  // 頭の上の あわ
  const hat = new THREE.Group();
  const foamMat = bathMat(0xffffff, { emissive: 0x99a4b5, emissiveIntensity: 0.25 });
  [[0, 0.05, 0, 0.12], [-0.11, 0, 0.02, 0.09], [0.11, 0, 0.02, 0.09], [0, 0, 0.1, 0.085], [0, 0.01, -0.1, 0.085], [0.03, 0.15, 0.01, 0.07]].forEach(([hx, hy, hz, r]) => bathMesh(new THREE.SphereGeometry(r, 14, 12), foamMat, hx, hy, hz, hat));
  g.userData = Object.assign({ steam, floats, drops, hat }, tub.userData);
  return g;
}

// 画面を丸く閉じる・開く。r は 穴の半径（px）。null なら片づける
function setBathIris(r) {
  let el = document.getElementById('bathIris');
  if (r === null) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'bathIris';
    el.style.cssText = 'position:absolute;z-index:4;border-radius:50%;pointer-events:none;transform:translate(-50%,-50%);box-shadow:0 0 0 3000px #' + BATH_COLOR.toString(16) + ';';
    document.querySelector('.room-area').appendChild(el);
  }
  // 穴の まん中は、ペットの体
  const p = petGroup.position.clone();
  p.y += 0.55;
  p.project(camera);
  el.style.left = ((p.x * 0.5 + 0.5) * roomW).toFixed(1) + 'px';
  el.style.top = ((-p.y * 0.5 + 0.5) * roomH).toFixed(1) + 'px';
  el.style.width = el.style.height = (r * 2).toFixed(1) + 'px';
}

// おふろに入って、出てくるまで
function showBath3D() {
  if (bathGroup || !petGroup) return;
  petLeaveBedNow(); // ベッドで眠っていたら、起きて ベッドの横に立つ
  removePetProps();
  if (!bathRoom) bathRoom = buildBathRoom();
  const room = bathRoom, R = room.userData;
  bathGroup = room;
  room.visible = false;
  scene.add(room);
  R.foam.scale.set(1, 0.001, 1);
  R.floats.concat(R.drops).forEach((m) => { m.visible = false; });

  const sfx = (name) => { if (typeof SFX !== 'undefined') SFX.play(name); };
  const head = petGroup.userData.head;
  const from = { x: petGroup.position.x, z: petGroup.position.z, yaw: petGroup.rotation.y, zoom: camZoom };
  PET.targetX = from.x / 5 + 0.5; // その場で止まる
  PET.targetY = from.z / 5 + 0.5;
  const matPos = bathPoint(1.0, 0.03, 0.62), tubPos = bathPoint(0, 0.33, 0.03);
  const ease = (k) => k * k * (3 - 2 * k);
  const part = (t, a, b) => ease(clamp01((t - a) / (b - a)));
  const far = Math.hypot(roomW, roomH);
  const done = {};
  const once = (key, t, at, fn) => { if (!done[key] && t >= at) { done[key] = true; fn(); } };
  const t0 = performance.now();
  let last = t0, nextFloat = 0, nextDrop = 0;

  // 水しぶきを1つ飛ばす
  const splash = (p, vx, vy, vz) => {
    const d = R.drops.find((m) => !m.visible);
    if (!d) return;
    d.visible = true; d.position.copy(p); d.userData = { vx, vy, vz };
  };
  const burst = (n, p, up, side) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = side * (0.5 + Math.random()); splash(p, Math.cos(a) * s, up * (0.6 + Math.random() * 0.7), Math.sin(a) * s); } };
  const blow = (p, size) => { // しゃぼん玉
    const b = R.floats.find((m) => !m.visible);
    if (!b) return;
    b.visible = true; b.position.copy(p); b.scale.setScalar(size);
    b.userData = { t: 0, size, sway: Math.random() * 6, up: 0.28 + Math.random() * 0.25 };
  };

  function enterRoom() {
    PET.state = 'bath';
    PET.stateTimer = 0;
    resetPetPose(true);
    roomGroup.visible = false;
    room.visible = true;
    document.querySelector('.room-area').classList.add('in-bath');
    camZoom = null;
    bathView = { pos: new THREE.Vector3(3.25, 3.05, 3.25), look: new THREE.Vector3(0.1, 0.84, 0.02) };
    snapCamera();
    petGroup.position.copy(matPos);
    petGroup.rotation.set(0, Math.atan2(tubPos.x - matPos.x, tubPos.z - matPos.z), 0);
  }
  function leaveRoom() {
    bathView = null;
    camZoom = from.zoom;
    snapCamera();
    document.querySelector('.room-area').classList.remove('in-bath');
    room.visible = false;
    roomGroup.visible = true;
    if (visitorGroup) visitorGroup.visible = true;
    petGroup.position.set(from.x, 0, from.z);
    petGroup.rotation.set(0, Math.atan2(camera.position.x - from.x, camera.position.z - from.z), 0);
    petYawTarget = petGroup.rotation.y;
    petLastX = from.x; petLastZ = from.z;
    PET.x = PET.targetX = from.x / 5 + 0.5;
    PET.y = PET.targetY = from.z / 5 + 0.5;
    resetPetPose(true);
    PET.state = 'idle';
  }
  // 手足: k = 0 立っている 〜 1 おゆの中（足を前へ、両うでを ふちにかける）
  function limbs(k, wave) {
    const u = petGroup.userData;
    if (!u.armL) return;
    u.legL.rotation.x = u.legR.rotation.x = -1.45 * k;
    u.armL.rotation.x = -1.35 * k + wave; u.armR.rotation.x = -1.35 * k - wave;
    u.armL.rotation.z = -0.35 - 0.25 * k; u.armR.rotation.z = 0.35 + 0.25 * k;
  }

  function step(now) {
    if (bathGroup !== room) return;
    const t = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000), T = BATH_T;
    last = now;
    once('swap', t, T.swap, enterRoom);
    once('back', t, T.back, leaveRoom);
    const inside = done.swap && !done.back;
    if (inside) {
      if (visitorGroup) visitorGroup.visible = false; // 来ているペットは、部屋で待っている
      const yawTub = Math.atan2(tubPos.x - matPos.x, tubPos.z - matPos.z);
      const p = petGroup.position;
      bathSoak = t > T.in - 0.15 && t < T.up + 0.1;
      bathBliss = t > T.bliss && t < T.up - 0.3;
      if (t < T.up) {
        // 飛びこむ → つかる
        const k = part(t, T.jump, T.in), crouch = Math.sin(clamp01((t - T.jump + 0.25) / 0.25) * Math.PI) * 0.05;
        p.lerpVectors(matPos, tubPos, k);
        p.y += Math.sin(k * Math.PI) * 0.75 - (t < T.jump ? crouch : 0);
        const dunk = clamp01((t - T.in) / 0.6);
        if (t > T.in) p.y += -Math.sin(dunk * Math.PI) * 0.14 + Math.sin((t - T.in) * 1.9) * 0.012;
        petGroup.rotation.y = yawTub + angDiff(BATH_YAW, yawTub) * k;
        petGroup.rotation.z = t > T.bliss ? Math.sin((t - T.bliss) * 2.4) * 0.05 : 0;
        limbs(k, t > T.in && t < T.bliss ? Math.sin(t * 9) * 0.18 : 0);
      } else {
        // 出る → ぶるぶる
        const k = part(t, T.up, T.out);
        p.lerpVectors(tubPos, matPos, k);
        p.y += Math.sin(k * Math.PI) * 0.75;
        petGroup.rotation.y = BATH_YAW;
        const sh = clamp01((t - T.shake) / 0.15) * clamp01((T.close2 - t) / 0.2);
        petGroup.rotation.z = Math.sin(t * 48) * 0.13 * sh;
        limbs(1 - k, 0);
        if (sh > 0.5) { const q = p.clone(); q.y += 0.6; for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28; splash(q, Math.cos(a) * 1.8, 0.9 + Math.random(), Math.sin(a) * 1.8); } }
      }
      const surface = bathPoint(0, TUB.water + 0.05, 0.1);
      once('splash', t, T.in, () => { sfx('splash'); burst(34, surface, 2.2, 0.9); });
      once('shower', t, T.foam, () => sfx('shower'));
      once('warm', t, T.bliss, () => { PET.reaction = '♨️'; PET.reactionTimer = 2.0; });
      once('hat', t, T.hat, () => { if (head) { R.hat.position.set(0, 0.36, 0.02); head.add(R.hat); } sfx('pop'); });
      once('rise', t, T.up, () => { sfx('splash'); burst(24, surface, 1.8, 0.8); });
      once('shake', t, T.shake, () => { sfx('bubble'); });
      if (done.hat) R.hat.scale.setScalar(t < T.up ? 1 - Math.pow(1 - clamp01((t - T.hat) / 0.25), 3) : Math.max(0.001, 1 - (t - T.up) / 0.5));
      const f = clamp01((t - T.foam) / 0.9);
      R.foam.scale.set(1, Math.max(0.001, f), 1);
      R.foam.position.y = TUB.water * (1 - Math.max(0.001, f)); // 水面の高さのまま、ふくらませる
      R.duck.position.y = TUB.water + 0.03 + Math.sin(t * 2.6) * 0.014 + (t > T.in ? Math.exp(-(t - T.in) * 2.2) * Math.sin((t - T.in) * 13) * 0.07 : 0);
      R.duck.rotation.z = Math.sin(t * 2.1) * 0.1;
      // シャワー（ペットの頭の上から）
      if (t > T.foam && t < T.bliss + 0.6 && t > nextDrop) {
        nextDrop = t + 0.03;
        const a = Math.random() * 6.28, r = Math.random() * 0.13;
        splash(bathPoint(R.shower.x + Math.cos(a) * r, R.shower.y, R.shower.z + Math.sin(a) * r), 0, -2.6, 0);
      }
      // しゃぼん玉
      const tapped = bathTapAt > t0 && now - bathTapAt < 400;
      if (t > T.foam && t < T.up && t > nextFloat) {
        nextFloat = t + (tapped ? 0.05 : 0.26);
        blow(bathPoint((Math.random() - 0.5) * 1.0, TUB.water + 0.12, (Math.random() - 0.3) * 0.5), 0.03 + Math.random() * 0.055);
        if (!tapped && Math.random() < 0.35) sfx('bubble');
      }
    }
    R.drops.forEach((d) => {
      if (!d.visible) return;
      const u = d.userData;
      u.vy -= 7 * dt;
      d.position.x += u.vx * dt; d.position.y += u.vy * dt; d.position.z += u.vz * dt;
      if (d.position.y < 0.03 || (u.vy < 0 && d.position.y < TUB.water && Math.hypot(d.position.x, d.position.z) < 0.4)) d.visible = false;
    });
    R.floats.forEach((b) => {
      if (!b.visible) return;
      const u = b.userData;
      u.t += dt;
      b.position.y += u.up * dt;
      b.position.x += Math.sin(u.t * 2.2 + u.sway) * 0.1 * dt;
      b.scale.setScalar(u.size * Math.min(1, 0.3 + u.t * 2.5));
      if (u.t > 2.6) b.visible = false;
    });
    R.steam.forEach((s) => {
      const k = (t * 0.32 + s.userData.off) % 1;
      s.position.copy(bathPoint(s.userData.x + Math.sin(k * 5 + s.userData.off * 9) * 0.06, TUB.water + 0.1 + k * 1.15, s.userData.z - 0.1));
      s.scale.setScalar(0.35 + k * 0.55);
      s.material.opacity = Math.sin(k * Math.PI) * 0.3;
    });
    // 画面を閉じる・開く
    let r = null;
    if (t < T.swap) r = t > T.close ? far * (1 - part(t, T.close, T.swap - 0.03)) : null;
    else if (t < T.swap + 0.45) r = far * part(t, T.swap + 0.03, T.swap + 0.45);
    else if (t > T.close2 && t < T.back) r = far * (1 - part(t, T.close2, T.back - 0.03));
    else if (t >= T.back && t < T.end) r = far * part(t, T.back + 0.03, T.end);
    setBathIris(r);
    if (t < T.end) { requestAnimationFrame(step); return; }

    // 片づけ
    setBathIris(null);
    if (R.hat.parent) R.hat.parent.remove(R.hat);
    scene.remove(room);
    bathSoak = bathBliss = false;
    bathGroup = null;
    PET.reaction = '✨';
    PET.reactionTimer = 1.8;
    petJump(); // きらきらジャンプ
  }
  requestAnimationFrame(step);
}

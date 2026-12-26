// room.js — Three.jsによる3Dペットの部屋
// ローポリ＋パステルカラーの、ペットの部屋を作る

let scene, camera, renderer, roomGroup, petMesh, petGroup;
let roomW, roomH;
const ROOM_SIZE = 6;
const WALL_HEIGHT = 3.5;

// ===== 部屋を近くで見る（ズーム） =====
// 部屋の中の見たい所を 2回続けて押すと、そこが画面のまん中に来るように カメラが寄る。
// もう1回 2回続けて押すか、右上の「もどる」を押すと、もとの見え方に戻る。
// 1回だけ押したときの動き（ペットが そこへ歩く・金魚ばちを のぞく・おとなりを なでる）は、そのまま
const ZOOM_K = 0.42;        // 寄ったときの、見る点からカメラまでの長さ（もとの長さの何倍か）。約 2.4倍に大きく見える
const ZOOM_SEC = 0.45;      // 寄る・戻る のに かける秒
const TAP_PAIR_MS = 350;    // この間に もう1回 押したら「2回続けて押した」と数える
const TAP_PAIR_PX = 28;     // 2回の場所が これより離れていたら、別々に押したと数える
const camHome = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 44 }; // もとの見え方（画面の大きさで変わる。setCamHome が決める）
const camFrom = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 44 }; // 動かしはじめたときの見え方
const camNow = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 44 };  // いまの見え方（カメラの場所と、見ている点と、見える広さ）
const camGoalTmp = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 44 };
let camZoom = null;         // 寄って見ている点。null = もとの見え方
let camT = 1;               // 動かしている途中の進み具合（1 = 止まっている）
let camSec = ZOOM_SEC;      // いまの動きに かける秒
let lastTap = null;         // 前に押した時刻と場所

function setCamHome() {
  // スマホ（縦長）ではカメラを引いて部屋全体を映す
  if (window.innerWidth < 768) { camHome.fov = 64; camHome.pos.set(3.8, 5.5, 3.8); }
  else { camHome.fov = 44; camHome.pos.set(4.9, 4.2, 4.9); }
  camHome.look.set(0, 0.3, 0);
}
// いま目ざす見え方（寄っているときは、見る向きは そのままで、見る点へ近づいた所）
function camGoal(out) {
  out.fov = camHome.fov;
  if (bathView) { // おふろの部屋を見ている間（bath_room.js）
    out.look.copy(bathView.look);
    out.pos.copy(bathView.pos);
  } else if (typeof windowLook !== 'undefined' && windowLook) { // 窓の外をながめている間（window_look.js）
    lookCamGoal(out);
  } else if (camZoom) {
    out.look.copy(camZoom);
    out.pos.copy(camHome.pos).sub(camHome.look).multiplyScalar(ZOOM_K).add(camZoom);
  } else {
    out.look.copy(camHome.look);
    out.pos.copy(camHome.pos);
  }
  return out;
}
// 動かさずに、目ざす見え方にする（開いたとき・画面の大きさが変わったとき）
function snapCamera() {
  camGoal(camNow);
  camT = 1;
  placeCamera();
}
// カメラを、camNow の見え方に合わせる
function placeCamera() {
  camera.position.copy(camNow.pos);
  camera.lookAt(camNow.look);
  if (camera.fov !== camNow.fov) { camera.fov = camNow.fov; camera.updateProjectionMatrix(); }
}
// 毎コマ: 寄る・戻る 途中なら、少しずつ動かす（ゆっくり動きはじめて、ゆっくり止まる）
function updateCamera(dt) {
  if (camT >= 1) {
    if (typeof windowLook !== 'undefined' && windowLook) { camGoal(camNow); placeCamera(); } // 窓の外を見ている間は、ゆっくり動きつづける
    return;
  }
  camT = Math.min(1, camT + dt / camSec);
  const e = camT * camT * (3 - 2 * camT), g = camGoal(camGoalTmp);
  camNow.pos.lerpVectors(camFrom.pos, g.pos, e);
  camNow.look.lerpVectors(camFrom.look, g.look, e);
  camNow.fov = camFrom.fov + (g.fov - camFrom.fov) * e;
  placeCamera();
}
function startCamMove(sec) {
  camFrom.pos.copy(camNow.pos);
  camFrom.look.copy(camNow.look);
  camFrom.fov = camNow.fov;
  camT = 0;
  camSec = sec || ZOOM_SEC;
  const btn = document.getElementById('zoomBtn');
  if (btn) btn.classList.toggle('show', !!camZoom || (typeof windowLook !== 'undefined' && !!windowLook));
  placeZoomBtn();
}
// 押した所にある いちばん手前の物 { object, point } と、押した向きの線
function roomHitAt(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(mouse, camera);
  const hits = rc.intersectObjects([roomGroup, petGroup, visitorGroup].filter(Boolean), true);
  for (let i = 0; i < hits.length; i++) {
    // 面のある形だけを見る（床板の すじ などの線は、近くを通っただけで 当たったことになるので とばす）
    if (!hits[i].object.isMesh) continue;
    // かくしてある部品（こたつ布団の ふくらみ など）は とばす
    let o = hits[i].object, shown = true;
    while (o) { if (!o.visible) { shown = false; break; } o = o.parent; }
    if (shown) return { hit: hits[i], ray: rc.ray };
  }
  return { hit: null, ray: rc.ray };
}
// 押した所にある 部屋の中の点（床・かべ・家具・ペット。何も無ければ 床の高さの点）
function roomPointAt(at) {
  if (at.hit) return at.hit.point;
  const p = new THREE.Vector3();
  return at.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : new THREE.Vector3(0, 0.3, 0);
}
function zoomAt(e) {
  const at = roomHitAt(e);
  // 窓を押したときは、ペットがベッドに上がって、いっしょに外をながめる（window_look.js）
  if (at.hit && windowParts.includes(at.hit.object) && typeof startWindowLook === 'function' && startWindowLook()) return;
  const p = roomPointAt(at), S = ROOM_SIZE / 2 - 0.2;
  // 見る点は 部屋の中に おさめる。床を押したときは、そこに立つペットが まん中に来るよう、少し上を見る
  camZoom = new THREE.Vector3(Math.max(-S, Math.min(S, p.x)), Math.max(0.3, Math.min(2.3, p.y)), Math.max(-S, Math.min(S, p.z)));
  startCamMove();
}
function zoomOut() {
  if (typeof windowLook !== 'undefined' && windowLook) { endWindowLook(); return; }
  if (!camZoom) return;
  camZoom = null;
  startCamMove();
}
// 部屋を押すたびに呼ぶ。2回続けて 同じ所を押したら、寄る・戻る を切り替える
function onZoomTap(e) {
  const now = performance.now();
  const pair = lastTap && now - lastTap.t < TAP_PAIR_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < TAP_PAIR_PX;
  lastTap = pair ? null : { t: now, x: e.clientX, y: e.clientY };
  if (!pair) return;
  // ボール遊び・なでている間は、押す動きを そちらに使う
  if (playMode || (typeof pettingMode !== 'undefined' && pettingMode) || bathGroup) return;
  if (camZoom || (typeof windowLook !== 'undefined' && windowLook)) zoomOut(); else zoomAt(e);
}

// Three.jsモジュールはCDNからimportmap経由で読み込み
// → index.htmlの<script type="importmap">で定義


function initRoom() {
  const container = document.querySelector('.room-area');
  roomW = container.clientWidth;
  roomH = container.clientHeight;

  // シーン
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd4e6f1);

  // カメラ（斜め上45度から見下ろし）
  const isMobile = window.innerWidth < 768;
  camera = new THREE.PerspectiveCamera(isMobile ? 64 : 44, roomW / roomH, 0.1, 100); // 見える広さは、下の snapCamera が合わせる
  setCamHome();
  snapCamera();

  // レンダラー
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(roomW, roomH);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // 既存canvasを置き換え
  const oldCanvas = document.getElementById('roomCanvas');
  oldCanvas.replaceWith(renderer.domElement);
  renderer.domElement.id = 'roomCanvas';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  // ライト
  const ambient = roomAmbient = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambient);

  const sun = roomSun = new THREE.DirectionalLight(0xfff5e0, 0.8);
  sun.position.set(4, 8, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 20;
  sun.shadow.camera.left = -6;
  sun.shadow.camera.right = 6;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -6;
  scene.add(sun);

  // 部屋を構築
  roomGroup = new THREE.Group();
  buildRoom();
  scene.add(roomGroup);

  // ペットを構築
  petGroup = new THREE.Group();
  // 体をたおす向きを、ペットが向いている向きに合わせる（先に向きを回し、その向きに対して前後・左右へたおす）。
  // 以前は、前へたおす動き（本を読む・ゴロン）が、向きに関係なく いつも部屋の手前へたおれていた
  petGroup.rotation.order = 'YXZ';
  buildPet3D();
  scene.add(petGroup);

  // リサイズ
  window.addEventListener('resize', onResize);
  measureReactionArea();

  // 描く速さの表示（?fps=1 のときだけ作る）
  if (/[?&]fps=1/.test(location.search)) {
    fpsEl = document.createElement('div');
    fpsEl.style.cssText = 'position:absolute;left:12px;bottom:110px;z-index:20;pointer-events:none;'
      + 'background:rgba(0,0,0,0.65);color:#fff;font-size:14px;padding:4px 10px;border-radius:8px;';
    fpsEl.textContent = '毎秒 -- コマ';
    container.appendChild(fpsEl);
    fpsT0 = performance.now();
  }

  // クリック（レイキャスト）
  renderer.domElement.addEventListener('click', onRoomClick3D);
  // 2回続けて押したら、そこへ寄って見る（スマホで、2回押したときに ページごと大きくならないようにする）
  renderer.domElement.addEventListener('click', onZoomTap);
  renderer.domElement.style.touchAction = 'manipulation';

  // アニメーションループ
  animate();
}


function buildRoom() {
  const S = ROOM_SIZE;
  const H = WALL_HEIGHT;

  // 床
  const floorGeo = new THREE.PlaneGeometry(S, S);
  const floorMat = new THREE.MeshLambertMaterial({ color: 0xd4a574 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  roomGroup.add(floor);

  // フローリング線
  for (let i = -S/2 + 0.5; i < S/2; i += 0.5) {
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-S/2, 0.005, i),
      new THREE.Vector3(S/2, 0.005, i)
    ]);
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xc49464 }));
    roomGroup.add(line);
  }

  // 奥の壁（Z=-3）— 1枚の壁
  const wallMat = new THREE.MeshLambertMaterial({ color: 0xf8e8d4 });
  const wallBack = new THREE.Mesh(new THREE.PlaneGeometry(S, H), wallMat);
  wallBack.position.set(0, H/2, -S/2);
  roomGroup.add(wallBack);

  // 左の壁（X=-3）— ドア穴を開けるため4分割
  const doorZ = 0.5;
  const doorHalfW = 0.5;
  const doorH = 2.2;
  // ドアの左側
  const wallLeftL = new THREE.Mesh(
    new THREE.PlaneGeometry(S/2 - doorHalfW - doorZ + S/2, H),
    wallMat.clone()
  );
  wallLeftL.position.set(-S/2, H/2, -(S/2 - (S/2 - doorHalfW - doorZ + S/2)/2 + doorZ + doorHalfW - S/2)/2);
  wallLeftL.rotation.y = Math.PI / 2;
  // 簡易: ドアの左・右・上の3パーツで壁を構成
  // 左パーツ（z = -3 ~ 0）
  const wLL = new THREE.Mesh(new THREE.PlaneGeometry(S/2 + doorZ - doorHalfW, H), wallMat.clone());
  wLL.position.set(-S/2, H/2, -(S/2 - (S/2 + doorZ - doorHalfW))/2 - (S/2 + doorZ - doorHalfW)/2 + (S/2 + doorZ - doorHalfW)/2 - S/2 + (S/2 + doorZ - doorHalfW)/2);
  // これは複雑すぎるので、シンプルに3パーツで
  const leftOfDoor = S/2 + (doorZ - doorHalfW); // -3 ~ 0 = 3m
  const rightOfDoor = S/2 - (doorZ + doorHalfW); // 1 ~ 3 = 2m
  const aboveDoor = H - doorH; // 3.5 - 2.2 = 1.3m

  // ドアの左側の壁
  const wL1 = new THREE.Mesh(new THREE.PlaneGeometry(leftOfDoor, H), wallMat.clone());
  wL1.position.set(-S/2, H/2, -S/2 + leftOfDoor/2);
  wL1.rotation.y = Math.PI / 2;
  roomGroup.add(wL1);
  // ドアの右側の壁
  const wL2 = new THREE.Mesh(new THREE.PlaneGeometry(rightOfDoor, H), wallMat.clone());
  wL2.position.set(-S/2, H/2, doorZ + doorHalfW + rightOfDoor/2);
  wL2.rotation.y = Math.PI / 2;
  roomGroup.add(wL2);
  // ドアの上の壁
  const wL3 = new THREE.Mesh(new THREE.PlaneGeometry(doorHalfW * 2, aboveDoor), wallMat.clone());
  wL3.position.set(-S/2, doorH + aboveDoor/2, doorZ);
  wL3.rotation.y = Math.PI / 2;
  roomGroup.add(wL3);

  // 巾木（壁の下端）
  const baseGeo = new THREE.BoxGeometry(S, 0.12, 0.05);
  const baseMat = new THREE.MeshLambertMaterial({ color: 0x8b7355 });
  const baseBack = new THREE.Mesh(baseGeo, baseMat);
  baseBack.position.set(0, 0.06, -S/2 + 0.025);
  roomGroup.add(baseBack);
  const baseLeft = new THREE.Mesh(baseGeo, baseMat);
  baseLeft.position.set(-S/2 + 0.025, 0.06, 0);
  baseLeft.rotation.y = Math.PI / 2;
  roomGroup.add(baseLeft);

  // 窓（奥の壁）1.5倍サイズ
  buildWindow(0, 1.8, -S/2 + 0.01, 0);

  // 掛け時計（奥の壁、窓の右側）
  buildClock(1.8, 2.2, -S/2 + 0.02);

  // ドア（左の壁）
  buildDoor(-S/2 + 0.01, 0, 0.5);

  // 日めくりカレンダー（左の壁、ドアの上）
  buildCalendar(-S/2 + 0.02, 2.0, 1.8);

  // 家具（置き方は initRoomLayout が決める）
  const L = initRoomLayout();
  buildShelf(-2.2, 0, -S/2 + 0.3);
  buildLamp(1.8, 0, -S/2 + 0.5);
  buildRug(L.rug.x, 0.01, L.rug.z);
  buildPlant(S/2 - 0.6, 0, -S/2 + 0.6);
  if (L.table) buildTable(L);
  buildBowl(L.bowl.x, L.bowl.y, L.bowl.z);
  if (L.bed) buildBed(L);
  if (L.fish) buildFishBowl(L);
  // ちゃぶ台があるときは、ボールの置き場所を、カーペットの外（右の奥）にする
  if (L.table) BALL_HOME.set(1.6, 0.1, 0.3);
  // ボールは「遊ぶ」モード時のみ出現するため、家具としては置かない
}


let windowGlass = null;
let windowBarMat = null;                    // 窓の桟の色（ながめている間は、window_look.js が うすくする）
let windowParts = [];                       // 窓の部品（窓を押したかどうかを 見分けるのに使う）
let roomAmbient = null, roomSun = null;     // 部屋の明かり（窓の外をながめている間は、window_look.js が少し暗くする）
let windowSky = null;
function buildWindow(x, y, z, rotY) {
  // 窓の空（壁の手前に配置）
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x87ceeb });
  // 窓の外の景色（window_view.js が描く絵）を はる。絵が無いとき（?window=old など）は、今までどおり 空の色だけにする
  const viewTex = (typeof WINDOW_VIEW !== 'undefined') ? WINDOW_VIEW.init() : null;
  if (viewTex) { skyMat.map = viewTex; skyMat.color.setHex(0xffffff); }
  windowSky = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.5), skyMat);
  windowSky.position.set(x, y, z + 0.01);
  roomGroup.add(windowSky);
  // 枠（4本の棒で額縁を作る）
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x8b7355 });
  // 上枠
  const fTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.06), frameMat);
  fTop.position.set(x, y + 0.81, z + 0.03); roomGroup.add(fTop);
  // 下枠
  const fBot = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.06), frameMat);
  fBot.position.set(x, y - 0.81, z + 0.03); roomGroup.add(fBot);
  // 左枠
  const fLeft = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.74, 0.06), frameMat);
  fLeft.position.set(x - 1.14, y, z + 0.03); roomGroup.add(fLeft);
  // 右枠
  const fRight = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.74, 0.06), frameMat);
  fRight.position.set(x + 1.14, y, z + 0.03); roomGroup.add(fRight);
  // ガラス（薄い半透明）
  const glassMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.1 });
  windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.5), glassMat);
  windowGlass.position.set(x, y, z + 0.02);
  roomGroup.add(windowGlass);
  // 桟（十字）
  const barMat = windowBarMat = new THREE.MeshLambertMaterial({ color: 0x8b7355, transparent: true });
  const barH = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, 0.04), barMat);
  barH.position.set(x, y, z + 0.06);
  roomGroup.add(barH);
  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.5, 0.04), barMat);
  barV.position.set(x, y, z + 0.06);
  roomGroup.add(barV);
  windowParts = [windowSky, windowGlass, fTop, fBot, fLeft, fRight, barH, barV];
}

// 掛け時計（実時刻で針が動く）
let clockHourHand, clockMinHand, clockSecHand;

function buildClock(x, y, z) {
  // 文字盤（白い円）
  const faceMat = new THREE.MeshLambertMaterial({ color: 0xfff8f0 });
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.25, 24), faceMat);
  face.position.set(x, y, z);
  roomGroup.add(face);
  // 枠（茶色リング）
  const rimMat = new THREE.MeshLambertMaterial({ color: 0x8b6f47 });
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.23, 0.27, 24), rimMat);
  rim.position.set(x, y, z + 0.005);
  roomGroup.add(rim);
  // 目盛り（12個の点）
  const dotMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.015, 6), dotMat);
    dot.position.set(x + Math.cos(angle) * 0.19, y + Math.sin(angle) * 0.19, z + 0.008);
    roomGroup.add(dot);
  }
  // 時針
  const hourGeo = new THREE.PlaneGeometry(0.02, 0.12);
  hourGeo.translate(0, 0.06, 0);
  clockHourHand = new THREE.Mesh(hourGeo, new THREE.MeshBasicMaterial({ color: 0x333333 }));
  clockHourHand.position.set(x, y, z + 0.01);
  roomGroup.add(clockHourHand);
  // 分針
  const minGeo = new THREE.PlaneGeometry(0.015, 0.17);
  minGeo.translate(0, 0.085, 0);
  clockMinHand = new THREE.Mesh(minGeo, new THREE.MeshBasicMaterial({ color: 0x333333 }));
  clockMinHand.position.set(x, y, z + 0.012);
  roomGroup.add(clockMinHand);
  // 秒針
  const secGeo = new THREE.PlaneGeometry(0.006, 0.19);
  secGeo.translate(0, 0.095, 0);
  clockSecHand = new THREE.Mesh(secGeo, new THREE.MeshBasicMaterial({ color: 0xe74c3c }));
  clockSecHand.position.set(x, y, z + 0.014);
  roomGroup.add(clockSecHand);
  // 中心の丸
  const center = new THREE.Mesh(new THREE.CircleGeometry(0.02, 8), new THREE.MeshBasicMaterial({ color: 0x333333 }));
  center.position.set(x, y, z + 0.016);
  roomGroup.add(center);
}

function updateClock() {
  if (!clockHourHand) return;
  const now = new Date();
  const h = now.getHours() % 12;
  const m = now.getMinutes();
  const s = now.getSeconds();
  clockHourHand.rotation.z = -((h + m / 60) / 12) * Math.PI * 2;
  clockMinHand.rotation.z = -(m / 60) * Math.PI * 2;
  clockSecHand.rotation.z = -(s / 60) * Math.PI * 2;
}

// 日めくりカレンダー（Canvasテクスチャで日付を描画）
function buildCalendar(x, y, z) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
  const weekday = weekdays[now.getDay()];
  const weekColor = now.getDay() === 0 ? '#e74c3c' : now.getDay() === 6 ? '#3498db' : '#333';

  // 背景（白い紙）
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 128, 160);

  // 上部（赤帯＋月）
  ctx.fillStyle = '#e74c3c';
  ctx.fillRect(0, 0, 128, 36);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(month + '月', 64, 26);

  // 日付（大きく）
  ctx.fillStyle = '#222';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText(day, 64, 105);

  // 曜日
  ctx.fillStyle = weekColor;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(weekday + 'ようび', 64, 140);

  // 穴（上部に2つ）
  ctx.fillStyle = '#ddd';
  ctx.beginPath();
  ctx.arc(35, 10, 5, 0, Math.PI * 2);
  ctx.arc(93, 10, 5, 0, Math.PI * 2);
  ctx.fill();

  // テクスチャ
  const texture = new THREE.CanvasTexture(canvas);
  const calMat = new THREE.MeshLambertMaterial({ map: texture });
  const cal = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.5625), calMat);
  cal.position.set(x, y, z);
  cal.rotation.y = Math.PI / 2;
  roomGroup.add(cal);

  // 影（少し浮いてる感）
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.08 });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.5625), shadowMat);
  shadow.position.set(x - 0.005, y - 0.01, z);
  shadow.rotation.y = Math.PI / 2;
  roomGroup.add(shadow);
}

let doorPivot = null; // ドア回転用
let doorSky = null;   // ドアの外の空（時間帯で色が変わる）

function buildDoor(x, y, z) {
  // ドア枠
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x8b7355 });
  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 0.08), frameMat);
  frameL.position.set(x, 1.1, z - 0.5);
  roomGroup.add(frameL);
  const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 0.08), frameMat);
  frameR.position.set(x, 1.1, z + 0.5);
  roomGroup.add(frameR);
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.08), frameMat);
  frameTop.position.set(x, 2.2, z);
  roomGroup.add(frameTop);

  // ドア本体（ピボットで回転）
  doorPivot = new THREE.Group();
  doorPivot.position.set(x + 0.02, 0, z - 0.46); // ヒンジ位置（左端）

  // ドアの奥に外の景色（壁の外側に配置）
  const outsideX = x - 0.15;
  // 空（時間帯で窓と同じ色に変わる → animate()でdoorSkyを更新）
  const skyGeo = new THREE.PlaneGeometry(1.0, 2.2);
  const skyGrad = new THREE.MeshBasicMaterial({ color: 0x87ceeb });
  doorSky = new THREE.Mesh(skyGeo, skyGrad);
  doorSky.position.set(outsideX, 1.1, z);
  doorSky.rotation.y = Math.PI / 2;
  roomGroup.add(doorSky);
  // 地面（緑）
  const groundGeo = new THREE.PlaneGeometry(1.0, 0.6);
  const groundMat = new THREE.MeshBasicMaterial({ color: 0x7ec850 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(outsideX, 0.3, z);
  ground.rotation.y = Math.PI / 2;
  roomGroup.add(ground);
  // 太陽
  const sunMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.08, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff176 })
  );
  sunMesh.position.set(outsideX - 0.01, 1.8, z + 0.2);
  sunMesh.rotation.y = Math.PI / 2;
  roomGroup.add(sunMesh);
  // 雲
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cloud1 = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), cloudMat);
  cloud1.position.set(outsideX - 0.01, 1.6, z - 0.15);
  cloud1.rotation.y = Math.PI / 2;
  roomGroup.add(cloud1);
  const cloud2 = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8), cloudMat);
  cloud2.position.set(outsideX - 0.01, 1.62, z - 0.05);
  cloud2.rotation.y = Math.PI / 2;
  roomGroup.add(cloud2);

  const doorMat = new THREE.MeshLambertMaterial({ color: 0xc4956a });
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.1), doorMat);
  door.position.set(0, 1.05, 0.46); // ピボットからのオフセット
  door.rotation.y = Math.PI / 2;
  doorPivot.add(door);

  // ドアの裏面
  const doorBack = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.1), doorMat);
  doorBack.position.set(0, 1.05, 0.46);
  doorBack.rotation.y = -Math.PI / 2;
  doorPivot.add(doorBack);

  // ドアノブ
  const knobMat = new THREE.MeshLambertMaterial({ color: 0xd4af37 });
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), knobMat);
  knob.position.set(0.06, 1.0, 0.76);
  doorPivot.add(knob);

  roomGroup.add(doorPivot);
}

// ドア開閉アニメーション
function animateDoor(open, callback) {
  if (!doorPivot) { if (callback) callback(); return; }
  const targetAngle = open ? -Math.PI / 2.5 : 0;
  const startAngle = doorPivot.rotation.y;
  const startTime = performance.now();
  const duration = 400;
  // ドアの音: 開けはじめに「カチャ」、閉まりきったときに「パタン」
  if (open && typeof SFX !== 'undefined') SFX.play('doorOpen');

  function tick(now) {
    const t = Math.min((now - startTime) / duration, 1);
    const ease = t * t * (3 - 2 * t); // smoothstep
    doorPivot.rotation.y = startAngle + (targetAngle - startAngle) * ease;
    if (t < 1) {
      requestAnimationFrame(tick);
    } else {
      doorPivot.rotation.y = targetAngle;
      if (!open && typeof SFX !== 'undefined') SFX.play('doorClose');
      if (callback) callback();
    }
  }
  requestAnimationFrame(tick);
}

// ===== 家具の形（room_furniture.js のデータ。CadKit で作った形）と、部屋の置き方 =====
// アドレスに ?furniture=old を付けて開くと、データがあっても今までの家具と置き方にする（見比べ用）。
const FURN_MODEL_OFF = /[?&]furniture=old/.test(location.search);
const furnMatCache = {};
function furnitureModel(item) {
  if (FURN_MODEL_OFF) return null;
  const M = window.ROOM_MODELS;
  const it = M && M.items && M.items[item];
  return (it && it.parts && it.parts.length) ? it : null;
}

// 部品1つの形を作る。法線は「折れ目の角度」で分ける（平らな面は平らに、丸い面はなめらかに見える）
function furnitureGeometry(part) {
  const P = b64ToTyped(part.pos, Int16Array), I = b64ToTyped(part.idx, Uint16Array);
  const k = 0.0001; // 0.01mm 単位の整数 → 部屋の長さ（1 = 100mm）
  const n = I.length / 3;
  const geo = new THREE.BufferGeometry();
  if (part.crease >= 180) {
    // 全体が丸い形（葉・ごはん・かけ布団）は、となりの面とならして なめらかにする
    const pos = new Float32Array(P.length);
    for (let i = 0; i < P.length; i++) pos[i] = P[i] * k;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(I), 1));
    geo.computeVertexNormals();
    return geo;
  }
  const fa = new Float32Array(n * 3), fu = new Float32Array(n * 3);
  const adj = new Array(P.length / 3);
  for (let f = 0; f < n; f++) {
    const a = I[f * 3] * 3, b = I[f * 3 + 1] * 3, c = I[f * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    fa[f * 3] = nx; fa[f * 3 + 1] = ny; fa[f * 3 + 2] = nz;
    if (l > 1e-9) { fu[f * 3] = nx / l; fu[f * 3 + 1] = ny / l; fu[f * 3 + 2] = nz / l; }
    for (let j = 0; j < 3; j++) { const v = I[f * 3 + j]; (adj[v] || (adj[v] = [])).push(f); }
  }
  // 面どうしの角度が crease 度より小さい所だけ、ならす（それより大きい所は、折れ目として残す）
  const cosC = Math.cos(part.crease * Math.PI / 180);
  const pos = new Float32Array(n * 9), nor = new Float32Array(n * 9);
  for (let f = 0; f < n; f++) {
    for (let j = 0; j < 3; j++) {
      const v = I[f * 3 + j], o = (f * 3 + j) * 3;
      pos[o] = P[v * 3] * k; pos[o + 1] = P[v * 3 + 1] * k; pos[o + 2] = P[v * 3 + 2] * k;
      let sx = 0, sy = 0, sz = 0;
      const fs = adj[v];
      for (let q = 0; q < fs.length; q++) {
        const g = fs[q];
        if (g === f || fu[f * 3] * fu[g * 3] + fu[f * 3 + 1] * fu[g * 3 + 1] + fu[f * 3 + 2] * fu[g * 3 + 2] >= cosC) {
          sx += fa[g * 3]; sy += fa[g * 3 + 1]; sz += fa[g * 3 + 2];
        }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      nor[o] = sx / l; nor[o + 1] = sy / l; nor[o + 2] = sz / l;
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return geo;
}

// 家具を1つ、データから作って部屋に置く。データが無ければ null を返す（呼ぶ側が、今までの形で作る）
// parent を渡すと、部屋ではなく その中に置く（金魚ばちの中の金魚）。
// 部品に opacity（うすさ）があれば すけて見える材質にし、order（描く順）があれば その順に描く（金魚ばち: 水 → 金魚 → ガラス → ふち → つや）
function buildFurniture(item, x, y, z, parent) {
  const model = furnitureModel(item);
  if (!model) return null;
  const g = new THREE.Group();
  g.userData.parts = {};
  model.parts.forEach(part => {
    const clear = part.opacity != null && part.opacity < 1;
    const key = part.color + (clear ? '|' + part.opacity : part.order ? '|late' : '');
    let mat = furnMatCache[key];
    if (!mat) {
      mat = furnMatCache[key] = new THREE.MeshLambertMaterial({ color: parseInt(part.color.slice(1), 16) });
      if (clear) { mat.transparent = true; mat.opacity = part.opacity; mat.depthWrite = false; }
      else if (part.order) mat.transparent = true; // すけない部品でも、すける部品の後に描く（金魚に 水の色が かぶらないように）
    }
    const mesh = new THREE.Mesh(furnitureGeometry(part), mat);
    mesh.castShadow = !!part.shadow;
    if (part.order) mesh.renderOrder = part.order;
    g.add(mesh);
    g.userData.parts[part.name] = mesh;
  });
  g.position.set(x, y, z);
  (parent || roomGroup).add(g);
  return g;
}

// 冬（12月・1月・2月）は、ちゃぶ台をこたつにする。
// アドレスに ?season=winter（こたつ）か ?season=spring / summer / autumn（ちゃぶ台）を付けると、日付に関係なく切り替えられる（確かめ用）。
// 窓の外の景色（window_view.js）も、同じ指定で季節が変わる。
function isKotatsuSeason() {
  const m = /[?&]season=(winter|spring|summer|autumn)/.exec(location.search);
  if (m) return m[1] === 'winter';
  const mon = new Date().getMonth(); // 0 = 1月
  return mon === 11 || mon <= 1;
}

// 部屋の置き方。ちゃぶ台やベッドの形のデータがあるときは、カーペットにちゃぶ台をのせて手前へ寄せた置き方にする。
// データが無いとき（?furniture=old のときも）は、今までの置き方（カーペットは部屋のまん中、ボウルは床の上）のまま。
let ROOM_L = null;
let bedGroup = null;        // ベッド（かけ布団の形を切り替えるために持っておく）
let kotatsuGroup = null;    // こたつ布団とみかん
let kotatsuFuton = null;    // こたつ布団の形（寝転がったときに、体の上で持ち上げるために持っておく。setupKotatsuFuton が作る）
function initRoomLayout() {
  const L = { rug: { x: 0, z: 0.5 }, table: null, kotatsu: false, seat: null, bowl: { x: -1.5, y: 0, z: 1.5 }, read: null, bed: null, fish: null };
  if (furnitureModel('chabudai')) {
    L.rug = { x: 0.5, z: 1.4 };
    L.kotatsu = !!furnitureModel('kotatsu') && isKotatsuSeason();
    // keep = ペットの体の中心が、これより内側へは入らない長さ（こたつは布団のぶん広い）
    const t = L.table = { x: 0.5, z: 1.4, r: 0.45, keep: L.kotatsu ? 0.78 : 0.70 };
    // 画面のこちら（カメラ）から見て、ちゃぶ台の向こう側に座る。顔がこちらから見える
    const dx = 4.9 - t.x, dz = 4.9 - t.z, dl = Math.hypot(dx, dz), ux = dx / dl, uz = dz / dl;
    const sd = L.kotatsu ? 0.80 : 0.72, bd = L.kotatsu ? 0.17 : 0.12;
    L.seat = { x: t.x - ux * sd, z: t.z - uz * sd };
    L.bowl = { x: t.x - ux * bd, y: 0.30, z: t.z - uz * bd }; // ボウルは、ちゃぶ台の上で、座る側へ少し寄せる
    // おやつを出す所: ちゃぶ台の上で、座る側の 画面の右寄り（ボウルと みかんに重ならず、おとなりの席からも遠い）。座ったペットの 手の届く ふちの近く
    L.snack = { x: t.x - ux * 0.165 + uz * 0.286, y: 0.30, z: t.z - uz * 0.165 - ux * 0.286 };
    // 本を読む場所: カーペットの手前側で、ちゃぶ台に沿って横になる（tx,tz = 体をのばす向き）
    L.read = { x: t.x + ux * 1.0, z: t.z + uz * 1.0, tx: uz, tz: -ux };
    // おとなりのペットの席: 自分の席から、ちゃぶ台のまわりを 80度 回った所（画面の左の手前）
    const c80 = Math.cos(1.396), s80 = Math.sin(1.396);
    const vx = -ux * c80 - uz * s80, vz = ux * s80 - uz * c80;
    L.vSeat = { x: t.x + vx * (t.keep + 0.02), z: t.z + vz * (t.keep + 0.02) };
    if (L.kotatsu) {
      // こたつで寝転がる場所: こたつの右の奥（画面の右）。こたつの方を向いて立ち、足を入れて後ろへたおれる
      const wx = Math.SQRT1_2, wz = -Math.SQRT1_2;
      L.kLie = {
        ex: t.x + wx * 0.80, ez: t.z + wz * 0.80,   // 立って着く所（こたつ布団のふち）
        fx: t.x + wx * 0.40, fz: t.z + wz * 0.40,   // 寝転がったときの足もと（こたつの中）
        yaw: Math.atan2(-wx, -wz),                   // こたつの方を向く
        wx, wz,                                      // こたつの まん中から、寝転がる方への向き
      };
    }
  }
  if (furnitureModel('bed')) {
    const bx = -0.2, bz = -2.5; // ベッドの中心（窓の下。スマホの縦画面でも右の端が切れないよう、少し左）
    L.bed = { x: bx, z: bz,
      box: { x0: bx - 1.0, x1: bx + 1.0, z1: bz + 0.70 },   // ペットが歩いて入らない範囲（ベッド＋体の半分）
      side: { x: bx, z: bz + 0.78 },                         // ベッドの横（ここから跳んで入る）
      lie: { x: bx + 0.445, z: bz, y: 0.58 } };              // 横になったときの、足もとの位置と体の高さ
  }
  if (furnitureModel('fishbowl')) {
    // 金魚ばち: 左の壁ぎわ（ドアと本棚の間）。keep = ペットの体の中心が、これより内側へは入らない長さ
    // spot = ペットが のぞく所（本棚の側に立つので、顔が画面のこちらから見える）
    // vSpot = 届けに来たペットが のぞく所（ばちを はさんだ ドアの側。自分のペットの手前に立つと、画面で重なって かくしてしまう）
    L.fish = { x: -2.60, z: -1.20, keep: 0.55, spot: { x: -2.48, z: -1.91 }, vSpot: { x: -2.58, z: -0.42 } };
  }
  ROOM_L = L;
  return L;
}

// ちゃぶ台（冬はこたつ布団とみかんを足す）
function buildTable(L) {
  buildFurniture('chabudai', L.table.x, 0, L.table.z);
  if (L.kotatsu) {
    kotatsuGroup = buildFurniture('kotatsu', L.table.x, 0, L.table.z);
    setupKotatsuFuton(L);
    buildMikan();
  }
}

// みかん。藍色の鉢に 山もりにして、葉を付ける（木の天板と 色が近くて目立たなかったので、だいだい色が引き立つ青の上にのせる）
function buildMikan() {
  const parts = kotatsuGroup.userData.parts;
  ['kotatsu_part', 'kotatsu_part2', 'kotatsu_part3'].forEach((k) => { if (parts[k]) parts[k].visible = false; }); // データの小さい みかんは使わない
  const g = new THREE.Group();
  g.scale.setScalar(1.12);
  g.position.set(0.17, 0.30, 0.10); // 天板の上。ごはんのボウル・おやつを出す所と 重ならない、手前の右
  const mat = (color, extra) => new THREE.MeshLambertMaterial(Object.assign({ color }, extra));
  const lathe = (pts, m) => { const o = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 32), m); o.castShadow = true; g.add(o); return o; };
  lathe([[0.001, 0], [0.065, 0], [0.07, 0.012], [0.115, 0.035], [0.145, 0.07]], mat(0x2f5fa8, { side: THREE.DoubleSide }));
  lathe([[0.143, 0.066], [0.152, 0.07], [0.151, 0.079], [0.142, 0.078], [0.1, 0.045], [0.001, 0.03]], mat(0xf4f8ff, { side: THREE.DoubleSide }));
  const peel = mat(0xff7a00), green = mat(0x3c9a4a), leafMat = mat(0x3fae5a, { side: THREE.DoubleSide });
  [[-0.062, 0.088, -0.04], [0.066, 0.088, -0.03], [0.0, 0.088, 0.066], [0.004, 0.172, 0.0]].forEach(([x, y, z], i) => {
    const m = new THREE.Group();
    m.position.set(x, y, z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.062, 20, 16), peel);
    ball.scale.y = 0.86;
    ball.castShadow = true;
    m.add(ball);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.014, 0.012, 6), green); // へた
    stem.position.y = 0.054;
    m.add(stem);
    if (i === 3) { // いちばん上の みかんに 葉を2まい
      [0.4, 2.7].forEach((a) => {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 8), leafMat);
        leaf.scale.set(1.25, 0.16, 0.6);
        leaf.position.set(Math.cos(a) * 0.038, 0.066, -Math.sin(a) * 0.038);
        leaf.rotation.set(0, a, 0.28);
        leaf.castShadow = true;
        m.add(leaf);
      });
    }
    m.rotation.set(z * 2.2, i * 1.7, -x * 2.2); // 外がわへ 少しかたむける
    g.add(m);
  });
  kotatsuGroup.add(g);
}

// こたつ布団の用意。白いふちを広げて、もとの形を覚えておく。
// 布団とふちは、どちらも まわりを KOTATSU_COLS に分けた点の輪でできている（布団は 内から外へ 13輪、ふちは 断面が 8点）
const KOTATSU_COLS = 108;
const KOTATSU_HEM_PULL = [[0, 0], [0, 0], [-0.015, 0.014], [-0.043, 0.046], [-0.046, 0.033], [0, 0], [0, 0], [0, 0]]; // ふちの断面の点を、内へ・上へ ずらす長さ（ふちを広く見せる）
function setupKotatsuFuton(L) {
  const parts = kotatsuGroup.userData.parts, futon = parts.kotatsu_futon, hem = parts.kotatsu_hem;
  // 前は、寝転がると 別に作った ふくらみ（kotatsu_cover）が出ていた。布団のふちより外へ飛び出して、布団が伸びたように見えていたので、使わない
  [parts.kotatsu_cover, parts.kotatsu_coverHem].forEach((m) => { if (m) m.visible = false; });
  kotatsuFuton = null;
  if (!futon || !hem) return;
  const F = futon.geometry.attributes.position, H = hem.geometry.attributes.position, rings = F.count / KOTATSU_COLS;
  if (rings % 1 || H.count !== KOTATSU_COLS * 8) return; // 形のデータが変わっていたら、動かさない
  for (let i = 0; i < H.count; i++) {
    const [dr, dy] = KOTATSU_HEM_PULL[i % 8], x = H.getX(i), z = H.getZ(i), r = Math.hypot(x, z);
    H.setXYZ(i, x * (1 + dr / r), H.getY(i) + dy, z * (1 + dr / r));
  }
  H.needsUpdate = true;
  hem.geometry.computeVertexNormals();
  hem.material = new THREE.MeshLambertMaterial({ color: 0xe6dfdc }); // 真っ白だと ふくらみの影が見えないので、少しだけ色を付ける
  // 点ごとに、もとの高さと、体の上で どれだけ持ち上げるか を先に計算しておく
  const lift = (attr) => {
    const base = new Float32Array(attr.count), up = new Float32Array(attr.count);
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i), z = attr.getZ(i);
      const out = x * L.kLie.wx + z * L.kLie.wz, side = Math.abs(-x * L.kLie.wz + z * L.kLie.wx); // 寝転がる向きへの長さ・体の まん中からの横のずれ
      base[i] = attr.getY(i);
      // 布団の表の高さ（天板のふち 0.263 から、床まで下がる）と、体の上に かかったときの高さ
      const k = clamp01((Math.hypot(x, z) - 0.46) / 0.40), skirt = 0.263 * (1 - Math.pow(k, 1.35));
      const a = clamp01((out - 0.46) / 0.20), b = clamp01((out - 0.74) / 0.18);
      const body = 0.263 + 0.115 * a * a * (3 - 2 * a) - 0.035 * b * b;
      const w = 1 - clamp01((side - 0.13) / 0.34);
      up[i] = out > 0.44 ? Math.max(0, body - skirt) * w * w * (3 - 2 * w) : 0;
    }
    return { attr, base, up };
  };
  kotatsuFuton = { meshes: [futon, hem], sets: [lift(F), lift(H)], now: 0 };
}

// ベッド（ふだんは たたんだ形のかけ布団。眠るときだけ、体にかけた形に替える）
function buildBed(L) {
  bedGroup = buildFurniture('bed', L.bed.x, 0, L.bed.z);
  updateBedBlanket();
}

// ペットが家具の中へ入らないようにする（p = {x, z} を、家具の外へ出す。動かしたら true）
function avoidTable(p, keep) {
  const t = ROOM_L && ROOM_L.table;
  if (!t) return false;
  const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz);
  if (d >= keep - 1e-6) return false;
  if (d < 1e-4) { p.x = t.x + keep; return true; }
  p.x = t.x + dx / d * keep;
  p.z = t.z + dz / d * keep;
  return true;
}
function avoidBed(p, slide) {
  const B = ROOM_L && ROOM_L.bed && ROOM_L.bed.box;
  if (!B || p.x <= B.x0 + 1e-6 || p.x >= B.x1 - 1e-6 || p.z >= B.z1 - 1e-6) return false;
  const dF = B.z1 - p.z, dL = p.x - B.x0, dR = B.x1 - p.x;
  if (dF <= dL && dF <= dR) {
    p.z = B.z1; // 手前の辺へ
  } else {
    // 横の辺に当たったら、手前の角へ向かって進む（横の辺で止まってしまわないように）
    p.x = dL < dR ? B.x0 : B.x1;
    p.z = Math.min(B.z1, p.z + (slide || 0));
  }
  return true;
}

// 金魚ばちの台の中へ入らないようにする（p = {x, z} を、台の外へ出す。動かしたら true）
function avoidFish(p, keep) {
  const f = ROOM_L && ROOM_L.fish;
  if (!f) return false;
  const dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz);
  if (d >= keep - 1e-6) return false;
  if (d < 1e-4) { p.x = f.x + keep; return true; }
  p.x = f.x + dx / d * keep;
  p.z = f.z + dz / d * keep;
  return true;
}

// ── 金魚ばち（ペットが飼っている金魚）──
// 左の壁ぎわの 小さな台に のせる。金魚は、ばちの中を ゆっくり回って泳ぐ。
// ペットは、ときどき のぞきに来る（startFishVisit）。その日の最初は、えさをやる。世話の目盛りは無く、金魚は弱らない。
let fishBowl = null;         // { group, fish: [{ g, S, a }], pellets, t }
let fishFeedT = -1;          // えさをやりはじめてからの秒（-1 = やっていない）
let fishExcite = 0;          // 金魚が えさに集まる度合い（0〜1）
let fishVisitTimer = null;   // 金魚ばちまで歩く間の見はり
const FISH_TOSS = 0.9;       // のぞきはじめてから、最初の えさを投げるまでの秒
const FISH_SWIM = [          // 金魚ごとの泳ぎ方: 回る半径・高さ・えさのときの高さ・速さ（1秒に回る角度）・回る向き・はじめの角度
  { item: 'fishA', r: 0.105, y: 0.50, yFeed: 0.535, speed: 0.55, dir: 1, phase: 0.6 },
  { item: 'fishB', r: 0.075, y: 0.41, yFeed: 0.49, speed: 0.75, dir: -1, phase: 3.4 },
];
function buildFishBowl(L) {
  const g = buildFurniture('fishbowl', L.fish.x, 0, L.fish.z);
  if (!g) return;
  fishBowl = { group: g, fish: [], pellets: [], t: 0 };
  FISH_SWIM.forEach((S) => {
    const f = buildFurniture(S.item, 0, S.y, 0, g);
    if (!f) return;
    // おびれは、付け根を軸にして 左右に振る
    const tail = f.userData.parts[S.item + '_tail'];
    if (tail) {
      tail.geometry.computeBoundingBox();
      const px = tail.geometry.boundingBox.max.x - 0.012;
      const pivot = new THREE.Group();
      pivot.position.x = px; tail.position.x = -px;
      f.add(pivot); pivot.add(tail);
      f.userData.tail = pivot;
    }
    fishBowl.fish.push({ g: f, S, a: S.phase });
  });
  // えさ（小さな つぶ 3つ）。ふだんは隠しておく
  const pm = new THREE.MeshLambertMaterial({ color: 0xc98a4b });
  for (let i = 0; i < 3; i++) {
    const pel = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), pm);
    pel.visible = false; pel.userData.from = new THREE.Vector3();
    roomGroup.add(pel); fishBowl.pellets.push(pel);
  }
  updateFishBowl(0);
}

// 金魚を泳がせる。えさの間は、つぶを ペットの手から ばちの中へ飛ばし、金魚を水面に集める
const fishHand = new THREE.Vector3();
function updateFishBowl(dt) {
  const B = fishBowl;
  if (!B) return;
  B.t += dt;
  const feeding = fishFeedT >= 0 && typeof PET !== 'undefined' && PET.state === 'fish';
  if (feeding) fishFeedT += dt; else fishFeedT = -1;
  const want = (feeding && fishFeedT > FISH_TOSS + 0.5 && fishFeedT < FISH_TOSS + 3.7) ? 1 : 0;
  fishExcite += (want - fishExcite) * (1 - Math.exp(-dt * 3));
  const e = fishExcite;
  B.fish.forEach((f, i) => {
    const S = f.S;
    f.a += S.dir * S.speed * (1 + e * 1.6) * dt;
    const r = S.r * (1 - e * 0.45);
    const y = S.y + (S.yFeed - S.y) * e + Math.sin(B.t * 0.7 + S.phase) * 0.012 * (1 - e) + Math.sin(B.t * 6 + i * 2) * 0.006 * e;
    f.g.position.set(Math.cos(f.a) * r, y, Math.sin(f.a) * r);
    const wag = Math.sin(B.t * (6 + e * 5) + S.phase * 2);
    f.g.rotation.y = -f.a - S.dir * Math.PI / 2 + wag * 0.07; // 進む向きへ頭を向ける（形は 右向きで作ってある）
    f.g.rotation.z = e * 0.35;                               // えさを食べるときは、頭を上へ向ける
    if (f.g.userData.tail) f.g.userData.tail.rotation.y = wag * 0.5;
  });
  // えさの つぶ: 0.28秒おきに1つずつ投げる。0.5秒で 山なりに飛んで水面に落ち、しばらく うかんでから 食べられて消える
  const F = ROOM_L.fish;
  B.pellets.forEach((pel, i) => {
    const t = feeding ? fishFeedT - (FISH_TOSS + i * 0.28) : -1;
    if (t < 0 || t > 2.3) { pel.visible = false; pel.userData.thrown = false; return; }
    if (!pel.userData.thrown) {
      // 投げる瞬間の、ペットの右手の場所から飛ばす
      const arm = petGroup && petGroup.userData.armR;
      if (arm) { fishHand.set(0, -0.2, 0.02); arm.localToWorld(fishHand); roomGroup.worldToLocal(fishHand); }
      else fishHand.set(petGroup.position.x, 0.5, petGroup.position.z);
      pel.userData.from.copy(fishHand); pel.userData.thrown = true;
    }
    const ang = i * 2.1 + 0.4, ex = F.x + Math.cos(ang) * 0.045, ez = F.z + Math.sin(ang) * 0.045, ey = 0.6;
    const s = Math.min(1, t / 0.5), from = pel.userData.from;
    pel.position.set(from.x + (ex - from.x) * s, from.y + (ey - from.y) * s + Math.sin(Math.PI * s) * 0.24, from.z + (ez - from.z) * s);
    if (s >= 1) pel.position.y = ey + Math.sin(B.t * 5 + i) * 0.004;
    pel.scale.setScalar(t > 1.7 ? Math.max(0.01, 1 - (t - 1.7) / 0.6) : 1);
    pel.visible = true;
  });
}

// 金魚ばちを のぞきに行く。今日まだ えさをやっていなければ、えさをやる（1日に1回）。歩きはじめたら true
function startFishVisit() {
  const F = ROOM_L && ROOM_L.fish;
  if (!F || !fishBowl || !petGroup || typeof PET === 'undefined' || PET.delivering || playMode
      || (typeof pettingMode !== 'undefined' && pettingMode) || petProp || floorProp || bathGroup) return false;
  if (PET.state !== 'idle' && PET.state !== 'wander') return false;
  PET.targetX = F.spot.x / 5 + 0.5;
  PET.targetY = F.spot.z / 5 + 0.5;
  const begun = Date.now();
  if (fishVisitTimer) clearInterval(fishVisitTimer);
  fishVisitTimer = setInterval(() => {
    // 中断: 時間切れ・配達・別の行動に切り替わった・別の所へ歩き出した
    if (Date.now() - begun > 12000 || PET.delivering || (PET.state !== 'idle' && PET.state !== 'wander')
        || Math.hypot((PET.targetX - 0.5) * 5 - F.spot.x, (PET.targetY - 0.5) * 5 - F.spot.z) > 0.05) {
      clearInterval(fishVisitTimer); fishVisitTimer = null;
      return;
    }
    if (Math.hypot(petGroup.position.x - F.spot.x, petGroup.position.z - F.spot.z) < 0.12) {
      clearInterval(fishVisitTimer); fishVisitTimer = null;
      // 金魚ばちの方へ向き直って、のぞく
      petYawTarget = Math.atan2(F.x - petGroup.position.x, F.z - petGroup.position.z);
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      const today = new Date().toDateString();
      const feed = PET.fishFed !== today;
      PET.state = 'fish';
      PET.stateTimer = feed ? GESTURE_SEC.fishFeed : GESTURE_SEC.fishLook;
      fishFeedT = feed ? 0 : -1;
      if (feed) PET.fishFed = today;
      if (typeof noteEvent === 'function') noteEvent(feed ? 'fishFeed' : 'fishLook');
      PET.reaction = '🐟';
      PET.reactionTimer = 2;
    }
  }, 100);
  return true;
}

// カーペットの上にいるか
function petOnRug() {
  if (!petGroup || !ROOM_L) return false;
  const dx = petGroup.position.x - ROOM_L.rug.x, dz = petGroup.position.z - ROOM_L.rug.z;
  if (ROOM_L.table) return Math.hypot(dx, dz) < 1.05;
  return Math.abs(dx) < 0.8 && Math.abs(dz) < 0.8;
}
// カーペットの上で座る・寝転がるときの向き。ちゃぶ台があるときだけ決める
// （座るときは ちゃぶ台の方を向く。寝転がるときは ちゃぶ台に沿って横になり、顔が画面のこちらへ向く側を選ぶ）
function petFaceOnRug(kind) {
  const t = ROOM_L && ROOM_L.table;
  if (!t || !petGroup) return;
  const ox = petGroup.position.x - t.x, oz = petGroup.position.z - t.z, d = Math.hypot(ox, oz) || 1;
  const ux = ox / d, uz = oz / d; // ちゃぶ台から外へ向かう向き
  if (kind === 'sitting') {
    petYawTarget = Math.atan2(-ux, -uz);
  } else {
    // 寝転がると、頭は「体の左」の方へたおれる。顔の向き（体の正面）は、外向きか内向きのどちらか
    const toCamX = camera.position.x - petGroup.position.x, toCamZ = camera.position.z - petGroup.position.z;
    const faceOut = ux * toCamX + uz * toCamZ >= 0;
    petYawTarget = faceOut ? Math.atan2(ux, uz) : Math.atan2(-ux, -uz);
  }
}

function buildShelf(x, y, z) {
  if (buildFurniture('shelf', x, y, z)) return; // CadKit で作った形があれば、それを置く
  const wood = new THREE.MeshLambertMaterial({ color: 0x8b6f47 });
  const woodDark = new THREE.MeshLambertMaterial({ color: 0x6b5535 });
  const W = 0.9, H = 1.8, D = 0.3;
  // 側板
  const sideGeo = new THREE.BoxGeometry(0.04, H, D);
  [x - W/2, x + W/2].forEach(sx => {
    const s = new THREE.Mesh(sideGeo.clone(), wood); s.position.set(sx, H/2, z); s.castShadow = true; roomGroup.add(s);
  });
  // 天板＋底板
  const tbGeo = new THREE.BoxGeometry(W + 0.04, 0.04, D);
  [H, 0.02].forEach(ty => { const t = new THREE.Mesh(tbGeo.clone(), wood); t.position.set(x, ty, z); roomGroup.add(t); });
  // 背板
  const bk = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.02), woodDark);
  bk.position.set(x, H/2, z - D/2 + 0.01); roomGroup.add(bk);
  // 棚板3枚
  for (let i = 1; i <= 3; i++) {
    const sh = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, 0.03, D - 0.02), wood);
    sh.position.set(x, i * (H / 4), z); roomGroup.add(sh);
  }
  // 本（まばらに、段によって量を変える）
  const cols = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12, 0x9b59b6, 0xe67e22, 0x1abc9c, 0xc0392b];
  const booksPerRow = [5, 3, 4, 2]; // 段ごとの本の数
  for (let row = 0; row < 4; row++) {
    const sy = row * (H / 4) + 0.03, maxH = (H / 4) - 0.06;
    const startX = x - W/2 + 0.08;
    const count = booksPerRow[row];
    for (let bi = 0; bi < count; bi++) {
      const bw = 0.05 + Math.random() * 0.04;
      const bh = maxH * (0.6 + Math.random() * 0.35);
      const bx = startX + bi * 0.1 + Math.random() * 0.03;
      const tilt = (Math.random() < 0.15) ? (Math.random() - 0.5) * 0.2 : 0;
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, D * 0.55), new THREE.MeshLambertMaterial({ color: cols[(row * 5 + bi) % cols.length] }));
      b.position.set(bx, sy + bh/2, z + 0.02);
      b.rotation.z = tilt;
      roomGroup.add(b);
    }
  }
}

function buildLamp(x, y, z) {
  // CadKit で作った形があれば、それを置く。無ければ今までの形
  if (!buildFurniture('lamp', x, y, z)) {
    // 支柱
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 1.2, 8),
      new THREE.MeshLambertMaterial({ color: 0x666666 })
    );
    pole.position.set(x, 0.6, z);
    pole.castShadow = true;
    roomGroup.add(pole);
    // シェード
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.25, 8, 1, true),
      new THREE.MeshLambertMaterial({ color: 0xf5deb3, side: THREE.DoubleSide })
    );
    shade.position.set(x, 1.3, z);
    roomGroup.add(shade);
  }
  // 光源
  const light = new THREE.PointLight(0xfff5c0, 0.5, 4);
  light.position.set(x, 1.2, z);
  scene.add(light);
}

function buildRug(x, y, z) {
  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(1.2, 32),
    new THREE.MeshLambertMaterial({ color: 0xe8a0b0 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(x, y, z);
  roomGroup.add(rug);
  // 縁
  const border = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.2, 32),
    new THREE.MeshLambertMaterial({ color: 0xd4708a, side: THREE.DoubleSide })
  );
  border.rotation.x = -Math.PI / 2;
  border.position.set(x, y + 0.001, z);
  roomGroup.add(border);
}

function buildPlant(x, y, z) {
  if (buildFurniture('plant', x, y, z)) return; // CadKit で作った形があれば、それを置く
  // 鉢
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.2, 0.3, 8),
    new THREE.MeshLambertMaterial({ color: 0xc0784a })
  );
  pot.position.set(x, 0.15, z);
  pot.castShadow = true;
  roomGroup.add(pot);
  // 葉
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x27ae60 });
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 6), leafMat);
    leaf.position.set(
      x + Math.cos(angle) * 0.15,
      0.45 + Math.random() * 0.1,
      z + Math.sin(angle) * 0.15
    );
    leaf.scale.set(1, 0.6, 1);
    roomGroup.add(leaf);
  }
}

function buildBowl(x, y, z) {
  if (buildFurniture('bowl', x, y, z)) return; // CadKit で作った形があれば、それを置く（ちゃぶ台の上なら y が高さ）
  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.12, 0.08, 16),
    new THREE.MeshLambertMaterial({ color: 0xe8a0b0 })
  );
  bowl.position.set(x, 0.04, z);
  roomGroup.add(bowl);
  // 中身
  const food = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.03, 16),
    new THREE.MeshLambertMaterial({ color: 0xd4708a })
  );
  food.position.set(x, 0.07, z);
  roomGroup.add(food);
}

function buildBall(x, y, z) {
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 16, 16),
    new THREE.MeshLambertMaterial({ color: 0xe74c3c })
  );
  ball.position.set(x, 0.12, z);
  ball.castShadow = true;
  roomGroup.add(ball);
}


// ペット3Dモデル（ローポリのクマ「ミハル」）
let petEyeL = null, petEyeR = null;
let petWhiteL = null, petWhiteR = null;
// ===== CadKit で作った形のペット =====
// pet_bear.js・pet_cat.js・pet_dog.js のデータ（window.PET_MODELS.<どうぶつ>）から組み立てる。
// データが無いどうぶつ・読み込めなかったときは、下の buildPet3D が今までどおり球と円すいで組み立てる。
// アドレスに ?model=old を付けて開くと、データがあっても今までの形で組み立てる（見比べ用）。
const PET_MODEL_OFF = /[?&]model=old/.test(location.search);
const petModelGeoCache = {}; // 形（頂点と面）は、どうぶつごとに1回だけ作って使い回す（自分のペット・訪問ペット・最初の画面）

function b64ToTyped(b64, Type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Type(bytes.buffer);
}

function petModelGeometries(animal) {
  if (petModelGeoCache[animal]) return petModelGeoCache[animal];
  const model = window.PET_MODELS && window.PET_MODELS[animal];
  if (!model) return null;
  const s = model.unitMm / 100; // データの整数（0.01mm単位）→ アプリの長さ（1 = 100mm）
  petModelGeoCache[animal] = model.parts.map((p) => {
    const q = b64ToTyped(p.pos, Int16Array);
    const pos = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) pos[i] = q[i] * s;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(b64ToTyped(p.idx, Uint16Array), 1));
    geo.computeVertexNormals();
    return geo;
  });
  return petModelGeoCache[animal];
}

// 体の色から、濃い色（ネコの しま・イヌの耳）を作る: 赤・緑・青を それぞれ 0.72倍
function petDarkColor(colorNum) {
  const k = (v) => Math.round(v * 0.72);
  return (k((colorNum >> 16) & 0xff) << 16) | (k((colorNum >> 8) & 0xff) << 8) | k(colorNum & 0xff);
}

// animal の形のデータがあれば、parent の中にペットを組み立てて、関節と目を返す（無ければ null）。
// 関節（頭・両うで・両足）は、今までの形と同じ名前で返すので、動きのコードはそのまま使える。
// しっぽを振る どうぶつ（ネコ・イヌ）は、しっぽの付け根の関節も返す（tail）
function buildPetFromModel(parent, animal, colorNum) {
  // もちは形のデータではなく、pet_mochi.js がプリミティブで組み立てる（色はクリーム色固定）
  if (animal === 'kumocchi' && typeof buildKumocchiPet === 'function') return buildKumocchiPet(parent);
  if (animal === 'mochi' && typeof buildMochiPet === 'function') return buildMochiPet(parent);
  if (PET_MODEL_OFF) return null;
  const model = window.PET_MODELS && window.PET_MODELS[animal];
  const geos = petModelGeometries(animal);
  if (!model || !geos) return null;
  // 部品の色: main = 飼い主が選んだ体の色 / dark = その濃い色 / fixed = データに書いてある色のまま（白・目・鼻・肉球・ひげ など）
  const mats = {
    main: new THREE.MeshLambertMaterial({ color: colorNum }),
    dark: new THREE.MeshLambertMaterial({ color: petDarkColor(colorNum) }),
    white: new THREE.MeshLambertMaterial({ color: 0xffffff }),
    earIn: new THREE.MeshLambertMaterial({ color: 0xffe0e6 }),
    eye: new THREE.MeshLambertMaterial({ color: 0x333333 }),
    nose: new THREE.MeshLambertMaterial({ color: 0xe91e63 }),
  };
  const fixedMats = {}; // 同じ色の部品は、1つの材質を使い回す
  const matOf = (p) => {
    if (p.role === 'fixed' && p.color) {
      if (!fixedMats[p.color]) fixedMats[p.color] = new THREE.MeshLambertMaterial({ color: parseInt(p.color.replace('#', ''), 16) });
      return fixedMats[p.color];
    }
    return mats[p.role] || mats.white;
  };
  const joints = { body: parent };
  ['head', 'armL', 'armR', 'legL', 'legR', 'tail'].forEach((k) => {
    const pv = model.pivots[k];
    if (!pv) return; // しっぽの関節は、ネコとイヌだけ
    const g = new THREE.Group();
    g.position.set(pv[0] / 100, pv[1] / 100, pv[2] / 100);
    parent.add(g);
    joints[k] = g;
  });
  const out = { head: joints.head, armL: joints.armL, armR: joints.armR, legL: joints.legL, legR: joints.legR, tail: joints.tail || null, tris: model.tris };
  model.parts.forEach((p, i) => {
    const mesh = new THREE.Mesh(geos[i], matOf(p));
    mesh.name = p.name;
    mesh.castShadow = p.role === 'main' || p.role === 'dark';
    if (p.center) {
      // 目と白目: まばたきで縦に縮めるので、目の中心に置く
      mesh.position.set(p.center[0] / 100, p.center[1] / 100, p.center[2] / 100);
      mesh.userData.baseY = 1;
      out[p.eye] = mesh;
    }
    joints[p.joint].add(mesh);
  });
  return out;
}

// CadKit で作った形の しっぽを ゆらす（しっぽは1つの部品なので、付け根の関節 tj を回す）。
// phase = ゆれの進み具合（PET.bobPhase） / happy = 嬉しいとき（イヌは速く振る）
// onBack = あおむけの度合い（0 = 立っている 〜 1 = あおむけ）。あおむけのときは、しっぽが床に めりこまないように たたむ
function swayPetTail(tj, animal, phase, happy, onBack) {
  const b = onBack || 0;
  if (animal === 'cat') {
    // ネコ: 体の横へ巻いた しっぽを、ゆっくり前後に ゆらす。あおむけのときは、体の横へ回して 床の上に出す
    tj.rotation.y = Math.sin(phase * 0.8) * 0.2 * (1 - b) - 1.0 * b;
    tj.rotation.z = Math.sin(phase * 0.5 + 1) * 0.06 * (1 - b);
  } else {
    // イヌ: 左右に パタパタ。あおむけのときは、背中に そわせて たたむ
    const wag = Math.sin(phase * (happy ? 6 : 1.5)) * (1 - b);
    tj.rotation.z = wag * 0.4;
    tj.rotation.y = wag * 0.24;
    tj.rotation.x = 0.64 * b;
  }
}

function buildPet3D() {
  // セットアップから色と動物種類を読み取り
  let petColor = 0xffb347;
  let petAnimal = 'bear';
  const setup = localStorage.getItem('petmessenger_setup');
  if (setup) {
    const cfg = JSON.parse(setup);
    if (cfg.color) petColor = parseInt(cfg.color.replace('#', ''), 16);
    if (cfg.animal) petAnimal = cfg.animal;
  }
  // CadKit で作った形があるどうぶつは、その形で組み立てる
  const built = buildPetFromModel(petGroup, petAnimal, petColor);
  if (built) {
    petGroup.userData.head = built.head;
    petGroup.userData.armL = built.armL;
    petGroup.userData.armR = built.armR;
    petGroup.userData.legL = built.legL;
    petGroup.userData.legR = built.legR;
    petEyeL = built.eyeL; petEyeR = built.eyeR;
    petWhiteL = built.whiteL; petWhiteR = built.whiteR;
    // しっぽの関節があるどうぶつ（ネコ・イヌ）は、animate が しっぽを ゆらす
    if (built.tail) { petGroup.userData.tailJoint = built.tail; petGroup.userData.tailType = petAnimal; }
    // もちは腕が長いので、休むときの腕の開きを小さめにする
    if (built.armRestZ) {
      POSE_NEUTRAL.aLz = -built.armRestZ;
      POSE_NEUTRAL.aRz = built.armRestZ;
      petPose.aLz = -built.armRestZ;
      petPose.aRz = built.armRestZ;
    }
    petGroup.position.set(0, 0, 0.5);
    return;
  }
  // メインカラーから暗い色と明るい色を自動生成
  const r = (petColor >> 16) & 0xff, g = (petColor >> 8) & 0xff, b = petColor & 0xff;
  const darkColor = ((Math.max(0,r-30))<<16) | ((Math.max(0,g-30))<<8) | Math.max(0,b-30);

  const main = new THREE.MeshLambertMaterial({ color: petColor });
  const dark = new THREE.MeshLambertMaterial({ color: darkColor });
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const blk = new THREE.MeshLambertMaterial({ color: 0x333333 });
  const nose = new THREE.MeshLambertMaterial({ color: 0xe91e63 });
  const earIn = new THREE.MeshLambertMaterial({ color: 0xffe0e6 }); // 耳の内側は白っぽいピンク

  // 体（小さめ。ネコは細身）
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), main);
  body.position.y = 0.35; body.scale.set(1, 0.85, 0.9); body.castShadow = true;
  if (petAnimal === 'cat') body.scale.set(0.85, 0.95, 0.8);
  petGroup.add(body);
  // おなか（白）
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), white);
  belly.position.set(0, 0.33, 0.1); belly.scale.set(0.8, 0.75, 0.5);
  petGroup.add(belly);
  // 頭グループ（首振り・傾げ用）
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.75;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), main);
  head.castShadow = true; headGroup.add(head);
  // マズル（動物種で形を変える）
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), white);
  muzzle.position.set(0, -0.08, 0.22); muzzle.scale.set(1, 0.7, 0.8);
  if (petAnimal === 'cat') {
    muzzle.scale.set(0.8, 0.55, 0.65); // ネコ: 小さめの丸い口元
  } else if (petAnimal === 'dog') {
    muzzle.scale.set(1, 0.75, 1.15); muzzle.position.z = 0.24; // イヌ: 長めのマズル
  }
  headGroup.add(muzzle);
  // 耳（動物種で形を変える）
  if (petAnimal === 'cat') {
    // ネコ: 頭の上の三角耳
    const earL = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4), main);
    earL.position.set(-0.17, 0.33, 0); earL.rotation.z = 0.25; headGroup.add(earL);
    const earR = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4), main);
    earR.position.set(0.17, 0.33, 0); earR.rotation.z = -0.25; headGroup.add(earR);
    const earInL = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 4), earIn);
    earInL.position.set(-0.17, 0.32, 0.03); earInL.rotation.z = 0.25; headGroup.add(earInL);
    const earInR = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 4), earIn);
    earInR.position.set(0.17, 0.32, 0.03); earInR.rotation.z = -0.25; headGroup.add(earInR);
  } else if (petAnimal === 'dog') {
    // イヌ: 横に垂れる耳（濃い色）
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), dark);
    earL.position.set(-0.28, 0.08, -0.02); earL.scale.set(0.55, 1.5, 0.5); headGroup.add(earL);
    const earR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), dark);
    earR.position.set(0.28, 0.08, -0.02); earR.scale.set(0.55, 1.5, 0.5); headGroup.add(earR);
  } else {
    // クマ: 丸耳
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), main);
    earL.position.set(-0.22, 0.25, 0); headGroup.add(earL);
    const earR = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), main);
    earR.position.set(0.22, 0.25, 0); headGroup.add(earR);
    const earInL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), earIn);
    earInL.position.set(-0.22, 0.25, 0.05); headGroup.add(earInL);
    const earInR = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), earIn);
    earInR.position.set(0.22, 0.25, 0.05); headGroup.add(earInR);
  }
  // 白目
  const eyeWhite = new THREE.MeshLambertMaterial({ color: 0xffffff });
  petWhiteL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), eyeWhite);
  petWhiteL.position.set(-0.1, 0.03, 0.27); petWhiteL.scale.set(0.7, 1.1, 0.25);
  headGroup.add(petWhiteL);
  petWhiteR = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), eyeWhite);
  petWhiteR.position.set(0.1, 0.03, 0.27); petWhiteR.scale.set(0.7, 1.1, 0.25);
  headGroup.add(petWhiteR);
  // 黒目
  petEyeL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), blk);
  petEyeL.position.set(-0.1, 0.03, 0.28); petEyeL.scale.set(0.7, 1.1, 0.3);
  headGroup.add(petEyeL);
  petEyeR = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), blk);
  petEyeR.position.set(0.1, 0.03, 0.28); petEyeR.scale.set(0.7, 1.1, 0.3);
  headGroup.add(petEyeR);
  // 鼻（動物種で変える）
  if (petAnimal === 'cat') {
    // ネコ: 小さいピンクの三角鼻＋ひげ
    const noseM = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), nose);
    noseM.position.set(0, -0.04, 0.35); noseM.scale.set(1.3, 0.7, 1); headGroup.add(noseM);
    const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xcccccc });
    for (const side of [-1, 1]) {
      for (let wi = 0; wi < 2; wi++) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 4), whiskerMat);
        w.position.set(side * 0.2, -0.06 - wi * 0.03, 0.28);
        w.rotation.z = Math.PI / 2 + side * (0.15 + wi * 0.12);
        headGroup.add(w);
      }
    }
  } else if (petAnimal === 'dog') {
    // イヌ: 大きめの黒い鼻＋ちょっと出た舌
    const noseM = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), blk);
    noseM.position.set(0, -0.03, 0.4); noseM.scale.set(1.2, 0.9, 1); headGroup.add(noseM);
    const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), nose);
    tongue.position.set(0.03, -0.15, 0.3); tongue.scale.set(0.8, 0.5, 0.9); headGroup.add(tongue);
  } else {
    // クマ: ピンクの丸鼻
    const noseM = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), nose);
    noseM.position.set(0, -0.05, 0.36); noseM.scale.set(1.2, 0.8, 1); headGroup.add(noseM);
  }
  petGroup.add(headGroup);
  petGroup.userData.head = headGroup;
  // しっぽ（ネコ: 3節でしなやかに揺れる / イヌ: パタパタ振る / クマ: なし）
  if (petAnimal === 'cat') {
    // 3節を連結して、animate()で位相をずらして揺らすと波打つ
    const tailBase = new THREE.Group();
    tailBase.position.set(0, 0.32, -0.18);
    tailBase.rotation.x = -1.0; // 上向きに立てる
    petGroup.add(tailBase);
    const tailSegs = [];
    let cur = tailBase;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      if (i > 0) seg.position.y = 0.15;
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032 - i * 0.007, 0.026 - i * 0.007, 0.16, 8), main);
      mesh.position.y = 0.08;
      seg.add(mesh);
      cur.add(seg);
      tailSegs.push(seg);
      cur = seg;
    }
    petGroup.userData.tailSegs = tailSegs;
    petGroup.userData.tailType = 'cat';
  } else if (petAnimal === 'dog') {
    const tailG = new THREE.Group();
    tailG.position.set(0, 0.42, -0.24);
    tailG.rotation.x = -1.1;
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.3, 8), main);
    tail.position.y = 0.12;
    tailG.add(tail);
    petGroup.add(tailG);
    petGroup.userData.tail = tailG;
    petGroup.userData.tailType = 'dog';
  }
  // 手（縦長楕円＝ソーセージ型、Groupでピボット化）
  const armLGroup = new THREE.Group();
  armLGroup.position.set(-0.22, 0.4, 0.05);
  const armLMesh = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), main);
  armLMesh.scale.set(0.9, 1.8, 0.9);
  armLMesh.position.y = -0.09;
  armLGroup.add(armLMesh);
  const armLTip = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), white);
  armLTip.position.y = -0.22;
  armLGroup.add(armLTip);
  armLGroup.rotation.z = -0.35;
  petGroup.add(armLGroup);
  const armRGroup = new THREE.Group();
  armRGroup.position.set(0.22, 0.4, 0.05);
  const armRMesh = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), main);
  armRMesh.scale.set(0.9, 1.8, 0.9);
  armRMesh.position.y = -0.09;
  armRGroup.add(armRMesh);
  const armRTip = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), white);
  armRTip.position.y = -0.22;
  armRGroup.add(armRTip);
  armRGroup.rotation.z = 0.35;
  petGroup.add(armRGroup);
  // 足（縦長楕円、少し太め）
  const legLGroup = new THREE.Group();
  legLGroup.position.set(-0.1, 0.15, 0.05);
  const legLMesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), main);
  legLMesh.scale.set(1, 1.5, 1);
  legLMesh.position.y = -0.06;
  legLGroup.add(legLMesh);
  const legLTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), white);
  legLTip.position.y = -0.17;
  legLTip.scale.set(1.4, 0.7, 1.2);
  legLGroup.add(legLTip);
  petGroup.add(legLGroup);
  const legRGroup = new THREE.Group();
  legRGroup.position.set(0.1, 0.15, 0.05);
  const legRMesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), main);
  legRMesh.scale.set(1, 1.5, 1);
  legRMesh.position.y = -0.06;
  legRGroup.add(legRMesh);
  const legRTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), white);
  legRTip.position.y = -0.17;
  legRTip.scale.set(1.4, 0.7, 1.2);
  legRGroup.add(legRTip);
  petGroup.add(legRGroup);

  // 手足グループを保存（歩行アニメーション用）
  petGroup.userData.armL = armLGroup;
  petGroup.userData.armR = armRGroup;
  petGroup.userData.legL = legLGroup;
  petGroup.userData.legR = legRGroup;

  petGroup.position.set(0, 0, 0.5);
}


// アニメーションループ
let fpsEl = null;            // 描く速さの表示（?fps=1 のときだけ）
let fpsFrames = 0;
let fpsT0 = 0;
let petWasMoving = false;    // 前のコマで歩いていたか（「着いた瞬間」を知るため）
let petStepSide = false;     // 足音用: 脚の振りが今どちら側か
let petPrevState = 'idle';   // 音用: 前のコマのしぐさ

// ===== ペットの動きの土台 =====
// 姿勢は、しぐさごとに「めあての姿勢」を決めて、今の姿勢をそこへ少しずつ近づける（切り替えがパッと変わらないように）。
// 歩く・はねる・手をふるなどの細かいゆれは、その上に足す。ジャンプやゴロンなど一時的な動きは petAdd に足す。
const POSE_NEUTRAL = { y: 0, rx: 0, rz: 0, aLx: 0, aLz: -0.35, aRx: 0, aRz: 0.35, lLx: 0, lLz: 0, lRx: 0, lRz: 0, hx: 0, hz: 0 };
const petPose = Object.assign({}, POSE_NEUTRAL); // 今の姿勢（ゆれを足す前の値）
const petAdd = { y: 0, rx: 0, rz: 0 };           // 一時的な動きが足す分（高さ・前後の傾き・左右の傾き）
let petArmHold = null;       // 右うでを上げたままにする角度（ボールを持ち上げている間）
let petCarry = '';           // 両手で手紙を持っている: pack = 封筒に入れている / walk = 持って歩いている / '' = 持っていない
let petSpeed = 0;            // 今の歩く速さ（1秒に進む長さ）
let petWalkAmt = 0;          // 歩いている度合い（0=止まっている 〜 1=ふつうに歩いている）。手足の振りの大きさに使う
let petHopAmt = 0;           // 跳ねている度合い（0〜1）。跳ねる高さの大きさに使う
let petStepPhase = 0;        // 歩みの進み具合（進んだ長さで進める。だから速さと歩幅が合う）
let petYawTarget = null;     // 向きたい方向
let petBedSleep = false;     // ベッドで眠っている（ベッドへ入る途中・出る途中も含む）
let petBedT = 0;             // 0 = ベッドの横に立っている 〜 1 = ベッドの中で横になっている
let petBedLift = 0;          // ベッドの上へ持ち上げている高さ
let petKotatsuLie = false;   // こたつに足を入れて寝転がっている（入る途中・出る途中も含む）
let petKotatsuT = 0;         // 0 = こたつ布団のふちに立っている 〜 1 = 足を入れて寝転がっている
let petReadPose = 'prone';   // 本を読む姿勢: prone = うつ伏せ / supine = あおむけ
let petReadAmt = 0;          // 本を読んでいる度合い（0〜1）。足の動きの大きさに使う
let petTailHide = 0;         // しっぽを しまっている度合い（0 = 出している 〜 1 = おふろで おゆの中に しまっている）
let petScriptedUntil = 0;    // この時刻までは、ドアの出入りなど別の処理がペットを運んでいる（自分では歩かない）
let petLastX = null;
let petLastZ = 0;
let animLastTs = null;
const WALK_SPEED = 1.8;      // ふつうに歩く速さ（1秒に進む長さ。ペットの背の高さが約1）
const ERRAND_SPEED = 2.4;    // メールを届けにドアへ向かうときの速さ（小走り）
const RUN_SPEED = 3.0;       // ボールを追いかけるときの速さ
const STRIDE = 0.9;          // 左右1歩ずつ（2歩）で進む長さ
const BOB_SPEED = 6;         // ゆれの速さ（毎秒60コマの画面での、これまでの速さと同じ）

function angDiff(a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); } // 角度の差を、近い側で測る
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function petMarkScripted(sec) { petScriptedUntil = performance.now() + sec * 1000; }

function animate(ts) {
  requestAnimationFrame(animate);
  // 前のコマからの経過秒（画面のコマ数がちがう端末でも、同じ速さで動くように、時間で計算する）
  const nowTs = typeof ts === 'number' ? ts : performance.now();
  const dt = animLastTs == null ? 1 / 60 : Math.min(0.05, Math.max(0.001, (nowTs - animLastTs) / 1000));
  animLastTs = nowTs;

  // ペットの移動（3D空間内）
  if (petGroup && typeof PET !== 'undefined') {
    const u = petGroup.userData;
    PET.bobPhase += BOB_SPEED * dt;
    updateSnack(dt); // ちゃぶ台の上に おやつが出ていたら、席へ向かう・食べる
    // 行き先が家具の中なら、家具の手前に直す（ちゃぶ台・こたつ・ベッドの中へは、歩いて入らない）
    if (ROOM_L && (ROOM_L.table || ROOM_L.bed || ROOM_L.fish) && petBedT === 0 && petKotatsuT === 0 && petLookT === 0) {
      const tp = { x: (PET.targetX - 0.5) * 5, z: (PET.targetY - 0.5) * 5 };
      const c1 = avoidTable(tp, ROOM_L.table ? ROOM_L.table.keep : 0);
      const c2 = avoidBed(tp, 0);
      const c3 = avoidFish(tp, ROOM_L.fish ? ROOM_L.fish.keep : 0);
      if (c1 || c2 || c3) { PET.targetX = tp.x / 5 + 0.5; PET.targetY = tp.z / 5 + 0.5; }
    }
    // PET.x/y (0-1) → 3D座標 (-2.5 ~ 2.5)
    const tx = (PET.targetX - 0.5) * 5;
    const tz = (PET.targetY - 0.5) * 5;
    const dx = tx - petGroup.position.x;
    const dz = tz - petGroup.position.z;
    const dist = Math.hypot(dx, dz);

    // 前のコマのあとで、ほかの処理（ドアの出入りなど）に運ばれた長さ
    if (petLastX === null) { petLastX = petGroup.position.x; petLastZ = petGroup.position.z; }
    const mvx = petGroup.position.x - petLastX;
    const mvz = petGroup.position.z - petLastZ;
    let moved = Math.hypot(mvx, mvz);
    if (moved > 0.4) moved = 0; // 瞬間移動（おふろ・ドアの外へ置き直す）は、歩いた分に数えない
    const scripted = performance.now() < petScriptedUntil;

    // ポーズ中は移動しない（眠っている間・おふろの間も、その場にいる）
    const posing = PET.state === 'lyingOnRug' || PET.state === 'sitting' || PET.state === 'hopping' || PET.state === 'stretch'
      || PET.state === 'reading' || PET.state === 'watering' || PET.state === 'fish' || PET.state === 'sleep' || PET.state === 'bath'
      || (PET.state === 'eat' && petEatSeat);
    const moving = !posing && !scripted && dist > 0.05;
    const petting = typeof pettingMode !== 'undefined' && pettingMode;
    const ballWatch = playMode && throwBall && !playBallFlying;

    let ownStep = 0; // このコマで、自分で歩いた長さ
    if (moving) {
      // 進む向きへ向き直り、向きが合ってから歩き出す（背中を向けたまま滑らないように）
      const dir = Math.atan2(dx, dz);
      petYawTarget = dir;
      const facing = clamp01((Math.cos(angDiff(dir, petGroup.rotation.y)) - 0.3) / 0.6);
      // 寝ている・座っている姿勢から歩くときは、起き上がってから歩き出す
      const upright = clamp01(1 - (Math.abs(petPose.rx) + Math.abs(petPose.rz) + Math.abs(petPose.lLx) * 0.5) / 0.5);
      // 近づいたら ゆるめて、ぴたっと止まる。速さは少しずつ上がり、少しずつ下がる
      const vMax = (PET.state === 'play' || playChaseInterval) ? RUN_SPEED : (PET.delivering ? ERRAND_SPEED : WALK_SPEED);
      const vWant = Math.min(vMax, dist * 3.2 + 0.2) * facing * upright;
      petSpeed += Math.max(-9 * dt, Math.min(6 * dt, vWant - petSpeed));
      ownStep = Math.min(dist, petSpeed * dt);
      petGroup.position.x += (dx / dist) * ownStep;
      petGroup.position.z += (dz / dist) * ownStep;
    } else {
      petSpeed = 0;
      // ドアの出入りで運ばれている間は、運ばれていく向きを向く
      if (scripted && moved > 0.002) petYawTarget = Math.atan2(mvx, mvz);
    }

    // ── ベッドで眠る: 「ベッドの横に立つ」⇄「ベッドの中で あおむけ」を、小さく跳んで移る ──
    if (ROOM_L && ROOM_L.bed) {
      const B = ROOM_L.bed;
      const inBed = petBedSleep && PET.state === 'sleep';
      if (petBedSleep && !inBed && ((PET.state !== 'idle' && PET.state !== 'wander') || PET.delivering)) {
        // 眠っている間に、ほかの動き（おふろ・配達など）が始まった。場所はその動きにまかせて、ここで切り上げる
        petBedSleep = false;
        petBedT = 0;
      }
      if (inBed) petBedT = Math.min(1, petBedT + dt / 0.7);
      else if (petBedT > 0) petBedT = Math.max(0, petBedT - dt / 0.6);
      if (petBedT > 0) {
        const e = petBedT * petBedT * (3 - 2 * petBedT);
        petGroup.position.x = B.side.x + (B.lie.x - B.side.x) * e;
        petGroup.position.z = B.side.z + (B.lie.z - B.side.z) * e;
        petBedLift = B.lie.y * e + Math.sin(Math.PI * petBedT) * 0.3;
        petMarkScripted(0.1); // 出入りの間は、自分では歩かない
      } else {
        petBedLift = 0;
        if (!inBed) petBedSleep = false;
      }
      updateBedBlanket();
    }
    // ── こたつで寝転がる: 「こたつ布団のふちに立つ」⇄「足を入れて あおむけ」を、すべるように移る ──
    if (ROOM_L && ROOM_L.kLie) {
      const K = ROOM_L.kLie;
      const inK = petKotatsuLie && PET.state === 'lyingOnRug';
      if (petKotatsuLie && !inK && ((PET.state !== 'idle' && PET.state !== 'wander') || PET.delivering)) {
        // 寝転がっている間に、ほかの動き（おふろ・配達など）が始まった。場所はその動きにまかせて、ここで切り上げる
        petKotatsuLie = false;
        petKotatsuT = 0;
      }
      if (inK) petKotatsuT = Math.min(1, petKotatsuT + dt / 0.8);
      else if (petKotatsuT > 0) petKotatsuT = Math.max(0, petKotatsuT - dt / 0.6);
      if (petKotatsuT > 0) {
        const e = petKotatsuT * petKotatsuT * (3 - 2 * petKotatsuT);
        petGroup.position.x = K.ex + (K.fx - K.ex) * e;
        petGroup.position.z = K.ez + (K.fz - K.ez) * e;
        petMarkScripted(0.1); // 出入りの間は、自分では歩かない
      } else if (!inK) {
        petKotatsuLie = false;
      }
      updateKotatsuCover();
    }
    // ── 窓の外をながめる: ベッドに上がって、窓から外を見る（window_look.js）──
    updateWindowLook(dt);
    // 家具の中に入ってしまったら、外へ出す（ちゃぶ台は、まわりを回りこむ）
    if (ROOM_L && petBedT === 0 && petKotatsuT === 0 && petLookT === 0 && PET.state !== 'bath' && petGroup.visible) {
      const pp = petGroup.position;
      const t = ROOM_L.table;
      // 丸い家具（ちゃぶ台・金魚ばちの台）は、ふちに沿って すべる。まっすぐ家具へ向かっていると、押し戻されるだけで進めないので、
      // 進めなかった分だけ、行き先に近い側へ回りこむ（1コマに進む長さは、歩く速さのままにする）
      const slideRound = (c, keep, avoid) => {
        const ox = pp.x - c.x, oz = pp.z - c.z;
        if (avoid(pp, keep) && ownStep > 0) {
          const got = Math.hypot(pp.x - petLastX, pp.z - petLastZ);
          if (got < ownStep) {
            const d = Math.hypot(ox, oz) || 1;
            let sx = -oz / d, sz = ox / d;
            if (sx * (tx - pp.x) + sz * (tz - pp.z) < 0) { sx = -sx; sz = -sz; }
            pp.x += sx * (ownStep - got);
            pp.z += sz * (ownStep - got);
            avoid(pp, keep);
          }
        }
      };
      if (t) slideRound(t, t.keep - 0.02, avoidTable);
      if (ROOM_L.fish) slideRound(ROOM_L.fish, ROOM_L.fish.keep - 0.02, avoidFish);
      avoidBed(pp, ownStep);
    }
    petLastX = petGroup.position.x;
    petLastZ = petGroup.position.z;
    // 画面の外の計算に使う位置（0〜1）を、いまの場所に合わせる
    PET.x = petGroup.position.x / 5 + 0.5;
    PET.y = petGroup.position.z / 5 + 0.5;

    // 向き直りは、近い側へ回る（以前は角度の差を近い側で測っておらず、大回りすることがあった）。
    // ボールを見ている間は、頭の動きの所で体も回すので、ここでは回さない
    if (petYawTarget !== null && PET.state !== 'bath' && !(ballWatch && !moving)) {
      const turn = angDiff(petYawTarget, petGroup.rotation.y) * (1 - Math.exp(-dt * 12));
      petGroup.rotation.y += Math.max(-8 * dt, Math.min(8 * dt, turn));
    }

    // 歩みは、進んだ長さで進める（速く歩けば足も速く動き、止まれば足も止まる）
    const walked = moved + ownStep;
    petStepPhase += (walked / STRIDE) * Math.PI * 2;
    petWalkAmt += (clamp01(walked / dt / 1.2) - petWalkAmt) * (1 - Math.exp(-dt * 10));
    const stepSin = Math.sin(petStepPhase);
    // 足音: 左右の足が入れ替わるたびに1歩（部屋にいて見えていて、実際に進んでいるときだけ）
    if ((stepSin >= 0) !== petStepSide) {
      petStepSide = stepSin >= 0;
      if (petGroup.visible && petWalkAmt > 0.15 && typeof SFX !== 'undefined') SFX.play('step');
    }

    if (!moving) {
      if (!posing && !petting) {
        // ラグに「着いたとき」に1回だけ、座る or 寝る。
        // 以前は立ち止まっている間ずっと判定していたので、しぐさが終わるたびにすぐ座り直し、
        // ラグの上から動けなくなっていた（窓を見る・のび・本・水やりなどが出なかった）
        if (petWasMoving && (PET.state === 'idle' || PET.state === 'wander') && !snackQueue) { // （おやつを食べに行く途中は、寄り道しない）
          // ちゃぶ台をのせたカーペットは広く、歩く先のほとんどがカーペットの上になる。
          // 着くたびに座ると座ってばかりになるので、そのときは半分より少なめにする
          const onRug = petOnRug() && (!ROOM_L.table || Math.random() < 0.45);
          if (onRug && !playMode && !bathGroup && !petProp && Math.abs(dx) < 0.1 && Math.abs(dz) < 0.1) {
            PET.targetX = PET.x;
            PET.targetY = PET.y;
            if (Math.random() < 0.5) {
              PET.state = 'sitting';
              PET.stateTimer = GESTURE_SEC.sitting;
              PET.reaction = '😊';
              PET.reactionTimer = 1.5;
            } else if (!startKotatsuLie()) {
              // （冬は、上の startKotatsuLie が、こたつまで歩かせて 足を入れて寝転がらせる）
              PET.state = 'lyingOnRug';
              PET.stateTimer = GESTURE_SEC.lyingOnRug;
              PET.reaction = '😴';
              PET.reactionTimer = 1.7;
              if (typeof noteEvent === 'function') noteEvent('rug');
            }
            // ちゃぶ台があるときは、ちゃぶ台に向かって座る・ちゃぶ台に沿って寝転がる
            if (PET.state === 'sitting' || PET.state === 'lyingOnRug') petFaceOnRug(PET.state);
          }
        }
      }
    }

    petWasMoving = moving;

    // しぐさが切り替わった瞬間の音（どこから切り替わっても、ここ1か所で鳴らす）
    if (PET.state !== petPrevState) {
      if (typeof SFX !== 'undefined') {
        if (PET.state === 'sitting') SFX.play('sit');
        else if (PET.state === 'lyingOnRug') SFX.play('lie');
        else if (PET.state === 'sleep') SFX.play('sleep');
      }
      petPrevState = PET.state;
    }

    // ── しぐさごとの「めあての姿勢」(T) と、その上に足すゆれ (O) ──
    const T = Object.assign({}, POSE_NEUTRAL);
    const O = { y: 0, rz: 0, aLx: 0, aLz: 0, aRx: 0, aRz: 0, lLx: 0, lRx: 0, hx: 0 };
    const bp = PET.bobPhase;
    const st = PET.state;
    const onBedLook = st === 'lookWindow' && petLookT > 0.4; // ベッドの上から、窓の外をながめている（window_look.js）
    const atWindow = st === 'lookWindow' && !windowLook && petGroup.position.z < -1.0;
    if (st === 'sleep' && petBedSleep) {
      // ベッドで眠る: あおむけで、頭をまくらの方（画面の左）へ。体には かけ布団がかかる
      T.rx = -1.57; T.rz = 1.57; T.aLz = -0.15; T.aRz = 0.15;
      O.hx = Math.sin(bp * 0.35) * 0.04;
    } else if (st === 'eat' && petEatSeat) {
      // ちゃぶ台（こたつ）で おやつを食べる: 座って、両手を ちゃぶ台の ふちへ出し、おやつの方へ頭を下げて もぐもぐ
      T.y = -0.05; T.lLx = -1.57; T.lRx = -1.57; T.lLz = -0.25; T.lRz = 0.25;
      T.aLx = -1.0; T.aRx = -1.0; T.aLz = -0.12; T.aRz = 0.12;
      if (snackEatT >= 0) { T.hx = 0.34; O.hx = Math.sin(bp * 2.6) * 0.09; }
    } else if (st === 'sitting' || st === 'sleep') {
      // 座る: 足を前に伸ばす
      T.y = -0.05; T.lLx = -1.57; T.lRx = -1.57; T.lLz = -0.25; T.lRz = 0.25;
      if (st === 'sleep') {
        // 眠る: すわったまま頭を前にたらして、ゆっくり こっくりこっくりする（目は、まばたきの所で閉じる）
        T.aLx = -0.25; T.aRx = -0.25; T.aLz = -0.2; T.aRz = 0.2;
        T.hx = 0.38; T.hz = 0.12;
        O.hx = Math.sin(bp * 0.35) * 0.1;
      }
    } else if (st === 'lyingOnRug' && petKotatsuLie) {
      // こたつで寝転がる: 足をこたつに入れて あおむけ。両うでを頭の横へ上げて、顔だけ布団から出す
      T.y = 0.02; T.rx = -1.25; T.hx = -0.2;
      T.lLx = 0.3; T.lRx = 0.3;
      T.aLx = -2.7; T.aRx = -2.7; T.aLz = -0.45; T.aRz = 0.45;
      O.hx = Math.sin(bp * 0.3) * 0.04;
    } else if (st === 'lyingOnRug') {
      // ゴロン（横向きに寝転がる）
      T.y = -0.05; T.rz = 1.2;
    } else if (st === 'reading' && petReadPose === 'supine') {
      // あおむけで本を読む: 両うでで本を顔の上に持ち、片足をもう片方の上に組んで、足先をぷらぷらさせる
      T.y = 0.20; T.rx = -1.45; T.hx = 0.25;
      T.aLx = -1.75; T.aRx = -1.75; T.aLz = 0.18; T.aRz = -0.18;
      T.lLx = -0.3; T.lRx = -1.05; T.lRz = -0.5;
      O.hx = Math.sin(bp * 0.3) * 0.04;
    } else if (st === 'reading') {
      // うつ伏せで本を読む: おなかを床につけ、両手で ほおづえをついて、目の前の床の本を見る。足は交互に ぱたぱた
      // （以前は体が床に沈み、本が肩の横にあって、本を見ていなかった）
      T.y = 0.10; T.rx = 1.2; T.hx = -0.4;
      T.aLx = -2.4; T.aRx = -2.4; T.aLz = 0.25; T.aRz = -0.25;
      T.lLx = 0.75; T.lRx = 0.75;
      O.hx = Math.sin(bp * 0.3) * 0.05;
    } else if (st === 'watering') {
      // ジョウロで水やり（腕を前に出して傾けて注ぐ）
      T.aRx = -0.9;
      if (petProp) {
        petProp.rotation.x = -0.5 + Math.sin(bp * 1.2) * 0.12;
        if (petProp.userData.drops) {
          petProp.userData.drops.forEach((d, i) => {
            const tt = (bp * 0.35 + i * 0.33) % 1;
            d.position.set(0, 0.02 - tt * 0.4, 0.19 + tt * 0.12);
          });
        }
      }
    } else if (st === 'fish') {
      // 金魚ばちを のぞく: 少し前へ かがんで、頭を下げる。ゆっくり首を動かして、金魚を目で追う
      T.rx = 0.10; T.hx = 0.30; T.aLx = -0.3; T.aRx = -0.3;
      O.hx = Math.sin(bp * 0.4) * 0.05;
      if (fishFeedT >= 0 && fishFeedT > 0.35 && fishFeedT < FISH_TOSS + 1.3) {
        // えさをやる: 右うでを上げて、つぶを 1つずつ ぽいっと投げる
        T.aRx = -1.9; T.aRz = -0.12;
        if (fishFeedT > FISH_TOSS - 0.1) O.aRx = Math.sin((fishFeedT - FISH_TOSS) / 0.28 * Math.PI * 2) * 0.2;
      }
    } else if (st === 'stretch') {
      // のび（バンザイ）
      T.aLx = -1.8; T.aRx = -1.8; T.aLz = -0.3; T.aRz = 0.3;
      O.aLx = Math.sin(bp * 2) * 0.1; O.aRx = -Math.sin(bp * 2) * 0.1;
    } else if (st === 'hopping') {
      // ぴょんぴょん跳ねる＋腕を広げる（跳ねる高さは、下の petHopAmt の所で足す）
      T.aLz = -1.3; T.aRz = 1.3; T.aLx = -0.2; T.aRx = -0.2;
    } else if (onBedLook) {
      // ベッドの上でつま先立ちして、窓のふちに両手をかけて外をのぞく
      T.y = 0.07; T.aLx = -1.7; T.aRx = -1.7; T.aLz = -0.1; T.aRz = 0.1; T.hx = -0.12;
      O.hx = Math.sin(bp * 0.13) * 0.08;
    } else if (atWindow) {
      // 窓の近くに着いたら背伸びして外を見る（つま先立ち＋両手を上げて見上げる）
      if (!PET.windowArrived) {
        // 窓に着いた瞬間から、外を見ている時間を数えはじめる
        PET.windowArrived = true;
        PET.stateTimer = GESTURE_SEC.lookWindow;
        // 外の天気を、頭の上の絵文字で出して、メモの材料にも残す
        const seen = (typeof WINDOW_VIEW !== 'undefined') ? WINDOW_VIEW.info() : null;
        if (seen) { PET.reaction = WINDOW_VIEW.emoji(); PET.reactionTimer = 2; }
        if (typeof noteEvent === 'function') noteEvent('window', seen ? { sky: seen.sky, part: seen.part } : null);
      }
      T.y = 0.09; T.aLx = -1.2; T.aRx = -1.2; T.aLz = -0.25; T.aRz = 0.25; T.hx = -0.35;
      O.y = Math.abs(Math.sin(bp * 0.8)) * 0.04;
      O.aRx = Math.sin(bp * 1.5) * 0.08;
    } else if (petting && !moving) {
      // なでなでモード中はバンザイ＋ジタバタ
      const slow = Math.sin(bp * 2) * 0.15;
      T.aLx = -1.5; T.aRx = -1.5; T.aLz = -0.4; T.aRz = 0.4;
      O.aLx = slow; O.aRx = -slow;
      O.aLz = Math.sin(bp * 1.5) * 0.1; O.aRz = -Math.sin(bp * 1.5) * 0.1;
      O.lLx = Math.sin(bp * 2.5) * 0.15; O.lRx = -Math.sin(bp * 2.5) * 0.15;
    }
    // 本を読んでいる間の足の動き（うつ伏せ: 交互に ぱたぱた / あおむけ: 組んだ足の先を ぷらぷら）。
    // 読みはじめと読み終わりで、少しずつ大きく・小さくする（途中から急に動いたり、急に止まったりしないように）
    petReadAmt += ((st === 'reading' ? 1 : 0) - petReadAmt) * (1 - Math.exp(-dt * 6));
    if (petReadAmt > 0.01) {
      if (petReadPose === 'supine') {
        O.lRx += Math.sin(bp * 0.8) * 0.14 * petReadAmt;
      } else {
        O.lLx += Math.sin(bp * 0.9) * 0.45 * petReadAmt;
        O.lRx -= Math.sin(bp * 0.9) * 0.45 * petReadAmt;
      }
    }
    // ボールを持ち上げている間は、右うでを上げたままにする
    if (petArmHold) { T.aRx = petArmHold.x; T.aRz = petArmHold.z; }
    // 手紙を両手で持つ。封筒に入れている間は、手もとを見る
    if (petCarry) {
      T.aLx = -1.25; T.aRx = -1.25; T.aLz = 0.12; T.aRz = -0.12;
      if (petCarry === 'pack') T.hx = 0.22;
    }
    // 跳ねる高さは、はじめと終わりで少しずつ大きく・小さくする（途中から急に浮いたり、急に落ちたりしないように）
    petHopAmt += ((st === 'hopping' ? 1 : 0) - petHopAmt) * (1 - Math.exp(-dt * 10));
    if (petHopAmt > 0.01) O.y += Math.abs(Math.sin(bp * 1.5)) * 0.25 * petHopAmt;

    // 歩いている間のゆれ: 手足を振り、1歩ごとに体が少しはずんで、左右にゆれる
    const w = petWalkAmt;
    if (w > 0.01) {
      if (!petCarry) { O.aLx += stepSin * 0.45 * w; O.aRx -= stepSin * 0.45 * w; } // 手紙を持っている間は、うでを振らない
      O.lLx -= stepSin * 0.5 * w;  O.lRx += stepSin * 0.5 * w;
      O.y += Math.abs(stepSin) * 0.04 * w;
      O.rz += stepSin * 0.045 * w;
    }
    // 立っているときの上下のゆれ（歩いている間は、1歩ごとのはずみに置きかわる）
    if (!posing && !atWindow) O.y += Math.sin(bp) * 0.03 * (1 - w);

    if (st === 'bath') {
      // おふろの間は、おふろの動きにまかせる。終わったときに続きから動けるよう、今の姿勢を写しておく
      petPose.y = petGroup.position.y; petPose.rx = petGroup.rotation.x; petPose.rz = petGroup.rotation.z;
      if (u.armL) {
        petPose.aLx = u.armL.rotation.x; petPose.aLz = u.armL.rotation.z;
        petPose.aRx = u.armR.rotation.x; petPose.aRz = u.armR.rotation.z;
        petPose.lLx = u.legL.rotation.x; petPose.lLz = u.legL.rotation.z;
        petPose.lRx = u.legR.rotation.x; petPose.lRz = u.legR.rotation.z;
      }
    } else {
      // 今の姿勢を、めあての姿勢へ少しずつ近づける（体はゆっくりめ、手足は少し速め）
      const kB = 1 - Math.exp(-dt * 5.5);
      const kL = 1 - Math.exp(-dt * 9);
      petPose.y += (T.y - petPose.y) * kB;
      petPose.rx += (T.rx - petPose.rx) * kB;
      petPose.rz += (T.rz - petPose.rz) * kB;
      petPose.aLx += (T.aLx - petPose.aLx) * kL; petPose.aLz += (T.aLz - petPose.aLz) * kL;
      petPose.aRx += (T.aRx - petPose.aRx) * kL; petPose.aRz += (T.aRz - petPose.aRz) * kL;
      petPose.lLx += (T.lLx - petPose.lLx) * kL; petPose.lLz += (T.lLz - petPose.lLz) * kL;
      petPose.lRx += (T.lRx - petPose.lRx) * kL; petPose.lRz += (T.lRz - petPose.lRz) * kL;
      // 体に書く: 今の姿勢 ＋ ゆれ ＋ 一時的な動き（ジャンプ・ゴロンなど）
      petGroup.position.y = petPose.y + O.y + petAdd.y + petBedLift;
      petGroup.rotation.x = petPose.rx + petAdd.rx;
      petGroup.rotation.z = petPose.rz + O.rz + petAdd.rz;
      if (u.armL) {
        u.armL.rotation.x = petPose.aLx + O.aLx; u.armL.rotation.z = petPose.aLz + O.aLz;
        u.armR.rotation.x = petPose.aRx + O.aRx; u.armR.rotation.z = petPose.aRz + O.aRz;
        u.legL.rotation.x = petPose.lLx + O.lLx; u.legL.rotation.z = petPose.lLz;
        u.legR.rotation.x = petPose.lRx + O.lRx; u.legR.rotation.z = petPose.lRz;
      }
    }

    // 頭の動き（首振り・傾げ・ボール追従）。どの動きも、めあての角度へ少しずつ近づける
    // （以前は、こちらを見る動きの終わりで、首がパッと別の角度に変わっていた）
    if (u.head) {
      const h = u.head;
      let hx = T.hx + O.hx;
      let hy = 0;
      let hz = T.hz;
      let kH = 1 - Math.exp(-dt * 7);
      if (ballWatch) {
        // ボールを目で追う: 体をボール方向に向け、首で微調整
        const bx = throwBall.position.x - petGroup.position.x;
        const bz = throwBall.position.z - petGroup.position.z;
        const by = throwBall.position.y - 0.75;
        const lookAngle = Math.atan2(bx, bz);
        // 体をボール方向にゆっくり回す
        if (!moving) {
          petGroup.rotation.y += angDiff(lookAngle, petGroup.rotation.y) * (1 - Math.exp(-dt * 3.7));
          petYawTarget = petGroup.rotation.y;
        }
        // 首は残りの差分（±30度以内）
        hy = Math.max(-0.52, Math.min(0.52, angDiff(lookAngle, petGroup.rotation.y)));
        // 上下
        hx = -Math.atan2(by, Math.sqrt(bx * bx + bz * bz));
        hz = 0;
        kH = 1 - Math.exp(-dt * 10);
      } else if (st === 'eat' && petEatSeat && snackMesh) {
        // 食べている間は、おやつの方へ顔を向ける
        hy = Math.max(-0.6, Math.min(0.6, angDiff(Math.atan2(snackMesh.position.x - petGroup.position.x, snackMesh.position.z - petGroup.position.z), petGroup.rotation.y)));
      } else if (onBedLook) {
        // 雲や、外を通るペットを さがすように、ゆっくり左右を見る
        hy = Math.sin(bp * 0.1) * 0.35;
        hz = Math.sin(bp * 0.16) * 0.09;
        kH = 1 - Math.exp(-dt * 3);
      } else if (st === 'idle' || st === 'sitting') {
        // ゆっくり横を見る＋たまに首を傾げる
        hy = Math.sin(bp * 0.4) * 0.25;
        hz = Math.sin(bp * 0.25) * 0.1;
        // 約14秒周期の最初の2.5秒は、こちら（カメラ＝画面のむこうの飼い主）を見る
        if ((Date.now() % 14000) < 2500) {
          const diff = angDiff(Math.atan2(camera.position.x - petGroup.position.x, camera.position.z - petGroup.position.z), petGroup.rotation.y);
          // 首の可動域を超えるとき（背中を向けている時）は無理に見ない
          if (Math.abs(diff) < 1.1) {
            hy = diff;
            hz = 0.14; // ちょっと首をかしげて見つめる
          }
        }
      }
      h.rotation.x += (hx - h.rotation.x) * kH;
      h.rotation.y += (hy - h.rotation.y) * kH;
      h.rotation.z += (hz - h.rotation.z) * kH;
    }

    // しっぽのアニメーション
    if (petGroup.userData.tailJoint) {
      // CadKit で作った形。イヌは、嬉しいとき（リアクション中・おやつ中）は速く振る。
      // 体が後ろへ たおれているほど（こたつ・ベッド・あおむけで本・なでたときのゴロン）、しっぽを たたむ（床に めりこまないように）
      const tj = petGroup.userData.tailJoint;
      swayPetTail(tj, petGroup.userData.tailType, PET.bobPhase, !!PET.reaction || PET.state === 'eat', clamp01((-petGroup.rotation.x - 0.4) / 0.6));
      // おふろの間は、しっぽを おゆの中に しまう（ネコの長い しっぽが、浴槽の かべを つきぬけて見えるため）。
      // 入るときに少しずつ縮めて、出るときに少しずつ戻す
      petTailHide += ((bathSoak ? 1 : 0) - petTailHide) * (1 - Math.exp(-dt * 8));
      tj.visible = petTailHide < 0.98;
      tj.scale.setScalar(Math.max(0.02, 1 - petTailHide));
    } else if (petGroup.userData.tailType === 'cat' && petGroup.userData.tailSegs) {
      // ネコ: 3節を位相をずらして揺らす→しなやかな波打ち
      petGroup.userData.tailSegs.forEach((seg, i) => {
        seg.rotation.z = Math.sin(PET.bobPhase * 0.8 - i * 0.7) * 0.28;
        seg.rotation.x = Math.sin(PET.bobPhase * 0.5 - i * 0.5) * 0.1;
      });
    } else if (petGroup.userData.tailType === 'dog' && petGroup.userData.tail) {
      // イヌ: パタパタ。嬉しいとき（リアクション中・おやつ中）は速く振る
      const wagSpeed = (PET.reaction || PET.state === 'eat') ? 6 : 1.5;
      petGroup.userData.tail.rotation.z = Math.sin(PET.bobPhase * wagSpeed) * 0.4;
    }
  }

  updateCamera(dt);
  renderer.render(scene, camera);

  // 気持ちの絵文字を、頭の上に出す（描いた直後なので、頭の位置が最新になっている）
  updateReactionBubble();
  updateVisitorBubble();
  updateMemoBtn(); // 机の上のメモの印（pet_memo.js）
  updatePetTalk(dt);
  updateFishBowl(dt);

  // アドレスに ?fps=1 を付けて開いたときだけ、描く速さを左下に出す（スマホの実機で重さを確かめる用）
  if (fpsEl) {
    fpsFrames++;
    if (nowTs - fpsT0 >= 1000) {
      fpsEl.textContent = '毎秒 ' + Math.round(fpsFrames * 1000 / (nowTs - fpsT0)) + ' コマ / 三角形 ' + renderer.info.render.triangles + ' 枚';
      fpsFrames = 0;
      fpsT0 = nowTs;
    }
  }

  // 時計の針を更新
  updateClock();

  // まばたき（4秒ごと）。眠っている間は、目を閉じたままにする
  if (petEyeL && petEyeR) {
    const t = Date.now() % 4000;
    let sy = 1;
    if (typeof PET !== 'undefined' && (PET.state === 'sleep' || bathBliss)) {
      sy = 0.15;
    } else if (t < 120) {
      const bt = t < 60 ? t / 60 : (120 - t) / 60;
      sy = 1 - bt * 0.85;
    }
    // もとの縦の大きさ: 今までの形は 1.1、CadKit で作った形は 1（userData.baseY）
    const eyeBase = petEyeL.userData.baseY || 1.1;
    petEyeL.scale.y = eyeBase * sy;
    petEyeR.scale.y = eyeBase * sy;
    if (petWhiteL && petWhiteR) {
      petWhiteL.scale.y = eyeBase * sy;
      petWhiteR.scale.y = eyeBase * sy;
    }
  }

  // 窓の色を時刻で変える
  if (windowGlass) {
    const h = new Date().getHours();
    let skyColor, skyOpacity;
    if (h >= 6 && h < 8) { skyColor = 0xffcc80; skyOpacity = 0.5; }
    else if (h >= 8 && h < 12) { skyColor = 0x87ceeb; skyOpacity = 0.4; }
    else if (h >= 12 && h < 16) { skyColor = 0x5cb8e6; skyOpacity = 0.4; }
    else if (h >= 16 && h < 18) { skyColor = 0xf4a460; skyOpacity = 0.5; }
    else if (h >= 18 && h < 20) { skyColor = 0x4a5080; skyOpacity = 0.7; }
    else { skyColor = 0x1a1a3e; skyOpacity = 0.8; }
    windowGlass.material.color.setHex(0xffffff);
    windowGlass.material.opacity = 0.1 * (1 - lookDim);
    // 窓の外の景色（window_view.js）があるときは、景色を描き直して、その空の色を ドアの外と背景に使う
    updateWindowPasser(dt); // 窓の外を通る、ほかの人のペット（景色を描き直す前に、ペットの絵を用意する）
    const view = (windowSky && windowSky.material.map && typeof WINDOW_VIEW !== 'undefined') ? WINDOW_VIEW.update() : null;
    if (view) skyColor = view.skyHex;
    // 窓の後ろの空も連動（景色の絵を はっているときは、絵の色を変えないよう 白のままにする）
    if (windowSky && !view) windowSky.material.color.setHex(skyColor);
    // ドアの外の空も同じ色に連動（ドアを開けた時に窓と同じ空が見える）
    if (doorSky) doorSky.material.color.setHex(skyColor);
    // 背景色（ドアの隙間から見える空）も連動
    scene.background.setHex(bathView ? BATH_COLOR : skyColor); // おふろの部屋では、その部屋の色
  }

  // 訪問ペットの滞在アニメーション（自分のペットに付いて歩く・一緒に遊ぶ）
  if (updateGuestLook(dt)) { /* いっしょに窓の外を見に行く間は、window_look.js が動かす */
  } else if (visitorGroup && visitorStaying && petGroup && typeof PET !== 'undefined' && !PET.delivering) {
    let tx, tz;
    if (playMode && throwBall) {
      // ボール投げ中は一緒にボールを追いかける（少しずらした位置へ）
      tx = throwBall.position.x + 0.35;
      tz = throwBall.position.z + 0.35;
    } else {
      // ふだんは自分のペットの右横に付いていく
      tx = petGroup.position.x + 0.6;
      tz = petGroup.position.z + 0.1;
    }
    // 自分のペットが ちゃぶ台（冬は こたつ）に座っている・こたつで寝転がっている間は、おとなりも自分の席へ行って座る
    const vTable = ROOM_L && ROOM_L.table;
    const vKeep = vTable ? vTable.keep : 0;
    const petAtTable = !!vTable && !(playMode && throwBall) && (petKotatsuLie || (PET.state === 'eat' && petEatSeat)
      || (PET.state === 'sitting' && Math.hypot(petGroup.position.x - vTable.x, petGroup.position.z - vTable.z) < vKeep + 0.2));
    if (petAtTable) { tx = ROOM_L.vSeat.x; tz = ROOM_L.vSeat.z; }
    // 自分のペットが 金魚ばちを のぞいている間は、おとなりも ばちのそばへ行って、いっしょに のぞく
    const vFish = ROOM_L && ROOM_L.fish;
    const petAtFish = !!vFish && PET.state === 'fish';
    if (petAtFish) { tx = vFish.vSpot.x; tz = vFish.vSpot.z; }
    // おやつを もらったら、自分の席へ行って、座って食べる（自分のペットが どこに いても）
    const vEating = !!visitorSnack && !!vTable;
    if (vEating) { tx = ROOM_L.vSeat.x; tz = ROOM_L.vSeat.z; }
    // おとなりも、ちゃぶ台・ベッド・金魚ばちの台の中へは入らない（行き先を、家具の外へ直す）
    if (ROOM_L) {
      const vp = { x: tx, z: tz };
      avoidTable(vp, vKeep);
      avoidBed(vp, 0);
      avoidFish(vp, vFish ? vFish.keep : 0);
      tx = vp.x; tz = vp.z;
    }
    const vdx = tx - visitorGroup.position.x;
    const vdz = tz - visitorGroup.position.z;
    const vWalking = Math.abs(vdx) > 0.08 || Math.abs(vdz) > 0.08;
    // 足: 席に着いたら前へのばして座る。歩く・立つときは戻す（形に足の関節があるときだけ）
    const vu = visitorGroup.userData;
    const vSit = (petAtTable || vEating) && !vWalking;
    if (vu.legL) {
      const want = vSit ? -1.57 : 0;
      vu.legL.rotation.x += (want - vu.legL.rotation.x) * 0.15;
      vu.legR.rotation.x += (want - vu.legR.rotation.x) * 0.15;
    }
    // うで: 食べている間は、両手を ちゃぶ台の ふちへ出す
    if (vu.armL) {
      const wantA = (visitorSnack && visitorSnack.t >= 0) ? -1.0 : 0;
      vu.armL.rotation.x += (wantA - vu.armL.rotation.x) * 0.15;
      vu.armR.rotation.x += (wantA - vu.armR.rotation.x) * 0.15;
    }
    // ちゃぶ台の上の おやつ: 席に座ったら食べはじめて、3口で食べる（大きさの変わり方は、自分のペットの おやつ と同じ）
    if (visitorSnack) {
      const vs = visitorSnack;
      vs.pop = Math.min(1, vs.pop + dt / 0.3);
      vs.size += (SNACK_LEFT[vs.bites] - vs.size) * (1 - Math.exp(-dt * 14));
      vs.mesh.scale.setScalar(Math.max(0.01, vs.pop * vs.pop * (3 - 2 * vs.pop) * vs.size));
      if (vs.t < 0) {
        if (vSit) {
          vs.t = 0;
          visitorCareKind = 'snack';                                    // うつむいて もぐもぐ
          visitorCareUntil = performance.now() + SNACK_DONE * 1000 + 300;
          visitorBubble = '😋';
        }
      } else {
        vs.t += dt;
        let bites = 0;
        for (let i = 0; i < SNACK_BITES.length; i++) if (vs.t >= SNACK_BITES[i]) bites++;
        if (bites > vs.bites) { vs.bites = bites; if (bites === 1 && typeof SFX !== 'undefined') SFX.play('munch'); }
        if (vs.t >= SNACK_DONE) { roomGroup.remove(vs.mesh); visitorSnack = null; }
      }
    }
    if (vWalking) {
      // とことこ歩いて付いていく
      visitorGroup.position.x += vdx * 0.03;
      visitorGroup.position.z += vdz * 0.03;
      avoidTable(visitorGroup.position, vKeep - 0.02);
      if (vFish) avoidFish(visitorGroup.position, vFish.keep - 0.02);
      visitorGroup.position.y = Math.abs(Math.sin(PET.bobPhase * 2.5)) * 0.04;
      visitorGroup.rotation.y = Math.atan2(vdx, vdz);
    } else if (vSit) {
      // ちゃぶ台（こたつ）に向かって座る
      visitorGroup.position.y += (-0.05 - visitorGroup.position.y) * 0.15;
      const wantYaw = Math.atan2(vTable.x - visitorGroup.position.x, vTable.z - visitorGroup.position.z);
      visitorGroup.rotation.y += angDiff(wantYaw, visitorGroup.rotation.y) * 0.15;
    } else if (petAtFish) {
      // 金魚ばちの方を向いて、のぞく
      visitorGroup.position.y = Math.sin(PET.bobPhase) * 0.015;
      const wantYaw = Math.atan2(vFish.x - visitorGroup.position.x, vFish.z - visitorGroup.position.z);
      visitorGroup.rotation.y += angDiff(wantYaw, visitorGroup.rotation.y) * 0.15;
    } else if (PET.state === 'hopping') {
      // 自分のペットが跳ねているときは、少しずらして いっしょに跳ねる
      visitorGroup.position.y = Math.abs(Math.sin(PET.bobPhase * 1.5 + 1.2)) * 0.22 * petHopAmt;
      visitorGroup.rotation.y = Math.atan2(
        petGroup.position.x - visitorGroup.position.x,
        petGroup.position.z - visitorGroup.position.z
      );
    } else if (PET.state === 'eat') {
      // 自分のペットがおやつ中なら、隣で一緒にもぐもぐ
      visitorGroup.position.y = Math.abs(Math.sin(PET.bobPhase * 3)) * 0.05;
      visitorGroup.rotation.y = petGroup.rotation.y;
    } else {
      // その場でゆらゆら＋自分のペットの方を向く
      visitorGroup.position.y = Math.sin(PET.bobPhase) * 0.02;
      visitorGroup.rotation.y = Math.atan2(
        petGroup.position.x - visitorGroup.position.x,
        petGroup.position.z - visitorGroup.position.z
      );
    }
    // ときどき首をかしげる
    if (visitorGroup.userData.head) {
      visitorGroup.userData.head.rotation.z = Math.sin(PET.bobPhase * 0.3) * 0.08;
    }
    // かわいがってもらったら、よろこぶ（なでる = はずんで 頭を左右にふる / おやつ = うつむいて もぐもぐ）
    const careLeft = (visitorCareUntil - performance.now()) / 1000;
    const vHead = visitorGroup.userData.head;
    // おとなりの しっぽも ゆらす（イヌは、かわいがってもらっている間は速く振る。少し ずらして、自分のペットと そろわないようにする）
    if (visitorGroup.userData.tailJoint) swayPetTail(visitorGroup.userData.tailJoint, visitorGroup.userData.tailType, PET.bobPhase + 1.7, careLeft > 0);
    if (careLeft > 0) {
      if (visitorCareKind === 'snack') {
        if (!vSit) visitorGroup.position.y += Math.abs(Math.sin(careLeft * 9)) * 0.035;
        if (vHead) vHead.rotation.x = 0.18 + Math.sin(careLeft * 12) * 0.08;
      } else {
        if (!vSit) visitorGroup.position.y += Math.abs(Math.sin(careLeft * 7)) * 0.1;
        if (vHead) vHead.rotation.z = Math.sin(careLeft * 6) * 0.22;
      }
    } else if (vHead) {
      // 金魚ばちを のぞいている間は、頭を下げる。それ以外は、うつむいた頭を 少しずつ戻す
      const wantX = (petAtFish && !vWalking) ? 0.3 : 0;
      vHead.rotation.x += (wantX - vHead.rotation.x) * 0.15;
      if (!wantX && Math.abs(vHead.rotation.x) < 0.005) vHead.rotation.x = 0;
    }
  }

  // しぐさごとの姿勢は、上の「めあての姿勢」の所で決めて、描く前に体へ書いている
  // （以前はここ＝描いた後で書いていて、ほかの動きと順番がぶつかっていた）
}

// 気持ちの絵文字（PET.reaction）を、ペットの頭の上に出す。
// 絵文字を決める処理は前からあったが、出す処理が昔の2D版にしかなく、3D版では画面に出ていなかった
const reactionPos = new THREE.Vector3();
let reactionMinY = 100; // これより上には出さない（上の名前の帯に重ならないように。measureReactionArea で測る）
let visitorCardBox = null; // おとなりの札が出ている間の、札の右はしと下はし（部屋の左上から測った値。placeZoomBtn が測る）
// 頭の上の 絵文字・吹き出しを、これより上には出さない高さ。上の帯の下。おとなりの札の真下に来るとき（寄って見ているとき など）は、札の下
function bubbleMinY(x, half) {
  return (visitorCardBox && x - half < visitorCardBox.right + 4) ? Math.max(reactionMinY, visitorCardBox.bottom + 44) : reactionMinY;
}
function measureReactionArea() {
  const bar = document.querySelector('.pet-bar');
  const area = document.querySelector('.room-area');
  if (!bar || !area) return;
  const barBottom = bar.getBoundingClientRect().bottom - area.getBoundingClientRect().top;
  reactionMinY = barBottom + 44;
  // スピーカーのボタンも、上の帯のすぐ下に置く（スマホでは帯が2段になって高さが変わるため、測って決める）
  const soundBtn = document.getElementById('soundBtn');
  if (soundBtn) soundBtn.style.top = (barBottom + 8) + 'px';
  // 届けに来たペットの札も、上の帯のすぐ下（左）に置く
  const visitorCard = document.getElementById('visitorCard');
  if (visitorCard) visitorCard.style.top = (barBottom + 8) + 'px';
  placeZoomBtn();
}
// ボール遊び・なでる の知らせの文を入れる。parts は 言葉の切れ目で分けた文。せまい画面で 1行に入らないときは、その切れ目で折れる（見た目に すきま は出ない）
function setBannerText(id, parts) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = '';
  parts.forEach((p, i) => { if (i) el.appendChild(document.createElement('wbr')); el.appendChild(document.createTextNode(p)); });
}
// 指で押す機器（スマホ・タブレット）か。知らせの言葉（クリック / タップ）を変えるのに使う
function isTouchDevice() {
  return !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
}
// 壁の時計が、画面のどこに見えるか（部屋の左上から測った値）。寄って見ている間も、もとの見え方で測る（封筒のボタンの場所が動かないように）
function clockBox() {
  if (!camera || !clockHourHand) return null;
  const cam = camera.clone(), v = new THREE.Vector3(), c = clockHourHand.position, R = 0.27; // R は 時計の枠の外がわの半径
  cam.position.copy(camHome.pos);
  cam.lookAt(camHome.look);
  cam.fov = camHome.fov;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (let i = 0; i < 16; i++) {
    const a = i / 8 * Math.PI;
    v.set(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R, c.z).project(cam);
    const x = (v.x * 0.5 + 0.5) * roomW, y = (-v.y * 0.5 + 0.5) * roomH;
    box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
  }
  return box;
}
// 「もどる」（寄って見ているときだけ出る）は、スピーカーのボタンの下に置く。
// スマホでは、おとなりの札が 右はし近くまで来て 2段になるので、札と ぶつかるときは 札の下へ ずらす
function placeZoomBtn() {
  const zoomBtn = document.getElementById('zoomBtn'), soundBtn = document.getElementById('soundBtn');
  const area = document.querySelector('.room-area'), card = document.getElementById('visitorCard');
  if (!zoomBtn || !soundBtn || !area) return;
  const a = area.getBoundingClientRect(), s = soundBtn.getBoundingClientRect();
  let top = s.bottom - a.top + 8;
  // 封筒のボタン（読んでいない手紙があるとき）は、音のボタンのすぐ下。壁の時計に かさなる画面の大きさでは、時計の下に置く。
  // 「もどる」は、音のボタンと封筒の間に入れば そこに、入らなければ 封筒の下に出す
  const letterBtn = document.getElementById('letterBtn');
  if (letterBtn && letterBtn.classList.contains('show')) {
    const right = a.right - s.right + (s.width - letterBtn.offsetWidth) / 2; // 部屋の右はしからの すきま
    const x2 = a.width - right, x1 = x2 - letterBtn.offsetWidth, NUM = 7; // NUM は、右上の数字が はみ出す分
    let y = top + 4;
    const c = clockBox();
    if (c && x1 < c.right + 4 && x2 + NUM > c.left - 4 && y - NUM < c.bottom + 4 && y + letterBtn.offsetHeight > c.top - 4) y = c.bottom + 4 + NUM;
    letterBtn.style.top = Math.round(y) + 'px';
    letterBtn.style.right = Math.round(right) + 'px';
    if (y - NUM - 2 < top + (zoomBtn.offsetHeight || 40)) top = y + letterBtn.offsetHeight + 10;
  }
  visitorCardBox = null;
  if (card && card.classList.contains('show')) {
    const c = card.getBoundingClientRect();
    visitorCardBox = { right: c.right - a.left, bottom: c.bottom - a.top }; // 頭の上の 絵文字・吹き出しが、札に かぶらないようにするのに使う
    const left = s.right - (zoomBtn.offsetWidth || 96); // 「もどる」の左はし（右はしは、スピーカーのボタンに そろえてある）
    if (c.right > left - 6 && c.bottom > a.top + top - 6) top = c.bottom - a.top + 8;
  }
  zoomBtn.style.top = Math.round(top) + 'px';
}
function updateReactionBubble() {
  const el = document.getElementById('petReaction');
  if (!el || !petGroup || typeof PET === 'undefined') return;
  const head = petGroup.userData.head;
  if (!PET.reaction || !petGroup.visible || !head) {
    el.classList.remove('show'); // 文字は残したまま、うすくして消す
    return;
  }
  if (el.textContent !== PET.reaction) el.textContent = PET.reaction;
  // 頭の中心（半径0.32）より少し上の点を、画面の位置に直す
  head.getWorldPosition(reactionPos);
  reactionPos.y += 0.5;
  reactionPos.project(camera);
  // ペットが画面の端にいても、絵文字が左右にはみ出さないようにする
  const x = Math.max(22, Math.min(roomW - 22, (reactionPos.x * 0.5 + 0.5) * roomW));
  const y = (-reactionPos.y * 0.5 + 0.5) * roomH + Math.sin(PET.bobPhase * 2) * 2;
  el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + Math.max(bubbleMinY(x, 18), y).toFixed(1) + 'px) translate(-50%, -100%)';
  el.classList.add('show');
}

// リサイズ
function onResize() {
  const container = document.querySelector('.room-area');
  roomW = container.clientWidth;
  roomH = container.clientHeight;
  camera.aspect = roomW / roomH;
  setCamHome();
  snapCamera(); // 寄って見ている間に 画面の大きさが変わっても、同じ点を見たままにする
  camera.updateProjectionMatrix();
  renderer.setSize(roomW, roomH);
  measureReactionArea();
}

// ペットの小道具（本・ジョウロ）
let petProp = null;    // ペットが手に持つ小道具
let floorProp = null;  // 床に置く小道具（開いた本）

function removePetProps() {
  if (petProp && petGroup) { petGroup.remove(petProp); }
  petProp = null;
  if (floorProp && scene) { scene.remove(floorProp); }
  floorProp = null;
}

// ペットの姿勢を完全にデフォルト（立ち姿）へ戻す
// 寝転がり・座り・伸び・跳ね・窓見るなどのポーズを一括リセットする
function resetPetPose(snap) {
  if (!petGroup) return;
  // 小道具（本・ジョウロ）を片付ける
  removePetProps();
  // 一時的な動き（ジャンプ・ゴロン・ボールを持つ腕）が足していた分を消す
  petAdd.y = 0;
  petAdd.rx = 0;
  petAdd.rz = 0;
  petArmHold = null;
  petCarry = '';
  // ふだんは、ここではパッと戻さない。しぐさが終わると、animate が立った姿勢へ少しずつ戻す。
  // snap=true のときだけ、その場で立った姿勢にする（おふろに入る直前のように、続きの動きが立った姿勢を前提にしているとき）
  if (!snap) return;
  Object.assign(petPose, POSE_NEUTRAL);
  petGroup.rotation.x = 0;
  petGroup.rotation.z = 0;
  petGroup.position.y = 0;
  if (petGroup.userData.head) {
    petGroup.userData.head.rotation.x = 0;
    petGroup.userData.head.rotation.z = 0;
  }
  if (petGroup.userData.armL) {
    petGroup.userData.armL.rotation.x = 0;
    petGroup.userData.armR.rotation.x = 0;
    petGroup.userData.armL.rotation.z = -0.35;
    petGroup.userData.armR.rotation.z = 0.35;
    petGroup.userData.legL.rotation.x = 0;
    petGroup.userData.legR.rotation.x = 0;
    petGroup.userData.legL.rotation.z = 0;
    petGroup.userData.legR.rotation.z = 0;
  }
}

// ===== 自律行動: 本を読む・水やり =====

// 手に持つ本（閉じた状態）
function spawnCarriedBook() {
  const book = new THREE.Group();
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.18),
    new THREE.MeshLambertMaterial({ color: 0xc0392b }));
  book.add(cover);
  const pages = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.16),
    new THREE.MeshLambertMaterial({ color: 0xfffff0 }));
  pages.position.y = 0.02;
  book.add(pages);
  book.position.set(0.2, 0.32, 0.2);
  book.rotation.z = 0.3;
  petGroup.add(book);
  petProp = book;
}

// 床に開いて置く本
// 開いた本の形（左右のページと表紙）
function makeOpenBook() {
  const g = new THREE.Group();
  const pageMat = new THREE.MeshLambertMaterial({ color: 0xfffff8 });
  const coverMat = new THREE.MeshLambertMaterial({ color: 0xc0392b });
  const pL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.2), pageMat);
  pL.position.set(-0.08, 0.012, 0); pL.rotation.z = 0.12; g.add(pL);
  const pR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.2), pageMat);
  pR.position.set(0.08, 0.012, 0); pR.rotation.z = -0.12; g.add(pR);
  const cv = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.01, 0.22), coverMat);
  g.add(cv);
  return g;
}

// 開いた本を、ペットの正面の床に置く（dist = 足もとから本までの長さ。うつ伏せの顔の前に来る長さにする）
function spawnOpenBook(dist) {
  const g = makeOpenBook();
  const d = dist || 0.55;
  const fx = petGroup.position.x + Math.sin(petGroup.rotation.y) * d;
  const fz = petGroup.position.z + Math.cos(petGroup.rotation.y) * d;
  g.position.set(fx, 0.02, fz);
  g.rotation.y = petGroup.rotation.y;
  scene.add(g);
  floorProp = g;
}

// 開いた本を、あおむけの顔の上に持たせる（ページが顔の方を向く。体といっしょに動く）
function spawnHeldOpenBook() {
  const g = makeOpenBook();
  g.rotation.x = -Math.PI / 2;
  g.position.set(0, 0.56, 0.42);
  petGroup.add(g);
  petProp = g;
}

// 本を読む場所と向き。ちゃぶ台があるときは、カーペットの手前側で、ちゃぶ台に沿って横になる。
// うつ伏せは足もとから前へ、あおむけは足もとから後ろへ体がのびるので、体のまん中が同じ所に来るよう、足もとの位置を変える
function readingSpot(pose) {
  const R = ROOM_L && ROOM_L.read;
  if (!R) return { x: ROOM_L ? ROOM_L.rug.x : 0, z: ROOM_L ? ROOM_L.rug.z : 0.5, yaw: null };
  const k = pose === 'supine' ? 0.5 : -0.6;
  return { x: R.x + R.tx * k, z: R.z + R.tz * k, yaw: Math.atan2(R.tx, R.tz) };
}

// ジョウロ（水滴付き）
function spawnWateringCan() {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0x5dade2 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 10), mat);
  g.add(body);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.16, 6), mat);
  spout.position.set(0, 0.03, 0.1);
  spout.rotation.x = 1.1;
  g.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), mat);
  handle.position.set(0, 0.06, -0.07);
  g.add(handle);
  // 水滴（注いでいる間、下に落ちるアニメーション）
  const dropMat = new THREE.MeshBasicMaterial({ color: 0x74b9ff });
  g.userData.drops = [];
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 6), dropMat);
    d.position.set(0, 0.02, 0.19);
    g.add(d);
    g.userData.drops.push(d);
  }
  g.position.set(0.24, 0.35, 0.18);
  petGroup.add(g);
  petProp = g;
}

// 本棚から本を取ってラグで読む（歩く→取る→運ぶ→腹這いで読む）
function startReading() {
  if (!petGroup || PET.delivering || playMode || pettingMode || petProp || floorProp) return;
  // 1) 本棚の前まで歩く（本棚は x=-2.2, z=-2.7）
  PET.targetX = 0.10;
  PET.targetY = 0.08;
  const begun = Date.now();
  const t1 = setInterval(() => {
    // 中断条件: タイムアウト・配達・別の行動に切り替わった
    if (Date.now() - begun > 12000 || PET.delivering
        || (PET.state !== 'idle' && PET.state !== 'wander')) {
      clearInterval(t1);
      return;
    }
    if (Math.abs(petGroup.position.x - (-2.0)) < 0.35 && Math.abs(petGroup.position.z - (-2.1)) < 0.35) {
      clearInterval(t1);
      // 2) 本を手に取ってカーペットへ運ぶ。読む姿勢は、うつ伏せ か あおむけ のどちらか
      spawnCarriedBook();
      PET.reaction = '📖';
      PET.reactionTimer = 1.5;
      petReadPose = Math.random() < 0.5 ? 'prone' : 'supine';
      const spot = readingSpot(petReadPose);
      PET.targetX = spot.x / 5 + 0.5;
      PET.targetY = spot.z / 5 + 0.5;
      let arrived = false;
      const t2 = setInterval(() => {
        if (Date.now() - begun > 24000 || PET.delivering || !petProp
            || (PET.state !== 'idle' && PET.state !== 'wander')) {
          clearInterval(t2);
          removePetProps();
          return;
        }
        if (!arrived && Math.hypot(petGroup.position.x - spot.x, petGroup.position.z - spot.z) < 0.07) {
          // 着いたら止まって、体をのばす向きへ向き直る（ちゃぶ台があるときだけ、向きが決まっている）
          arrived = true;
          PET.targetX = PET.x;
          PET.targetY = PET.y;
          if (spot.yaw !== null) petYawTarget = spot.yaw;
        }
        if (arrived && (spot.yaw === null || Math.abs(angDiff(spot.yaw, petGroup.rotation.y)) < 0.2)) {
          clearInterval(t2);
          // 3) 本を開いて読む（うつ伏せは 本を目の前の床に置く。あおむけは 本を顔の上に持つ）
          petGroup.remove(petProp);
          petProp = null;
          if (petReadPose === 'supine') spawnHeldOpenBook(); else spawnOpenBook(1.22);
          PET.state = 'reading';
          PET.stateTimer = GESTURE_SEC.reading;
          if (typeof noteEvent === 'function') noteEvent('read');
          PET.reaction = '📖';
          PET.reactionTimer = 2;
        }
      }, 100);
    }
  }, 100);
}

// お腹がすいたとき、ボウルの前まで歩いて、ボウルの方を向く（ボウルの上には立たない）。
// ・ちゃぶ台があるとき: ボウルは ちゃぶ台の上。ちゃぶ台の向こう側（顔が画面のこちらから見える側）に座る。冬は こたつに入る
// ・ちゃぶ台が無いとき: ボウルは床の (-1.5, 1.5)。その向こう側（約0.5はなれた所）に立つ（前はボウルのほぼ真上に立っていた）
// sitSec = 座っている秒数（省くと、ふつうの「座る」と同じ長さ）
let bowlVisitTimer = null;
function startBowlVisit(sitSec) {
  if (!petGroup) return;
  const table = ROOM_L && ROOM_L.table;
  const bowlX = table ? table.x : -1.5, bowlZ = table ? table.z : 1.5;
  const standX = table ? ROOM_L.seat.x : -1.95, standZ = table ? ROOM_L.seat.z : 1.275;
  const tx = standX / 5 + 0.5, ty = standZ / 5 + 0.5;
  PET.targetX = tx;
  PET.targetY = ty;
  PET.reaction = '🍽️';
  PET.reactionTimer = 1.5;
  if (bowlVisitTimer) clearInterval(bowlVisitTimer);
  const begun = Date.now();
  bowlVisitTimer = setInterval(() => {
    // やめる条件: 時間切れ・配達・別の行動に切り替わった・行き先が変わった
    if (Date.now() - begun > 12000 || PET.delivering
        || (PET.state !== 'idle' && PET.state !== 'wander')
        || PET.targetX !== tx || PET.targetY !== ty) {
      clearInterval(bowlVisitTimer); bowlVisitTimer = null;
      return;
    }
    if (Math.hypot(petGroup.position.x - standX, petGroup.position.z - standZ) < 0.06) {
      clearInterval(bowlVisitTimer); bowlVisitTimer = null;
      // 着いたら、その場で止まって、ボウルの方へ向き直る（パッと向かず、向き直る）。
      // 止めてから向きを決める。歩いている間は、進む向きが毎コマ入れ直されるので、先に向きを決めても消えてしまう
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      if (table) {
        // ちゃぶ台（冬は こたつ）に向かって座る。歩きは行き先の少し手前で止まるので、座る場所ぴったりへ寄せる
        // （寄せる長さは 0.06 まで。こたつ布団のふちに ちょうど座って、足が布団の中に入るように）
        petGroup.position.x = standX;
        petGroup.position.z = standZ;
        PET.x = PET.targetX = tx;
        PET.y = PET.targetY = ty;
        PET.state = 'sitting';
        PET.stateTimer = sitSec || GESTURE_SEC.sitting;
        if (!sitSec && typeof noteEvent === 'function') noteEvent('hungry'); // 長さの指定が無いのは、おなかがすいて来たとき
      }
      petYawTarget = Math.atan2(bowlX - petGroup.position.x, bowlZ - petGroup.position.z);
    }
  }, 100);
}

// 眠くなったら、ベッドの横まで歩いて、ベッドに入って眠る（かけ布団をかける）。ベッドが無いときは false を返す
const BED_SLEEP_SEC = 10;
let bedVisitTimer = null;
function startBedSleep() {
  const B = ROOM_L && ROOM_L.bed;
  if (!B || !petGroup || PET.delivering || playMode || pettingMode || petProp || floorProp || bathGroup) return false;
  const tx = B.side.x / 5 + 0.5, ty = B.side.z / 5 + 0.5;
  PET.targetX = tx;
  PET.targetY = ty;
  PET.reaction = '🥱';
  PET.reactionTimer = 1.5;
  if (bedVisitTimer) clearInterval(bedVisitTimer);
  const begun = Date.now();
  bedVisitTimer = setInterval(() => {
    // やめる条件: 時間切れ・配達・別の行動に切り替わった・行き先が変わった
    if (Date.now() - begun > 12000 || PET.delivering
        || (PET.state !== 'idle' && PET.state !== 'wander')
        || PET.targetX !== tx || PET.targetY !== ty) {
      clearInterval(bedVisitTimer); bedVisitTimer = null;
      return;
    }
    if (Math.hypot(petGroup.position.x - B.side.x, petGroup.position.z - B.side.z) < 0.06) {
      clearInterval(bedVisitTimer); bedVisitTimer = null;
      // ベッドの横に着いた。ここから跳んで入る（場所と高さは animate が動かす）
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      petYawTarget = 0;
      petBedSleep = true;
      PET.state = 'sleep';
      PET.stateTimer = BED_SLEEP_SEC;
      if (typeof noteEvent === 'function') noteEvent('bed');
      // 眠っている間は、ずっと 💤 を出しておく
      PET.reaction = '💤';
      PET.reactionTimer = BED_SLEEP_SEC;
    }
  }, 100);
  return true;
}

// 冬に寝転がるときは、こたつまで歩いて、足を入れて あおむけになる。こたつが無いとき（夏など）は false を返す
const KOTATSU_LIE_SEC = 9;
let kotatsuVisitTimer = null;
function startKotatsuLie() {
  const K = ROOM_L && ROOM_L.kLie;
  if (!K || !petGroup || PET.delivering || playMode || pettingMode || petProp || floorProp || bathGroup) return false;
  const tx = K.ex / 5 + 0.5, ty = K.ez / 5 + 0.5;
  PET.targetX = tx;
  PET.targetY = ty;
  if (kotatsuVisitTimer) clearInterval(kotatsuVisitTimer);
  const begun = Date.now();
  kotatsuVisitTimer = setInterval(() => {
    // やめる条件: 時間切れ・配達・別の行動に切り替わった・行き先が変わった
    if (Date.now() - begun > 12000 || PET.delivering
        || (PET.state !== 'idle' && PET.state !== 'wander')
        || PET.targetX !== tx || PET.targetY !== ty) {
      clearInterval(kotatsuVisitTimer); kotatsuVisitTimer = null;
      return;
    }
    if (Math.hypot(petGroup.position.x - K.ex, petGroup.position.z - K.ez) < 0.06) {
      clearInterval(kotatsuVisitTimer); kotatsuVisitTimer = null;
      // こたつ布団のふちに着いた。こたつの方を向いて、足を入れながら後ろへたおれる（場所は animate が動かす）
      petGroup.position.x = K.ex;
      petGroup.position.z = K.ez;
      PET.x = PET.targetX = tx;
      PET.y = PET.targetY = ty;
      petYawTarget = K.yaw;
      petKotatsuLie = true;
      PET.state = 'lyingOnRug';
      PET.stateTimer = KOTATSU_LIE_SEC;
      if (typeof noteEvent === 'function') noteEvent('kotatsu');
      PET.reaction = '😴';
      PET.reactionTimer = 1.7;
    }
  }, 100);
  return true;
}

// こたつ布団を、今の様子に合わせる。足を入れて寝転がると、体の上の所だけ 布団が持ち上がる（ふちの位置は変えず、伸ばさない）。
// 体が入るより少し早く持ち上げて、入ったあとに ふわっと かける。寝ている間は、息に合わせて 少しだけ上下する
function updateKotatsuCover() {
  if (!kotatsuFuton) return;
  const t = clamp01(petKotatsuT / 0.7);
  let s = t * t * (3 - 2 * t);
  if (s > 0) s += Math.sin(clamp01(petKotatsuT) * Math.PI) * 0.16 + (petKotatsuT >= 1 ? Math.sin(performance.now() / 620) * 0.022 : 0);
  if (s === kotatsuFuton.now) return;
  kotatsuFuton.now = s;
  kotatsuFuton.sets.forEach(({ attr, base, up }) => {
    for (let i = 0; i < attr.count; i++) attr.setY(i, base[i] + up[i] * s);
    attr.needsUpdate = true;
  });
  kotatsuFuton.meshes.forEach((m) => m.geometry.computeVertexNormals());
}

// かけ布団の形を、今の様子に合わせる（ふだんは たたんだ形。ベッドに入ったら、体にかけた形がふくらんで出てくる）
function updateBedBlanket() {
  const parts = bedGroup && bedGroup.userData.parts;
  if (!parts || !parts.bed_blanketSleep) return;
  const s = clamp01((petBedT - 0.5) / 0.5);
  const on = s > 0;
  parts.bed_blanketSleep.visible = on;
  if (parts.bed_blanket) parts.bed_blanket.visible = !on;
  if (parts.bed_fold) parts.bed_fold.visible = !on;
  if (on) {
    // マットレスの上の面（高さ 0.22）を動かさずに、上へふくらませる
    const k = 0.15 + 0.85 * (s * s * (3 - 2 * s));
    parts.bed_blanketSleep.scale.y = k;
    parts.bed_blanketSleep.position.y = 0.22 * (1 - k);
  }
}

// ベッドで眠っていたら、その場で起こして、ベッドの横に立たせる（おとなりが来た・メールを届けに行く、など、すぐ動くとき）
function petLeaveBedNow() {
  leaveWindowLookNow(); // 窓の外をながめていたら、やめてベッドから下ろす（window_look.js）
  // こたつで寝転がっていたときも、その場で起こして、こたつ布団のふちに立たせる
  if (ROOM_L && ROOM_L.kLie && (petKotatsuLie || petKotatsuT > 0)) {
    const K = ROOM_L.kLie;
    if (PET.state === 'lyingOnRug') { PET.state = 'idle'; PET.stateTimer = 0; PET.reaction = null; PET.reactionTimer = 0; }
    petKotatsuLie = false;
    petKotatsuT = 0;
    petGroup.position.set(K.ex, 0, K.ez);
    PET.x = PET.targetX = K.ex / 5 + 0.5;
    PET.y = PET.targetY = K.ez / 5 + 0.5;
    petLastX = K.ex; petLastZ = K.ez;
    resetPetPose(true);
    updateKotatsuCover();
  }
  if (!ROOM_L || !ROOM_L.bed || (!petBedSleep && petBedT === 0)) return;
  const B = ROOM_L.bed;
  if (PET.state === 'sleep') { PET.state = 'idle'; PET.stateTimer = 0; PET.reaction = null; PET.reactionTimer = 0; }
  petBedSleep = false;
  petBedT = 0;
  petBedLift = 0;
  petGroup.position.set(B.side.x, 0, B.side.z);
  PET.x = PET.targetX = B.side.x / 5 + 0.5;
  PET.y = PET.targetY = B.side.z / 5 + 0.5;
  petLastX = B.side.x; petLastZ = B.side.z;
  resetPetPose(true);
  updateBedBlanket();
}

// 角の植物にジョウロで水をあげる（歩く→植物を向く→注ぐ）
function startWatering() {
  if (!petGroup || PET.delivering || playMode || pettingMode || petProp || floorProp) return;
  // 植物は部屋の角 (2.4, -2.4)。その手前まで歩く
  PET.targetX = 0.88;
  PET.targetY = 0.12;
  const begun = Date.now();
  const t = setInterval(() => {
    if (Date.now() - begun > 12000 || PET.delivering
        || (PET.state !== 'idle' && PET.state !== 'wander')) {
      clearInterval(t);
      return;
    }
    if (Math.abs(petGroup.position.x - 1.9) < 0.35 && Math.abs(petGroup.position.z - (-1.9)) < 0.35) {
      clearInterval(t);
      // 植物の方を向いてジョウロで注ぐ（パッと向かず、向き直る）
      petYawTarget = Math.atan2(2.4 - petGroup.position.x, -2.4 - petGroup.position.z);
      spawnWateringCan();
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      PET.state = 'watering';
      PET.stateTimer = GESTURE_SEC.watering;
      if (typeof noteEvent === 'function') noteEvent('water');
      PET.reaction = '💧';
      PET.reactionTimer = 2;
    }
  }, 100);
}

// 3Dクリック（レイキャスト → 床の交点を取得）
function onRoomClick3D(e) {
  if (typeof PET !== 'undefined' && PET.delivering) return;
  if (bathGroup) { bathTapAt = performance.now(); return; } // おふろの間は、あわが ふえる
  if (windowLook) return; // 窓の外をながめている間は、歩かせない（2回続けて押すと、onZoomTap が もとの見え方に戻す）
  // ボール投げモード中・なでなでモード中は歩行させない
  if (playMode || pettingMode) return;
  // 届けに来たペットを押したら、なでる（自分のペットは歩かせない）
  if (visitorGroup && visitorStaying && visitorInfo && !visitorCare.pet && hitVisitor(e)) { careVisitor('pet'); return; }

  // 机の上のメモを押したら、読む（pet_memo.js）
  if (memoPaper && !(ballDragging) && hitObject(e, memoPaper.group)) { openMemo(); return; }

  // ポーズ中ならまず起き上がる
  if (typeof PET !== 'undefined') {
    const wasPosing = PET.state === 'lyingOnRug' || PET.state === 'sitting' || PET.state === 'hopping' || PET.state === 'stretch' || PET.state === 'lookWindow'
      || PET.state === 'reading' || PET.state === 'watering' || PET.state === 'fish' || PET.state === 'sleep';
    if (wasPosing) {
      // 眠っていたら 💤 も消す
      if (PET.state === 'sleep') { PET.reaction = null; PET.reactionTimer = 0; }
      PET.state = 'idle';
      PET.stateTimer = 0;
      resetPetPose();
    }
  }
  // 金魚ばちを押したら、ペットが のぞきに行く
  if (fishBowl && hitObject(e, fishBowl.group) && startFishVisit()) return;

  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );

  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(mouse, camera);

  // 床との交差
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const intersection = new THREE.Vector3();
  raycaster.ray.intersectPlane(floorPlane, intersection);

  if (intersection) {
    const S = ROOM_SIZE / 2 - 0.5;
    const cx = Math.max(-S, Math.min(S, intersection.x));
    const cz = Math.max(-S, Math.min(S, intersection.z));
    // 3D座標 → PET座標 (0-1)
    if (typeof PET !== 'undefined') {
      PET.targetX = cx / 5 + 0.5;
      PET.targetY = cz / 5 + 0.5;
    }
  }
}


// ボール投げモード
let playMode = false;
let throwBall = null;
let playBallFlying = false;
let playChaseInterval = null;
let playPickupTimer = null;
const BALL_HOME = new THREE.Vector3(1.2, 0.1, 1.8);

let ballDragging = false;
let ballDragStart = null;

// 遊びのボールを片づける。追いかける・床に戻す の予定も止めて、上げていた うでを下ろす。
// ボールは、床にあるときは scene に、ペットが拾って持っている間は 右うでに 付いているので、付いている所から外す
// （前は scene からしか外していなかったので、持っている間に「やめる」や ほかのボタンを押すと、手に持ったまま残っていた）
function clearThrowBall() {
  if (playChaseInterval) { clearInterval(playChaseInterval); playChaseInterval = null; }
  if (playPickupTimer) { clearTimeout(playPickupTimer); playPickupTimer = null; }
  if (throwBall && throwBall.parent) throwBall.parent.remove(throwBall);
  throwBall = null;
  petArmHold = null; // うでは、animate が少しずつ下ろす
}

function enterPlayMode() {
  if (PET.delivering) { showToast(PET.name + 'は おでかけちゅう だよ'); return; }
  playMode = true;
  playBallFlying = false;
  ballDragging = false;
  document.querySelector('.room-area').style.cursor = 'crosshair';
  // 指で押す機器（スマホ）では「タップ」「指で」と書く
  const touch = isTouchDevice();
  setBannerText('playBannerText', [touch ? '床をタップして' : '床をクリックして', 'ボールを投げよう！']);
  document.getElementById('playBanner').classList.add('show');

  // ボールを床に出現させる
  clearThrowBall();
  const ballMat = new THREE.MeshLambertMaterial({ color: 0xe74c3c });
  throwBall = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), ballMat);
  throwBall.position.set(BALL_HOME.x, 0.1, BALL_HOME.z);
  throwBall.castShadow = true;
  scene.add(throwBall);

  renderer.domElement.addEventListener('click', onThrowClick);
  renderer.domElement.addEventListener('mousedown', onBallDragStart);
  renderer.domElement.addEventListener('mousemove', onBallDragMove);
  renderer.domElement.addEventListener('mouseup', onBallDragEnd);
  // 指でも ボールを つかんで動かせるようにする（前は マウスの動きしか見ていなくて、スマホでは 揺らせなかった）
  BALL_TOUCH_EVENTS.forEach(([type, fn]) => renderer.domElement.addEventListener(type, fn, { passive: false }));
  showToast(touch ? 'ボールを指で揺らすか、床をタップして投げよう！' : 'ボールをドラッグで揺らすか、床をクリックして投げよう！');
}

function exitPlayMode() {
  playMode = false;
  playBallFlying = false;
  ballDragging = false;
  clearThrowBall();
  document.querySelector('.room-area').style.cursor = '';
  document.getElementById('playBanner').classList.remove('show');
  renderer.domElement.removeEventListener('click', onThrowClick);
  renderer.domElement.removeEventListener('mousedown', onBallDragStart);
  renderer.domElement.removeEventListener('mousemove', onBallDragMove);
  renderer.domElement.removeEventListener('mouseup', onBallDragEnd);
  BALL_TOUCH_EVENTS.forEach(([type, fn]) => renderer.domElement.removeEventListener(type, fn));
}

function getFloorPoint(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(mouse, camera);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const pt = new THREE.Vector3();
  raycaster.ray.intersectPlane(plane, pt);
  return pt;
}

function onBallDragStart(e) {
  if (!playMode || !throwBall || playBallFlying) return;
  const pt = getFloorPoint(e);
  if (!pt) return;
  const dx = pt.x - throwBall.position.x;
  const dz = pt.z - throwBall.position.z;
  if (Math.sqrt(dx*dx + dz*dz) < 0.5) {
    ballDragging = true;
    ballDragStart = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  }
}

function onBallDragMove(e) {
  if (!ballDragging || !throwBall) return;
  const pt = getFloorPoint(e);
  if (!pt) return;
  const S = ROOM_SIZE / 2 - 0.3;
  throwBall.position.x = Math.max(-S, Math.min(S, pt.x));
  throwBall.position.z = Math.max(-S, Math.min(S, pt.z));
  // マウスのY位置でボールの高さを変える（上に持ち上げる）
  const rect = renderer.domElement.getBoundingClientRect();
  const normY = 1 - (e.clientY - rect.top) / rect.height;
  throwBall.position.y = 0.1 + normY * 1.0;
}

function onBallDragEnd(e) {
  if (!ballDragging) return;
  ballDragging = false;
  if (throwBall) throwBall.position.y = 0.1;
}

// ── 指で ボールを つかんで動かす（スマホ）。マウスのときと同じ処理を、指の位置で呼ぶ ──
function ballTouchPoint(e) {
  const t = e.touches[0] || e.changedTouches[0];
  return t ? { clientX: t.clientX, clientY: t.clientY, preventDefault() {} } : null;
}
function onBallTouchStart(e) {
  if (e.touches.length !== 1) return;
  const p = ballTouchPoint(e);
  if (!p) return;
  onBallDragStart(p);
  // ボールを つかんだときは、ブラウザが このあと作る マウスの動きと クリック を止める（放したときに 投げてしまわないように）。
  // ボールの外を押したときは 止めない（今までどおり、クリックとして 床へ投げる）
  if (ballDragging) e.preventDefault();
}
function onBallTouchMove(e) {
  if (!ballDragging) return;
  const p = ballTouchPoint(e);
  if (!p) return;
  e.preventDefault(); // 指を下へ動かしたときに、ページの読み直し（引っぱって更新）が始まらないようにする
  onBallDragMove(p);
}
function onBallTouchEnd(e) {
  if (!ballDragging) return;
  onBallDragEnd();
  ballDragStart = null; // 指で つかんだときは クリックが来ないので、「つかんでいた」の しるし を ここで消す
  e.preventDefault();
}
const BALL_TOUCH_EVENTS = [['touchstart', onBallTouchStart], ['touchmove', onBallTouchMove], ['touchend', onBallTouchEnd], ['touchcancel', onBallTouchEnd]];

function onThrowClick(e) {
  if (!playMode || typeof PET === 'undefined' || PET.delivering) return;
  // ドラッグ操作だった場合は投げない
  if (ballDragStart) { ballDragStart = null; return; }
  // ボールが飛行中（アニメーション中）は無視
  if (playBallFlying) return;

  // ポーズ中なら先に起き上がる
  const wasPosing = PET.state === 'lyingOnRug' || PET.state === 'sitting' || PET.state === 'hopping' || PET.state === 'stretch' || PET.state === 'lookWindow'
    || PET.state === 'sleep';
  if (wasPosing) {
    // 眠っていたら 💤 も消す
    if (PET.state === 'sleep') { PET.reaction = null; PET.reactionTimer = 0; }
    PET.state = 'idle';
    PET.stateTimer = 0;
    resetPetPose(); // 立った姿勢へは、animate が少しずつ戻す
  }

  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(mouse, camera);
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const target = new THREE.Vector3();
  raycaster.ray.intersectPlane(floorPlane, target);
  if (!target) return;

  // 前のボールを片づけて、新しいボールを投げる
  clearThrowBall();
  const ballMat = new THREE.MeshLambertMaterial({ color: 0xe74c3c });
  throwBall = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), ballMat);
  throwBall.position.set(petGroup.position.x, 0.1, petGroup.position.z + 0.3);
  throwBall.castShadow = true;
  scene.add(throwBall);
  if (typeof noteEvent === 'function') noteEvent('play'); // ボールを投げてもらったら、メモの材料にする

  const ballStart = throwBall.position.clone();
  const S = ROOM_SIZE / 2 - 0.3;

  // 投げる方向ベクトル（ペット→クリック地点）
  const throwDir = new THREE.Vector2(target.x - ballStart.x, target.z - ballStart.z);
  const throwLen = throwDir.length() || 1;

  // 壁との交差判定（レイキャスト的に最初にぶつかる壁を探す）
  let wallHitPoint = null;
  let wallNormal = null;
  const dx = throwDir.x / throwLen;
  const dz = throwDir.y / throwLen;

  // 4壁との交差距離を計算（正方向のみ）
  let minT = Infinity;
  // z = -S (奥壁)
  if (dz < -0.001) { const tt = (-S - ballStart.z) / dz; if (tt > 0 && tt < minT) { const hx = ballStart.x + dx * tt; if (hx >= -S && hx <= S) { minT = tt; wallHitPoint = new THREE.Vector3(hx, 0.1, -S); wallNormal = new THREE.Vector2(0, 1); } } }
  // x = -S (左壁)
  if (dx < -0.001) { const tt = (-S - ballStart.x) / dx; if (tt > 0 && tt < minT) { const hz = ballStart.z + dz * tt; if (hz >= -S && hz <= S) { minT = tt; wallHitPoint = new THREE.Vector3(-S, 0.1, hz); wallNormal = new THREE.Vector2(1, 0); } } }
  // z = +S (手前壁)
  if (dz > 0.001) { const tt = (S - ballStart.z) / dz; if (tt > 0 && tt < minT) { const hx = ballStart.x + dx * tt; if (hx >= -S && hx <= S) { minT = tt; wallHitPoint = new THREE.Vector3(hx, 0.1, S); wallNormal = new THREE.Vector2(0, -1); } } }
  // x = +S (右壁)
  if (dx > 0.001) { const tt = (S - ballStart.x) / dx; if (tt > 0 && tt < minT) { const hz = ballStart.z + dz * tt; if (hz >= -S && hz <= S) { minT = tt; wallHitPoint = new THREE.Vector3(S, 0.1, hz); wallNormal = new THREE.Vector2(-1, 0); } } }

  // クリック地点が壁の外 → 壁に当たって反射
  const clickOutside = Math.abs(target.x) > S || Math.abs(target.z) > S;
  const hitsWall = clickOutside && wallHitPoint;

  let wallTarget, bounceTarget;
  if (hitsWall) {
    wallTarget = wallHitPoint;
    // 入射ベクトルを壁法線で反射: r = d - 2(d·n)n
    const inDir = new THREE.Vector2(dx, dz);
    const dot = inDir.dot(wallNormal);
    const reflDir = new THREE.Vector2(inDir.x - 2 * dot * wallNormal.x, inDir.y - 2 * dot * wallNormal.y);
    // 反射後の距離（減衰）
    const reflDist = 1.2 + Math.random() * 0.8;
    bounceTarget = new THREE.Vector3(
      Math.max(-S, Math.min(S, wallTarget.x + reflDir.x * reflDist)),
      0.1,
      Math.max(-S, Math.min(S, wallTarget.z + reflDir.y * reflDist))
    );
  } else {
    wallTarget = target.clone();
    wallTarget.x = Math.max(-S, Math.min(S, wallTarget.x));
    wallTarget.z = Math.max(-S, Math.min(S, wallTarget.z));
    bounceTarget = null;
  }
  const finalTarget = bounceTarget || wallTarget;

  // 壁面クリック → 浮いた放物線で投げる
  const loftThrow = hitsWall;
  const loftHeight = loftThrow ? 0.8 : 0.05;

  const ball = throwBall;
  const startTime = performance.now();
  const duration = 600;
  playBallFlying = true;

  function animThrow(now) {
    // ボールが差し替えられた場合は中断
    if (ball !== throwBall) return;
    const t = Math.min((now - startTime) / duration, 1);
    if (bounceTarget) {
      if (t < 0.5) {
        const t2 = t / 0.5;
        ball.position.x = ballStart.x + (wallTarget.x - ballStart.x) * t2;
        ball.position.z = ballStart.z + (wallTarget.z - ballStart.z) * t2;
        // 壁に向かって放物線で浮く
        ball.position.y = 0.1 + Math.sin(t2 * Math.PI) * loftHeight;
      } else {
        const t2 = (t - 0.5) / 0.5;
        ball.position.x = wallTarget.x + (bounceTarget.x - wallTarget.x) * t2;
        ball.position.z = wallTarget.z + (bounceTarget.z - wallTarget.z) * t2;
        // 反射後は落ちてくる
        ball.position.y = 0.1 + (1 - t2) * loftHeight * 0.4 + Math.sin(t2 * Math.PI) * 0.15;
      }
    } else {
      ball.position.x = ballStart.x + (wallTarget.x - ballStart.x) * t;
      ball.position.z = ballStart.z + (wallTarget.z - ballStart.z) * t;
      ball.position.y = 0.1 + Math.sin(t * Math.PI) * loftHeight;
    }
    ball.rotation.x += 0.2;
    ball.rotation.z += 0.08;

    if (t < 1) {
      requestAnimationFrame(animThrow);
    } else {
      ball.position.y = 0.1;
      const bounceHeights = [0.25, 0.12, 0.05];
      const bounceDurations = [250, 200, 150];
      const bounceDrifts = [0.35, 0.18, 0.08];
      let bounceIdx = 0;

      // バウンスの転がり方向（壁反射時は反射方向、床投げ時は投げ方向）
      let dirX, dirZ;
      if (bounceTarget) {
        const rdx = bounceTarget.x - wallTarget.x;
        const rdz = bounceTarget.z - wallTarget.z;
        const rdist = Math.sqrt(rdx * rdx + rdz * rdz) || 1;
        dirX = rdx / rdist;
        dirZ = rdz / rdist;
      } else {
        const throwDx = finalTarget.x - ballStart.x;
        const throwDz = finalTarget.z - ballStart.z;
        const throwDist2 = Math.sqrt(throwDx * throwDx + throwDz * throwDz) || 1;
        dirX = throwDx / throwDist2;
        dirZ = throwDz / throwDist2;
      }

      function doBounce() {
        if (ball !== throwBall) return;
        if (bounceIdx >= bounceHeights.length) {
          ball.position.y = 0.1;
          // ボールが ちゃぶ台の下やベッドの中で止まったら、ペットが取りに行ける所まで出す
          if (ROOM_L) {
            const lp = { x: ball.position.x, z: ball.position.z };
            const m1 = avoidTable(lp, ROOM_L.table ? ROOM_L.table.keep + 0.12 : 0);
            const m2 = avoidBed(lp, 0);
            const m3 = avoidFish(lp, ROOM_L.fish ? ROOM_L.fish.keep + 0.12 : 0);
            if (m1 || m2 || m3) { ball.position.x = lp.x; ball.position.z = lp.z; }
          }
          // バウンス後の最終位置を追跡先に反映
          const landX = ball.position.x;
          const landZ = ball.position.z;
          finalTarget.x = landX;
          finalTarget.z = landZ;
          playBallFlying = false;

          // ミハルが追いかける
          PET.targetX = (landX / 5) + 0.5;
          PET.targetY = (landZ / 5) + 0.5;
          PET.state = 'play';
          PET.stateTimer = GESTURE_SEC.play;
          PET.reaction = '❗';
          PET.reactionTimer = 1.5;

          playChaseInterval = setInterval(() => {
            if (ball !== throwBall) { clearInterval(playChaseInterval); playChaseInterval = null; return; }
            const dx = petGroup.position.x - finalTarget.x;
            const dz = petGroup.position.z - finalTarget.z;
            if (Math.abs(dx) < 0.4 && Math.abs(dz) < 0.4) {
              clearInterval(playChaseInterval);
              playChaseInterval = null;
              PET.reaction = '🎾';
              PET.reactionTimer = 1.7;
              PET.happy = Math.min(100, PET.happy + 8);
              PET.hunger = Math.max(0, PET.hunger - 3);
              if (typeof updateUI === 'function') updateUI();

              // ボールを右手に持って腕を上げる
              if (ball === throwBall && petGroup.userData.armR) {
                scene.remove(ball);
                ball.position.set(0, -0.25, 0);
                petGroup.userData.armR.add(ball);
                // ボールを床に戻すまで、右うでを上げたままにする
                // （以前は、手足を元に戻す動きにすぐ打ち消されて、上げた腕が下がっていた）
                // うでは 少し外へ開く（まっすぐ前へ上げると、ボールが鼻と口を かくしてしまう）
                petArmHold = { x: -2.2, z: 0.3 };
              }
              petJump();

              playPickupTimer = setTimeout(() => {
                playPickupTimer = null;
                // ボールを床に戻す
                if (ball === throwBall && petGroup.userData.armR) {
                  petGroup.userData.armR.remove(ball);
                  scene.add(ball);
                  ball.position.set(petGroup.position.x + 0.3, 0.1, petGroup.position.z);
                }
                petArmHold = null; // 腕は、animate が少しずつ下ろす
                playBallFlying = false;
                PET.targetX = PET.x;
                PET.targetY = PET.y;
                PET.state = 'idle';
              }, 1200);
            }
          }, 100);
          return;
        }

        const h = bounceHeights[bounceIdx];
        const dur = bounceDurations[bounceIdx];
        const drift = bounceDrifts[bounceIdx];
        const bStart = performance.now();
        const bStartX = ball.position.x;
        const bStartZ = ball.position.z;
        // 転がり先を部屋の範囲内にクランプ
        const S = ROOM_SIZE / 2 - 0.3;
        const bEndX = Math.max(-S, Math.min(S, bStartX + dirX * drift));
        const bEndZ = Math.max(-S, Math.min(S, bStartZ + dirZ * drift));
        bounceIdx++;

        function animBounce(now2) {
          if (ball !== throwBall) return;
          const bt = Math.min((now2 - bStart) / dur, 1);
          ball.position.y = 0.1 + Math.sin(bt * Math.PI) * h;
          ball.position.x = bStartX + (bEndX - bStartX) * bt;
          ball.position.z = bStartZ + (bEndZ - bStartZ) * bt;
          ball.rotation.x += 0.08;
          if (bt < 1) {
            requestAnimationFrame(animBounce);
          } else {
            ball.position.y = 0.1;
            doBounce();
          }
        }
        requestAnimationFrame(animBounce);
      }
      doBounce();
    }
  }
  requestAnimationFrame(animThrow);
}

// おやつ3D演出
// ===== おやつ =====
// ちゃぶ台（冬は こたつ）があるときは、おやつを その上に出す。ペットは自分の席まで歩いて行き、座って食べる。
// 続けて押した分は 3つまで ためておいて、1つずつ食べる。おふろ・おでかけ などで手が空いていない間は、おやつは ちゃぶ台の上で待つ。
// ちゃぶ台が無いとき（?furniture=old）は、今までどおり 手もとに出して その場で食べる（showSnackAtHand）
let snackMesh = null;        // 出ている おやつ（ケーキ）
let snackQueue = 0;          // まだ食べ終わっていない おやつ の数（いま食べている分も含む。3つまで）
let snackEatT = -1;          // 食べはじめてからの秒（-1 = 食べていない）
let snackBites = 0;          // かじった回数
let snackPop = 0;            // 出てきてからの 大きくなり具合（0〜1）
let snackSize = 1;           // かじって小さくなった 今の大きさ（1 = まるごと）
let petEatSeat = false;      // ちゃぶ台の席に座って食べている（食べ終わって立つまで）
const SNACK_BITES = [0.7, 1.4, 2.1];      // 食べはじめてから、ひとくちずつ かじる時刻（秒）
const SNACK_DONE = 2.5;                   // 1つ 食べ終わる時刻（秒）
const SNACK_LEFT = [1, 0.72, 0.42, 0.01]; // かじった回数ごとの、残りの大きさ

function snackUsesTable() { return !!(ROOM_L && ROOM_L.table && ROOM_L.seat && ROOM_L.snack); }
// ペットが、ちゃぶ台の 自分の席にいるか
function petAtTableSeat() {
  const S = ROOM_L && ROOM_L.seat;
  return !!S && !!petGroup && Math.hypot(petGroup.position.x - S.x, petGroup.position.z - S.z) < 0.08;
}

function makeSnackCake() {
  const group = new THREE.Group();
  const cake = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 0.07, 12),
    new THREE.MeshLambertMaterial({ color: 0xfff8dc })
  );
  cake.position.y = 0.035;
  group.add(cake);
  const cream = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.08, 0.03, 12),
    new THREE.MeshLambertMaterial({ color: 0xfffaf0 })
  );
  cream.position.y = 0.07;
  group.add(cream);
  const berry = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 8, 8),
    new THREE.MeshLambertMaterial({ color: 0xe74c3c })
  );
  berry.position.set(0, 0.1, 0);
  group.add(berry);
  return group;
}

// ちゃぶ台の上に、おやつを1つ出す
function spawnTableSnack() {
  const S = ROOM_L.snack;
  snackMesh = makeSnackCake();
  snackMesh.position.set(S.x, S.y, S.z);
  snackMesh.scale.setScalar(0.01);
  snackPop = 0; snackSize = 1; snackBites = 0;
  roomGroup.add(snackMesh);
  if (typeof SFX !== 'undefined') SFX.play('pop'); // 出てきたときに「ぽん」
}

function showSnack3D() {
  if (!snackUsesTable()) { showSnackAtHand(); return; }
  removePetProps(); // 本やジョウロを持っていたら、置いてから食べに行く
  snackQueue = Math.min(3, snackQueue + 1);
  if (!snackMesh) spawnTableSnack();
}

// 毎コマ: おやつが ちゃぶ台の上にある間、ペットを席へ向かわせ、着いたら座らせて、ひとくちずつ食べさせる
function updateSnack(dt) {
  if (!snackUsesTable()) return;
  // おやつの大きさ: 出てきたときに ぽん と大きくなり、かじるたびに小さくなる
  if (snackMesh) {
    snackPop = Math.min(1, snackPop + dt / 0.3);
    snackSize += (SNACK_LEFT[snackBites] - snackSize) * (1 - Math.exp(-dt * 14));
    snackMesh.scale.setScalar(Math.max(0.01, snackPop * snackPop * (3 - 2 * snackPop) * snackSize));
  }
  // 食べている途中で ほかの動き（おふろ・おでかけ など）が始まったら、食べるのを やめる。かじりかけの おやつは、そのまま待つ
  if (petEatSeat && PET.state !== 'eat') {
    petEatSeat = false;
    snackEatT = -1;
  }
  if (!snackQueue) return;
  if (snackEatT < 0) {
    // まだ食べはじめていない: 手が空いたら、席へ向かう
    if (PET.delivering || playMode || bathGroup || (typeof pettingMode !== 'undefined' && pettingMode)
        || petBedT > 0 || petKotatsuT > 0 || !petGroup.visible || performance.now() < petScriptedUntil) return;
    const S = ROOM_L.seat, atSeat = petAtTableSeat();
    if (PET.state === 'idle' || PET.state === 'wander') {
      if (!atSeat) { PET.targetX = S.x / 5 + 0.5; PET.targetY = S.z / 5 + 0.5; return; }
    } else if (!(PET.state === 'sitting' && atSeat)) {
      return; // のび・はねる などの途中は、終わるのを待つ
    }
    // 席に着いた（か、もう座っていた）: ちゃぶ台に向かって座り、食べはじめる
    petGroup.position.x = S.x;
    petGroup.position.z = S.z;
    PET.x = PET.targetX = S.x / 5 + 0.5;
    PET.y = PET.targetY = S.z / 5 + 0.5;
    petLastX = S.x; petLastZ = S.z;
    petYawTarget = Math.atan2(ROOM_L.table.x - S.x, ROOM_L.table.z - S.z);
    PET.state = 'eat';
    PET.stateTimer = SNACK_DONE + 0.5;
    PET.reaction = '😋';
    PET.reactionTimer = 1.5;
    petEatSeat = true;
    snackEatT = 0;
    return;
  }
  // 食べている: ひとくちずつ かじる（最初の ひとくち で「もぐもぐ」）
  snackEatT += dt;
  PET.stateTimer = Math.max(PET.stateTimer, 0.5); // 食べ終わるまで、座ったままでいる
  let bites = 0;
  for (let i = 0; i < SNACK_BITES.length; i++) if (snackEatT >= SNACK_BITES[i]) bites++;
  if (bites > snackBites) {
    snackBites = bites;
    if (bites === 1 && typeof SFX !== 'undefined') SFX.play('munch');
  }
  if (snackEatT >= SNACK_DONE) {
    if (snackMesh) { roomGroup.remove(snackMesh); snackMesh = null; }
    snackQueue--;
    if (snackQueue > 0) {
      // 続けて もらっていたら、次の おやつが出て、そのまま食べる
      spawnTableSnack();
      snackEatT = 0.25;
    } else {
      // 食べ終わった: よろこんで、少し座ってから立つ
      snackEatT = -1;
      PET.reaction = '💕';
      PET.reactionTimer = 2;
      PET.stateTimer = 1.2;
    }
  }
}

// ちゃぶ台が無いとき: ペットの手もとに おやつを出して、その場で食べる
function showSnackAtHand() {
  if (snackMesh) { petGroup.remove(snackMesh); snackMesh = null; }

  // ペットをカメラ方向（正面）に向ける
  const faceAngle = Math.atan2(
    camera.position.x - petGroup.position.x,
    camera.position.z - petGroup.position.z
  );
  petYawTarget = faceAngle; // パッと向かず、向き直る
  // 移動を止めて正面を維持
  PET.targetX = PET.x;
  PET.targetY = PET.y;

  // ケーキをペットの手の横に配置（petGroupの子として追加）
  const group = makeSnackCake();

  // 手の横（右手の位置）に配置
  group.position.set(0.4, 0.45, 0.15);
  group.scale.set(0.01, 0.01, 0.01);
  petGroup.add(group);
  snackMesh = group;
  // おやつの音: 出てきたときに「ぽん」、食べるときに「もぐもぐ」
  if (typeof SFX !== 'undefined') SFX.play('pop');

  // ポップアニメーション
  const startTime = performance.now();
  function animateSnack(now) {
    const t = (now - startTime) / 300;
    if (t < 1) {
      const s = t * t * (3 - 2 * t);
      group.scale.set(s, s, s);
      requestAnimationFrame(animateSnack);
    } else {
      group.scale.set(1, 1, 1);
      // 食べるアニメーション（2秒後に縮小して消える＋ジャンプ）
      setTimeout(() => {
        if (typeof SFX !== 'undefined') SFX.play('munch');
        const eatStart = performance.now();
        function eatAnim(now2) {
          const et = Math.min((now2 - eatStart) / 400, 1);
          const s = 1 - et;
          group.scale.set(s, s, s);
          // 口に近づける
          group.position.y = 0.45 + et * 0.15;
          group.position.x = 0.4 - et * 0.3;
          if (et < 1) {
            requestAnimationFrame(eatAnim);
          } else {
            petGroup.remove(group);
            snackMesh = null;
            // 喜びリアクション
            PET.reaction = '💕';
            PET.reactionTimer = 2;
            petJump();
          }
        }
        requestAnimationFrame(eatAnim);
      }, 1500);
    }
  }
  requestAnimationFrame(animateSnack);
}

// ===== 手紙を封筒に入れる =====
// 封筒。正面は +z。ふた（flap）は上のふちで折れる（0 = 閉じている 〜 -π = 上へ開いている）。
// 自分のペットが封筒に入れる所でも、届けに来たペットが持っている手紙でも、同じ封筒を使う
const ENVELOPE_W = 0.36, ENVELOPE_H = 0.24;
function makeEnvelope() {
  const W = ENVELOPE_W / 2, H = ENVELOPE_H / 2;
  const mat = (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const flat = (points, color) => {
    const shape = new THREE.Shape();
    points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    return new THREE.Mesh(new THREE.ShapeGeometry(shape), mat(color));
  };
  const g = new THREE.Group();
  g.add(flat([[-W, -H], [W, -H], [W, H], [-W, H]], 0xc97790)); // うしろの紙
  const pocket = flat([[-W, -H], [W, -H], [W, H], [0, -H * 0.1], [-W, H]], 0xf2a0b8); // 前の紙（V字に あいている）。白いおなかの前でも見えるように、桃色にする
  pocket.position.z = 0.014;
  g.add(pocket);
  const flap = new THREE.Group();
  flap.position.set(0, H, 0.018);
  flap.add(flat([[-W, 0], [W, 0], [0, -H * 1.2]], 0xe47a99));
  g.add(flap);
  // ハートのシール（ふたの先を とめる）
  const r = 0.042, heart = new THREE.Shape();
  heart.moveTo(0, -r);
  heart.bezierCurveTo(-r * 1.9, r * 0.2, -r * 0.9, r * 1.5, 0, r * 0.55);
  heart.bezierCurveTo(r * 0.9, r * 1.5, r * 1.9, r * 0.2, 0, -r);
  const seal = new THREE.Mesh(new THREE.ShapeGeometry(heart), mat(0xc4122f));
  seal.position.set(0, -H * 0.12, 0.026);
  g.add(seal);
  g.userData = { flap, seal };
  return g;
}
// 便せん（文が書いてあるように、線を引いておく）
function makeLetterPaper() {
  const g = new THREE.Group();
  const w = ENVELOPE_W * 0.84, h = ENVELOPE_H * 0.86;
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide })));
  [0.82, 0.7, 0.78, 0.45].forEach((len, i) => {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(w * len, 0.012), new THREE.MeshBasicMaterial({ color: 0x8a94ad }));
    line.position.set(-w * (0.42 - len / 2), h * (0.3 - i * 0.2), 0.002);
    g.add(line);
  });
  return g;
}

// 自分のペットが、書いた手紙を封筒に入れて、ハートのシールで とめる。できあがった封筒は、手に持ったままにする（letterMesh）。
// 書いた文が ペットの手に渡ったことを、見て分かるようにするため。長く待たせないよう、2.4秒で終える
const PACK_SEC = 2.4;
const PACK_SPOT = { x: -1.0, z: 0.1 }; // ちゃぶ台のかげにならず、ドアへ行く途中の、床があいている所
let letterMesh = null;
function packLetter(done) {
  const env = makeEnvelope(), { flap, seal } = env.userData;
  const paper = makeLetterPaper();
  env.add(paper);
  env.position.set(0, 0.40, 0.42);
  env.rotation.x = -0.35; // 上から見ているので、少し上へ向ける
  env.scale.setScalar(0.001);
  flap.rotation.x = -Math.PI * 0.95;
  seal.visible = false;
  petGroup.add(env);
  letterMesh = env;
  // その場で止まって、こちらを向く
  PET.targetX = petGroup.position.x / 5 + 0.5;
  PET.targetY = petGroup.position.z / 5 + 0.5;
  petCarry = 'pack';
  const part = (t, from, to) => { const k = clamp01((t - from) / (to - from)); return k * k * (3 - 2 * k); };
  const t0 = performance.now();
  let popped = false, sealed = false;
  function step(now) {
    if (letterMesh !== env) return; // 途中で片づけられた
    const t = (now - t0) / 1000;
    if (t < 0.5) petYawTarget = Math.atan2(camera.position.x - petGroup.position.x, camera.position.z - petGroup.position.z);
    // 0.15秒〜: 封筒が ぽんと出る（ふたは開いている）
    const open = clamp01((t - 0.15) / 0.25);
    env.scale.setScalar(Math.max(0.001, open < 1 ? open * (1 + 0.35 * Math.sin(open * Math.PI)) : 1));
    if (!popped && t > 0.15) { popped = true; if (typeof SFX !== 'undefined') SFX.play('pop'); }
    // 0.3〜1.05秒: 便せんが、画面の右上（メールを書いた方）から ひらひら飛んでくる → 1.1〜1.5秒: 封筒に入る
    const fly = part(t, 0.3, 1.05), into = part(t, 1.1, 1.5);
    paper.visible = t > 0.3;
    paper.position.set(1.7 * (1 - fly), 0.27 * (1 - into) + 1.0 * (1 - fly), 0.007 + 0.35 * (1 - fly));
    paper.rotation.set(Math.sin(t * 9) * 0.5 * (1 - fly), Math.sin(t * 7) * 0.7 * (1 - fly), Math.sin(t * 8) * 0.35 * (1 - fly));
    // 1.5〜1.75秒: ふたを閉じる → 1.8秒: ハートのシールを ぺたっ
    flap.rotation.x = -Math.PI * 0.95 * (1 - part(t, 1.5, 1.75));
    if (t > 1.8) {
      seal.visible = true;
      seal.scale.setScalar(1 + 1.6 * (1 - clamp01((t - 1.8) / 0.14)));
      petAdd.y = Math.sin(clamp01((t - 1.92) / 0.3) * Math.PI) * 0.12; // できた、と 小さくはねる
      if (!sealed) {
        sealed = true;
        PET.reaction = '💌';
        PET.reactionTimer = 1.4;
        if (typeof SFX !== 'undefined') SFX.play('pop');
      }
    }
    if (t < PACK_SEC) { requestAnimationFrame(step); return; }
    petAdd.y = 0;
    env.remove(paper); // もう封筒の中で見えない
    petCarry = 'walk';
    done();
  }
  requestAnimationFrame(step);
}

// 配達3D演出: ペットが手紙を封筒に入れて、ドアに歩いて出ていく
function deliveryWalkToDoor(callback) {
  petLeaveBedNow(); // ベッドで眠っていたら、起きてから届けに行く
  removePetProps(); // 読んでいた本などは置く
  goPackSpot(() => packLetter(() => walkOutWithLetter(callback)));
}
// 封筒に入れるところが よく見えるように、立ち上がるのを待つ。ちゃぶ台の向こうにいるときは、かげにならない所まで出てくる
function goPackSpot(done) {
  const p = petGroup.position, t = ROOM_L && ROOM_L.table;
  let x = p.x, z = p.z;
  if (t && Math.hypot(p.x - t.x, p.z - t.z) < t.keep + 0.5
      && (p.x - t.x) * (camera.position.x - t.x) + (p.z - t.z) * (camera.position.z - t.z) < 0) {
    x = PACK_SPOT.x; z = PACK_SPOT.z;
  }
  PET.targetX = x / 5 + 0.5;
  PET.targetY = z / 5 + 0.5;
  const begun = performance.now();
  const timer = setInterval(() => {
    const up = Math.abs(petPose.rx) + Math.abs(petPose.rz) + Math.abs(petPose.lLx) * 0.5 < 0.25;
    const there = Math.hypot(p.x - x, p.z - z) < 0.12;
    if ((up && there) || performance.now() - begun > 2500) { clearInterval(timer); done(); }
  }, 50);
}
function walkOutWithLetter(callback) {
  // ドアの位置（左の壁、z=0.5）
  const doorX = -ROOM_SIZE / 2 + 0.3;
  const doorZ = 0.5;
  PET.targetX = (doorX / 5) + 0.5;
  PET.targetY = (doorZ / 5) + 0.5;

  // ドアに到着したら消える
  const checkArrival = setInterval(() => {
    const dx = petGroup.position.x - doorX;
    const dz = petGroup.position.z - doorZ;
    if (Math.abs(dx) < 0.3 && Math.abs(dz) < 0.3) {
      clearInterval(checkArrival);
      // ドアを開ける→猫が壁の向こうに歩いて出ていく→ドアを閉める
      animateDoor(true, () => {
        // 壁の向こうに歩いていく
        const exitX = -ROOM_SIZE / 2 - 1.5;
        const startTime = performance.now();
        const startX = petGroup.position.x;
        const duration = 800;
        // ドアを出る間は、この処理がペットを運ぶ（animate は自分で歩かせず、運ばれる向きに合わせて足を動かす）
        petMarkScripted(1.2);
        function walkOut(now) {
          const t = Math.min((now - startTime) / duration, 1);
          petGroup.position.x = startX + (exitX - startX) * t;
          if (t < 1) {
            requestAnimationFrame(walkOut);
          } else {
            petMarkScripted(0);
            petGroup.visible = false;
            petGroup.position.x = startX;
            if (letterMesh) { petGroup.remove(letterMesh); letterMesh = null; }
            petCarry = '';
            animateDoor(false, () => {
              if (callback) callback();
            });
          }
        }
        requestAnimationFrame(walkOut);
      });
    }
  }, 100);
}

// 配達から帰ってくる演出
function deliveryReturn() {
  const doorX = -ROOM_SIZE / 2 + 0.3;
  const doorZ = 0.5;
  const outsideX = -ROOM_SIZE / 2 - 1.5;

  // 壁の外からスタート
  petGroup.position.set(outsideX, 0, doorZ);
  petGroup.scale.set(1, 1, 1);
  petGroup.visible = true;
  // 部屋に入るまでは、この処理がペットを運ぶ（animate は自分で歩かせない）。入る向きを向かせておく
  petMarkScripted(2.0);
  petYawTarget = Math.PI / 2;
  petGroup.rotation.y = Math.PI / 2;
  resetPetPose(true);

  // ドアを開ける
  animateDoor(true, () => {
    // 部屋の中に歩いて入ってくる
    const startTime = performance.now();
    const duration = 800;
    function walkIn(now) {
      const t = Math.min((now - startTime) / duration, 1);
      petGroup.position.x = outsideX + (doorX - outsideX) * t;
      if (t < 1) {
        requestAnimationFrame(walkIn);
      } else {
        petMarkScripted(0);
        // ドアを閉める
        animateDoor(false, () => {
          // 部屋の中央に戻る
          PET.targetX = 0.5;
          PET.targetY = 0.6;
          petJump();
        });
      }
    }
    requestAnimationFrame(walkIn);
  });
}

// なでなでゴロン演出（仰向けでジタバタ）
let pettingAnim = false;
function petRollOver() {
  if (!petGroup || pettingAnim) return;
  pettingAnim = true;
  const startTime = performance.now();
  const duration = 2500;

  // 傾きと高さは petAdd に足す（animate が、ふだんの姿勢にこの分を足して描く）
  function tick(now) {
    const t = (now - startTime) / duration;
    if (t >= 1) {
      // 元に戻す
      petAdd.rx = 0;
      petAdd.rz = 0;
      petAdd.y = 0;
      pettingAnim = false;
      return;
    }

    if (t < 0.15) {
      // ゴロンと倒れる（X軸回転で仰向けに）
      const p = t / 0.15;
      petAdd.rx = p * (-Math.PI / 2.2);
      petAdd.y = p * 0.05;
    } else if (t < 0.85) {
      // ジタバタ（手足をバタバタ＝Z軸で左右に揺れる）
      const jt = (t - 0.15) / 0.7;
      petAdd.rx = -Math.PI / 2.2;
      petAdd.rz = Math.sin(jt * Math.PI * 8) * 0.25;
      petAdd.y = 0.05 + Math.sin(jt * Math.PI * 6) * 0.02;
    } else {
      // 起き上がる
      const p = (t - 0.85) / 0.15;
      petAdd.rx = -Math.PI / 2.2 * (1 - p);
      petAdd.rz = 0;
      petAdd.y = 0.05 * (1 - p);
    }

    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// 嬉しいジャンプ演出
function petJump() {
  if (!petGroup) return;
  const startTime = performance.now();
  // 跳ぶ高さは petAdd.y に足す（animate が、ふだんの高さにこの分を足して描く）
  function animJump(now) {
    const t = (now - startTime) / 500;
    if (t < 1) {
      petAdd.y = Math.sin(t * Math.PI) * 0.4;
      requestAnimationFrame(animJump);
    } else {
      petAdd.y = 0;
      // 2回目の小ジャンプ
      const start2 = performance.now();
      function animJump2(now2) {
        const t2 = (now2 - start2) / 350;
        if (t2 < 1) {
          petAdd.y = Math.sin(t2 * Math.PI) * 0.2;
          requestAnimationFrame(animJump2);
        } else {
          petAdd.y = 0;
        }
      }
      requestAnimationFrame(animJump2);
    }
  }
  requestAnimationFrame(animJump);
}


// ===== 訪問ペット演出 =====
// 相手のペットが部屋に入ってきて、自分のペットとじゃれ合って、帰っていく

let visitorGroup = null;
let visitorAnimating = false;
let visitorStaying = false; // 手紙を渡したあと、しばらく部屋で一緒に過ごす

// ── 届けに来たペットを かわいがる ──
// いる間は、左上に「だれが来ているか」と「なでる・おやつ」のボタンを出す。ペットを じかに押しても なでられる。
// かわいがると、おとなりが よろこび、送り主へ知らせが届く（mail.js の sendCare）。1回の訪問で、なでる・おやつ は1回ずつ。
let visitorInfo = null;                          // いま来ているペットの送り主 { uid, ownerName, petName }
let visitorCare = { pet: false, snack: false };  // この訪問で、もう したこと
let visitorCareKind = '';                        // いま よろこんでいる わけ（pet / snack）
let visitorCareUntil = 0;                        // よろこぶ動きを終える時刻
let visitorBubble = null;                        // おとなりの頭の上に出す絵文字
let visitorSnack = null;                         // おとなりに あげた、ちゃぶ台の上の おやつ { mesh, t, bites, pop, size }

function showVisitorCard() {
  const card = document.getElementById('visitorCard');
  if (!card || !visitorInfo || !visitorInfo.uid) return;
  const owner = visitorInfo.ownerName ? visitorInfo.ownerName + 'さんの ' : '';
  document.getElementById('visitorCardName').textContent = owner + (visitorInfo.petName || 'おともだち') + 'が きているよ';
  updateVisitorCard();
  card.classList.add('show');
  placeZoomBtn(); // 札が出ると、「もどる」の場所が変わることがある
}
function updateVisitorCard() {
  [['pet', 'visitorPetBtn', 'なでる', 'なでたよ'], ['snack', 'visitorSnackBtn', 'おやつ', 'あげたよ']].forEach(([kind, id, before, after]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.disabled = visitorCare[kind];
    btn.querySelector('.label').textContent = visitorCare[kind] ? after : before;
  });
  // 持ってきた手紙を、その場で読むボタン（スマホでは、メールの画面に切りかえなくても読める）
  const readBtn = document.getElementById('visitorReadBtn');
  if (readBtn && typeof visitUnread === 'function') {
    const left = visitUnread().length;
    readBtn.disabled = left === 0;
    readBtn.querySelector('.label').textContent = left ? 'よむ' : 'よんだよ';
  }
  placeZoomBtn(); // ボタンの文字（なでる → なでたよ）で 札の幅が変わる
}
function hideVisitorCard() {
  const card = document.getElementById('visitorCard');
  if (card) card.classList.remove('show');
  placeZoomBtn();
}

// 届けに来たペットを かわいがる。kind: 'pet' = なでる / 'snack' = おやつをあげる
function careVisitor(kind) {
  if (!visitorGroup || !visitorStaying || !visitorInfo || !visitorInfo.uid || visitorCare[kind]) return;
  visitorCare[kind] = true;
  const snack = kind === 'snack';
  // ちゃぶ台（冬は こたつ）があるときは、おやつを その上の おとなりの席の前に出す。おとなりは 席へ行って、座って食べる
  const onTable = snack && snackUsesTable() && !!ROOM_L.vSeat;
  visitorCareKind = onTable ? 'cheer' : kind;   // cheer = おやつが出たのを見て、はずんで よろこぶ（食べるのは 席に着いてから）
  visitorCareUntil = performance.now() + (onTable ? 1100 : snack ? 2600 : 1800);
  visitorBubble = snack ? '😋' : '💗';
  if (onTable) spawnVisitorTableSnack();
  else if (snack) spawnVisitorSnack();
  else if (typeof SFX !== 'undefined') SFX.play('pop');
  const name = visitorInfo.petName || 'おともだち';
  showToast(snack ? name + 'に おやつを あげたよ！' : name + 'を なでたよ！');
  if (typeof noteEvent === 'function') noteEvent(snack ? 'careGaveSnack' : 'careGavePet', { pet: name });
  if (typeof sendCare === 'function') sendCare(kind, visitorInfo); // 送り主へ知らせる
  updateVisitorCard();
}

// ちゃぶ台の上の、おとなりの席の前に、おやつ（ケーキ）を出す。食べるところは animate の おとなりの所で動かす
function spawnVisitorTableSnack() {
  const t = ROOM_L.table, V = ROOM_L.vSeat, d = Math.hypot(V.x - t.x, V.z - t.z) || 1;
  const mesh = makeSnackCake();
  mesh.position.set(t.x + (V.x - t.x) / d * 0.30, ROOM_L.snack.y, t.z + (V.z - t.z) / d * 0.30);
  mesh.scale.setScalar(0.01);
  roomGroup.add(mesh);
  visitorSnack = { mesh, t: -1, bites: 0, pop: 0, size: 1 }; // t = 食べはじめてからの秒（-1 = まだ 席へ向かっている）
  if (typeof SFX !== 'undefined') SFX.play('pop');
}
function removeVisitorSnack() {
  if (visitorSnack) { roomGroup.remove(visitorSnack.mesh); visitorSnack = null; }
}

// ちゃぶ台が無いとき: おとなりの手もとに、おやつ（ケーキ）を出す。食べおわったら消す
function spawnVisitorSnack() {
  const group = new THREE.Group();
  const cake = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.07, 12), new THREE.MeshLambertMaterial({ color: 0xfff8dc }));
  cake.position.y = 0.035; group.add(cake);
  const cream = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.03, 12), new THREE.MeshLambertMaterial({ color: 0xfffaf0 }));
  cream.position.y = 0.07; group.add(cream);
  const berry = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshLambertMaterial({ color: 0xe74c3c }));
  berry.position.y = 0.1; group.add(berry);
  group.position.set(0.4, 0.45, 0.15);
  const owner = visitorGroup;
  owner.add(group);
  if (typeof SFX !== 'undefined') { SFX.play('pop'); setTimeout(() => SFX.play('munch'), 500); }
  const t0 = performance.now();
  (function grow(now) { // ぽんと出て、食べおわるころに小さくなって消える
    const t = (now - t0) / 1000;
    const s = t < 0.3 ? t / 0.3 : t > 2.0 ? Math.max(0, 1 - (t - 2.0) / 0.4) : 1;
    group.scale.setScalar(Math.max(0.01, s));
    if (t < 2.4) requestAnimationFrame(grow); else owner.remove(group);
  })(t0);
}

// 画面で押した所が、その物（obj）に当たっているか
function hitObject(e, obj) {
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(mouse, camera);
  return ray.intersectObject(obj, true).length > 0;
}
// 画面で押した所が、届けに来たペットに当たっているか
function hitVisitor(e) { return hitObject(e, visitorGroup); }

// おとなりの頭の上に、よろこんでいる絵文字を出す
function updateVisitorBubble() {
  const el = document.getElementById('visitorReaction');
  if (!el) return;
  if (!visitorGroup || !visitorBubble || performance.now() > visitorCareUntil) { el.classList.remove('show'); return; }
  if (el.textContent !== visitorBubble) el.textContent = visitorBubble;
  const head = visitorGroup.userData.head;
  if (head) head.getWorldPosition(reactionPos); else { reactionPos.copy(visitorGroup.position); reactionPos.y += 0.75; }
  reactionPos.y += 0.5;
  reactionPos.project(camera);
  const x = Math.max(22, Math.min(roomW - 22, (reactionPos.x * 0.5 + 0.5) * roomW));
  const y = (-reactionPos.y * 0.5 + 0.5) * roomH;
  el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + Math.max(bubbleMinY(x, 18), y).toFixed(1) + 'px) translate(-50%, -100%)';
  el.classList.add('show');
}

// 手紙（訪問ペットが持ってくる）
// ===== おとなりとの おしゃべり =====
// 届けに来たペットが部屋にいる間、ふたりが近くにいるときに、頭の上へ 点だけの吹き出しを かわりばんこに出す。
// 何を話しているかは読めない（点が 1つずつ ともり、終わりに ？ ！ ♪ が付くことがある）
let petTalk = null;          // いまの おしゃべり { who: 'pet' か 'visitor', left: 残りの ひとこと の数, t: この ひとこと が出てからの秒, mark: 終わりの記号 }
let petTalkWait = 4;         // 次の おしゃべり を始めるまでの秒
const TALK_LINE_SEC = 1.5;   // ひとこと を出しておく秒
const TALK_GAP_SEC = 0.35;   // ひとこと と ひとこと の間の秒
const TALK_MARKS = ['', '', '？', '！', '♪'];

// いま、おしゃべり できるか: おとなりが部屋にいて、ふたりが近く、自分のペットが 立っている・座っている・金魚を のぞいている とき
// （歩いている・眠っている・本を読んでいる・はねている・おふろ・ボール遊び・なでている間は、話さない）
function petCanTalk() {
  if (!visitorGroup || !visitorStaying || !petGroup || !petGroup.visible || typeof PET === 'undefined' || PET.delivering) return false;
  if (playMode || bathGroup || (typeof pettingMode !== 'undefined' && pettingMode)) return false;
  if (PET.state !== 'idle' && PET.state !== 'sitting' && PET.state !== 'fish') return false;
  return Math.hypot(visitorGroup.position.x - petGroup.position.x, visitorGroup.position.z - petGroup.position.z) < 1.7;
}

// 吹き出しを、そのペットの頭の上に置く（on が false なら消す）。点は 0.2秒ごとに 1つずつ ともす
function placePetTalk(el, group, on) {
  if (!on) { el.classList.remove('show'); return; }
  const lit = Math.min(3, Math.floor(petTalk.t / 0.2) + 1) + (petTalk.t > 0.75 ? 1 : 0); // ともす数（4 = 終わりの記号まで）
  const key = lit + petTalk.mark;
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    const mark = el.lastElementChild;
    if (mark.textContent !== petTalk.mark) mark.textContent = petTalk.mark;
    for (let i = 0; i < 4; i++) el.children[i].classList.toggle('on', i < lit);
  }
  const head = group.userData.head;
  if (head) head.getWorldPosition(reactionPos); else { reactionPos.copy(group.position); reactionPos.y += 0.75; }
  reactionPos.y += 0.5;
  reactionPos.project(camera);
  const x = Math.max(40, Math.min(roomW - 40, (reactionPos.x * 0.5 + 0.5) * roomW));
  const y = (-reactionPos.y * 0.5 + 0.5) * roomH - 6;
  el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + Math.max(bubbleMinY(x, 40), y).toFixed(1) + 'px) translate(-50%, -100%)';
  el.classList.add('show');
}

function updatePetTalk(dt) {
  const elP = document.getElementById('petTalk'), elV = document.getElementById('visitorTalk');
  if (!elP || !elV) return;
  if (!petCanTalk()) {
    // 話せなくなったら、吹き出しを消す。また話せるようになったら（歩いて着いた・座った・金魚ばちの前に立った）、1.2秒後に話しはじめる
    petTalk = null;
    petTalkWait = 1.2;
    elP.classList.remove('show'); elV.classList.remove('show');
    return;
  }
  if (!petTalk) {
    petTalkWait -= dt;
    if (petTalkWait > 0) { elP.classList.remove('show'); elV.classList.remove('show'); return; }
    // 2〜4回 ひとこと ずつ、かわりばんこに話す。どちらから話しはじめるかは、くじ
    petTalk = { who: Math.random() < 0.5 ? 'pet' : 'visitor', left: 2 + Math.floor(Math.random() * 3), t: 0, mark: TALK_MARKS[Math.floor(Math.random() * TALK_MARKS.length)] };
  } else {
    petTalk.t += dt;
    if (petTalk.t >= TALK_LINE_SEC + TALK_GAP_SEC) {
      petTalk.left--;
      if (petTalk.left <= 0) {
        petTalk = null;
        petTalkWait = 2.5 + Math.random() * 3; // 次の おしゃべり までの間
        elP.classList.remove('show'); elV.classList.remove('show');
        return;
      }
      petTalk.who = petTalk.who === 'pet' ? 'visitor' : 'pet';
      petTalk.t = 0;
      petTalk.mark = TALK_MARKS[Math.floor(Math.random() * TALK_MARKS.length)];
    }
  }
  // 気持ちの絵文字が出ている間は、そのペットの吹き出しは出さない（頭の上で重なるため）
  const showing = petTalk.t < TALK_LINE_SEC;
  placePetTalk(elP, petGroup, showing && petTalk.who === 'pet' && !PET.reaction);
  placePetTalk(elV, visitorGroup, showing && petTalk.who === 'visitor' && !(visitorBubble && performance.now() <= visitorCareUntil));
}

// ===== 窓の外を通る、ほかの人のペット =====
// 同じURLの だれかが メールを届けに出ると（mail.js が知らせる）、そのペットが 手紙を持って、窓の外を 右から左へ 小走りで通る。
// ペットは、部屋のペットと同じ形を 小さな別の絵（passerGL）に描いて、窓の景色（window_view.js）の中に かさねる。
// 自分あてのメールなら、通りすぎた あとに ドアから入ってくる（届け先には、出てから 4秒後に着く。pet.js の DELIVER_ARRIVE_MS）
const PASSER_SEC = 3.8;      // 窓を通り抜けるのに かかる秒
const PASSER_PX = 256;       // ペットを描く絵の大きさ（たて・よこ）
const PASSER_SIZE = 215;     // 景色の絵（512×366）の中での、その絵の大きさ
let passerQueue = [];        // これから通るペット { color, animal, dir }（3匹まで。dir は 走る向き: 1 = 右へ / -1 = 左へ）
let passer = null;           // いま通っているペット { group, t, dir }
let passerGL = null;         // ペットを描く道具 { renderer, scene, camera, amb, sun }

// ドアは部屋の左にあるので、走る向きを分ける。
// ・ほかの人のペット: ドアへ向かって来るので、右から左へ
// ・自分のペット（own が true）: ドアから出て、家の横を回って出かけるので、左から右へ。順番も、いちばん前に入れる
function queueWindowPasser(color, animal, own) {
  if (!windowSky || !windowSky.material.map || typeof WINDOW_VIEW === 'undefined' || (passerQueue.length >= 3 && !own)) return false;
  passerQueue[own ? 'unshift' : 'push']({ color: color || '#ffb347', animal: animal || 'bear', dir: own ? 1 : -1 });
  return true;
}

function startWindowPasser(next) {
  if (!passerGL) {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(PASSER_PX, PASSER_PX, false);
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 0.8, 3.1);
    camera.lookAt(0, 0.56, 0);
    const amb = new THREE.AmbientLight(0xffffff, 0.78);
    const sun = new THREE.DirectionalLight(0xffffff, 0.55);
    sun.position.set(-1.5, 3, 2.5);
    scene.add(amb); scene.add(sun);
    passerGL = { renderer, scene, camera, amb, sun };
  }
  const px = windowLook ? PASSER_PX * 2 : PASSER_PX; // 窓の外を大きく見ている間は、細かく描く
  if (passerGL.renderer.domElement.width !== px) passerGL.renderer.setSize(px, px, false);
  const g = buildVisitorPet(next.color, next.animal);
  g.rotation.y = next.dir * 1.0; // 進む方（1 = 右 / -1 = 左）を向く（顔が見えるよう、少し こちらを向く）
  if (g.userData.letter) { // 手紙を こちらへ向けて、遠くからでも見える大きさにする
    g.userData.letter.rotation.y = next.dir * -0.9;
    g.userData.letter.scale.setScalar(0.85);
    g.userData.letter.position.y = 0.45;
  }
  passerGL.scene.add(g);
  passer = { group: g, t: 0, dir: next.dir };
  WINDOW_VIEW.layer = drawWindowPasser;
}

function updateWindowPasser(dt) {
  if (!passer) {
    if (!passerQueue.length) return;
    try { startWindowPasser(passerQueue.shift()); } catch (e) { passerQueue = []; passer = null; return; } // 絵を用意できない端末では、通らせない
  }
  passer.t += dt;
  if (passer.t >= PASSER_SEC) {
    passerGL.scene.remove(passer.group);
    passer.group.traverse((o) => { if (o.material && o.material.dispose) o.material.dispose(); });
    passer = null;
    if (!passerQueue.length) WINDOW_VIEW.layer = null;
    return;
  }
  // 小走りの動き: 足を交互に振り、1歩ごとに はずんで、左右に少し ゆれる
  const u = passer.group.userData, ph = passer.t * 11;
  if (u.legL) { u.legL.rotation.x = Math.sin(ph) * 0.6; u.legR.rotation.x = -Math.sin(ph) * 0.6; }
  passer.group.position.y = Math.abs(Math.sin(ph)) * 0.06;
  passer.group.rotation.z = Math.sin(ph) * 0.04;
  if (u.tailJoint) swayPetTail(u.tailJoint, u.tailType, passer.t * 6, true);
  // 外の明るさに合わせる（夜は暗くする）
  const info = WINDOW_VIEW.info(), dark = info ? info.dark : 0;
  passerGL.amb.intensity = 0.78 * (1 - 0.62 * dark);
  passerGL.sun.intensity = 0.55 * (1 - 0.8 * dark);
  passerGL.renderer.render(passerGL.scene, passerGL.camera);
}

// 景色の絵の中に、通っているペットを描く（window_view.js が、家と木を描いた あとに呼ぶ）
function drawWindowPasser(ctx, W, H) {
  if (!passer || !passerGL) return;
  const k = passer.t / PASSER_SEC;
  const way = k * (W + PASSER_SIZE + 20);
  const x = passer.dir > 0 ? way - PASSER_SIZE - 10 : W + 10 - way; // 自分のペットは 左の外から右の外へ、ほかの人のペットは 右の外から左の外へ
  const feet = H * 0.95;                          // 足もとの高さ（窓の下の ふちの近く）
  ctx.fillStyle = 'rgba(40,50,80,0.16)';          // 足もとの かげ
  ctx.beginPath(); ctx.ellipse(x + PASSER_SIZE / 2, feet, PASSER_SIZE * 0.2, PASSER_SIZE * 0.045, 0, 0, Math.PI * 2); ctx.fill();
  ctx.drawImage(passerGL.renderer.domElement, x, feet - PASSER_SIZE * 0.837, PASSER_SIZE, PASSER_SIZE);
}

function makeVisitorLetter() {
  const letter = makeEnvelope(); // 送り主の部屋で封をしたのと同じ封筒
  letter.scale.setScalar(0.5);
  letter.position.set(0, 0.55, 0.25);
  return letter;
}

function buildVisitorPet(hexColor, animal) {
  const group = new THREE.Group();
  const c = parseInt(hexColor.replace('#', ''), 16) || 0xffb347;
  // 送り主のどうぶつに CadKit で作った形があれば、その形で来る（クマ・ネコ・イヌ）
  // （どうぶつが分からない古いメールは クマで来る。形のデータを読み込めなかったときは、下の今までの形で来る）
  const built = buildPetFromModel(group, animal || 'bear', c);
  if (built) {
    group.userData.head = built.head;
    group.userData.legL = built.legL; // ちゃぶ台に座るとき、足を前へのばす
    group.userData.legR = built.legR;
    if (built.tail) { group.userData.tailJoint = built.tail; group.userData.tailType = animal; } // 部屋にいる間、しっぽを ゆらす
    group.userData.armL = built.armL; // おやつを食べるとき、両手を前へ出す
    group.userData.armR = built.armR;
    // 自分のペットと同じく、腕を少し開いて立つ（もちは腕が長いので開きは小さめ）
    const armRest = built.armRestZ || 0.35;
    built.armL.rotation.z = -armRest;
    built.armR.rotation.z = armRest;
    group.userData.letter = makeVisitorLetter();
    group.add(group.userData.letter);
    return group;
  }
  const r = (c >> 16) & 0xff, g = (c >> 8) & 0xff, b = c & 0xff;
  const dark = ((Math.max(0, r - 30)) << 16) | ((Math.max(0, g - 30)) << 8) | Math.max(0, b - 30);
  const main = new THREE.MeshLambertMaterial({ color: c });
  const darkM = new THREE.MeshLambertMaterial({ color: dark });
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const blk = new THREE.MeshLambertMaterial({ color: 0x333333 });
  const noseMat = new THREE.MeshLambertMaterial({ color: 0xe91e63 });

  // 体
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), main);
  body.position.y = 0.35; body.scale.set(1, 0.85, 0.9); body.castShadow = true; group.add(body);
  // おなか
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), white);
  belly.position.set(0, 0.33, 0.1); belly.scale.set(0.8, 0.75, 0.5); group.add(belly);
  // 頭
  const headG = new THREE.Group(); headG.position.y = 0.75;
  headG.add(new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), main));
  // マズル
  const mz = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), white);
  mz.position.set(0, -0.08, 0.22); mz.scale.set(1, 0.7, 0.8); headG.add(mz);
  // 耳
  const eL = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), main); eL.position.set(-0.22, 0.25, 0); headG.add(eL);
  const eR = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), main); eR.position.set(0.22, 0.25, 0); headG.add(eR);
  const earInM = new THREE.MeshLambertMaterial({ color: 0xffe0e6 }); // 耳の内側は白っぽいピンク
  const earInL2 = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), earInM); earInL2.position.set(-0.22, 0.25, 0.05); headG.add(earInL2);
  const earInR2 = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), earInM); earInR2.position.set(0.22, 0.25, 0.05); headG.add(earInR2);
  // 目
  const eyeW = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const wL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), eyeW); wL.position.set(-0.1, 0.03, 0.27); wL.scale.set(0.7, 1.1, 0.25); headG.add(wL);
  const wR = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), eyeW); wR.position.set(0.1, 0.03, 0.27); wR.scale.set(0.7, 1.1, 0.25); headG.add(wR);
  const bL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), blk); bL.position.set(-0.1, 0.03, 0.28); bL.scale.set(0.7, 1.1, 0.3); headG.add(bL);
  const bR = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), blk); bR.position.set(0.1, 0.03, 0.28); bR.scale.set(0.7, 1.1, 0.3); headG.add(bR);
  // 鼻
  const n = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), noseMat); n.position.set(0, -0.05, 0.36); n.scale.set(1.2, 0.8, 1); headG.add(n);
  group.add(headG);
  group.userData.head = headG;

  // 手
  function makeArm(side) {
    const ag = new THREE.Group(); ag.position.set(side * 0.22, 0.4, 0.05);
    const am = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), main); am.scale.set(0.9, 1.8, 0.9); am.position.y = -0.09; ag.add(am);
    const at = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), white); at.position.y = -0.22; ag.add(at);
    ag.rotation.z = side * 0.35; return ag;
  }
  group.add(makeArm(-1)); group.add(makeArm(1));
  // 足
  function makeLeg(side) {
    const lg = new THREE.Group(); lg.position.set(side * 0.1, 0.15, 0.05);
    const lm = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), main); lm.scale.set(1, 1.5, 1); lm.position.y = -0.06; lg.add(lm);
    const lt = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), white); lt.position.y = -0.17; lt.scale.set(1.4, 0.7, 1.2); lg.add(lt);
    return lg;
  }
  group.add(makeLeg(-1)); group.add(makeLeg(1));

  // 手紙を持たせる
  const letter = makeVisitorLetter();
  group.add(letter);
  group.userData.letter = letter;

  return group;
}

// 訪問ペットが来る演出。info は 送り主（{ uid, ownerName, petName }）。来はじめたら true を返す（ほかのペットが来ている間は false）
// info.waiting が true のときは、留守の間に届いたメールなので、ドアからではなく、部屋の中で 手紙を持って待っているところから始める。
// info.onLetter は、手紙を渡したときに呼ぶ
function visitorPetArrive(petColor, petName, callback, petAnimal, info) {
  if (visitorAnimating || !scene) return false;
  visitorAnimating = true;
  visitorInfo = info || null;
  visitorCare = { pet: false, snack: false };
  visitorBubble = null;
  const stayTimers = []; // しばらく部屋にいる間の予定（帰るときに消す）
  petLeaveBedNow(); // ベッドで眠っていたら、起きて出むかえる

  const doorX = -ROOM_SIZE / 2 + 0.3;
  const doorZ = 0.5;
  const outsideX = -ROOM_SIZE / 2 - 1.5;

  // 訪問ペットを構築
  visitorGroup = buildVisitorPet(petColor || '#ff8fa3', petAnimal);
  visitorGroup.position.set(outsideX, 0, doorZ);
  // 大きさは、自分のペットと同じ（以前は 0.85倍にしていたので、並ぶと小さく見えていた）
  scene.add(visitorGroup);

  // フェーズ1: 部屋の中で待っていた か、ドアを開けて入ってくる
  if (info && info.waiting) waitInside();
  else animateDoor(true, () => {
    const startTime = performance.now();
    function walkIn(now) {
      const t = Math.min((now - startTime) / 1000, 1);
      visitorGroup.position.x = outsideX + (doorX - outsideX) * t;
      // 歩行アニメーション（左右揺れ）
      visitorGroup.position.y = Math.abs(Math.sin(t * Math.PI * 4)) * 0.05;
      if (t < 1) {
        requestAnimationFrame(walkIn);
      } else {
        animateDoor(false, () => {
          // フェーズ2: 自分のペットに近づく
          walkToMyPet();
        });
      }
    }
    requestAnimationFrame(walkIn);
  });

  // ドアの内側で、手紙を持って こちらを向いて待っている。気づいてもらえたので、少しはずんでから 自分のペットの所へ行く
  function waitInside() {
    visitorGroup.position.set(doorX + 0.45, 0, doorZ);
    visitorGroup.rotation.y = Math.PI / 4;
    visitorBubble = '💌';
    visitorCareUntil = performance.now() + 2600;
    const startTime = performance.now();
    function hop(now) {
      const t = (now - startTime) / 1000;
      visitorGroup.position.y = t > 1.2 && t < 2.4 ? Math.abs(Math.sin((t - 1.2) / 1.2 * Math.PI * 3)) * 0.12 : 0;
      if (t < 2.6) requestAnimationFrame(hop); else walkToMyPet();
    }
    requestAnimationFrame(hop);
  }

  function walkToMyPet() {
    if (!petGroup) { finishVisit(); return; }
    // 自分のペットのとなりまで歩く（行き先も途中も、ちゃぶ台やベッドの中へは入らない）
    const vt = { x: petGroup.position.x - 0.5, z: petGroup.position.z };
    const vKeep = ROOM_L && ROOM_L.table ? ROOM_L.table.keep : 0;
    avoidTable(vt, vKeep);
    avoidBed(vt, 0);
    const vFishKeep = ROOM_L && ROOM_L.fish ? ROOM_L.fish.keep : 0;
    avoidFish(vt, vFishKeep);
    const targetX = vt.x;
    const targetZ = vt.z;
    const startX = visitorGroup.position.x;
    const startZ = visitorGroup.position.z;
    const startTime = performance.now();

    function walkApproach(now) {
      const t = Math.min((now - startTime) / 1200, 1);
      visitorGroup.position.x = startX + (targetX - startX) * t;
      visitorGroup.position.z = startZ + (targetZ - startZ) * t;
      avoidTable(visitorGroup.position, vKeep - 0.02);
      avoidFish(visitorGroup.position, vFishKeep - 0.02);
      visitorGroup.position.y = Math.abs(Math.sin(t * Math.PI * 5)) * 0.04;
      // 自分のペットの方を向く
      visitorGroup.lookAt(petGroup.position.x, 0, petGroup.position.z);
      if (t < 1) {
        requestAnimationFrame(walkApproach);
      } else {
        // フェーズ3: じゃれ合い
        playTogether();
      }
    }
    requestAnimationFrame(walkApproach);
  }

  function playTogether() {
    // 自分のペットも訪問ペットの方を向く
    if (petGroup) {
      petYawTarget = Math.atan2(visitorGroup.position.x - petGroup.position.x, visitorGroup.position.z - petGroup.position.z);
    }

    const startTime = performance.now();
    const duration = 2500; // 2.5秒じゃれ合い

    function animPlay(now) {
      const t = (now - startTime) / duration;
      if (t > 1) {
        petAdd.y = 0; // じゃれ合いで はずんでいた分を消す
        // じゃれ合い終了 → 手紙を渡す演出
        dropLetter();
        return;
      }

      // 2匹が交互にぴょんぴょん
      const bounce1 = Math.abs(Math.sin(t * Math.PI * 6)) * 0.15;
      const bounce2 = Math.abs(Math.sin(t * Math.PI * 6 + Math.PI / 2)) * 0.15;
      if (visitorGroup) visitorGroup.position.y = bounce1;
      petAdd.y = bounce2;

      // 頭を傾げ合う
      const tilt = Math.sin(t * Math.PI * 4) * 0.2;
      if (visitorGroup.userData.head) visitorGroup.userData.head.rotation.z = tilt;
      if (petGroup && petGroup.userData.head) petGroup.userData.head.rotation.z = -tilt;

      // 少しずつ近づく→離れるを繰り返す
      const sway = Math.sin(t * Math.PI * 3) * 0.1;
      if (visitorGroup) visitorGroup.position.x += sway * 0.01;

      requestAnimationFrame(animPlay);
    }
    requestAnimationFrame(animPlay);
  }

  function dropLetter() {
    // 手紙を床に落とす
    if (visitorGroup && visitorGroup.userData.letter) {
      const letter = visitorGroup.userData.letter;
      visitorGroup.remove(letter);
      letter.position.copy(visitorGroup.position);
      letter.position.y = 0.05;
      letter.position.z += 0.3;
      letter.rotation.x = -Math.PI / 2;
      scene.add(letter);

      // 3秒後に手紙を消す
      setTimeout(() => { scene.remove(letter); }, 3000);
    }

    // 自分のペットがジャンプして喜ぶ
    if (typeof petJump === 'function') petJump();

    // すぐには帰らず、しばらく部屋で一緒に過ごす
    // （animate()内で自分のペットに付いて歩く・一緒におやつ・ボール追いかけ）
    visitorStaying = true;
    if (info && typeof info.onLetter === 'function') info.onLetter(); // 手紙を渡した
    petTalk = null;
    petTalkWait = 4; // 最初の おしゃべり は、いっしょに座ってから（座らない回は 4秒後）
    showVisitorCard(); // だれが来ているかと、なでる・おやつ のボタンを出す
    showToast('しばらく あそんでいく みたいだよ！');
    // いる間の予定（60秒）: 3秒後に、いっしょに ちゃぶ台（冬は こたつ）に座る → 22秒後と40秒後に、いっしょに跳ねて遊ぶ → 帰る。
    // 金魚ばちがあるときは、27秒後に、いっしょに金魚を のぞく。
    // 自分のペットが ほかのこと（おふろ・おでかけ・ボール遊び・眠りなど）をしている間は、その回をとばす
    const free = () => visitorStaying && typeof PET !== 'undefined' && !PET.delivering && !playMode
      && !(typeof pettingMode !== 'undefined' && pettingMode) && !bathGroup && !petProp && !floorProp
      && (PET.state === 'idle' || PET.state === 'wander');
    stayTimers.push(setTimeout(() => {
      if (free() && ROOM_L && ROOM_L.table) {
        startBowlVisit(10);
        PET.reaction = '😊';
        PET.reactionTimer = 1.5;
      }
    }, 3000));
    stayTimers.push(setTimeout(() => { if (free()) startFishVisit(); }, 27000));
    [22000, 40000].forEach((ms) => stayTimers.push(setTimeout(() => {
      if (!free()) return;
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      PET.state = 'hopping';
      PET.stateTimer = GESTURE_SEC.hopping;
      PET.reaction = '🎵';
      PET.reactionTimer = 2;
    }, ms)));
    // 帰る時刻になっても、おやつが残っていたら、食べ終わるまで待つ（長くても 8秒）
    let waited = 0;
    const leave = () => {
      if (visitorSnack && waited < 16) { waited++; stayTimers.push(setTimeout(leave, 500)); return; }
      visitorStaying = false;
      hideVisitorCard();
      if (visitorGroup) visitorLeave();
    };
    // 次のペットが外で待っているときは、早めに帰って、場所をゆずる（25秒から先は、1秒ごとに見る）
    const stayStart = performance.now();
    const checkLeave = () => {
      const stayed = performance.now() - stayStart;
      if (stayed >= 60000 || (typeof visitsWaiting === 'function' && visitsWaiting() > 0)) { leave(); return; }
      stayTimers.push(setTimeout(checkLeave, 1000));
    };
    stayTimers.push(setTimeout(checkLeave, 25000));
  }

  function visitorLeave() {
    if (guestLookT > 0) { setTimeout(visitorLeave, 100); return; } // 窓の外を見ていたら、ベッドから下りるのを待つ
    // 座っていたら、立ってから帰る
    const vu = visitorGroup.userData;
    if (vu.legL) { vu.legL.rotation.x = 0; vu.legR.rotation.x = 0; }
    if (vu.armL) { vu.armL.rotation.x = 0; vu.armR.rotation.x = 0; }
    removeVisitorSnack(); // 食べ残しが あれば、片づける
    const doorX = -ROOM_SIZE / 2 + 0.3;
    const doorZ = 0.5;
    const startX = visitorGroup.position.x;
    const startZ = visitorGroup.position.z;
    const startTime = performance.now();

    // ドアに向かって歩く
    function walkToDoor(now) {
      const t = Math.min((now - startTime) / 1000, 1);
      visitorGroup.position.x = startX + (doorX - startX) * t;
      visitorGroup.position.z = startZ + (doorZ - startZ) * t;
      if (ROOM_L && ROOM_L.fish) avoidFish(visitorGroup.position, ROOM_L.fish.keep - 0.02); // 金魚ばちの台を よけて歩く
      visitorGroup.position.y = Math.abs(Math.sin(t * Math.PI * 4)) * 0.04;
      visitorGroup.lookAt(doorX - 1, 0, doorZ);
      if (t < 1) {
        requestAnimationFrame(walkToDoor);
      } else {
        // ドアを開けて出ていく
        animateDoor(true, () => {
          const outsideX = -ROOM_SIZE / 2 - 1.5;
          const exitStart = performance.now();
          function walkOut(now2) {
            const t2 = Math.min((now2 - exitStart) / 800, 1);
            visitorGroup.position.x = doorX + (outsideX - doorX) * t2;
            if (t2 < 1) {
              requestAnimationFrame(walkOut);
            } else {
              animateDoor(false, () => { finishVisit(); });
            }
          }
          requestAnimationFrame(walkOut);
        });
      }
    }
    requestAnimationFrame(walkToDoor);
  }

  function finishVisit() {
    if (visitorGroup) { scene.remove(visitorGroup); visitorGroup = null; }
    visitorAnimating = false;
    visitorStaying = false;
    visitorInfo = null;
    hideVisitorCard();
    removeVisitorSnack();
    stayTimers.forEach(clearTimeout); // いる間の予定が残っていたら消す
    // 自分のペットの位置をリセット
    petAdd.y = 0; // 頭の傾きは、animate が少しずつ戻す
    if (callback) callback();
  }
  return true;
}

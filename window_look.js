// window_look.js — 窓を 2回続けて押すと、ペットがベッドに上がって、窓の外をながめる
//
// 1. カメラが窓へ寄る。ペットは小走りでベッドの横へ行き、ぴょんと上がって、窓のふちから背のびして外を見る。
//    届けに来たペットがいるときは、いっしょにベッドへ上がって、となりで見る
// 2. カメラがペットの後ろへ回って、窓の外の景色へ ゆっくり寄る。部屋は少し暗くなり、上の帯や下のボタンは消えて、景色が引き立つ
// 3. もう1回 2回続けて押すか、「もどる」を押すと、もとの見え方に戻って、ペットはベッドから下りる
//
// ペットが届けに行っている間などは、ペットなしで、景色だけを大きく見せる（自分のペットが外を走って行くところも見える）
const LOOK_NEAR_SEC = 0.8;   // 窓へ寄るのに かける秒
const LOOK_OUT_SEC = 2.0;    // ペットの後ろへ回って、景色へ寄るのに かける秒
const LOOK_BACK_SEC = 1.0;   // もとの見え方へ戻るのに かける秒
const LOOK_FOV = 30;         // 景色を見ているときの、カメラの見える広さ（度）。せまくして、外を大きく見せる
const LOOK_HOP_SEC = 0.6;    // ベッドに上がる・下りる のに かける秒
const LOOK_Z = -2.5;         // ベッドの上で立つ所の奥行き（窓のすぐ手前）
// 立つ所の横の位置と、かけ布団・マットレスの上の高さ
const LOOK_PET = { x: -0.48, y: 0.31 };
const LOOK_GUEST = { x: 0.26, y: 0.355 };

let windowLook = null;       // 窓の外をながめている間の様子 { stage: 'go' = 窓へ行く / 'out' = 外を見ている, solo, begun, up, … }。null = ながめていない
let petLookT = 0;            // 0 = ベッドの横に立っている 〜 1 = ベッドの上に立っている
let guestLookT = 0;          // 同じく、届けに来たペットの分
let lookDim = 0;             // 部屋を暗くしている度合い（0〜1）
let lookDetail = false;      // 景色の絵を、細かく描いているか

function canLookOut() {
  return !!(ROOM_L && ROOM_L.bed && windowSky && windowSky.material.map && typeof WINDOW_VIEW !== 'undefined');
}

// ながめはじめる。窓やベッドが無いとき（?window=old など）は false を返して、ふつうに寄って見せる
function startWindowLook() {
  if (windowLook || !canLookOut() || !petGroup) return false;
  // ペットが部屋にいないとき・おやつを食べに行くところ・ドアを出入りしているときは、景色だけを見せる
  const away = PET.delivering || !petGroup.visible;
  const solo = away || snackQueue > 0 || PET.state === 'eat' || petCarry !== ''
    || (performance.now() < petScriptedUntil && petBedT === 0 && petKotatsuT === 0 && petLookT === 0);
  windowLook = { stage: 'go', solo, away, begun: false, up: false, landed: false, t: 0, hold: 0, outT: 0 };
  camZoom = null;
  lookDetail = true;
  WINDOW_VIEW.setDetail(window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 2 : 2.5);
  if (solo) lookOutNow(); else startCamMove(LOOK_NEAR_SEC);
  return true;
}

// 外の景色へ寄る
function lookOutNow() {
  windowLook.stage = 'out';
  document.querySelector('.room-area').classList.add('looking');
  startCamMove(LOOK_OUT_SEC);
}

// ながめるのをやめる（もとの見え方へ戻る。ペットは updateWindowLook が ベッドから下ろす）
function endWindowLook() {
  if (!windowLook) return;
  windowLook = null;
  document.querySelector('.room-area').classList.remove('looking');
  if (PET.state === 'lookWindow') {
    PET.state = 'idle';
    PET.stateTimer = 0;
    PET.targetX = PET.x;
    PET.targetY = PET.y;
  }
  startCamMove(LOOK_BACK_SEC);
}

// その場でやめて、ベッドの横に立たせる（届けに行く・だれかが来た、など、すぐ動くとき。room.js の petLeaveBedNow が呼ぶ）
function leaveWindowLookNow() {
  endWindowLook();
  if (petLookT === 0) return;
  petLookT = 0;
  petBedLift = 0;
  const x = LOOK_PET.x, z = ROOM_L.bed.side.z;
  petGroup.position.set(x, 0, z);
  PET.x = PET.targetX = x / 5 + 0.5;
  PET.y = PET.targetY = z / 5 + 0.5;
  petLastX = x; petLastZ = z;
  resetPetPose(true);
}

// ベッドの横と上の間を、小さく跳んで移る（T = 0 横 〜 1 上）。g の場所を決めて、持ち上げる高さを返す
function lookHop(g, spot, T) {
  const e = T * T * (3 - 2 * T), z0 = ROOM_L.bed.side.z;
  g.position.x = spot.x;
  g.position.z = z0 + (LOOK_Z - z0) * e;
  return spot.y * e + Math.sin(Math.PI * T) * 0.28;
}

// 毎コマ（room.js の animate が、ペットを歩かせた あとに呼ぶ）
function updateWindowLook(dt) {
  const W = windowLook;
  if (W) {
    W.t += dt;
    if (W.solo) {
      // ペットが帰ってきたら、部屋に戻って むかえる
      if (W.away && !PET.delivering && petGroup.visible) endWindowLook();
    } else if (!W.begun) {
      // 眠っていた・こたつにいたときは、出てくるのを待ってから、窓へ向かう
      if (PET.delivering || bathGroup || (PET.state !== 'idle' && PET.state !== 'wander')) endWindowLook();
      else if (petBedT === 0 && petKotatsuT === 0) {
        W.begun = true;
        removePetProps();
        PET.state = 'lookWindow';
        PET.stateTimer = 0; // 時間では終わらない（やめるまで見ている）
        PET.targetX = LOOK_PET.x / 5 + 0.5;
        PET.targetY = ROOM_L.bed.side.z / 5 + 0.5;
        PET.reaction = '🪟';
        PET.reactionTimer = 1.5;
      }
    } else if (PET.state !== 'lookWindow' || PET.delivering || (!W.up && W.t > 10)) {
      endWindowLook(); // ほかの動きが始まった・たどり着けなかった
    } else if (!W.up) {
      if (Math.hypot(petGroup.position.x - LOOK_PET.x, petGroup.position.z - ROOM_L.bed.side.z) < 0.08) W.up = true;
    } else if (petLookT >= 1) {
      if (!W.landed) {
        W.landed = true;
        if (typeof SFX !== 'undefined') SFX.play('sit');
        // 外の天気を、頭の上の絵文字で出して、メモの材料にも残す（ペットが自分で窓を見に行ったときと同じ）
        const seen = WINDOW_VIEW.info();
        if (seen) { PET.reaction = WINDOW_VIEW.emoji(); PET.reactionTimer = 2; }
        if (typeof noteEvent === 'function') noteEvent('window', seen ? { sky: seen.sky, part: seen.part } : null);
      }
      W.hold += dt;
      // となりのペットも上がるのを、少し待つ
      if (W.stage === 'go' && W.hold > 0.5 && (guestLookT >= 1 || !guestWantsLook() || W.hold > 2.5)) lookOutNow();
    }
    if (windowLook && W.stage === 'out') W.outT += dt;
  }

  // ペットを、ベッドの横と上の間で動かす
  const up = !!windowLook && windowLook.up;
  if (up) petLookT = Math.min(1, petLookT + dt / LOOK_HOP_SEC);
  else if (petLookT > 0) {
    // 下りる途中で ほかの動き（おふろなど）が始まったら、場所はその動きにまかせる
    if (PET.state !== 'idle' && PET.state !== 'wander') { petLookT = 0; petBedLift = 0; }
    else petLookT = Math.max(0, petLookT - dt / LOOK_HOP_SEC);
  }
  if (petLookT > 0) {
    petBedLift = lookHop(petGroup, LOOK_PET, petLookT);
    petYawTarget = up ? Math.PI : 0; // 上がるときは窓を、下りるときは部屋を向く
    petMarkScripted(0.1);            // この間は、自分では歩かない
  }

  // 部屋を少し暗くして、外を引き立てる
  const dim = windowLook && windowLook.stage === 'out' ? 1 : 0;
  if (lookDim !== dim) {
    lookDim += (dim - lookDim) * (1 - Math.exp(-dt * 2.6));
    if (Math.abs(dim - lookDim) < 0.004) lookDim = dim;
    roomAmbient.intensity = 0.6 * (1 - 0.3 * lookDim);
    roomSun.intensity = 0.8 * (1 - 0.5 * lookDim);
    windowBarMat.opacity = 1 - 0.6 * lookDim; // 窓の桟（十字）は うすくして、外をよく見せる
  }
  // 部屋に戻りきったら、景色の絵を ふだんの細かさに戻す
  if (lookDetail && !windowLook && camT >= 1) { lookDetail = false; WINDOW_VIEW.setDetail(1); }
}

// 届けに来たペットも、いっしょに見るか（おやつを食べている間は、食べ終わってから）
function guestWantsLook() {
  return !!(windowLook && !windowLook.solo && windowLook.begun && visitorGroup && visitorStaying && !visitorSnack);
}
// 届けに来たペットを動かす。動かしている間は true を返す（room.js の、付いて歩く動きは お休みする）
function updateGuestLook(dt) {
  if (!visitorGroup) { guestLookT = 0; return false; }
  const want = guestWantsLook(), z0 = ROOM_L && ROOM_L.bed ? ROOM_L.bed.side.z : 0;
  if (!want && guestLookT === 0) return false;
  const p = visitorGroup.position, u = visitorGroup.userData, k = 1 - Math.exp(-dt * 9);
  let yaw = 0;
  if (want && guestLookT === 0) {
    // ベッドの横まで歩く
    const dx = LOOK_GUEST.x - p.x, dz = z0 - p.z, d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const s = Math.min(d, ERRAND_SPEED * dt);
      p.x += dx / d * s; p.z += dz / d * s;
      avoidTable(p, ROOM_L.table ? ROOM_L.table.keep - 0.02 : 0);
      if (ROOM_L.fish) avoidFish(p, ROOM_L.fish.keep - 0.02);
      p.y = Math.abs(Math.sin(PET.bobPhase * 2.5)) * 0.04;
      yaw = Math.atan2(dx, dz);
    } else {
      p.y = 0;
      yaw = Math.PI;
      if (petLookT > 0.6) guestLookT = 0.001; // 自分のペットに続いて上がる
    }
  } else {
    guestLookT = clamp01(guestLookT + (want ? dt : -dt) / LOOK_HOP_SEC);
    p.y = lookHop(visitorGroup, LOOK_GUEST, guestLookT) + (guestLookT >= 1 ? 0.07 + Math.sin(PET.bobPhase * 0.9 + 2) * 0.02 : 0);
    yaw = want ? Math.PI : 0;
  }
  visitorGroup.rotation.y += angDiff(yaw, visitorGroup.rotation.y) * (1 - Math.exp(-dt * 12));
  const on = want && guestLookT > 0.4; // 窓のふちに 手をかけて のぞく
  if (u.armL) {
    u.armL.rotation.x += ((on ? -1.7 : 0) - u.armL.rotation.x) * k;
    u.armR.rotation.x += ((on ? -1.7 : 0) - u.armR.rotation.x) * k;
  }
  if (u.legL) { u.legL.rotation.x += -u.legL.rotation.x * k; u.legR.rotation.x += -u.legR.rotation.x * k; }
  if (u.head) {
    u.head.rotation.x += ((on ? -0.12 : 0) - u.head.rotation.x) * k;
    u.head.rotation.y += ((on ? Math.sin(PET.bobPhase * 0.1 + 1.5) * 0.3 : 0) - u.head.rotation.y) * k;
    u.head.rotation.z += ((on ? Math.sin(PET.bobPhase * 0.17) * 0.09 : 0) - u.head.rotation.z) * k;
  }
  if (u.tailJoint) swayPetTail(u.tailJoint, u.tailType, PET.bobPhase + 1.7, on);
  return true;
}

// ながめている間の、カメラの場所（room.js の camGoal が呼ぶ）
function lookCamGoal(out) {
  if (windowLook.stage !== 'out') {
    // ベッドと窓に寄って、ペットが来るのを待つ
    out.look.set(-0.2, 1.2, -2.7);
    out.pos.copy(camHome.pos).sub(camHome.look).multiplyScalar(0.48).add(out.look);
    out.fov = camHome.fov;
    return out;
  }
  // 窓の正面、ペットの後ろの少し低い所から見る。横に広い画面では 窓がいっぱいに入り、
  // 縦に長い画面では 窓の下のペットまで入れて、ゆっくり左右に動いて 景色のはしまで見せる
  const a = roomW / roomH, g = windowSky.position;
  // となりにもペットがいるときは、縦長の画面では少し引いて 上から見る（2匹の頭で、景色がかくれてしまうため）
  const two = a < 0.9 ? guestLookT * guestLookT * (3 - 2 * guestLookT) : 0;
  const h = Math.min(2.2 / a, Math.max(1.72, (1.12 + 0.33 * two) / a)); // 窓の所で、画面に入る高さ
  const pan = Math.max(0, 1.05 - h * a / 2) * 0.8;           // 左右に動ける長さ
  const y = 0.96 + h / 2 - Math.max(0, h - 1.72) * 0.85;     // 画面の まん中の高さ
  // 縦長の画面では、ペットの頭がいつも少し入るように、まん中より左を軸にして動く
  out.look.set(g.x - pan * 0.3 + Math.sin(windowLook.outT * 0.25) * Math.max(0.03, pan), y, g.z);
  const d = h / 2 / Math.tan(LOOK_FOV * Math.PI / 360);
  out.pos.set(out.look.x, y - 0.22 + 0.75 * two, g.z + d);
  out.fov = LOOK_FOV;
  return out;
}

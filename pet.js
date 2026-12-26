// pet.js — ペットの行動・アニメーション・感情システム

// ペットの状態
const PET = {
  name: 'ミハル',
  emoji: '🐱',
  x: 0.5,
  y: 0.68,
  targetX: 0.5,
  targetY: 0.68,
  hunger: 80,
  clean: 90,
  happy: 70,
  state: 'idle',
  stateTimer: 0,
  direction: 1,
  bobPhase: 0,
  reaction: null,
  reactionTimer: 0,
  delivering: false,
  diary: [],         // 前にあった「ひみつ日記」の中身。画面には出さないが、消さずに残しておく
};


// しぐさの長さ（秒）。画面のコマ数ではなく時間で決める。
// 以前はコマ数で数えていたので、毎秒120コマの端末では半分の長さになっていた
const GESTURE_SEC = {
  eat: 2.2,          // おやつが出てから食べ終わるまで（その間はその場にいる）
  lookWindow: 3.0,   // 窓に着いてから、背伸びして外を見ている時間
  walkLimit: 6.0,    // 窓まで歩く時間の上限（着けなかったらあきらめる）
  lyingOnRug: 3.3,
  stretch: 2.5,
  hopping: 2.0,
  sitting: 4.2,
  sleep: 8.0,
  reading: 5.8,
  watering: 4.2,
  fishLook: 4.5,     // 金魚ばちを のぞいている時間
  fishFeed: 5.5,     // 金魚に えさをやっている時間
  play: 1.3,
};

// ペットの行動パターン
const PET_STATES = ['idle', 'wander', 'sleep', 'play', 'eat'];
const MOOD_TABLE = [
  { min: 80, label: 'ごきげん 😊' },
  { min: 60, label: 'ふつう 😐' },
  { min: 40, label: 'ちょっと不満 😕' },
  { min: 20, label: 'さみしい 😢' },
  { min: 0,  label: 'ぷんぷん 😠' },
];

let petAwayDays = 0;                         // 前に この画面を開いてから、何日たっていたか（applyTimeDecay が入れる）
let petAwayMs = 0;                           // 同じく、どれだけ時間がたっていたか
const petOpenedAt = Date.now();              // この画面を開いた時刻

let petAnimFrame = null;

function initPet() {
  // localStorageから復元
  const saved = localStorage.getItem('petmessenger_state');
  if (saved) {
    const s = JSON.parse(saved);
    Object.assign(PET, s);
  }
  if (!Array.isArray(PET.letterEvents)) PET.letterEvents = []; // まだメモに書いていない出来事（pet_memo.js）
  if (!PET.lastFriendAt) PET.lastFriendAt = Date.now();  // 最後に、ほかの人やペットとの出来事が あった時刻
  if (!Array.isArray(PET.careSeen)) PET.careSeen = [];   // もう受け取った「かわいがってもらった知らせ」の番号（mail.js が使う）
  // セットアップから名前を読み取り
  const setup = localStorage.getItem('petmessenger_setup');
  if (setup) {
    const cfg = JSON.parse(setup);
    PET.name = cfg.name || 'ミハル';
  }
  // 時間経過による状態変化
  applyTimeDecay();
  // アニメーションループ開始
  petAnimFrame = requestAnimationFrame(petLoop);
  // 自動行動タイマー
  setInterval(autoAction, 4000);
  // 自動セーブ
  setInterval(savePet, 10000);
  // Canvas クリック
  document.getElementById('roomCanvas').addEventListener('click', onRoomClick);
  updateUI();
}


let petLastTs = null; // 前のコマの時刻（しぐさと絵文字の残り時間を、秒で減らすため）

function petLoop(ts) {
  // 前のコマからの経過秒。別のタブから戻った直後などに一気に進まないよう、0.1秒までにする
  const dt = petLastTs == null ? 0 : Math.min(0.1, Math.max(0, (ts - petLastTs) / 1000));
  petLastTs = ts;
  // ゆれの進み（PET.bobPhase）は、room.js の animate() が時間で進める
  // 移動（3D版ではroom.jsのanimate()が処理するので座標同期のみ）
  const dx = PET.targetX - PET.x;
  const dy = PET.targetY - PET.y;
  // その場でポーズする状態は移動で上書きしない
  // （伸び・跳ね・おやつ等が1フレームでwanderに戻される「一瞬で残像」バグの対策）
  const stationary = PET.state === 'sleep' || PET.state === 'lyingOnRug' || PET.state === 'sitting'
    || PET.state === 'reading' || PET.state === 'watering' || PET.state === 'fish'
    || PET.state === 'stretch' || PET.state === 'hopping' || PET.state === 'eat' || PET.state === 'bath';
  // しきい値は3D側の到着判定(3D 0.05 = 論理座標 0.01)より大きくする。
  // 小さいと到着後の残差で永遠にwander扱いになる
  if (!stationary && (Math.abs(dx) > 0.012 || Math.abs(dy) > 0.012)) {
    PET.direction = dx > 0 ? 1 : -1;
    // 歩きながらのポーズ（窓を見に行く等）は状態を保つ。idleのときだけwanderへ
    if (PET.state === 'idle') PET.state = 'wander';
  } else if (PET.state === 'wander') {
    PET.state = 'idle';
  }
  // 状態タイマー（残り秒）
  if (PET.stateTimer > 0) {
    PET.stateTimer -= dt;
    if (PET.stateTimer <= 0) {
      PET.stateTimer = 0;
      // ポーズリセット（腹這い・読書・水やり・眠り等から戻す。小道具も片付ける）
      if ((PET.state === 'lyingOnRug' || PET.state === 'lookWindow' || PET.state === 'stretch' || PET.state === 'hopping' || PET.state === 'sitting'
           || PET.state === 'reading' || PET.state === 'watering' || PET.state === 'fish' || PET.state === 'sleep')
          && typeof resetPetPose === 'function') {
        resetPetPose();
      }
      PET.state = 'idle';
    }
  }
  // リアクションタイマー（気持ちの絵文字を出しておく残り秒）
  if (PET.reactionTimer > 0) {
    PET.reactionTimer -= dt;
    if (PET.reactionTimer <= 0) {
      PET.reactionTimer = 0;
      PET.reaction = null;
    }
  }
  petAnimFrame = requestAnimationFrame(petLoop);
}

// ユーザーアクション
function petAction(action) {
  if (PET.delivering) {
    showToast(PET.name + 'は おでかけちゅう だよ');
    return;
  }
  if (!room3D) { stillAction(action); return; } // 静止画のとき（room_still.js）
  // おけが出てから片付くまでは、ほかのことをさせない（おゆにしずんだ姿のまま、おふろを終わらせる）
  if (typeof bathGroup !== 'undefined' && bathGroup) {
    showToast(PET.name + 'は おふろちゅう だよ');
    return;
  }
  // 別のモード中に他のコマンドを選んだら、前のモードを自動で解除する
  // （「やめる」ボタンを押さなくても切り替えられる）
  if (typeof playMode !== 'undefined' && playMode && action !== 'play') {
    exitPlayMode();
  }
  if (typeof pettingMode !== 'undefined' && pettingMode && action !== 'pet') {
    exitPettingMode();
  }
  // 寝ている・ポーズ中なら必ず起き上がってから動作する
  const posing = PET.state === 'sleep' || PET.state === 'lyingOnRug' || PET.state === 'sitting'
    || PET.state === 'stretch' || PET.state === 'hopping' || PET.state === 'lookWindow'
    || PET.state === 'reading' || PET.state === 'watering' || PET.state === 'fish';
  // （ちゃぶ台の席に座っているときに おやつをもらったら、立たせずに そのまま食べさせる）
  const eatInPlace = action === 'feed' && PET.state === 'sitting' && typeof snackUsesTable === 'function' && snackUsesTable() && petAtTableSeat();
  if (posing && !eatInPlace) {
    wakeUpPet();
  }
  switch (action) {
    case 'feed':
      PET.hunger = Math.min(100, PET.hunger + 20);
      PET.happy = Math.min(100, PET.happy + 5);
      if (typeof snackUsesTable === 'function' && snackUsesTable()) {
        // おやつは ちゃぶ台（冬は こたつ）の上に出る。ペットは席まで歩いて行って、座って食べる（room.js の showSnack3D・updateSnack）
        PET.reaction = '🍰';
        PET.reactionTimer = 1.5;
      } else {
        // ちゃぶ台が無いときは、その場で食べる
        PET.state = 'eat';
        PET.stateTimer = GESTURE_SEC.eat;
        PET.reaction = '😋';
        PET.reactionTimer = 1.5;
      }
      if (typeof showSnack3D === 'function') showSnack3D();
      showToast('おやつ あげたよ！');
      noteEvent('feed');
      break;
    case 'pet':
      enterPettingMode();
      break;
    case 'bath':
      PET.clean = Math.min(100, PET.clean + 30);
      PET.happy = Math.min(100, PET.happy + 5);
      PET.reaction = '🛁';
      PET.reactionTimer = 0.6; // 画面が閉じる前に消す
      if (typeof showBath3D === 'function') showBath3D();
      showToast('おふろに はいるよ！');
      noteEvent('bath');
      break;
    case 'play':
      if (typeof enterPlayMode === 'function') enterPlayMode();
      break;
  }
  updateUI();
  savePet();
}

// 部屋クリック → 3D版ではroom.jsのonRoomClick3Dが処理
function onRoomClick(e) {
  // 3D版では使わない（互換用）
}

// 自動行動
function autoAction() {
  if (!room3D) return; // 静止画のときは、ペットは動かない
  if (PET.delivering || (PET.state !== 'idle' && PET.state !== 'wander')) return;
  // 遊ぶモード中は自律行動しない
  if (typeof playMode !== 'undefined' && playMode) return;
  // おけが出てから片付くまでは、ほかのしぐさを始めない（おふろの途中で歩いて行ってしまわないように）
  if (typeof bathGroup !== 'undefined' && bathGroup) return;
  // ちゃぶ台の上に おやつが出ている間は、ほかのしぐさを始めない（食べに行く途中で、窓や本棚へ行ってしまわないように）
  if (typeof snackQueue !== 'undefined' && snackQueue > 0) return;
  // ベッドや こたつから出る途中（立ち上がるまでの 0.6秒ほど）は、次のしぐさを始めない。
  // 途中で始めると、room.js が出る動きを切り上げるので、宙に浮いた高さから床へ パッと落ちて見える
  if ((typeof petBedT !== 'undefined' && petBedT > 0) || (typeof petKotatsuT !== 'undefined' && petKotatsuT > 0)) return;
  // 窓の外をながめに行くところ・ベッドから下りる途中も、始めない（window_look.js）
  if (windowLook || petLookT > 0) return;
  // 寝ている/横になっている/読書・水やり中なら何もしない（stateTimerで自然に起きるのを待つ）
  if (PET.state === 'sleep' || PET.state === 'lyingOnRug' || PET.state === 'sitting'
    || PET.state === 'reading' || PET.state === 'watering' || PET.state === 'fish') return;
  // 前のポーズをリセット
  if (typeof petGroup !== 'undefined' && petGroup && petGroup.userData.armL) {
    petGroup.rotation.x = 0;
  }
  const r = Math.random();
  if (r < 0.15) {
    // うろうろ
    PET.targetX = 0.15 + Math.random() * 0.7;
    PET.targetY = 0.6 + Math.random() * 0.25;
  } else if (r < 0.22 && PET.hunger < 40) {
    // お腹すいた → ボウルの手前まで行って、ボウルの方を向く（ボウルの上には立たない。room.js の startBowlVisit）
    if (typeof startBowlVisit === 'function') startBowlVisit();
  } else if (r < 0.35) {
    // 窓を見に行く
    PET.targetX = 0.5;
    PET.targetY = 0.25;
    PET.state = 'lookWindow';
    // 外を見ている時間は、窓に着いてから数える（room.js の animate で GESTURE_SEC.lookWindow を入れ直す）。
    // 以前は歩く時間も含めて数えていたので、背伸びが1秒足らずで終わっていた
    PET.stateTimer = GESTURE_SEC.walkLimit;
    PET.windowArrived = false;
    PET.reaction = '🪟';
    PET.reactionTimer = 1.5;
  } else if (r < 0.50) {
    // ラグでゴロン（ラグの近くにいる時だけ）
    // カーペットの場所は、部屋の置き方で変わる（room.js の petOnRug が知っている）
    const onRug = (typeof petOnRug === 'function') ? petOnRug() : (Math.abs(PET.x - 0.5) < 0.15 && Math.abs(PET.y - 0.6) < 0.15);
    // 冬は、startKotatsuLie が こたつまで歩かせて、足を入れて寝転がらせる（room.js）。こたつが無ければ、その場で寝転がる
    if (onRug && !(typeof startKotatsuLie === 'function' && startKotatsuLie())) {
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      PET.state = 'lyingOnRug';
      PET.stateTimer = GESTURE_SEC.lyingOnRug;
      noteEvent('rug');
      if (typeof petFaceOnRug === 'function') petFaceOnRug('lyingOnRug'); // ちゃぶ台に沿って寝転がる
      PET.reaction = '😴';
      PET.reactionTimer = 1.7;
    }
  } else if (r < 0.58) {
    // 伸び（その場でバンザイ）
    PET.targetX = PET.x;
    PET.targetY = PET.y;
    PET.state = 'stretch';
    PET.stateTimer = GESTURE_SEC.stretch;
    PET.reaction = '🙆';
    PET.reactionTimer = 2.7;
  } else if (r < 0.64) {
    // 跳ねる（その場でぴょんぴょん）
    PET.targetX = PET.x;
    PET.targetY = PET.y;
    PET.state = 'hopping';
    PET.stateTimer = GESTURE_SEC.hopping;
    PET.reaction = '🎵';
    PET.reactionTimer = 2;
  } else if (r < 0.70) {
    // 本棚から本を取ってきてラグで読む
    if (typeof startReading === 'function') startReading();
  } else if (r < 0.76) {
    // ジョウロで角の植物に水をあげる
    if (typeof startWatering === 'function') startWatering();
  } else if (r < 0.80) {
    // ラグの上で座る（ラグの近くにいる時だけ）
    // カーペットの場所は、部屋の置き方で変わる（room.js の petOnRug が知っている）
    const onRug = (typeof petOnRug === 'function') ? petOnRug() : (Math.abs(PET.x - 0.5) < 0.15 && Math.abs(PET.y - 0.6) < 0.15);
    if (onRug) {
      PET.targetX = PET.x;
      PET.targetY = PET.y;
      PET.state = 'sitting';
      PET.stateTimer = GESTURE_SEC.sitting;
      if (typeof petFaceOnRug === 'function') petFaceOnRug('sitting'); // ちゃぶ台に向かって座る
      PET.reaction = '😊';
      PET.reactionTimer = 1.5;
    }
  } else if (r < 0.88 && !(typeof startBedSleep === 'function' && startBedSleep())) {
    // 寝る。ベッドがあるときは、上の startBedSleep が、ベッドまで歩かせて かけ布団をかけて眠らせる（room.js）。
    // ベッドが無いときは、その場で すわったまま目を閉じて、こっくりこっくりする（姿は room.js の animate で作る）
    PET.targetX = PET.x;
    PET.targetY = PET.y;
    PET.state = 'sleep';
    PET.stateTimer = GESTURE_SEC.sleep;
    noteEvent('nap');
    // 眠っている間は、ずっと 💤 を出しておく
    PET.reaction = '💤';
    PET.reactionTimer = GESTURE_SEC.sleep;
  } else if (r >= 0.88 && r < 0.94) {
    // 金魚ばちを のぞきに行く。その日の最初は、えさをやる（room.js の startFishVisit）
    if (typeof startFishVisit === 'function') startFishVisit();
  }
}

// 時間経過による減衰
function applyTimeDecay() {
  const lastSave = localStorage.getItem('petmessenger_lastSave');
  if (lastSave) {
    const elapsed = (Date.now() - parseInt(lastSave)) / 60000; // 分
    petAwayDays = dayDiff(parseInt(lastSave), Date.now());
    petAwayMs = Date.now() - parseInt(lastSave);
    PET.hunger = Math.max(0, PET.hunger - elapsed * 0.5);
    PET.clean = Math.max(0, PET.clean - elapsed * 0.3);
    PET.happy = Math.max(0, PET.happy - elapsed * 0.2);
  }
}


// UI更新
function updateUI() {
  document.getElementById('petName').textContent = PET.name;
  const avg = (PET.hunger + PET.clean + PET.happy) / 3;
  const mood = MOOD_TABLE.find(m => avg >= m.min) || MOOD_TABLE[MOOD_TABLE.length - 1];
  document.getElementById('petMood').textContent = mood.label;
  document.getElementById('hungerBar').style.width = PET.hunger + '%';
  document.getElementById('cleanBar').style.width = PET.clean + '%';
  document.getElementById('happyBar').style.width = PET.happy + '%';
  // ペット名を各所に反映
  const sendBtn = document.querySelector('.send-btn');
  if (sendBtn) sendBtn.textContent = '📨 ' + PET.name + 'におねがいする';
  // 名前の長さで上の帯の高さが変わることがあるので、その下に置くもの（絵文字・スピーカーのボタン）の位置を測り直す
  if (typeof measureReactionArea === 'function') measureReactionArea();
}

// 保存
function savePet() {
  const { x, y, targetX, targetY, hunger, clean, happy, diary, name, careSeen, fishFed, letterEvents, lastFriendAt, memo, lastLonelyAt } = PET; // fishFed = 金魚に えさをやった日
  localStorage.setItem('petmessenger_state', JSON.stringify({ x, y, targetX, targetY, hunger, clean, happy, diary, name, careSeen, fishFed, letterEvents, lastFriendAt, memo, lastLonelyAt }));
  localStorage.setItem('petmessenger_lastSave', Date.now().toString());
}

// ペットの言葉の終わり。どうぶつで変える（ネコ = にゃ、イヌ = わん、クマ = よ）
function petEnding() {
  let animal = 'bear';
  try { animal = (JSON.parse(localStorage.getItem('petmessenger_setup') || '{}').animal) || 'bear'; } catch (e) { /* クマのまま */ }
  return animal === 'cat' ? 'にゃ' : animal === 'dog' ? 'わん' : 'よ'; // もちは「よ」
}

// 手紙やメモの画面を出す・閉じる（memo = ペットのメモのときは、紙の見た目を変える）
function showLetterCard(memo) {
  document.querySelector('.letter-card').classList.toggle('memo', !!memo);
  document.getElementById('letterOverlay').classList.add('show');
}
function closeLetter() {
  document.getElementById('letterOverlay').classList.remove('show');
}

// 配達。自分のペットが ドアから出て、窓の外を走って届けに行き、帰ってくる。
// 前は、出ている間の5秒ほど 画面全体を暗くしていたので、いちばん見せたい所が見えず、待つ間に何もできなかった。
// deliver は、本当に届ける処理（mail.js）。届いたら 知らせの文、届かなかったら null を返す
const DELIVER_ARRIVE_MS = 4000; // 部屋を出てから、相手に届けるまで。相手の部屋では、窓の外を通りすぎてから ドアに着く（room.js の PASSER_SEC）
const DELIVER_LIMIT_MS = 6000;  // 通信がおそいとき、これだけ待ったら いったん帰ってくる
const DELIVER_LATEST_MS = 25000; // 部屋の動きが止まっていても（画面が見えていない・とてもおそい）、頼まれてから これだけたったら届ける
function startDelivery(to, deliver) {
  if (!room3D) { deliverWithoutRoom(deliver); return; } // 静止画のとき（room_still.js）。届けに行く動きは しないで、すぐに届ける
  if (typeof playMode !== 'undefined' && playMode) exitPlayMode();
  if (pettingMode) exitPettingMode();
  // 寝ていたら起こす
  if (PET.state === 'sleep' || PET.state === 'lyingOnRug' || PET.state === 'sitting') {
    wakeUpPet();
  }
  PET.delivering = true;
  PET.state = 'wander';

  const setup = JSON.parse(localStorage.getItem('petmessenger_setup') || '{}');
  const note = document.getElementById('deliveryNote');
  const text = document.getElementById('deliveryText');
  const toName = to === 'みんな' || to === 'だれか' ? to : to + 'さん';
  document.getElementById('deliveryEmoji').textContent = setup.animal === 'cat' ? '🐱' : setup.animal === 'dog' ? '🐶' : setup.animal === 'mochi' ? '⚪' : setup.animal === 'kumocchi' ? '☁️' : '🐻';
  text.textContent = `${toName}へ とどけに いってくる${petEnding()}！`;
  note.classList.add('show');
  mobileShowRoom(document.querySelector('.mobile-nav button')); // スマホでは、出かけるところが見えるように 部屋の画面にする

  // 本当に届ける処理は、1回だけ呼ぶ（部屋の動きが先に進んでも、下の時間切れが先に来ても、2通にならないように）
  let sent = null;
  const send = () => sent || (sent = deliver());
  const latest = setTimeout(send, DELIVER_LATEST_MS);

  // 3D演出: ドアに歩いて出ていく
  deliveryWalkToDoor(async () => {
    // 部屋を出たことを、同じURLの人に知らせる（その人たちの窓の外を、このペットが通る。mail.js の markPetOut）
    if (typeof markPetOut === 'function') markPetOut();
    queueWindowPasser(setup.color, setup.animal, true); // 自分の部屋の窓からも、走っていくところが見える
    text.textContent = `いま、${toName}の ところへ むかっているよ`;
    PET.clean = Math.max(0, PET.clean - 10);
    await waitMs(DELIVER_ARRIVE_MS);

    let back = false; // もう帰ってきたか
    clearTimeout(latest);
    const job = send().then((msg) => {
      if (back && msg) showToast(msg); // 帰ってきたあとで、やっと届いた
      return msg;
    });
    const msg = await Promise.race([job, waitMs(DELIVER_LIMIT_MS)]);
    if (msg) text.textContent = `${toName}に わたせた${petEnding()}！`;
    await waitMs(1000);

    back = true;
    note.classList.remove('show');
    PET.delivering = false;
    PET.state = 'idle';
    // 3D演出: ドアから帰ってくる
    deliveryReturn();
    PET.reaction = msg ? '📬' : '😢';
    PET.reactionTimer = 2;
    if (msg) PET.happy = Math.min(100, PET.happy + 10);
    updateUI();
    savePet();
    if (msg) showToast(msg);
    else if (msg === undefined) showToast('📡 つうしんが おそいみたい。とどいたら しらせるね');
  });
}
function waitMs(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

// なでなでモード
let pettingMode = false;
let petStrokes = 0;
let lastPetPos = null;

function enterPettingMode() {
  if (PET.delivering) { showToast(PET.name + 'は おでかけちゅう だよ'); return; }
  pettingMode = true;
  petStrokes = 0;
  lastPetPos = null;
  document.querySelector('.room-area').classList.add('petting');
  setBannerText('pettingBannerText', [PET.name + 'を', 'なでなでしてね！']); // 名前は、いまのペットの名前にする（前は「ミハル」と決め打ちだった）
  document.getElementById('pettingBanner').classList.add('show');
  // マウス移動でなでなで検知
  const canvas = document.getElementById('roomCanvas');
  canvas.addEventListener('mousemove', onPettingMove);
  canvas.addEventListener('touchmove', onPettingTouch, { passive: false });
  canvas.addEventListener('click', onPettingClick);
}

function exitPettingMode() {
  pettingMode = false;
  document.querySelector('.room-area').classList.remove('petting');
  document.getElementById('pettingBanner').classList.remove('show');
  const canvas = document.getElementById('roomCanvas');
  canvas.removeEventListener('mousemove', onPettingMove);
  canvas.removeEventListener('touchmove', onPettingTouch);
  canvas.removeEventListener('click', onPettingClick);
  if (petStrokes > 0) {
    const bonus = Math.min(20, petStrokes * 2);
    PET.happy = Math.min(100, PET.happy + bonus);
    updateUI();
    savePet();
    showToast(`${petStrokes}回 なでなでした！ ${PET.name} うれしそう ❤️`);
  }
}

function onPettingClick(e) {
  // なでなでモード中のクリックは歩行させない（モード終了のみ）
  e.stopPropagation();
}

function onPettingMove(e) {
  if (!pettingMode || !petGroup || !camera) return;

  // マウス位置からレイキャストでペットとの距離を判定
  const rect = renderer.domElement.getBoundingClientRect();
  const mx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const my = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(mx, my), camera);

  // ペットの位置との距離チェック（3D空間で近いか）
  const petWorldPos = new THREE.Vector3();
  petGroup.getWorldPosition(petWorldPos);
  petWorldPos.y += 0.5; // 体の中心あたり

  const ray = raycaster.ray;
  const closest = new THREE.Vector3();
  ray.closestPointToPoint(petWorldPos, closest);
  const dist = closest.distanceTo(petWorldPos);

  if (dist < 0.8) {
    // ペットの近くでマウスが動いた = なでなで
    const currentPos = { x: e.clientX, y: e.clientY };
    if (lastPetPos) {
      const moveDist = Math.sqrt(
        (currentPos.x - lastPetPos.x) ** 2 +
        (currentPos.y - lastPetPos.y) ** 2
      );
      if (moveDist > 15) {
        petStrokes++;
        lastPetPos = currentPos;

        // リアクション（段階的に喜ぶ）
        if (petStrokes === 1) {
          PET.reaction = '😊';
          PET.reactionTimer = 1.5;
        } else if (petStrokes === 3) {
          PET.reaction = '😆';
          PET.reactionTimer = 1.5;
        } else if (petStrokes === 5) {
          PET.reaction = '❤️';
          PET.reactionTimer = 1.5;
          noteEvent('pet'); // 5回なでてもらったら、メモの材料にする
          // ゴロン！
          if (typeof petRollOver === 'function') petRollOver();
        } else if (petStrokes > 5 && petStrokes % 3 === 0) {
          PET.reaction = '💕';
          PET.reactionTimer = 1.5;
        }

        // 小さく揺れる（喜びの表現）
        // （傾きは petAdd に足す。room.js の animate が、ふだんの姿勢にこの分を足して描く）
        if (petGroup && !pettingAnim && typeof petAdd !== 'undefined') {
          petAdd.rz = Math.sin(petStrokes * 2) * 0.08;
          setTimeout(() => { if (!pettingAnim) petAdd.rz = 0; }, 150);
        }
      }
    } else {
      lastPetPos = currentPos;
    }
  }
}

// タッチ版なでなで（スマホ対応）
function onPettingTouch(e) {
  if (!pettingMode) return;
  e.preventDefault();
  const touch = e.touches[0];
  if (touch) {
    onPettingMove({ clientX: touch.clientX, clientY: touch.clientY });
  }
}

// ペットを起こす
function wakeUpPet() {
  PET.state = 'idle';
  PET.stateTimer = 0;
  PET.reaction = '😳';
  PET.reactionTimer = 1.5;
  showToast(PET.name + ' おきたよ！');
  // 3Dのポーズを完全にリセット（体の回転・頭・手足すべて立ち姿に戻す）
  if (typeof resetPetPose === 'function') {
    resetPetPose();
  } else if (typeof petGroup !== 'undefined' && petGroup) {
    // フォールバック
    petGroup.rotation.x = 0;
    petGroup.rotation.z = 0;
    petGroup.position.y = 0;
    if (petGroup.userData.head) {
      petGroup.userData.head.rotation.z = 0;
      petGroup.userData.head.rotation.x = 0;
    }
  }
  // 小さくジャンプして起きる演出
  if (typeof petJump === 'function') {
    setTimeout(() => petJump(), 200);
  }
}

// トースト
let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  placeToast(t);
  t.classList.add('show');
  // 続けて出したときは、前の「消す予約」を取り消す（前は、あとから出した知らせが 早く消えていた）
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); toastTimer = null; }, 2000);
}
// スマホ（たて向き）では、知らせを 下のボタンのすぐ上に出す。ボール遊び・なでる の知らせが出ていれば その上、メールの画面では 下の切り替えのすぐ上。
// パソコンと スマホの横向きは、場所を CSS で決めているので、ここでは何もしない
function placeToast(t) {
  const phone = window.matchMedia && window.matchMedia('(max-width: 768px)').matches && !window.matchMedia('(max-width: 900px) and (orientation: landscape)').matches;
  if (!phone) { t.style.bottom = ''; return; }
  const nav = document.getElementById('mobileNav'), mail = document.querySelector('.mail-panel');
  let top = nav && nav.getClientRects().length ? nav.getBoundingClientRect().top : window.innerHeight;
  if (!(mail && mail.classList.contains('mobile-show'))) {
    ['.actions', '#playBanner', '#pettingBanner', '#deliveryNote'].forEach((sel) => {
      const el = document.querySelector(sel);
      if (el && el.getClientRects().length) top = Math.min(top, el.getBoundingClientRect().top);
    });
  }
  t.style.bottom = Math.round(window.innerHeight - top + 8) + 'px';
}
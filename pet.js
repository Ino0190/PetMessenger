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
  diary: [],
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

// 日記は、本当にあった出来事から書く（以前は、決まった文から くじで選んでいたので、していないことも書いていた）。
// 出来事は noteEvent() で PET.events にためておき、flushDiary() が 日記の1回分にまとめる。
// 文の {e} は 文の終わり（どうぶつで変える）、{who} は 相手、{pet} は 相手のペット、{me} は 自分の名前、{sky} は 空の様子。
const DIARY_LINES = {
  // ほかの人との出来事
  careGotPet: '{who}に、なでなで してもらった{e}。うれしかった{e}。',
  careGotSnack: '{who}に、おやつを もらった{e}。おいしかった{e}。',
  visitor: '{who}が、メールを とどけに きた{e}。いっしょに あそんだ{e}。',
  careGavePet: 'あそびに きた {pet}が、なでなで してもらってた{e}。{me}も してほしかった{e}。',
  careGaveSnack: 'あそびに きた {pet}が、おやつを もらってた{e}。{me}も ほしかった{e}。',
  deliver: '{who}の おへやへ、メールを とどけに いった{e}。',
  deliverAll: 'みんなの おへやへ、メールを とどけに いった{e}。',
  bottle: 'ボトルメールを ながした{e}。だれに とどいたかな。',
  // 世話をしてもらったこと
  feed: 'おやつを もらった{e}。おいしかった{e}。',
  pet: 'なでなで してもらった{e}。きもちよかった{e}。',
  bath: 'おふろに はいった{e}。からだが ぽかぽかに なった{e}。',
  play: 'ボールで あそんでもらった{e}。たのしかった{e}。',
  // 自分で したこと
  window: 'まどから そとを みた{e}。{sky}',
  read: 'ほんだなの ほんを よんだ{e}。',
  water: 'うえきに おみずを あげた{e}。',
  bed: 'ベッドで ぐっすり ねた{e}。',
  kotatsu: 'こたつで ごろごろ した{e}。あったかかった{e}。',
  rug: 'カーペットの うえで ごろごろ した{e}。',
  nap: 'すわったまま うとうと した{e}。',
  hungry: 'おなかが すいて、ごはんの まえで まってた{e}。',
  fishFeed: 'きんぎょに えさを あげた{e}。ぱくぱく たべてた{e}。',
  fishLook: 'きんぎょを ながめた{e}。すいすい およいでた{e}。',
};
// 窓から見えた空の様子（window_view.js が知らせる 天気と時間帯）
const DIARY_SKY = {
  rain: 'あめが ふってた{e}。',
  snow: 'ゆきが ふってた{e}。',
  cloud: 'くもが いっぱい だった{e}。',
  clear: { morning: 'あさの そらが きれい だった{e}。', day: 'いい おてんき だった{e}。', evening: 'ゆうやけが きれい だった{e}。', night: 'ほしが きらきら してた{e}。' },
};
// 日記に書く順番を決めるための組。1回分には、人との出来事を先に入れ、合わせて4つまで書く
const DIARY_GROUPS = [
  ['careGotPet', 'careGotSnack', 'visitor', 'careGavePet', 'careGaveSnack', 'deliver', 'deliverAll', 'bottle'],
  ['feed', 'pet', 'bath', 'play'],
  ['window', 'read', 'water', 'bed', 'kotatsu', 'rug', 'nap', 'hungry', 'fishFeed', 'fishLook'],
];
const DIARY_WAIT_MS = 10 * 60 * 1000; // 出来事が、これだけ たまったままなら、日記に書く

// ペットからの手紙。日記と同じ出来事の中から、いちばん伝えたいことを 1つだけ選んで、かいぬしに あてて書く
// （以前は、決まった文から くじで選んで 平均5分に1通 送っていたので、していないことも書き、人からのメールを埋もれさせていた）。
// 1日に1通まで。書くことが無い日は 送らない。文の印は DIARY_LINES と同じで、{day} は「きょう」「きのう」「このあいだ」、{n} は日数。
const LETTER_LINES = {
  careGotPet: '{day}、{who}に なでなで してもらった{e}。とっても うれしかった{e}。また おつかいに いきたい{e}。',
  careGotSnack: '{day}、{who}に おやつを もらった{e}。おいしかった{e}。{who}に おれいの おてがみを かいてほしい{e}。とどけるのは まかせてね。',
  visitor: '{day}、{who}が あそびに きてくれた{e}。いっしょに いられて うれしかった{e}。つぎは こっちから いきたい{e}。',
  careGavePet: '{day}、あそびに きた {pet}を なでて あげてたでしょ。ちゃんと みてた{e}。{me}のことも、なでてほしい{e}。',
  careGaveSnack: '{day}、あそびに きた {pet}に おやつを あげてたでしょ。やさしいなって おもった{e}。{me}も ほしかった{e}。',
  deliver: '{day}、{who}の おへやまで おてがみを とどけに いった{e}。ちゃんと わたせた{e}。おへんじが くると いいな。',
  deliverAll: '{day}、みんなの おへやを まわって、おてがみを とどけた{e}。いっぱい あるいた{e}。みんな、よんでくれたかな。',
  bottle: '{day}、ボトルメールを ながしに いった{e}。だれが ひろって くれたのかな。{me}も しらないんだ{e}。',
  feed: '{day}の おやつ、おいしかった{e}。ありがとう。また ほしい{e}。',
  pet: '{day}、なでなで してくれて ありがとう。きもちよかった{e}。また してほしい{e}。',
  bath: '{day}の おふろ、きもちよかった{e}。ふわふわに なった{e}。あらってくれて ありがとう。',
  play: '{day}、ボールで あそんでくれて ありがとう。いっぱい はしった{e}。つぎは もっと とおくに なげてね。',
  window: '{day}、まどから そとを みた{e}。{sky}いっしょに みたかった{e}。',
  read: '{day}、ほんだなの ほんを よんだ{e}。むずかしい じは とばした{e}。こんど、よんで きかせてね。',
  water: '{day}、うえきに おみずを あげておいた{e}。おおきく なると いいな。',
  bed: '{day}、ベッドで ぐっすり ねちゃった{e}。ねてる あいだに きたら、おこしてね。',
  kotatsu: '{day}、こたつで ごろごろ した{e}。あったかかった{e}。こんど いっしょに はいろうね。',
  rug: '{day}、カーペットの うえで ごろごろ した{e}。ふかふかで、すきな ばしょ なんだ{e}。',
  nap: '{day}、すわったまま うとうと しちゃった{e}。ないしょに しておいてね。',
  hungry: '{day}、おなかが すいて、ごはんの まえで まってた{e}。おやつを くれたら うれしい{e}。',
  fishFeed: '{day}、きんぎょに えさを あげた{e}。ぱくぱく たべてて、かわいかった{e}。おせわは まかせてね。',
  fishLook: '{day}、きんぎょを ながめてた{e}。すいすい およいでた{e}。こんど いっしょに みようね。',
  // さみしいときの手紙。本当に そうだったときだけ書く（letterChoice が決める）
  lonelyAway: 'さいきん、ひとりぼっちだなあって おもってた{e}。{n}にちぶりに きてくれて、うれしい{e}。きょうは いっぱい あそぼうね。',
  lonelyFriend: 'さいきん、だれも あそびに こない{e}。ひとりぼっちだなあ。だれかに おてがみを かいてくれたら、すぐ とどけに いく{e}。',
  lonelyDay: 'きのうは、ひとりで すごした{e}。さいきん、ひとりぼっちだなあ。きょうは ちょっとだけ、なでてほしい{e}。',
};
const LETTER_LONELY_DAYS = 3;                // さみしい手紙は、これだけ日をあける。だれも来ない日が これだけ続いたときも、さみしい と思う
const LETTER_AWAY_DAYS = 2;                  // かいぬしが これだけ来なかったら、さみしい と思う
const LETTER_SAME_DAY_MS = 15 * 60 * 1000;   // きょうの出来事を きょうの手紙に書くのは、最初の出来事から これだけたったあと
let petAwayDays = 0;                         // 前に この画面を開いてから、何日たっていたか（applyTimeDecay が入れる）
const petOpenedAt = Date.now();              // この画面を開いた時刻

let petAnimFrame = null;

function initPet() {
  // localStorageから復元
  const saved = localStorage.getItem('postpet_state');
  if (saved) {
    const s = JSON.parse(saved);
    Object.assign(PET, s);
  }
  if (!Array.isArray(PET.diary)) PET.diary = [];
  if (!Array.isArray(PET.events)) PET.events = [];       // まだ日記に書いていない出来事
  if (!Array.isArray(PET.letterEvents)) PET.letterEvents = []; // まだ手紙に書いていない出来事
  if (!PET.lastFriendAt) PET.lastFriendAt = Date.now();  // 最後に、ほかの人やペットとの出来事が あった時刻
  if (!Array.isArray(PET.careSeen)) PET.careSeen = [];   // もう受け取った「かわいがってもらった知らせ」の番号（mail.js が使う）
  // セットアップから名前を読み取り
  const setup = localStorage.getItem('postpet_setup');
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
  // 自動日記
  setInterval(autoWriteDiary, 60000);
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

function drawPet() {
  if (!roomCtx) return;
  // 部屋を再描画してからペットを上に描く
  drawRoom();
  const w = roomW / devicePixelRatio;
  const h = roomH / devicePixelRatio;
  const ctx = roomCtx;
  const px = PET.x * w;
  const py = PET.y * h;
  const size = Math.min(w, h) * 0.24;
  const bob = Math.sin(PET.bobPhase) * 3;

  ctx.save();
  ctx.translate(px, py + bob);

  // 影
  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  ctx.beginPath();
  ctx.ellipse(0, size * 0.5, size * 0.5, size * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();

  // ペット本体（ピンクのクマ）
  const s = PET.direction;
  drawMomo(ctx, 0, 0, size, s);

  // 状態表示
  if (PET.state === 'sleep') {
    ctx.font = `${size * 0.4}px sans-serif`;
    ctx.fillText('💤', size * 0.3, -size * 0.6);
  }
  if (PET.state === 'eat') {
    ctx.font = `${size * 0.35}px sans-serif`;
    ctx.fillText('🍰', -size * 0.5, -size * 0.1);
  }

  // リアクション吹き出し
  if (PET.reaction) {
    ctx.font = `${size * 0.5}px sans-serif`;
    ctx.textAlign = 'center';
    const ry = -size * 0.9 + Math.sin(PET.bobPhase * 2) * 2;
    ctx.fillText(PET.reaction, 0, ry);
  }

  ctx.restore();
}


// モモ（ピンクのクマ）を描画
function drawMomo(ctx, cx, cy, size, dir) {
  const r = size * 0.4;
  // 耳
  ctx.fillStyle = '#f8a4c8';
  ctx.beginPath();
  ctx.arc(cx - r * 0.7 * dir, cy - r * 0.9, r * 0.3, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.7 * dir, cy - r * 0.9, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  // 耳の内側
  ctx.fillStyle = '#f472b6';
  ctx.beginPath();
  ctx.arc(cx - r * 0.7 * dir, cy - r * 0.9, r * 0.15, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.7 * dir, cy - r * 0.9, r * 0.15, 0, Math.PI * 2);
  ctx.fill();
  // 体
  ctx.fillStyle = '#f8a4c8';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.4, r * 0.6, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // 頭
  ctx.fillStyle = '#f8a4c8';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.2, r, 0, Math.PI * 2);
  ctx.fill();
  // 顔の白い部分
  ctx.fillStyle = '#fce4ec';
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * 0.05, r * 0.6, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // 目
  const eyeState = PET.state === 'sleep' ? 'closed' : 'open';
  const ex = r * 0.25 * dir;
  if (eyeState === 'open') {
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(cx - ex, cy - r * 0.2, r * 0.08, 0, Math.PI * 2);
    ctx.arc(cx + ex, cy - r * 0.2, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
    // ハイライト
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx - ex + r * 0.02, cy - r * 0.23, r * 0.03, 0, Math.PI * 2);
    ctx.arc(cx + ex + r * 0.02, cy - r * 0.23, r * 0.03, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - ex - r * 0.06, cy - r * 0.2);
    ctx.lineTo(cx - ex + r * 0.06, cy - r * 0.2);
    ctx.moveTo(cx + ex - r * 0.06, cy - r * 0.2);
    ctx.lineTo(cx + ex + r * 0.06, cy - r * 0.2);
    ctx.stroke();
  }
  // 鼻
  ctx.fillStyle = '#e91e63';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.02, r * 0.07, r * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  // 口
  ctx.strokeStyle = '#c2185b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (PET.happy > 60) {
    ctx.arc(cx, cy + r * 0.05, r * 0.12, 0.1, Math.PI - 0.1);
  } else {
    ctx.arc(cx, cy + r * 0.18, r * 0.1, Math.PI + 0.2, -0.2);
  }
  ctx.stroke();
  // 手
  ctx.fillStyle = '#f8a4c8';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.7, cy + r * 0.3, r * 0.15, r * 0.2, -0.3, 0, Math.PI * 2);
  ctx.ellipse(cx + r * 0.7, cy + r * 0.3, r * 0.15, r * 0.2, 0.3, 0, Math.PI * 2);
  ctx.fill();
  // 足
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.3, cy + r * 0.85, r * 0.2, r * 0.12, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + r * 0.3, cy + r * 0.85, r * 0.2, r * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
}


// ユーザーアクション
function petAction(action) {
  if (PET.delivering) {
    showToast(PET.name + 'は おでかけちゅう だよ');
    return;
  }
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
  const lastSave = localStorage.getItem('postpet_lastSave');
  if (lastSave) {
    const elapsed = (Date.now() - parseInt(lastSave)) / 60000; // 分
    petAwayDays = dayDiff(parseInt(lastSave), Date.now());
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
  const diaryTitle = document.querySelector('.diary-card h3');
  if (diaryTitle) diaryTitle.textContent = '📔 ' + PET.name + 'のひみつにっき';
  // 名前の長さで上の帯の高さが変わることがあるので、その下に置くもの（絵文字・スピーカーのボタン）の位置を測り直す
  if (typeof measureReactionArea === 'function') measureReactionArea();
}

// 保存
function savePet() {
  const { x, y, targetX, targetY, hunger, clean, happy, diary, name, events, careSeen, fishFed, letterEvents, lastFriendAt, lastLetter, lastLonelyAt } = PET; // fishFed = 金魚に えさをやった日
  localStorage.setItem('postpet_state', JSON.stringify({ x, y, targetX, targetY, hunger, clean, happy, diary, name, events, careSeen, fishFed, letterEvents, lastFriendAt, lastLetter, lastLonelyAt }));
  localStorage.setItem('postpet_lastSave', Date.now().toString());
}

// 日記
// 出来事を1つ ためる。kind は DIARY_LINES の名前。data は { who, pet, sky, part }（要るものだけ）。
// まだ日記に書いていない 同じ出来事（同じ相手）が あれば、重ねて ためない。
function noteEvent(kind, data) {
  if (!DIARY_LINES[kind]) return;
  if (!Array.isArray(PET.events)) PET.events = [];
  const d = data || {};
  const ev = { t: Date.now(), k: kind };
  ['who', 'pet', 'sky', 'part'].forEach((f) => { if (d[f]) ev[f] = String(d[f]).slice(0, 60); });
  if (!d.guide) noteLetterEvent(ev); // 案内役が来たことは、日記にだけ書く
  if (PET.events.some((o) => o.k === ev.k && (o.who || '') === (ev.who || '') && (o.pet || '') === (ev.pet || ''))) return;
  PET.events.push(ev);
  if (PET.events.length > 30) PET.events.shift();
  savePet();
}

// 日記の文の終わり。どうぶつで変える（ネコ = にゃ、イヌ = わん、クマ = よ）
function diaryEnding() {
  let animal = 'bear';
  try { animal = (JSON.parse(localStorage.getItem('postpet_setup') || '{}').animal) || 'bear'; } catch (e) { /* クマのまま */ }
  return animal === 'cat' ? 'にゃ' : animal === 'dog' ? 'わん' : 'よ';
}

// 出来事1つを、日記の文にする
function diaryLine(ev, e) {
  return fillLine(DIARY_LINES[ev.k], ev, e);
}

// 文の中の印（{who} など）を、出来事の中身に置きかえる（日記と手紙で使う）
function fillLine(line, ev, e) {
  let sky = '';
  if (ev.k === 'window' && ev.sky) {
    const s = DIARY_SKY[ev.sky];
    sky = typeof s === 'string' ? s : (s && (s[ev.part] || s.day)) || '';
  }
  // 名前に $ が入っていても そのまま出るよう、置きかえる文字は関数で渡す
  return line
    .replace('{sky}', () => sky)
    .replace(/\{e\}/g, () => e)
    .replace(/\{who\}/g, () => ev.who || 'だれか')
    .replace(/\{pet\}/g, () => ev.pet || 'おともだち')
    .replace(/\{me\}/g, () => PET.name);
}

// ── ペットからの手紙 ──
// 2つの時刻が、暦の上で何日はなれているか（同じ日なら 0、きのうなら 1）
function dayDiff(from, to) {
  const a = new Date(from), b = new Date(to);
  return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
}

// 手紙に書く候補として、出来事を残しておく。日記に書くと PET.events は空になるので、別に ためる。同じ日の 同じ出来事は 1つだけ
function noteLetterEvent(ev) {
  if (!LETTER_LINES[ev.k]) return;
  if (!Array.isArray(PET.letterEvents)) PET.letterEvents = [];
  if (DIARY_GROUPS[0].includes(ev.k)) PET.lastFriendAt = ev.t;
  if (PET.letterEvents.some((o) => o.k === ev.k && (o.who || '') === (ev.who || '') && (o.pet || '') === (ev.pet || '') && dayDiff(o.t, ev.t) === 0)) return;
  PET.letterEvents.push({ ...ev });
  if (PET.letterEvents.length > 60) PET.letterEvents.shift();
}

// いま、どの手紙を書くかを決める。{ kind, ev, upTo } を返す（upTo = この時刻までの出来事は、もう手紙に書かない）。書くことが無ければ null
function letterChoice(now) {
  const last = PET.lastLetter;
  if (last && dayDiff(last.t, now) <= 0) return null; // 1日に1通まで
  const evs = Array.isArray(PET.letterEvents) ? PET.letterEvents : [];
  const past = evs.filter((ev) => dayDiff(ev.t, now) > 0);
  const today = evs.filter((ev) => dayDiff(ev.t, now) <= 0);
  const inGroup = (list, g) => list.filter((ev) => DIARY_GROUPS[g].includes(ev.k));
  // 人との出来事 → 世話をしてもらったこと → 自分でしたこと の順に選ぶ。同じ組の中では、前の手紙と ちがう出来事で、新しいもの
  const best = (list, groups) => {
    for (const g of groups) {
      const c = inGroup(list, g);
      if (c.length) return c.filter((ev) => !last || ev.k !== last.k).pop() || c[c.length - 1];
    }
    return null;
  };
  const upToPast = past.length ? past[past.length - 1].t : 0;
  const lonelyOk = !PET.lastLonelyAt || dayDiff(PET.lastLonelyAt, now) >= LETTER_LONELY_DAYS;
  const afterLonely = !!last && last.k.startsWith('lonely') && past.length > 0; // さみしい手紙は、書くことが あるときは 続けない
  // 何日も来なかった かいぬしが、来てくれた（きょう もう だれかに会っていたら、さみしくない）
  if (lonelyOk && !afterLonely && petAwayDays >= LETTER_AWAY_DAYS && dayDiff(petOpenedAt, now) === 0 && inGroup(today, 0).length === 0) return { kind: 'lonelyAway', ev: { n: petAwayDays }, upTo: 0 };
  const talked = best(past, [0, 1]);
  if (talked) return { kind: talked.k, ev: talked, upTo: upToPast };
  if (lonelyOk && !afterLonely && typeof myRoom !== 'undefined' && myRoom && dayDiff(PET.lastFriendAt || now, now) >= LETTER_LONELY_DAYS) return { kind: 'lonelyFriend', ev: {}, upTo: upToPast };
  // きのうは この部屋を開いていたのに、だれとも 何も しなかった
  if (lonelyOk && !afterLonely && past.some((ev) => dayDiff(ev.t, now) === 1)) return { kind: 'lonelyDay', ev: {}, upTo: upToPast };
  const alone = best(past, [2]);
  if (alone) return { kind: alone.k, ev: alone, upTo: upToPast };
  // きょうの出来事は、人とのことか 世話をしてもらったことだけを、しばらくたってから書く
  const fresh = best(today, [0, 1]);
  if (fresh && now - today[0].t >= LETTER_SAME_DAY_MS) return { kind: fresh.k, ev: fresh, upTo: now };
  return null;
}

// 手紙を1通 書く。{ kind, text } を返す。書くことが無ければ null。書いた出来事は、候補から消す
function writePetLetter() {
  const now = Date.now();
  const c = letterChoice(now);
  if (!c) return null;
  const days = c.ev.t ? dayDiff(c.ev.t, now) : 0;
  const line = LETTER_LINES[c.kind]
    .replace('{day}', days <= 0 ? 'きょう' : days === 1 ? 'きのう' : 'このあいだ')
    .replace('{n}', String(c.ev.n || ''));
  const text = fillLine(line, c.ev, diaryEnding());
  PET.letterEvents = PET.letterEvents.filter((ev) => ev.t > c.upTo);
  PET.lastLetter = { t: now, k: c.kind };
  if (c.kind.startsWith('lonely')) PET.lastLonelyAt = now;
  savePet();
  return { kind: c.kind, text };
}

// たまった出来事を、日記の1回分にまとめて書く。書いたら true。
// force を付けないときは、いちばん古い出来事が DIARY_WAIT_MS より前のときだけ書く（1つ起きるたびに 1回分を書かないため）
function flushDiary(force) {
  const evs = Array.isArray(PET.events) ? PET.events : [];
  if (evs.length === 0) return false;
  if (!force && Date.now() - evs[0].t < DIARY_WAIT_MS) return false;
  // 人との出来事 → 世話 → 自分でしたこと の順に、合わせて4つまで選ぶ。書くときは、起きた順に並べる
  const picked = [];
  const limits = [3, 2, 2];
  DIARY_GROUPS.forEach((kinds, g) => {
    evs.filter((ev) => kinds.includes(ev.k)).slice(-limits[g]).forEach((ev) => { if (picked.length < 4) picked.push(ev); });
  });
  picked.sort((a, b) => a.t - b.t);
  const e = diaryEnding();
  PET.diary.unshift({
    date: new Date().toLocaleString('ja-JP'),
    text: picked.map((ev) => diaryLine(ev, e)).join(''),
  });
  if (PET.diary.length > 20) PET.diary.pop();
  PET.events = [];
  savePet();
  // メールの欄で「ひみつ日記」を開いていたら、すぐ出す
  if (typeof currentTab !== 'undefined' && currentTab === 'diary' && typeof renderMailList === 'function') renderMailList();
  return true;
}

// 1分ごとに呼ばれる。出来事が たまっていれば、日記に書く
function autoWriteDiary() {
  flushDiary(false);
}

let diaryPage = 0;

function showDiary() {
  // 遊ぶ/なでるモード中なら自動で解除してから日記を開く
  if (typeof playMode !== 'undefined' && playMode) exitPlayMode();
  if (typeof pettingMode !== 'undefined' && pettingMode) exitPettingMode();
  flushDiary(true); // たまっている出来事を、先に日記へ書く
  diaryPage = 0;
  renderDiaryPage();
  document.getElementById('diaryOverlay').classList.add('show');
}

function renderDiaryPage() {
  const el = document.getElementById('diaryContent');
  document.querySelector('.diary-card h3').textContent = '📔 ' + PET.name + 'のひみつにっき';

  if (PET.diary.length === 0) {
    el.innerHTML = '<p style="font-size:18px;text-align:center;padding:20px 0">まだ にっきは ないよ</p>';
    return;
  }

  const total = PET.diary.length;
  diaryPage = Math.max(0, Math.min(diaryPage, total - 1));
  const entry = PET.diary[diaryPage];

  // 日記本文には他ユーザー由来の文字列（配達先ペット名）が含まれるため必ずエスケープする（保存型XSS対策）
  el.innerHTML = `
    <div style="text-align:center;margin-bottom:16px">
      <span style="font-size:14px;color:#a0855a">${diaryPage + 1} / ${total}</span>
    </div>
    <div style="text-align:center;margin-bottom:8px">
      <span style="font-size:16px;color:#92400e;font-weight:600">${esc(entry.date)}</span>
    </div>
    <p style="font-size:18px;line-height:2;padding:12px 0;min-height:80px">${esc(entry.text)}</p>
    <div style="display:flex;justify-content:space-between;margin-top:20px">
      <button onclick="diaryPrev()" style="background:${diaryPage < total - 1 ? '#d97706' : '#ccc'};color:#fff;border:none;border-radius:8px;padding:10px 24px;font-size:18px;cursor:pointer" ${diaryPage >= total - 1 ? 'disabled' : ''}>← まえ</button>
      <button onclick="diaryNext()" style="background:${diaryPage > 0 ? '#d97706' : '#ccc'};color:#fff;border:none;border-radius:8px;padding:10px 24px;font-size:18px;cursor:pointer" ${diaryPage <= 0 ? 'disabled' : ''}>つぎ →</button>
    </div>
  `;
}

function diaryPrev() {
  diaryPage++;
  renderDiaryPage();
}

function diaryNext() {
  diaryPage--;
  renderDiaryPage();
}

function closeDiary() {
  document.getElementById('diaryOverlay').classList.remove('show');
}

// 配達。自分のペットが ドアから出て、窓の外を走って届けに行き、帰ってくる。
// 前は、出ている間の5秒ほど 画面全体を暗くしていたので、いちばん見せたい所が見えず、待つ間に何もできなかった。
// deliver は、本当に届ける処理（mail.js）。届いたら 知らせの文、届かなかったら null を返す
const DELIVER_ARRIVE_MS = 4000; // 部屋を出てから、相手に届けるまで。相手の部屋では、窓の外を通りすぎてから ドアに着く（room.js の PASSER_SEC）
const DELIVER_LIMIT_MS = 6000;  // 通信がおそいとき、これだけ待ったら いったん帰ってくる
function startDelivery(to, deliver) {
  if (typeof playMode !== 'undefined' && playMode) exitPlayMode();
  if (pettingMode) exitPettingMode();
  // 寝ていたら起こす
  if (PET.state === 'sleep' || PET.state === 'lyingOnRug' || PET.state === 'sitting') {
    wakeUpPet();
  }
  PET.delivering = true;
  PET.state = 'wander';

  const setup = JSON.parse(localStorage.getItem('postpet_setup') || '{}');
  const note = document.getElementById('deliveryNote');
  const text = document.getElementById('deliveryText');
  const toName = to === 'みんな' || to === 'だれか' ? to : to + 'さん';
  document.getElementById('deliveryEmoji').textContent = setup.animal === 'cat' ? '🐱' : setup.animal === 'dog' ? '🐶' : '🐻';
  text.textContent = `${toName}へ とどけに いってくる${diaryEnding()}！`;
  note.classList.add('show');
  mobileShowRoom(document.querySelector('.mobile-nav button')); // スマホでは、出かけるところが見えるように 部屋の画面にする

  // 3D演出: ドアに歩いて出ていく
  deliveryWalkToDoor(async () => {
    // 部屋を出たことを、同じURLの人に知らせる（その人たちの窓の外を、このペットが通る。mail.js の markPetOut）
    if (typeof markPetOut === 'function') markPetOut();
    queueWindowPasser(setup.color, setup.animal, true); // 自分の部屋の窓からも、走っていくところが見える
    text.textContent = `いま、${toName}の ところへ むかっているよ`;
    PET.clean = Math.max(0, PET.clean - 10);
    await waitMs(DELIVER_ARRIVE_MS);

    let back = false; // もう帰ってきたか
    const job = deliver().then((msg) => {
      if (back && msg) showToast(msg); // 帰ってきたあとで、やっと届いた
      return msg;
    });
    const msg = await Promise.race([job, waitMs(DELIVER_LIMIT_MS)]);
    if (msg) text.textContent = `${toName}に わたせた${diaryEnding()}！`;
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
          noteEvent('pet'); // 5回なでてもらったら、日記に書く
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
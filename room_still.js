// room_still.js — 3Dが動かないブラウザでも、入居と手紙を使えるようにする
//
// AIが動かすブラウザや 古い機種では、3D（WebGL）が使えないことがある。前は、3Dの部屋を作るところで止まって、
// その後ろにある手紙の用意（mail.js の initMail）まで進まず、入居の登録も されなかった。
// いまは、部屋を出せなければ静止画に替えて、入居・手紙を書く・手紙を読む は、同じように動かす。
// ペットが動く演出（届けに行く・届けに来る・おふろ など）だけを しない。
//
// URL に ?3d=off を付けると、3Dが使えるブラウザでも、この画面になる（動きが とても おそいとき・確かめるとき用）

let room3D = false; // 3Dの部屋が動いているか。ほかのファイルは、これを見て 3Dの演出をするかを決める
const STILL_FORCE = /[?&]3d=off(&|$)/.test(location.search);
// 絵は still フォルダーにある。3Dの部屋とペットを、そのまま写したもの。
// ペットの絵は、横に3つ並んでいる: 体の色がつく部分の明るさ・色のつかない部分（目や おなか）・切りぬく形。
// 重ねて、選んだ色のペットを作る。
const STILL_W = 1400, STILL_H = 1120;                 // 部屋の絵の大きさ
const STILL_AT = [0.42, 0.62];                        // 画面に入りきらないとき、絵のどのあたりを見せるか（横・たて）
const STILL_PET = { bear: [529.7, 592, 212, 289], cat: [527.3, 573, 218, 312.3], dog: [517.7, 605.3, 224, 275.7], mochi: [520.3, 598.7, 290.7, 281], kumocchi: [498, 579, 269, 269] }; // 部屋の絵の中で、ペットを置く所（左・上・幅・高さ）
const STILL_EMOJI = { bear: '🐻', cat: '🐱', dog: '🐶', mochi: '⚪', kumocchi: '☁️' };

// ── 部屋を出す ──
// 3Dの部屋を出す。出せないときは 静止画にする。どちらになっても、この後ろの用意（手紙など）は続ける
function startRoom() {
  if (!STILL_FORCE) {
    try {
      initRoom();
      room3D = true;
      return;
    } catch (e) {
      console.warn('[PetMessenger] 3Dの部屋を出せないので、静止画にします:', e && e.message);
    }
  }
  room3D = false;
  // 途中まで作ったものが残っていると、動いていると まちがえるので、無かったことにする
  window.removeEventListener('resize', onResize);
  scene = petGroup = roomGroup = null;
  showStillRoom();
}

function stillImage(name) {
  return new Promise((ok, ng) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ng(new Error(name + ' を読めない'));
    img.src = 'still/' + name;
  });
}
// 選んだ色のペットの絵を作る。絵を読めなかったときは、絵文字にする
async function stillPet(animal, color) {
  const kind = STILL_PET[animal] ? animal : 'bear';
  const c = document.createElement('canvas'), g = c.getContext('2d');
  try {
    if (kind === 'kumocchi') {
      const img = await stillImage('kumocchi.svg');
      c.width = c.height = 440;
      g.drawImage(img, 0, 0, c.width, c.height);
      return c;
    }
    const img = await stillImage(kind + '.png'), w = img.width / 3, h = img.height;
    const put = (i, how) => { g.globalCompositeOperation = how; g.drawImage(img, w * i, 0, w, h, 0, 0, w, h); };
    c.width = w; c.height = h;
    put(0, 'source-over');
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = safeColor(color) || '#ffb347';
    g.fillRect(0, 0, w, h);
    put(1, 'lighter');
    put(2, 'destination-in');
  } catch (e) {
    c.width = c.height = 300;
    g.font = '240px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(STILL_EMOJI[kind], 150, 165);
  }
  return c;
}
// 前のキャンバスは、3Dを始めようとして 使えなくなっていることがあるので、新しいものに取りかえる
function freshCanvas(id, w, h) {
  const old = document.getElementById(id), c = document.createElement('canvas');
  c.id = id; c.width = w; c.height = h;
  c.style.cssText = old.style.cssText;
  old.replaceWith(c);
  return c;
}

async function showStillRoom() {
  const area = document.querySelector('.room-area'), cfg = guideSetup(), animal = STILL_PET[cfg.animal] ? cfg.animal : 'bear';
  const c = freshCanvas('roomCanvas', STILL_W, STILL_H), g = c.getContext('2d');
  area.classList.add('still');
  c.style.objectPosition = STILL_AT[0] * 100 + '% ' + STILL_AT[1] * 100 + '%';
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', (cfg.name || 'ミハル') + (animal === 'kumocchi' ? 'が へやに いる え' : 'が へやで てを ふっている え'));
  window.addEventListener('resize', placeStillParts);
  // スマホでは、部屋とメールの どちらか片方しか見えないので、使えるほうのメールを 先に開く
  const nav = document.querySelectorAll('.mobile-nav button')[1];
  if (nav) mobileShowMail(nav);
  g.fillStyle = '#e6d6ba';
  g.fillRect(0, 0, STILL_W, STILL_H);
  const [room, pet] = await Promise.all([stillImage('room.jpg').catch(() => null), stillPet(animal, cfg.color)]);
  const [x, y, w, h] = STILL_PET[animal];
  if (room) g.drawImage(room, 0, 0, STILL_W, STILL_H);
  g.fillStyle = 'rgba(90,55,20,0.22)'; // 足もとの かげ
  g.beginPath();
  g.ellipse(x + (animal === 'mochi' ? 110 : w * 0.42), y + h - 12, 82, 24, 0, 0, Math.PI * 2);
  g.fill();
  g.drawImage(pet, x, y, w, h);
}

// 部屋の絵の中の場所を、画面の場所に直す（絵は、部屋の欄いっぱいに広げて、はみ出した分は切ってある）
function stillPoint(x, y) {
  const area = document.querySelector('.room-area'), w = area.clientWidth, h = area.clientHeight;
  const s = Math.max(w / STILL_W, h / STILL_H);
  return [(w - STILL_W * s) * STILL_AT[0] + x * s, (h - STILL_H * s) * STILL_AT[1] + y * s];
}
// ペットの頭の上の絵文字と、メモの印を置く
function placeStillParts() {
  measureReactionArea();
  document.getElementById('stillNote').style.top = document.getElementById('soundBtn').style.top;
  const put = (id, x, y) => { const p = stillPoint(x, y); document.getElementById(id).style.transform = 'translate(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px) translate(-50%, -100%)'; };
  put('petReaction', 625, 585);
  put('memoBtn', 850, 850); // 机の上の紙は 描いてないので、メモの印は、読んだあとも出しておく
  document.getElementById('memoBtn').classList.toggle('show', !!PET.memo);
}
let stillTimer = null;
function stillReact(emoji) {
  const el = document.getElementById('petReaction');
  placeStillParts();
  el.textContent = emoji;
  el.classList.add('show');
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

// ── ペットの世話（下の4つのボタン）──
// 動きは出せないので、目盛りと知らせだけを変える
function stillAction(action) {
  const act = {
    feed: { hunger: 20, happy: 5, emoji: '😋', text: 'おやつ あげたよ！' },
    pet: { hunger: 0, happy: 10, emoji: '❤️', text: PET.name + 'を なでなで したよ！' },
    bath: { clean: 30, happy: 5, emoji: '🛁', text: PET.name + 'は おふろに はいったよ！' },
    play: { hunger: 0, happy: 10, emoji: '🎾', text: PET.name + 'と ボールで あそんだよ！' },
  }[action];
  if (!act) return;
  ['hunger', 'clean', 'happy'].forEach((k) => { PET[k] = Math.min(100, PET[k] + (act[k] || 0)); });
  noteEvent(action);
  updateUI();
  savePet();
  stillReact(act.emoji);
  showToast(act.text);
}

// ── 手紙を届ける ──
// 3Dのときは、ペットがドアを出てから deliver（本当に届ける処理。mail.js）を呼ぶ。ここでは、すぐに1回だけ呼ぶ。
// deliver は、届いたら知らせの文を、届かなかったら null を返す（書いた文を戻すのは、deliver がする）
async function deliverWithoutRoom(deliver) {
  PET.delivering = true; // 続けて2回押しても、2通にならないように
  await waitMs(0);       // 先に、書いた欄を空にさせる（すぐに失敗したとき、戻した文が あとから消されないように）
  const job = deliver();
  const msg = await Promise.race([job, waitMs(DELIVER_LIMIT_MS)]);
  PET.delivering = false;
  if (msg) {
    PET.clean = Math.max(0, PET.clean - 10);
    PET.happy = Math.min(100, PET.happy + 10);
    updateUI();
    savePet();
    stillReact('📬');
    showToast(msg);
  } else if (msg === undefined) {
    showToast('📡 つうしんが おそいみたい。とどいたら しらせるね');
    job.then((late) => { if (late) showToast(late); });
  }
}

// ── ペットを選ぶ画面 ──
let stillPreviewNo = 0;
async function drawStillPreview() {
  const no = ++stillPreviewNo, pet = await stillPet(setupAnimal, setupColor);
  if (no !== stillPreviewNo) return; // 絵を用意している間に、ほかの色や どうぶつが選ばれた
  const k = window.devicePixelRatio > 1 ? 2 : 1, c = freshCanvas('setupCanvas', 160 * k, 160 * k), g = c.getContext('2d');
  c.style.width = c.style.height = '160px';
  const s = Math.min(150 / pet.width, 150 / pet.height) * k;
  g.drawImage(pet, (c.width - pet.width * s) / 2, (c.height - pet.height * s) / 2, pet.width * s, pet.height * s);
}

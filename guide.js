// guide.js — はじめての人に、案内役のペットが 最初の一通を届けに来る。読んだあと、だれかに送るところまでつなぐ
//
// ペットを決めた直後に、案内役のハコブが 窓の外を走り、ドアから入ってきて、手紙を渡す。
// 「ペットが手紙を持って遊びに来るアプリ」だということを、説明を読まなくても分かるようにするため。
// ハコブは本物の相手ではないので、名前にも手紙にも「案内役」と書く（だれかから届いたと 思わせない）。
// 届けに来る動きは、ほかの人のペットと同じ（mail.js の queueVisit、room.js の visitorPetArrive）。データベースには何も書かない。

const GUIDE_UID = 'guide';
const GUIDE_NAME = 'あんないやくの ハコブ';
// 案内役は、自分のペットとは ちがう どうぶつ・ちがう色で来る（「ほかの だれかのペットが来た」と、見て分かるように）
const GUIDE_ANIMALS = { bear: 'cat', cat: 'dog', dog: 'bear', mochi: 'cat', kumocchi: 'dog' };
const GUIDE_COLORS = ['#3d9fd6', '#e8437e', '#33a95e', '#8a5fdc', '#ffb347']; // この中から、自分のペットの色と いちばん はなれた色を選ぶ
const GUIDE_FIRST_MS = 4500;         // 自分のペットが 部屋に入って落ち着くまで待つ
const GUIDE_FORCE = /[?&]guide=1(&|$)/.test(location.search);      // 確かめ用: 案内役が もう一度来る
const GUIDE_SHOW_LOG = /[?&]guide=log(&|$)/.test(location.search); // 確かめ用: どこまで進んだかの記録を見る

// ── どこまで進んだかの記録 ──
// 「かわいいね」で終わったか、「だれかに送りたい」まで進んだかを、あとで見るため。初めての1回の時刻だけを残す。
// 記録は この端末のブラウザの中だけに置き、どこにも送らない。手紙の中身は残さない。
const GUIDE_STEPS = [
  ['arrive', '案内役の手紙が届いた'],
  ['read', '手紙を開いた'],
  ['care', '案内役のペットをかわいがった'],
  ['write', '「だれかに てがみを かく」を押した'],
  ['copy', 'URLをコピーした'],
  ['draft', '自分の文を書きはじめた'],
  ['toGuide', 'ハコブに手紙を書いた'],
  ['friend', '相手がつながった'],
  ['sent', '初めて人に送った'],
  ['reply', '届いた手紙に返事を書いた'],
  ['again', '別の日にまた開いた'],
];
function readGuideLog() {
  try { return JSON.parse(localStorage.getItem('petmessenger_guideLog') || '{}') || {}; } catch (e) { return {}; }
}
function guideLog(step) {
  const log = readGuideLog();
  if (log[step] || (step !== 'arrive' && !log.arrive)) return; // 案内役が来ていない人（前から使っている人）の分は、残さない
  log[step] = Date.now();
  localStorage.setItem('petmessenger_guideLog', JSON.stringify(log));
}
function showGuideLog() {
  const log = readGuideLog();
  const after = (ms) => ms < 60000 ? Math.round(ms / 1000) + '秒後' : ms < 3600000 ? Math.floor(ms / 60000) + '分' + Math.round(ms % 60000 / 1000) + '秒後' : new Date(log.arrive + ms).toLocaleString('ja-JP');
  document.querySelector('.letter-card h3').textContent = '最初の一通の記録';
  document.getElementById('letterContent').innerHTML = GUIDE_STEPS.map(([step, label]) => {
    const when = !log[step] ? 'まだ' : step === 'arrive' ? new Date(log.arrive).toLocaleString('ja-JP') : after(log[step] - log.arrive);
    return '<p style="display:flex;justify-content:space-between;gap:12px;font-size:15px;' + (log[step] ? '' : 'opacity:0.45;') + '"><span>' + esc(label) + '</span><span style="white-space:nowrap">' + esc(when) + '</span></p>';
  }).join('');
  showLetterCard(false);
}

// ── 案内役が来る ──
function guideSetup() {
  try { return JSON.parse(localStorage.getItem('petmessenger_setup') || '{}') || {}; } catch (e) { return {}; }
}
// ペットを決めたとき（index.html の confirmSetup）に呼ぶ。来る前に閉じても、次に開いたときに来るように、印を残しておく
function reserveGuide() {
  localStorage.setItem('petmessenger_guide', 'wait');
  localStorage.removeItem('petmessenger_guideLog');
  localStorage.removeItem('petmessenger_guidePost'); // ハコブとの文通（guide_letters.js）も、はじめから
}
// 画面の用意ができたあとに呼ぶ
function initGuide() {
  if (GUIDE_SHOW_LOG) { showGuideLog(); return; } // 記録を見るために開いたときは、「また開いた」に数えない
  if (GUIDE_FORCE) reserveGuide();
  initGuidePost(); // ハコブとの文通（guide_letters.js）
  const arrived = readGuideLog().arrive;
  if (arrived && dayDiff(arrived, Date.now()) > 0) guideLog('again');
  if (localStorage.getItem('petmessenger_guide') === 'wait') setTimeout(startGuide, room3D ? GUIDE_FIRST_MS : 0); // 静止画のときは、待たずに受信箱へ入れる
}
// 色あい（0〜360度の 色の輪の位置）
function hueOf(hex) {
  const n = parseInt(String(hex || '').replace('#', ''), 16) || 0;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 30; // 灰色・白・黒のときは、だいだい色のつもりで（反対の青が選ばれる）
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
function guideLook() {
  const cfg = guideSetup(), mine = hueOf(cfg.color);
  const gap = (hex) => { const d = Math.abs(hueOf(hex) - mine); return Math.min(d, 360 - d); };
  const animal = GUIDE_ANIMALS[cfg.animal] || 'cat';
  const colors = GUIDE_COLORS.filter((hex) => animal !== 'bear' || hex !== '#e8437e'); // ピンクのクマにはしない（index.html の BEAR_SKIP_COLOR と同じ色）
  return { animal, color: colors.sort((a, b) => gap(b) - gap(a))[0] };
}
function startGuide() {
  if (room3D && document.hidden) { setTimeout(startGuide, 1000); return; } // 来るところを見せたいので、画面が見えるまで待つ
  // もう ほかの人のペットが来ていたら、案内はいらない（本物の一通のほうがよい）
  if (!GUIDE_FORCE && (visitsStarted || visitQueue.length)) { localStorage.setItem('petmessenger_guide', 'done'); return; }
  const look = guideLook();
  const passing = typeof queueWindowPasser === 'function' && queueWindowPasser(look.color, look.animal);
  if (passing) showToast('あれ？ まどの そとに だれか いるよ');
  setTimeout(() => guideArrive(look), passing ? PASSER_SEC * 1000 : 0);
}
function guideArrive(look) {
  const cfg = guideSetup();
  const now = new Date();
  const mail = {
    id: 'guide_' + now.getTime(),
    from: GUIDE_UID, fromPetName: GUIDE_NAME, fromPetColor: look.color, fromPetAnimal: look.animal, fromOwnerName: '',
    subject: 'はじめまして！',
    body: (cfg.ownerName ? cfg.ownerName + 'さんへ\n\n' : '')
      + 'はじめまして。あんないやくの ハコブだよ。こうやって、ペットが てがみを もって、あいての おへやまで いくんだ。\n\n'
      + (cfg.name || 'ミハル') + 'には、だれの ところへ いってもらう？\n\n'
      + 'まだ だれも おもいつかなかったら、ハコブに かいてみて。かならず おへんじを もっていくよ。',
    date: now.toISOString(),
    read: false, fromPet: false, local: true, guide: true,
  };
  localStorage.setItem('petmessenger_guide', 'done');
  savePost({ ...readPost(), told: true, last: now.getTime() }); // この手紙で、「ハコブにも書ける」と伝えた（guide_letters.js）
  guideLog('arrive');
  queueVisit(mail.id, mail, false); // 先に「ハコブが持って来る途中」にしておく（渡すまで、部屋の封筒のボタンを出さないため）
  addLetter(mail);
  showToast('📬 ' + GUIDE_NAME + 'が てがみを とどけにきたよ！');
  if (typeof SFX !== 'undefined') SFX.play('mail');
}

// ── だれかに 手紙を書く ──
// 案内役の手紙の いちばん下のボタン。まだ だれともつながっていないときは、つながるURLを作って その画面に移り、そこで書けるようにする
function writeToSomeone() {
  guideLog('write');
  closeLetter();
  if (!myRoom) {
    localStorage.setItem('petmessenger_writeNext', '1');
    createRoomUrl();
    return;
  }
  openCompose();
}
// URLを作って移ってきたときに、続きから書けるようにする（mail.js の updateRoomInfo が、URLの欄を出したあとに呼ぶ）
function resumeWriting() {
  const next = localStorage.getItem('petmessenger_writeNext');
  if (!next) return;
  localStorage.removeItem('petmessenger_writeNext');
  if (next === '1') { openCompose(); return; }
  try { startReply(JSON.parse(next)); } catch (e) { openCompose(); } // 返事を書くために移ってきたとき（mail.js の replyToOpened）
}
// メールを書く欄を出す。相手が1人だけなら、あて先に入れておく
function openCompose() {
  const nav = document.querySelectorAll('.mobile-nav button')[1];
  if (nav) mobileShowMail(nav);
  const select = document.getElementById('mailTo');
  if (roomUsers.length === 1 && !select.value) select.value = roomUsers[0].id;
  const body = document.getElementById('mailBody');
  body.scrollIntoView({ block: 'center' });
  body.focus({ preventScroll: true });
  const box = document.getElementById('roomUrlBox');
  if (box && !roomUsers.length) {
    box.classList.add('look');
    setTimeout(() => box.classList.remove('look'), 4000);
  }
}

// guide.js — はじめての人に、案内役のペットが 最初の一通を届けに来る。読んだあと、だれかに送るところまでつなぐ
//
// ペットを決めた直後に、案内役のハコブが 窓の外を走り、ドアから入ってきて、手紙を渡す。
// 「ペットが手紙を持って遊びに来るアプリ」だということを、説明を読まなくても分かるようにするため。
// ハコブは本物の相手ではないので、名前にも手紙にも「案内役」と書く（だれかから届いたと 思わせない）。
// 届けに来る動きは、ほかの人のペットと同じ（mail.js の queueVisit、room.js の visitorPetArrive）。データベースには何も書かない。

const GUIDE_UID = 'guide';
const GUIDE_NAME = 'あんないやくの ハコブ';
const GUIDE_COLOR = '#d94f3d';       // 部屋を作るときに選べる色とは ちがう色にする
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
  ['friend', '相手がつながった'],
  ['sent', '初めて送った'],
  ['reply', '届いた手紙に返事を書いた'],
  ['again', '別の日にまた開いた'],
];
function readGuideLog() {
  try { return JSON.parse(localStorage.getItem('postpet_guideLog') || '{}') || {}; } catch (e) { return {}; }
}
function guideLog(step) {
  const log = readGuideLog();
  if (log[step] || (step !== 'arrive' && !log.arrive)) return; // 案内役が来ていない人（前から使っている人）の分は、残さない
  log[step] = Date.now();
  localStorage.setItem('postpet_guideLog', JSON.stringify(log));
}
function showGuideLog() {
  const log = readGuideLog();
  const after = (ms) => ms < 60000 ? Math.round(ms / 1000) + '秒後' : ms < 3600000 ? Math.floor(ms / 60000) + '分' + Math.round(ms % 60000 / 1000) + '秒後' : new Date(log.arrive + ms).toLocaleString('ja-JP');
  document.querySelector('.diary-card h3').textContent = '最初の一通の記録';
  document.getElementById('diaryContent').innerHTML = GUIDE_STEPS.map(([step, label]) => {
    const when = !log[step] ? 'まだ' : step === 'arrive' ? new Date(log.arrive).toLocaleString('ja-JP') : after(log[step] - log.arrive);
    return '<p style="display:flex;justify-content:space-between;gap:12px;font-size:15px;' + (log[step] ? '' : 'opacity:0.45;') + '"><span>' + esc(label) + '</span><span style="white-space:nowrap">' + esc(when) + '</span></p>';
  }).join('');
  document.getElementById('diaryOverlay').classList.add('show');
}

// ── 案内役が来る ──
function guideSetup() {
  try { return JSON.parse(localStorage.getItem('postpet_setup') || '{}') || {}; } catch (e) { return {}; }
}
// ペットを決めたとき（index.html の confirmSetup）に呼ぶ。来る前に閉じても、次に開いたときに来るように、印を残しておく
function reserveGuide() {
  localStorage.setItem('postpet_guide', 'wait');
  localStorage.removeItem('postpet_guideLog');
}
// 画面の用意ができたあとに呼ぶ
function initGuide() {
  if (GUIDE_SHOW_LOG) { showGuideLog(); return; } // 記録を見るために開いたときは、「また開いた」に数えない
  if (GUIDE_FORCE) reserveGuide();
  const arrived = readGuideLog().arrive;
  if (arrived && dayDiff(arrived, Date.now()) > 0) guideLog('again');
  if (localStorage.getItem('postpet_guide') === 'wait') setTimeout(startGuide, GUIDE_FIRST_MS);
}
function startGuide() {
  if (document.hidden) { setTimeout(startGuide, 1000); return; }
  // もう ほかの人のペットが来ていたら、案内はいらない（本物の一通のほうがよい）
  if (!GUIDE_FORCE && (visitsStarted || visitQueue.length)) { localStorage.setItem('postpet_guide', 'done'); return; }
  const animal = guideSetup().animal === 'dog' ? 'bear' : 'dog'; // 自分のペットとは ちがう どうぶつ
  const passing = typeof queueWindowPasser === 'function' && queueWindowPasser(GUIDE_COLOR, animal);
  if (passing) showToast('あれ？ まどの そとに だれか いるよ');
  setTimeout(() => guideArrive(animal), passing ? PASSER_SEC * 1000 : 0);
}
function guideArrive(animal) {
  const cfg = guideSetup();
  const now = new Date();
  const mail = {
    id: 'guide_' + now.getTime(),
    from: GUIDE_UID, fromPetName: GUIDE_NAME, fromPetColor: GUIDE_COLOR, fromPetAnimal: animal, fromOwnerName: '',
    subject: 'はじめまして！',
    body: (cfg.ownerName ? cfg.ownerName + 'さんへ\n\n' : '')
      + 'はじめまして。あんないやくの ハコブだよ。こうやって、ペットが てがみを もって、あいての おへやまで いくんだ。\n\n'
      + (cfg.name || 'ミハル') + 'には、だれの ところへ いってもらう？',
    date: now.toISOString(),
    read: false, fromPet: false, local: true, guide: true,
  };
  localStorage.setItem('postpet_guide', 'done');
  guideLog('arrive');
  addLetter(mail);
  queueVisit(mail.id, mail, false);
  showToast('📬 ' + GUIDE_NAME + 'が てがみを とどけにきたよ！');
  if (typeof SFX !== 'undefined') SFX.play('mail');
}

// ── だれかに 手紙を書く ──
// 案内役の手紙の いちばん下のボタン。まだ だれともつながっていないときは、つながるURLを作って その画面に移り、そこで書けるようにする
function writeToSomeone() {
  guideLog('write');
  closeDiary();
  if (!myRoom) {
    localStorage.setItem('postpet_writeNext', '1');
    createRoomUrl();
    return;
  }
  openCompose();
}
// URLを作って移ってきたときに、続きから書けるようにする（mail.js の updateRoomInfo が、URLの欄を出したあとに呼ぶ）
function resumeWriting() {
  const next = localStorage.getItem('postpet_writeNext');
  if (!next) return;
  localStorage.removeItem('postpet_writeNext');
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

// guide_letters.js — 案内役のハコブとの文通。つながっている人が だれもいなくても、手紙を書いて、届けて、返事をもらえるようにする
//
// ・あて先に いつも「あんないやくの ハコブ」がある。書いた手紙は、自分のペットが いつもどおり届けに行く
// ・返事は、しばらくすると ハコブが届けに来る。画面を閉じている間に できた返事は、次に開いたときに 持って待っている
// ・手紙をくれる人がいない日が続くと、ハコブのほうから たまに手紙が来る
//
// ハコブは決まった文だけを書く。だから、次の2つを守る。
// ・手紙の中身が 分かったふりをしない。書くのは、本当のこと（何通めの手紙か・窓の外の様子・ペットがしたこと）と、ききたいことだけ
// ・手紙は このブラウザの中だけに置き、どこにも送らない。ほんとうの人は読んでいないことを、書く欄の下に出す
// つらい気持ちが書いてありそうなときは、いつもの返事をせずに、話を聞いてくれる所を すぐに知らせる（POST_HELP_WORDS）。

const POST_FAST = /[?&]guide=letter(&|$)/.test(location.search); // 確かめ用: 返事が10秒で来る。たまの手紙も すぐ来る
const POST_FIRST_MS = 60 * 1000;                // 初めての返事までの時間（「書くと返事が来る」と、開いているうちに分かるように）
const POST_REPLY_MS = [3 * 60 * 1000, 9 * 60 * 1000]; // 2通めからは、この間のどこか
const POST_EVERY_DAYS = 2;                      // ハコブのほうから手紙を出すのは、前の手紙から これだけ日がたってから
const POST_EVERY_MAX = 7;                       // 返事が来ないときは、少しずつ間をあける。いちばん長くて これだけ
const POST_HELLO_MS = 40 * 1000;                // ハコブに まだ会っていない人（前から使っている人）の所へ、はじめて来るまで

// つらい気持ちや 危ないことが書いてありそうな言葉。空白を取って、カタカナを ひらがなに直してから さがす
const POST_HELP_WORDS = ['しにたい', '死にたい', 'しのう', '死のう', 'しんでしまい', '死んでしまい', 'きえたい', '消えたい', 'きえてしまいたい', '消えてしまいたい',
  'いなくなりたい', 'いきるのがつら', '生きるのがつら', 'いきていたくない', '生きていたくない', 'しんじゃいたい', '死んじゃいたい', 'じさつ', '自殺', 'りすとかっと', '自傷',
  'いじめ', '虐待', 'ぎゃくたい', 'なぐられ', '殴られ', 'たたかれ', '叩かれ', '蹴られ', 'ころされ', '殺され', 'たすけて', '助けて'];
// どちらも 24時間・通話料なし（厚生労働省と文部科学省の案内で確かめた。2026年12月）
const POST_HELP_LINKS = [
  ['tel:0120078310', '📞 こども SOS ダイヤル（24じかん）<br>0120-0-78310'],
  ['tel:0120279338', '📞 よりそい ホットライン（24じかん）<br>0120-279-338'],
  ['https://www.mhlw.go.jp/mamorouyokokoro/', '🔗 ほかの そうだん できる ところ'],
];

// 窓の外の様子（本当の時刻・季節と、東京のいまの天気）
const POST_SKY = {
  rain: ['きょうは あめ だから、てがみが ぬれないように、ぎゅっと かかえて はしったよ。', 'みずたまりを ぴょんと とびこえて きたよ。'],
  snow: ['ゆきの なかを はしったら、あしあとが いっぱい ついたよ。', 'ゆきが ふってるね。はなの あたまに ひとつ のったよ。'],
  cloud: ['くもが いっぱいの そらを みながら はしってきたよ。', 'きょうは くもりだね。くもの かたちを みてたら、ちょっと よりみち しちゃった。'],
  morning: ['あさの みちは しずかで、はしると きもちが いいよ。'],
  day: ['いい おてんき だったから、いつもより はやく はしれたよ。', 'おひさまの したを はしってきたよ。'],
  evening: ['ゆうやけを みながら はしってきたよ。', 'ゆうがたは、かげが ながくなって おもしろいよ。'],
  night: ['よるの みちは、いえの あかりが きれいだよ。', 'くらいけど だいじょうぶ。みちは ちゃんと おぼえてるよ。'],
};
const POST_SEASON = {
  spring: ['みちに さくらの はなびらが おちてたよ。'],
  summer: ['なつの みちは あついから、きの かげを えらんで はしるんだ。'],
  autumn: ['おちばの うえを はしると、かさかさ いって たのしいよ。'],
  winter: ['さむいけど、はしると ぽかぽかに なるよ。', 'ふゆの やまは、ゆきで まっしろだよ。'],
};
// 自分のペットが、きょう 部屋でしたこと（PET.letterEvents にあるものだけを書く。pet_memo.js の noteEvent が ためる）
const POST_PET = {
  fishFeed: 'そういえば、{pet}が きんぎょに えさを あげてるのが、まどから みえたよ。',
  fishLook: 'そういえば、{pet}が きんぎょを じっと みてるのが、まどから みえたよ。',
  read: 'そういえば、{pet}が ほんを よんでるのが、まどから みえたよ。',
  water: 'そういえば、{pet}が うえきに おみずを あげてるのが、まどから みえたよ。えらいね。',
  bed: 'そういえば、まえを とおったとき、{pet}は ベッドで ぐっすり ねてたよ。',
  kotatsu: 'そういえば、{pet}が こたつで ごろごろ してるのが、まどから みえたよ。いいなあ。',
  window: 'そういえば、{pet}が まどから そとを みてたね。てを ふったの、みえたかな。',
  bath: '{pet}、きょう おふろに はいったんだって？ どうりで ぴかぴかだ。',
  play: '{pet}、きょう ボールで あそんで もらったんだって？ いいなあ。',
};
// ききたいこと（返事のきっかけ）。名前・住所・学校など、だれか分かってしまうことは きかない
const POST_ASK = [
  'きょう、いちばん おいしかったものは なに？',
  'いま いる ところから、なにが みえる？',
  'さいきん、わらったのは どんな とき？',
  '{pet}の どこが すき？',
  'さいきん みつけた、ちいさな いいこと、あった？',
  'すきな おとは ある？',
  'いえの なかで、いちばん すきな ばしょは どこ？',
  'てを のばして とどく ところに、なにが ある？',
  'いま、いって みたい ところは ある？',
  'さいきん、だれかに「ありがとう」って いった？',
  'いちにちの なかで、すきな じかんは いつ？',
  'すきな たべものを、ひとつだけ えらぶなら なに？',
  'ずっと たいせつに してるものは ある？',
  'あしたの じぶんに、ひとこと いうなら なに？',
  'てがみを だして みたい ひとは、いる？',
  'きょうの そらは、どんな いろ だった？',
];

// ── 覚えておくこと（ブラウザの中だけ）──
// n = もらった手紙の数 / wait = 返事を待っている手紙の数 / due = 返事を届ける時刻 / last = 前に手紙を届けた時刻 / quiet = 続けて返事が無かった回数
// told = 「ハコブにも書ける」と伝えたか / asks・lines = 前に使った文（続けて同じ文にしないため）/ help = つらい気持ちが書いてありそう
function readPost() {
  const p = { n: 0, wait: 0, due: 0, last: 0, quiet: 0, told: false, asks: [], lines: [], help: false, long: false, asked: false };
  try { Object.assign(p, JSON.parse(localStorage.getItem('petmessenger_guidePost') || '{}')); } catch (e) { /* こわれていたら、はじめから */ }
  return p;
}
function savePost(p) { localStorage.setItem('petmessenger_guidePost', JSON.stringify(p)); }

// ── 書いて、送る ──
// あて先の一覧に ハコブを入れる（mail.js が 一覧を作り直すたびに呼ぶ）。だれともつながっていないときは、はじめから ハコブにしておく
function addGuideOption() {
  const select = document.getElementById('mailTo');
  if (![...select.options].some((o) => o.value === GUIDE_UID)) {
    const look = guideLook(), opt = document.createElement('option');
    opt.value = GUIDE_UID;
    opt.textContent = (look.animal === 'cat' ? '🐱' : look.animal === 'dog' ? '🐶' : look.animal === 'mochi' ? '⚪' : '🐻') + ' ' + GUIDE_NAME;
    opt.style.fontSize = '18px';
    select.appendChild(opt);
  }
  if (!roomFromUrl() && !select.value) select.value = GUIDE_UID;
  updateGuideNote();
}
// ハコブに書くときだけ、どんな相手なのかを 書く欄の下に出す
function updateGuideNote() {
  const select = document.getElementById('mailTo');
  document.getElementById('guideNote').classList.toggle('show', select.value === GUIDE_UID);
}
document.getElementById('mailTo').addEventListener('change', updateGuideNote);

function needsHelp(body) {
  const s = body.replace(/\s/g, '').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return POST_HELP_WORDS.some((w) => s.includes(w));
}

// ハコブに送る（mail.js の sendMail が呼ぶ）。通信は使わない
function sendToGuide(body) {
  keepSending(GUIDE_UID, body);
  startDelivery('ハコブ', async () => {
    const now = Date.now(), p = readPost();
    MAIL_STORE.sent.push({
      id: 'sent_' + now, from: myUserId, fromPetName: myPetName, fromPetColor: myPetColor, fromPetAnimal: myPetAnimal, fromOwnerName: myOwnerName,
      to: GUIDE_UID, toPetName: 'ハコブ', room: '',
      subject: body.substring(0, 20) + (body.length > 20 ? '...' : ''), body,
      date: new Date(now).toISOString(), read: true, fromPet: false,
    });
    if (MAIL_STORE.sent.length > 50) MAIL_STORE.sent = MAIL_STORE.sent.slice(-50);
    localStorage.setItem('petmessenger_sent', JSON.stringify(MAIL_STORE.sent));
    p.n++; p.wait++; p.quiet = 0; p.told = true;
    p.help = p.help || needsHelp(body);
    p.long = body.length >= 80;
    p.asked = p.asked || /[？?]/.test(body);
    const [lo, hi] = POST_REPLY_MS;
    if (p.help) p.due = now; // 待たせずに、すぐ届ける
    else if (!p.due) p.due = now + (POST_FAST ? 10000 : p.n === 1 ? POST_FIRST_MS : lo + Math.random() * (hi - lo));
    savePost(p);
    renderMailList();
    guideLog('toGuide');
    if (typeof noteEvent === 'function') noteEvent('deliver', { who: 'ハコブさん' });
    doneSending();
    return '📮 ' + (myPetName || PET.name) + 'が とどけたよ！ おへんじ、まっててね';
  });
}

// ── ハコブが書く ──
// 前に使っていない文から1つ選ぶ。used に 使った文を足す（新しい keep 個まで覚えておく）
function pickPost(list, used, keep) {
  const fresh = list.filter((s) => !used.includes(s));
  const s = (fresh.length ? fresh : list)[Math.floor(Math.random() * (fresh.length || list.length))];
  used.push(s);
  while (used.length > keep) used.shift();
  return s;
}
// 本当のことを1つ（ペットが きょう したこと か、窓の外の様子）
function guideNews(p) {
  const seen = typeof WINDOW_VIEW !== 'undefined' ? WINDOW_VIEW.info() : null;
  const today = (PET.letterEvents || []).filter((ev) => POST_PET[ev.k] && dayDiff(ev.t, Date.now()) === 0).map((ev) => POST_PET[ev.k]);
  const fresh = today.filter((s) => !p.lines.includes(s));
  if (fresh.length && Math.random() < 0.55) return pickPost(fresh, p.lines, 10);
  if (!seen) return today.length ? pickPost(today, p.lines, 10) : '';
  const sky = POST_SKY[seen.sky] || POST_SKY[seen.part] || POST_SKY.day;
  return pickPost(sky.concat(POST_SEASON[seen.season] || []), p.lines, 10);
}
function guideQuestion(p) {
  return 'ところで、' + pickPost(POST_ASK, p.asks, POST_ASK.length - 4);
}
// 返事。もらった手紙のことは、数や長さのような、確かに分かることだけを書く
function guideReplyText(p) {
  if (p.help) {
    return { subject: 'てがみ、うけとったよ', help: true,
      text: 'てがみ、ちゃんと とどいたよ。\n'
        + 'もし いま、つらかったり、こわかったり するなら、ひとりで かかえないでね。したの でんわで、はなしを きいてくれるよ。よなかでも だいじょうぶ。おかねは かからないよ。' };
  }
  const a = [];
  if (p.n === 1) a.push('てがみ、うけとったよ。ありがとう。はじめて もらった てがみだから、いちばん うえの ひきだしに いれたよ。');
  else if (p.wait > 1) a.push('てがみを ' + p.wait + 'つう、まとめて うけとったよ。ありがとう。これで ぜんぶで ' + p.n + 'つうに なったよ。');
  else a.push(pickPost(['てがみ、うけとったよ。ありがとう。これで ' + p.n + 'つうめ だよ。', '{pet}が ちゃんと とどけて くれたよ。' + p.n + 'つうめの てがみ、たいせつに しまっておくね。', p.n + 'つうめの てがみ、とどいたよ。ひきだしが すこし にぎやかに なったよ。'], [], 1));
  if (p.long) a.push('いっぱい かいて くれたんだね。');
  if (p.asked) a.push('しつもんも あったかな。ハコブは てがみを はこぶのが しごとで、こたえるのは にがてなんだ。ごめんね。');
  return { subject: 'てがみ、うけとったよ', text: a.join('') + '\n\n' + [guideNews(p), guideQuestion(p)].filter(Boolean).join('\n\n') };
}
// ハコブのほうから出す手紙
function guideHelloText(p, met) {
  if (!met) {
    return { subject: 'はじめまして！', text: 'はじめまして。あんないやくの ハコブだよ。てがみを はこぶのが しごとなんだ。\n\n'
      + 'いつでも てがみを かいてね。{pet}が とどけて くれたら、かならず おへんじを もっていくよ。\n\n' + guideQuestion(p) };
  }
  const hello = petAwayDays >= 2 ? petAwayDays + 'にちぶりだね。ハコブだよ。' : pickPost(['こんにちは。ハコブだよ。', 'ハコブだよ。ちかくまで きたから、よってみたよ。', 'ハコブだよ。げんきに してた？'], p.lines, 10);
  const told = p.told ? '' : 'ハコブにも てがみを かけるって、しってた？ かいて くれたら、かならず おへんじを もっていくよ。';
  return { subject: 'ハコブだよ', text: [hello + guideNews(p), told, guideQuestion(p)].filter(Boolean).join('\n\n') };
}

// ── 届ける ──
let postComing = false; // ハコブが 窓の外を走って来るところ
function bringGuideLetter(letter, away) {
  const cfg = guideSetup(), look = guideLook(), now = new Date(), pet = cfg.name || 'ミハル';
  const mail = {
    id: 'guide_' + now.getTime(),
    from: GUIDE_UID, fromPetName: GUIDE_NAME, fromPetColor: look.color, fromPetAnimal: look.animal, fromOwnerName: '',
    subject: letter.subject,
    body: ((cfg.ownerName ? cfg.ownerName + 'さんへ\n\n' : '') + letter.text + '\n\nハコブより').split('{pet}').join(pet),
    date: now.toISOString(), read: false, fromPet: false, local: true, guide: true, post: true, help: !!letter.help,
  };
  queueVisit(mail.id, mail, away); // 先に「持って来る途中」にしておく（渡すまで、部屋の封筒のボタンを出さないため）
  addLetter(mail);
  if (away && room3D) return; // 部屋で待っていたときの知らせは、mail.js の startNextVisit が出す
  showToast('📬 ' + GUIDE_NAME + 'が てがみを とどけにきたよ！');
  if (typeof SFX !== 'undefined') SFX.play('mail');
}
// 届ける手紙があれば届ける。opening = 画面を開いたとき（閉じている間に できていた返事は、持って待っている）
function checkGuidePost(opening) {
  if (postComing || typeof PET === 'undefined' || localStorage.getItem('petmessenger_guide') === 'wait') return; // 最初の一通が まだのとき
  // 画面が見えていない間、おでかけ・おふろの間、ほかのペットが来ている間は、あとにする
  if (PET.delivering || bathGroup || visitNow || visitQueue.length) return;
  if (room3D && (document.hidden || !petGroup || !petGroup.visible)) return; // 静止画のときは、受信箱に入れるだけなので、待たない
  const now = Date.now(), p = readPost();
  let make = null;
  if (p.wait && now >= p.due) make = () => guideReplyText(p);
  else if (!p.wait) {
    const met = localStorage.getItem('petmessenger_guide') !== null || p.last > 0;
    if (guideHelloDue(p, met, now)) make = () => guideHelloText(p, met);
  }
  if (!make) return;
  const reply = p.wait > 0;
  const send = (away) => {
    postComing = false;
    const letter = make();
    if (reply) Object.assign(p, { wait: 0, due: 0, help: false, long: false, asked: false });
    else { p.quiet++; p.told = true; }
    p.last = Date.now();
    savePost(p);
    localStorage.setItem('petmessenger_guide', 'done');
    bringGuideLetter(letter, away);
  };
  if (opening && reply) { send(true); return; }
  const look = guideLook();
  const passing = typeof queueWindowPasser === 'function' && queueWindowPasser(look.color, look.animal);
  postComing = true;
  setTimeout(() => {
    // 走って来る間に、自分のペットが出かけた・ほかのペットが来たときは、出直す（手紙は まだ書いていないので、消えない）
    if (PET.delivering || visitNow || visitQueue.length) { postComing = false; return; }
    Object.assign(p, readPost());
    if (reply ? !p.wait : p.wait) { postComing = false; return; }
    send(false);
  }, passing ? PASSER_SEC * 1000 : 0);
}
// ハコブのほうから手紙を出すか。ほかの人から手紙が来ている間は 出さない（本物の手紙のほうがよい）。前の手紙を まだ読んでいないときも 出さない
function guideHelloDue(p, met, now) {
  if (visibleInbox().some((m) => m.guide && !m.read)) return false;
  if (POST_FAST && !p.fastDone) { p.fastDone = true; savePost(p); return true; }
  if (MAIL_STORE.inbox.some((m) => !m.fromPet && !m.care && dayDiff(m.date, now) < POST_EVERY_DAYS)) return false;
  if (!met) return now - petOpenedAt >= POST_HELLO_MS;
  const last = Math.max(p.last, readGuideLog().arrive || 0);
  if (!last) { p.last = now; savePost(p); return false; } // 前に会ったのが いつか分からない人は、きょう会ったことにする
  return dayDiff(last, now) >= Math.min(POST_EVERY_MAX, POST_EVERY_DAYS + p.quiet * 2) && now - petOpenedAt >= POST_HELLO_MS;
}
// 画面の用意ができたあとに呼ぶ（guide.js の initGuide）
function initGuidePost() {
  addGuideOption();
  if (POST_FAST) { const p = readPost(); p.fastDone = false; savePost(p); }
  setTimeout(() => checkGuidePost(true), 3500); // ほかの人の手紙が先に来るように、受信箱を読み終えるのを待つ
  setInterval(() => checkGuidePost(false), POST_FAST ? 2000 : 10000);
}

// ハコブの手紙の下に付けるボタン（mail.js の openMail が呼ぶ）
function guideLetterButtons(mail, bigBtn) {
  const small = 'type="button" style="display:block;width:100%;margin-top:10px;padding:8px;background:none;border:none;color:#a0855a;font-size:15px;font-family:inherit;text-decoration:underline;cursor:pointer"';
  if (mail.help) {
    // 電話のボタンが、スマホでも めくらずに見えるように、手紙の文は短くして、残りは ボタンの下に書く
    return POST_HELP_LINKS.map(([href, label]) => '<a href="' + href + '"' + (href.startsWith('http') ? ' target="_blank" rel="noopener"' : '')
      + ' style="display:block;margin-top:10px;padding:10px 6px;border-radius:12px;background:#fde8f1;color:#be185d;font-size:15px;font-weight:600;line-height:1.5;text-align:center;text-decoration:none">' + label + '</a>').join('')
      + '<p style="margin-top:12px;font-size:15px;word-break:keep-all;overflow-wrap:anywhere">ちかくの しんじられる ひとに はなすのも いいよ。いま すぐ あぶない ときは、110ばんか 119ばんに でんわしてね。</p>';
  }
  const toFriend = 'onclick="writeToSomeone()">✏️ だれかに てがみを かく</button>', toGuide = 'onclick="replyToGuide()">';
  // 最初の一通は「だれかに書く」を大きく、文通の手紙は「へんじを書く」を大きく出す
  if (!mail.post) return '<button ' + bigBtn + ' ' + toFriend + '<button ' + small + ' ' + toGuide + 'まずは、ハコブに へんじを かく</button>';
  return '<button ' + bigBtn + ' ' + toGuide + '✏️ へんじを かく</button>' + (roomUsers.length ? '' : '<button ' + small + ' ' + toFriend);
}
function replyToGuide() {
  closeLetter();
  addGuideOption();
  document.getElementById('mailTo').value = GUIDE_UID;
  updateGuideNote();
  document.getElementById('mailBody').placeholder = 'ハコブへの へんじを 書いてね...';
  openCompose();
}

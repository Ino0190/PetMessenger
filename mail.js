// mail.js — Firebase Firestoreベースのリアルメッセージングシステム
// ペットが配達する演出付き。実際に他のユーザーとメッセージを送り合える。

// HTMLエスケープ（保存型XSS対策）。他ユーザー由来の文字列をinnerHTMLに入れる前に必ず通す
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// あいことばの正規化。全角→半角(NFKC)・小文字化・空白除去。
// 「PS」「ps」「ＰＳ」「P S」を同じ部屋として扱う（表記ゆれで人数が欠ける問題の対策）
function normRoom(value) {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '');
}

// つながる相手は、URL の ?room=コード で決まる（あいことばの手入力はやめた）。
// 同じコードのURLを開いた人どうしが、あて先の一覧に出る。コードのないURLで開いた人は「ひとり」。
// コードに使えるのは半角の英小文字・数字・ハイフンの3〜40文字（以前のあいことば "tamabi" もそのまま使える）
function roomFromUrl() {
  const code = normRoom(new URLSearchParams(location.search).get('room'));
  return /^[a-z0-9-]{3,40}$/.test(code) ? code : '';
}

// 新しいコードを作る（pet-年月日-ランダム5文字）。見分けにくい字（0とo、1とl など）は使わない
function newRoomCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(5);
  crypto.getRandomValues(buf);
  let rand = '';
  buf.forEach((n) => { rand += chars[n % chars.length]; });
  const d = new Date();
  const ymd = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  return 'pet-' + ymd + '-' + rand;
}

// コードからURLを作る（今開いているページの場所に ?room=コード を付ける）
function roomUrl(code) {
  return location.href.split('#')[0].split('?')[0] + '?room=' + encodeURIComponent(code);
}

// 新しいURLを作って、そのURLに移る（移った先のメール欄に、配るURLが出る）
function createRoomUrl() {
  location.assign(roomUrl(newRoomCode()));
}

// 配るURLをコピーする
async function copyRoomUrl() {
  let copied = false;
  try {
    await navigator.clipboard.writeText(roomUrl(myRoom));
    copied = true;
  } catch (e) {
    // クリップボードが使えない環境では、URLの欄を選んでコピーする
    const box = document.getElementById('roomUrlBox');
    if (box) {
      box.focus();
      box.select();
      try { copied = document.execCommand('copy'); } catch (e2) { /* ignore */ }
    }
  }
  if (copied) guideLog('copy');
  showToast(copied ? 'URLを コピーしたよ' : 'URLを えらんだよ。コピーしてね');
}

// 色文字列のサニタイズ（style属性内に入れるためhex/rgbのみ許可、それ以外は無色）
function safeColor(value) {
  const v = String(value == null ? '' : value).trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(v) || /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/.test(v) ? v : '';
}

let currentTab = 'inbox';
let myUserId = null;
let myPetName = null;
let myPetColor = null;
let myPetAnimal = null;
let myOwnerName = null;
let myRoom = null;
let unsubInbox = null; // Firestoreリスナー解除用
let inboxInitialized = false; // 初回ロード完了フラグ

// ── つないでいる人（いま、同じURLを開いている人）──
// 各自が、自分の登録（users/{自分}）の lastSeen を PRESENCE_BEAT_MS ごとに書き直す。
// lastSeen が PRESENCE_ALIVE_MS 以内の人を「つないでいる人」として出す。
// 書き直しの間隔を短くすると、出入りは早く分かるが、読み取りの回数が「人数×人数」で増える
// （だれか1人が書くたびに、同じURLの全員が1回読む）。3分ごとなら、16人で1時間に約5,000回。
const PRESENCE_BEAT_MS = 3 * 60 * 1000;
const PRESENCE_ALIVE_MS = 7 * 60 * 1000;
// これだけ長く開いていない人は、あて先と「みんなに おくる」から外す（同じURLを使い続けると、来なくなった人が たまっていくため）。
// 登録は消さないので、その人が また開けば、一覧に戻る
const MEMBER_MS = 14 * 24 * 60 * 60 * 1000;
function lastSeenOf(data) {
  const ls = data.lastSeen;
  return ls && typeof ls.toMillis === 'function' ? ls.toMillis() : (typeof ls === 'number' ? ls : 0);
}
function isMember(data) { return Date.now() - lastSeenOf(data) < MEMBER_MS; }
let roomUsers = [];          // 同じURLの人（自分を除く）: { id, petName, ownerName, petAnimal, petColor, lastSeenMs, online }
// ── 窓の外を通るペット ──
// メールを届けに出たとき、自分の登録（users/{自分}）の outAt に その時刻を書く（markPetOut）。だれに届けに行ったかは書かない。
// 同じURLの人は、だれかの outAt が変わったのを見て、そのペットを 窓の外に歩かせる（room.js の queueWindowPasser）
const petOutSeen = {};       // 人ごとの、前に見た outAt
let petOutReady = false;     // 最初の一覧を読み終えたか（開いた時点で入っていた outAt では、歩かせない）
async function markPetOut() {
  if (!myRoom || !myUserId) return;
  try {
    await db.collection('users').doc(myUserId).update({ outAt: firebase.firestore.FieldValue.serverTimestamp() });
  } catch (e) { /* 書けなくても、メールは届ける */ }
}
let lastPresenceBeat = 0;    // 最後に lastSeen を書いた時刻
let presenceStarted = false;

if (typeof finishStoreMove === 'function') finishStoreMove(); // 新しい名前で保存する版が、最後まで読みこめた（index.html の moveOldStore）

const MAIL_STORE = {
  inbox: [],
  sent: loadStoredList('petmessenger_sent'),
  letters: loadStoredList('petmessenger_letters'), // 自分のペットからの手紙。人からのメールの枠（新しい50件）を使わないよう、ブラウザの中だけに置く
};
const LETTERS_MAX = 40; // ペットからの手紙と、案内役のハコブからの手紙

// ブラウザの中に保存した一覧を読む（無いとき、こわれているときは 空の一覧）
function loadStoredList(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

// ── 届けに来るペットの順番待ち ──
// 画面を閉じている間に届いたメールは、次に開いたときに、相手のペットが 手紙を持って部屋で待っている。
// ほかのペットが来ている間や、自分のペットが おでかけしている間に届いたメールは、順番を待って、あとから入ってくる。
// 同じ人からの何通かは、1回の訪問で まとめて渡す。待てるのは VISIT_WAIT_MAX 人まで（こえた分は、メールの一覧にだけ出る）。
const VISIT_WAIT_MAX = 5;
const visitQueue = [];       // 待っているペット { uid, petName, petColor, petAnimal, ownerName, ids: メールの番号, away: 留守の間に来たか }
let visitNow = null;         // いま来ているペット（visitQueue の1つ）
let visitTimer = null;
let visitHoldUntil = 0;      // 自分のペットが帰ってきて、ドアが閉まるまで待つ時刻
let visitsStarted = false;   // この画面を開いてから、だれかが来たか
let visitSeen = loadStoredList('petmessenger_visitSeen'); // もうペットが渡しに来たメールの番号（開き直したときに、同じメールで もう一度 来ないように）

function markVisitSeen(ids) {
  visitSeen = visitSeen.concat(ids.filter((id) => !visitSeen.includes(id))).slice(-100);
  localStorage.setItem('petmessenger_visitSeen', JSON.stringify(visitSeen));
}

// 待っているペットの数（room.js が、いま来ているペットを早めに帰すかどうかを決めるのに使う）
function visitsWaiting() { return visitQueue.length; }

// メール1通分の訪問を、順番待ちに入れる。'now' = すぐ来る / 'here' = もう部屋にいる / 'queued' = 順番を待つ / '' = 来ない
function queueVisit(id, msg, away) {
  if (typeof visitorPetArrive !== 'function' || visitSeen.includes(id)) return '';
  const uid = msg.from || id;
  if (visitNow && visitNow.uid === uid) {
    visitNow.ids.push(id);
    if (visitNow.handed) markVisitSeen([id]);
    refreshVisitorCard();
    return 'here';
  }
  const same = visitQueue.find((v) => v.uid === uid);
  if (same) { same.ids.push(id); return 'queued'; }
  if (visitQueue.length >= VISIT_WAIT_MAX) return '';
  const soon = !visitNow && visitQueue.length === 0 && !(typeof PET !== 'undefined' && PET.delivering);
  visitQueue.push({
    uid, petName: msg.fromPetName || '', petColor: msg.fromPetColor, petAnimal: msg.fromPetAnimal,
    ownerName: msg.fromOwnerName || '', ids: [id], away: !!away, live: soon && !away && !document.hidden,
  });
  scheduleVisit(0);
  return soon ? 'now' : 'queued';
}

function scheduleVisit(ms) {
  if (visitTimer === null && !visitNow && visitQueue.length) visitTimer = setTimeout(startNextVisit, ms);
}

function startNextVisit() {
  visitTimer = null;
  if (visitNow || !visitQueue.length) return;
  // 画面が見えていない間と、自分のペットが おでかけ・おふろの間は、待つ
  if ((typeof PET !== 'undefined' && PET.delivering) || (petGroup && !petGroup.visible) || bathGroup) visitHoldUntil = Date.now() + 3500;
  if (document.hidden || Date.now() < visitHoldUntil) { scheduleVisit(1000); return; }
  const v = visitQueue[0];
  const owner = v.ownerName ? v.ownerName + 'さんの ' : '';
  const who = owner + (v.petName || 'ペット');
  const inside = v.away && !visitsStarted; // 開いたときに 部屋の中で待っているのは、最初の1匹だけ。あとは ドアから入ってくる
  const count = v.ids.length;
  const came = visitorPetArrive(v.petColor, v.petName, () => {
    visitNow = null;
    if (typeof PET !== 'undefined') {
      PET.reaction = '📨';
      PET.reactionTimer = 1.7;
    }
    scheduleVisit(1500);
  }, v.petAnimal, {
    uid: v.uid, ownerName: v.ownerName, petName: v.petName, waiting: inside,
    // 手紙を渡したら、このメールの訪問は 終わったことにして、日記に書く
    onLetter: () => {
      v.handed = true;
      markVisitSeen(v.ids);
      updateLetterBtn();
      if (typeof noteEvent === 'function') noteEvent('visitor', { who, guide: v.uid === GUIDE_UID });
    },
  });
  if (!came) { scheduleVisit(1500); return; }
  visitQueue.shift();
  visitNow = v;
  visitsStarted = true;
  if (!v.live) { // すぐ来たときは、届いたときの知らせを もう出してある
    showToast(inside
      ? '💌 ' + who + 'が てがみを ' + (count > 1 ? count + 'つう ' : '') + 'もって まってたよ！'
      : '🐾 まっていた ' + who + 'が はいってきたよ！');
    if (typeof SFX !== 'undefined') SFX.play('mail');
  }
}

// いま来ているペットが持ってきた手紙のうち、まだ読んでいないもの（古い順）。左上の札の「よむ」ボタンで使う
function visitUnread() {
  if (!visitNow) return [];
  return visibleInbox().filter((m) => !m.read && visitNow.ids.includes(m.id)).reverse();
}
function readVisitMail() {
  const mail = visitUnread()[0];
  if (mail) openMail('inbox', visibleInbox().findIndex((m) => m.id === mail.id));
}
function refreshVisitorCard() {
  if (typeof updateVisitorCard === 'function') updateVisitorCard();
}

// 画面を閉じている間に届いていた、まだ読んでいないメールの分を、順番待ちに入れる。新しい VISIT_WAIT_MAX 人までで、先に来ていた人から渡す
function queueAwayVisits() {
  const waiting = MAIL_STORE.inbox.filter((m) => !m.fromPet && !m.care && !m.read && (!myRoom || m.room === myRoom) && !visitSeen.includes(m.id));
  const senders = [...new Set(waiting.map((m) => m.from || m.id))].slice(0, VISIT_WAIT_MAX).reverse();
  senders.forEach((uid) => waiting.filter((m) => (m.from || m.id) === uid).forEach((m) => queueVisit(m.id, m, true)));
}

// ユーザー登録/ログイン + Firestoreリスナー開始
async function initMail() {
  try {
    // 匿名認証でログイン
    const result = await auth.signInAnonymously();
    myUserId = result.user.uid;

    // ペット情報を取得
    const setup = localStorage.getItem('petmessenger_setup');
    if (setup) {
      const cfg = JSON.parse(setup);
      myPetName = cfg.name || 'ミハル';
      myPetColor = cfg.color || '#ffb347';
      myPetAnimal = cfg.animal || 'bear';
      myOwnerName = cfg.ownerName || '';
    } else {
      myPetName = PET.name || 'ミハル';
      myPetColor = '#ffb347';
      myPetAnimal = 'bear';
      myOwnerName = '';
    }
    // つながる相手は、開いたURLのコードで決まる（前に保存したあいことばは使わない）
    myRoom = roomFromUrl();

    // Firestoreにユーザー情報を登録
    await db.collection('users').doc(myUserId).set({
      petName: myPetName,
      petColor: myPetColor,
      petAnimal: myPetAnimal,
      ownerName: myOwnerName,
      room: myRoom,
      lastSeen: firebase.firestore.FieldValue.serverTimestamp(),
      online: true,
    }, { merge: true });
    lastPresenceBeat = Date.now();

    // ローカルの送信済みを復元
    const savedSent = localStorage.getItem('petmessenger_sent');
    if (savedSent) {
      MAIL_STORE.sent = JSON.parse(savedSent);
    }

    // 受信メールをリアルタイムリッスン
    startInboxListener();

    // はじめての人への最初の一通は、案内役のペットが届ける（guide.js）。前は、自分のペットからの あいさつを受信箱に入れていた

    // 自分のIDを表示（友達に教える用）
    renderMyId();
    recoverSending();
    // ユーザーリストを取得してプルダウンに表示
    loadUserList();
    // 「いま つないでいる」ことを、決まった間隔で知らせはじめる
    startPresence();
    renderMailList();

  } catch (err) {
    console.error('Firebase初期化エラー:', err);
    showToast('⚠️ オンライン接続に失敗しました');
  }
}

// 受信メールのリアルタイムリッスン
function startInboxListener() {
  if (unsubInbox) unsubInbox(); // 既存リスナー解除

  unsubInbox = db.collection('users').doc(myUserId).collection('inbox')
    .orderBy('date', 'desc')
    .limit(50)
    .onSnapshot((snapshot) => {
      // メールリスト更新
      MAIL_STORE.inbox = [];
      snapshot.forEach((doc) => {
        MAIL_STORE.inbox.push({ id: doc.id, ...doc.data() });
      });

      if (!inboxInitialized) {
        // 初回ロード完了
        inboxInitialized = true;
        console.log('[PetMessenger] 受信箱初期化完了:', MAIL_STORE.inbox.length, '件');
        // 画面を閉じている間に届いていた「かわいがってもらった知らせ」を受け取る（日記に書く。画面の知らせは出さない）
        MAIL_STORE.inbox.forEach((m) => { if (m.care && (!myRoom || m.room === myRoom)) receiveCare(m.id, m, false); });
        queueAwayVisits();
        renderMailList();
        return;
      }

      // 初回以降: 新着を検出
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const msg = change.doc.data();
          console.log('[PetMessenger] 新着検出:', msg.fromPetName, 'fromPet:', msg.fromPet);
          // 今のクラスルーム以外からのメールは演出・通知しない
          const sameRoom = !myRoom || msg.room === myRoom;
          // 「かわいがってもらった知らせ」は、メールではないので、ペットが届けに来る演出は しない
          if (msg.care) {
            if (sameRoom) receiveCare(change.doc.id, msg, true);
            return;
          }
          if (!msg.fromPet && sameRoom && !msg.read) {
            const visit = queueVisit(change.doc.id, msg, false);
            const who = msg.fromPetName || 'ペット';
            showToast((msg.bottle ? '🍾 ' : '📬 ') + who + 'が ' + (msg.bottle ? 'ボトルメールを ' : 'メールを ')
              + (visit === 'queued' ? 'もってきたよ！ じゅんばんを まってるね' : 'とどけてきたよ！'));
            if (typeof SFX !== 'undefined') SFX.play('mail');
          }
        }
      });

      renderMailList();
    });
}

// ── 届けた先で かわいがってもらう ──
// メールを届けに来たペットを、受け取った人が なでたり おやつをあげたりすると（room.js の careVisitor）、
// 送り主の受信箱に「かわいがってもらった知らせ」（care: 'pet' か 'snack'）が届く。
// 送り主の側では、自分のペットからの知らせとして出し、日記にも書く。

// かわいがってくれた人の呼び方（名前が無いときは、ペットの名前で呼ぶ）
function careGiverLabel(ownerName, petName) {
  return ownerName ? ownerName + 'さん' : (petName || 'だれか') + 'の かいぬしさん';
}

// 届けに来たペットを かわいがったことを、送り主に知らせる。kind: 'pet' = なでた / 'snack' = おやつをあげた。info は 送り主 { uid, petName }
async function sendCare(kind, info) {
  if (info && info.uid === GUIDE_UID) { guideLog('care'); return false; } // 案内役には、知らせる相手がいない
  if (!myUserId || !info || !info.uid || info.uid === myUserId) return false;
  const snack = kind === 'snack';
  const me = careGiverLabel(myOwnerName, myPetName);
  const data = {
    from: myUserId,
    fromPetName: myPetName || '',
    fromPetColor: myPetColor || '',
    fromPetAnimal: myPetAnimal || '',
    fromOwnerName: myOwnerName || '',
    to: info.uid,
    toPetName: info.petName || '',
    room: myRoom || '',
    subject: me + 'に ' + (snack ? 'おやつを もらったよ！' : 'なでてもらったよ！'),
    body: me + 'の おへやに メールを とどけたら、' + (snack ? 'おやつを もらったよ。おいしかった！' : 'なでなで してもらったよ。うれしかった！'),
    date: new Date().toISOString(),
    read: false,
    fromPet: false,
    care: snack ? 'snack' : 'pet',
  };
  try {
    await db.collection('users').doc(info.uid).collection('inbox').add(data);
    return true;
  } catch (e) {
    console.error('かわいがった知らせの送信エラー:', e);
    return false;
  }
}

// 「かわいがってもらった知らせ」を受け取る。同じ知らせは1回だけ数える（番号を PET.careSeen に残す）。
// live = いま届いた（画面に知らせを出して、ペットがよろこぶ）/ false = 閉じている間に届いていた（日記に書くだけ）
function receiveCare(id, msg, live) {
  if (typeof PET === 'undefined' || !id) return;
  if (!Array.isArray(PET.careSeen)) PET.careSeen = [];
  if (PET.careSeen.includes(id)) return;
  PET.careSeen.push(id);
  if (PET.careSeen.length > 60) PET.careSeen.shift();
  const snack = msg.care === 'snack';
  const who = careGiverLabel(msg.fromOwnerName, msg.fromPetName);
  if (snack) PET.hunger = Math.min(100, PET.hunger + 10); // 届けた先で おやつを食べてきたので、おなかも ふくれる
  PET.happy = Math.min(100, PET.happy + 5);
  if (typeof noteEvent === 'function') noteEvent(snack ? 'careGotSnack' : 'careGotPet', { who });
  if (live) {
    showToast((snack ? '🍰 ' : '💗 ') + PET.name + 'が ' + who + 'に ' + (snack ? 'おやつを もらったよ！' : 'なでてもらったよ！'));
    if (typeof SFX !== 'undefined') SFX.play('mail');
    if (!PET.delivering) {
      PET.reaction = snack ? '😋' : '💗';
      PET.reactionTimer = 2.5;
      if ((PET.state === 'idle' || PET.state === 'wander') && typeof petJump === 'function') petJump();
    }
  }
  if (typeof updateUI === 'function') updateUI();
  if (typeof savePet === 'function') savePet();
}

// メール送信
async function sendMail() {
  const toEl = document.getElementById('mailTo');
  const bodyEl = document.getElementById('mailBody');
  const recipientId = toEl.value;
  const body = bodyEl.value.trim().slice(0, 500);

  if (sendingMail) return; // 続けて2回押したとき
  // 出かけている間も、次の文を書いておける。頼めるのは、帰ってきてから（書いた文は消さない）
  if (typeof PET !== 'undefined' && PET.delivering) { showToast(PET.name + 'は おでかけちゅう だよ。かえってきたら おねがいしてね'); return; }
  if (typeof bathGroup !== 'undefined' && bathGroup) { showToast(PET.name + 'は おふろちゅう だよ。あがったら おねがいしてね'); return; }

  if (!recipientId) { showToast('あて先を えらんでね'); return; }
  if (!body) { showToast('メッセージを かいてね'); return; }

  if (recipientId === myUserId) {
    showToast('じぶんには おくれないよ');
    return;
  }

  // 案内役のハコブへ（guide_letters.js）。手紙は このブラウザの中だけに置くので、通信が切れていても送れる
  if (recipientId === GUIDE_UID) {
    sendToGuide(body);
    toEl.selectedIndex = 0;
    setDraft('');
    addGuideOption();
    return;
  }

  // 通信が切れているときは、出かけない（書いた文も消さない）
  if (navigator.onLine === false) {
    showToast('⚠️ つうしんが きれているよ。つながったら おくってね');
    return;
  }

  // 「みんなに送る」の場合。送れなかったときは、書いた文を消さない
  if (recipientId === '__all__') {
    sendingMail = true;
    const started = await sendMailToAll(body);
    sendingMail = false;
    if (started) {
      toEl.selectedIndex = 0;
      setDraft('');
    }
    return;
  }

  // 「だれかに（ボトルメール）」の場合。送れなかったとき（つないでいる人がいない）は、書いた文を消さない
  if (recipientId === '__bottle__') {
    if (sendBottleMail(body)) {
      toEl.selectedIndex = 0;
      setDraft('');
    }
    return;
  }

  // 相手の情報を取得
  let recipientName = recipientId;
  sendingMail = true;
  try {
    const recipientDoc = await db.collection('users').doc(recipientId).get();
    if (recipientDoc.exists) {
      recipientName = recipientDoc.data().petName || recipientId;
    }
  } catch (e) { /* ignore */ }
  sendingMail = false;

  const mailData = {
    from: myUserId,
    fromPetName: myPetName,
    fromPetColor: myPetColor,
    fromPetAnimal: myPetAnimal,
    fromOwnerName: myOwnerName,
    to: recipientId,
    toPetName: recipientName,
    room: myRoom,
    subject: body.substring(0, 20) + (body.length > 20 ? '...' : ''),
    body: body,
    date: new Date().toISOString(),
    read: false,
    fromPet: false,
  };

  // 配達アニメーション
  keepSending(recipientId, body);
  startDelivery(recipientName, async () => {
    try {
      // 相手のinboxに書き込み
      await db.collection('users').doc(recipientId).collection('inbox').add(mailData);

      // ローカルの送信済みに追加（最大50件でlocalStorage肥大を防ぐ）
      MAIL_STORE.sent.push({
        ...mailData,
        id: 'sent_' + Date.now(),
      });
      if (MAIL_STORE.sent.length > 50) MAIL_STORE.sent = MAIL_STORE.sent.slice(-50);
      localStorage.setItem('petmessenger_sent', JSON.stringify(MAIL_STORE.sent));

      renderMailList();
      guideLog('sent');
      if (MAIL_STORE.inbox.some((m) => m.from === recipientId && !m.care)) guideLog('reply'); // 前に手紙をくれた人へ送った
      if (typeof noteEvent === 'function') noteEvent('deliver', { who: recipientName + 'さん' });
      doneSending();
      return '📮 ' + myPetName + 'が とどけたよ！';
    } catch (err) {
      console.error('送信エラー:', err);
      restoreDraft(recipientId, body);
      return null;
    }
  });

  toEl.selectedIndex = 0;
  setDraft('');
}

let sendingMail = false; // 送る用意をしている間（続けて2回押しても、1回だけ送る）

// 届け終わるまでは、送っている文を ブラウザの中に残しておく。途中で画面を閉じたときは、次に開いたときに 書く欄へ戻す
function keepSending(to, body) { localStorage.setItem('petmessenger_sending', JSON.stringify({ to, body })); }
function doneSending() { localStorage.removeItem('petmessenger_sending'); }
function recoverSending() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem('petmessenger_sending') || 'null'); } catch (e) { /* こわれていたら捨てる */ }
  if (s && s.body) restoreDraft(s.to, String(s.body), 'とどける とちゅうで とじたみたい。かいた文は もどしたよ');
  else doneSending();
}

// 書きかけの文は、開き直しても消えないように、ブラウザの中に残す（URLを作って画面が変わるときや、相手が開くのを待つ間のため）
function setDraft(text) {
  const bodyEl = document.getElementById('mailBody');
  bodyEl.value = text;
  if (!text) bodyEl.placeholder = MAIL_HINT;
  saveDraft();
}
function saveDraft() {
  const text = document.getElementById('mailBody').value;
  if (text) localStorage.setItem('petmessenger_draft', text);
  else localStorage.removeItem('petmessenger_draft');
}
document.getElementById('mailBody').value = localStorage.getItem('petmessenger_draft') || '';
document.getElementById('mailBody').addEventListener('input', () => { saveDraft(); guideLog('draft'); });

// 送れなかったとき、書いた文を メッセージの欄に戻す（前は、送信に失敗すると 書いた文が消えていた）。
// もう次の文を書きはじめていたら、その前に入れる（どちらの文も消さない）
function restoreDraft(recipientId, body, message) {
  doneSending();
  const toEl = document.getElementById('mailTo');
  const bodyEl = document.getElementById('mailBody');
  if (bodyEl.value.trim()) {
    setDraft(body + '\n\n' + bodyEl.value);
  } else {
    setDraft(body);
    toEl.value = recipientId;
    if (toEl.selectedIndex < 0) toEl.selectedIndex = 0; // 相手が一覧から いなくなっていたとき
    updateGuideNote();
  }
  showToast('⚠️ ' + (message || 'おくれなかった... かいた文は もどしたよ'));
}

// 今のクラスルームで表示する受信メールだけを返す。自分のペットからの手紙（ブラウザの中）も、日付の順に まぜる。
// 自分のペットからのメール(fromPet)は常に表示。
// コードのないURLで開いたとき(myRoom空)は、自分の受信箱を全部表示する。
// room未設定の過去メールは、別のクラスルームにいるときは隠す。
function visibleInbox() {
  return MAIL_STORE.inbox.filter((m) => {
    if (m.fromPet) return true;
    if (!myRoom) return true;
    return m.room === myRoom;
  }).concat(MAIL_STORE.letters)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

// メールリスト描画
function renderMailList() {
  updateLetterBtn();
  const list = document.getElementById('mailList');
  let items = [];

  if (currentTab === 'inbox') {
    items = visibleInbox();
  } else if (currentTab === 'sent') {
    items = MAIL_STORE.sent;
  } else if (currentTab === 'diary') {
    list.innerHTML = (typeof PET === 'undefined' || PET.diary.length === 0)
      ? '<div style="padding:20px;text-align:center;color:rgba(255,255,255,0.3)">まだ にっきは ないよ</div>'
      : PET.diary.map(d => `
        <div class="mail-item">
          <div class="from">📔 ${esc(PET.name)}のにっき</div>
          <div class="subject">${esc(d.text)}</div>
          <div class="time">${esc(d.date)}</div>
        </div>
      `).join('');
    return;
  }

  if (items.length === 0) {
    list.innerHTML = '<div style="padding:20px;text-align:center;color:rgba(255,255,255,0.3)">メールは ないよ</div>';
    return;
  }

  list.innerHTML = items.map((m, i) => {
    const ownerPrefix = m.fromOwnerName ? m.fromOwnerName + 'さんの' : '';
    // ボトルメールは、びんの絵で見分ける
    // 「かわいがってもらった知らせ」は、自分のペットからの知らせとして出す
    const displayFrom = m.care ? ('💗 ' + (myPetName || ''))
      : m.fromPet ? ('🧸 ' + (m.fromPetName || m.from))
      : ((m.bottle ? '🍾 ' : '💌 ') + ownerPrefix + (m.fromPetName || m.from));
    const displayTo = m.toPetName || m.to;
    const dateStr = m.date ? new Date(m.date).toLocaleString('ja-JP') : '';
    const label = currentTab === 'sent'
      ? (m.bottle ? '🍾 だれかへ（ボトルメール）' : displayTo + 'さんへ')
      : displayFrom + 'から';

    return `
      <div class="mail-item ${!m.read ? 'unread' : ''}" onclick="openMail('${currentTab}',${i})">
        <div class="from">${esc(label)}</div>
        <div class="subject">${esc(m.subject)}</div>
        <div class="time">${esc(dateStr)}</div>
      </div>
    `;
  }).join('');
}

// メール開封
async function openMail(tab, index) {
  const items = tab === 'inbox' ? visibleInbox() : MAIL_STORE.sent;
  const mail = items[index];
  if (!mail) return;

  // 既読にする（Firestoreも更新）
  if (!mail.read && tab === 'inbox' && mail.id) {
    mail.read = true;
    if (mail.local) saveLetters(); // 自分のペットからの手紙
    else try {
      await db.collection('users').doc(myUserId).collection('inbox').doc(mail.id).update({ read: true });
    } catch (e) { /* ignore */ }
  }

  const fromLabel = mail.care ? '💗' : mail.fromPet ? '🧸' : (mail.bottle ? '🍾' : '💌');
  // 「かわいがってもらった知らせ」は、自分のペットからの知らせとして出す
  const fromName = mail.care ? (myPetName || '') : (mail.fromPetName || mail.from);
  const dateStr = mail.date ? new Date(mail.date).toLocaleString('ja-JP') : '';

  openedMail = mail;
  // ほかの人から届いた手紙には、返事を書くボタンを付ける
  const canReply = tab === 'inbox' && !mail.fromPet && !mail.care && !mail.guide && mail.from && mail.from !== myUserId;
  const bigBtn = 'type="button" class="send-btn" style="margin-top:14px;font-size:17px;font-family:inherit"';
  const el = document.getElementById('diaryContent');
  // 色の丸は、知らせをくれたペットの色（「かわいがってもらった知らせ」は 自分のペットの色）
  const petColor = safeColor(mail.care ? myPetColor : mail.fromPetColor);
  el.innerHTML = `
    <p style="margin-bottom:4px;font-size:18px"><strong>${esc(fromLabel)} ${esc(fromName)}${mail.guide ? '' : 'さん'}から</strong></p>
    ${petColor ? `<span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${petColor};margin-right:4px;vertical-align:middle;"></span>` : ''}
    <p style="font-size:14px;color:#a0855a;margin-bottom:10px">${esc(dateStr)}</p>
    <p style="white-space:pre-wrap;font-size:16px;${mail.guide ? 'word-break:keep-all;overflow-wrap:anywhere' : ''}">${esc(mail.body)}</p>
    ${mail.guide ? guideLetterButtons(mail, bigBtn) : ''}
    ${canReply ? '<button ' + bigBtn + ' onclick="replyToOpened()">✏️ へんじを かく</button>' : ''}
  `;
  if (mail.guide) guideLog('read');
  document.querySelector('.diary-card h3').textContent = mail.bottle ? '🍾 ボトルメール' : '📮 メール';
  document.getElementById('diaryOverlay').classList.add('show');
  renderMailList();
  refreshVisitorCard(); // 札の「よむ」を「よんだよ」に変える
}

// ── 部屋の 封筒のボタン ──
// 読んでいない手紙があるとき、部屋の右上に 封筒と数を出す。スマホで部屋を見ていて、メールの画面が見えていないときも気づけるように。
// 案内役の手紙だけは、ハコブが渡すまで出さない（最初の一通は、ペットから受け取ってほしいため）
function unreadLetters() {
  const carried = (id) => (visitNow && !visitNow.handed && visitNow.ids.includes(id)) || visitQueue.some((v) => v.ids.includes(id));
  return visibleInbox().filter((m) => !m.read && !(m.guide && carried(m.id)));
}
let letterCountShown = 0;
function updateLetterBtn() {
  const btn = document.getElementById('letterBtn');
  if (!btn) return;
  const n = unreadLetters().length;
  btn.classList.toggle('show', n > 0);
  document.getElementById('letterCount').textContent = n > 99 ? '99+' : String(n);
  btn.setAttribute('aria-label', 'よんでいない てがみが ' + n + 'つう あるよ。おして よむ');
  if (n > letterCountShown) { // ふえたときは、はずんで知らせる
    btn.classList.remove('arrive');
    void btn.offsetWidth;
    btn.classList.add('arrive');
  }
  letterCountShown = n;
  if (typeof placeZoomBtn === 'function') placeZoomBtn();
}
function readFromRoom() {
  const mail = unreadLetters().pop(); // いちばん古いもの
  if (mail) openMail('inbox', visibleInbox().findIndex((m) => m.id === mail.id));
}

// ── 返事を書く ──
// 手紙の下の「へんじを かく」を押すと、その人があて先に入った状態で、書く欄を出す。
// 相手が一覧にいないとき（しばらく開いていない・ほかのURLを開いている）も、あて先に足して送れるようにする
let openedMail = null;       // いま開いている手紙
let replyTarget = null;      // 返事の相手 { uid, petName, ownerName, petAnimal }
const MAIL_HINT = 'メッセージを書いてね...';

function replyToOpened() {
  const m = openedMail;
  if (!m) return;
  closeDiary();
  const target = { uid: m.from, petName: m.fromPetName || '', ownerName: m.fromOwnerName || '', petAnimal: m.fromPetAnimal || '' };
  // コードのないURLで開いているときは、手紙が書かれた部屋のURLに移ってから書く（相手には、その部屋の手紙だけが見えるため）
  if (m.room && m.room !== myRoom) {
    localStorage.setItem('petmessenger_writeNext', JSON.stringify(target));
    location.assign(roomUrl(m.room));
    return;
  }
  startReply(target);
}
function startReply(target) {
  replyTarget = target;
  addReplyOption();
  document.getElementById('mailTo').value = target.uid;
  updateGuideNote();
  document.getElementById('mailBody').placeholder = (target.ownerName ? target.ownerName + 'さん' : target.petName + 'さん') + 'への へんじを 書いてね...';
  openCompose();
}
function addReplyOption() {
  const select = document.getElementById('mailTo');
  if (!replyTarget || [...select.options].some((o) => o.value === replyTarget.uid)) return;
  const opt = document.createElement('option');
  opt.value = replyTarget.uid;
  opt.textContent = (replyTarget.petAnimal === 'cat' ? '🐱' : replyTarget.petAnimal === 'dog' ? '🐶' : '🐻') + ' ' + (replyTarget.ownerName ? replyTarget.ownerName + 'さんの' : '') + replyTarget.petName;
  opt.style.fontSize = '18px';
  select.appendChild(opt);
}
// あて先を ほかの人に変えたら、「〇〇さんへの へんじ」の案内を やめる
document.getElementById('mailTo').addEventListener('change', () => { document.getElementById('mailBody').placeholder = MAIL_HINT; });

function switchTab(tab, btn) {
  currentTab = tab;
  document.querySelectorAll('.mail-tabs button').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  // 日記を開くときは、たまっている出来事を 先に日記へ書く（書いたときは、flushDiary が一覧を描き直す）
  if (tab === 'diary' && typeof flushDiary === 'function' && flushDiary(true)) return;
  renderMailList();
}

// 自分のIDを表示（友達に教える用）
function renderMyId() {
  const compose = document.querySelector('.compose-area');
  if (!compose || !myUserId) return;

  // 既に追加済みなら何もしない
  if (document.getElementById('myIdDisplay')) return;

  const animalEmoji = myPetAnimal === 'cat' ? '🐱' : myPetAnimal === 'dog' ? '🐶' : '🐻';
  const ownerLabel = myOwnerName ? myOwnerName + 'さんの' : '';

  const div = document.createElement('div');
  div.id = 'myIdDisplay';
  div.style.cssText = 'padding:8px 0;font-size:14px;color:rgba(255,255,255,0.5);text-align:center;';
  div.innerHTML = animalEmoji + ' <strong style="color:rgba(255,255,255,0.8)">' + esc(ownerLabel + myPetName) + '</strong>';
  compose.insertBefore(div, compose.firstChild);
}

// ユーザーリストを取得してプルダウンに表示（同じコードのURLを開いた人だけ）
function loadUserList() {
  // コードのないURLで開いたとき（ひとり）は、だれの一覧も読まない。
  // 以前はここで登録者全員を読んでいたので、あいことばが空の人にだけ全員が見えていた
  if (!myRoom) {
    addGuideOption();
    updateRoomInfo(0);
    return;
  }
  const query = db.collection('users').where('room', '==', myRoom);

  query.onSnapshot((snapshot) => {
    const select = document.getElementById('mailTo');
    // 現在の選択値を保持
    const currentVal = select.value;
    // オプションをリセット（最初のplaceholderは残す）
    select.innerHTML = '<option value="" disabled selected>あて先を えらんでね</option>';
    // 「みんなに送る」オプション
    const allOpt = document.createElement('option');
    allOpt.value = '__all__';
    allOpt.textContent = '📢 みんなに おくる';
    allOpt.style.fontSize = '18px';
    select.appendChild(allOpt);
    // 「だれかに」: あて先を決めずに送る。いま つないでいる人のうち、だれか1人に届く
    const bottleOpt = document.createElement('option');
    bottleOpt.value = '__bottle__';
    bottleOpt.textContent = '🍾 だれかに（ボトルメール）';
    bottleOpt.style.fontSize = '18px';
    select.appendChild(bottleOpt);
    const now = Date.now();
    roomUsers = [];
    snapshot.forEach((doc) => {
      if (doc.id === myUserId) return; // 自分は除外
      const data = doc.data();
      const lastSeenMs = lastSeenOf(data);
      if (isMember(data)) roomUsers.push({
        id: doc.id, petName: data.petName || '???', ownerName: data.ownerName || '',
        petAnimal: data.petAnimal || 'bear', petColor: data.petColor || '', lastSeenMs, leftFlag: data.online === false,
      });
      // この人のペットが、いま メールを届けに出た（outAt が 前に見た値から変わった）なら、窓の外を通らせる
      const oa = data.outAt;
      const outMs = oa && typeof oa.toMillis === 'function' ? oa.toMillis() : (typeof oa === 'number' ? oa : 0);
      if (petOutReady && outMs && (doc.id in petOutSeen) && outMs !== petOutSeen[doc.id] && typeof queueWindowPasser === 'function') {
        queueWindowPasser(data.petColor, data.petAnimal);
      }
      petOutSeen[doc.id] = outMs;
    });
    petOutReady = true;
    roomUsers.forEach((u) => {
      u.online = isOnline(u, now);
      const animalEmoji = u.petAnimal === 'cat' ? '🐱' : u.petAnimal === 'dog' ? '🐶' : '🐻';
      const ownerLabel = u.ownerName ? u.ownerName + 'さんの' : '';
      const opt = document.createElement('option');
      opt.value = u.id;
      opt.textContent = animalEmoji + ' ' + ownerLabel + u.petName + (u.online ? '（いま つないでいる）' : '');
      opt.style.fontSize = '18px';
      select.appendChild(opt);
    });
    addReplyOption(); // 返事の相手が一覧にいないときも、選んだままにする
    addGuideOption(); // 案内役のハコブには、いつでも書ける（guide_letters.js）
    // 選択値を復元
    if (currentVal) select.value = currentVal;
    updateGuideNote();

    // クラスルーム情報を表示
    updateRoomInfo(roomUsers.length);
    watchFirstFriend();
    renderOnlineList();
  });
}

// ── 最初の相手が つながるのを待つ ──
// URLを作ったばかりで、まだ だれも開いていない間は、「このURLを わたしてね」と出す。
// だれかが開いたら知らせて、あて先に入れておく（送るかどうかは、自分で「おねがいする」を押して決める）。
// 待っている間に この画面を閉じても、次に開いたときに知らせる（どのURLで待っていたかを、ブラウザの中に残す）
let waitFriendTimer = null;
function watchFirstFriend() {
  const note = document.getElementById('roomWaitNote');
  if (roomUsers.length === 0) {
    // 開いた直後は、一覧が届く前に いちど「自分だけ」になることがあるので、少し待ってから決める
    if (waitFriendTimer === null) waitFriendTimer = setTimeout(() => {
      waitFriendTimer = null;
      if (roomUsers.length) return;
      localStorage.setItem('petmessenger_waitRoom', myRoom);
      if (note) note.style.display = 'block';
    }, 2500);
    return;
  }
  if (waitFriendTimer !== null) { clearTimeout(waitFriendTimer); waitFriendTimer = null; }
  if (note) note.style.display = 'none';
  if (localStorage.getItem('petmessenger_waitRoom') !== myRoom) return;
  localStorage.removeItem('petmessenger_waitRoom');
  const u = roomUsers[0], select = document.getElementById('mailTo');
  if (roomUsers.length === 1 && !select.value) select.value = u.id;
  updateGuideNote();
  guideLog('friend');
  showToast('👋 ' + (u.ownerName ? u.ownerName + 'さんの ' : '') + u.petName + 'が つながったよ！ てがみを おくれるよ');
  if (typeof SFX !== 'undefined') SFX.play('pop');
}

// その人が、いま つないでいるか（最後に知らせてきた時刻が新しく、「閉じた」の印が付いていない）
function isOnline(u, now) {
  return !u.leftFlag && u.lastSeenMs > 0 && (now - u.lastSeenMs) < PRESENCE_ALIVE_MS;
}

// 「いま つないでいる」ことを知らせはじめる。コードのないURL（ひとり）のときは、何も書かない
function startPresence() {
  if (presenceStarted || !myRoom || !myUserId) return;
  presenceStarted = true;
  setInterval(beatPresence, PRESENCE_BEAT_MS);
  // 画面に戻ってきたとき、前に知らせてから1分以上たっていたら、すぐ知らせる
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastPresenceBeat > 60 * 1000) beatPresence();
  });
  // 閉じるとき、「閉じた」の印を書く（届かないこともある。そのときは PRESENCE_ALIVE_MS たつと消える）
  window.addEventListener('pagehide', () => {
    try { db.collection('users').doc(myUserId).update({ online: false }); } catch (e) { /* ignore */ }
  });
  // 一覧は、だれも書きこまなくても30秒ごとに作り直す（時間が切れた人を消すため）
  setInterval(renderOnlineList, 30 * 1000);
}

// 自分の lastSeen を書き直す。画面が見えていない間は書かない（開いたまま放ってあるタブを、つないでいる人に数えない）
async function beatPresence() {
  if (!myRoom || !myUserId || document.visibilityState !== 'visible') return;
  lastPresenceBeat = Date.now();
  try {
    await db.collection('users').doc(myUserId).update({
      lastSeen: firebase.firestore.FieldValue.serverTimestamp(),
      online: true,
    });
  } catch (e) { /* 通信が切れているときは、次の回にまかせる */ }
}

// いま つないでいる人の一覧を描く。名前を押すと、あて先にその人が入る
function renderOnlineList() {
  const el = document.getElementById('onlineList');
  if (!el) return;
  const now = Date.now();
  roomUsers.forEach((u) => { u.online = isOnline(u, now); });
  const on = roomUsers.filter((u) => u.online);
  const countEl = document.getElementById('onlineCount');
  if (countEl) countEl.textContent = String(on.length);
  el.innerHTML = on.map((u) => {
    const animalEmoji = u.petAnimal === 'cat' ? '🐱' : u.petAnimal === 'dog' ? '🐶' : '🐻';
    const color = safeColor(u.petColor) || '#ffb347';
    const ownerLabel = u.ownerName ? u.ownerName + 'さんの' : '';
    return '<button type="button" class="online-chip" data-uid="' + esc(u.id) + '" onclick="pickRecipient(this.dataset.uid)"'
      + ' style="display:inline-flex;align-items:center;gap:6px;margin:3px;padding:5px 10px;font-size:13px;font-family:inherit;cursor:pointer;'
      + 'background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.18);border-radius:999px;color:rgba(255,255,255,0.85);">'
      + '<span style="width:10px;height:10px;border-radius:50%;background:' + color + ';"></span>'
      + esc(animalEmoji + ' ' + ownerLabel + u.petName) + '</button>';
  }).join('');
}

// 一覧の名前を押したら、あて先にその人を入れる
function pickRecipient(uid) {
  const select = document.getElementById('mailTo');
  if (!select) return;
  select.value = uid;
  const body = document.getElementById('mailBody');
  if (body) body.focus();
}

// ボトルメール: あて先を決めずに送る。いま つないでいる人のうち、くじで選んだ1人に届く。
// 送った人には、だれに届いたかを知らせない。届いた人には、だれからかが分かる（返事を書けるように）。
// 送りはじめたら true、つないでいる人がいなくて送れなかったら false を返す
function sendBottleMail(body) {
  const now = Date.now();
  const candidates = roomUsers.filter((u) => isOnline(u, now));
  if (!myRoom || candidates.length === 0) {
    showToast('いま つないでいる人が いないよ。ボトルメールは ながせないよ');
    return false;
  }
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  const mailData = {
    from: myUserId,
    fromPetName: myPetName,
    fromPetColor: myPetColor,
    fromPetAnimal: myPetAnimal,
    fromOwnerName: myOwnerName,
    to: picked.id,
    toPetName: 'だれか',
    room: myRoom,
    subject: body.substring(0, 20) + (body.length > 20 ? '...' : ''),
    body: body,
    date: new Date().toISOString(),
    read: false,
    fromPet: false,
    bottle: true,
  };
  keepSending('__bottle__', body);
  startDelivery('だれか', async () => {
    try {
      await db.collection('users').doc(picked.id).collection('inbox').add(mailData);
      // 送信済みには、届いた相手を残さない
      MAIL_STORE.sent.push({ ...mailData, to: '__bottle__', id: 'sent_' + Date.now() });
      if (MAIL_STORE.sent.length > 50) MAIL_STORE.sent = MAIL_STORE.sent.slice(-50);
      localStorage.setItem('petmessenger_sent', JSON.stringify(MAIL_STORE.sent));
      renderMailList();
      guideLog('sent');
      if (typeof noteEvent === 'function') noteEvent('bottle');
      doneSending();
      return '🍾 ' + myPetName + 'が ボトルメールを ながしたよ！ だれかに とどくよ';
    } catch (err) {
      console.error('ボトルメールの送信エラー:', err);
      restoreDraft('__bottle__', body);
      return null;
    }
  });
  return true;
}

// つながり方の表示。コードつきのURLなら「なかまの人数・配るURL・コピー」、
// コードなしなら「まだ だれとも つながっていないよ」と、URLを作るボタンを出す
function updateRoomInfo(memberCount) {
  let infoEl = document.getElementById('roomInfo');
  if (!infoEl) {
    infoEl = document.createElement('div');
    infoEl.id = 'roomInfo';
    infoEl.style.cssText = 'padding:6px 0;font-size:14px;color:rgba(255,255,255,0.5);text-align:center;';
    const compose = document.querySelector('.compose-area');
    const myIdEl = document.getElementById('myIdDisplay');
    if (myIdEl) {
      myIdEl.after(infoEl);
    } else if (compose) {
      compose.insertBefore(infoEl, compose.firstChild);
    }
  }
  const btnStyle = 'background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.2);border-radius:10px;'
    + 'color:#fff;font-family:inherit;cursor:pointer;';
  // 中身は最初の1回だけ作り、あとは人数だけ書き換える（URLの欄を選んでいる最中に作り直さないため）
  if (!infoEl.dataset.built) {
    infoEl.dataset.built = '1';
    if (myRoom) {
      infoEl.innerHTML = '<div>🔗 おなじ URLの なかま: ほかに <strong id="roomCount" style="color:rgba(255,255,255,0.8)">0</strong>人</div>'
        // いま つないでいる人（名前を押すと、あて先に入る）
        + '<div style="margin-top:4px;">🟢 いま つないでいる人: ほかに <strong id="onlineCount" style="color:rgba(255,255,255,0.8)">0</strong>人</div>'
        + '<div id="onlineList" style="margin-top:2px;max-height:92px;overflow-y:auto;"></div>'
        + '<div style="display:flex;gap:6px;margin-top:6px;">'
        + '<input id="roomUrlBox" type="text" readonly aria-label="みんなに くばる URL" value="' + esc(roomUrl(myRoom)) + '" onfocus="this.select()" oncopy="guideLog(\'copy\')"'
        + ' style="flex:1;min-width:0;margin:0;padding:8px 10px;font-size:13px;text-align:left;">'
        + '<button type="button" onclick="copyRoomUrl()" style="' + btnStyle + 'padding:8px 12px;font-size:14px;white-space:nowrap;">コピー</button>'
        + '</div>'
        + '<div id="roomWaitNote" style="display:none;margin-top:6px;line-height:1.5;color:#f9a8d4;">この URLを、おくりたい ひとに わたしてね。ひらいてくれたら、' + esc(myPetName) + 'が とどけに いけるよ。てがみは さきに かいておけるよ</div>';
    } else {
      infoEl.innerHTML = '<div style="line-height:1.5;word-break:keep-all">まだ だれとも つながっていないよ。ハコブには、いつでも てがみを かけるよ</div>'
        + '<button type="button" onclick="createRoomUrl()" style="' + btnStyle + 'width:100%;margin-top:6px;padding:10px;font-size:16px;">'
        + '🔗 みんなと つながる URLを つくる</button>';
    }
    resumeWriting();
  }
  const countEl = document.getElementById('roomCount');
  if (countEl) countEl.textContent = String(Math.max(0, memberCount));
}

// みんなに送る。送りはじめたら true、送れなかったら false を返す
async function sendMailToAll(body) {
  // コードのないURLで開いたとき（ひとり）は、送る相手がいない（登録者全員には送らない）
  if (!myRoom) {
    showToast('おくる あいてが いないよ');
    return false;
  }
  // 同じコードのURLを開いた人を取得
  let snapshot;
  try {
    snapshot = await db.collection('users').where('room', '==', myRoom).get();
  } catch (err) {
    console.error('一斉送信エラー:', err);
    showToast('⚠️ おくれなかった...');
    return false;
  }
  const recipients = [];
  snapshot.forEach((doc) => {
    if (doc.id !== myUserId && isMember(doc.data())) recipients.push(doc.id);
  });

  if (recipients.length === 0) {
    showToast('おくる あいてが いないよ');
    return false;
  }

  const mailData = {
    from: myUserId,
    fromPetName: myPetName,
    fromPetColor: myPetColor,
    fromPetAnimal: myPetAnimal,
    fromOwnerName: myOwnerName,
    toPetName: 'みんな',
    room: myRoom,
    subject: body.substring(0, 20) + (body.length > 20 ? '...' : ''),
    body: body,
    date: new Date().toISOString(),
    read: false,
    fromPet: false,
  };

  // 配達アニメーション
  keepSending('__all__', body);
  startDelivery('みんな', async () => {
    try {
      // 全員のinboxに書き込み
      const batch = db.batch();
      recipients.forEach((uid) => {
        const ref = db.collection('users').doc(uid).collection('inbox').doc();
        batch.set(ref, { ...mailData, to: uid });
      });
      await batch.commit();

      // ローカルの送信済みに追加（最大50件でlocalStorage肥大を防ぐ）
      MAIL_STORE.sent.push({
        ...mailData,
        to: '__all__',
        id: 'sent_' + Date.now(),
      });
      if (MAIL_STORE.sent.length > 50) MAIL_STORE.sent = MAIL_STORE.sent.slice(-50);
      localStorage.setItem('petmessenger_sent', JSON.stringify(MAIL_STORE.sent));

      renderMailList();
      guideLog('sent');
      if (typeof noteEvent === 'function') noteEvent('deliverAll');
      doneSending();
      return '📮 ' + myPetName + 'が みんなに とどけたよ！（' + recipients.length + '人）';
    } catch (err) {
      console.error('一斉送信エラー:', err);
      restoreDraft('__all__', body);
      return null;
    }
  });
  return true;
}

// ペットからの手紙。1日に1通まで。何を書くかは pet.js の writePetLetter が、本当にあった出来事から決める。
// 前は データベースの受信箱に入れていたが、人からのメールを一覧から押し出してしまうので、ブラウザの中だけに置く
function saveLetters() {
  localStorage.setItem('petmessenger_letters', JSON.stringify(MAIL_STORE.letters));
}
// ブラウザの中の手紙を1通ふやして、一覧に出す（自分のペットの手紙と、案内役の手紙）
function addLetter(mail) {
  MAIL_STORE.letters.unshift(mail);
  MAIL_STORE.letters = MAIL_STORE.letters.slice(0, LETTERS_MAX);
  saveLetters();
  renderMailList();
}
function checkPetLetter() {
  if (!myUserId || typeof PET === 'undefined' || typeof writePetLetter !== 'function') return;
  // 画面が見えていない間、おでかけの間、ほかのペットが来ている間は、あとにする（知らせが重ならないように）
  if (document.hidden || PET.delivering || visitNow || visitQueue.length) return;
  const letter = writePetLetter();
  if (!letter) return;
  const now = new Date();
  addLetter({
    id: 'letter_' + now.getTime(),
    fromPetName: myPetName,
    fromPetColor: myPetColor,
    subject: letter.text.substring(0, 20) + (letter.text.length > 20 ? '...' : ''),
    body: (myOwnerName ? myOwnerName + 'さんへ\n\n' : '') + letter.text + '\n\n' + myPetName + 'より',
    date: now.toISOString(),
    read: false,
    fromPet: true,
    local: true,
  });
  showToast('📮 ' + myPetName + 'から おてがみが きたよ！');
  if (typeof SFX !== 'undefined') SFX.play('mail');
  PET.reaction = '✉️';
  PET.reactionTimer = 1.5;
}
setInterval(checkPetLetter, 20000);

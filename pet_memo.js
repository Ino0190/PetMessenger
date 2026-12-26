// pet_memo.js — ペットのメモ。こたつ（夏は ちゃぶ台）の上に 紙が1枚 置いてあって、押すと読める
//
// ペットは同じ部屋にいるので、郵便で手紙が届くのは変だった（前は「受信」に入れていた）。
// いない間に書いておいたメモにすると、本音が書いてあっても自然で、ほかの人からの手紙も埋もれない。
//
// ・書くのは、前に開いていたときに 本当にあったことだけ（room.js や mail.js が noteEvent で知らせる）
// ・新しいメモは、画面を開いたときに 1日に1枚まで。書くことが無い日は、前のメモのまま
// ・読めるのは、いちばん新しい1枚だけ。ブラウザの中（PET.memo）に置き、どこにも送らない

const MEMO_LONELY_DAYS = 3;              // さみしい本音は、これだけ日をあける。だれも来ない日が これだけ続いたら、さみしい と思う
const MEMO_AWAY_DAYS = 2;                // かいぬしが これだけ来なかったら、おるすばんのメモを書く
const MEMO_AWAY_MS = 30 * 60 * 1000;     // きょうの出来事を きょうのメモに書くのは、これだけ いなかったあと
const MEMO_LINES_MAX = 4;

// メモに書く順番を決めるための組（人との出来事 → 世話をしてもらったこと → 自分でしたこと）
const EVENT_GROUPS = [
  ['careGotPet', 'careGotSnack', 'visitor', 'careGavePet', 'careGaveSnack', 'deliver', 'deliverAll', 'bottle'],
  ['feed', 'pet', 'bath', 'play'],
  ['window', 'read', 'water', 'bed', 'kotatsu', 'rug', 'nap', 'hungry', 'fishFeed', 'fishLook'],
];
// 出来事ごとの、メモの1行と本音。{who} は 相手、{pet} は 相手のペット、{me} は 自分の名前、{sky} は 窓から見えたもの、
// {e} は 言葉の終わり（ネコ = にゃ、イヌ = わん、クマ = よ）
const MEMO_LINES = {
  careGotPet: ['{who}に なでなで してもらった', 'かえりたく なくなっちゃった{e}。でも、ちゃんと かえってきた{e}。'],
  careGotSnack: ['{who}に おやつを もらった', 'もう ひとつ たべたかった{e}。'],
  visitor: ['{who}が あそびに きてくれた', 'かえっちゃう とき、ちょっと さみしかった{e}。'],
  careGavePet: ['{pet}が なでなで してもらってた', 'すごく やきもち やいてた{e}。'],
  careGaveSnack: ['{pet}が おやつを もらってた', '{me}の ぶんも あるか、どきどき してた{e}。'],
  deliver: ['{who}の おへやまで てがみを とどけた', 'みちに まよわないか、ずっと どきどき してた{e}。'],
  deliverAll: ['みんなに てがみを とどけた', 'とちゅうで あしが くたくた だった{e}。'],
  bottle: ['ボトルメールを ながしに いった', 'だれも ひろって くれなかったら どうしようって おもってた{e}。'],
  feed: ['おやつを たべた', 'まいにち たべたい{e}。'],
  pet: ['なでなで してもらった', 'もっと ながく なでて ほしかった{e}。'],
  bath: ['おふろに はいった', 'おゆに とびこむの、ちょっと こわかった{e}。'],
  play: ['ボールで あそんだ', 'まだまだ あそびたかった{e}。'],
  window: ['まどから {sky}を みた', 'となりに いて ほしくて、なんども ふりかえった{e}。'],
  read: ['ほんを よんだ', 'えの ところしか みてない{e}。'],
  water: ['うえきに おみずを あげた', 'ちょっと こぼしちゃった{e}。'],
  bed: ['ベッドで ぐっすり ねた', 'こわい ゆめを みて、いっかい おきた{e}。'],
  kotatsu: ['こたつで ごろごろ した', 'みかんも たべたかった{e}。'],
  rug: ['カーペットで ごろごろ した', 'なでて もらえるかなって まってた{e}。'],
  nap: ['うとうと した', 'いびきも かいてたと おもう{e}。'],
  hungry: ['ごはんの まえで まってた', 'おなかが ぐうぐう なって、はずかしかった{e}。'],
  fishFeed: ['きんぎょに えさを あげた', 'ひとつぶだけ あじみ してみたかった{e}。'],
  fishLook: ['きんぎょを ながめた', '{me}も およいで みたい{e}。'],
};
const MEMO_SKY = { rain: 'あめ', snow: 'ゆき', cloud: 'くも', clear: { morning: 'あさの そら', day: 'あおい そら', evening: 'ゆうやけ', night: 'ほし' } };
// さみしいときの本音。本当に そうだったときだけ書く
const MEMO_LONELY = {
  away: 'ちょっと さみしかった{e}。また きてくれて うれしい{e}。',
  friend: 'だれも あそびに こなくて、ひとりぼっちだなあって おもってた{e}。',
  alone: 'ひとりで ちょっと さみしかった{e}。',
};

// 2つの時刻が、暦の上で何日はなれているか（同じ日なら 0、きのうなら 1）
function dayDiff(from, to) {
  const a = new Date(from), b = new Date(to);
  return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
}

// ── 材料をためる ──
// 出来事を1つ ためる。kind は MEMO_LINES の名前。data は { who, pet, sky, part }（要るものだけ）。同じ日の 同じ出来事は 1つだけ。
// PET.letterEvents という名前は、手紙だったころのまま（前から使っている人の出来事を 引き継ぐため）。ハコブの手紙（guide_letters.js）も これを見る
function noteEvent(kind, data) {
  if (!MEMO_LINES[kind]) return;
  const d = data || {}, ev = { t: Date.now(), k: kind };
  ['who', 'pet', 'sky', 'part'].forEach((f) => { if (d[f]) ev[f] = String(d[f]).slice(0, 60); });
  if (!Array.isArray(PET.letterEvents)) PET.letterEvents = [];
  if (EVENT_GROUPS[0].includes(kind)) PET.lastFriendAt = ev.t;
  const same = (o) => o.k === kind && (o.who || '') === (ev.who || '') && (o.pet || '') === (ev.pet || '') && dayDiff(o.t, ev.t) === 0;
  if (!PET.letterEvents.some(same)) PET.letterEvents.push(ev);
  if (PET.letterEvents.length > 60) PET.letterEvents.shift();
  savePet();
}
function fillMemo(line, ev) {
  const s = MEMO_SKY[ev.sky], sky = typeof s === 'string' ? s : (s && (s[ev.part] || s.day)) || 'そと';
  // 名前に $ が入っていても そのまま出るよう、置きかえる文字は関数で渡す
  return line.replace('{sky}', () => sky).replace(/\{who\}/g, () => ev.who || 'だれか').replace(/\{pet\}/g, () => ev.pet || 'おともだち')
    .replace(/\{me\}/g, () => PET.name).replace(/\{e\}/g, petEnding);
}

// ── 書く ──
// awayMs = 画面を見ていなかった長さ。新しいメモを書いたら true
function writePetMemo(awayMs) {
  const now = Date.now(), before = PET.memo;
  if (before && dayDiff(before.t, now) <= 0) return false; // 1日に1枚まで
  const awayDays = dayDiff(now - awayMs, now);
  const lonelyOk = !PET.lastLonelyAt || dayDiff(PET.lastLonelyAt, now) >= MEMO_LONELY_DAYS;
  const evs = PET.letterEvents.slice().sort((a, b) => a.t - b.t), past = evs.filter((ev) => dayDiff(ev.t, now) > 0);
  let head, lines, honest, key = '', upTo;
  if (awayDays >= MEMO_AWAY_DAYS && lonelyOk) {
    head = 'おるすばんの こと';
    lines = [awayDays + 'にちかん、おるすばん した'];
    honest = MEMO_LONELY.away;
    PET.lastLonelyAt = now;
    upTo = now;
  } else {
    // いちばん新しい日の出来事だけを書く。きょうの分しか無いときは、しばらく いなかったあとに書く
    const last = past[past.length - 1] || (awayMs >= MEMO_AWAY_MS ? evs[evs.length - 1] : null);
    if (!last) return false;
    const days = dayDiff(last.t, now), day = evs.filter((ev) => MEMO_LINES[ev.k] && dayDiff(ev.t, last.t) === 0);
    const byGroup = EVENT_GROUPS.map((kinds) => day.filter((ev) => kinds.includes(ev.k)).reverse()); // 新しい順
    // 人との出来事 → 世話 → 自分でしたこと の順に選んで、起きた順に並べる
    const picked = [...byGroup[0].slice(0, 3), ...byGroup[1].slice(0, 2), ...byGroup[2].slice(0, 3)].slice(0, MEMO_LINES_MAX);
    if (!picked.length) return false;
    head = days <= 0 ? 'きょうの こと' : days === 1 ? 'きのうの こと' : 'このまえの こと';
    lines = picked.slice().sort((a, b) => a.t - b.t).map((ev) => fillMemo(MEMO_LINES[ev.k][0], ev));
    const alone = !byGroup[0].length && !byGroup[1].length;
    const ev = picked.find((o) => !before || o.k !== before.key) || picked[0]; // 前のメモと 同じ本音は、なるべく書かない
    if (alone && lonelyOk) {
      honest = roomFromUrl() && dayDiff(PET.lastFriendAt || now, now) >= MEMO_LONELY_DAYS ? MEMO_LONELY.friend : MEMO_LONELY.alone;
      PET.lastLonelyAt = now;
    } else { honest = MEMO_LINES[ev.k][1]; key = ev.k; }
    honest = fillMemo(honest, ev);
    upTo = day[day.length - 1].t;
  }
  PET.memo = { t: now, head, lines, honest: fillMemo('ほんとうは、' + honest, {}), key, read: false };
  PET.letterEvents = evs.filter((ev) => ev.t > upTo);
  savePet();
  return true;
}

// ── 机の上に置く ──
let memoPaper = null;        // 机の上の紙 { group, texture }
const memoPos = new THREE.Vector3();
function pawSvg(color) { // 足あとのはんこ
  return '<svg class="paw" viewBox="0 0 48 48" aria-hidden="true" fill="' + color + '"><ellipse cx="24" cy="32" rx="11" ry="9.5"/><ellipse cx="9" cy="23" rx="4.6" ry="6"/><ellipse cx="18.5" cy="13.5" rx="4.8" ry="6.4"/><ellipse cx="29.5" cy="13.5" rx="4.8" ry="6.4"/><ellipse cx="39" cy="23" rx="4.6" ry="6"/></svg>';
}
function buildMemoPaper() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#fff3a0'; g.fillRect(0, 0, 128, 160);
  g.strokeStyle = '#8a6d3b'; g.lineWidth = 5; g.lineCap = 'round'; // 遠くからは読めないので、字のような線だけ
  [[18, 34, 74], [18, 60, 104], [18, 84, 92], [18, 108, 70]].forEach(([x, y, x2]) => { g.beginPath(); for (let i = x; i <= x2; i += 4) g.lineTo(i, y + Math.sin(i * 0.7) * 3); g.stroke(); });
  g.fillStyle = safeColor(guideSetup().color) || '#ffb347';
  [[98, 134, 12, 10], [84, 121, 5, 6], [94, 113, 5, 6], [105, 113, 5, 6], [114, 122, 5, 6]].forEach(([x, y, rx, ry]) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); });
  const group = new THREE.Group();
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.225), new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(c), side: THREE.DoubleSide }));
  paper.rotation.x = -Math.PI / 2;
  paper.receiveShadow = true;
  group.add(paper);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.3), new THREE.MeshBasicMaterial()); // 指でも押せるように、押せる所を紙より広くする
  hit.visible = false;
  group.add(hit);
  // 机の上で、こちらから見て右の手前（ボウル・みかん・おやつと 重ならない所）。机が無い部屋では、床に置く
  const t = ROOM_L && ROOM_L.table;
  const dx = 4.9 - (t ? t.x : 0), dz = 4.9 - (t ? t.z : 0), dl = Math.hypot(dx, dz), ux = dx / dl, uz = dz / dl;
  if (t) group.position.set(t.x + ux * 0.08 + uz * 0.31, 0.306, t.z + uz * 0.08 - ux * 0.31);
  else group.position.set(ux * 0.9, 0.03, 0.5 + uz * 0.9);
  group.rotation.y = Math.atan2(ux, uz) + 0.16; // 字の向きを こちらに合わせて、少し ななめに
  roomGroup.add(group);
  return { group };
}
// 机の上の紙と、「メモがあるよ」の印を、いまの様子に合わせる
function showMemoPaper() {
  document.getElementById('memoBtn').setAttribute('aria-label', PET.name + 'の メモを よむ');
  if (!room3D) { placeStillParts(); return; } // 静止画のときは、紙は置かずに、印だけを出す（room_still.js）
  if (!PET.memo || !roomGroup) return;
  if (!memoPaper) memoPaper = buildMemoPaper();
}
// 毎コマ: まだ読んでいないメモの上に、印を出しておく（room.js の animate が、描いた直後に呼ぶ）
function updateMemoBtn() {
  const btn = document.getElementById('memoBtn');
  if (!btn) return;
  let on = !!memoPaper && !!PET.memo && !PET.memo.read && !bathGroup && !(windowLook && windowLook.stage === 'out');
  if (on) {
    memoPaper.group.getWorldPosition(memoPos);
    memoPos.y += 0.1;
    memoPos.project(camera);
    const x = (memoPos.x * 0.5 + 0.5) * roomW, y = (-memoPos.y * 0.5 + 0.5) * roomH;
    on = x > 10 && x < roomW - 10 && y > 60 && y < roomH - 10;
    if (on) btn.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%, -100%)';
  }
  btn.classList.toggle('show', on);
}

// ── 読む ──
function openMemo() {
  const m = PET.memo;
  if (!m) return;
  document.querySelector('.letter-card h3').textContent = PET.name + 'の メモ';
  // 相手の名前が入ることがあるので、必ず esc を通す
  document.getElementById('letterContent').innerHTML = '<p class="memo-head">' + esc(m.head) + '</p>'
    + '<ul>' + m.lines.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>'
    + (m.honest ? '<p class="memo-honest">' + esc(m.honest) + '</p>' : '')
    + pawSvg(safeColor(guideSetup().color) || '#ffb347');
  showLetterCard(true);
  if (m.read) return;
  m.read = true;
  savePet();
  if (typeof SFX !== 'undefined') SFX.play('pop');
  // 本音を読まれて、てれる
  if (!PET.delivering) { PET.reaction = '😳'; PET.reactionTimer = 2.5; }
}

// ── いつ書くか ──
// 画面の用意ができたあとに呼ぶ（index.html）。別のタブや ほかのアプリから戻ってきたときも、しばらく たっていたら確かめる
let memoHiddenAt = 0;
function initPetMemo() {
  checkPetMemo(petAwayMs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { memoHiddenAt = Date.now(); return; }
    if (memoHiddenAt && (Date.now() - memoHiddenAt >= MEMO_AWAY_MS || dayDiff(memoHiddenAt, Date.now()) > 0)) checkPetMemo(Date.now() - memoHiddenAt);
  });
}
function checkPetMemo(awayMs) {
  const wrote = writePetMemo(awayMs);
  showMemoPaper();
  // だれかが来ていたら、そちらの知らせを先にする（印は出ているので、あとで気づける）
  if (wrote) setTimeout(() => { if (!visitNow && !visitQueue.length) showToast('📝 ' + (!room3D ? '' : (ROOM_L && ROOM_L.kotatsu ? 'こたつ' : 'ちゃぶだい') + 'の うえに、') + PET.name + 'の メモが あるよ'); }, 2000);
}

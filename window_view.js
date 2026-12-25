// window_view.js — 窓の外の景色を、1枚の絵に描く（room.js が、その絵を窓にはる）
//
// 空の色と、太陽・月の場所は、いまの時刻と、東京の月ごとの日の出・日の入りから決める。月の形は、本当の満ち欠けに合わせる。
// 山・木・家は、季節で色が変わる（春は桜、夏は緑、秋は紅葉、冬は雪）。
// 雲・雨・雪は、東京のいまの天気に合わせる（Open-Meteo から 30分に1回 読む。読めないときは 晴れ）。
// 送るのは 東京の緯度と経度だけで、使う人の場所は送らない。
//
// 確かめ用に、アドレスで 時刻・天気・季節 を決められる:
//   ?hour=18.5（0〜24）  ?weather=clear|cloud|rain|snow  ?season=spring|summer|autumn|winter
//   ?window=old（今までの、色だけの窓にする。見比べ用）
(function () {
  const W = 512, H = 366; // 絵の大きさ（窓と同じ 1.4 : 1）
  const Q = location.search;
  const OFF = /[?&]window=old/.test(Q);
  const qHour = /[?&]hour=([0-9.]+)/.exec(Q);
  const qWeather = /[?&]weather=(clear|cloud|rain|snow)/.exec(Q);
  const qSeason = /[?&]season=(spring|summer|autumn|winter)/.exec(Q);
  // 東京の、月ごとの日の出・日の入り（時。月のまん中ごろの おおよその値。1月〜12月）
  const SUNRISE = [6.8, 6.5, 5.9, 5.2, 4.6, 4.4, 4.6, 5.0, 5.4, 5.8, 6.2, 6.7];
  const SUNSET = [16.8, 17.4, 17.8, 18.2, 18.6, 19.0, 18.9, 18.5, 17.8, 17.1, 16.6, 16.5];
  const SYNODIC = 29.530588853;                 // 月の満ち欠けの ひとめぐり（日）
  const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14); // ある新月の時刻
  const API = 'https://api.open-meteo.com/v1/forecast?latitude=35.68&longitude=139.76&current=weather_code&timezone=Asia%2FTokyo';
  const KEEP_MS = 30 * 60 * 1000;               // 天気を読み直す間隔
  // kind: clear = 晴れ / cloud = くもり / rain = 雨 / snow = 雪。 cloud: 雲の量（0〜1）
  const PRESET = { clear: { kind: 'clear', cloud: 0.2 }, cloud: { kind: 'cloud', cloud: 1 }, rain: { kind: 'rain', cloud: 1 }, snow: { kind: 'snow', cloud: 1 } };

  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
  const css = (c, a) => 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (a == null ? 1 : Math.max(0, a).toFixed(3)) + ')';
  // 番号から決まる、0〜1 の ばらばらな数（星や雲の場所を、毎回 同じにするため）
  const rnd = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
  const TAU = Math.PI * 2;

  let canvas = null, ctx = null, texture = null;
  let weather = PRESET.clear;
  let weatherFrom = 'まだ読んでいない'; // 天気の出どころ（確かめ用）
  let lastDraw = -1e9, lastInfo = null;
  let detail = 1; // 絵の細かさ（1 = ふだん。窓の外を大きく見ている間は、window_look.js が 2 か 2.5 にする）

  // 世界気象機関の天気の番号を、4つの天気に分ける
  function fromCode(code) {
    if (code <= 1) return { kind: 'clear', cloud: code === 0 ? 0.12 : 0.25 };
    if (code === 2) return { kind: 'clear', cloud: 0.5 };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return PRESET.snow;
    if (code >= 51) return PRESET.rain;
    return PRESET.cloud; // 3 = くもり、45・48 = きり
  }
  async function loadWeather() {
    if (qWeather) { weather = PRESET[qWeather[1]]; weatherFrom = 'アドレスの指定'; return; }
    try {
      const saved = JSON.parse(localStorage.getItem('petmessenger_weather') || 'null');
      if (saved && typeof saved.code === 'number' && Date.now() - saved.t < KEEP_MS) { weather = fromCode(saved.code); weatherFrom = '前に読んだ天気（番号 ' + saved.code + '）'; return; }
    } catch (e) { /* こわれていたら、読み直す */ }
    try {
      const res = await fetch(API);
      if (!res.ok) return;
      const data = await res.json();
      const code = data && data.current && data.current.weather_code;
      if (typeof code !== 'number') return;
      weather = fromCode(code); weatherFrom = 'Open-Meteo（番号 ' + code + '）';
      localStorage.setItem('petmessenger_weather', JSON.stringify({ t: Date.now(), code }));
    } catch (e) { /* 読めないときは、晴れのままにする */ }
  }

  function clock(over) {
    const d = new Date();
    const o = over || {};
    const hour = o.hour != null ? o.hour : qHour ? Math.max(0, Math.min(24, parseFloat(qHour[1]))) % 24 : d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    const picked = o.season || (qSeason && qSeason[1]);
    const month = picked ? { spring: 4, summer: 7, autumn: 10, winter: 1 }[picked] : d.getMonth() + 1;
    const season = month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer' : month >= 9 && month <= 11 ? 'autumn' : 'winter';
    return { hour, month, season, sr: SUNRISE[month - 1], ss: SUNSET[month - 1], ms: d.getTime() };
  }

  // 空の色。top = 空の上、bot = 地平の近く、dark = 暗さ（0 = 昼、1 = 夜）
  const SKY = {
    night: { top: [10, 15, 44], bot: [27, 37, 80], dark: 1 },
    dawn1: { top: [43, 58, 117], bot: [201, 138, 138], dark: 0.7 },
    dawn2: { top: [111, 147, 207], bot: [255, 196, 138], dark: 0.3 },
    morning: { top: [109, 185, 234], bot: [214, 238, 250], dark: 0 },
    day: { top: [74, 165, 227], bot: [196, 230, 246], dark: 0 },
    after: { top: [90, 166, 221], bot: [224, 233, 232], dark: 0 },
    golden: { top: [95, 134, 196], bot: [255, 180, 110], dark: 0.2 },
    dusk: { top: [43, 47, 107], bot: [217, 112, 126], dark: 0.65 },
  };
  function skyAt(h, sr, ss) {
    const K = [[sr - 1.3, SKY.night], [sr - 0.5, SKY.dawn1], [sr + 0.15, SKY.dawn2], [sr + 1.3, SKY.morning], [(sr + ss) / 2, SKY.day],
      [ss - 1.6, SKY.after], [ss - 0.25, SKY.golden], [ss + 0.45, SKY.dusk], [ss + 1.3, SKY.night]];
    if (h <= K[0][0] || h >= K[K.length - 1][0]) return SKY.night;
    for (let i = 0; i < K.length - 1; i++) {
      if (h < K[i + 1][0]) {
        const t = (h - K[i][0]) / (K[i + 1][0] - K[i][0]), a = K[i][1], b = K[i + 1][1];
        return { top: mix(a.top, b.top, t), bot: mix(a.bot, b.bot, t), dark: lerp(a.dark, b.dark, t) };
      }
    }
    return SKY.night;
  }
  // 雲が多いほど、空を はい色に寄せる（雨は暗く、雪は明るく）
  function skyWithWeather(s, w) {
    if (w.cloud <= 0.3) return s;
    const k = Math.min(1, (w.cloud - 0.3) / 0.7) * (w.kind === 'rain' ? 0.92 : 0.85);
    const light = w.kind === 'snow' ? 1.12 : w.kind === 'rain' ? 0.82 : 1;
    const gTop = mix([146, 156, 170], [20, 24, 42], s.dark).map((v) => Math.min(255, v * light));
    const gBot = mix([202, 208, 214], [42, 48, 72], s.dark).map((v) => Math.min(255, v * light));
    return { top: mix(s.top, gTop, k), bot: mix(s.bot, gBot, k), dark: s.dark };
  }

  // 季節ごとの 山・地面・木の色（冬は 雪をかぶせて、木は はだかにする）
  const LAND = {
    spring: { far: [150, 200, 150], near: [124, 190, 112], tree: [[255, 190, 204], [255, 170, 190], [250, 205, 215]] },
    summer: { far: [98, 172, 120], near: [72, 152, 88], tree: [[52, 140, 74], [70, 158, 84], [44, 126, 70]] },
    autumn: { far: [196, 160, 104], near: [176, 150, 84], tree: [[226, 112, 52], [236, 184, 64], [200, 70, 50]] },
    winter: { far: [214, 222, 230], near: [238, 242, 246], tree: null },
  };
  const farY = (x) => H * 0.70 + Math.sin(x * 0.012 + 0.8) * 17 + Math.sin(x * 0.0276 + 1.36) * 6;
  const nearY = (x) => H * 0.865 + Math.sin(x * 0.02 + 2.1) * 6 + Math.sin(x * 0.046 + 3.57) * 2.2;

  function cloudShape(x, y, sc, col, a) {
    ctx.fillStyle = css(col, a);
    ctx.beginPath();
    const parts = [[-34, 6, 20], [-12, -6, 27], [16, -2, 24], [38, 8, 17], [4, 10, 24]];
    for (let i = 0; i < parts.length; i++) {
      const px = x + parts[i][0] * sc, py = y + parts[i][1] * sc, r = parts[i][2] * sc;
      ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, TAU);
    }
    ctx.fill();
  }

  function draw(c) {
    const t = (c.ms % 86400000) / 1000; // 秒（雲・雨・雪を動かす）
    const w = weather;
    const s = skyWithWeather(skyAt(c.hour, c.sr, c.ss), w);
    const dark = s.dark;
    const NIGHT_LAND = [12, 16, 34];
    const shade = (col, haze) => mix(mix(col, s.bot, haze), NIGHT_LAND, dark * 0.78); // 遠いものほど空の色に寄せ、夜は暗くする

    ctx.setTransform(detail, 0, 0, detail, 0, 0); // 下の数字は、どの細かさでも W × H の中の場所
    // 空
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.82);
    g.addColorStop(0, css(s.top)); g.addColorStop(1, css(s.bot));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // 星（暗くて、雲が少ないときだけ）
    const starA = Math.max(0, dark - 0.45) / 0.55 * (1 - Math.min(1, w.cloud * 1.15));
    if (starA > 0.02) {
      for (let i = 0; i < 70; i++) {
        const a = starA * (0.45 + 0.55 * rnd(i, 3)) * (0.75 + 0.25 * Math.sin(t * (0.6 + rnd(i, 4)) + i));
        ctx.fillStyle = 'rgba(255,255,235,' + Math.max(0, a).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(rnd(i, 1) * W, rnd(i, 2) * H * 0.68, 0.8 + rnd(i, 5) * 1.3, 0, TAU); ctx.fill();
      }
    }

    // 太陽か月（雲が多いと、うすくなる）
    const clearA = 1 - Math.min(1, Math.max(0, (w.cloud - 0.35) / 0.55)) * 0.93;
    const p = (c.hour - c.sr) / (c.ss - c.sr); // 日の出で 0、日の入りで 1
    if (p > -0.04 && p < 1.04) {
      const up = Math.sin(Math.max(0, Math.min(1, p)) * Math.PI); // 太陽の高さ（0〜1）
      const x = W * (0.1 + 0.8 * p), y = H * 0.8 - up * H * 0.62;
      const col = mix([255, 247, 205], [255, 170, 90], 1 - Math.min(1, up * 2.2));
      const glow = ctx.createRadialGradient(x, y, 4, x, y, 90);
      glow.addColorStop(0, css(col, 0.55 * clearA)); glow.addColorStop(1, css(col, 0));
      ctx.fillStyle = glow; ctx.fillRect(x - 90, y - 90, 180, 180);
      ctx.fillStyle = css(col, clearA); ctx.beginPath(); ctx.arc(x, y, 19, 0, TAU); ctx.fill();
    } else {
      const q = (c.hour >= c.ss ? c.hour - c.ss : c.hour + 24 - c.ss) / (24 - c.ss + c.sr); // 日の入りで 0、次の日の出で 1
      const x = W * (0.12 + 0.76 * q), y = H * 0.78 - Math.sin(q * Math.PI) * H * 0.56, r = 17;
      const ph = (((c.ms - NEW_MOON) / 86400000) % SYNODIC + SYNODIC) % SYNODIC / SYNODIC; // 0 = 新月、0.5 = 満月
      const k = Math.cos(ph * TAU), lit = (1 - k) / 2; // lit = 光っている割合
      const a = clearA * Math.min(1, dark * 1.6);
      const glow = ctx.createRadialGradient(x, y, 6, x, y, 70);
      glow.addColorStop(0, 'rgba(235,240,255,' + (0.35 * a * lit).toFixed(3) + ')'); glow.addColorStop(1, 'rgba(235,240,255,0)');
      ctx.fillStyle = glow; ctx.fillRect(x - 70, y - 70, 140, 140);
      ctx.fillStyle = 'rgba(200,210,255,' + (0.1 * a).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); // かげの側
      ctx.save(); ctx.translate(x, y);
      if (ph > 0.5) ctx.scale(-1, 1); // 満月を過ぎたら、左が光る
      ctx.fillStyle = 'rgba(255,250,225,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
      if (k > 0) ctx.ellipse(0, 0, Math.max(0.01, k * r), r, 0, Math.PI / 2, -Math.PI / 2, true); // 半月より細い
      else ctx.ellipse(0, 0, Math.max(0.01, -k * r), r, 0, Math.PI / 2, Math.PI * 1.5, false);      // 半月より太い
      ctx.closePath(); ctx.fill(); ctx.restore();
    }

    // 雲（左から右へ、ゆっくり流れる）
    let cloudCol = mix(mix([255, 255, 255], s.bot, 0.28), [18, 22, 40], dark * 0.8);
    if (w.kind === 'rain') cloudCol = cloudCol.map((v) => v * 0.8);
    if (c.season === 'summer' && w.cloud < 0.4 && dark < 0.5) { // 夏の晴れた日は、遠くに 入道雲
      cloudShape(W * 0.74, H * 0.60, 1.7, cloudCol, 0.95); cloudShape(W * 0.71, H * 0.50, 1.25, cloudCol, 0.95); cloudShape(W * 0.75, H * 0.42, 0.85, cloudCol, 0.95);
    }
    // 上と下の2段に分けて、間をあけて並べる（ばらばらに置くと、1か所に かたまって見えた）
    const n = Math.round(2 + w.cloud * 8), span = W + 260;
    for (let i = 0; i < n; i++) {
      const row = i % 2;
      const sc = 0.55 + rnd(i, 11) * 0.5 + w.cloud * 0.5;
      const x = ((i + rnd(i, 12) * 0.7) / n * span + t * (3.5 + row * 1.2)) % span - 130;
      const y = H * (row === 0 ? 0.10 + rnd(i, 14) * 0.14 : 0.30 + rnd(i, 14) * 0.16);
      cloudShape(x, y, sc, cloudCol, 0.9);
    }

    // 遠くの山 → 手前の地面
    const L = LAND[c.season];
    ctx.fillStyle = css(shade(L.far, 0.38)); ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, farY(x));
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = css(shade(L.near, 0.12)); ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, nearY(x));
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();

    // 木
    const trunk = css(shade([120, 84, 56], 0.1));
    [[26, 1.0], [148, 0.85], [300, 1.1], [352, 0.8], [486, 1.0]].forEach((tr, i) => {
      const x = tr[0], sc = tr[1], y = nearY(x) + 3;
      ctx.fillStyle = trunk; ctx.fillRect(x - 3 * sc, y - 26 * sc, 6 * sc, 26 * sc);
      if (L.tree) {
        ctx.fillStyle = css(shade(L.tree[i % 3], 0.1));
        ctx.beginPath();
        [[0, -40, 19], [-13, -30, 14], [13, -30, 14], [0, -26, 15]].forEach((b) => { ctx.moveTo(x + (b[0] + b[2]) * sc, y + b[1] * sc); ctx.arc(x + b[0] * sc, y + b[1] * sc, b[2] * sc, 0, TAU); });
        ctx.fill();
      } else { // 冬: 枝だけにして、雪をのせる
        ctx.strokeStyle = trunk; ctx.lineWidth = 2.2 * sc; ctx.lineCap = 'round'; ctx.beginPath();
        [[0, -26, 0, -44], [0, -30, -12, -42], [0, -32, 12, -45], [0, -24, -9, -30], [0, -22, 10, -29]].forEach((b) => { ctx.moveTo(x + b[0] * sc, y + b[1] * sc); ctx.lineTo(x + b[2] * sc, y + b[3] * sc); });
        ctx.stroke();
        ctx.fillStyle = css(shade([250, 252, 255], 0.05));
        [[0, -45, 4.5], [-12, -43, 4], [12, -46, 4], [-9, -31, 3], [10, -30, 3]].forEach((b) => { ctx.beginPath(); ctx.arc(x + b[0] * sc, y + b[1] * sc, b[2] * sc, 0, TAU); ctx.fill(); });
      }
    });

    // 家（暗くなると、窓に あかりがつく）
    const lampOn = dark > 0.45;
    [[78, [250, 240, 220], [196, 84, 70]], [232, [240, 228, 236], [120, 96, 150]], [416, [226, 238, 246], [80, 120, 170]]].forEach((hs) => {
      const x = hs[0], y = nearY(x) + 5, hw = 31, hh = 38;
      ctx.fillStyle = css(shade(hs[1], 0.08)); ctx.fillRect(x - hw, y - hh, hw * 2, hh);
      ctx.fillStyle = css(shade(hs[2], 0.08)); ctx.beginPath(); ctx.moveTo(x - hw - 8, y - hh); ctx.lineTo(x, y - hh - 27); ctx.lineTo(x + hw + 8, y - hh); ctx.closePath(); ctx.fill();
      if (c.season === 'winter') { // 屋根の雪
        ctx.fillStyle = css(shade([250, 252, 255], 0.05)); ctx.beginPath();
        ctx.moveTo(x - hw - 8, y - hh); ctx.lineTo(x, y - hh - 27); ctx.lineTo(x + hw + 8, y - hh); ctx.lineTo(x + hw - 2, y - hh - 1); ctx.lineTo(x, y - hh - 18); ctx.lineTo(x - hw + 2, y - hh - 1); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = css(shade([124, 88, 60], 0.08)); ctx.fillRect(x - 5, y - 20, 10, 20); // とびら
      [-19, 19].forEach((dx) => {
        if (lampOn) {
          const lg = ctx.createRadialGradient(x + dx, y - 22, 2, x + dx, y - 22, 20);
          lg.addColorStop(0, 'rgba(255,214,110,0.45)'); lg.addColorStop(1, 'rgba(255,214,110,0)');
          ctx.fillStyle = lg; ctx.fillRect(x + dx - 20, y - 42, 40, 40);
        }
        ctx.fillStyle = lampOn ? 'rgb(255,220,120)' : css(shade([150, 190, 215], 0.08));
        ctx.fillRect(x + dx - 6, y - 28, 12, 12);
      });
    });

    // 景色に かさねる絵（窓の外を通るペット。room.js が WINDOW_VIEW.layer に入れる）。家と木の手前、花びら・雨・雪の向こうに描く
    const layer = window.WINDOW_VIEW && window.WINDOW_VIEW.layer;
    if (layer) layer(ctx, W, H, dark);

    // 春の晴れた日は、桜の花びらが まう
    if (c.season === 'spring' && w.kind !== 'rain' && w.kind !== 'snow') {
      ctx.fillStyle = css(mix([255, 205, 218], NIGHT_LAND, dark * 0.5), 0.9);
      for (let i = 0; i < 16; i++) {
        const x = (rnd(i, 21) * W + t * (14 + rnd(i, 22) * 10)) % W, y = (rnd(i, 23) * H + t * (18 + rnd(i, 24) * 14)) % H;
        ctx.beginPath(); ctx.ellipse(x, y, 3.2, 2, t * 0.9 + i, 0, TAU); ctx.fill();
      }
    }
    // 雨
    if (w.kind === 'rain') {
      ctx.strokeStyle = 'rgba(214,228,242,' + (0.55 - dark * 0.2).toFixed(3) + ')'; ctx.lineWidth = 1.4; ctx.lineCap = 'butt'; ctx.beginPath();
      for (let i = 0; i < 90; i++) {
        const y = (rnd(i, 31) * (H + 30) + t * (420 + rnd(i, 32) * 220)) % (H + 30) - 20, x = rnd(i, 33) * (W + 70) - y * 0.18;
        ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 16);
      }
      ctx.stroke();
    }
    // 雪
    if (w.kind === 'snow') {
      ctx.fillStyle = css(mix([255, 255, 255], NIGHT_LAND, dark * 0.25), 0.92);
      for (let i = 0; i < 70; i++) {
        const y = (rnd(i, 41) * (H + 10) + t * (24 + rnd(i, 42) * 22)) % (H + 10) - 5, x = rnd(i, 43) * W + Math.sin(t * 0.7 + i) * 9;
        ctx.beginPath(); ctx.arc(x, y, 1.3 + rnd(i, 44) * 2, 0, TAU); ctx.fill();
      }
    }

    // 部屋の方で使う知らせ（ドアの外と背景の色、メモに書く言葉）
    const m = mix(s.top, s.bot, 0.3); // 空の上の方の色に寄せる（まん中の色だと、夕方に にごった色になった）
    const part = c.hour >= c.sr - 0.5 && c.hour < c.sr + 2.5 ? 'morning' : c.hour >= c.ss - 1.2 && c.hour < c.ss + 0.6 ? 'evening' : dark > 0.6 ? 'night' : 'day';
    lastInfo = {
      skyHex: (Math.round(m[0]) << 16) | (Math.round(m[1]) << 8) | Math.round(m[2]),
      sky: w.kind === 'clear' && w.cloud >= 0.45 ? 'cloud' : w.kind, // メモでは、雲が多い晴れも「くもり」と書く
      part, season: c.season, dark,
    };
    return lastInfo;
  }

  window.WINDOW_VIEW = {
    // 景色に かさねる絵を描く関数（ctx, 幅, 高さ, 暗さ）。入っている間は、動きが なめらかに見えるよう 毎コマ描き直す
    layer: null,
    // 絵を用意して、窓にはる絵（THREE のテクスチャ）を返す。?window=old のときは null
    init() {
      if (OFF || typeof THREE === 'undefined') return null;
      canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
      ctx = canvas.getContext('2d');
      if (!ctx) return null;
      texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter; texture.generateMipmaps = false; // 2のべき乗でない大きさなので、縮小用の絵は作らない
      draw(clock());
      loadWeather();
      setInterval(() => { if (!document.hidden) loadWeather(); }, KEEP_MS);
      return texture;
    },
    // 絵を描き直す（雨と雪は 1秒に約11回、ほかは 1秒に4回まで。かさねる絵があるときは 毎コマ）。部屋の方で使う知らせを返す
    update() {
      if (!ctx) return null;
      const now = performance.now();
      if (now - lastDraw < (this.layer ? 16 : detail > 1 ? 32 : weather.kind === 'rain' || weather.kind === 'snow' ? 90 : 250)) return lastInfo;
      lastDraw = now;
      draw(clock());
      texture.needsUpdate = true;
      return lastInfo;
    },
    // 絵の細かさを変える（大きく見せる間だけ細かくする。その間は、雲などの動きも なめらかにする）
    setDetail(k) {
      if (!ctx || k === detail) return;
      detail = k;
      canvas.width = Math.round(W * k); canvas.height = Math.round(H * k);
      lastDraw = -1e9;
      this.update();
    },
    info() { return lastInfo; },
    // ペットが窓の外を見たときに、頭の上に出す絵文字
    emoji() {
      if (!lastInfo) return '🪟';
      if (lastInfo.sky === 'rain') return '☔';
      if (lastInfo.sky === 'snow') return '⛄';
      if (lastInfo.sky === 'cloud') return '☁️';
      return lastInfo.part === 'night' ? '🌙' : lastInfo.part === 'evening' ? '🌇' : '☀️';
    },
    // 確かめ用: 時刻・季節・天気を決めて1回描く（{ hour, season, weather }）。絵（canvas）を返す
    preview(o) {
      if (!ctx) return null;
      const keep = weather;
      if (o && o.weather) weather = PRESET[o.weather];
      draw(clock(o));
      weather = keep; lastDraw = performance.now(); texture.needsUpdate = true;
      return canvas;
    },
    weatherFrom() { return weatherFrom; },
  };
})();

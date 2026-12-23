// sound.js — 効果音
// 音のファイルは使わず、ブラウザの中で音を合成する（Web Audio）。
// ブラウザの決まりで、画面を1回さわるまでは音を出せない。さわった時点から鳴るようになる。
// 音を止めたいときは、部屋の右上のスピーカーのボタンを押す（設定はこの端末に残る）。
//
// 鳴らす場所:
//   step                 … room.js animate（歩いているとき、脚の振りが切り返すたび）
//   sit / lie / sleep    … room.js animate（しぐさが切り替わった瞬間）
//   doorOpen / doorClose … room.js animateDoor
//   splash / shower / bubble … room.js petEnterBath, startBubbles
//   pop / munch          … room.js showSnack3D
//   mail                 … mail.js（メールが届いたとき）

const SFX = (() => {
  let ctx = null;      // 音を出す本体。最初にさわられたときに作る
  let master = null;   // 全体の音量
  let enabled = true;
  try { enabled = localStorage.getItem('postpet_sound') !== 'off'; } catch (e) { /* ignore */ }
  let stepAlt = false; // 足音を1歩ごとに少し違う高さにする
  const noiseCache = new WeakMap();

  // 1秒ぶんの「ざー」という音のもと
  function getNoise(c) {
    let buf = noiseCache.get(c);
    if (!buf) {
      buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      noiseCache.set(c, buf);
    }
    return buf;
  }

  // 音程のある短い音。f0 から f1 へ、高さをなめらかに変える
  function tone(c, out, t, o) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
  }

  // ざらっとした音（「ざー」をフィルターに通して、高さの感じを作る）
  function noise(c, out, t, o) {
    const src = c.createBufferSource();
    src.buffer = getNoise(c);
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.f0, t);
    f.Q.value = o.q || 1;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || 0.004));
    if (o.release) g.gain.setValueAtTime(o.vol, t + o.dur - o.release); // 長い音は、終わりだけゆっくり消す
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.02);
  }

  // それぞれの音の作り方。(c, out, t) = 音を出す本体・つなぎ先・鳴らしはじめる時刻
  const defs = {
    // 歩く「ぱた」
    step(c, out, t, alt) {
      noise(c, out, t, { filter: 'bandpass', f0: alt ? 1250 : 1000, q: 1.4, dur: 0.05, vol: 0.16 });
      tone(c, out, t, { f0: alt ? 250 : 210, f1: alt ? 170 : 150, dur: 0.06, vol: 0.10 });
    },
    // 座る「ぽすん」
    sit(c, out, t) {
      tone(c, out, t, { f0: 230, f1: 85, dur: 0.2, vol: 0.32 });
      noise(c, out, t, { filter: 'lowpass', f0: 500, dur: 0.12, vol: 0.12 });
    },
    // 横になる「ころん」
    lie(c, out, t) {
      tone(c, out, t, { type: 'triangle', f0: 392, f1: 370, dur: 0.09, vol: 0.16 });
      tone(c, out, t + 0.1, { type: 'triangle', f0: 294, f1: 262, dur: 0.16, vol: 0.16 });
      tone(c, out, t + 0.1, { f0: 160, f1: 80, dur: 0.14, vol: 0.18 });
    },
    // 眠る「ふわぁ」
    sleep(c, out, t) {
      tone(c, out, t, { f0: 494, f1: 330, dur: 0.6, vol: 0.12, attack: 0.08 });
      tone(c, out, t, { type: 'triangle', f0: 247, f1: 165, dur: 0.6, vol: 0.05, attack: 0.08 });
    },
    // メールが届いた「ピロン」
    mail(c, out, t) {
      tone(c, out, t, { f0: 880, dur: 0.14, vol: 0.26 });
      tone(c, out, t, { type: 'triangle', f0: 1760, dur: 0.1, vol: 0.05 });
      tone(c, out, t + 0.12, { f0: 1318.5, dur: 0.42, vol: 0.26 });
      tone(c, out, t + 0.12, { type: 'triangle', f0: 2637, dur: 0.3, vol: 0.05 });
    },
    // ドアが開く「カチャ」
    doorOpen(c, out, t) {
      noise(c, out, t, { filter: 'highpass', f0: 2500, dur: 0.03, vol: 0.22 });
      tone(c, out, t + 0.05, { type: 'triangle', f0: 300, f1: 430, dur: 0.22, vol: 0.05, attack: 0.05 });
    },
    // ドアが閉まる「パタン」
    doorClose(c, out, t) {
      tone(c, out, t, { f0: 150, f1: 55, dur: 0.16, vol: 0.42 });
      noise(c, out, t, { filter: 'lowpass', f0: 900, dur: 0.06, vol: 0.2 });
      noise(c, out, t + 0.03, { filter: 'highpass', f0: 3000, dur: 0.02, vol: 0.12 });
    },
    // おふろに入る「ちゃぽん」
    splash(c, out, t) {
      tone(c, out, t, { f0: 320, f1: 1150, dur: 0.09, vol: 0.28 });
      tone(c, out, t + 0.11, { f0: 520, f1: 1500, dur: 0.07, vol: 0.2 });
      noise(c, out, t, { filter: 'bandpass', f0: 1800, q: 0.8, dur: 0.16, vol: 0.1 });
    },
    // あわ「ぽこ」
    bubble(c, out, t) {
      const f = 420 + Math.random() * 380;
      tone(c, out, t, { f0: f, f1: f * 2.3, dur: 0.07, vol: 0.14 });
    },
    // シャワー「さーっ」（3秒）
    shower(c, out, t) {
      noise(c, out, t, { filter: 'highpass', f0: 3500, dur: 3.0, vol: 0.035, attack: 0.3, release: 0.5 });
    },
    // おやつが出る「ぽん」
    pop(c, out, t) {
      tone(c, out, t, { f0: 420, f1: 880, dur: 0.08, vol: 0.26 });
    },
    // おやつを食べる「もぐもぐ」
    munch(c, out, t) {
      for (let i = 0; i < 3; i++) {
        noise(c, out, t + i * 0.17, { filter: 'lowpass', f0: 700, dur: 0.08, vol: 0.2 });
        tone(c, out, t + i * 0.17, { f0: 170, f1: 120, dur: 0.07, vol: 0.14 });
      }
    },
  };

  // 画面をさわったときに、音を出せる状態にする
  function unlock() {
    if (!enabled) return;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => { /* ignore */ });
  }
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach((type) => {
    window.addEventListener(type, unlock, { passive: true });
  });

  function play(name) {
    // 音を出せないとき（まださわっていない・音を消している・別のタブにいる）は、何もしない
    if (!enabled || !ctx || ctx.state !== 'running' || document.hidden) return;
    const fn = defs[name];
    if (!fn) return;
    try {
      if (name === 'step') {
        stepAlt = !stepAlt;
        fn(ctx, master, ctx.currentTime, stepAlt);
      } else {
        fn(ctx, master, ctx.currentTime);
      }
    } catch (e) { /* 音が出せなくても、ほかの動きは止めない */ }
  }

  function setEnabled(on) {
    enabled = !!on;
    try { localStorage.setItem('postpet_sound', enabled ? 'on' : 'off'); } catch (e) { /* ignore */ }
    if (enabled) {
      unlock();
      // 音が出るようになったことが分かるように、1回「ぽん」と鳴らす
      if (ctx) ctx.resume().then(() => play('pop')).catch(() => { /* ignore */ });
    } else if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => { /* ignore */ }); // 鳴っている途中の音（シャワーなど）も止める
    }
  }

  return { play, setEnabled, isEnabled: () => enabled, defs };
})();

// スピーカーのボタン（index.html の #soundBtn）
function renderSoundButton() {
  const btn = document.getElementById('soundBtn');
  if (!btn) return;
  const on = SFX.isEnabled();
  btn.textContent = on ? '🔊' : '🔇';
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.setAttribute('aria-label', on ? 'おとを けす' : 'おとを だす');
  btn.title = on ? 'おとを けす' : 'おとを だす';
}
function toggleSound() {
  SFX.setEnabled(!SFX.isEnabled());
  renderSoundButton();
}
window.addEventListener('DOMContentLoaded', renderSoundButton);

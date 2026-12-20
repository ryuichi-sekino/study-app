// =========================================================
// 効果音・振動・正解／不正解の演出
//  - 音は Web Audio で合成（音声ファイル不要・読み込み待ちなし）
//  - 効果音のON/OFFは端末に保存（出題設定のスイッチで切り替え）
// =========================================================
const SOUND_KEY = "fx:sound";

export function soundEnabled() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
export function setSoundEnabled(on) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    /* 何もしない */
  }
}

let ctx = null;
function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}
// iPhoneは「最初のタップ」の中で音の準備をしないと鳴らないため、最初の操作で起こしておく
window.addEventListener("pointerdown", () => { if (soundEnabled()) audio(); }, { once: true, capture: true });

// 1音を鳴らす（なめらかに立ち上がって消える）
function tone(freq, start, dur, { type = "sine", vol = 0.18, to = null } = {}) {
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + start;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// 正解：「ピロン」（上がる2音）
export function playCorrect() {
  if (!soundEnabled()) return;
  tone(1046.5, 0, 0.16, { vol: 0.16 });        // ド
  tone(1568.0, 0.085, 0.32, { vol: 0.16 });    // ソ
  tone(3136.0, 0.085, 0.22, { vol: 0.03 });    // きらっとした倍音
}
// 不正解：やさしい「ブッ」
export function playWrong() {
  if (!soundEnabled()) return;
  tone(220, 0, 0.22, { type: "triangle", vol: 0.16, to: 165 });
}
// カードをめくる：ごく小さな「ポッ」
export function playFlip() {
  if (!soundEnabled()) return;
  tone(660, 0, 0.07, { vol: 0.05, to: 880 });
}

// 振動（Androidのみ。iPhoneのブラウザは非対応のため何もしない）
export function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* 何もしない */
  }
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// 画面中央に「正解！」「不正解」を一瞬表示
export function showBadge(ok) {
  const el = document.createElement("div");
  el.className = `fx-badge ${ok ? "ok" : "ng"}`;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = ok
    ? '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle></svg><span>正解</span>'
    : '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg><span>不正解</span>';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// 正解・不正解のまとめ（音＋振動＋表示）
export function feedback(ok, { badge = true } = {}) {
  if (ok) {
    playCorrect();
    vibrate(12);
  } else {
    playWrong();
    vibrate([30, 40, 30]);
  }
  if (badge) showBadge(ok);
}

// 要素を差し替えるときのアニメーション（左へ抜けて右から入る）
export async function swapOut(el, dir = -1) {
  if (reduced() || !el.animate) return;
  await el.animate(
    [{ transform: "none", opacity: 1 }, { transform: `translateX(${dir * 28}px)`, opacity: 0 }],
    { duration: 140, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" }
  ).finished.catch(() => {});
}
export function swapIn(el, dir = -1) {
  if (reduced() || !el.animate) return;
  el.getAnimations().forEach((a) => a.cancel());
  el.animate(
    [{ transform: `translateX(${-dir * 28}px)`, opacity: 0 }, { transform: "none", opacity: 1 }],
    { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" }
  );
}

// カードをめくる動き（途中で中身を切り替える）
export async function flipCard(el, change) {
  if (reduced() || !el.animate) {
    change();
    return;
  }
  await el.animate([{ transform: "perspective(900px) rotateY(0)" }, { transform: "perspective(900px) rotateY(90deg)" }],
    { duration: 110, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" }).finished.catch(() => {});
  change();
  el.getAnimations().forEach((a) => a.cancel());
  el.animate([{ transform: "perspective(900px) rotateY(-90deg)" }, { transform: "perspective(900px) rotateY(0)" }],
    { duration: 170, easing: "cubic-bezier(.2,.8,.2,1)" });
}

// ---------- 保存待ちの管理（画面はすぐ進め、保存は裏で行う） ----------
const pending = new Set();
export function track(promise, onError) {
  const p = Promise.resolve(promise).catch((err) => {
    console.error(err);
    onError?.(err);
  }).finally(() => pending.delete(p));
  pending.add(p);
  return p;
}
// 結果画面へ移る前に、残りの保存を待つ（最大4秒）
export function flush(timeout = 4000) {
  return Promise.race([
    Promise.allSettled([...pending]),
    new Promise((r) => setTimeout(r, timeout))
  ]);
}

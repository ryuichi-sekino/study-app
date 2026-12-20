import { requireLogin } from "./guard.js";
import { loadSession, saveSession, saveResult, setBookmark, keyOf, isUnfinished } from "./store.js";
import { feedback, playFlip, flipCard, swapOut, swapIn, track, flush } from "./fx.js";

const $ = (id) => document.getElementById(id);
const bar = $("bar"), counter = $("counter"), catName = $("catName");
const front = $("front"), back = $("back"), divider = $("divider"), hint = $("hint");
const cardBtn = $("cardBtn"), markBtn = $("markBtn"), okBtn = $("okBtn"), ngBtn = $("ngBtn");

// ---------- 状態（先に定義） ----------
let user = null;
let session = null;
let shown = null;     // 表示中のカード
let flipped = false;
let busy = false;

// 文字数に応じたサイズ（長文ほど小さく・左寄せに）
const lengthOf = (t) => [...String(t ?? "")].length;
function frontSize(t) {
  const n = lengthOf(t);
  return n <= 12 ? "" : n <= 30 ? "len-m" : n <= 80 ? "len-l" : "len-xl";
}
function backSize(t) {
  const n = lengthOf(t);
  return n <= 40 ? "" : n <= 150 ? "len-l" : "len-xl";
}

main().catch((err) => {
  console.error(err);
  front.textContent = "エラー：" + err.message;
});

async function main() {
  user = await requireLogin();
  session = loadSession(user.uid);

  if (!session || session.mode !== "card") {
    location.replace("home.html");
    return;
  }
  if (!isUnfinished(session)) {
    location.replace("result.html");
    return;
  }

  cardBtn.addEventListener("click", flip);
  markBtn.addEventListener("click", toggleMark);
  okBtn.addEventListener("click", () => answer(true));
  ngBtn.addEventListener("click", () => answer(false));
  render();
}

// ---------- 表示 ----------
function render() {
  shown = session.items[session.index];
  const total = session.items.length;
  flipped = false;

  const [f, b] = session.direction === "back" ? [shown.meaning, shown.word] : [shown.word, shown.meaning];
  front.textContent = f;
  back.textContent = b;
  front.className = `front ${frontSize(f)}`;
  back.className = `back ${backSize(b)} hidden`;
  divider.classList.add("hidden");
  hint.textContent = "タップで答えを表示";

  catName.textContent = shown.catName;
  counter.textContent = `${session.index + 1} / ${total}`;
  bar.style.width = `${(session.index / total) * 100}%`;
  renderMark();
}

function flip() {
  if (busy) return;
  flipped = !flipped;
  playFlip();
  flipCard(cardBtn, () => {
    back.classList.toggle("hidden", !flipped);
    divider.classList.toggle("hidden", !flipped);
    hint.textContent = flipped ? "タップで答えを隠す" : "タップで答えを表示";
  });
}

// ---------- 栞 ----------
function renderMark() {
  const on = !!shown.bookmarked;
  markBtn.classList.toggle("on", on);
  markBtn.setAttribute("aria-pressed", String(on));
  markBtn.setAttribute("aria-label", on ? "栞を外す" : "栞をつける");
}

async function toggleMark() {
  const it = shown;
  it.bookmarked = !it.bookmarked;
  renderMark();
  saveSession(user.uid, session);
  try {
    await setBookmark(user.uid, it.catId, it.id, it.bookmarked);
  } catch (err) {
    console.error(err);
    alert("栞の保存に失敗しました：" + err.message);
  }
}

// ---------- 回答 ----------
// 画面はすぐ次へ進め、記録の保存は裏で行う（保存待ちによるカクつきをなくす）
async function answer(ok) {
  if (busy) return;
  busy = true;
  okBtn.disabled = ngBtn.disabled = true;

  const it = shown;
  feedback(ok, { badge: false });
  (ok ? okBtn : ngBtn).classList.add(ok ? "fx-pop" : "fx-shake");
  track(saveResult(user.uid, it.catId, it.id, ok), (err) => alert("記録の保存に失敗しました：" + err.message));

  it.lastResult = ok ? "ok" : "ng";
  session.results.push({ key: keyOf(it.catId, it.id), ok, label: it.word, answer: it.meaning });
  session.index++;
  saveSession(user.uid, session);

  if (session.index >= session.items.length) {
    bar.style.width = "100%";
    await flush();
    location.href = "result.html";
    return;
  }
  await swapOut(cardBtn);
  render();
  swapIn(cardBtn);
  okBtn.classList.remove("fx-pop");
  ngBtn.classList.remove("fx-shake");
  okBtn.disabled = ngBtn.disabled = false;
  busy = false;
}

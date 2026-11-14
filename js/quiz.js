import { requireLogin } from "./guard.js";
import { loadSession, saveSession, saveResult, setBookmark, keyOf, shuffle, isUnfinished } from "./store.js";

const $ = (id) => document.getElementById(id);
const bar = $("bar"), counter = $("counter"), catName = $("catName");
const qNo = $("qNo"), questionEl = $("question"), choicesEl = $("choices");
const explainBox = $("explainBox"), explainText = $("explainText");
const nextBtn = $("nextBtn"), markBtn = $("markBtn");

const ICON_OK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';
const ICON_NG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';

// ---------- 状態（先に定義） ----------
let user = null;
let session = null;
let shown = null;      // 表示中の問題
let answered = false;  // 回答済みか

// 問題文の長さに応じたサイズ
function questionSize(t) {
  const n = [...String(t ?? "")].length;
  return n <= 60 ? "" : n <= 150 ? "len-l" : "len-xl";
}

main().catch((err) => {
  console.error(err);
  questionEl.textContent = "エラー：" + err.message;
});

async function main() {
  user = await requireLogin();
  session = loadSession(user.uid);

  if (!session || session.mode !== "quiz") {
    location.replace("home.html");
    return;
  }
  if (!isUnfinished(session)) {
    location.replace("result.html");
    return;
  }

  markBtn.addEventListener("click", toggleMark);
  nextBtn.addEventListener("click", next);
  render();
}

// 選択肢：正解＋Excelの誤答。足りなければ同じカテゴリの他の正解から補う
function buildChoices(it) {
  const set = new Set([it.answer]);
  for (const w of it.wrong || []) {
    if (set.size >= 4) break;
    set.add(w);
  }
  if (set.size < 4) {
    const pool = shuffle([...(session.pools?.[it.catId] || [])]);
    for (const p of pool) {
      if (set.size >= 4) break;
      set.add(p);
    }
  }
  return shuffle([...set]);
}

// ---------- 表示 ----------
function render() {
  shown = session.items[session.index];
  answered = false;
  const total = session.items.length;

  catName.textContent = shown.catName;
  counter.textContent = `${session.index + 1} / ${total}`;
  bar.style.width = `${(session.index / total) * 100}%`;
  qNo.textContent = `QUESTION ${session.index + 1}`;
  questionEl.textContent = shown.question;
  questionEl.className = `question ${questionSize(shown.question)}`;
  explainBox.classList.add("hidden");
  nextBtn.classList.add("hidden");
  renderMark();

  choicesEl.innerHTML = "";
  buildChoices(shown).forEach((text, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "choice";
    btn.dataset.value = text;

    const letter = document.createElement("span");
    letter.className = "letter";
    letter.textContent = "ABCD"[i];
    const body = document.createElement("span");
    body.className = "text";
    body.textContent = text;
    const tag = document.createElement("span");
    tag.className = "tag";

    btn.append(letter, body, tag);
    btn.addEventListener("click", () => choose(btn));
    choicesEl.appendChild(btn);
  });
}

// ---------- 回答 ----------
async function choose(chosenBtn) {
  if (answered) return;
  answered = true;

  const it = shown;
  const ok = chosenBtn.dataset.value === it.answer;

  choicesEl.querySelectorAll(".choice").forEach((btn) => {
    btn.disabled = true;
    if (btn.dataset.value === it.answer) {
      btn.classList.add("correct");
      btn.querySelector(".letter").innerHTML = ICON_OK;
      btn.querySelector(".tag").textContent = "正解";
    } else if (btn === chosenBtn) {
      btn.classList.add("wrong");
      btn.querySelector(".letter").innerHTML = ICON_NG;
      btn.querySelector(".tag").textContent = "あなたの回答";
    }
  });

  if (it.explanation) {
    explainText.textContent = it.explanation;
    explainBox.classList.remove("hidden");
  }

  it.lastResult = ok ? "ok" : "ng";
  session.results.push({ key: keyOf(it.catId, it.id), ok, label: it.question, answer: it.answer });
  session.index++;
  saveSession(user.uid, session);

  nextBtn.textContent = session.index >= session.items.length ? "結果を見る" : "次の問題へ";
  nextBtn.classList.remove("hidden");

  try {
    await saveResult(user.uid, it.catId, it.id, ok);
  } catch (err) {
    console.error(err);
    alert("記録の保存に失敗しました：" + err.message);
  }
}

function next() {
  if (session.index >= session.items.length) {
    location.href = "result.html";
    return;
  }
  render();
  window.scrollTo(0, 0);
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

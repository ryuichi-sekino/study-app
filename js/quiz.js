import { requireLogin } from "./guard.js";
import { loadSession, saveSession, saveResult, setBookmark, keyOf, shuffle, isUnfinished } from "./store.js";
import { feedback, swapOut, swapIn, track, flush } from "./fx.js";

const $ = (id) => document.getElementById(id);
const bar = $("bar"), counter = $("counter"), catName = $("catName");
const qNo = $("qNo"), questionEl = $("question"), choicesEl = $("choices");
const explainBox = $("explainBox"), explainText = $("explainText");
const nextBtn = $("nextBtn"), markBtn = $("markBtn");
const submitBtn = $("submitBtn"), multiHint = $("multiHint");
const LETTERS = "ABCDEFGH";

const ICON_OK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';
const ICON_NG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';

// ---------- 状態（先に定義） ----------
let user = null;
let session = null;
let shown = null;      // 表示中の問題
let answered = false;  // 回答済みか
let answers = [];      // 表示中の問題の正解（複数のこともある）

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
  submitBtn.addEventListener("click", submitMulti);
  render();
}

// 正解の一覧（以前の形式 answer だけの問題にも対応）
const answersOf = (it) => (it.answers?.length ? it.answers : [it.answer]);

// 選択肢
//  入力した選択肢だけを出す（数もそのまま）
//  ※ 古いデータで "my_" 以外の問題集が残っていた場合だけ、4つに足りなければ他の正解から補う
function buildChoices(it) {
  const set = new Set([...answersOf(it), ...(it.wrong || [])]);
  const mine = String(it.catId).startsWith("my_");
  if (!mine && set.size < 4) {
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

  answers = answersOf(shown);
  const multi = answers.length > 1;
  multiHint.textContent = multi ? `正解を${answers.length}つ選んでください` : "";
  multiHint.classList.toggle("hidden", !multi);
  submitBtn.classList.toggle("hidden", !multi);
  submitBtn.disabled = true;
  submitBtn.textContent = `${answers.length}つ選んでください`;
  choicesEl.setAttribute("aria-label", multi ? `選択肢（${answers.length}つ選択）` : "選択肢");

  choicesEl.innerHTML = "";
  buildChoices(shown).forEach((text, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "choice";
    btn.dataset.value = text;

    const letter = document.createElement("span");
    letter.className = "letter";
    letter.textContent = LETTERS[i] ?? String(i + 1);
    const body = document.createElement("span");
    body.className = "text";
    body.textContent = text;
    const tag = document.createElement("span");
    tag.className = "tag";

    btn.append(letter, body, tag);
    if (multi) {
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => toggleChoice(btn));
    } else {
      btn.addEventListener("click", () => finish([btn]));
    }
    choicesEl.appendChild(btn);
  });
}

// ---------- 回答 ----------
// 複数正解：選んだり外したりする
function toggleChoice(btn) {
  if (answered) return;
  const on = !btn.classList.contains("selected");
  btn.classList.toggle("selected", on);
  btn.setAttribute("aria-pressed", String(on));
  const n = choicesEl.querySelectorAll(".choice.selected").length;
  submitBtn.disabled = n !== answers.length;
  submitBtn.textContent = n === answers.length ? "回答する" : `あと${Math.max(0, answers.length - n)}つ選んでください`;
  if (n > answers.length) submitBtn.textContent = `${n - answers.length}つ多く選んでいます`;
}

function submitMulti() {
  const picked = [...choicesEl.querySelectorAll(".choice.selected")];
  if (picked.length !== answers.length) return;
  finish(picked);
}

// 答え合わせ（選んだ選択肢と正解が完全に一致したら正解）
async function finish(pickedBtns) {
  if (answered) return;
  answered = true;
  submitBtn.classList.add("hidden");

  const it = shown;
  const correctSet = new Set(answers);
  const picked = new Set(pickedBtns.map((b) => b.dataset.value));
  const ok = picked.size === correctSet.size && [...picked].every((v) => correctSet.has(v));
  feedback(ok);

  choicesEl.querySelectorAll(".choice").forEach((btn) => {
    btn.disabled = true;
    btn.classList.remove("selected");
    btn.removeAttribute("aria-pressed");
    const v = btn.dataset.value;
    if (correctSet.has(v)) {
      btn.classList.add("correct");
      btn.querySelector(".letter").innerHTML = ICON_OK;
      if (picked.has(v)) {
        btn.querySelector(".tag").textContent = "正解";
      } else {
        btn.classList.add("missed");
        btn.querySelector(".tag").textContent = "正解（未選択）";
      }
    } else if (picked.has(v)) {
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
  session.results.push({ key: keyOf(it.catId, it.id), ok, label: it.question, answer: answers.join(" / ") });
  session.index++;
  saveSession(user.uid, session);

  nextBtn.textContent = session.index >= session.items.length ? "結果を見る" : "次の問題へ";
  nextBtn.classList.remove("hidden");

  // 保存は裏で行う（画面の操作は止めない）
  track(saveResult(user.uid, it.catId, it.id, ok), (err) => alert("記録の保存に失敗しました：" + err.message));
}

let moving = false;
async function next() {
  if (moving) return;
  moving = true;
  if (session.index >= session.items.length) {
    nextBtn.disabled = true;
    bar.style.width = "100%";
    await flush();
    location.href = "result.html";
    return;
  }
  const stage = document.querySelector(".quiz-stage");
  if (stage) await swapOut(stage);
  render();
  window.scrollTo({ top: 0 });
  if (stage) swapIn(stage);
  moving = false;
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
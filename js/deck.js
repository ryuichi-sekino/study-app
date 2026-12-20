import { requireLogin } from "./guard.js";
import { getProgressMap, keyOf } from "./store.js";
import {
  getDeck, listItems, renameDeck, deleteDeck,
  addItem, updateItem, deleteItems, normalizeItem, validateItem, clean,
  answersOf, MAX_CHOICES, MIN_CHOICES
} from "./mystore.js";
import {
  openSheet, closeSheet, setupSheet, confirmSheet, attachSwipe, closeSwipe, setupMenu, toast
} from "./ui.js";
import { ownerOf, withOwner, listUsers } from "./admin.js";
import * as XLSX from "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";

const $ = (id) => document.getElementById(id);
const itemList = $("itemList");
const message = $("message");
const itemSheet = $("itemSheet");
const renameSheet = $("renameSheet");

const ICON_TRASH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"></path></svg>';
const ICON_CHEVRON = '<svg class="chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';
const ICON_X = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
const ICON_CHECK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';

// ---------- 状態（先に定義） ----------
const deckId = new URLSearchParams(location.search).get("id") || "";
let user = null;
let owner = null;         // 持ち主（管理者は他の人の問題も見られる）
let readOnly = false;     // 他の人の問題は閲覧のみ
let deck = null;
let items = [];
let progress = new Map();
let selectMode = false;
let selected = new Set();
let editingItem = null;   // 編集中の問題（追加のときは null）
let dirty = false;        // シートで入力したか
let busy = false;

const unit = () => (deck?.type === "card" ? "語" : "問");
const keyText = (it) => (deck.type === "card" ? it.word : it.question);

main().catch(showError);

function showError(err) {
  console.error(err);
  message.textContent = "エラー：" + err.message;
}

async function main() {
  if (!deckId.startsWith("my_")) {
    location.replace("home.html");
    return;
  }

  // ボタン
  $("newBtn").addEventListener("click", () => openItemSheet(null));
  setupMenu($("moreBtn"), $("menu"));
  $("mRename").addEventListener("click", openRename);
  $("mSelect").addEventListener("click", () => setSelectMode(true));
  $("mExport").addEventListener("click", exportExcel);
  $("mDelete").addEventListener("click", removeDeck);
  $("selectDoneBtn").addEventListener("click", () => setSelectMode(false));
  $("selectAllBtn").addEventListener("click", toggleSelectAll);
  $("deleteSelectedBtn").addEventListener("click", removeSelected);

  // 問題シート
  $("itemCancel").addEventListener("click", cancelItemSheet);
  $("itemSave").addEventListener("click", saveItem);
  $("itemDelete").addEventListener("click", () => editingItem && removeItems([editingItem.id], true));
  setupSheet(itemSheet, cancelItemSheet);
  itemSheet.addEventListener("input", () => { dirty = true; });
  $("addChoiceBtn").addEventListener("click", () => {
    addChoiceRow("", false);
    dirty = true;
    const inputs = $("choiceList").querySelectorAll("input");
    inputs[inputs.length - 1].focus();
  });

  // 名前変更シート
  $("renameCancel").addEventListener("click", () => closeSheet(renameSheet));
  $("renameSave").addEventListener("click", saveRename);
  $("renameInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) saveRename(); });
  setupSheet(renameSheet);

  user = await requireLogin();
  owner = ownerOf(user);
  readOnly = owner !== user.uid;
  deck = await getDeck(owner, deckId);
  if (!deck) {
    alert("サブカテゴリが見つかりません");
    location.replace("my.html");
    return;
  }
  $("backLink").href = withOwner(`my.html?type=${deck.type}`, user, owner);
  if (readOnly) setupReadOnly();
  $("cardForm").classList.toggle("hidden", deck.type !== "card");
  $("quizForm").classList.toggle("hidden", deck.type !== "quiz");

  await load();
}

// ---------- 読み込み・表示 ----------
async function load() {
  const [list, prog] = await Promise.all([listItems(owner, deckId), getProgressMap(user.uid)]);
  items = list;
  progress = prog;
  deck.count = items.length;
  renderHeader();
  renderList();
}

function renderHeader() {
  $("deckName").textContent = deck.name;
  document.title = `${deck.name} | 学習アプリ`;
  $("deckInfo").textContent = `${deck.type === "card" ? "単語帳" : "4択"} ・ ${items.length}${unit()}`;

  const study = $("studyBtn");
  study.href = withOwner(`setup.html?mode=${deck.type}&cat=${encodeURIComponent(deckId)}`, user, owner);
  study.classList.toggle("hidden", items.length === 0 || selectMode);
}

function progressOf(it) {
  return progress.get(keyOf(deckId, it.id)) || {};
}

function renderList() {
  itemList.innerHTML = "";
  itemList.classList.toggle("select-mode", selectMode);
  $("hint").classList.toggle("hidden", readOnly || items.length === 0 || selectMode);

  if (items.length === 0) {
    const p = document.createElement("p");
    p.className = "empty";
    p.style.whiteSpace = "pre-line";
    p.textContent = `まだ${deck.type === "card" ? "単語" : "問題"}がありません。\n右上の「新規作成」から追加できます。`;
    itemList.appendChild(p);
    return;
  }

  for (const it of items) {
    const p = progressOf(it);
    const rowBtn = document.createElement("button");
    rowBtn.type = "button";
    rowBtn.className = "item-row";
    rowBtn.innerHTML = `<span class="sel-mark" aria-hidden="true">${ICON_CHECK}</span>
      <span class="texts"><span class="q"></span><span class="tags"></span></span>${ICON_CHEVRON}`;
    rowBtn.querySelector(".q").textContent = deck.type === "card" ? `${it.word}　—　${it.meaning}` : it.question;
    const tags = rowBtn.querySelector(".tags");
    if (p.bookmarked) tags.insertAdjacentHTML("beforeend", '<span class="tag-mark">栞</span>');
    if (p.lastResult === "ng") tags.insertAdjacentHTML("beforeend", '<span class="tag-review">復習</span>');
    if (deck.type === "quiz" && answersOf(it).length > 1) {
      tags.insertAdjacentHTML("beforeend", `<span class="tag-multi">正解${answersOf(it).length}つ</span>`);
    }
    if (!tags.children.length) tags.remove();

    if (selectMode) {
      rowBtn.setAttribute("role", "checkbox");
      rowBtn.setAttribute("aria-checked", String(selected.has(it.id)));
      rowBtn.addEventListener("click", () => {
        selected.has(it.id) ? selected.delete(it.id) : selected.add(it.id);
        rowBtn.setAttribute("aria-checked", String(selected.has(it.id)));
        updateSelectUI();
      });
      itemList.appendChild(rowBtn);
      continue;
    }

    rowBtn.addEventListener("click", () => openItemSheet(it));
    if (readOnly) { itemList.appendChild(rowBtn); continue; }
    const wrap = document.createElement("div");
    wrap.className = "swipe";
    wrap.innerHTML = `<div class="swipe-actions"><button type="button" class="red">${ICON_TRASH}削除</button></div>`;
    rowBtn.classList.add("swipe-content");
    wrap.appendChild(rowBtn);
    wrap.querySelector(".red").addEventListener("click", () => removeItems([it.id], false));
    attachSwipe(wrap);
    itemList.appendChild(wrap);
  }
}

// ---------- 選択モード ----------
function setSelectMode(on) {
  closeSwipe();
  if (on && items.length === 0) { toast("選択できる問題がありません"); return; }
  selectMode = on;
  selected = new Set();
  $("normalNav").classList.toggle("hidden", on);
  $("selectNav").classList.toggle("hidden", !on);
  $("moreBtn").classList.toggle("hidden", on);
  $("selectBar").classList.toggle("hidden", !on);
  renderHeader();
  renderList();
  updateSelectUI();
}

function toggleSelectAll() {
  selected = selected.size === items.length ? new Set() : new Set(items.map((it) => it.id));
  renderList();
  updateSelectUI();
}

function updateSelectUI() {
  const n = selected.size;
  $("selectCount").textContent = n ? `${n}件を選択中` : "項目を選択";
  $("selectAllBtn").textContent = n === items.length && n > 0 ? "選択を解除" : "すべて選択";
  const del = $("deleteSelectedBtn");
  del.disabled = n === 0;
  del.textContent = n ? `${n}件を削除` : "削除";
}

function removeSelected() {
  if (selected.size === 0) return;
  removeItems([...selected], false);
}

// ---------- 削除 ----------
async function removeItems(ids, fromSheet) {
  const ok = await confirmSheet({
    title: ids.length === 1 ? "この問題を削除しますか？" : `${ids.length}件を削除しますか？`,
    message: "学習記録と栞も一緒に削除されます。この操作は取り消せません。",
    okLabel: ids.length === 1 ? "削除" : `${ids.length}件を削除`
  });
  if (!ok) { closeSwipe(); return; }
  try {
    await deleteItems(user.uid, deckId, ids);
    if (fromSheet) { dirty = false; closeSheet(itemSheet); }
    if (selectMode) setSelectMode(false);
    toast("削除しました");
    await load();
  } catch (err) {
    showError(err);
  }
}

async function removeDeck() {
  const ok = await confirmSheet({
    title: `「${deck.name}」を削除しますか？`,
    message: `${items.length}${unit()}と、その学習記録・栞もすべて削除されます。この操作は取り消せません。`,
    okLabel: "サブカテゴリを削除"
  });
  if (!ok) return;
  try {
    await deleteDeck(user.uid, deckId);
    location.replace(`my.html?type=${deck.type}`);
  } catch (err) {
    showError(err);
  }
}

// ---------- 名前の変更 ----------
function openRename() {
  $("renameInput").value = deck.name;
  setRenameError("");
  openSheet(renameSheet);
}

function setRenameError(text) {
  $("renameError").textContent = text;
  $("renameError").classList.toggle("hidden", !text);
  $("renameBlock").classList.toggle("invalid", !!text);
}

async function saveRename() {
  const name = clean($("renameInput").value);
  if (!name) { setRenameError("名前を入力してください"); return; }
  try {
    await renameDeck(user.uid, deckId, name);
    deck.name = name;
    renderHeader();
    closeSheet(renameSheet);
    toast("名前を変更しました");
  } catch (err) {
    setRenameError("保存できませんでした：" + err.message);
  }
}

// ---------- 問題の追加・編集 ----------
function fillForm(it) {
  if (deck.type === "card") {
    $("fWord").value = it?.word ?? "";
    $("fMeaning").value = it?.meaning ?? "";
    return;
  }
  $("fQuestion").value = it?.question ?? "";
  $("fExplanation").value = it?.explanation ?? "";
  $("choiceList").innerHTML = "";
  if (it) {
    answersOf(it).forEach((t) => addChoiceRow(t, true));
    (it.wrong ?? []).forEach((t) => addChoiceRow(t, false));
  }
  // 新規は4行（1行目を正解）。少ないときは最低数まで空欄を足す
  const want = it ? MIN_CHOICES : 4;
  while ($("choiceList").children.length < want) {
    addChoiceRow("", !it && $("choiceList").children.length === 0);
  }
  updateChoiceUI();
}

// ---------- 選択肢の行 ----------
function addChoiceRow(text, correct) {
  const list = $("choiceList");
  if (list.children.length >= MAX_CHOICES) return;

  const row = document.createElement("div");
  row.className = "f-line choice-edit";
  row.innerHTML = `
    <button type="button" class="dot dot-toggle" role="switch" aria-checked="false" aria-label="正解にする">${ICON_CHECK}</button>
    <input type="text" autocomplete="off" placeholder="選択肢を入力">
    <span class="f-tag">正解</span>
    <button type="button" class="del-choice" aria-label="この選択肢を削除">${ICON_X}</button>`;
  row.querySelector("input").value = text;
  setCorrect(row, correct);

  row.querySelector(".dot-toggle").addEventListener("click", () => {
    setCorrect(row, row.dataset.correct !== "true");
    dirty = true;
  });
  row.querySelector(".del-choice").addEventListener("click", () => {
    row.remove();
    dirty = true;
    updateChoiceUI();
  });

  list.appendChild(row);
  updateChoiceUI();
}

function setCorrect(row, on) {
  row.dataset.correct = String(on);
  row.classList.toggle("correct", on);
  row.querySelector(".dot-toggle").classList.toggle("ok", on);
  row.querySelector(".dot-toggle").setAttribute("aria-checked", String(on));
}

function updateChoiceUI() {
  const rows = [...$("choiceList").children];
  rows.forEach((r, i) => {
    r.querySelector("input").setAttribute("aria-label", `選択肢${i + 1}`);
    r.querySelector(".del-choice").classList.toggle("hidden", rows.length <= MIN_CHOICES);
  });
  $("addChoiceBtn").classList.toggle("hidden", rows.length >= MAX_CHOICES);
}

function readForm() {
  if (deck.type === "card") {
    return normalizeItem("card", { word: $("fWord").value, meaning: $("fMeaning").value });
  }
  const choices = [...$("choiceList").children].map((r) => ({
    text: r.querySelector("input").value,
    correct: r.dataset.correct === "true"
  }));
  return normalizeItem("quiz", {
    question: $("fQuestion").value,
    choices,
    explanation: $("fExplanation").value
  });
}

function showErrors(errors) {
  itemSheet.querySelectorAll("[data-field]").forEach((el) => {
    el.classList.toggle("invalid", !!errors[el.dataset.field]);
  });
  const first = Object.values(errors)[0] || "";
  const box = $(deck.type === "card" ? "itemErrorCard" : "itemError");
  box.textContent = first;
  box.classList.toggle("hidden", !first);
}

function openItemSheet(it) {
  closeSwipe();
  editingItem = it;
  const word = deck.type === "card" ? "単語" : "問題";
  $("itemSheetTitle").textContent = it ? `${word}を編集` : `${word}を追加`;
  $("itemSave").textContent = it ? "保存" : "追加";
  $("continueRow").classList.toggle("hidden", !!it);
  $("itemDelete").classList.toggle("hidden", !it);
  $("itemDelete").textContent = `この${word}を削除`;

  if (it) {
    const p = progressOf(it);
    const rec = (p.correct || p.wrong)
      ? `正解 ${p.correct || 0}回 ・ 間違い ${p.wrong || 0}回${p.bookmarked ? " ・ 栞あり" : ""}`
      : (p.bookmarked ? "栞あり" : "まだ学習していません");
    $("itemNote").textContent = `${rec}\n編集しても学習記録と栞はそのまま残ります。`;
  } else {
    $("itemNote").textContent = deck.type === "quiz"
      ? `選択肢は${MIN_CHOICES}〜${MAX_CHOICES}個まで。入力した選択肢だけが、順番を入れ替えて出題されます。正解が2つ以上あると「すべて選ぶ」問題になります。`
      : "";
  }
  $("itemNote").style.whiteSpace = "pre-line";
  $("itemNote").classList.toggle("hidden", !$("itemNote").textContent);

  fillForm(it);
  showErrors({});
  dirty = false;
  if (readOnly) applyViewMode();
  openSheet(itemSheet);
}

// ---------- 閲覧のみ（管理者が他の人の問題を見るとき） ----------
function setupReadOnly() {
  ["newBtn", "mRename", "mSelect", "mDelete"].forEach((id) => $(id).classList.add("hidden"));
  $("menu").querySelector(".sep")?.classList.add("hidden");
  const note = $("readonlyNote");
  note.textContent = "このユーザーの問題を閲覧しています（編集はできません）";
  note.classList.remove("hidden");
  listUsers().then((us) => {
    const email = us.find((u) => u.uid === owner)?.email;
    if (email) note.textContent = `${email} の問題を閲覧しています（編集はできません）`;
  }).catch(() => {});
}

function applyViewMode() {
  const word = deck.type === "card" ? "単語" : "問題";
  $("itemSheetTitle").textContent = `${word}を表示`;
  $("itemCancel").textContent = "閉じる";
  ["itemSave", "itemDelete", "continueRow", "addChoiceBtn"].forEach((id) => $(id).classList.add("hidden"));
  itemSheet.querySelectorAll("input, textarea").forEach((el) => { el.readOnly = true; el.placeholder = ""; });
  itemSheet.querySelectorAll(".del-choice").forEach((el) => el.classList.add("hidden"));
  itemSheet.querySelectorAll(".dot-toggle").forEach((el) => { el.disabled = true; });
  $("itemNote").textContent = $("itemNote").textContent.split("\n")[0];
  itemSheet.querySelectorAll("[data-autofocus]").forEach((el) => el.blur());
}

async function cancelItemSheet() {
  if (dirty) {
    const ok = await confirmSheet({ title: "入力した内容を破棄しますか？", okLabel: "破棄" });
    if (!ok) return;
  }
  dirty = false;
  closeSheet(itemSheet);
}

async function saveItem() {
  if (busy) return;
  const data = readForm();
  const errors = validateItem(deck.type, data);
  showErrors(errors);
  if (Object.keys(errors).length) return;

  // 同じ単語・問題文がすでにあるか
  const key = deck.type === "card" ? data.word : data.question;
  const dup = items.find((x) => x.id !== editingItem?.id && keyText(x) === key);
  if (dup) {
    const ok = await confirmSheet({
      title: `同じ${deck.type === "card" ? "単語" : "問題文"}がすでにあります`,
      message: "このまま保存しますか？",
      okLabel: "保存する",
      danger: false
    });
    if (!ok) return;
  }

  busy = true;
  $("itemSave").disabled = true;
  try {
    if (editingItem) {
      await updateItem(user.uid, deckId, editingItem.id, data);
      dirty = false;
      closeSheet(itemSheet);
      toast("保存しました");
    } else {
      await addItem(user.uid, deckId, data);
      dirty = false;
      if ($("fContinue").checked) {
        fillForm(null);
        showErrors({});
        toast("追加しました");
        itemSheet.querySelector(".sheet").scrollTop = 0;
        itemSheet.querySelector(deck.type === "card" ? "#fWord" : "#fQuestion").focus();
      } else {
        closeSheet(itemSheet);
        toast("追加しました");
      }
    }
    await load();
  } catch (err) {
    showErrors({ save: "保存できませんでした：" + err.message });
  } finally {
    busy = false;
    $("itemSave").disabled = false;
  }
}

// ---------- Excelに書き出す（インポートと同じ列） ----------
function exportExcel() {
  if (items.length === 0) { toast("書き出す問題がありません"); return; }
  let rows;
  if (deck.type === "card") {
    rows = [["単語", "意味"], ...items.map((it) => [it.word, it.meaning])];
  } else {
    // 正解・誤答の列数は、一番多い問題に合わせる（1列目は管理者のインポートと同じ「正解」「誤答1」）
    const maxA = Math.max(1, ...items.map((it) => answersOf(it).length));
    const maxW = Math.max(3, ...items.map((it) => (it.wrong ?? []).length));
    const head = ["問題",
      ...Array.from({ length: maxA }, (_, i) => (i === 0 ? "正解" : `正解${i + 1}`)),
      ...Array.from({ length: maxW }, (_, i) => `誤答${i + 1}`), "解説"];
    rows = [head, ...items.map((it) => {
      const a = answersOf(it), w = it.wrong ?? [];
      return [it.question,
        ...Array.from({ length: maxA }, (_, i) => a[i] ?? ""),
        ...Array.from({ length: maxW }, (_, i) => w[i] ?? ""),
        it.explanation ?? ""];
    })];
  }

  const sheetName = deck.name.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet1";
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheetName);
  XLSX.writeFile(wb, `${deck.name.replace(/[\\/?*:"<>|]/g, "_")}.xlsx`);
}
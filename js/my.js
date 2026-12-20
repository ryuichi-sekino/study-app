import { requireLogin } from "./guard.js";
import { listDecks, createDeck, renameDeck, deleteDeck, clean, migrateSharedOnce } from "./mystore.js";
import { openSheet, closeSheet, setupSheet, confirmSheet, attachSwipe, toast, shortDate } from "./ui.js";

const $ = (id) => document.getElementById(id);
const deckList = $("deckList");
const message = $("message");
const sheet = $("deckSheet");

const ICON_EDIT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"></path></svg>';
const ICON_TRASH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"></path></svg>';
const ICON_CHEVRON = '<svg class="chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';
const UNIT = { card: "語", quiz: "問" };

// ---------- 状態（先に定義） ----------
const params = new URLSearchParams(location.search);
let user = null;
let type = params.get("type") === "quiz" ? "quiz" : (localStorage.getItem("myType") === "quiz" ? "quiz" : "card");
let decks = [];
let editing = null;     // 名前変更中の問題集（新規作成のときは null）
let newType = "card";   // 新規作成で選んだ種類
let saving = false;

main().catch(showError);

function showError(err) {
  console.error(err);
  message.textContent = "エラー：" + err.message;
}

async function main() {
  setSeg($("typeSeg"), type);
  $("typeSeg").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      type = btn.dataset.value;
      localStorage.setItem("myType", type);
      setSeg($("typeSeg"), type);
      load().catch(showError);
    });
  });
  $("deckTypeSeg").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => { newType = btn.dataset.value; setSeg($("deckTypeSeg"), newType); });
  });

  $("newBtn").addEventListener("click", () => openDeckSheet(null));
  $("deckCancel").addEventListener("click", () => closeSheet(sheet));
  $("deckSave").addEventListener("click", saveDeck);
  $("deckName").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) saveDeck(); });
  setupSheet(sheet);

  user = await requireLogin();
  const moved = await migrateSharedOnce(user.uid);   // 以前のExcel取り込み分を初回だけ移す
  await load();
  if (moved) toast(`以前の問題（${moved}件）を問題集に移しました`);
}

function setSeg(seg, value) {
  seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.value === value)));
}

// ---------- 一覧 ----------
async function load() {
  message.textContent = "";
  decks = await listDecks(user.uid, type);
  render();
}

function render() {
  deckList.innerHTML = "";
  $("hint").classList.toggle("hidden", decks.length === 0);

  if (decks.length === 0) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = `${type === "card" ? "単語帳" : "4択問題"}の問題集はまだありません。\n右上の「新規作成」から作れます。`;
    p.style.whiteSpace = "pre-line";
    deckList.appendChild(p);
    return;
  }

  for (const d of decks) {
    const row = document.createElement("div");
    row.className = "swipe";
    row.innerHTML = `
      <div class="swipe-actions">
        <button type="button" class="gray">${ICON_EDIT}名前変更</button>
        <button type="button" class="red">${ICON_TRASH}削除</button>
      </div>
      <button type="button" class="swipe-content deck-row">
        <span class="texts"><span class="name"></span><span class="sub"></span></span>${ICON_CHEVRON}
      </button>`;
    row.querySelector(".name").textContent = d.name;
    const date = shortDate(d.updatedAt);
    row.querySelector(".sub").textContent = `${d.count ?? 0}${UNIT[d.type]}` + (date ? ` ・ ${date} 更新` : "");

    row.querySelector(".deck-row").addEventListener("click", () => {
      location.href = `deck.html?id=${encodeURIComponent(d.id)}`;
    });
    row.querySelector(".gray").addEventListener("click", () => openDeckSheet(d));
    row.querySelector(".red").addEventListener("click", () => removeDeck(d));

    attachSwipe(row);
    deckList.appendChild(row);
  }
}

// ---------- 作成・名前変更 ----------
function openDeckSheet(deck) {
  editing = deck;
  newType = type;
  $("deckSheetTitle").textContent = deck ? "名前を変更" : "新しい問題集";
  $("deckSave").textContent = deck ? "保存" : "作成";
  $("deckName").value = deck ? deck.name : "";
  $("deckTypeBlock").classList.toggle("hidden", !!deck);
  setSeg($("deckTypeSeg"), newType);
  showNameError("");
  openSheet(sheet);
}

function showNameError(text) {
  $("deckNameError").textContent = text;
  $("deckNameError").classList.toggle("hidden", !text);
  $("deckNameBlock").classList.toggle("invalid", !!text);
}

async function saveDeck() {
  if (saving) return;
  const name = clean($("deckName").value);
  if (!name) { showNameError("名前を入力してください"); return; }

  saving = true;
  $("deckSave").disabled = true;
  try {
    if (editing) {
      await renameDeck(user.uid, editing.id, name);
      closeSheet(sheet);
      toast("名前を変更しました");
      await load();
    } else {
      const id = await createDeck(user.uid, name, newType);
      closeSheet(sheet);
      location.href = `deck.html?id=${encodeURIComponent(id)}`;
    }
  } catch (err) {
    showNameError("保存できませんでした：" + err.message);
  } finally {
    saving = false;
    $("deckSave").disabled = false;
  }
}

// ---------- 削除 ----------
async function removeDeck(d) {
  const ok = await confirmSheet({
    title: `「${d.name}」を削除しますか？`,
    message: `${d.count ?? 0}${UNIT[d.type]}と、その学習記録・栞もすべて削除されます。この操作は取り消せません。`,
    okLabel: "問題集を削除"
  });
  if (!ok) return;
  try {
    await deleteDeck(user.uid, d.id);
    toast("削除しました");
    await load();
  } catch (err) {
    showError(err);
  }
}

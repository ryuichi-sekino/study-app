// =========================================================
// カテゴリ・サブカテゴリの管理（単語帳・4択それぞれ）
// =========================================================
import { requireLogin } from "./guard.js";
import {
  listGroups, createGroup, renameGroup, deleteGroup, groupDecks, UNGROUPED,
  listDecks, createDeck, updateDeck, deleteDeck, clean, migrateSharedOnce
} from "./mystore.js";
import { ownerOf, withOwner, setupOwnerPicker, listUsers } from "./admin.js";
import { openSheet, closeSheet, setupSheet, confirmSheet, actionSheet, attachSwipe, toast, shortDate } from "./ui.js";

const $ = (id) => document.getElementById(id);
const groupList = $("groupList");
const message = $("message");
const sheet = $("editSheet");

const ICON_EDIT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"></path></svg>';
const ICON_TRASH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"></path></svg>';
const ICON_CHEVRON = '<svg class="chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>';
const ICON_MORE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="19" cy="12" r="1.8"></circle></svg>';
const ICON_PLUS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>';
const UNIT = { card: "語", quiz: "問" };

// ---------- 状態（先に定義） ----------
const params = new URLSearchParams(location.search);
const type = params.get("type") === "quiz" ? "quiz" : "card";
const typeName = type === "card" ? "単語帳" : "4択問題";
let user = null;
let owner = null;       // 表示している持ち主（管理者は他の人も選べる）
let readOnly = false;   // 他の人の問題は閲覧のみ
let groups = [];        // カテゴリ（それぞれ decks にサブカテゴリ）
let editing = null;     // { kind: "group" | "deck", target: 既存 or null, groupId }
let saving = false;

main().catch(showError);

function showError(err) {
  console.error(err);
  message.textContent = "エラー：" + err.message;
}

async function main() {
  $("pageTitle").textContent = `${typeName}のカテゴリ`;
  document.title = `${typeName}のカテゴリ | 学習アプリ`;
  $("backLink").href = `setup.html?mode=${type}`;
  $("backLabel").textContent = typeName;

  $("newBtn").addEventListener("click", () => openEdit("group", null));
  $("editCancel").addEventListener("click", () => closeSheet(sheet));
  $("editSave").addEventListener("click", save);
  $("nameInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) save(); });
  setupSheet(sheet);

  user = await requireLogin();
  owner = ownerOf(user);
  readOnly = owner !== user.uid;
  $("backLink").href = withOwner(`setup.html?mode=${type}`, user, owner);
  setupOwnerPicker($("ownerBar"), user, owner);
  if (readOnly) {
    $("newBtn").classList.add("hidden");
    const note = $("readonlyNote");
    note.textContent = "このユーザーの問題を閲覧しています（編集はできません）";
    note.classList.remove("hidden");
    listUsers().then((us) => {
      const email = us.find((u) => u.uid === owner)?.email;
      if (email) note.textContent = `${email} の問題を閲覧しています（編集はできません）`;
    }).catch(() => {});
  }
  const moved = readOnly ? 0 : await migrateSharedOnce(user.uid);   // 以前のExcel取り込み分を初回だけ移す
  await load();
  if (moved) toast(`以前の問題（${moved}件）を移しました`);
}

// ---------- 一覧 ----------
async function load() {
  message.textContent = "";
  const [g, d] = await Promise.all([listGroups(owner, type), listDecks(owner, type)]);
  groups = groupDecks(g, d);
  render();
}

function render() {
  groupList.innerHTML = "";
  $("hint").classList.toggle("hidden", readOnly || !groups.some((g) => g.decks.length));

  if (groups.length === 0) {
    const p = document.createElement("p");
    p.className = "empty";
    p.style.whiteSpace = "pre-line";
    p.textContent = readOnly ? "このユーザーのカテゴリはまだありません。" : "カテゴリはまだありません。\n右上の「＋カテゴリ」から作れます。";
    groupList.appendChild(p);
    return;
  }

  for (const g of groups) {
    const block = document.createElement("section");
    block.className = "cat-block";

    const head = document.createElement("div");
    head.className = "cat-head";
    head.innerHTML = `<span class="cat-name"></span><span class="cat-count"></span>`;
    head.querySelector(".cat-name").textContent = g.name;
    head.querySelector(".cat-count").textContent = `${g.decks.length}件`;
    if (!g.virtual && !readOnly) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "more-btn small";
      more.setAttribute("aria-label", `${g.name}のメニュー`);
      more.innerHTML = ICON_MORE;
      more.addEventListener("click", () => groupMenu(g));
      head.appendChild(more);
    }
    block.appendChild(head);

    const list = document.createElement("div");
    list.className = "group";
    for (const d of g.decks) list.appendChild(deckRow(d));

    if (!readOnly) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "add-row";
      add.innerHTML = `${ICON_PLUS}<span>サブカテゴリを追加</span>`;
      add.addEventListener("click", () => openEdit("deck", null, g.id));
      list.appendChild(add);
    }

    block.appendChild(list);
    groupList.appendChild(block);
  }
}

function deckRow(d) {
  const row = document.createElement("div");
  row.className = "swipe";
  row.innerHTML = `
    <div class="swipe-actions">
      <button type="button" class="gray">${ICON_EDIT}編集</button>
      <button type="button" class="red">${ICON_TRASH}削除</button>
    </div>
    <button type="button" class="swipe-content deck-row">
      <span class="texts"><span class="name"></span><span class="sub"></span></span>${ICON_CHEVRON}
    </button>`;
  row.querySelector(".name").textContent = d.name;
  const date = shortDate(d.updatedAt);
  row.querySelector(".sub").textContent = `${d.count ?? 0}${UNIT[d.type]}` + (date ? ` ・ ${date} 更新` : "");
  row.querySelector(".deck-row").addEventListener("click", () => {
    location.href = withOwner(`deck.html?id=${encodeURIComponent(d.id)}`, user, owner);
  });
  if (readOnly) { row.querySelector(".swipe-actions").remove(); return row; }
  row.querySelector(".gray").addEventListener("click", () => openEdit("deck", d, d.groupId || UNGROUPED));
  row.querySelector(".red").addEventListener("click", () => removeDeck(d));
  attachSwipe(row);
  return row;
}

async function groupMenu(g) {
  const v = await actionSheet({
    title: g.name,
    actions: [
      { label: "サブカテゴリを追加", value: "add" },
      { label: "名前を変更", value: "rename" },
      { label: "カテゴリを削除", value: "delete", danger: true }
    ]
  });
  if (v === "add") openEdit("deck", null, g.id);
  if (v === "rename") openEdit("group", g);
  if (v === "delete") removeGroup(g);
}

// ---------- 作成・編集 ----------
function openEdit(kind, target, groupId = UNGROUPED) {
  editing = { kind, target, groupId };
  const isGroup = kind === "group";
  $("editTitle").textContent = isGroup
    ? (target ? "カテゴリを編集" : "新しいカテゴリ")
    : (target ? "サブカテゴリを編集" : "新しいサブカテゴリ");
  $("editSave").textContent = target ? "保存" : "作成";
  $("nameInput").value = target ? target.name : "";
  $("nameInput").placeholder = isGroup ? "例：Salesforce" : "例：PD1 苦手まとめ";

  // サブカテゴリは所属カテゴリを選べる
  $("parentBlock").classList.toggle("hidden", isGroup);
  if (!isGroup) {
    const sel = $("parentSelect");
    sel.innerHTML = "";
    const real = groups.filter((g) => !g.virtual);
    for (const g of real) sel.appendChild(new Option(g.name, g.id));
    sel.appendChild(new Option("未分類", UNGROUPED));
    sel.value = real.some((g) => g.id === groupId) ? groupId : UNGROUPED;
  }
  showError2("");
  openSheet(sheet);
}

function showError2(text) {
  $("editError").textContent = text;
  $("editError").classList.toggle("hidden", !text);
  $("nameBlock").classList.toggle("invalid", !!text);
}

async function save() {
  if (saving || !editing) return;
  const name = clean($("nameInput").value);
  if (!name) { showError2("名前を入力してください"); return; }

  saving = true;
  $("editSave").disabled = true;
  try {
    const { kind, target } = editing;
    if (kind === "group") {
      if (target) await renameGroup(user.uid, target.id, name);
      else await createGroup(user.uid, name, type);
      closeSheet(sheet);
      toast(target ? "カテゴリを変更しました" : "カテゴリを作成しました");
      await load();
    } else {
      const groupId = $("parentSelect").value;
      if (target) {
        await updateDeck(user.uid, target.id, { name, groupId });
        closeSheet(sheet);
        toast("サブカテゴリを変更しました");
        await load();
      } else {
        const id = await createDeck(user.uid, name, type, groupId);
        closeSheet(sheet);
        location.href = `deck.html?id=${encodeURIComponent(id)}`;
      }
    }
  } catch (err) {
    showError2("保存できませんでした：" + err.message);
  } finally {
    saving = false;
    $("editSave").disabled = false;
  }
}

// ---------- 削除 ----------
async function removeDeck(d) {
  const ok = await confirmSheet({
    title: `「${d.name}」を削除しますか？`,
    message: `${d.count ?? 0}${UNIT[d.type]}と、その学習記録・栞もすべて削除されます。この操作は取り消せません。`,
    okLabel: "サブカテゴリを削除"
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

async function removeGroup(g) {
  const total = g.decks.reduce((n, d) => n + (d.count || 0), 0);
  const ok = await confirmSheet({
    title: `「${g.name}」を削除しますか？`,
    message: g.decks.length
      ? `中のサブカテゴリ${g.decks.length}件（${total}${UNIT[type]}）と、その学習記録・栞もすべて削除されます。この操作は取り消せません。`
      : "この操作は取り消せません。",
    okLabel: "カテゴリを削除"
  });
  if (!ok) return;
  try {
    await deleteGroup(user.uid, g.id, type);
    toast("削除しました");
    await load();
  } catch (err) {
    showError(err);
  }
}

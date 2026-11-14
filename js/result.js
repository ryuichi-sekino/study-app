import { requireLogin } from "./guard.js";
import { loadSession, saveSession } from "./store.js";

const $ = (id) => document.getElementById(id);

// エラーを画面に表示
function showError(err) {
  console.error(err);
  const box = $("wrongList");
  box.innerHTML = "";
  const p = document.createElement("p");
  p.className = "error";
  p.style.padding = "14px 18px";
  p.textContent = "エラー：" + (err?.message || err);
  box.appendChild(p);
}

main().catch(showError);

async function main() {
  const user = await requireLogin();
  const session = loadSession(user.uid);

  if (!session || !Array.isArray(session.results) || session.results.length === 0) {
    $("wrongTitle").textContent = "";
    const p = document.createElement("p");
    p.className = "sub";
    p.style.padding = "14px 18px";
    p.textContent = "表示できる結果がありません。ホームから学習を始めてください。";
    $("wrongList").appendChild(p);
    $("retryBtn").classList.add("hidden");
    return;
  }

  const results = session.results;
  const total = results.length;
  const ok = results.filter((r) => r.ok).length;
  const isCard = session.mode === "card";

  $("rate").innerHTML = "";
  $("rate").append(String(Math.round((ok / total) * 100)));
  const pct = document.createElement("small");
  pct.textContent = "%";
  $("rate").append(pct);
  $("summary").textContent = isCard ? `${total}枚中 ${ok}枚 覚えた` : `${total}問中 ${ok}問 正解`;

  const wrongs = results.filter((r) => !r.ok);
  $("wrongTitle").textContent = `復習する問題（${wrongs.length}）`;

  const list = $("wrongList");
  list.innerHTML = "";

  if (wrongs.length === 0) {
    const p = document.createElement("p");
    p.className = "sub";
    p.style.padding = "14px 18px";
    p.textContent = isCard ? "すべて覚えました！" : "全問正解です！";
    list.appendChild(p);
    $("retryBtn").classList.add("hidden");
    return;
  }

  for (const r of wrongs) {
    const row = document.createElement("div");
    row.className = "list-row";

    const mark = document.createElement("span");
    mark.className = "x";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "✕";

    const body = document.createElement("div");
    body.style.flex = "1";
    body.style.minWidth = "0";
    const q = document.createElement("div");
    q.textContent = r.label;
    const a = document.createElement("div");
    a.className = "ans";
    a.textContent = r.answer;
    body.append(q, a);

    row.append(mark, body);
    list.appendChild(row);
  }

  $("retryBtn").addEventListener("click", () => {
    const keys = new Set(wrongs.map((r) => r.key));
    const items = session.items.filter((it) => keys.has(`${it.catId}__${it.id}`));
    saveSession(user.uid, { ...session, items, index: 0, results: [], startedAt: Date.now() });
    location.href = isCard ? "card.html" : "quiz.html";
  });
}

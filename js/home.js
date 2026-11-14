import { requireLogin, isAdmin, logout } from "./guard.js";
import { loadSession, clearSession, isUnfinished } from "./store.js";

const $ = (id) => document.getElementById(id);

main().catch((err) => console.error(err));

async function main() {
  const user = await requireLogin();

  $("userEmail").textContent = user.email;
  $("today").textContent = new Date().toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });
  $("accountBtn").addEventListener("click", async () => {
    if (confirm("ログアウトしますか？")) await logout();
  });

  renderResume(user.uid);

  if (await isAdmin(user.uid)) {
    $("importLink").classList.remove("hidden");
  }
}

// 前回の続きを表示
function renderResume(uid) {
  const s = loadSession(uid);
  if (!isUnfinished(s)) return;

  const total = s.items.length;
  const modeName = s.mode === "card" ? "単語帳" : "4択問題";
  const unit = s.mode === "card" ? "枚" : "問";

  $("resumeTitle").textContent = s.label ? `${modeName} ・ ${s.label}` : modeName;
  $("resumeText").textContent = s.index === 0
    ? `${total}${unit}（まだ回答していません）`
    : `${total}${unit}中 ${s.index}${unit} まで進んでいます`;
  $("resumeBar").style.width = `${(s.index / total) * 100}%`;
  $("resumeBtn").href = s.mode === "card" ? "card.html" : "quiz.html";

  $("discardBtn").addEventListener("click", () => {
    if (!confirm("前回の続きを破棄しますか？")) return;
    clearSession(uid);
    $("resumeBox").classList.add("hidden");
  });

  $("resumeBox").classList.remove("hidden");
}

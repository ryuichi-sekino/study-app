// =========================================================
// 管理者：他のユーザーが作った問題の閲覧
//   管理者はメールアドレスで判定（Firestoreルール側でも同じ判定で読み取りを許可）
//   ユーザー一覧は users/{uid}（email）から作る。ログインした時点で各自が登録する
// =========================================================
import { db } from "./firebase.js";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

export const ADMIN_EMAIL = "ryu1mt01@gmail.com";
export const isAdminUser = (user) => (user?.email || "").toLowerCase() === ADMIN_EMAIL;

// 表示するユーザー（管理者だけ ?owner= で他の人を選べる）
export function ownerOf(user) {
  const owner = new URLSearchParams(location.search).get("owner");
  return isAdminUser(user) && owner ? owner : user.uid;
}

// URLに owner を付ける（自分のときは付けない）
export function withOwner(url, user, owner) {
  if (!owner || owner === user.uid) return url;
  return url + (url.includes("?") ? "&" : "?") + "owner=" + encodeURIComponent(owner);
}

export async function listUsers() {
  const snap = await getDocs(collection(db, "users"));
  const list = [];
  snap.forEach((d) => { if (d.data().email) list.push({ uid: d.id, email: d.data().email }); });
  list.sort((a, b) => a.email.localeCompare(b.email));
  return list;
}

// 管理者用のユーザー切り替え（選ぶとそのユーザーの表示に切り替える）
export async function setupOwnerPicker(bar, user, owner) {
  if (!isAdminUser(user)) return;
  const sel = bar.querySelector("select");
  let users = [];
  try {
    users = await listUsers();
  } catch (err) {
    console.error(err);
    bar.querySelector(".owner-note").textContent = "ユーザー一覧を読み込めません（Firestoreのルールを確認してください）";
  }
  sel.innerHTML = "";
  sel.appendChild(new Option(`自分（${user.email}）`, user.uid));
  for (const u of users) if (u.uid !== user.uid) sel.appendChild(new Option(u.email, u.uid));
  if (owner !== user.uid && ![...sel.options].some((o) => o.value === owner)) sel.appendChild(new Option(owner, owner));
  sel.value = owner;
  sel.addEventListener("change", () => {
    const p = new URLSearchParams(location.search);
    p.delete("cat"); p.delete("id");
    if (sel.value === user.uid) p.delete("owner"); else p.set("owner", sel.value);
    const page = location.pathname.endsWith("deck.html") ? "my.html" : location.pathname.split("/").pop();
    location.href = page + (p.toString() ? "?" + p : "");
  });
  bar.classList.remove("hidden");
}

export function ownerEmail(owner, users) {
  return users.find((u) => u.uid === owner)?.email || "";
}

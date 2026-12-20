import { initializeApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, getFirestore } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAcrwobVyXrSuIVcQidEDFdUAFY_H7sIgM",
  authDomain: "study-app-1e063.firebaseapp.com",
  projectId: "study-app-1e063",
  storageBucket: "study-app-1e063.firebasestorage.app",
  messagingSenderId: "1070636551998",
  appId: "1:1070636551998:web:72e9dd51a4907bc6b8266f"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// 端末にもデータを保存しておく（オフライン時や画面遷移中でも記録が失われない）
let firestore;
try {
  firestore = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch (err) {
  console.warn("端末キャッシュを使わずに起動します", err);
  firestore = getFirestore(app);
}
export const db = firestore;

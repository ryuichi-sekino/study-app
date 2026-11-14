import { initializeApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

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
export const db = getFirestore(app);

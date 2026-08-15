/* =========================================================
   Pablo Cafe & Restaurant — Firebase bootstrap
   Project: pablo-eab47
   This is the ONLY file that should contain the Firebase config.
   The apiKey below is a public client identifier (not a secret) —
   this is how every Firebase web app is configured. Real access
   control is enforced by firestore.rules + Firebase Auth, not by
   hiding this object. See /firestore.rules in the project root.
   ========================================================= */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, enableIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

export const firebaseConfig = {
  apiKey: "AIzaSyBru2Up4tMGA2toePCr7mEHmz9c4uv9z0E",
  authDomain: "pablo-eab47.firebaseapp.com",
  projectId: "pablo-eab47",
  storageBucket: "pablo-eab47.firebasestorage.app",
  messagingSenderId: "479673268429",
  appId: "1:479673268429:web:96a5597637df68d03e1184",
  measurementId: "G-JKHT59C127"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

// Best-effort offline cache so the menu keeps working on flaky connections.
// Fails silently in browsers/tabs that don't support it (e.g. multiple tabs
// open at once) — this is optional and never blocks the app.
try { enableIndexedDbPersistence(db).catch(() => {}); } catch (e) { /* ignore */ }

// The known admin UID provided for this project. checkAdminRole() in auth.js
// still verifies against the admin_users collection at runtime — this
// constant is only used to make first-time setup (seeding admin_users) easy.
export const KNOWN_ADMIN_UID = "lDSCAYX3SXcpwm1sgN6jSzg24aG3";

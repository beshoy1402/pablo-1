/* =========================================================
   Pablo Cafe & Restaurant — Firebase Authentication
   Used by admin.html, kitchen.html, and waiter.html.
   There is NO client-side passcode anywhere in this project —
   access is gated by a real Firebase Auth session plus a role
   lookup in the admin_users collection, enforced again server-side
   by firestore.rules (client checks are UX only, never security).
   ========================================================= */
import { auth } from "./firebase.js";
import { getOneDoc } from "./db.js";
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

export function signInAdmin(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export function signOutAdmin() {
  return signOut(auth);
}

export function watchAuth(cb) {
  return onAuthStateChanged(auth, cb);
}

/**
 * Looks up admin_users/{uid}. Returns { role, name } or null if the signed-in
 * user has no admin_users document (i.e. they authenticated but are not
 * staff — access must still be refused).
 * Valid roles: 'admin' | 'kitchen' | 'waiter'
 */
export async function getStaffProfile(uid) {
  if (!uid) return null;
  try {
    return await getOneDoc("admin_users", uid);
  } catch (e) {
    console.error("[getStaffProfile] failed — check firestore.rules allow the signed-in user to read their own admin_users doc", e);
    return null;
  }
}

export function roleAllows(role, allowed) {
  return !!role && allowed.includes(role);
}

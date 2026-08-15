/* =========================================================
   Pablo Cafe & Restaurant — admin dashboard
   Gated entirely by Firebase Authentication + an admin_users role
   lookup. There is no client-side passcode anywhere in this file.
   ========================================================= */
import { auth } from "./firebase.js";
import { signInAdmin, signOutAdmin, watchAuth, getStaffProfile, roleAllows } from "./auth.js";
import {
  listenCollection, listCollection, createDoc, setDocById, updateDocById, deleteDocById, getOneDoc, serverTimestamp
} from "./db.js";
import { qrImg, renderReceiptHTML } from "./receipt.js";

let CACHE = { categories: [], items: [], modifiers: [], offers: [], occasions: [], orders: [], reservations: [], rewards: [], reviews: [], tables: [], adminUsers: [] };
let settings = {};
let listeners = [];
let currentStaff = null;

/* ---------------- Auth flow ---------------- */
document.getElementById("loginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("loginEmail").value.trim();
  const pass = document.getElementById("loginPassword").value;
  const errEl = document.getElementById("loginError");
  const btn = e.target.querySelector("button[type=submit]");
  errEl.classList.remove("show");
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Signing in…';
  try {
    await signInAdmin(email, pass);
    // onAuthStateChanged below handles the rest
  } catch (err) {
    console.error("[admin login]", err);
    errEl.textContent = "Incorrect email or password.";
    errEl.classList.add("show");
  } finally {
    btn.disabled = false; btn.textContent = "Sign In";
  }
});

watchAuth(async (user) => {
  if (!user) { showLogin(); return; }
  const profile = await getStaffProfile(user.uid);
  if (!roleAllows(profile?.role, ["admin"])) {
    document.getElementById("loginError").textContent = "This account is not authorized for the admin dashboard.";
    document.getElementById("loginError").classList.add("show");
    await signOutAdmin();
    return;
  }
  currentStaff = { uid: user.uid, ...profile };
  showDashboard();
});

function showLogin() {
  document.getElementById("authGate")?.classList.remove("hidden");
  document.getElementById("dashboardRoot")?.classList.add("hidden");
  stopAllListeners();
}
function showDashboard() {
  document.getElementById("authGate")?.classList.add("hidden");
  document.getElementById("dashboardRoot")?.classList.remove("hidden");
  document.getElementById("staffName") && (document.getElementById("staffName").textContent = currentStaff.name || currentStaff.uid);
  startListeners();
}
window.adminSignOut = () => signOutAdmin();

/* ---------------- Live listeners (shared across all panels) ---------------- */
function startListeners() {
  stopAllListeners();
  listeners.push(listenCollection("categories", rows => { CACHE.categories = rows.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); renderCategories(); renderMenuItemsPanel(); }));
  listeners.push(listenCollection("menu_items", rows => { CACHE.items = rows; renderMenuItemsPanel(); renderDashboard(); }));
  listeners.push(listenCollection("modifiers", rows => { CACHE.modifiers = rows; renderModifiers(); renderMenuItemsPanel(); }));
  listeners.push(listenCollection("offers", rows => { CACHE.offers = rows; renderOffers(); }));
  listeners.push(listenCollection("occasions", rows => { CACHE.occasions = rows; renderOccasions(); }));
  listeners.push(listenCollection("orders", rows => { CACHE.orders = rows.sort((a, b) => (b.orderNumber || 0) - (a.orderNumber || 0)); renderOrders(); renderDashboard(); }));
  listeners.push(listenCollection("reservations", rows => { CACHE.reservations = rows; renderReservations(); renderDashboard(); }));
  listeners.push(listenCollection("loyalty_rewards", rows => { CACHE.rewards = rows; renderRewards(); }));
  listeners.push(listenCollection("reviews", rows => { CACHE.reviews = rows; renderReviews(); }));
  listeners.push(listenCollection("tables", rows => { CACHE.tables = rows.sort((a, b) => (a.number || 0) - (b.number || 0)); renderTables(); }));
  listeners.push(listenCollection("admin_users", rows => { CACHE.adminUsers = rows; renderAdminUsers(); }));
  getOneDoc("restaurant_settings", "main").then(s => { settings = s || {}; renderSettingsPanel(); renderReceiptDesigner(); });
  getOneDoc("landing_page", "main").then(lp => renderLandingPage(lp || {}));
  listeners.push(listenCollection("tutorial_videos", rows => renderTutorialVideos(rows)));
}
function stopAllListeners() { listeners.forEach(u => u()); listeners = []; }

function money(n) { return `${settings.currency || "EGP"} ${Number(n || 0).toLocaleString()}`; }

/* ---------------- Sidebar navigation ---------------- */
const PANELS = ["dash", "menu", "categories", "modifiers", "orders", "reservations", "offers", "occasions", "loyalty", "reviews", "tables", "receipt", "landing", "tutorials", "settings", "users"];
window.setAdminPanel = function (id) {
  document.querySelectorAll(".admin-nav button").forEach(b => b.classList.toggle("active", b.dataset.panel === id));
  PANELS.forEach(p => document.getElementById("panel-" + p)?.classList.toggle("active", p === id));
  document.getElementById("adminPanelTitle").textContent = document.querySelector(`.admin-nav button[data-panel="${id}"]`)?.textContent.trim() || id;
};

/* ---------------- Dashboard ---------------- */
function renderDashboard() {
  const el = document.getElementById("panel-dash"); if (!el) return;
  const newOrders = CACHE.orders.filter(o => o.status === "new").length;
  const pendingRes = CACHE.reservations.filter(r => r.status === "pending").length;
  const revenue = CACHE.orders.reduce((s, o) => s + (o.total || 0), 0);
  el.innerHTML = `
    <div class="stat-grid">
      <div class="stat-card"><div class="n">${CACHE.orders.length}</div><div class="l">Total Orders</div></div>
      <div class="stat-card"><div class="n">${newOrders}</div><div class="l">New Orders Awaiting Action</div></div>
      <div class="stat-card"><div class="n">${CACHE.reservations.length}</div><div class="l">Reservations (${pendingRes} pending)</div></div>
      <div class="stat-card"><div class="n">${money(revenue)}</div><div class="l">Total Order Value</div></div>
    </div>
    <div class="admin-card"><h3>Recent Orders</h3>${CACHE.orders.length ? ordersTable(CACHE.orders.slice(0, 6)) : '<div class="admin-empty">No orders yet. They will appear here the moment a customer checks out.</div>'}</div>
    <div class="admin-card"><h3>Recent Reservations</h3>${CACHE.reservations.length ? reservationsTable(CACHE.reservations.slice(0, 6)) : '<div class="admin-empty">No reservations yet.</div>'}</div>
    <div class="admin-card">
      <h3>First-time setup</h3>
      <p style="font-size:13px; color:rgba(36,27,18,.6); margin-bottom:12px;">If this is a brand-new Firebase project, seed it with starter categories, menu items, tables and settings so the site isn't empty on launch. This only writes data if the relevant collections are currently empty — it will never overwrite anything you've already added.</p>
      <button class="btn btn-dark btn-sm" onclick="window.seedStarterData()">Seed Starter Data</button>
    </div>`;
}

/* ---------------- Categories ---------------- */
function renderCategories() {
  const el = document.getElementById("panel-categories"); if (!el) return;
  const cats = CACHE.categories;
  el.innerHTML = `
    <div class="admin-card"><h3>Add Category</h3>
      <form onsubmit="return window.addCategory(event)" style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;">
        <div class="field" style="margin-bottom:0; flex:1; min-width:180px;"><label>Category Name</label><input required name="name" placeholder="e.g. Salads"></div>
        <button class="btn btn-gold btn-sm" type="submit">Add Category</button>
      </form>
    </div>
    <div class="admin-card"><h3>Categories (${cats.length})</h3>
      <table class="dt"><thead><tr><th>Order</th><th>Name</th><th>Status</th><th></th></tr></thead><tbody>
      ${cats.map((c, idx) => `<tr>
        <td><button class="icon-btn" ${idx === 0 ? "disabled" : ""} onclick="window.moveCategory('${c.id}',-1)">↑</button>
        <button class="icon-btn" ${idx === cats.length - 1 ? "disabled" : ""} onclick="window.moveCategory('${c.id}',1)">↓</button></td>
        <td>${c.name}</td>
        <td><label class="switch"><input type="checkbox" ${c.enabled !== false ? "checked" : ""} onchange="window.toggleCategory('${c.id}', this.checked)"><span class="slider"></span></label></td>
        <td><button class="icon-btn" onclick="window.deleteCategory('${c.id}')">🗑</button></td>
      </tr>`).join("")}</tbody></table>
      ${!cats.length ? '<div class="admin-empty">No categories yet.</div>' : ""}
    </div>`;
}
window.addCategory = async function (e) {
  e.preventDefault();
  const name = new FormData(e.target).get("name");
  await createDoc("categories", { name, enabled: true, order: CACHE.categories.length + 1 });
  e.target.reset(); window.__toast?.("Category added");
  return false;
};
window.toggleCategory = (id, val) => updateDocById("categories", id, { enabled: val });
window.deleteCategory = async function (id) {
  if (CACHE.items.some(i => i.category === id)) { window.__toast?.("Move or delete items in this category first"); return; }
  if (!confirm("Delete this category?")) return;
  await deleteDocById("categories", id);
};
window.moveCategory = async function (id, dir) {
  const cats = CACHE.categories;
  const idx = cats.findIndex(c => c.id === id); const swap = idx + dir;
  if (swap < 0 || swap >= cats.length) return;
  const a = cats[idx], b = cats[swap];
  await Promise.all([updateDocById("categories", a.id, { order: b.order ?? swap }), updateDocById("categories", b.id, { order: a.order ?? idx })]);
};

/* ---------------- Modifiers ---------------- */
function renderModifiers() {
  const el = document.getElementById("panel-modifiers"); if (!el) return;
  el.innerHTML = `
    <div class="admin-card"><h3>Create Modifier Group</h3>
      <p style="font-size:12.5px; color:rgba(36,27,18,.55); margin-bottom:12px;">A modifier group is a reusable set of choices (e.g. "Size", "Add-ons") you can attach to any menu item.</p>
      <form onsubmit="return window.addModifierGroup(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Group Name</label><input required name="name" placeholder="e.g. Size"></div>
          <div class="field"><label>Selection Type</label><select name="type"><option value="single">Single choice</option><option value="multiple">Multiple choice</option></select></div>
        </div>
        <label class="chip-toggle" style="margin-top:10px;"><input type="checkbox" name="required"> Required</label>
        <div id="optRows" style="margin-top:12px;">
          <div class="admin-form-grid opt-row"><input class="opt-name" placeholder="Option name (e.g. Large)"><input class="opt-price" type="number" placeholder="Extra price"></div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="window.addOptRow()">+ Add Option</button>
        <div style="margin-top:14px;"><button class="btn btn-gold btn-sm" type="submit">Create Group</button></div>
      </form>
    </div>
    <div class="admin-card"><h3>Modifier Groups (${CACHE.modifiers.length})</h3>
      <table class="dt"><thead><tr><th>Group</th><th>Type</th><th>Options</th><th></th></tr></thead><tbody>
      ${CACHE.modifiers.map(g => `<tr><td>${g.name}${g.required ? " *" : ""}</td><td>${g.type}</td><td>${(g.options || []).map(o => `${o.name}${o.price ? " (+" + money(o.price) + ")" : ""}`).join(", ")}</td><td><button class="icon-btn" onclick="window.deleteModifierGroup('${g.id}')">🗑</button></td></tr>`).join("")}
      </tbody></table>
      ${!CACHE.modifiers.length ? '<div class="admin-empty">No modifier groups yet.</div>' : ""}
    </div>`;
}
window.addOptRow = function () {
  document.getElementById("optRows").insertAdjacentHTML("beforeend", `<div class="admin-form-grid opt-row" style="margin-top:8px;"><input class="opt-name" placeholder="Option name"><input class="opt-price" type="number" placeholder="Extra price"></div>`);
};
window.addModifierGroup = async function (e) {
  e.preventDefault();
  const f = e.target;
  const d = Object.fromEntries(new FormData(f).entries());
  const options = [...f.querySelectorAll(".opt-row")].map(row => ({
    name: row.querySelector(".opt-name").value.trim(),
    price: Number(row.querySelector(".opt-price").value) || 0
  })).filter(o => o.name);
  if (!options.length) { window.__toast?.("Add at least one option"); return false; }
  await createDoc("modifiers", { name: d.name, type: d.type, required: !!d.required, options });
  f.reset(); document.getElementById("optRows").innerHTML = `<div class="admin-form-grid opt-row"><input class="opt-name" placeholder="Option name (e.g. Large)"><input class="opt-price" type="number" placeholder="Extra price"></div>`;
  window.__toast?.("Modifier group created");
  return false;
};
window.deleteModifierGroup = async function (id) {
  if (!confirm("Delete this modifier group? Items using it will simply show fewer options.")) return;
  await deleteDocById("modifiers", id);
};

/* ---------------- Menu items ---------------- */
function renderMenuItemsPanel() {
  const el = document.getElementById("panel-menu"); if (!el) return;
  const catOpts = CACHE.categories.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
  const modChecks = CACHE.modifiers.map(m => `<label class="chip-toggle"><input type="checkbox" class="mod-check" value="${m.id}"> ${m.name}</label>`).join("");
  el.innerHTML = `
    <div class="admin-card"><h3>Add Menu Item</h3>
      <form onsubmit="return window.addMenuItem(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Name</label><input required name="name" placeholder="e.g. Grilled Salmon"></div>
          <div class="field"><label>Arabic Name (optional)</label><input name="nameAr" placeholder="اسم الطبق"></div>
          <div class="field"><label>Category</label><select required name="category">${catOpts}</select></div>
          <div class="field"><label>Price</label><input required type="number" min="0" name="price"></div>
          <div class="field"><label>Image URL</label><input name="image" placeholder="https://…"></div>
          <div class="field"><label>Display Order</label><input type="number" name="order" value="0"></div>
        </div>
        <div class="field" style="margin-top:14px;"><label>Description</label><textarea name="desc" rows="2"></textarea></div>
        <div class="field"><label>Tags (comma separated)</label><input name="tags" placeholder="spicy, vegetarian, chef special"></div>
        <div style="margin:12px 0;">
          <label class="chip-toggle"><input type="checkbox" name="popular"> Popular</label>
          <label class="chip-toggle"><input type="checkbox" name="isNew"> New</label>
          <label class="chip-toggle"><input type="checkbox" name="bestSeller"> Best Seller</label>
          <label class="chip-toggle"><input type="checkbox" name="featured"> Featured on Homepage</label>
        </div>
        ${CACHE.modifiers.length ? `<div><b style="font-size:12.5px;">Modifiers</b><div style="margin-top:6px;">${modChecks}</div></div>` : `<p style="font-size:12px; color:rgba(36,27,18,.5);">Create modifier groups in the Modifiers tab to offer sizes/add-ons on this item.</p>`}
        <button class="btn btn-gold btn-sm" style="margin-top:14px;" type="submit">Add Item</button>
      </form>
    </div>
    <div class="admin-card"><h3>All Menu Items (${CACHE.items.length})</h3>
      <div style="overflow-x:auto;"><table class="dt"><thead><tr><th>Item</th><th>Category</th><th>Price</th><th>Labels</th><th>Status</th><th></th></tr></thead><tbody>
      ${CACHE.items.map(i => {
        const cat = CACHE.categories.find(c => c.id === i.category);
        return `<tr>
          <td style="display:flex; align-items:center; gap:10px;"><img src="${i.image || ""}" style="width:34px;height:34px;border-radius:7px;object-fit:cover;">${i.name}</td>
          <td>${cat ? cat.name : (i.category || "—")}</td>
          <td>${money(i.price)}</td>
          <td>${i.bestSeller ? "⭐" : ""}${i.popular ? "🔥" : ""}${i.isNew ? "🆕" : ""}${i.featured ? "📌" : ""}</td>
          <td><label class="switch"><input type="checkbox" ${i.available !== false ? "checked" : ""} onchange="window.toggleItemAvail('${i.id}', this.checked)"><span class="slider"></span></label></td>
          <td><button class="icon-btn" onclick="window.deleteMenuItem('${i.id}')">🗑</button></td>
        </tr>`;
      }).join("")}</tbody></table></div>
      ${!CACHE.items.length ? '<div class="admin-empty">No menu items yet.</div>' : ""}
    </div>`;
}
window.addMenuItem = async function (e) {
  e.preventDefault();
  const f = e.target;
  const d = Object.fromEntries(new FormData(f).entries());
  const modifierIds = [...f.querySelectorAll(".mod-check:checked")].map(c => c.value);
  await createDoc("menu_items", {
    name: d.name, nameAr: d.nameAr || "", desc: d.desc || "", price: Number(d.price) || 0,
    category: d.category, image: d.image || "", order: Number(d.order) || 0,
    available: true, popular: !!d.popular, isNew: !!d.isNew, bestSeller: !!d.bestSeller, featured: !!d.featured,
    tags: (d.tags || "").split(",").map(t => t.trim()).filter(Boolean), modifierIds
  });
  f.reset(); window.__toast?.("Menu item added");
  return false;
};
window.toggleItemAvail = (id, val) => updateDocById("menu_items", id, { available: val });
window.deleteMenuItem = async function (id) {
  if (!confirm("Delete this menu item?")) return;
  await deleteDocById("menu_items", id);
};

/* ---------------- Orders ---------------- */
function ordersTable(list) {
  return `<table class="dt"><thead><tr><th>#</th><th>Customer</th><th>Items</th><th>Type</th><th>Total</th><th>Status</th></tr></thead><tbody>
  ${list.map(o => `<tr>
    <td>#${o.orderNumber}</td>
    <td>${o.customer?.name || "Guest"}<br><span style="opacity:.55; font-size:11.5px;">${o.customer?.phone || ""}</span></td>
    <td>${(o.items || []).map(i => `${i.qty}× ${i.name}`).join(", ")}</td>
    <td>${(o.orderType || "").replace(/-/g, " ")}${o.tableNumber ? " · T" + o.tableNumber : ""}</td>
    <td>${money(o.total)}</td>
    <td><select class="pillselect" onchange="window.updateOrderStatus('${o.id}',this.value)">
      ${["new", "accepted", "preparing", "ready", "out_for_delivery", "completed", "cancelled"].map(s => `<option value="${s}" ${o.status === s ? "selected" : ""}>${s.replace(/_/g, " ")}</option>`).join("")}
    </select></td>
  </tr>`).join("")}</tbody></table>`;
}
function renderOrders() {
  const el = document.getElementById("panel-orders"); if (!el) return;
  el.innerHTML = `<div class="admin-card"><h3>All Orders (${CACHE.orders.length})</h3>
    ${CACHE.orders.length ? `<div style="overflow-x:auto;">${ordersTable(CACHE.orders)}</div>` : '<div class="admin-empty">No orders yet — orders placed on the website appear here in real time.</div>'}
  </div>`;
}
window.updateOrderStatus = (id, status) => updateDocById("orders", id, { status });

/* ---------------- Reservations ---------------- */
function reservationsTable(list) {
  return `<table class="dt"><thead><tr><th>Guest</th><th>Date/Time</th><th>Guests</th><th>Occasion</th><th>Status</th></tr></thead><tbody>
  ${list.map(r => `<tr>
    <td>${r.name}<br><span style="opacity:.55; font-size:11.5px;">${r.phone}</span></td>
    <td>${r.date} · ${r.time}</td>
    <td>${r.guests}</td>
    <td>${r.occasion || "—"}</td>
    <td><select class="pillselect" onchange="window.updateReservationStatus('${r.id}',this.value)">
      ${["pending", "confirmed", "completed", "cancelled", "no_show"].map(s => `<option value="${s}" ${r.status === s ? "selected" : ""}>${s.replace(/_/g, " ")}</option>`).join("")}
    </select></td>
  </tr>`).join("")}</tbody></table>`;
}
function renderReservations() {
  const el = document.getElementById("panel-reservations"); if (!el) return;
  el.innerHTML = `
    <div class="admin-card">
      <div style="display:flex; gap:10px; margin-bottom:14px; flex-wrap:wrap;">
        <input id="resSearch" placeholder="Search name or phone…" style="flex:1; min-width:180px; padding:10px 12px; border-radius:8px; border:1px solid rgba(36,27,18,.15);" oninput="window.renderReservationsFiltered()">
        <select id="resFilter" class="pillselect" onchange="window.renderReservationsFiltered()">
          <option value="">All statuses</option>
          <option>pending</option><option>confirmed</option><option>completed</option><option>cancelled</option><option>no_show</option>
        </select>
      </div>
      <h3>Reservations (${CACHE.reservations.length})</h3>
      <div id="resTableWrap">${CACHE.reservations.length ? reservationsTable(CACHE.reservations) : '<div class="admin-empty">No reservations yet.</div>'}</div>
    </div>`;
}
window.renderReservationsFiltered = function () {
  const q = (document.getElementById("resSearch")?.value || "").toLowerCase();
  const status = document.getElementById("resFilter")?.value || "";
  let rows = CACHE.reservations;
  if (q) rows = rows.filter(r => (r.name + " " + r.phone).toLowerCase().includes(q));
  if (status) rows = rows.filter(r => r.status === status);
  document.getElementById("resTableWrap").innerHTML = rows.length ? reservationsTable(rows) : '<div class="admin-empty">No matching reservations.</div>';
};
window.updateReservationStatus = (id, status) => updateDocById("reservations", id, { status });

/* ---------------- Offers ---------------- */
function renderOffers() {
  const el = document.getElementById("panel-offers"); if (!el) return;
  el.innerHTML = `
    <div class="admin-card"><h3>Create Offer</h3>
      <form onsubmit="return window.addOffer(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Title</label><input required name="title" placeholder="e.g. Weekend Brunch Deal"></div>
          <div class="field"><label>Image URL</label><input name="image" placeholder="https://…"></div>
          <div class="field"><label>Promo Code (optional)</label><input name="code" placeholder="e.g. BRUNCH20"></div>
          <div class="field"><label>Discount Type</label><select name="discountType"><option value="">None (display only)</option><option value="percentage">Percentage %</option><option value="fixed">Fixed amount</option></select></div>
          <div class="field"><label>Discount Value</label><input type="number" name="discountValue" placeholder="e.g. 20"></div>
          <div class="field"><label>Start Date</label><input type="date" name="start"></div>
          <div class="field"><label>End Date</label><input type="date" name="end"></div>
        </div>
        <div class="field" style="margin-top:14px;"><label>Description</label><textarea name="desc" rows="2" required></textarea></div>
        <button class="btn btn-gold btn-sm" type="submit">Create Offer</button>
      </form>
    </div>
    <div class="admin-card"><h3>Offers (${CACHE.offers.length})</h3>
      <table class="dt"><thead><tr><th>Offer</th><th>Code</th><th>Dates</th><th>Status</th><th></th></tr></thead><tbody>
      ${CACHE.offers.map(o => `<tr>
        <td style="display:flex; gap:10px; align-items:center;"><img src="${o.image || ""}" style="width:34px;height:34px;border-radius:7px;object-fit:cover;">${o.title}</td>
        <td>${o.code || "—"}</td>
        <td>${o.start || "—"} → ${o.end || "—"}</td>
        <td><label class="switch"><input type="checkbox" ${o.enabled !== false ? "checked" : ""} onchange="window.toggleOffer('${o.id}', this.checked)"><span class="slider"></span></label></td>
        <td><button class="icon-btn" onclick="window.deleteOffer('${o.id}')">🗑</button></td>
      </tr>`).join("")}</tbody></table>
      ${!CACHE.offers.length ? '<div class="admin-empty">No offers yet.</div>' : ""}
    </div>`;
}
window.addOffer = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await createDoc("offers", { title: d.title, desc: d.desc, image: d.image || "", enabled: true, code: (d.code || "").toUpperCase(), discountType: d.discountType || null, discountValue: Number(d.discountValue) || 0, start: d.start || "", end: d.end || "" });
  e.target.reset(); window.__toast?.("Offer created");
  return false;
};
window.toggleOffer = (id, val) => updateDocById("offers", id, { enabled: val });
window.deleteOffer = async function (id) { if (confirm("Delete this offer?")) await deleteDocById("offers", id); };

/* ---------------- Occasions ---------------- */
function renderOccasions() {
  const el = document.getElementById("panel-occasions"); if (!el) return;
  el.innerHTML = `
    <div class="admin-card"><h3>Add Occasion</h3>
      <form onsubmit="return window.addOccasion(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Title</label><input required name="title" placeholder="e.g. Engagement Party"></div>
          <div class="field"><label>Image URL</label><input name="image" placeholder="https://…"></div>
        </div>
        <div class="field" style="margin-top:14px;"><label>Description</label><textarea required name="desc" rows="2"></textarea></div>
        <button class="btn btn-gold btn-sm" type="submit">Add Occasion</button>
      </form>
    </div>
    <div class="admin-card"><h3>Occasions (${CACHE.occasions.length})</h3>
      <table class="dt"><thead><tr><th>Occasion</th><th>Description</th><th></th></tr></thead><tbody>
      ${CACHE.occasions.map(o => `<tr><td style="display:flex; gap:10px; align-items:center; white-space:nowrap;"><img src="${o.image || ""}" style="width:34px;height:34px;border-radius:7px;object-fit:cover;">${o.title}</td><td style="max-width:340px;">${o.desc}</td><td><button class="icon-btn" onclick="window.deleteOccasion('${o.id}')">🗑</button></td></tr>`).join("")}
      </tbody></table>
      ${!CACHE.occasions.length ? '<div class="admin-empty">No occasions yet.</div>' : ""}
    </div>`;
}
window.addOccasion = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await createDoc("occasions", { title: d.title, desc: d.desc, image: d.image || "" });
  e.target.reset(); window.__toast?.("Occasion added");
  return false;
};
window.deleteOccasion = async function (id) { if (confirm("Delete this occasion?")) await deleteDocById("occasions", id); };

/* ---------------- Loyalty + Rewards ---------------- */
function renderRewards() {
  const el = document.getElementById("panel-loyalty"); if (!el) return;
  const l = settings.loyalty || { enabled: true, pointsPerOrder: 1 };
  el.innerHTML = `
    <div class="admin-card"><h3>Loyalty Program</h3>
      <form onsubmit="return window.saveLoyaltySettings(event)">
        <label class="chip-toggle"><input type="checkbox" name="enabled" ${l.enabled !== false ? "checked" : ""}> Program Enabled</label>
        <div class="admin-form-grid" style="margin-top:12px;">
          <div class="field"><label>Points Earned per Order</label><input type="number" min="1" name="pointsPerOrder" value="${l.pointsPerOrder ?? 1}"></div>
        </div>
        <button class="btn btn-gold btn-sm" style="margin-top:14px;" type="submit">Save Program Settings</button>
      </form>
    </div>
    <div class="admin-card"><h3>Add Reward</h3>
      <p style="font-size:12.5px; color:rgba(36,27,18,.55); margin-bottom:12px;">Rewards are earned with points — no built-in "free meal" reward; define exactly what you want to offer.</p>
      <form onsubmit="return window.addReward(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Reward Name</label><input required name="name" placeholder="e.g. Free Cappuccino"></div>
          <div class="field"><label>Type</label><select name="type">
            <option value="percentage">Percentage discount</option>
            <option value="fixed">Fixed amount discount</option>
            <option value="free_drink">Free drink</option>
            <option value="free_dessert">Free dessert</option>
            <option value="free_appetizer">Free appetizer</option>
            <option value="custom">Custom reward</option>
          </select></div>
          <div class="field"><label>Points Required</label><input required type="number" min="1" name="pointsRequired"></div>
          <div class="field"><label>Value (% or amount, if applicable)</label><input type="number" name="value"></div>
          <div class="field"><label>Usage Limit per Customer (optional)</label><input type="number" name="usageLimit" placeholder="Unlimited"></div>
          <div class="field"><label>Expiration Date (optional)</label><input type="date" name="expiration"></div>
        </div>
        <div class="field" style="margin-top:14px;"><label>Description</label><textarea name="desc" rows="2" placeholder="Shown to the customer"></textarea></div>
        <button class="btn btn-gold btn-sm" type="submit">Add Reward</button>
      </form>
    </div>
    <div class="admin-card"><h3>Rewards (${CACHE.rewards.length})</h3>
      <table class="dt"><thead><tr><th>Reward</th><th>Type</th><th>Points</th><th>Status</th><th></th></tr></thead><tbody>
      ${CACHE.rewards.map(r => `<tr><td>${r.name}</td><td>${(r.type || "").replace(/_/g, " ")}</td><td>${r.pointsRequired}</td>
        <td><label class="switch"><input type="checkbox" ${r.enabled !== false ? "checked" : ""} onchange="window.toggleReward('${r.id}', this.checked)"><span class="slider"></span></label></td>
        <td><button class="icon-btn" onclick="window.deleteReward('${r.id}')">🗑</button></td></tr>`).join("")}
      </tbody></table>
      ${!CACHE.rewards.length ? '<div class="admin-empty">No rewards yet.</div>' : ""}
    </div>`;
}
window.saveLoyaltySettings = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  settings.loyalty = { enabled: !!d.enabled, pointsPerOrder: Number(d.pointsPerOrder) || 1 };
  await setDocById("restaurant_settings", "main", { loyalty: settings.loyalty });
  window.__toast?.("Loyalty settings saved");
  return false;
};
window.addReward = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await createDoc("loyalty_rewards", { name: d.name, type: d.type, desc: d.desc || "", pointsRequired: Number(d.pointsRequired), value: Number(d.value) || 0, usageLimit: d.usageLimit ? Number(d.usageLimit) : null, expiration: d.expiration || "", enabled: true });
  e.target.reset(); window.__toast?.("Reward added");
  return false;
};
window.toggleReward = (id, val) => updateDocById("loyalty_rewards", id, { enabled: val });
window.deleteReward = async function (id) { if (confirm("Delete this reward?")) await deleteDocById("loyalty_rewards", id); };

/* ---------------- Reviews ---------------- */
function renderReviews() {
  const el = document.getElementById("panel-reviews"); if (!el) return;
  el.innerHTML = `
    <div class="admin-card">
      <h3>Google Reviews</h3>
      <p style="font-size:13px; color:rgba(36,27,18,.6); margin-bottom:12px;">Customers are prompted to leave a Google Review after checkout using the URL set in Restaurant Settings.</p>
      <a class="btn btn-outline btn-sm" style="border-color:rgba(36,27,18,.2); color:var(--ink);" href="${settings.googleReviewUrl || "#"}" target="_blank">Open Google Business Profile</a>
    </div>
    <div class="admin-card"><h3>Add On-site Review</h3>
      <p style="font-size:12.5px; color:rgba(36,27,18,.55); margin-bottom:12px;">Manually curate reviews to show on the homepage (e.g. copied from Google, Facebook, or in person).</p>
      <form onsubmit="return window.addReview(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Customer Name</label><input required name="customerName"></div>
          <div class="field"><label>Rating</label><select name="rating"><option>5</option><option>4</option><option>3</option></select></div>
        </div>
        <div class="field" style="margin-top:14px;"><label>Review Text</label><textarea required name="text" rows="2"></textarea></div>
        <button class="btn btn-gold btn-sm" type="submit">Add Review</button>
      </form>
    </div>
    <div class="admin-card"><h3>On-site Reviews (${CACHE.reviews.length})</h3>
      <table class="dt"><thead><tr><th>Guest</th><th>Rating</th><th>Text</th><th>Shown</th><th></th></tr></thead><tbody>
      ${CACHE.reviews.map(r => `<tr><td>${r.customerName}</td><td>${"★".repeat(r.rating || 5)}</td><td style="max-width:280px;">${r.text}</td>
        <td><label class="switch"><input type="checkbox" ${r.approved !== false ? "checked" : ""} onchange="window.toggleReview('${r.id}', this.checked)"><span class="slider"></span></label></td>
        <td><button class="icon-btn" onclick="window.deleteReview('${r.id}')">🗑</button></td></tr>`).join("")}
      </tbody></table>
      ${!CACHE.reviews.length ? '<div class="admin-empty">No on-site reviews yet.</div>' : ""}
    </div>`;
}
window.addReview = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await createDoc("reviews", { customerName: d.customerName, rating: Number(d.rating), text: d.text, source: "manual", approved: true });
  e.target.reset(); window.__toast?.("Review added");
  return false;
};
window.toggleReview = (id, val) => updateDocById("reviews", id, { approved: val });
window.deleteReview = async function (id) { if (confirm("Delete this review?")) await deleteDocById("reviews", id); };

/* ---------------- Tables ---------------- */
function renderTables() {
  const el = document.getElementById("panel-tables"); if (!el) return;
  const base = window.location.origin + window.location.pathname.replace(/admin\.html$/, "");
  el.innerHTML = `
    <div class="admin-card"><h3>Add Table</h3>
      <form onsubmit="return window.addTable(event)" style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
        <div class="field" style="margin-bottom:0;"><label>Table Number</label><input required type="number" name="number" style="width:120px;"></div>
        <button class="btn btn-gold btn-sm" type="submit">Add Table</button>
      </form>
    </div>
    <div class="admin-card"><h3>Tables (${CACHE.tables.length})</h3>
      <div class="tables-grid" style="margin-bottom:18px;">
        ${CACHE.tables.map(t => `<div class="table-tile ${t.enabled !== false ? "free" : "disabled"}"><div class="tnum">T${t.number}</div><div class="tstatus">${t.enabled !== false ? "Enabled" : "Disabled"}</div></div>`).join("")}
      </div>
      <table class="dt"><thead><tr><th>Table</th><th>QR Link</th><th>Status</th><th></th></tr></thead><tbody>
      ${CACHE.tables.map(t => {
        const url = `${base}index.html?table=${t.number}`;
        return `<tr>
          <td>Table ${t.number}</td>
          <td style="max-width:260px;"><input class="mono-input" readonly value="${url}" onclick="this.select()"></td>
          <td><label class="switch"><input type="checkbox" ${t.enabled !== false ? "checked" : ""} onchange="window.toggleTable('${t.id}', this.checked)"><span class="slider"></span></label></td>
          <td style="display:flex; gap:6px;">
            <button class="icon-btn" onclick="window.copyTableUrl('${url}')">📋</button>
            <button class="icon-btn" onclick="window.showTableQr('${url}', ${t.number})">▦</button>
            <button class="icon-btn" onclick="window.deleteTable('${t.id}')">🗑</button>
          </td>
        </tr>`;
      }).join("")}</tbody></table>
      ${!CACHE.tables.length ? '<div class="admin-empty">No tables yet.</div>' : ""}
      <div id="qrPreview" style="margin-top:16px;"></div>
    </div>`;
}
window.addTable = async function (e) {
  e.preventDefault();
  const number = Number(new FormData(e.target).get("number"));
  await createDoc("tables", { number, enabled: true });
  e.target.reset(); window.__toast?.("Table added");
  return false;
};
window.toggleTable = (id, val) => updateDocById("tables", id, { enabled: val });
window.deleteTable = async function (id) { if (confirm("Delete this table?")) await deleteDocById("tables", id); };
window.copyTableUrl = function (url) {
  navigator.clipboard?.writeText(url).then(() => window.__toast?.("QR link copied")).catch(() => window.__toast?.("Couldn't copy — select and copy manually"));
};
window.showTableQr = function (url, num) {
  document.getElementById("qrPreview").innerHTML = `<div class="qr-box"><img src="${qrImg(url, 180)}"><span>Table ${num}</span></div>`;
};

/* ---------------- Receipt Designer ---------------- */
function renderReceiptDesigner() {
  const el = document.getElementById("panel-receipt"); if (!el) return;
  const rs = settings.receipt || {};
  el.innerHTML = `
    <div class="admin-card"><h3>Receipt Designer</h3>
      <form id="receiptForm">
        <div class="admin-form-grid">
          <div class="field"><label>Restaurant Name</label><input name="restaurantName" value="${rs.restaurantName || settings.name || ""}"></div>
          <div class="field"><label>Logo URL</label><input name="logoUrl" value="${rs.logoUrl || ""}"></div>
          <div class="field"><label>Address</label><input name="address" value="${rs.address || settings.address || ""}"></div>
          <div class="field"><label>Phone</label><input name="phone" value="${rs.phone || settings.phone || ""}"></div>
          <div class="field"><label>Header Note</label><input name="header" value="${rs.header || ""}"></div>
          <div class="field"><label>Footer Note</label><input name="footer" value="${rs.footer || ""}"></div>
          <div class="field"><label>Thank-you Message</label><input name="thankYou" value="${rs.thankYou || "Thank you for dining with Pablo!"}"></div>
          <div class="field"><label>Tax Label</label><input name="taxLabel" value="${rs.taxLabel || "Tax"}"></div>
          <div class="field"><label>Font Size (px)</label><input type="number" name="fontSize" value="${rs.fontSize || 12}"></div>
          <div class="field"><label>Receipt Width (mm, for print)</label><input type="number" name="receiptWidth" value="${rs.receiptWidth || 80}"></div>
        </div>
        <div style="margin:12px 0;">
          <label class="chip-toggle"><input type="checkbox" name="showDiscount" ${rs.showDiscount !== false ? "checked" : ""}> Show Discount Line</label>
          <label class="chip-toggle"><input type="checkbox" name="showOrderNumber" ${rs.showOrderNumber !== false ? "checked" : ""}> Show Order Number</label>
          <label class="chip-toggle"><input type="checkbox" name="showQr" ${rs.showQr !== false ? "checked" : ""}> Show Order QR</label>
          <label class="chip-toggle"><input type="checkbox" name="showGoogleReviewQr" ${rs.showGoogleReviewQr ? "checked" : ""}> Show Google Review QR</label>
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn btn-dark btn-sm" onclick="window.saveReceiptSettings()">Save</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="window.previewReceipt()">Preview</button>
          <button type="button" class="btn btn-outline btn-sm" style="border-color:rgba(36,27,18,.2); color:var(--ink);" onclick="window.printTestReceipt()">Print Test</button>
        </div>
      </form>
      <div id="receiptPreviewBox" style="margin-top:20px;"></div>
    </div>`;
}
function collectReceiptForm() {
  const f = document.getElementById("receiptForm");
  const d = Object.fromEntries(new FormData(f).entries());
  return {
    restaurantName: d.restaurantName, logoUrl: d.logoUrl, address: d.address, phone: d.phone,
    header: d.header, footer: d.footer, thankYou: d.thankYou, taxLabel: d.taxLabel,
    fontSize: Number(d.fontSize) || 12, receiptWidth: Number(d.receiptWidth) || 80,
    showDiscount: !!d.showDiscount, showOrderNumber: !!d.showOrderNumber, showQr: !!d.showQr, showGoogleReviewQr: !!d.showGoogleReviewQr
  };
}
window.saveReceiptSettings = async function () {
  const receipt = collectReceiptForm();
  settings.receipt = receipt;
  await setDocById("restaurant_settings", "main", { receipt });
  window.__toast?.("Receipt settings saved");
};
function demoOrder() {
  return { orderNumber: 1042, orderType: "dine-in", tableNumber: 4, subtotal: 540, discount: { amount: 40, label: "BRUNCH20" }, total: 500, items: [{ name: "Pablo Signature Burger", qty: 2, unitPrice: 265, modifiers: [{ name: "Size: Double", price: 45 }], notes: "No pickles" }, { name: "Iced Caramel Macchiato", qty: 1, unitPrice: 95, modifiers: [] }] };
}
window.previewReceipt = function () {
  const receipt = collectReceiptForm();
  document.getElementById("receiptPreviewBox").innerHTML = `<div class="receipt-preview">${renderReceiptHTML(demoOrder(), { ...settings, receipt })}</div>`;
};
window.printTestReceipt = function () {
  window.previewReceipt();
  const w = window.open("", "_blank");
  w.document.write(`<html><head><title>Receipt Test</title></head><body>${document.getElementById("receiptPreviewBox").innerHTML}</body></html>`);
  w.document.close(); w.print();
};

/* ---------------- Landing Page ---------------- */
function renderLandingPage(lp) {
  const el = document.getElementById("panel-landing"); if (!el) return;
  el.innerHTML = `
    <div class="admin-card"><h3>Landing Page</h3>
      <form onsubmit="return window.saveLandingPage(event)">
        <div class="field"><label>Hero Title (HTML allowed, e.g. &lt;em&gt; for italics)</label><input name="heroTitle" value="${(lp.heroTitle || "").replace(/"/g, "&quot;")}"></div>
        <div class="field"><label>Hero Subtitle</label><textarea name="heroSubtitle" rows="2">${lp.heroSubtitle || ""}</textarea></div>
        <div class="field"><label>Hero Background Image URL</label><input name="backgroundImage" value="${lp.backgroundImage || ""}"></div>
        <button class="btn btn-gold btn-sm" type="submit">Save Landing Page</button>
      </form>
    </div>`;
}
window.saveLandingPage = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await setDocById("landing_page", "main", d);
  window.__toast?.("Landing page saved");
  return false;
};

/* ---------------- Tutorial Videos ---------------- */
function renderTutorialVideos(rows) {
  const el = document.getElementById("panel-tutorials"); if (!el) return;
  const order = rows.find(r => r.id === "order") || {};
  const reservation = rows.find(r => r.id === "reservation") || {};
  const block = (key, data, templates) => `
    <div class="admin-card"><h3>${key === "order" ? "Order Tutorial" : "Reservation Tutorial"}</h3>
      <form onsubmit="return window.saveTutorial(event,'${key}')">
        <div style="margin-bottom:12px;">
          <label class="chip-toggle"><input type="radio" name="mode" value="video" ${data.mode !== "template" ? "checked" : ""}> Video URL</label>
          <label class="chip-toggle"><input type="radio" name="mode" value="template" ${data.mode === "template" ? "checked" : ""}> Built-in Template</label>
        </div>
        <div class="field"><label>Video URL (YouTube, Vimeo, or direct embed link)</label><input name="videoUrl" value="${data.videoUrl || ""}" placeholder="https://youtube.com/watch?v=…"></div>
        <div class="field"><label>Template</label><select name="template">${templates.map(t => `<option value="${t}" ${data.template === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <button class="btn btn-gold btn-sm" type="submit">Save</button>
      </form>
    </div>`;
  el.innerHTML = block("order", order, ["steps-order"]) + block("reservation", reservation, ["steps-reservation"]);
}
window.saveTutorial = async function (e, key) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await setDocById("tutorial_videos", key, { mode: d.mode, videoUrl: d.videoUrl || "", template: d.template || "" });
  window.__toast?.("Tutorial saved");
  return false;
};

/* ---------------- Restaurant Settings ---------------- */
function renderSettingsPanel() {
  const el = document.getElementById("panel-settings"); if (!el) return;
  const s = settings;
  el.innerHTML = `
    <div class="admin-card"><h3>Restaurant Settings</h3>
      <form onsubmit="return window.saveRestaurantSettings(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Restaurant Name</label><input name="name" value="${s.name || "Pablo Cafe & Restaurant"}"></div>
          <div class="field"><label>Branch</label><input name="branch" value="${s.branch || "Obour City"}"></div>
          <div class="field"><label>Address</label><input name="address" value="${s.address || "Obour City, Qalyubia, Egypt"}"></div>
          <div class="field"><label>Phone</label><input name="phone" value="${s.phone || "0122 007 9900"}"></div>
          <div class="field"><label>WhatsApp (intl format, no +)</label><input name="whatsapp" value="${s.whatsapp || "201220079900"}"></div>
          <div class="field"><label>Email</label><input name="email" value="${s.email || "info@pablocafe.net"}"></div>
          <div class="field"><label>Opening Hours</label><input name="openingHours" value="${s.openingHours || "Daily — 8:00 AM to 1:00 AM"}"></div>
          <div class="field"><label>Google Maps URL</label><input name="mapsUrl" value="${s.mapsUrl || ""}"></div>
          <div class="field"><label>Google Review URL</label><input name="googleReviewUrl" value="${s.googleReviewUrl || ""}"></div>
          <div class="field"><label>Logo URL</label><input name="logoUrl" value="${s.logoUrl || ""}"></div>
          <div class="field"><label>Currency</label><input name="currency" value="${s.currency || "EGP"}"></div>
          <div class="field"><label>Tax (%)</label><input type="number" name="tax" value="${s.tax || 0}"></div>
          <div class="field"><label>Delivery Fee</label><input type="number" name="deliveryFee" value="${s.deliveryFee || 0}"></div>
          <div class="field"><label>Instagram URL</label><input name="instagramUrl" value="${s.instagramUrl || ""}"></div>
          <div class="field"><label>Facebook URL</label><input name="facebookUrl" value="${s.facebookUrl || ""}"></div>
        </div>
        <button class="btn btn-gold btn-sm" style="margin-top:14px;" type="submit">Save Settings</button>
      </form>
    </div>
    <div class="admin-card">
      <h3>Your Account</h3>
      <p style="font-size:13.5px;">Signed in as <b>${currentStaff?.uid}</b> (role: ${currentStaff?.role}).</p>
      <button class="btn btn-dark btn-sm" style="margin-top:10px;" onclick="window.adminSignOut()">Sign Out</button>
    </div>`;
}
window.saveRestaurantSettings = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  d.tax = Number(d.tax) || 0; d.deliveryFee = Number(d.deliveryFee) || 0;
  await setDocById("restaurant_settings", "main", d);
  Object.assign(settings, d);
  window.__toast?.("Restaurant settings saved");
  return false;
};

/* ---------------- Admin Users ---------------- */
function renderAdminUsers() {
  const el = document.getElementById("panel-users"); if (!el) return;
  el.innerHTML = `
    <div class="notice warn">Firebase's client SDK can't create new sign-in accounts without signing you out of your own session, and this project intentionally has no server (Cloud Functions require the paid Blaze plan). To add staff: create their account once in the <b>Firebase Console → Authentication → Add user</b>, copy the UID it generates, then register their role below. This screen only manages <em>roles</em>, not credentials.</div>
    <div class="admin-card"><h3>Register Staff Role</h3>
      <form onsubmit="return window.addAdminUser(event)">
        <div class="admin-form-grid">
          <div class="field"><label>Firebase Auth UID</label><input required name="uid" placeholder="e.g. lDSCAYX3SXcpwm1sgN6jSzg24aG3"></div>
          <div class="field"><label>Name</label><input name="name"></div>
          <div class="field"><label>Email</label><input name="email"></div>
          <div class="field"><label>Role</label><select name="role"><option value="admin">Admin</option><option value="kitchen">Kitchen</option><option value="waiter">Waiter</option></select></div>
        </div>
        <button class="btn btn-gold btn-sm" style="margin-top:14px;" type="submit">Save Role</button>
      </form>
    </div>
    <div class="admin-card"><h3>Staff (${CACHE.adminUsers.length})</h3>
      <table class="dt"><thead><tr><th>UID</th><th>Name</th><th>Role</th><th></th></tr></thead><tbody>
      ${CACHE.adminUsers.map(u => `<tr><td style="font-family:'Space Grotesk'; font-size:11.5px;">${u.id}</td><td>${u.name || "—"}</td><td>${u.role}</td><td><button class="icon-btn" onclick="window.deleteAdminUser('${u.id}')">🗑</button></td></tr>`).join("")}
      </tbody></table>
      ${!CACHE.adminUsers.length ? '<div class="admin-empty">No staff registered yet — add the admin UID above to get started.</div>' : ""}
    </div>`;
}
window.addAdminUser = async function (e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target).entries());
  await setDocById("admin_users", d.uid, { name: d.name || "", email: d.email || "", role: d.role });
  e.target.reset(); window.__toast?.("Staff role saved");
  return false;
};
window.deleteAdminUser = async function (id) {
  if (id === currentStaff?.uid) { window.__toast?.("You can't remove your own access while signed in"); return; }
  if (confirm("Remove this staff member's dashboard access?")) await deleteDocById("admin_users", id);
};

/* ---------------- Seed starter data (manual, non-destructive) ---------------- */
window.seedStarterData = async function () {
  if (!confirm("Seed starter categories, menu items, tables, and settings? This only fills empty collections — it will not touch anything you've already added.")) return;
  const [cats, items, tables, offers] = await Promise.all([
    listCollection("categories"), listCollection("menu_items"), listCollection("tables"), listCollection("offers")
  ]);
  const jobs = [];
  if (!cats.length) {
    ["Breakfast", "Appetizers", "Soups", "Salads", "Pizza", "Pasta", "Burgers", "Chicken", "Seafood", "Main Courses", "Crepes", "Desserts", "Hot Drinks", "Cold Drinks", "Fresh Juices"]
      .forEach((name, idx) => jobs.push(createDoc("categories", { name, enabled: true, order: idx + 1 })));
  }
  if (!items.length) {
    jobs.push(createDoc("menu_items", { name: "Pablo Breakfast Board", desc: "Eggs your way, halloumi, foul, fresh bread & fruit.", price: 220, category: "breakfast", image: "https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?q=80&w=600&auto=format&fit=crop", available: true, popular: true, featured: true, order: 1, tags: [], modifierIds: [] }));
    jobs.push(createDoc("menu_items", { name: "Pablo Signature Burger", desc: "Double smash patty, aged cheddar, caramelized onion.", price: 265, category: "burgers", image: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?q=80&w=600&auto=format&fit=crop", available: true, bestSeller: true, featured: true, order: 1, tags: [], modifierIds: [] }));
  }
  if (!tables.length) { for (let n = 1; n <= 8; n++) jobs.push(createDoc("tables", { number: n, enabled: true })); }
  if (!offers.length) { jobs.push(createDoc("offers", { title: "Breakfast Duo", desc: "Any 2 breakfast boards + 2 hot drinks.", image: "https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?q=80&w=600&auto=format&fit=crop", enabled: true, code: "", start: "", end: "" })); }
  const settingsDoc = await getOneDoc("restaurant_settings", "main");
  if (!settingsDoc) {
    jobs.push(setDocById("restaurant_settings", "main", {
      name: "Pablo Cafe & Restaurant", branch: "Obour City", address: "Obour City, Qalyubia, Egypt",
      phone: "0122 007 9900", whatsapp: "201220079900", email: "info@pablocafe.net",
      openingHours: "Daily — 8:00 AM to 1:00 AM", currency: "EGP", tax: 0, deliveryFee: 0,
      mapsUrl: "https://www.google.com/maps/search/Pablo+Cafe+%26+Restaurant+Obour+City",
      loyalty: { enabled: true, pointsPerOrder: 1 }
    }));
  }
  await Promise.all(jobs);
  window.__toast?.("Starter data seeded");
};

/* ---------------- Toast (standalone copy for admin pages) ---------------- */
let toastTimer;
window.__toast = window.__toast || function (msg) {
  const t = document.getElementById("toast");
  if (!t) { console.log(msg); return; }
  t.innerHTML = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
};

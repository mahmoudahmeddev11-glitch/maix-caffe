"use strict";

/* ========================================
   MIX CAFE DEMO SYSTEM
   ======================================== */

const DB_KEY = "mixCafe_final_demo_v1";
const LOGIN_KEY = "mixCafe_login_v1";
const THEME_KEY = "mixCafe_theme_v1";

const CATEGORIES = [
  "الكل",
  "مشروبات ساخنة",
  "مشروبات باردة",
  "عصائر",
  "إضافات",
  "حلويات"
];

const DEFAULT_DB = {
  credentials: {
    owner: { username: "owner", password: "123456" },
    cashier: { username: "cashier", password: "111111" }
  },

  settings: {
    ps4: 40,
    ps5: 60,
    billiard: 30,
    ping: 20,
    billiardGame: 15,
    pingGame: 10
  },

  products: [
    { id: "p1", name: "شاي", category: "مشروبات ساخنة", price: 15, stock: 5, low: 5 },
    { id: "p2", name: "قهوة", category: "مشروبات ساخنة", price: 20, stock: 15, low: 5 },
    { id: "p3", name: "نسكافيه", category: "مشروبات ساخنة", price: 25, stock: 12, low: 4 },
    { id: "p4", name: "كابتشينو", category: "مشروبات ساخنة", price: 30, stock: 10, low: 3 },
    { id: "p5", name: "بيبسي", category: "مشروبات باردة", price: 20, stock: 24, low: 6 },
    { id: "p6", name: "سفن", category: "مشروبات باردة", price: 20, stock: 18, low: 5 },
    { id: "p7", name: "مياه", category: "مشروبات باردة", price: 10, stock: 30, low: 8 },
    { id: "p8", name: "عصير مانجو", category: "عصائر", price: 25, stock: 12, low: 4 },
    { id: "p9", name: "عصير فراولة", category: "عصائر", price: 25, stock: 10, low: 4 },
    { id: "p10", name: "شيكولاتة", category: "حلويات", price: 15, stock: 8, low: 3 }
  ],

  resources: [
    { id: "room1", name: "روم PS4 1", type: "room", console: "PS4" },
    { id: "room2", name: "روم PS4 2", type: "room", console: "PS4" },
    { id: "room3", name: "روم PS5 1", type: "room", console: "PS5" },
    { id: "room4", name: "روم PS5 2", type: "room", console: "PS5" },
    { id: "bill1", name: "بلياردو 1", type: "billiard" },
    { id: "bill2", name: "بلياردو 2", type: "billiard" },
    { id: "ping1", name: "بينج بونج 1", type: "ping" },
    { id: "ping2", name: "بينج بونج 2", type: "ping" }
  ],

  sessions: [],
  pending: [],
  orders: [],
  dayArchive: {},
  dayState: { activeDay: "" },
  stockHistory: [],
  nextOrder: 1
};

/* ========================================
   STATE
======================================== */

let db = loadDB();
let currentUser = null;
let cart = [];
let cartPendingId = null;
let activeCategory = "الكل";
let selectedResource = null;

let notificationHistory = [];
let toastTimers = new Set();
let renderTick = 0;
let timerInterval = null;

/* ========================================
   HELPERS
======================================== */

function $(id) {
  return document.getElementById(id);
}

function money(value) {
  const amount = Number(value) || 0;
  return `${amount.toLocaleString("ar-EG", {
    maximumFractionDigits: 2
  })} ج.م`;
}

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function uid(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function todayKey(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString("ar-EG", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

function formatDuration(seconds) {
  seconds = Math.max(0, Math.floor(seconds));

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(secs).padStart(2, "0")
  ].join(":");
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function saveDB() {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    showToast("تعذر حفظ البيانات في المتصفح", "error");
  }
}

function ensureActiveDay() {
  const today = todayKey();
  db.dayArchive = db.dayArchive || {};
  db.dayState = db.dayState || { activeDay: today };
  let changed = false;
  if (!db.dayState.activeDay) {
    db.dayState.activeDay = today;
    changed = true;
  }
  if (db.dayState.activeDay !== today) {
    closeDayRecord(db.dayState.activeDay, true);
    db.dayState.activeDay = today;
    changed = true;
  }
  if (!db.dayArchive[today]) {
    db.dayArchive[today] = createDayRecord(today, false);
    changed = true;
  }
  if (changed) saveDB();
  return db.dayArchive[today];
}

function createDayRecord(day, closed = false) {
  const orders = db.orders.filter(order => todayKey(order.date) === day);
  return {
    day, closed, closedAt: closed ? Date.now() : null,
    orders: clone(orders),
    inventorySnapshot: db.products.map(p => ({ id: p.id, name: p.name, stock: p.stock })),
    stockHistory: db.stockHistory.filter(entry => entry.day === day).map(clone),
    notes: ""
  };
}

function closeDayRecord(day, auto = false) {
  if (!day) return;
  const record = createDayRecord(day, true);
  record.closed = true;
  record.closedAt = Date.now();
  record.autoClosed = !!auto;
  db.dayArchive[day] = record;
  saveDB();
}

function dayOrders(day) {
  const record = db.dayArchive?.[day];
  return record?.orders || db.orders.filter(order => todayKey(order.date) === day);
}

function dayTotal(day) {
  return dayOrders(day).reduce((sum, order) => sum + Number(order.total || 0), 0);
}function renderArchive() {
  if (!isOwner()) return;
  ensureActiveDay();
  const today = todayKey();
  const currentOrders = db.orders.filter(order => todayKey(order.date) === today);
  const activeRecord = db.dayArchive[today] || createDayRecord(today, false);
  activeRecord.orders = clone(currentOrders);
  activeRecord.inventorySnapshot = db.products.map(p => ({ id:p.id, name:p.name, stock:p.stock }));
  activeRecord.stockHistory = db.stockHistory.filter(entry=>entry.day===today).map(clone);
  db.dayArchive[today] = activeRecord; saveDB();
  const summary = [
    ["مبيعات اليوم", money(currentOrders.reduce((sum,o)=>sum+Number(o.total||0),0))],
    ["عدد الفواتير", currentOrders.length],
    ["جلسات نشطة", db.sessions.filter(s=>!s.endedAt).length],
    ["طلبات معلقة", db.pending.length]
  ];
  $("archiveCurrentSummary").innerHTML = summary.map(([label,value])=>`<article class="stat-card"><span>${label}</span><strong>${value}</strong></article>`).join("");
  const months = [...new Set(Object.keys(db.dayArchive).map(day=>day.slice(0,7)))].sort().reverse();
  $("archiveMonths").innerHTML = months.map(month=>{
    const days = Object.keys(db.dayArchive).filter(day=>day.startsWith(month)).sort().reverse();
    const total = days.reduce((sum,day)=>sum+dayTotal(day),0);
    return `<button class="archive-card" data-archive-month="${month}"><strong>${month}</strong><span>${days.length} يوم مسجل</span><b>${money(total)}</b></button>`;
  }).join("") || `<div class="empty-state">لسه مفيش سجل شهور</div>`;
  $("archiveDetailTitle").textContent = "تفاصيل الأرشيف";
  $("archiveDetails").innerHTML = `<p class="muted">اختار شهر من سجل الشهور لعرض أيامه، أو افتح سجل اليوم الحالي.</p><button class="btn gold-btn" data-archive-day="${today}">فتح سجل اليوم الحالي (${today})</button>`;
  $("archiveBackBtn").classList.add("hidden");
}

function openArchiveMonth(month) {
  const days = Object.keys(db.dayArchive).filter(day=>day.startsWith(month)).sort().reverse();
  $("archiveDetailTitle").textContent = `أيام شهر ${month}`;
  $("archiveBackBtn").classList.remove("hidden");
  $("archiveDetails").innerHTML = days.map(day=>{
    const record=db.dayArchive[day]||createDayRecord(day);
    return `<div class="archive-row"><div><strong>${day}</strong><small>${record.closed ? "مغلق/مُرحّل" : "مفتوح"} · ${dayOrders(day).length} فاتورة</small></div><strong>${money(dayTotal(day))}</strong><button class="btn btn-outline" data-archive-day="${day}">فتح اليوم</button></div>`;
  }).join("") || `<div class="empty-state">لا توجد أيام محفوظة</div>`;
}


function openArchiveDay(day) {
  const record = db.dayArchive[day] || createDayRecord(day, false);
  const orders = dayOrders(day);
  const stock = record.inventorySnapshot || [];
  $("archiveDetailTitle").textContent = `تفاصيل يوم ${day}`;
  $("archiveBackBtn").classList.remove("hidden");
  const orderRows = orders.map(order=>`<div class="archive-order"><div><b>فاتورة #${order.id} · ${safeText(order.title)}</b><small>${formatDate(order.date)} · ${safeText(order.source||"")}</small>${order.comment?`<small>تعليق: ${safeText(order.comment)}</small>`:""}</div><strong>${money(order.total)}</strong><button class="btn btn-outline" data-edit-archive-order="${order.id}" data-archive-day="${day}">تعديل</button></div>`).join("") || `<div class="empty-state">لا توجد فواتير في اليوم ده</div>`;
  const stockRows=stock.map(item=>`<div class="archive-row"><span>${safeText(item.name)}</span><b>${item.stock}</b></div>`).join("");
  $("archiveDetails").innerHTML=`<div class="stats-grid"><article class="stat-card"><span>إجمالي المبيعات</span><strong>${money(dayTotal(day))}</strong></article><article class="stat-card"><span>عدد الفواتير</span><strong>${orders.length}</strong></article><article class="stat-card"><span>حالة اليوم</span><strong>${record.closed?"مُرحّل":"مفتوح"}</strong></article></div><div class="panel"><h4>الفواتير والطلبات</h4>${orderRows}</div><div class="panel"><h4>لقطة المخزون</h4>${stockRows||"لا يوجد مخزون محفوظ"}</div><label>ملاحظات اليوم</label><textarea id="archiveDayNotes" rows="3">${safeText(record.notes||"")}</textarea><button class="btn gold-btn" data-save-archive-notes="${day}">حفظ ملاحظات اليوم</button>`;
}

function editArchivedOrder(id, day) {
  const record = db.dayArchive[day];
  const order = record?.orders?.find(o=>String(o.id)===String(id)) || db.orders.find(o=>String(o.id)===String(id));
  if (!order || !isOwner()) return;
  const title = prompt("تعديل اسم الطلب", order.title);
  if (title === null) return;
  const totalText = prompt("تعديل إجمالي الفاتورة (جنيه)", String(order.total));
  if (totalText === null) return;
  const total = Number(totalText);
  if (!Number.isFinite(total) || total < 0) { alert("المبلغ غير صحيح"); return; }
  const previousTotal = Number(order.total || 0);
  const previousTitle = order.title;
  order.title = title.trim() || order.title;
  order.total = total;
  order.editedAt = Date.now();
  order.editedBy = currentUser.username;
  order.editLog = [...(order.editLog||[]), {at:Date.now(),by:currentUser.username,oldTotal:previousTotal,newTotal:total,oldTitle:previousTitle,newTitle:order.title}];
  const liveOrder=db.orders.find(o=>String(o.id)===String(id));
  if(liveOrder){liveOrder.title=order.title;liveOrder.total=order.total;liveOrder.editedAt=order.editedAt;liveOrder.editedBy=order.editedBy;liveOrder.editLog=clone(order.editLog);}
  if(record) record.orders=record.orders.map(o=>String(o.id)===String(id)?clone(order):o);
  saveDB(); openArchiveDay(day);
}

function saveArchiveNotes(day) {
  const record=db.dayArchive[day] || (db.dayArchive[day]=createDayRecord(day,false));
  record.notes=$("archiveDayNotes").value;
  saveDB();
  showToast("تم حفظ ملاحظات الأرشيف", "success", "السجل");
}

function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return clone(DEFAULT_DB);

    const saved = JSON.parse(raw);

    return {
      ...clone(DEFAULT_DB),
      ...saved,
      credentials: saved.credentials || clone(DEFAULT_DB.credentials),
      settings: {
        ...DEFAULT_DB.settings,
        ...(saved.settings || {})
      },
      products: Array.isArray(saved.products)
        ? saved.products
        : clone(DEFAULT_DB.products),
      resources: Array.isArray(saved.resources)
        ? saved.resources
        : clone(DEFAULT_DB.resources),
      sessions: Array.isArray(saved.sessions) ? saved.sessions : [],
      pending: Array.isArray(saved.pending) ? saved.pending : [],
      orders: Array.isArray(saved.orders) ? saved.orders : [],
      dayArchive: saved.dayArchive && typeof saved.dayArchive === "object" ? saved.dayArchive : {},
      dayState: saved.dayState || { activeDay: "" },
      stockHistory: Array.isArray(saved.stockHistory) ? saved.stockHistory : [],
      nextOrder: Number(saved.nextOrder) || 1
    };
  } catch {
    return clone(DEFAULT_DB);
  }
}

function isOwner() {
  return currentUser?.role === "owner";
}

function getResource(id) {
  return db.resources.find(resource => resource.id === id);
}

function getSession(id) {
  return db.sessions.find(session => session.id === id);
}

function activeSession(resourceId) {
  return db.sessions.find(session =>
    session.resourceId === resourceId && !session.endedAt
  );
}

function getHourlyPrice(resource) {
  if (resource.type === "room") {
    return resource.console === "PS5"
      ? Number(db.settings.ps5)
      : Number(db.settings.ps4);
  }

  if (resource.type === "billiard") {
    return Number(db.settings.billiard);
  }

  return Number(db.settings.ping);
}

function getGamePrice(resource) {
  if (resource.type === "billiard") {
    return Number(db.settings.billiardGame);
  }

  if (resource.type === "ping") {
    return Number(db.settings.pingGame);
  }

  return 0;
}

/* ========================================
   SESSION TIME CALCULATIONS
======================================== */

function elapsedMilliseconds(session, now = Date.now()) {
  const endpoint = session.pausedAt || now;

  return Math.max(
    0,
    endpoint - session.startedAt - (session.pausedTotal || 0)
  );
}

function elapsedMinutes(session) {
  return elapsedMilliseconds(session) / 60000;
}

function getSessionPrice(session) {
  const resource = getResource(session.resourceId);
  if (!resource) return 0;

  // Game-based sessions: count only completed games
  if (session.mode === "games") {
    return (session.gamesPlayed || 0) * session.gamePrice;
  }

  // Fixed booking: agreed price is saved at session start
  if (session.booking === "fixed") {
    return Number(session.fixedPrice) || 0;
  }

  // Open time: minimum one hour, then charge each started hour
  const mins = elapsedMinutes(session);
  const hours = Math.max(1, Math.ceil(mins / 60));

  return hours * Number(session.hourPrice);
}

/* ========================================
   LOGIN
======================================== */

function init() {
  // Bind login first, so the form remains usable if another optional
  // interface element is missing or a non-critical startup step fails.
  const loginForm = $("loginForm");
  if (loginForm && !loginForm.dataset.loginBound) {
    loginForm.addEventListener("submit", event => {
      event.preventDefault();
      login();
    });
    loginForm.dataset.loginBound = "true";
  }

  try {
    applyTheme(localStorage.getItem(THEME_KEY) || "dark");
  } catch {
    applyTheme("dark");
  }

  try {
    ensureActiveDay();
  } catch (error) {
    console.error("Mix Cafe day initialization error:", error);
  }

  try {
    bindEvents();
  } catch (error) {
    console.error("Mix Cafe event binding error:", error);
  }

  updateClock();

  if (!timerInterval) {
    timerInterval = setInterval(() => {
      updateClock();
      if (currentUser) updateSessionTimers();
    }, 1000);
  }

  let stored = null;
  try {
    stored = sessionStorage.getItem(LOGIN_KEY);
  } catch {
    stored = null;
  }

  if (stored) {
    try {
      const user = JSON.parse(stored);
      if (user.role === "owner" || user.role === "cashier") {
        enterApp(user);
      }
    } catch {
      try { sessionStorage.removeItem(LOGIN_KEY); } catch {}
    }
  }
}

const LOGIN_JOKES = [
  "مش هتعرف تدخل السيستم يا لص يا حرامي 😎",
  "الباسورد غلط يا نجم… الباب مقفول بالمفتاح 😂",
  "محاولة لطيفة، بس السيستم مش بالساهل يا حبيبنا 🤨",
  "إنت داخل تجرب حظك ولا إيه؟ الباسورد غلط 😅",
  "يا باشا دي مش كلمة السر… ارجع جرّب تاني 😂",
  "ممنوع الدخول للمتطفلين… حاول تفتكر الباسورد يا لص 😜",
  "السيستم قالك لأ! راجع بيانات الدخول يا كبير 🙅‍♂️",
  "قربت؟ لأ برضه 😆 اكتب الباسورد الصح",
  "مش هتدخل بالحب يا معلم… لازم الباسورد 😁",
  "تم كشف محاولة اقتحام كافيه ميكس… بهزر، بس الباسورد غلط 😂"
];

let loginJokeIndex = -1;

function login() {
  const usernameField = $("loginUsername");
  const passwordField = $("loginPassword");
  const errorField = $("loginError");

  if (!usernameField || !passwordField || !errorField) return;

  const username = usernameField.value.trim();
  const password = passwordField.value;

  errorField.textContent = "";
  errorField.classList.remove("login-error-shake");

  // The demo credentials always remain available, even if old browser
  // storage contains edited or malformed credentials.
  const owner = db.credentials?.owner || DEFAULT_DB.credentials.owner;
  const cashier = db.credentials?.cashier || DEFAULT_DB.credentials.cashier;

  const isOwnerLogin =
    (username === owner.username && password === owner.password) ||
    (username === DEFAULT_DB.credentials.owner.username &&
      password === DEFAULT_DB.credentials.owner.password);

  const isCashierLogin =
    (username === cashier.username && password === cashier.password) ||
    (username === DEFAULT_DB.credentials.cashier.username &&
      password === DEFAULT_DB.credentials.cashier.password);

  if (isOwnerLogin) {
    enterApp({ username, role: "owner" });
    return;
  }

  if (isCashierLogin) {
    enterApp({ username, role: "cashier" });
    return;
  }

  loginJokeIndex = (loginJokeIndex + 1) % LOGIN_JOKES.length;
  errorField.textContent = LOGIN_JOKES[loginJokeIndex];
  passwordField.value = "";
  passwordField.focus();

  // Re-trigger the small shake animation each failed attempt.
  void errorField.offsetWidth;
  errorField.classList.add("login-error-shake");
}

function enterApp(user) {
  currentUser = user;
  try {
    sessionStorage.setItem(LOGIN_KEY, JSON.stringify(user));
  } catch (error) {
    console.warn("Session storage unavailable:", error);
  }

  $("loginScreen").classList.add("hidden");
  $("app").classList.remove("hidden");

  $("userName").textContent = user.username;
  $("userRole").textContent = isOwner() ? "الأونر" : "الكاشير";

  document.querySelectorAll(".owner-only").forEach(element => {
    element.classList.toggle("hidden", !isOwner());
  });

  document.querySelectorAll(".owner-page").forEach(element => {
    element.classList.toggle("hidden", !isOwner());
  });

  navigate("dashboard");
  renderAll();
}

function logout() {
  sessionStorage.removeItem(LOGIN_KEY);

  currentUser = null;
  cart = [];
  cartPendingId = null;

  $("app").classList.add("hidden");
  $("loginScreen").classList.remove("hidden");
  $("loginPassword").value = "";
  $("loginError").textContent = "";
}

/* ========================================
   NAVIGATION
======================================== */

function navigate(page) {
  const ownerPages = ["products", "inventory", "reports", "settings", "archive"];

  if (!isOwner() && ownerPages.includes(page)) {
    page = "dashboard";
  }

  document.querySelectorAll(".page").forEach(element => {
    element.classList.toggle("active", element.id === page);
  });

  document.querySelectorAll(".nav-link").forEach(element => {
    element.classList.toggle("active", element.dataset.page === page);
  });

  const nav = document.querySelector(`[data-page="${page}"]`);
  const title = nav?.querySelector("span")?.textContent;

  $("pageTitle").textContent = title || "Mix Cafe";

  document.body.classList.remove("sidebar-open");

  renderPage(page);
}

function renderPage(page) {
  switch (page) {
    case "dashboard":
      renderDashboard();
      break;
    case "pos":
      renderProducts();
      renderCart();
      break;
    case "pending":
      renderPending();
      break;
    case "rooms":
      renderRooms();
      break;
    case "games":
      renderGames();
      break;
    case "sessions":
      renderSessions();
      break;
    case "orders":
      renderOrders();
      break;
    case "products":
      renderProductsTable();
      break;
    case "inventory":
      renderInventory();
      break;
    case "reports":
      renderReports();
      break;
    case "settings":
      renderSettings();
      break;
    case "archive":
      renderArchive();
      break;
  }
}/* ========================================
   THEME
======================================== */

function applyTheme(theme) {
  document.body.classList.toggle("light", theme === "light");
  localStorage.setItem(THEME_KEY, theme);

  if ($("themeToggle")) {
    $("themeToggle").textContent = theme === "light" ? "☾" : "☀";
  }
}

function toggleTheme() {
  applyTheme(
    document.body.classList.contains("light")
      ? "dark"
      : "light"
  );
}

/* ========================================
   CLOCK
======================================== */

function updateClock() {
  const now = new Date();

  $("clock").textContent = now.toLocaleTimeString("ar-EG");

  $("currentDate").textContent = now.toLocaleDateString("ar-EG", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

/* ========================================
   TIME-ONLY NOTIFICATIONS
======================================== */

function showToast(message, type = "warning", title = "تنبيه الوقت") {
  const container = $("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;

  toast.innerHTML = `
    <strong>${safeText(title)}</strong>
    <div>${safeText(message)}</div>
  `;

  container.appendChild(toast);

  const timer = setTimeout(() => {
    toast.remove();
    toastTimers.delete(timer);
  }, 60000);

  toastTimers.add(timer);

  notificationHistory.unshift({
    id: uid("notification"),
    title,
    message,
    type,
    date: Date.now()
  });

  notificationHistory = notificationHistory.slice(0, 20);
  renderNotifications();
}

function renderNotifications() {
  const list = $("notificationList");

  if (!list) return;

  if (!notificationHistory.length) {
    list.innerHTML = `<div class="empty-state">لا توجد تنبيهات وقت</div>`;
  } else {
    list.innerHTML = notificationHistory.map(item => `
      <div class="notification-item">
        <strong>${safeText(item.title)}</strong>
        <div>${safeText(item.message)}</div>
        <small class="muted">${formatDate(item.date)}</small>
      </div>
    `).join("");
  }

  $("notificationCount").classList.toggle(
    "hidden",
    notificationHistory.length === 0
  );
}

function clearNotifications() {
  notificationHistory = [];
  renderNotifications();
  $("notificationCenter").classList.add("hidden");
}

/* ========================================
   TIMER ALERTS
   Only:
   1. Fixed booking expiry
   2. Open booking hourly reminder
======================================== */

function updateSessionTimers() {
  if (!currentUser) return;
  ensureActiveDay();

  const now = Date.now();
  let changed = false;

  db.sessions.forEach(session => {
    if (session.endedAt || session.pausedAt) return;

    const resource = getResource(session.resourceId);
    if (!resource) return;

    const elapsed = elapsedMilliseconds(session, now);

    // Fixed booking: one alert at expiry
    if (
      session.booking === "fixed" &&
      session.mode === "time"
    ) {
      const bookingMs = session.fixedMinutes * 60000;

      if (elapsed >= bookingMs && !session.alertedEnd) {
        session.alertedEnd = true;
        changed = true;

        showToast(
          `انتهى وقت ${resource.name}${session.customer ? " - " + session.customer : ""}`,
          "warning",
          "انتهاء الحجز"
        );
      }
    }

    // Open booking: alert once for every completed hour
    if (
      session.booking === "open" &&
      session.mode === "time"
    ) {
      const completedHours = Math.floor(elapsed / 3600000);
      const alreadyNotified = Number(session.openHoursNotified || 0);

      if (completedHours > alreadyNotified) {
        session.openHoursNotified = completedHours;
        changed = true;

        showToast(
          `عدّى ${completedHours} ${completedHours === 1 ? "ساعة" : "ساعات"} على ${resource.name}${session.customer ? " - " + session.customer : ""}`,
          "warning",
          "تذكير الوقت المفتوح"
        );
      }
    }
  });

  if (changed) saveDB();

  // Refresh only the visible page, not every page
  renderTick++;

  if (renderTick >= 1) {
    renderTick = 0;

    const page = document.querySelector(".page.active")?.id;

    if (page === "rooms") renderRooms();
    else if (page === "games") renderGames();
    else if (page === "sessions") renderSessions();
    else if (page === "dashboard") renderDashboard();
  }
}

/* ========================================
   RENDER
======================================== */

function renderAll() {
  renderDashboard();
  renderProducts();
  renderCart();
  renderPending();
  renderRooms();
  renderGames();
  renderSessions();
  renderOrders();

  if (isOwner()) {
    renderProductsTable();
    renderInventory();
    renderReports();
    renderSettings();
  }

  updateSessionSelect();
}

function renderDashboard() {
  const today = todayKey();

  const ordersToday = db.orders.filter(
    order => todayKey(order.date) === today
  );

  const sales = ordersToday.reduce(
    (sum, order) => sum + Number(order.total || 0),
    0
  );

  const rooms = db.resources.filter(r => r.type === "room");
  const games = db.resources.filter(r => r.type !== "room");

  $("statSales").textContent = money(sales);

  $("statRooms").textContent = rooms.filter(
    r => !activeSession(r.id)
  ).length;

  $("statGames").textContent = games.filter(
    r => !activeSession(r.id)
  ).length;

  $("statPending").textContent = db.pending.length;
  $("pendingBadge").textContent = db.pending.length;

  $("dashboardRooms").innerHTML = rooms.map(renderResourceCard).join("");

  $("recentOrders").innerHTML = ordersToday
    .slice(-5)
    .reverse()
    .map(order => `
      <div class="cart-item">
        <div class="cart-item-info">
          <strong>فاتورة #${order.id}</strong>
          <small>${safeText(order.title)} · ${formatDate(order.date)}</small>
        </div>
        <strong>${money(order.total)}</strong>
      </div>
    `).join("") || `<div class="empty-state">لا توجد فواتير اليوم</div>`;

  $("dashboardPending").innerHTML = db.pending
    .slice(0, 5)
    .map(order => `
      <div class="cart-item">
        <div class="cart-item-info">
          <strong>${safeText(order.title)}</strong>
          <small>${order.items.length} أصناف</small>
        </div>
        <strong>${money(order.total)}</strong>
      </div>
    `).join("") || `<div class="empty-state">لا توجد طلبات معلقة</div>`;
}

/* ========================================
   PRODUCT / POS
======================================== */

function getProduct(id) {
  return db.products.find(product => product.id === id);
}

function renderProducts() {
  const tabs = $("categoryTabs");

  tabs.innerHTML = CATEGORIES.map(category => `
    <button
      class="category-tab ${category === activeCategory ? "active" : ""}"
      data-category="${safeText(category)}">
      ${safeText(category)}
    </button>
  `).join("");

  const search = $("productSearch").value.trim().toLowerCase();
    const filtered = db.products.filter(product => {
    const categoryMatch =
      activeCategory === "الكل" ||
      product.category === activeCategory;

    const searchMatch =
      product.name.toLowerCase().includes(search);

    return categoryMatch && searchMatch;
  });

  $("productsGrid").innerHTML = filtered.map(product => `
    <button
      class="product-card"
      data-add-product="${product.id}"
      ${product.stock <= 0 ? "disabled" : ""}>

      <strong>${safeText(product.name)}</strong>
      <span class="product-price">${money(product.price)}</span>
      <small>المتاح: ${product.stock}</small>
    </button>
  `).join("") || `<div class="empty-state">لا توجد منتجات</div>`;
}

function addToCart(productId) {
  const product = getProduct(productId);

  if (!product || product.stock <= 0) {
    return;
  }

  const existing = cart.find(item => item.productId === productId);

  if (existing) {
    if (existing.qty >= product.stock) return;
    existing.qty++;
  } else {
    cart.push({
      productId: product.id,
      name: product.name,
      price: Number(product.price),
      qty: 1
    });
  }

  renderCart();
}

function totalCart() {
  return cart.reduce(
    (sum, item) => sum + item.price * item.qty,
    0
  );
}

function renderCart() {
  $("cartItems").innerHTML = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-info">
        <strong>${safeText(item.name)}</strong>
        <small>${money(item.price)} × ${item.qty}</small>
      </div>

      <div class="quantity-controls">
        <button data-cart-plus="${item.productId}">+</button>
        <span>${item.qty}</span>
        <button data-cart-minus="${item.productId}">−</button>
      </div>
    </div>
  `).join("") || `<div class="empty-state">الطلب فارغ</div>`;

  $("cartTotal").textContent = money(totalCart());

  $("cartModeLabel").textContent = cartPendingId
    ? "تعديل طلب معلق"
    : "طلب جديد";
}

function changeCartQuantity(productId, amount) {
  const item = cart.find(i => i.productId === productId);
  const product = getProduct(productId);

  if (!item || !product) return;

  if (amount > 0 && item.qty >= product.stock) return;

  item.qty += amount;

  if (item.qty <= 0) {
    cart = cart.filter(i => i.productId !== productId);
  }

  renderCart();
}

function clearCart() {
  cart = [];
  cartPendingId = null;

  $("orderTitle").value = "";
  $("orderSession").value = "";

  renderCart();
}

function newOrder() {
  clearCart();
}

/* ========================================
   PENDING ORDERS
======================================== */

function savePending() {
  if (!cart.length) return;

  const title = $("orderTitle").value.trim() || "طلب بدون اسم";

  if (cartPendingId) {
    const existing = db.pending.find(p => p.id === cartPendingId);

    if (existing) {
      existing.title = title;
      existing.items = clone(cart);
      existing.total = totalCart();
      existing.updatedAt = Date.now();
    }
  } else {
    db.pending.push({
      id: uid("pending"),
      title,
      items: clone(cart),
      total: totalCart(),
      sessionId: $("orderSession").value || null,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  }

  saveDB();
  clearCart();
  renderAll();
}

function editPending(id) {
  const order = db.pending.find(p => p.id === id);
  if (!order) return;

  cart = clone(order.items);
  cartPendingId = order.id;

  $("orderTitle").value = order.title;
  $("orderSession").value = order.sessionId || "";

  navigate("pos");
  renderCart();
}

function removePending(id) {
  if (!confirm("حذف الطلب المعلق؟")) return;

  db.pending = db.pending.filter(p => p.id !== id);

  saveDB();
  renderAll();
}

function renderPending() {
  const search = $("pendingSearch").value.trim().toLowerCase();

  const list = db.pending.filter(order =>
    order.title.toLowerCase().includes(search)
  );

  $("pendingCount").textContent = `${db.pending.length} طلب`;
  $("pendingBadge").textContent = db.pending.length;

  $("pendingGrid").innerHTML = list.map(order => `
    <article class="pending-card">
      <h4>${safeText(order.title)}</h4>

      <div class="muted small-text">
        ${order.items.length} أصناف · ${formatDate(order.createdAt)}
      </div>

      <div class="pending-total">${money(order.total)}</div>

      <div class="pending-actions">
        <button class="btn btn-outline" data-edit-pending="${order.id}">تعديل</button>
        <button class="btn gold-btn" data-settle-pending="${order.id}">دفع</button>
        <button class="btn btn-danger-outline" data-delete-pending="${order.id}">حذف</button>
      </div>
    </article>
  `).join("") || `<div class="empty-state">لا توجد طلبات معلقة</div>`;
}function settlePending(id) {
  const order = db.pending.find(p => p.id === id);
  if (!order) return;

  for (const item of order.items) {
    const product = getProduct(item.productId);

    if (!product || product.stock < item.qty) {
      alert(`المخزون غير كافي للمنتج: ${item.name}`);
      return;
    }
  }

  order.items.forEach(item => {
    const product = getProduct(item.productId);
    product.stock -= item.qty;
  });

  createOrder(order.title, order.items, order.total, "طلب معلق");

  db.pending = db.pending.filter(p => p.id !== id);

  saveDB();
  renderAll();
}

/* ========================================
   CHECKOUT / ORDERS
======================================== */

function createOrder(title, items, total, source) {
  const order = {
    id: db.nextOrder++,
    title,
    items: clone(items),
    total: Number(total) || 0,
    source,
    date: Date.now(),
    cashier: currentUser?.username || ""
  };

  db.orders.push(order);
  return order;
}

function checkout() {
  if (!cart.length) return;

  for (const item of cart) {
    const product = getProduct(item.productId);

    if (!product || product.stock < item.qty) {
      alert(`المخزون غير كافي للمنتج: ${item.name}`);
      return;
    }
  }

  cart.forEach(item => {
    const product = getProduct(item.productId);
    product.stock -= item.qty;
  });

  createOrder(
    $("orderTitle").value.trim() || "طلب كاشير",
    cart,
    totalCart(),
    "كاشير"
  );

  saveDB();
  clearCart();
  renderAll();
}

/* ========================================
   SESSION BOOKING MODAL
======================================== */

function openSessionModal(resourceId) {
  const resource = getResource(resourceId);

  if (!resource || activeSession(resourceId)) return;

  selectedResource = resource;

  $("sessionResourceId").value = resource.id;
  $("sessionResourceName").value = resource.name;
  $("sessionCustomer").value = "";
  $("sessionNotes").value = "";

  $("sessionDuration").value = "60";
  $("customDuration").value = "60";
  $("gameCount").value = "1";
  $("gameMode").value = "time";

  document.querySelector(
    'input[name="bookingType"][value="fixed"]'
  ).checked = true;

  $("fixedBookingFields").classList.remove("hidden");
  $("customDurationBox").classList.add("hidden");

  $("gameBookingFields").classList.toggle(
    "hidden",
    resource.type === "room"
  );

  $("gameCountBox").classList.add("hidden");

  const hourPrice = getHourlyPrice(resource);
  const gamePrice = getGamePrice(resource);

  $("sessionPriceHint").textContent =
    resource.type === "room"
      ? `سعر الساعة: ${money(hourPrice)}`
      : `سعر الساعة: ${money(hourPrice)} · سعر الجيم: ${money(gamePrice)}`;

  $("sessionModalTitle").textContent = `بدء ${resource.name}`;

  $("sessionModal").classList.remove("hidden");
}

function selectedBookingType() {
  return document.querySelector(
    'input[name="bookingType"]:checked'
  )?.value || "fixed";
}

function startSession() {
  const resource = selectedResource;

  if (!resource || activeSession(resource.id)) return;

  const booking = selectedBookingType();

  let mode = "time";
  let durationMinutes = 0;
  let gamesTarget = 0;

  if (
    resource.type !== "room" &&
    $("gameMode").value === "games"
  ) {
    mode = "games";
    gamesTarget = Math.max(
      1,
      Number($("gameCount").value) || 1
    );
  }

  if (booking === "fixed" && mode === "time") {
    durationMinutes = $("sessionDuration").value === "custom"
      ? Math.max(1, Number($("customDuration").value) || 60)
      : Math.max(1, Number($("sessionDuration").value) || 60);
  }

  const hourlyPrice = getHourlyPrice(resource);
  const gamePrice = getGamePrice(resource);

  // Fixed booking price is prorated by exact duration
  const fixedPrice = booking === "fixed" && mode === "time"
    ? Math.ceil((durationMinutes / 60) * hourlyPrice)
    : 0;

  const session = {
    id: uid("session"),
    resourceId: resource.id,

    customer: $("sessionCustomer").value.trim(),
    notes: $("sessionNotes").value.trim(),

    booking,
    mode,

    startedAt: Date.now(),
    pausedAt: null,
    pausedTotal: 0,
    endedAt: null,

    // Prices are locked at start
    hourPrice: hourlyPrice,
    gamePrice,

    fixedMinutes: durationMinutes,
    fixedPrice,

    gamesTarget,
    gamesPlayed: 0,

    alertedEnd: false,
    openHoursNotified: 0
  };

  db.sessions.push(session);

  saveDB();

  $("sessionModal").classList.add("hidden");

  renderAll();
}/* ========================================
   SESSION PAUSE / RESUME / EXTEND
======================================== */

function pauseSession(id) {
  const session = getSession(id);

  if (!session || session.pausedAt || session.endedAt) return;

  session.pausedAt = Date.now();

  saveDB();
  renderAll();
}

function resumeSession(id) {
  const session = getSession(id);

  if (!session || !session.pausedAt || session.endedAt) return;

  session.pausedTotal += Date.now() - session.pausedAt;
  session.pausedAt = null;

  saveDB();
  renderAll();
}

function extendSession(id) {
  const session = getSession(id);

  if (!session || session.endedAt) return;

  if (session.booking === "fixed" && session.mode === "time") {
    session.fixedMinutes += 60;
    session.fixedPrice += session.hourPrice;

    // Reset expiry alert so new extended expiry can alert
    session.alertedEnd = false;

    saveDB();
    renderAll();
    return;
  }

  if (session.mode === "games") {
    session.gamesTarget++;

    saveDB();
    renderAll();
  }
}

function addGame(id) {
  const session = getSession(id);

  if (!session || session.mode !== "games" || session.endedAt) return;

  session.gamesPlayed++;

  saveDB();
  renderAll();
}

/* ========================================
   END SESSION / BILL
======================================== */

function endSession(id) {
  const session = getSession(id);

  if (!session || session.endedAt) return;

  const resource = getResource(session.resourceId);
  const total = getSessionPrice(session);
  const elapsed = elapsedMilliseconds(session);

  const durationText = session.mode === "games"
    ? `${session.gamesPlayed} جيم`
    : formatDuration(elapsed / 1000);

  session.endedAt = Date.now();
  session.finalPrice = total;

  createOrder(
    `${resource.name}${session.customer ? " - " + session.customer : ""}`,
    [{
      productId: session.id,
      name: `جلسة ${resource.name} (${durationText})`,
      qty: 1,
      price: total
    }],
    total,
    "جلسة"
  );

  saveDB();
  renderAll();
}

/* ========================================
   RESOURCE CARDS
======================================== */

function renderResourceCard(resource) {
  const session = activeSession(resource.id);

  if (!session) {
    return `
      <article class="resource-card available">
        <div class="resource-top">
          <h4>${safeText(resource.name)}</h4>
          <span class="status available">متاحة</span>
        </div>

        <div class="resource-meta">
          سعر الساعة: ${money(getHourlyPrice(resource))}
        </div>

        ${resource.type !== "room" ? `
          <div class="resource-meta">
            سعر الجيم: ${money(getGamePrice(resource))}
          </div>
        ` : ""}

        <div class="resource-actions">
          <button class="btn gold-btn" data-start-session="${resource.id}">
            بدء حجز
          </button>
        </div>
      </article>
    `;
  }

  const elapsed = elapsedMilliseconds(session);

  const fixed = session.booking === "fixed" && session.mode === "time";

  const remaining = fixed
    ? Math.max(0, session.fixedMinutes * 60000 - elapsed)
    : elapsed;

  const timer = formatDuration(remaining / 1000);

  const status = session.pausedAt
    ? "متوقفة مؤقتًا"
    : session.booking === "open"
      ? "وقت مفتوح"
      : session.mode === "games"
        ? "جيمات"
        : "حجز ثابت";

  const price = getSessionPrice(session);

  return `
    <article class="resource-card occupied">
      <div class="resource-top">
        <h4>${safeText(resource.name)}</h4>
        <span class="status occupied">${status}</span>
      </div>

      <div class="resource-meta">
        ${session.customer
          ? `العميل: ${safeText(session.customer)}`
          : "بدون اسم عميل"}
      </div>

      ${session.notes ? `
        <div class="resource-meta">
          ملاحظات: ${safeText(session.notes)}
        </div>
      ` : ""}

      <div class="resource-timer ${fixed && remaining <= 300000 ? "timer-warning" : ""}">
        ${timer}
      </div>

      <div class="resource-meta">
        ${fixed
          ? `الوقت المتبقي · ${session.fixedMinutes} دقيقة`
          : session.mode === "games"
            ? `${session.gamesPlayed} من ${session.gamesTarget} جيم`
            : "الوقت المنقضي"}
      </div>

      <div class="resource-meta">
        الحساب الحالي: ${money(price)}
      </div>

      <div class="resource-actions">
        ${session.pausedAt ? `
          <button class="btn gold-btn" data-resume-session="${session.id}">
            استكمال
          </button>
        ` : `
          <button class="btn btn-outline" data-pause-session="${session.id}">
            إيقاف مؤقت
          </button>
        `}

        ${session.mode === "games" ? `
          <button class="btn btn-outline" data-add-game="${session.id}">
            إضافة جيم
          </button>
        ` : ""}

        ${fixed ? `
          <button class="btn btn-outline" data-extend-session="${session.id}">
            تمديد ساعة
          </button>
        ` : session.mode === "games" ? `
          <button class="btn btn-outline" data-extend-session="${session.id}">
            إضافة جيم للاتفاق
          </button>
        ` : ""}

        <button class="btn btn-danger-outline" data-end-session="${session.id}">
          إنهاء وحساب
        </button>
      </div>
    </article>
  `;
}function renderRooms() {
  const rooms = db.resources.filter(r => r.type === "room");

  $("roomsGrid").innerHTML = rooms.map(renderResourceCard).join("");
}

function renderGames() {
  const billiards = db.resources.filter(r => r.type === "billiard");
  const ping = db.resources.filter(r => r.type === "ping");

  $("billiardGrid").innerHTML = billiards.map(renderResourceCard).join("");
  $("pingGrid").innerHTML = ping.map(renderResourceCard).join("");
}

function renderSessions() {
  const active = db.sessions.filter(session => !session.endedAt);

  $("sessionsGrid").innerHTML = active.map(session => {
    const resource = getResource(session.resourceId);
    return resource ? renderResourceCard(resource) : "";
  }).join("") || `<div class="empty-state">لا توجد جلسات نشطة</div>`;
}

/* ========================================
   ORDER HISTORY
======================================== */

function renderOrders() {
  const search = $("ordersSearch").value.trim().toLowerCase();

  const list = [...db.orders]
    .reverse()
    .filter(order =>
      String(order.id).includes(search) ||
      order.title.toLowerCase().includes(search)
    );

  $("ordersTable").innerHTML = list.map(order => `
    <tr>
      <td>#${order.id}</td>
      <td>${safeText(order.title)}</td>
      <td>${safeText(order.source || "كاشير")}</td>
      <td><strong>${money(order.total)}</strong></td>
      <td>${formatDate(order.date)}</td>
      <td><button class="btn btn-outline" data-receipt="${order.id}">عرض</button></td>
    </tr>
  `).join("") || `<tr><td colspan="6" class="empty-state">لا توجد فواتير</td></tr>`;
}

function showReceipt(id) {
  const order = db.orders.find(o => String(o.id) === String(id));
  if (!order) return;

  $("receiptContent").innerHTML = `
    <div style="text-align:center">
      <h2>MIX CAFE</h2>
      <p>فاتورة رقم #${order.id}</p>
      <p>${formatDate(order.date)}</p>
    </div>

    <hr>

    <p><strong>الطلب:</strong> ${safeText(order.title)}</p>

    ${order.items.map(item => `
      <div style="display:flex;justify-content:space-between;gap:10px">
        <span>${safeText(item.name)} × ${item.qty}</span>
        <strong>${money(item.price * item.qty)}</strong>
      </div>
    `).join("")}

    <hr>

    <h3>الإجمالي: ${money(order.total)}</h3>
    <p class="muted">المصدر: ${safeText(order.source)}</p>
  `;

  $("receiptModal").classList.remove("hidden");
}

/* ========================================
   OWNER PRODUCTS
======================================== */

function stockState(product) {
  if (product.stock <= 0) return "out";
  if (product.stock <= product.low) return "low";
  return "good";
}

function stockBadge(product) {
  const status = stockState(product);

  if (status === "out") {
    return `<span class="status busy">نفد</span>`;
  }

  if (status === "low") {
    return `<span class="status paused">قرب يخلص</span>`;
  }

  return `<span class="status available">جيد</span>`;
}

function renderProductsTable() {
  if (!isOwner()) return;

  $("productsTable").innerHTML = db.products.map(product => `
    <tr>
      <td>${safeText(product.name)}</td>
      <td>${safeText(product.category)}</td>
      <td>${money(product.price)}</td>
      <td>${product.stock}</td>
      <td>${stockBadge(product)}</td>
      <td>
        <button class="btn btn-outline" data-edit-product="${product.id}">تعديل</button>
        <button class="btn btn-danger-outline" data-delete-product="${product.id}">حذف</button>
      </td>
    </tr>
  `).join("");
}

function openProductModal(id = "") {
  const product = getProduct(id);

  $("editProductId").value = product?.id || "";
  $("productModalTitle").textContent = product ? "تعديل منتج" : "إضافة منتج";

  $("newProductName").value = product?.name || "";
  $("newProductCategory").value = product?.category || "مشروبات ساخنة";
  $("newProductPrice").value = product?.price ?? "";
  $("newProductStock").value = product?.stock ?? "";
  $("newProductLowStock").value = product?.low ?? 5;

  $("productModal").classList.remove("hidden");
}

function saveProduct() {
  const id = $("editProductId").value;
  const name = $("newProductName").value.trim();
  const category = $("newProductCategory").value;
  const price = Math.max(0, Number($("newProductPrice").value) || 0);
  const stock = Math.max(0, Number($("newProductStock").value) || 0);
  const low = Math.max(0, Number($("newProductLowStock").value) || 0);

  if (!name) {
    alert("اكتب اسم المنتج");
    return;
  }

  if (id) {
    const product = getProduct(id);

    if (product) {
      Object.assign(product, {
        name,
        category,
        price,
        stock,
        low
      });
    }
  } else {
    db.products.push({
      id: uid("product"),
      name,
      category,
      price,
      stock,
      low
    });
  }

  saveDB();

  $("productModal").classList.add("hidden");
  renderAll();
}

function deleteProduct(id) {
  if (!confirm("هل تريد حذف المنتج؟")) return;

  db.products = db.products.filter(product => product.id !== id);

  saveDB();
  renderAll();
}/* ========================================
   INVENTORY
======================================== */

function renderInventory() {
  if (!isOwner()) return;

  $("inventoryGrid").innerHTML = db.products.map(product => {
    const status = stockState(product);

    const className =
      status === "good"
        ? "stock-good"
        : status === "low"
          ? "stock-low"
          : "stock-out";

    const label =
      status === "good"
        ? "مخزون جيد"
        : status === "low"
          ? "قرب يخلص"
          : "نفد المخزون";

    return `
      <article class="inventory-card">
        <div class="stock-indicator">
          <span class="stock-light ${className}"></span>
          <span>${label}</span>
        </div>

        <strong>${safeText(product.name)}</strong>

        <div class="stock-number">${product.stock} قطعة</div>

        <div class="resource-meta">
          حد التنبيه: ${product.low}
        </div>

        <div class="stock-adjust">
          <input
            type="number"
            min="1"
            id="stockInput_${product.id}"
            placeholder="الكمية">

          <button class="btn gold-btn" data-stock-add="${product.id}">
            إضافة
          </button>

          <button class="btn danger-outline" data-stock-remove="${product.id}">
            خصم
          </button>
        </div>
      </article>
    `;
  }).join("");
}

function adjustStock(id, direction) {
  const product = getProduct(id);
  const input = $(`stockInput_${id}`);
  const amount = Math.max(0, Number(input?.value) || 0);

  if (!product || amount <= 0) return;

  if (direction < 0 && amount > product.stock) {
    alert("الكمية أكبر من المخزون الحالي");
    return;
  }

  product.stock += amount * direction;

  saveDB();
  renderAll();
}

/* ========================================
   REPORTS
======================================== */

function renderReports() {
  if (!isOwner()) return;

  const today = todayKey();

  const orders = db.orders.filter(
    order => todayKey(order.date) === today
  );

  const total = orders.reduce(
    (sum, order) => sum + order.total,
    0
  );

  const sessionOrders = orders.filter(order => order.source === "جلسة");
  const sessionSales = sessionOrders.reduce((sum, order) => sum + order.total, 0);
  const otherSales = total - sessionSales;

  $("reportSales").textContent = money(total);
  $("reportOrders").textContent = orders.length;
  $("reportGames").textContent = sessionOrders.length;
  $("reportPending").textContent = db.pending.length;

  $("salesBreakdown").innerHTML = `
    <div class="cart-item">
      <span>طلبات الكاشير والطلبات</span>
      <strong>${money(otherSales)}</strong>
    </div>

    <div class="cart-item">
      <span>الجلسات</span>
      <strong>${money(sessionSales)}</strong>
    </div>

    <div class="cart-item">
      <span>إجمالي اليوم</span>
      <strong>${money(total)}</strong>
    </div>
  `;
}

/* ========================================
   SETTINGS / OWNER CREDENTIALS
======================================== */

function renderSettings() {
  if (!isOwner()) return;

  $("pricePS4").value = db.settings.ps4;
  $("pricePS5").value = db.settings.ps5;
  $("priceBilliard").value = db.settings.billiard;
  $("pricePing").value = db.settings.ping;
  $("gamePriceBilliard").value = db.settings.billiardGame;
  $("gamePricePing").value = db.settings.pingGame;
}

function saveSettings() {
  db.settings.ps4 = Math.max(0, Number($("pricePS4").value) || 0);
  db.settings.ps5 = Math.max(0, Number($("pricePS5").value) || 0);
  db.settings.billiard = Math.max(0, Number($("priceBilliard").value) || 0);
  db.settings.ping = Math.max(0, Number($("pricePing").value) || 0);
  db.settings.billiardGame = Math.max(0, Number($("gamePriceBilliard").value) || 0);
  db.settings.pingGame = Math.max(0, Number($("gamePricePing").value) || 0);

  saveDB();
  renderAll();
}

function changeCredentials() {
  const currentPassword = $("currentPassword").value;
  const username = $("newUsername").value.trim();
  const password = $("newPassword").value;
  const confirmation = $("confirmPassword").value;
  const message = $("credentialsMessage");

  message.textContent = "";
  message.style.color = "";

  if (currentPassword !== db.credentials.owner.password) {
    message.textContent = "كلمة المرور الحالية غير صحيحة";
    message.style.color = "var(--red)";
    return;
  }

  if (!username && !password) {
    message.textContent = "اكتب اسم المستخدم أو كلمة المرور الجديدة";
    message.style.color = "var(--red)";
    return;
  }

  if (username && username.length < 3) {
    message.textContent = "اسم المستخدم 3 أحرف على الأقل";
    message.style.color = "var(--red)";
    return;
  }

  if (username && username === db.credentials.cashier.username) {
    message.textContent = "اسم المستخدم مستخدم لحساب الكاشير";
    message.style.color = "var(--red)";
    return;
  }

  if (password && password.length < 6) {
    message.textContent = "كلمة المرور الجديدة 6 أحرف على الأقل";
    message.style.color = "var(--red)";
    return;
  }

  if (password !== confirmation) {
    message.textContent = "تأكيد كلمة المرور غير متطابق";
    message.style.color = "var(--red)";
    return;
  }

  if (username) db.credentials.owner.username = username;
  if (password) db.credentials.owner.password = password;

  saveDB();

  message.textContent = "تم تحديث الحساب. سيتم تسجيل خروجك.";
  message.style.color = "var(--green)";

  setTimeout(logout, 1200);
}

function resetDemo() {
  if (!isOwner()) return;

  if (!confirm("إعادة كل بيانات الديمو إلى البداية؟")) return;

  db = clone(DEFAULT_DB);
  saveDB();

  cart = [];
  cartPendingId = null;
  notificationHistory = [];

  renderAll();
}/* ========================================
   SESSION SELECT FOR POS
======================================== */

function updateSessionSelect() {
  const select = $("orderSession");
  if (!select) return;

  const current = select.value;

  const active = db.sessions.filter(session => !session.endedAt);

  select.innerHTML = `
    <option value="">بدون جلسة</option>
    ${active.map(session => {
      const resource = getResource(session.resourceId);

      return `
        <option value="${session.id}">
          ${safeText(resource?.name || "")}
          ${session.customer ? ` - ${safeText(session.customer)}` : ""}
        </option>
      `;
    }).join("")}
  `;

  if (active.some(session => session.id === current)) {
    select.value = current;
  }
}

/* ========================================
   EVENT LISTENERS
======================================== */

function bindEvents() {
  $("loginForm").addEventListener("submit", event => {
    event.preventDefault();
    login();
  });

  $("logoutBtn").addEventListener("click", logout);
  $("themeToggle").addEventListener("click", toggleTheme);

  $("sidebarToggle").addEventListener("click", () => {
    document.body.classList.toggle("sidebar-open");
  });

  $("notificationsToggle").addEventListener("click", () => {
    $("notificationCenter").classList.toggle("hidden");
  });

  $("clearNotificationsBtn").addEventListener("click", clearNotifications);

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => navigate(link.dataset.page));
  });

  document.querySelectorAll("[data-goto]").forEach(button => {
    button.addEventListener("click", () => navigate(button.dataset.goto));
  });

  $("productSearch").addEventListener("input", renderProducts);
  $("pendingSearch").addEventListener("input", renderPending);
  $("ordersSearch").addEventListener("input", renderOrders);

  $("newOrderBtn").addEventListener("click", newOrder);
  $("savePendingBtn").addEventListener("click", savePending);
  $("checkoutBtn").addEventListener("click", checkout);
  $("clearCartBtn").addEventListener("click", clearCart);

  $("addProductBtn").addEventListener("click", () => openProductModal());
  $("saveProductBtn").addEventListener("click", saveProduct);
  $("saveSettingsBtn").addEventListener("click", saveSettings);
  $("changeCredentialsBtn").addEventListener("click", changeCredentials);
  $("resetDemoBtn").addEventListener("click", resetDemo);
  $("startSessionBtn").addEventListener("click", startSession);
  $("printReceiptBtn").addEventListener("click", () => window.print());

  // Close modals
  document.querySelectorAll("[data-close]").forEach(button => {
    button.addEventListener("click", () => {
      $(button.dataset.close)?.classList.add("hidden");
    });
  });

  document.querySelectorAll(".modal-overlay").forEach(modal => {
    modal.addEventListener("click", event => {
      if (event.target === modal) {
        modal.classList.add("hidden");
      }
    });
  });

  // Duration custom option
  $("sessionDuration").addEventListener("change", () => {
    $("customDurationBox").classList.toggle(
      "hidden",
      $("sessionDuration").value !== "custom"
    );
  });

  // Games or hourly mode
  $("gameMode").addEventListener("change", () => {
    $("gameCountBox").classList.toggle(
      "hidden",
      $("gameMode").value !== "games"
    );
  });

  // Fixed / open booking
  document.querySelectorAll('input[name="bookingType"]').forEach(radio => {
    radio.addEventListener("change", () => {
      const selected = selectedBookingType();

      $("fixedBookingFields").classList.toggle(
        "hidden",
        selected !== "fixed"
      );
    });
  });

  // Delegated click handling
  document.body.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;

    if (button.dataset.category) {
      activeCategory = button.dataset.category;
      renderProducts();
    }

    if (button.dataset.addProduct) addToCart(button.dataset.addProduct);
    if (button.dataset.cartPlus) changeCartQuantity(button.dataset.cartPlus, 1);
    if (button.dataset.cartMinus) changeCartQuantity(button.dataset.cartMinus, -1);

    if (button.dataset.editPending) editPending(button.dataset.editPending);
    if (button.dataset.settlePending) settlePending(button.dataset.settlePending);
    if (button.dataset.deletePending) removePending(button.dataset.deletePending);

    if (button.dataset.startSession) openSessionModal(button.dataset.startSession);
    if (button.dataset.pause) pauseSession(button.dataset.pause);
    if (button.dataset.resume) resumeSession(button.dataset.resume);
    if (button.dataset.extend) extendSession(button.dataset.extend);
    if (button.dataset.addGame) addGame(button.dataset.addGame);
    if (button.dataset.endSession) endSession(button.dataset.endSession);

    if (button.dataset.receipt) showReceipt(button.dataset.receipt);
    if (button.dataset.editProduct) openProductModal(button.dataset.editProduct);
    if (button.dataset.deleteProduct) deleteProduct(button.dataset.deleteProduct);

    if (button.dataset.stockAdd) adjustStock(button.dataset.stockAdd, 1);
    if (button.dataset.stockRemove) adjustStock(button.dataset.stockRemove, -1);
  });
}

/* ========================================
   START
======================================== */

init();
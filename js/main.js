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
  expenses: [],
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
  const orders = db.orders.filter(
    order => todayKey(order.date) === day
  );

  return {
    day,
    closed,
    closedAt: closed ? Date.now() : null,
    orders: clone(orders),
    inventorySnapshot: db.products.map(p => ({
      id: p.id,
      name: p.name,
      stock: p.stock
    })),
    stockHistory: db.stockHistory
      .filter(entry => entry.day === day)
      .map(clone),
    expenses: db.expenses
      .filter(entry => entry.day === day)
      .map(clone),
    closing: null,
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

  return record?.orders ||
    db.orders.filter(order => todayKey(order.date) === day);
}

function dayTotal(day) {
  return dayOrders(day).reduce(
    (sum, order) => sum + Number(order.total || 0),
    0
  );
}

/* ========================================
   ARCHIVE
======================================== */

function renderArchive() {  if (!isOwner()) return;

  ensureActiveDay();

  const today = todayKey();

  const currentOrders = db.orders.filter(
    order => todayKey(order.date) === today
  );

  const activeRecord =
    db.dayArchive[today] || createDayRecord(today, false);

  activeRecord.orders = clone(currentOrders);

  activeRecord.inventorySnapshot = db.products.map(p => ({
    id: p.id,
    name: p.name,
    stock: p.stock
  }));

  activeRecord.stockHistory = db.stockHistory
    .filter(entry => entry.day === today)
    .map(clone);

  db.dayArchive[today] = activeRecord;
  saveDB();

  const summary = [
    ["مبيعات اليوم", money(currentOrders.reduce(
      (sum, o) => sum + Number(o.total || 0), 0
    ))],
    ["عدد الفواتير", currentOrders.length],
    ["جلسات نشطة", db.sessions.filter(s => !s.endedAt).length],
    ["طلبات معلقة", db.pending.length]
  ];

  $("archiveCurrentSummary").innerHTML = summary
    .map(([label, value]) => `
      <article class="stat-card">
        <span>${label}</span>
        <strong>${value}</strong>
      </article>
    `).join("");

  const months = [
    ...new Set(Object.keys(db.dayArchive).map(day => day.slice(0, 7)))
  ].sort().reverse();

  $("archiveMonths").innerHTML = months.map(month => {
    const days = Object.keys(db.dayArchive)
      .filter(day => day.startsWith(month))
      .sort()
      .reverse();

    const total = days.reduce(
      (sum, day) => sum + dayTotal(day), 0
    );

    return `
      <button class="archive-card" data-archive-month="${month}">
        <strong>${month}</strong>
        <span>${days.length} يوم مسجل</span>
        <b>${money(total)}</b>
      </button>
    `;
  }).join("") || `
    <div class="empty-state">لسه مفيش سجل شهور</div>
  `;

  $("archiveDetailTitle").textContent = "تفاصيل الأرشيف";

  $("archiveDetails").innerHTML = `
    <p class="muted">
      اختار شهر من سجل الشهور لعرض أيامه، أو افتح سجل اليوم الحالي.
    </p>

    <button class="btn gold-btn" data-archive-day="${today}">
      فتح سجل اليوم الحالي (${today})
    </button>
  `;

  $("archiveBackBtn").classList.add("hidden");
}

function openArchiveMonth(month) {
  const days = Object.keys(db.dayArchive)
    .filter(day => day.startsWith(month))
    .sort()
    .reverse();

  $("archiveDetailTitle").textContent = `أيام شهر ${month}`;
  $("archiveBackBtn").classList.remove("hidden");

  $("archiveDetails").innerHTML = days.map(day => {
    const record = db.dayArchive[day] || createDayRecord(day);

    return `
      <div class="archive-row">
        <div>
          <strong>${day}</strong>
          <small>
            ${record.closed ? "مغلق/مُرحّل" : "مفتوح"}
            · ${dayOrders(day).length} فاتورة
          </small>
        </div>

        <strong>${money(dayTotal(day))}</strong>

        <button class="btn btn-outline" data-archive-day="${day}">
          فتح اليوم
        </button>
      </div>
    `;
  }).join("") || `
    <div class="empty-state">لا توجد أيام محفوظة</div>
  `;
}

function openArchiveDay(day) {
  const record = db.dayArchive[day] || createDayRecord(day, false);
  const orders = dayOrders(day);
  const stock = record.inventorySnapshot || [];

  $("archiveDetailTitle").textContent = `تفاصيل يوم ${day}`;
  $("archiveBackBtn").classList.remove("hidden");

  const orderRows = orders.map(order => `
    <div class="archive-order">
      <div>
        <b>فاتورة #${order.id} · ${safeText(order.title)}</b>
        <small>
          ${formatDate(order.date)} · ${safeText(order.source || "")}
        </small>

        ${order.comment ? `
          <small>تعليق: ${safeText(order.comment)}</small>
        ` : ""}
      </div>

      <strong>${money(order.total)}</strong>

      <button
        class="btn btn-outline"
        data-edit-archive-order="${order.id}"
        data-archive-day="${day}">
        تعديل
      </button>
    </div>
  `).join("") || `
    <div class="empty-state">لا توجد فواتير في اليوم ده</div>
  `;

  const stockRows = stock.map(item => `
    <div class="archive-row">
      <span>${safeText(item.name)}</span>
      <b>${item.stock}</b>
    </div>
  `).join("");

  $("archiveDetails").innerHTML = `
    <div class="stats-grid">
      <article class="stat-card">
        <span>إجمالي المبيعات</span>
        <strong>${money(dayTotal(day))}</strong>
      </article>

      <article class="stat-card">
        <span>عدد الفواتير</span>
        <strong>${orders.length}</strong>
      </article>

      <article class="stat-card">
        <span>حالة اليوم</span>
        <strong>${record.closed ? "مُرحّل" : "مفتوح"}</strong>
      </article>
    </div>

    <div class="panel">
      <h4>الفواتير والطلبات</h4>
      ${orderRows}
    </div>

    <div class="panel">
      <h4>لقطة المخزون</h4>
      ${stockRows || "لا يوجد مخزون محفوظ"}
    </div>

    <label>ملاحظات اليوم</label>

    <textarea id="archiveDayNotes" rows="3">
      ${safeText(record.notes || "")}
    </textarea>

    <button class="btn gold-btn" data-save-archive-notes="${day}">
      حفظ ملاحظات اليوم
    </button>
  `;
}

function editArchivedOrder(id, day) {
  const record = db.dayArchive[day];

  const order =
    record?.orders?.find(o => String(o.id) === String(id)) ||
    db.orders.find(o => String(o.id) === String(id));

  if (!order || !isOwner()) return;

  const title = prompt("تعديل اسم الطلب", order.title);
  if (title === null) return;

  const totalText = prompt(
    "تعديل إجمالي الفاتورة (جنيه)",
    String(order.total)
  );

  if (totalText === null) return;

  const total = Number(totalText);

  if (!Number.isFinite(total) || total < 0) {
    alert("المبلغ غير صحيح");
    return;
  }

  const previousTotal = Number(order.total || 0);
  const previousTitle = order.title;

  order.title = title.trim() || order.title;
  order.total = total;
  order.editedAt = Date.now();
  order.editedBy = currentUser.username;

  order.editLog = [
    ...(order.editLog || []),
    {
      at: Date.now(),
      by: currentUser.username,
      oldTotal: previousTotal,
      newTotal: total,
      oldTitle: previousTitle,
      newTitle: order.title
    }
  ];

  const liveOrder = db.orders.find(
    o => String(o.id) === String(id)
  );

  if (liveOrder) {
    liveOrder.title = order.title;
    liveOrder.total = order.total;
    liveOrder.editedAt = order.editedAt;
    liveOrder.editedBy = order.editedBy;
    liveOrder.editLog = clone(order.editLog);
  }

  if (record) {
    record.orders = record.orders.map(o =>
      String(o.id) === String(id) ? clone(order) : o
    );
  }

  saveDB();
  openArchiveDay(day);
}

function saveArchiveNotes(day) {
  const record =
    db.dayArchive[day] ||
    (db.dayArchive[day] = createDayRecord(day, false));

  record.notes = $("archiveDayNotes").value;

  saveDB();

  showToast("تم حفظ ملاحظات الأرشيف", "success", "السجل");
}function loadDB() {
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

      dayArchive:
        saved.dayArchive && typeof saved.dayArchive === "object"
          ? saved.dayArchive
          : {},

      dayState: saved.dayState || { activeDay: "" },

      stockHistory: Array.isArray(saved.stockHistory)
        ? saved.stockHistory
        : [],

      expenses: Array.isArray(saved.expenses)
        ? saved.expenses
        : [],

      purchases: Array.isArray(saved.purchases)
        ? saved.purchases
        : [],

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
      try {
        sessionStorage.removeItem(LOGIN_KEY);
      } catch {}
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
  }  $("loginScreen").classList.add("hidden");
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
  const ownerPages = [
    "products",
    "inventory",
    "reports",
    "settings",
    "archive",
    "dailyclose",
    "dayhistory",
    "monthhistory"
  ];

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
    case "dailyclose":
      renderDailyClosing();
      break;
    case "dayhistory":
      renderDayHistory();
      break;
    case "monthhistory":
      renderMonthHistory();
      break;
  }
}

/* ========================================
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
    list.innerHTML = `
      <div class="empty-state">لا توجد تنبيهات وقت</div>
    `;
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
        changed = true;        showToast(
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
    renderDailyClosing();
    renderDayHistory();
    renderMonthHistory();
  }

  updateSessionSelect();
}

function renderDashboard() {
  const today = todayKey();
  const ordersToday = db.orders.filter(order => todayKey(order.date) === today);
  const sales = ordersToday.reduce((sum, order) => sum + Number(order.total || 0), 0);
  const rooms = db.resources.filter(r => r.type === "room");
  const games = db.resources.filter(r => r.type !== "room");

  $("statSales").textContent = money(sales);
  $("statRooms").textContent = rooms.filter(r => !activeSession(r.id)).length;
  $("statGames").textContent = games.filter(r => !activeSession(r.id)).length;
  $("statPending").textContent = db.pending.length;
  $("pendingBadge").textContent = db.pending.length;
  $("dashboardRooms").innerHTML = rooms.map(renderResourceCard).join("");

  $("recentOrders").innerHTML = ordersToday.slice(-5).reverse().map(order => `
    <div class="cart-item">
      <div class="cart-item-info">
        <strong>فاتورة #${order.id}</strong>
        <small>${safeText(order.title)} · ${formatDate(order.date)}</small>
      </div>
      <strong>${money(order.total)}</strong>
    </div>
  `).join("") || `<div class="empty-state">لا توجد طلبات اليوم</div>`;

  $("dashboardPending").innerHTML = db.pending.slice(0, 5).map(order => `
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
  `).join("") || `
    <div class="empty-state">لا توجد منتجات</div>
  `;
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
      cost: Number(product.cost || 0),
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
  `).join("") || `
    <div class="empty-state">الطلب فارغ</div>
  `;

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

  if ($("orderComment")) {
    $("orderComment").value = "";
  }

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
    const existing = db.pending.find(p => p.id === cartPendingId);    if (existing) {
      existing.title = title;
      existing.items = clone(cart);
      existing.total = totalCart();
      existing.comment = $("orderComment").value.trim();
      existing.sessionId =
        $("orderSession").value ||
        existing.sessionId ||
        null;

      existing.updatedAt = Date.now();
    }
  } else {
    db.pending.push({
      id: uid("pending"),
      title,
      items: clone(cart),
      total: totalCart(),
      comment: $("orderComment").value.trim(),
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

  if ($("orderComment")) {
    $("orderComment").value = order.comment || "";
  }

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

      ${order.comment ? `
        <div class="muted small-text">
          ملاحظة: ${safeText(order.comment)}
        </div>
      ` : ""}

      <div class="pending-total">${money(order.total)}</div>

      <div class="pending-actions">
        <button class="btn btn-outline" data-edit-pending="${order.id}">
          تعديل
        </button>

        <button class="btn gold-btn" data-settle-pending="${order.id}">
          دفع
        </button>

        <button class="btn btn-danger-outline" data-delete-pending="${order.id}">
          حذف
        </button>
      </div>
    </article>
  `).join("") || `
    <div class="empty-state">لا توجد طلبات معلقة</div>
  `;
}

function attachOrderToSession(
  sessionId,
  items,
  comment = "",
  orderTitle = "طلب إضافي"
) {
  const session = getSession(sessionId);

  if (!session || session.endedAt) return false;

  session.attachedOrders = session.attachedOrders || [];

  session.attachedOrders.push({
    id: uid("session-order"),
    title: orderTitle,
    items: clone(items),
    total: items.reduce(
      (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
      0
    ),
    comment,
    date: Date.now(),
    cashier: currentUser?.username || ""
  });

  return true;
}

function settlePending(id) {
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

    item.cost = Number(item.cost ?? product.cost ?? 0);

    product.stock -= item.qty;

    logStockMovement(
      product.id,
      "sale",
      -item.qty,
      `تسوية طلب ${order.title}`
    );
  });

  if (order.sessionId) {
    attachOrderToSession(
      order.sessionId,
      order.items,
      order.comment || "",
      order.title
    );
  } else {
    createOrder(
      order.title,
      order.items,
      order.total,
      "طلب معلق",
      null,
      order.comment || ""
    );
  }

  db.pending = db.pending.filter(p => p.id !== id);

  saveDB();
  renderAll();
}

/* ========================================
   CHECKOUT / ORDERS
======================================== */

function createOrder(title, items, total, source, sessionId = null, comment = "") {
  const order = {
    id: db.nextOrder++,
    title,
    items: clone(items).map(item => ({
      ...item,
      cost: Number(
        item.cost ?? getProduct(item.productId)?.cost ?? 0
      )
    })),
    total: Number(total) || 0,
    source,
    sessionId: sessionId || null,
    comment: comment || "",
    date: Date.now(),
    dayKey: todayKey(),
    cashier: currentUser?.username || ""  };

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

  const linkedSessionId = $("orderSession").value || null;

  if (linkedSessionId) {
    const linkedSession = getSession(linkedSessionId);

    if (!linkedSession || linkedSession.endedAt) {
      alert("الجلسة المرتبطة غير نشطة، اختار جلسة تانية.");
      return;
    }
  }

  cart.forEach(item => {
    const product = getProduct(item.productId);

    item.cost = Number(item.cost ?? product.cost ?? 0);

    product.stock -= item.qty;

    logStockMovement(
      product.id,
      "sale",
      -item.qty,
      `بيع ${item.name}`
    );
  });

  const orderTitle = $("orderTitle").value.trim() || "طلب كاشير";
  const orderComment = $("orderComment").value.trim();

  if (linkedSessionId) {
    attachOrderToSession(
      linkedSessionId,
      cart,
      orderComment,
      orderTitle
    );
  } else {    createOrder(
      orderTitle,
      cart,
      totalCart(),
      "كاشير",
      null,
      orderComment
    );
  }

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
}

/* ========================================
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
  const sessionBaseTotal = getSessionPrice(session);
  const attachedOrders = session.attachedOrders || [];

  const attachedTotal = attachedOrders.reduce(
    (sum, order) => sum + Number(order.total || 0),
    0
  );

  const total = sessionBaseTotal + attachedTotal;
  const elapsed = elapsedMilliseconds(session);

  const durationText = session.mode === "games"
    ? `${session.gamesPlayed} جيم`
    : formatDuration(elapsed / 1000);

  session.endedAt = Date.now();
  session.finalPrice = total;

  const finalItems = [{
    productId: session.id,
    name: `جلسة ${resource.name} (${durationText})`,
    qty: 1,
    price: sessionBaseTotal
  }];

  attachedOrders.forEach(order => {
    finalItems.push(...clone(order.items));
  });

  const allComments = [
    session.notes,
    ...attachedOrders.map(order => order.comment).filter(Boolean)
  ].filter(Boolean).join(" | ");

  createOrder(
    `${resource.name}${session.customer ? " - " + session.customer : ""}`,
    finalItems,
    total,
    "حساب جلسة",
    session.id,
    allComments
  );  saveDB();
  renderAll();
}

/* ========================================
   RESOURCE CARDS
======================================== */

function renderResourceCard(resource) {
  const session = activeSession(resource.id);
  if (session) return renderActiveSessionCard(resource, session);

  return `
    <article class="resource-card available">
      <div class="resource-top">
        <h4>${safeText(resource.name)}</h4>
        <span class="status available">متاحة</span>
      </div>
      <div class="resource-meta">سعر الساعة: ${money(getHourlyPrice(resource))}</div>
      ${resource.type !== "room" ? `
        <div class="resource-meta">سعر الجيم: ${money(getGamePrice(resource))}</div>
      ` : ""}
      <div class="resource-actions">
        <button class="btn gold-btn" data-start-session="${resource.id}">بدء حجز</button>
      </div>
    </article>
  `;
}


function renderActiveSessionCard(resource, session) {
  const elapsed = elapsedMilliseconds(session);
  const fixed = session.booking === "fixed" && session.mode === "time";
  const remaining = fixed ? Math.max(0, session.fixedMinutes * 60000 - elapsed) : elapsed;
  const timer = formatDuration(remaining / 1000);
  const status = session.pausedAt ? "متوقفة مؤقتًا" : session.booking === "open" ? "وقت مفتوح" : session.mode === "games" ? "جيمات" : "حجز محدد";
  const currentPrice = getSessionPrice(session);

  return `
    <article class="resource-card ${session.pausedAt ? "paused" : "busy"}">
      <div class="resource-top">
        <h4>${safeText(resource.name)}</h4>
        <span class="status ${session.pausedAt ? "paused" : "busy"}">${status}</span>
      </div>
      <div class="resource-time">${timer}</div>
      <div class="resource-meta">${fixed ? "الوقت المتبقي" : "الوقت المنقضي"}</div>
      <div class="resource-meta">الزبون: ${safeText(session.customer || "بدون اسم")}</div>
      <div class="resource-price">الحساب الحالي للجلسة: ${money(currentPrice)}</div>
      ${(session.attachedOrders || []).length ? `
        <div class="resource-meta">طلبات إضافية: ${session.attachedOrders.length} · ${money(session.attachedOrders.reduce((sum, o) => sum + Number(o.total || 0), 0))}</div>
        <div class="resource-meta">${session.attachedOrders.map(o => safeText(o.title)).join("، ")}</div>
      ` : `<div class="resource-meta">لا توجد طلبات إضافية على الجلسة</div>`}
      ${session.mode === "games" ? `
        <div class="resource-meta">الجيمات: ${session.gamesPlayed} / ${session.gamesTarget}</div>
        <div class="resource-meta">سعر الجيم: ${money(session.gamePrice)}</div>
      ` : ""}
      ${session.booking === "open" && session.mode === "time" ? `
        <div class="resource-meta">سعر الساعة: ${money(session.hourPrice)}</div>
      ` : ""}
      <div class="resource-actions">
        ${session.pausedAt ? `<button class="btn gold-btn" data-resume="${session.id}">استكمال</button>` : `<button class="btn btn-outline" data-pause="${session.id}">إيقاف</button>`}
        ${session.mode === "games" ? `<button class="btn btn-outline" data-add-game="${session.id}">جيم +</button>` : `<button class="btn btn-outline" data-extend="${session.id}">ساعة +</button>`}
        <button class="btn btn-outline" data-session-order="${session.id}">إضافة طلب</button>
        <button class="btn btn-danger" data-end-session="${session.id}">إنهاء وحساب</button>
      </div>
    </article>
  `;
}


function renderRooms() {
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
  }).join("") || `
    <div class="empty-state">لا توجد جلسات نشطة</div>
  `;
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
      <td>
        <button class="btn btn-outline" data-receipt="${order.id}">
          عرض
        </button>
      </td>
    </tr>
  `).join("") || `
    <tr>
      <td colspan="6" class="empty-state">لا توجد فواتير</td>
    </tr>
  `;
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

    <p>
      <strong>الطلب:</strong>
      ${safeText(order.title)}
    </p>

    ${order.sessionId ? `
      <p>
        <strong>مرتبط بجلسة:</strong>
        ${safeText(
          getResource(getSession(order.sessionId)?.resourceId)?.name || "جلسة"
        )}
      </p>
    ` : ""}

    ${order.comment ? `
      <p>
        <strong>تعليق:</strong>
        ${safeText(order.comment)}
      </p>
    ` : ""}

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
      <td>${money(product.cost || 0)}</td>
      <td>${product.stock}</td>
      <td>${stockBadge(product)}</td>
      <td>
        <button class="btn btn-outline" data-edit-product="${product.id}">
          تعديل
        </button>

        <button class="btn btn-danger-outline" data-delete-product="${product.id}">
          حذف
        </button>
      </td>
    </tr>
  `).join("");
}

function openProductModal(id = "") {
  const product = getProduct(id);

  $("editProductId").value = product?.id || "";

  $("productModalTitle").textContent =
    product ? "تعديل منتج" : "إضافة منتج";

  $("newProductName").value = product?.name || "";
  $("newProductCategory").value = product?.category || "مشروبات ساخنة";
  $("newProductPrice").value = product?.price ?? "";
  $("newProductCost").value = product?.cost ?? 0;
  $("newProductStock").value = product?.stock ?? "";
  $("newProductLowStock").value = product?.low ?? 5;

  $("productModal").classList.remove("hidden");
}

function saveProduct() {
  const id = $("editProductId").value;
  const name = $("newProductName").value.trim();
  const category = $("newProductCategory").value;

  const price = Math.max(
    0,
    Number($("newProductPrice").value) || 0
  );

  const cost = Math.max(    0,
    Number($("newProductCost").value) || 0
  );

  const stock = Math.max(
    0,
    Number($("newProductStock").value) || 0
  );

  const low = Math.max(
    0,
    Number($("newProductLowStock").value) || 0
  );

  if (!name) {
    alert("اكتب اسم المنتج");
    return;
  }

  if (id) {
    const product = getProduct(id);

    if (product) {
      const stockDelta = stock - Number(product.stock || 0);

      Object.assign(product, {
        name,
        category,
        price,
        cost,
        stock,
        low
      });

      if (stockDelta) {
        logStockMovement(
          product.id,
          stockDelta > 0 ? "manual-in" : "manual-out",
          stockDelta,
          "تعديل رصيد من بطاقة المنتج"
        );
      }
    }
  } else {
    const newProduct = {
      id: uid("product"),
      name,
      category,
      price,
      cost,
      stock,
      low
    };

    db.products.push(newProduct);

    if (stock) {
      logStockMovement(
        newProduct.id,
        "opening-stock",
        stock,
        "رصيد أول تسجيل المنتج"
      );
    }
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
}

/* ========================================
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
        : status === "low"          ? "قرب يخلص"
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

  logStockMovement(
    product.id,
    direction > 0 ? "manual-in" : "manual-out",
    amount * direction,
    direction > 0 ? "إضافة مخزون يدوية" : "خصم مخزون يدوي"
  );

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

  const sessionOrders = orders.filter(
    order => order.source === "جلسة"
  );

  const sessionSales = sessionOrders.reduce(
    (sum, order) => sum + order.total,
    0
  );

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
   DAILY CLOSING + STOCK MOVEMENTS + MONTHLY ARCHIVE
======================================== */

function logStockMovement(productId, type, quantity, note = "") {
  db.stockHistory = db.stockHistory || [];

  const product = getProduct(productId);

  db.stockHistory.push({
    id: uid("stockmove"),
    productId,
    productName: product?.name || "منتج",
    type,
    quantity: Number(quantity) || 0,
    note,
    day: todayKey(),
    date: Date.now(),
    by: currentUser?.username || "system"
  });
}

function getDayOrders(day) {
  if (day === todayKey()) {
    return db.orders.filter(
      order => (order.dayKey || todayKey(order.date)) === day
    );
  }

  const archived = db.dayArchive?.[day]?.orders;

  return archived || db.orders.filter(
    order => (order.dayKey || todayKey(order.date)) === day
  );
}

function dayExpenses(day) {
  return (db.expenses || []).filter(item => item.day === day);
}

function daySales(day) {
  return getDayOrders(day).reduce(
    (sum, order) => sum + Number(order.total || 0),    0
  );
}

function dayCostOfGoods(day) {
  return getDayOrders(day).reduce(
    (sum, order) => sum + (order.items || []).reduce(
      (subtotal, item) =>
        subtotal + Number(item.cost || 0) * Number(item.qty || 0),
      0
    ),
    0
  );
}

function dayExpenseTotal(day) {
  return dayExpenses(day).reduce(
    (sum, expense) => sum + Number(expense.amount || 0),
    0
  );
}

function dayPurchaseRows(day) {
  return (db.purchases || []).filter(purchase => purchase.day === day);
}

function dayPurchaseTotal(day) {
  return dayPurchaseRows(day).reduce(
    (sum, purchase) => sum + Number(purchase.total || 0),
    0
  );
}

function dayProfit(day) {
  return daySales(day) - dayCostOfGoods(day) - dayExpenseTotal(day);
}

function currentDayRecord() {
  ensureActiveDay();

  const key = todayKey();

  return db.dayArchive[key] ||
    (db.dayArchive[key] = createDayRecord(key, false));
}

function renderDailyClosing() {
  if (!isOwner() || !$("dailyClosingContent")) return;

  const day = todayKey();
  const record = currentDayRecord();
  const orders = getDayOrders(day);

  const sales = daySales(day);
  const cogs = dayCostOfGoods(day);
  const expenses = dayExpenseTotal(day);
  const profit = sales - cogs - expenses;

  const cashOpening = Number(
    record.closing?.openingCash ?? record.openingCash ?? 0
  );

  const purchasesCash = dayPurchaseTotal(day);

  const expectedCash =
    cashOpening + sales - expenses - purchasesCash;

  const closed = !!record.closed;

  const missingCostCount = db.products.filter(
    product => Number(product.cost || 0) <= 0
  ).length;

  const costWarning = missingCostCount
    ? `
      <div class="panel accounting-warning">
        <strong>تنبيه لحساب الربح:</strong>
        في ${missingCostCount} منتج تكلفة شرائه صفر.
        أدخل تكلفة الشراء من إدارة المنتجات علشان حساب صافي الربح
        يبقى أقرب للواقع.
      </div>
    `
    : "";

  const movementRows = (db.stockHistory || [])
    .filter(m => m.day === day)
    .slice()
    .reverse()
    .map(m => `
      <div class="archive-row">
        <div>
          <strong>${safeText(m.productName)}</strong>
          <small>${safeText(m.type)} · ${safeText(m.note || "")}</small>
        </div>
        <b>${m.quantity > 0 ? "+" : ""}${m.quantity}</b>
      </div>
    `).join("") || `
      <p class="muted">لا توجد حركات مخزون اليوم.</p>
    `;

  const expenseRows = dayExpenses(day).map(e => `
    <div class="archive-row">
      <span>${safeText(e.title)}</span>
      <b>${money(e.amount)}</b>
      <small>${safeText(e.category || "مصروف")}</small>
    </div>
  `).join("") || `
    <p class="muted">لا توجد مصروفات مسجلة.</p>
  `;

  const stockInputs = db.products.map(p => `
    <div class="stock-count-row">
      <div>
        <strong>${safeText(p.name)}</strong>
        <small>
          رصيد السيستم: ${p.stock}
          · تكلفة: ${money(p.cost || 0)}
        </small>
      </div>

      <input
        type="number"
        min="0"
        step="1"
        data-count-stock="${p.id}"
        value="${safeText(record.closing?.actualStock?.[p.id] ?? p.stock)}"
        ${closed ? "disabled" : ""}
      >
    </div>
  `).join("");

  $("dailyClosingContent").innerHTML = `
    ${costWarning}

    <div class="stats-grid accounting-stats">
      <article class="stat-card">
        <span>إجمالي المبيعات</span>
        <strong>${money(sales)}</strong>
      </article>

      <article class="stat-card">
        <span>تكلفة البضاعة المباعة</span>
        <strong>${money(cogs)}</strong>
      </article>

      <article class="stat-card">
        <span>المصروفات</span>
        <strong>${money(expenses)}</strong>
      </article>

      <article class="stat-card">
        <span>مشتريات المخزون</span>
        <strong>${money(purchasesCash)}</strong>
      </article>

      <article class="stat-card">
        <span>صافي الربح التقديري</span>
        <strong>${money(profit)}</strong>
      </article>

      <article class="stat-card">
        <span>الفواتير</span>
        <strong>${orders.length}</strong>
      </article>

      <article class="stat-card">
        <span>حالة اليوم</span>
        <strong>${closed ? "مقفول" : "مفتوح"}</strong>
      </article>
    </div>

    <div class="panel accounting-panel">
      <h3>الخزنة وإقفال اليوم ${day}</h3>

      <div class="settings-grid">
        <div>
          <label>رصيد الخزنة أول اليوم</label>
          <input
            id="closingOpeningCash"
            type="number"
            min="0"
            step="0.01"
            value="${cashOpening}"
            ${closed ? "disabled" : ""}
          >
        </div>

        <div>
          <label>النقدية الفعلية بعد العد</label>
          <input
            id="closingActualCash"
            type="number"
            min="0"
            step="0.01"
            value="${record.closing?.actualCash ?? ""}"
            ${closed ? "disabled" : ""}
          >
        </div>
      </div>

      <div class="stats-grid">
        <article class="stat-card">
          <span>النقدية المتوقعة</span>
          <strong>${money(expectedCash)}</strong>
        </article>

        <article class="stat-card">
          <span>فرق الخزنة</span>
          <strong>
            ${record.closing
              ? money(Number(record.closing.actualCash || 0) - expectedCash)
              : "بعد إدخال العد الفعلي"}
          </strong>
        </article>
      </div>

      <p class="muted">
        حساب النقدية الحالي تجريبي ويفترض أن كل المبيعات نقدية.
        عند إقفال اليوم سيتم حفظ فرق الخزنة كزيادة أو عجز منفصل.
      </p>

      ${closed ? `
        <div class="message">
          اليوم تم إقفاله في ${formatDate(record.closedAt)}.
          الإقفال محفوظ.
        </div>
      ` : `
        <button class="btn gold-btn" id="saveClosingDraftBtn">
          حفظ بيانات الإقفال بدون إغلاق
        </button>
      `}
    </div>

    <div class="panel accounting-panel">
      <h3>جرد المخزون الفعلي</h3>

      <p class="muted">
        دخل العدد الفعلي لكل منتج؛ السيستم يقارنه بالرصيد المتوقع.
      </p>

      <div class="stock-count-list">
        ${stockInputs}
      </div>

      ${closed ? "" : `
        <button class="btn outline" id="saveStockCountBtn">
          حفظ العد الفعلي
        </button>
      `}
    </div>

    <div class="panel accounting-panel">
      <h3>تسجيل مشتريات المخزون</h3>

      ${closed ? `
        <p class="muted">اليوم مقفول.</p>
      ` : `
        <div class="settings-grid">
          <div>
            <label>المنتج</label>            <select id="purchaseProduct">
              ${db.products.map(p => `
                <option value="${p.id}">
                  ${safeText(p.name)}
                </option>
              `).join("")}
            </select>
          </div>

          <div>
            <label>الكمية المشتراة</label>
            <input id="purchaseQty" type="number" min="1" step="1">
          </div>

          <div>
            <label>تكلفة الوحدة</label>
            <input id="purchaseUnitCost" type="number" min="0" step="0.01">
          </div>
        </div>

        <button class="btn gold-btn" id="addPurchaseBtn">
          تسجيل الشراء وإضافة للمخزون
        </button>
      `}
    </div>

    <div class="panel accounting-panel">
      <h3>إضافة مصروف لليوم</h3>

      ${closed ? `
        <p class="muted">اليوم مقفول.</p>
      ` : `
        <div class="settings-grid">
          <div>
            <label>اسم المصروف</label>
            <input id="expenseTitle" placeholder="مثال: أجرة / كهرباء / نظافة">
          </div>

          <div>
            <label>التصنيف</label>
            <input id="expenseCategory" placeholder="تشغيل">
          </div>

          <div>
            <label>المبلغ</label>
            <input id="expenseAmount" type="number" min="0" step="0.01">
          </div>
        </div>

        <button class="btn gold-btn" id="addExpenseBtn">
          تسجيل المصروف
        </button>
      `}

      ${expenseRows}
    </div>

    <div class="panel accounting-panel">
      <h3>حركات المخزون خلال اليوم</h3>
      ${movementRows}
    </div>

    ${closed ? `
      <div class="panel">
        <h3>تقرير الإغلاق المحفوظ</h3>
        <pre class="closing-report">${safeText(JSON.stringify(record.closing, null, 2))}</pre>
      </div>
    ` : `
      <button class="btn danger-btn full" id="finalCloseDayBtn">
        مراجعة وإغلاق اليوم نهائيًا
      </button>
    `}
  `;

  bindDailyClosingActions();
}

function bindDailyClosingActions() {
  const draft = $("saveClosingDraftBtn");
  if (draft) draft.onclick = saveClosingDraft;

  const count = $("saveStockCountBtn");
  if (count) count.onclick = saveStockCount;

  const expense = $("addExpenseBtn");
  if (expense) expense.onclick = addDailyExpense;

  const purchase = $("addPurchaseBtn");
  if (purchase) purchase.onclick = addStockPurchase;

  const close = $("finalCloseDayBtn");
  if (close) close.onclick = finalizeDailyClose;
}

function saveClosingDraft() {
  const record = currentDayRecord();

  record.openingCash = Math.max(
    0,
    Number($("closingOpeningCash")?.value || 0)
  );

  record.closing = record.closing || {};
  record.closing.openingCash = record.openingCash;

  if ($("closingActualCash")?.value !== "") {
    record.closing.actualCash = Math.max(
      0,
      Number($("closingActualCash").value || 0)
    );
  }

  record.closing.updatedAt = Date.now();

  saveDB();
  renderDailyClosing();

  showToast(
    "تم حفظ بيانات الإقفال المبدئية",
    "success",
    "الجرد اليومي"
  );
}

function saveStockCount() {
  const record = currentDayRecord();

  record.closing = record.closing || {};
  record.closing.actualStock = {};

  document.querySelectorAll("[data-count-stock]").forEach(input => {
    record.closing.actualStock[input.dataset.countStock] =
      Math.max(0, Number(input.value || 0));
  });

  record.closing.stockCountAt = Date.now();

  saveDB();
  renderDailyClosing();

  showToast("تم حفظ الجرد الفعلي", "success", "المخزون");
}

function addDailyExpense() {
  const title = $("expenseTitle")?.value.trim();
  const category = $("expenseCategory")?.value.trim() || "تشغيل";
  const amount = Math.max(0, Number($("expenseAmount")?.value || 0));

  if (!title || amount <= 0) {
    alert("اكتب اسم المصروف ومبلغ صحيح");
    return;
  }

  db.expenses.push({
    id: uid("expense"),
    day: todayKey(),
    title,
    category,
    amount,
    date: Date.now(),
    by: currentUser?.username || ""
  });

  saveDB();
  renderAll();
  renderDailyClosing();
}

function addStockPurchase() {
  const product = getProduct($("purchaseProduct")?.value);
  const qty = Math.max(0, Number($("purchaseQty")?.value || 0));
  const unitCost = Math.max(0, Number($("purchaseUnitCost")?.value || 0));

  if (!product || qty <= 0 || unitCost <= 0) {
    alert("اختار منتج واكتب كمية وتكلفة وحدة صحيحة");
    return;
  }

  const previousQty = Math.max(0, Number(product.stock || 0));
  const previousCost = Math.max(0, Number(product.cost || 0));

  product.cost = previousQty + qty > 0
    ? ((previousQty * previousCost) + (qty * unitCost)) /
      (previousQty + qty)
    : unitCost;

  product.stock += qty;

  logStockMovement(
    product.id,
    "purchase",
    qty,
    `شراء ${qty} × ${money(unitCost)}`
  );

  db.purchases = db.purchases || [];

  db.purchases.push({
    id: uid("purchase"),
    day: todayKey(),
    productId: product.id,
    productName: product.name,
    quantity: qty,
    unitCost,
    total: qty * unitCost,
    date: Date.now(),
    by: currentUser?.username || ""
  });

  saveDB();
  renderAll();
  renderDailyClosing();

  showToast(
    "تم تسجيل الشراء وتحديث المخزون",
    "success",
    "المشتريات"
  );
}

function getDailyClosePayload(day, record) {
  const orders = getDayOrders(day);
  const sales = daySales(day);
  const cogs = dayCostOfGoods(day);
  const expenseTotal = dayExpenseTotal(day);
  const purchasesTotal = dayPurchaseTotal(day);

  const expectedCash =
    Number(record.closing?.openingCash ?? record.openingCash ?? 0) +
    sales -
    expenseTotal -
    purchasesTotal;

  const actualCash = Number(record.closing?.actualCash ?? 0);
  const actualStock = record.closing?.actualStock || {};

  const stockVariance = db.products.map(product => {
    const expected = Number(product.stock || 0);
    const counted = Number(actualStock[product.id] ?? expected);

    return {
      productId: product.id,
      name: product.name,
      expected,
      actual: counted,
      variance: counted - expected,
      cost: Number(product.cost || 0),
      varianceValue:
        (counted - expected) * Number(product.cost || 0)
    };
  });

  return {
    day,
    closed: true,
    closedAt: Date.now(),
    closedBy: currentUser?.username || "",

    sales,
    orderCount: orders.length,

    costOfGoods: cogs,    expenses: expenseTotal,
    purchaseTotal: purchasesTotal,
    purchases: clone(dayPurchaseRows(day)),

    grossProfit: sales - cogs,
    netProfit: sales - cogs - expenseTotal,

    openingCash: Number(
      record.closing?.openingCash ?? record.openingCash ?? 0
    ),

    expectedCash,
    actualCash,
    cashVariance: actualCash - expectedCash,

    stockVariance,

    stockShortageValue: stockVariance
      .filter(x => x.variance < 0)
      .reduce((sum, x) => sum + Math.abs(x.varianceValue), 0),

    stockSurplusValue: stockVariance
      .filter(x => x.variance > 0)
      .reduce((sum, x) => sum + x.varianceValue, 0),

    expenseRows: clone(dayExpenses(day)),

    stockMovementRows: clone(
      (db.stockHistory || []).filter(m => m.day === day)
    ),

    orders: clone(orders),

    inventorySnapshot: db.products.map(p => ({
      id: p.id,
      name: p.name,
      stock: p.stock,
      cost: Number(p.cost || 0)
    }))
  };
}

function finalizeDailyClose() {
  const day = todayKey();
  const record = currentDayRecord();

  if (record.closed) {
    alert("اليوم مقفول بالفعل.");
    return;
  }

  if (db.pending.length) {
    alert("في طلبات معلقة. لازم تسويها أو تلغيها قبل الإغلاق.");
    return;
  }

  if (db.sessions.some(session => !session.endedAt)) {
    alert("في جلسات مفتوحة. أنهِ الجلسات قبل إغلاق اليوم.");
    return;
  }

  if ($("closingActualCash")?.value === "") {
    alert("لازم تدخل النقدية الفعلية بعد العد.");
    return;
  }

  saveStockCount();
  saveClosingDraft();

  const payload = getDailyClosePayload(day, record);
  const cashDiff = payload.cashVariance;

  const stockDiff = payload.stockVariance.filter(
    v => v.variance !== 0
  ).length;

  const confirmMessage = `
مراجعة إغلاق ${day}
المبيعات: ${money(payload.sales)}
صافي الربح التقديري: ${money(payload.netProfit)}
فرق الخزنة: ${money(cashDiff)}
أصناف بها فرق جرد: ${stockDiff}

هل تؤكد الإغلاق النهائي؟
  `;

  if (!confirm(confirmMessage)) return;

  record.closed = true;
  record.closedAt = Date.now();
  record.closing = payload;
  record.orders = clone(payload.orders);
  record.inventorySnapshot = clone(payload.inventorySnapshot);
  record.stockHistory = clone(payload.stockMovementRows);
  record.expenses = clone(payload.expenseRows);

  db.dayState.activeDay = day;

  saveDB();
  renderAll();

  showToast(
    "تم إغلاق اليوم وحفظ تقرير الجرد",
    "success",
    "إقفال اليوم"
  );

  alert(
    "تم إغلاق اليوم وحفظ تقريره. في النسخة التجريبية، اليوم الجديد يبدأ عند تغير التاريخ."
  );
}

/* ========================================
   DAILY HISTORY
======================================== */

function renderDayHistory() {
  if (!isOwner() || !$("dayHistoryContent")) return;

  const days = Object.keys(db.dayArchive || {}).sort().reverse();

  $("dayHistoryContent").innerHTML = days.map(day => {
    const record = db.dayArchive[day];
    const close = record.closing || {};

    return `
      <div class="archive-row">
        <div>
          <strong>${day}</strong>
          <small>
            ${record.closed ? "مغلق" : "مفتوح / لم يتم إقفاله"}
            · ${getDayOrders(day).length} فاتورة
          </small>
        </div>

        <strong>${money(close.sales ?? daySales(day))}</strong>

        <button class="btn outline" data-open-day-report="${day}">
          عرض التقرير
        </button>
      </div>
    `;
  }).join("") || `
    <div class="empty-state">لا يوجد أيام في السجل بعد.</div>
  `;
}

function openSavedDayReport(day) {
  const record = db.dayArchive[day];

  if (!record) return;

  const close = record.closing || {};

  const stockRows = (close.stockVariance || []).map(item => `
    <div class="archive-row">
      <span>${safeText(item.name)}</span>
      <span>متوقع ${item.expected} · فعلي ${item.actual}</span>
      <strong>${item.variance > 0 ? "+" : ""}${item.variance}</strong>
    </div>
  `).join("") || `
    <p class="muted">لا توجد لقطة جرد فعلي محفوظة.</p>
  `;

  const expRows = (close.expenseRows || record.expenses || [])
    .map(e => `
      <div class="archive-row">
        <span>${safeText(e.title)}</span>
        <b>${money(e.amount)}</b>
      </div>
    `).join("") || `
      <p class="muted">لا توجد مصروفات.</p>
  `;

  const report = `
    <div class="stats-grid">
      <article class="stat-card">
        <span>مبيعات</span>
        <strong>${money(close.sales ?? daySales(day))}</strong>
      </article>

      <article class="stat-card">
        <span>تكلفة مبيعات</span>
        <strong>${money(close.costOfGoods || 0)}</strong>
      </article>

      <article class="stat-card">
        <span>مصروفات</span>
        <strong>${money(close.expenses || 0)}</strong>
      </article>

      <article class="stat-card">
        <span>صافي الربح</span>
        <strong>${money(close.netProfit || 0)}</strong>
      </article>

      <article class="stat-card">
        <span>فرق الخزنة</span>
        <strong>${money(close.cashVariance || 0)}</strong>
      </article>

      <article class="stat-card">
        <span>قيمة العجز المخزني</span>
        <strong>${money(close.stockShortageValue || 0)}</strong>
      </article>
    </div>

    <div class="panel">
      <h3>جرد المخزون</h3>
      ${stockRows}
    </div>

    <div class="panel">
      <h3>المصروفات</h3>
      ${expRows}
    </div>

    <button class="btn outline" onclick="window.print()">
      طباعة التقرير
    </button>
  `;

  const dialog = $("savedDayReportModal");

  if (dialog) {
    $("savedDayReportTitle").textContent = `تقرير يوم ${day}`;
    $("savedDayReportBody").innerHTML = report;
    dialog.classList.remove("hidden");
  } else {
    alert(
      `تقرير ${day}\n` +
      `مبيعات: ${money(close.sales ?? daySales(day))}\n` +
      `صافي: ${money(close.netProfit || 0)}\n` +
      `فرق الخزنة: ${money(close.cashVariance || 0)}`
    );
  }
}

/* ========================================
   MONTH HISTORY
======================================== */

function renderMonthHistory() {
  if (!isOwner() || !$("monthHistoryContent")) return;

  const months = [
    ...new Set(
      Object.keys(db.dayArchive || {}).map(day => day.slice(0, 7))
    )
  ].sort().reverse();

  $("monthHistoryContent").innerHTML = months.map(month => {
    const days = Object.keys(db.dayArchive)
      .filter(day => day.startsWith(month));

    const closedDays = days.filter(
      day => db.dayArchive[day].closed
    );

    const sales = closedDays.reduce(      (sum, day) => sum + Number(
        db.dayArchive[day].closing?.sales ?? daySales(day)
      ),
      0
    );

    const profit = closedDays.reduce(
      (sum, day) => sum + Number(
        db.dayArchive[day].closing?.netProfit ??
        (daySales(day) - dayCostOfGoods(day) - dayExpenseTotal(day))
      ),
      0
    );

    const expense = closedDays.reduce(
      (sum, day) => sum + Number(
        db.dayArchive[day].closing?.expenses ?? dayExpenseTotal(day)
      ),
      0
    );

    const shortage = closedDays.reduce(
      (sum, day) => sum + Number(
        db.dayArchive[day].closing?.stockShortageValue || 0
      ),
      0
    );

    const cashVariance = closedDays.reduce(
      (sum, day) => sum + Number(
        db.dayArchive[day].closing?.cashVariance || 0
      ),
      0
    );

    const purchaseTotal = closedDays.reduce(
      (sum, day) => sum + Number(
        db.dayArchive[day].closing?.purchaseTotal ?? dayPurchaseTotal(day)
      ),
      0
    );

    return `
      <button class="archive-card" data-open-month-report="${month}">
        <strong>${month}</strong>

        <span>
          ${closedDays.length} يوم مقفول / ${days.length} يوم مسجل
        </span>

        <b>المبيعات ${money(sales)}</b>

        <small>
          صافي الربح ${money(profit)} · المصروفات ${money(expense)}
        </small>

        <small>المشتريات ${money(purchaseTotal)}</small>

        <small>
          فرق الخزنة ${money(cashVariance)}
          · عجز المخزون ${money(shortage)}
        </small>
      </button>
    `;
  }).join("") || `
    <div class="empty-state">
      لا توجد تقارير شهرية بعد. التقارير تتجمع تلقائيًا من الأيام المقفولة.
    </div>
  `;
}

function openSavedMonthReport(month) {
  const days = Object.keys(db.dayArchive)
    .filter(day => day.startsWith(month))
    .sort();

  const closed = days
    .filter(day => db.dayArchive[day].closed)
    .map(day => ({
      day,
      record: db.dayArchive[day]
    }));

  const val = (item, key) => {
    return item.record.closing?.[key] ??
      (
        key === "sales"
          ? daySales(item.day)
          : key === "costOfGoods"
            ? dayCostOfGoods(item.day)
            : key === "expenses"
              ? dayExpenseTotal(item.day)
              : key === "purchaseTotal"
                ? dayPurchaseTotal(item.day)
                : key === "netProfit"
                  ? daySales(item.day) -
                    dayCostOfGoods(item.day) -
                    dayExpenseTotal(item.day)
                  : 0
      );
  };

  const sum = key => closed.reduce(
    (total, item) => total + Number(val(item, key) || 0),
    0
  );

  const rows = closed.map(item => `
    <div class="archive-row">
      <span>${item.day}</span>
      <b>مبيعات ${money(val(item, "sales"))}</b>
      <span>صافي ${money(val(item, "netProfit"))}</span>

      <button class="btn outline" data-open-day-report="${item.day}">
        تفاصيل اليوم
      </button>
    </div>
  `).join("");

  const body = `
    <div class="stats-grid">
      <article class="stat-card">
        <span>المبيعات</span>
        <strong>${money(sum("sales"))}</strong>
      </article>

      <article class="stat-card">
        <span>تكلفة المبيعات</span>
        <strong>${money(sum("costOfGoods"))}</strong>
      </article>

      <article class="stat-card">
        <span>المصروفات</span>
        <strong>${money(sum("expenses"))}</strong>
      </article>

      <article class="stat-card">
        <span>مشتريات المخزون</span>
        <strong>${money(sum("purchaseTotal"))}</strong>
      </article>

      <article class="stat-card">
        <span>صافي الربح</span>
        <strong>${money(sum("netProfit"))}</strong>
      </article>

      <article class="stat-card">
        <span>فرق الخزنة</span>
        <strong>${money(sum("cashVariance"))}</strong>
      </article>

      <article class="stat-card">
        <span>عجز مخزون</span>
        <strong>${money(sum("stockShortageValue"))}</strong>
      </article>
    </div>

    <div class="panel">
      <h3>أيام الشهر</h3>
      ${rows || "لا توجد أيام مقفولة"}
    </div>
  `;

  const modal = $("savedDayReportModal");

  if (modal) {
    $("savedDayReportTitle").textContent = `تقرير شهر ${month}`;
    $("savedDayReportBody").innerHTML = body;
    modal.classList.remove("hidden");
  }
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
  db.settings.ps4 = Math.max(
    0,
    Number($("pricePS4").value) || 0
  );

  db.settings.ps5 = Math.max(
    0,
    Number($("pricePS5").value) || 0
  );

  db.settings.billiard = Math.max(
    0,
    Number($("priceBilliard").value) || 0
  );

  db.settings.ping = Math.max(
    0,
    Number($("pricePing").value) || 0
  );

  db.settings.billiardGame = Math.max(
    0,
    Number($("gamePriceBilliard").value) || 0
  );

  db.settings.pingGame = Math.max(
    0,
    Number($("gamePricePing").value) || 0
  );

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
    return;  }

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
}

/* ========================================
   SESSION SELECT FOR POS
======================================== */

function updateSessionSelect() {
  const select = $("orderSession");

  if (!select) return;

  const current = select.value;

  const active = db.sessions.filter(
    session => !session.endedAt
  );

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
  const loginForm = $("loginForm");

  if (loginForm && !loginForm.dataset.loginBound) {
    loginForm.addEventListener("submit", event => {
      event.preventDefault();
      login();
    });

    loginForm.dataset.loginBound = "true";
  }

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

  if ($("archiveBackBtn")) {
    $("archiveBackBtn").addEventListener("click", renderArchive);
  }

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

    if (button.dataset.addProduct) {
      addToCart(button.dataset.addProduct);
    }

    if (button.dataset.cartPlus) {
      changeCartQuantity(button.dataset.cartPlus, 1);
    }

    if (button.dataset.cartMinus) {
      changeCartQuantity(button.dataset.cartMinus, -1);
    }

    if (button.dataset.editPending) {
      editPending(button.dataset.editPending);
    }

    if (button.dataset.settlePending) {
      settlePending(button.dataset.settlePending);
    }

    if (button.dataset.deletePending) {
      removePending(button.dataset.deletePending);
    }

    if (button.dataset.startSession) {
      openSessionModal(button.dataset.startSession);
    }

    if (button.dataset.pause) {
      pauseSession(button.dataset.pause);
    }

    if (button.dataset.resume) {
      resumeSession(button.dataset.resume);
    }

    if (button.dataset.extend) {
      extendSession(button.dataset.extend);
    }

    if (button.dataset.addGame) {
      addGame(button.dataset.addGame);
    }

    if (button.dataset.endSession) {
      endSession(button.dataset.endSession);
    }

    if (button.dataset.receipt) {
      showReceipt(button.dataset.receipt);
    }

    if (button.dataset.sessionOrder) {
      const session = getSession(button.dataset.sessionOrder);
      const resource = session && getResource(session.resourceId);

      if (session && resource) {
        clearCart();

        $("orderTitle").value =
          resource.name + (session.customer ? " - " + session.customer : "");

        $("orderSession").value = session.id;

        navigate("pos");
        renderCart();
      }
    }

    if (button.dataset.archiveMonth) {
      openArchiveMonth(button.dataset.archiveMonth);
    }

    if (button.dataset.openDayReport) {
      openSavedDayReport(button.dataset.openDayReport);
    }

    if (button.dataset.openMonthReport) {
      openSavedMonthReport(button.dataset.openMonthReport);
    }

    if (button.dataset.archiveDay) {
      openArchiveDay(button.dataset.archiveDay);
    }

    if (button.dataset.editArchiveOrder) {
      editArchivedOrder(
        button.dataset.editArchiveOrder,
        button.dataset.archiveDay
      );
    }

    if (button.dataset.saveArchiveNotes) {
      saveArchiveNotes(button.dataset.saveArchiveNotes);
    }

    if (button.dataset.editProduct) {
      openProductModal(button.dataset.editProduct);
    }

    if (button.dataset.deleteProduct) {
      deleteProduct(button.dataset.deleteProduct);
    }

    if (button.dataset.stockAdd) {
      adjustStock(button.dataset.stockAdd, 1);
    }

    if (button.dataset.stockRemove) {
      adjustStock(button.dataset.stockRemove, -1);
    }
  });
}

/* ========================================
   START
======================================== */

init();
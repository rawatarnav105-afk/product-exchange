/* ==========================================================================
   JECRC Hostel Exchange — Data & API Layer (js/api.js)
   Automatically connects to backend/server.py (real SQLite + SMTP Email OTP).
   If opened directly without Python running, it switches to Local Preview
   mode so you can still inspect and test every screen immediately.
   ========================================================================== */

const ALLOWED_HOSTELS = ["BH-1", "BH-2", "BH-3", "GIRLS HOSTEL"];
const EMAIL_REGEX = /^[a-z0-9._%+-]+@jecrcu\.edu\.in$/;

// Clean HTML escaper to prevent XSS when displaying user titles or chat text
function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isValidCollegeEmail(email) {
  return EMAIL_REGEX.test(String(email || "").trim().toLowerCase());
}

function formatHostelClass(hostel) {
  return "hostel-" + String(hostel || "").replace(/\s+/g, "-");
}

function formatPrice(price, exchangeType) {
  if (exchangeType === "free" || Number(price) === 0) return "Free";
  if (exchangeType === "swap") return "Swap · ₹" + Math.round(Number(price));
  return "₹" + Math.round(Number(price));
}

function formatTime(isoStr) {
  if (!isoStr) return "";
  const normalized = isoStr.includes("T") ? isoStr : isoStr.replace(" ", "T") + "Z";
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return isoStr;
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatActiveUsers(count) {
  const n = Number(count) || 0;
  if (n >= 100) {
    return `${Math.floor(n / 10) * 10}+ active users`;
  }
  return `${n} active ${n === 1 ? "user" : "users"}`;
}

// ---------------------------------------------------------------------------
// Local Preview Store (used ONLY when backend/server.py is not running)
// ---------------------------------------------------------------------------
const LOCAL_DB_KEY = "jecrc_hostel_exchange_preview_v1";
const LOCAL_SESSION_KEY = "jecrc_hostel_exchange_session_v1";

function getImagePathPrefix() {
  return "images/";
}

async function sha256Hex(text) {
  if (window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback simple hash if file:// disables crypto.subtle in an older browser
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function randomHex(len = 16) {
  const arr = new Uint8Array(len);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateSixDigitOtp() {
  const buf = new Uint32Array(1);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(buf);
    return String(buf[0] % 1000000).padStart(6, "0");
  }
  return String(Math.floor(Math.random() * 1000000)).padStart(6, "0");
}

function nowUtcStr() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function loadLocalDb() {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore corrupted storage
  }
  const prefix = getImagePathPrefix();
  const seeded = {
    nextUserId: 9,
    nextProductId: 16,
    nextChatId: 1,
    nextMsgId: 1,
    users: [
      { id: 1, email: "demo.bh1a@jecrcu.edu.in", hostel: "BH-1", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 2, email: "demo.bh1b@jecrcu.edu.in", hostel: "BH-1", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 3, email: "demo.bh2a@jecrcu.edu.in", hostel: "BH-2", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 4, email: "demo.bh2b@jecrcu.edu.in", hostel: "BH-2", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 5, email: "demo.bh3a@jecrcu.edu.in", hostel: "BH-3", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 6, email: "demo.bh3b@jecrcu.edu.in", hostel: "BH-3", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 7, email: "demo.girls1@jecrcu.edu.in", hostel: "GIRLS HOSTEL", is_verified: true, salt: "s", password_hash: "locked" },
      { id: 8, email: "demo.girls2@jecrcu.edu.in", hostel: "GIRLS HOSTEL", is_verified: true, salt: "s", password_hash: "locked" }
    ],
    otps: [],
    products: [
      // Row 1: Tools
      { id: 1, seller_id: 1, category: "tools", title: "Rechargeable LED Study Desk Lamp", price: 280, exchange_type: "sell", condition: "Like New", description: "3 brightness modes, USB charging cable included. Great for night study.", image_data: prefix + "tool-lamp.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 2, seller_id: 3, category: "tools", title: "Casio FX-991EX Scientific Calculator", price: 650, exchange_type: "sell", condition: "Good", description: "Works perfectly, selling my spare calculator.", image_data: prefix + "tool-calc.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 3, seller_id: 7, category: "tools", title: "1.5L Electric Kettle (Steel Body)", price: 450, exchange_type: "sell", condition: "Like New", description: "Clean and fast boiling, barely used for two months.", image_data: prefix + "tool-kettle.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      // Row 2: Food
      { id: 4, seller_id: 5, category: "food", title: "Unopened Roasted Makhana & Trail Mix Pack", price: 140, exchange_type: "sell", condition: "Unused / Sealed", description: "Bought extra packs before exams, sealed with 4 months expiry left.", image_data: prefix + "food-snacks.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 5, seller_id: 4, category: "food", title: "Pack of 4 Instant Cup Noodles", price: 110, exchange_type: "swap", condition: "Unused / Sealed", description: "Open to swapping for biscuits or cold coffee!", image_data: prefix + "food-noodles.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 6, seller_id: 8, category: "food", title: "Sealed Instant Coffee Jar (100g)", price: 190, exchange_type: "sell", condition: "Unused / Sealed", description: "Extra jar from home, completely sealed.", image_data: prefix + "food-coffee.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      // Row 3: Clothes
      { id: 7, seller_id: 2, category: "clothes", title: "Oversized Olive Cotton Hoodie (L)", price: 500, exchange_type: "sell", condition: "Like New", description: "Worn only twice, washed and crisp.", image_data: prefix + "cloth-hoodie.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 8, seller_id: 7, category: "clothes", title: "Light Wash Denim Jacket (M)", price: 680, exchange_type: "sell", condition: "Good", description: "Comfortable fit for campus evenings, clean condition.", image_data: prefix + "cloth-jacket.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 9, seller_id: 6, category: "clothes", title: "White Canvas Sneakers (UK 9)", price: 550, exchange_type: "swap", condition: "Like New", description: "Slightly loose for me. Happy to sell or swap for UK 8.", image_data: prefix + "cloth-shoes.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      // Row 4: Books
      { id: 10, seller_id: 3, category: "books", title: "Data Structures & Algorithms (Clean Copy)", price: 260, exchange_type: "sell", condition: "Good", description: "Minimal pencil notes, all pages intact.", image_data: prefix + "book-dsa.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 11, seller_id: 1, category: "books", title: "Engineering Mathematics Vol. II", price: 220, exchange_type: "sell", condition: "Good", description: "Helpful solved PYQs written lightly in margins.", image_data: prefix + "book-math.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 12, seller_id: 8, category: "books", title: "Python Programming Essentials Guide", price: 0, exchange_type: "free", condition: "Like New", description: "Giving away free to a junior who needs it for Semester 1.", image_data: prefix + "book-python.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      // Row 5: Unused Cosmetics & Skincare
      { id: 13, seller_id: 7, category: "skincare", title: "Vitamin C Brightening Serum (30ml)", price: 320, exchange_type: "sell", condition: "Unused / Sealed", description: "Box sealed, received as duplicate gift. Expiry: 2027.", image_data: prefix + "skin-serum.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 14, seller_id: 8, category: "skincare", title: "SPF 50 Matte Sunscreen Gel (50g)", price: 290, exchange_type: "sell", condition: "Unused / Sealed", description: "Factory foil seal intact, unopened.", image_data: prefix + "skin-sunscreen.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() },
      { id: 15, seller_id: 5, category: "skincare", title: "Ceramide Barrier Moisturizer (100g)", price: 240, exchange_type: "sell", condition: "Unused / Sealed", description: "Completely unused, sealed cap. Wrong skin type order.", image_data: prefix + "skin-moisturizer.svg", is_sold: false, is_deleted: false, created_at: nowUtcStr() }
    ],
    chats: [],
    messages: [],
    reports: []
  };
  saveLocalDb(seeded);
  return seeded;
}

function saveLocalDb(db) {
  localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
}

function getLocalSessionUser(db) {
  const uid = Number(localStorage.getItem(LOCAL_SESSION_KEY));
  if (!uid) return null;
  return db.users.find((u) => u.id === uid && u.is_verified) || null;
}

// ---------------------------------------------------------------------------
// Unified API Client (server.py when available, localStorage preview otherwise)
// ---------------------------------------------------------------------------
const api = {
  mode: "detecting",
  smtpConfigured: false,

  async init() {
    if (location.protocol === "file:") {
      this.mode = "local";
      return this.mode;
    }
    try {
      const res = await fetch("/api/stats", { credentials: "same-origin" });
      if (res.ok && (res.headers.get("content-type") || "").includes("application/json")) {
        const data = await res.json();
        this.mode = "server";
        this.smtpConfigured = Boolean(data.smtp_configured);
        return this.mode;
      }
    } catch {
      // Backend not running — use local preview
    }
    this.mode = "local";
    return this.mode;
  },

  async request(path, options = {}) {
    const res = await fetch(path, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Something went wrong. Please try again.");
    }
    return data;
  },

  // ---- Stats ----
  async getStats() {
    if (this.mode === "server") {
      return this.request("/api/stats");
    }
    const db = loadLocalDb();
    return {
      mode: "local",
      smtp_configured: false,
      active_users: db.users.filter((u) => u.is_verified).length,
      active_listings: db.products.filter((p) => !p.is_deleted && !p.is_sold).length
    };
  },

  // ---- Auth ----
  async getMe() {
    if (this.mode === "server") {
      return this.request("/api/auth/me");
    }
    const db = loadLocalDb();
    const user = getLocalSessionUser(db);
    if (!user) return { authenticated: false, user: null };
    const unread = db.messages.filter((m) => {
      const chat = db.chats.find((c) => c.id === m.chat_id);
      return chat && (chat.buyer_id === user.id || chat.seller_id === user.id) && m.sender_id !== user.id && !m.is_read;
    }).length;
    return { authenticated: true, user: { id: user.id, hostel: user.hostel, unread_messages: unread } };
  },

  async signupRequestOtp(email, password, hostel) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/signup/request-otp", {
        method: "POST",
        body: JSON.stringify({ email, password, hostel })
      });
    }
    if (!isValidCollegeEmail(email)) throw new Error("Only valid @jecrcu.edu.in college email IDs are allowed.");
    if (!ALLOWED_HOSTELS.includes(hostel)) throw new Error("Please select one of: BH-1, BH-2, BH-3, GIRLS HOSTEL.");
    if (String(password).length < 8) throw new Error("Password must be at least 8 characters long.");

    const db = loadLocalDb();
    const existing = db.users.find((u) => u.email === email);
    if (existing && existing.is_verified) {
      throw new Error("An account with this @jecrcu.edu.in email already exists. Please log in.");
    }
    const salt = randomHex(12);
    const pwHash = await sha256Hex(salt + ":" + password);
    if (existing) {
      existing.salt = salt;
      existing.password_hash = pwHash;
      existing.hostel = hostel;
    } else {
      db.users.push({
        id: db.nextUserId++,
        email,
        salt,
        password_hash: pwHash,
        hostel,
        is_verified: false
      });
    }
    const otp = generateSixDigitOtp();
    db.otps = db.otps.filter((o) => !(o.email === email && o.purpose === "signup"));
    db.otps.push({
      email,
      purpose: "signup",
      code_hash: await sha256Hex(otp),
      attempts: 0,
      expires_at: Date.now() + 10 * 60 * 1000
    });
    saveLocalDb(db);
    return {
      ok: true,
      message: "Preview mode: start backend/server.py with SMTP to send real emails.",
      smtp_configured: false,
      dev_otp: otp
    };
  },

  async signupVerifyOtp(email, otp) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/signup/verify", {
        method: "POST",
        body: JSON.stringify({ email, otp })
      });
    }
    const db = loadLocalDb();
    await this._verifyLocalOtp(db, email, "signup", otp);
    const user = db.users.find((u) => u.email === email);
    if (!user) throw new Error("Account not found. Please sign up again.");
    user.is_verified = true;
    saveLocalDb(db);
    localStorage.setItem(LOCAL_SESSION_KEY, String(user.id));
    return { ok: true, user: { id: user.id, hostel: user.hostel } };
  },

  async login(email, password) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });
    }
    if (!isValidCollegeEmail(email)) throw new Error("Only @jecrcu.edu.in email IDs can log in.");
    const db = loadLocalDb();
    const user = db.users.find((u) => u.email === email);
    if (!user) throw new Error("Incorrect email or password.");
    const checkHash = await sha256Hex(user.salt + ":" + password);
    if (checkHash !== user.password_hash) throw new Error("Incorrect email or password.");
    if (!user.is_verified) throw new Error("Please complete OTP verification first using Sign Up.");
    localStorage.setItem(LOCAL_SESSION_KEY, String(user.id));
    return { ok: true, user: { id: user.id, hostel: user.hostel } };
  },

  async loginRequestOtp(email) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/login/request-otp", {
        method: "POST",
        body: JSON.stringify({ email })
      });
    }
    if (!isValidCollegeEmail(email)) throw new Error("Only @jecrcu.edu.in college email IDs are allowed.");
    const db = loadLocalDb();
    const user = db.users.find((u) => u.email === email && u.is_verified);
    if (!user) throw new Error("No verified account found for this email. Please sign up first.");
    const otp = generateSixDigitOtp();
    db.otps = db.otps.filter((o) => !(o.email === email && o.purpose === "login"));
    db.otps.push({
      email,
      purpose: "login",
      code_hash: await sha256Hex(otp),
      attempts: 0,
      expires_at: Date.now() + 10 * 60 * 1000
    });
    saveLocalDb(db);
    return {
      ok: true,
      message: "Preview mode: start backend/server.py with SMTP to send real emails.",
      smtp_configured: false,
      dev_otp: otp
    };
  },

  async loginVerifyOtp(email, otp) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/login/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email, otp })
      });
    }
    const db = loadLocalDb();
    await this._verifyLocalOtp(db, email, "login", otp);
    const user = db.users.find((u) => u.email === email && u.is_verified);
    if (!user) throw new Error("Account not found.");
    saveLocalDb(db);
    localStorage.setItem(LOCAL_SESSION_KEY, String(user.id));
    return { ok: true, user: { id: user.id, hostel: user.hostel } };
  },

  async resetRequestOtp(email) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/reset/request-otp", {
        method: "POST",
        body: JSON.stringify({ email })
      });
    }
    if (!isValidCollegeEmail(email)) throw new Error("Only @jecrcu.edu.in college email IDs are allowed.");
    const db = loadLocalDb();
    const user = db.users.find((u) => u.email === email && u.is_verified);
    if (!user) throw new Error("No verified account found for this email.");
    const otp = generateSixDigitOtp();
    db.otps = db.otps.filter((o) => !(o.email === email && o.purpose === "reset"));
    db.otps.push({
      email,
      purpose: "reset",
      code_hash: await sha256Hex(otp),
      attempts: 0,
      expires_at: Date.now() + 10 * 60 * 1000
    });
    saveLocalDb(db);
    return { ok: true, message: "Preview mode OTP ready.", smtp_configured: false, dev_otp: otp };
  },

  async resetConfirm(email, otp, newPassword) {
    email = email.trim().toLowerCase();
    if (this.mode === "server") {
      return this.request("/api/auth/reset/confirm", {
        method: "POST",
        body: JSON.stringify({ email, otp, new_password: newPassword })
      });
    }
    if (String(newPassword).length < 8) throw new Error("New password must be at least 8 characters long.");
    const db = loadLocalDb();
    await this._verifyLocalOtp(db, email, "reset", otp);
    const user = db.users.find((u) => u.email === email);
    if (!user) throw new Error("Account not found.");
    user.salt = randomHex(12);
    user.password_hash = await sha256Hex(user.salt + ":" + newPassword);
    saveLocalDb(db);
    return { ok: true, message: "Password updated. You can now log in." };
  },

  async _verifyLocalOtp(db, email, purpose, otpInput) {
    const cleanOtp = String(otpInput || "").trim();
    if (!/^\d{6}$/.test(cleanOtp)) throw new Error("Please enter the 6-digit OTP code.");
    const rec = db.otps.find((o) => o.email === email && o.purpose === purpose);
    if (!rec) throw new Error("No active OTP found. Please request a new code.");
    if (Date.now() > rec.expires_at) {
      db.otps = db.otps.filter((o) => o !== rec);
      saveLocalDb(db);
      throw new Error("This OTP has expired. Please request a new code.");
    }
    if (rec.attempts >= 5) {
      db.otps = db.otps.filter((o) => o !== rec);
      saveLocalDb(db);
      throw new Error("Too many wrong attempts. Please request a new OTP.");
    }
    const candidateHash = await sha256Hex(cleanOtp);
    if (candidateHash !== rec.code_hash) {
      rec.attempts += 1;
      saveLocalDb(db);
      throw new Error(`Incorrect OTP. ${5 - rec.attempts} attempt(s) remaining.`);
    }
    db.otps = db.otps.filter((o) => o !== rec);
  },

  async logout() {
    if (this.mode === "server") {
      return this.request("/api/auth/logout", { method: "POST" });
    }
    localStorage.removeItem(LOCAL_SESSION_KEY);
    return { ok: true };
  },

  // ---- Products (Strictly Anonymous!) ----
  async listProducts({ hostel = "", q = "" } = {}) {
    if (this.mode === "server") {
      const params = new URLSearchParams();
      if (hostel) params.set("hostel", hostel);
      if (q) params.set("q", q);
      const query = params.toString() ? "?" + params.toString() : "";
      return this.request("/api/products" + query);
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    const search = q.trim().toLowerCase();
    const products = db.products
      .filter((p) => !p.is_deleted)
      .map((p) => {
        const seller = db.users.find((u) => u.id === p.seller_id);
        return {
          id: p.id,
          category: p.category,
          title: p.title,
          price: p.price,
          exchange_type: p.exchange_type,
          condition: p.condition,
          description: p.description,
          image_data: p.image_data,
          is_sold: Boolean(p.is_sold),
          is_mine: Boolean(me && p.seller_id === me.id),
          hostel: seller ? seller.hostel : "BH-1",
          created_at: p.created_at
        };
      })
      .filter((p) => !hostel || p.hostel === hostel)
      .filter(
        (p) =>
          !search ||
          p.title.toLowerCase().includes(search) ||
          p.description.toLowerCase().includes(search) ||
          p.hostel.toLowerCase().includes(search)
      )
      .sort((a, b) => Number(a.is_sold) - Number(b.is_sold) || b.id - a.id);

    return { products };
  },

  async createProduct(payload) {
    if (this.mode === "server") {
      return this.request("/api/products", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    if (!me) throw new Error("Please log in to post a product.");
    const defaults = {
      tools: "images/tool-lamp.svg",
      food: "images/food-snacks.svg",
      clothes: "images/cloth-hoodie.svg",
      books: "images/book-dsa.svg",
      skincare: "images/skin-serum.svg"
    };
    const item = {
      id: db.nextProductId++,
      seller_id: me.id,
      category: payload.category,
      title: String(payload.title || "").trim().slice(0, 90),
      price: payload.exchange_type === "free" ? 0 : Math.max(0, Number(payload.price) || 0),
      exchange_type: payload.exchange_type || "sell",
      condition: payload.condition || "Good",
      description: String(payload.description || "").trim().slice(0, 320),
      image_data: payload.image_data || defaults[payload.category] || "images/tool-lamp.svg",
      is_sold: false,
      is_deleted: false,
      created_at: nowUtcStr()
    };
    db.products.push(item);
    saveLocalDb(db);
    return { ok: true, product: { ...item, is_mine: true, hostel: me.hostel } };
  },

  async toggleSold(productId) {
    if (this.mode === "server") {
      return this.request(`/api/products/${productId}/sold`, { method: "POST" });
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    const prod = db.products.find((p) => p.id === Number(productId) && !p.is_deleted);
    if (!me || !prod || prod.seller_id !== me.id) throw new Error("You can only update your own listings.");
    prod.is_sold = !prod.is_sold;
    saveLocalDb(db);
    return { ok: true, is_sold: prod.is_sold };
  },

  async deleteProduct(productId) {
    if (this.mode === "server") {
      return this.request(`/api/products/${productId}`, { method: "DELETE" });
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    const prod = db.products.find((p) => p.id === Number(productId) && !p.is_deleted);
    if (!me || !prod || prod.seller_id !== me.id) throw new Error("You can only delete your own listings.");
    prod.is_deleted = true;
    saveLocalDb(db);
    return { ok: true };
  },

  // ---- Private Anonymous Chats ----
  async openChat(productId) {
    if (this.mode === "server") {
      return this.request("/api/chats/open", {
        method: "POST",
        body: JSON.stringify({ product_id: productId })
      });
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    if (!me) throw new Error("Please log in to start a private chat.");
    const prod = db.products.find((p) => p.id === Number(productId) && !p.is_deleted);
    if (!prod) throw new Error("Listing not found.");
    if (prod.seller_id === me.id) throw new Error("This is your own listing.");
    const seller = db.users.find((u) => u.id === prod.seller_id);
    let chat = db.chats.find((c) => c.product_id === prod.id && c.buyer_id === me.id);
    if (!chat) {
      chat = {
        id: db.nextChatId++,
        product_id: prod.id,
        buyer_id: me.id,
        seller_id: prod.seller_id,
        created_at: nowUtcStr(),
        updated_at: nowUtcStr()
      };
      db.chats.push(chat);
      saveLocalDb(db);
    }
    return {
      chat: {
        id: chat.id,
        product_id: prod.id,
        product_title: prod.title,
        product_price: prod.price,
        exchange_type: prod.exchange_type,
        product_image: prod.image_data,
        other_hostel: seller ? seller.hostel : "BH-1",
        other_role: "Seller"
      }
    };
  },

  async listChats() {
    if (this.mode === "server") {
      return this.request("/api/chats");
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    if (!me) return { chats: [] };
    const chats = db.chats
      .filter((c) => c.buyer_id === me.id || c.seller_id === me.id)
      .map((c) => {
        const prod = db.products.find((p) => p.id === c.product_id);
        const otherId = c.buyer_id === me.id ? c.seller_id : c.buyer_id;
        const other = db.users.find((u) => u.id === otherId);
        const thread = db.messages.filter((m) => m.chat_id === c.id);
        const last = thread[thread.length - 1];
        const unread = thread.filter((m) => m.sender_id !== me.id && !m.is_read).length;
        return {
          id: c.id,
          product_id: c.product_id,
          product_title: prod ? prod.title : "Listing",
          product_price: prod ? prod.price : 0,
          exchange_type: prod ? prod.exchange_type : "sell",
          product_image: prod ? prod.image_data : "images/tool-lamp.svg",
          other_hostel: other ? other.hostel : "BH-1",
          other_role: c.buyer_id === me.id ? "Seller" : "Buyer",
          last_message: last ? last.body : "",
          unread_count: unread,
          updated_at: c.updated_at
        };
      })
      .sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
    return { chats };
  },

  async getMessages(chatId) {
    if (this.mode === "server") {
      return this.request(`/api/chats/${chatId}/messages`);
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    const chat = db.chats.find((c) => c.id === Number(chatId));
    if (!me || !chat || (chat.buyer_id !== me.id && chat.seller_id !== me.id)) {
      throw new Error("Access denied. This chat is private.");
    }
    const msgs = db.messages
      .filter((m) => m.chat_id === chat.id)
      .map((m) => {
        if (m.sender_id !== me.id) m.is_read = true;
        return {
          id: m.id,
          body: m.body,
          created_at: m.created_at,
          is_mine: m.sender_id === me.id
        };
      });
    saveLocalDb(db);
    return { messages: msgs };
  },

  async sendMessage(chatId, body) {
    if (this.mode === "server") {
      return this.request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        body: JSON.stringify({ body })
      });
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    const chat = db.chats.find((c) => c.id === Number(chatId));
    if (!me || !chat || (chat.buyer_id !== me.id && chat.seller_id !== me.id)) {
      throw new Error("Access denied. This chat is private.");
    }
    const clean = String(body || "").trim();
    if (!clean) throw new Error("Please type a message.");
    const msg = {
      id: db.nextMsgId++,
      chat_id: chat.id,
      sender_id: me.id,
      body: clean.slice(0, 1000),
      is_read: false,
      created_at: nowUtcStr()
    };
    db.messages.push(msg);
    chat.updated_at = msg.created_at;
    saveLocalDb(db);
    return { ok: true, message: { id: msg.id, body: msg.body, created_at: msg.created_at, is_mine: true } };
  },

  async createReport({ product_id = null, chat_id = null, reason }) {
    if (this.mode === "server") {
      return this.request("/api/reports", {
        method: "POST",
        body: JSON.stringify({ product_id, chat_id, reason })
      });
    }
    const db = loadLocalDb();
    const me = getLocalSessionUser(db);
    if (!me) throw new Error("Please log in to submit a report.");
    db.reports.push({
      reporter_id: me.id,
      product_id,
      chat_id,
      reason: String(reason || "").slice(0, 400),
      created_at: nowUtcStr()
    });
    saveLocalDb(db);
    return { ok: true, message: "Report submitted confidentially." };
  }
};


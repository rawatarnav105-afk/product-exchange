Warning: truncated output (original token count: 12387)
Total output lines: 1168

"""
JECRC Hostel Exchange — Simple, Secure Zero-Dependency Backend
Uses only Python's standard library (no pip install needed!).

How to run:
    python backend/server.py

Then open:
    http://localhost:8000

Features:
- Real SQLite database stored at backend/hostel_exchange.db
- Strict @jecrcu.edu.in college email validation
- 6-digit Email OTP verification (real SMTP via backend/.env)
- Only 4 allowed hostels: BH-1, BH-2, BH-3, GIRLS HOSTEL
- Hashed passwords (scrypt + random salt) & hashed HttpOnly session tokens
- Completely anonymous product listings (emails are NEVER returned)
- Strictly private 1-to-1 chats (only the buyer and seller can read/write)
"""

from __future__ import annotations

import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

# ---------------------------------------------------------------------------
# Paths & Configuration
# ---------------------------------------------------------------------------
BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
DB_PATH = BACKEND_DIR / "hostel_exchange.db"
SCHEMA_PATH = BACKEND_DIR / "database_schema.sql"
ENV_PATH = BACKEND_DIR / ".env"

ALLOWED_HOSTELS = ("BH-1", "BH-2", "BH-3", "GIRLS HOSTEL")
ALLOWED_CATEGORIES = ("tools", "food", "clothes", "books", "skincare")
ALLOWED_EXCHANGE_TYPES = ("sell", "swap", "free")
EMAIL_PATTERN = re.compile(r"^[a-z0-9._%+-]+@jecrcu\.edu\.in$")
SESSION_COOKIE_NAME = "jecrc_session"
SESSION_DAYS = 7
OTP_EXPIRY_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SEC = 60
MAX_BODY_BYTES = 3 * 1024 * 1024  # 3 MB max (supports compressed photo upload)


def load_env(path: Path) -> None:
    """Load simple KEY=VALUE pairs from backend/.env if the file exists."""
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


load_env(ENV_PATH)

PORT = int(os.environ.get("PORT", "8000"))
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASS = os.environ.get("SMTP_PASS", "")
SMTP_FROM = os.environ.get("SMTP_FROM", "JECRC Hostel Exchange <no-reply@jecrcu.edu.in>")
SMTP_USE_TLS = os.environ.get("SMTP_USE_TLS", "true").lower() == "true"
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"
SEED_SAMPLE_DATA = os.environ.get("SEED_SAMPLE_DATA", "true").lower() == "true"
SMTP_CONFIGURED = bool(SMTP_HOST and SMTP_USER and SMTP_PASS)

# Simple in-memory rate limiter: key -> list of request timestamps
_rate_buckets: dict[str, list[float]] = defaultdict(list)


def is_rate_limited(bucket_key: str, max_requests: int = 12, window_sec: int = 60) -> bool:
    now = time.time()
    recent = [t for t in _rate_buckets[bucket_key] if now - t < window_sec]
    _rate_buckets[bucket_key] = recent
    if len(recent) >= max_requests:
        return True
    recent.append(now)
    return False


# ---------------------------------------------------------------------------
# Security Helpers (Password Hashing, OTP Hashing, Session Tokens)
# ---------------------------------------------------------------------------
def utc_now_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def utc_future_str(minutes: int = 0, days: int = 0) -> str:
    dt = datetime.now(timezone.utc) + timedelta(minutes=minutes, days=days)
    return dt.strftime("%Y-%m-%d %H:%M:%S")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, derived_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(derived_hex)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def sha256_text(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def normalize_email(raw: str) -> str:
    return (raw or "").strip().lower()


def is_valid_college_email(email: str) -> bool:
    # Rejects subdomains like @fake.jecrcu.edu.in and trailing junk
    return bool(EMAIL_PATTERN.fullmatch(email))


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def send_otp_email(to_email: str, otp_code: str, purpose: str) -> bool:
    """Send 6-digit OTP via SMTP. Returns True if real email was sent."""
    label = {
        "signup": "Verify your account",
        "login": "Your login code",
        "reset": "Reset your password",
    }.get(purpose, "Verification code")

    if not SMTP_CONFIGURED:
        print(f"\n[DEV MODE — SMTP not configured] OTP for {to_email} ({purpose}): {otp_code}\n")
        return False

    msg = EmailMessage()
    msg["Subject"] = f"{otp_code} — JECRC Hostel Exchange ({label})"
    msg["From"] = SMTP_FROM
    msg["To"] = to_email
    msg.set_content(
        f"Hi student,\n\n"
        f"Your 6-digit OTP for JECRC Hostel Exchange ({label}) is:\n\n"
        f"    {otp_code}\n\n"
        f"This code expires in {OTP_EXPIRY_MINUTES} minutes.\n"
        f"Never share this code with anyone.\n"
        f"If you did not request this, you can safely ignore this email.\n"
    )

    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
        if SMTP_USE_TLS:
            server.starttls()
        server.login(SMTP_USER, SMTP_PASS)
        server.send_message(msg)
    return True


# ---------------------------------------------------------------------------
# Database Setup & Optional Sample Seed Data
# ---------------------------------------------------------------------------
def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    with get_db() as conn:
        conn.executescript(schema_sql)
        if SEED_SAMPLE_DATA:
            user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if user_count == 0:
                seed_sample_data(conn)


def seed_sample_data(conn: sqlite3.Connection) -> None:
    """Adds clean anonymous demo listings so all 5 rows look populated on first launch."""
    demo_accounts = [
        ("demo.bh1a@jecrcu.edu.in", "BH-1"),
        ("demo.bh1b@jecrcu.edu.in", "BH-1"),
        ("demo.bh2a@jecrcu.edu.in", "BH-2"),
        ("demo.bh2b@jecrcu.edu.in", "BH-2"),
        ("demo.bh3a@jecrcu.edu.in", "BH-3"),
        ("demo.bh3b@jecrcu.edu.in", "BH-3"),
        ("demo.girls1@jecrcu.edu.in", "GIRLS HOSTEL"),
        ("demo.girls2@jecrcu.edu.in", "GIRLS HOSTEL"),
    ]
    user_ids: dict[str, int] = {}
    for email, hostel in demo_accounts:
        random_pw = hash_password(secrets.token_urlsafe(18))
        cur = conn.execute(
            "INSERT INTO users (email, password_hash, hostel, is_verified) VALUES (?, ?, ?, 1)",
            (email, random_pw, hostel),
        )
        user_ids[email] = cur.lastrowid

    sample_products = [
        # Row 1: Tools
        ("demo.bh1a@jecrcu.edu.in", "tools", "Rechargeable LED Study Desk Lamp", 280, "sell", "Like New", "3 brightness modes, USB charging cable included. Great for night study.", "/images/tool-lamp.svg"),
        ("demo.bh2a@jecrcu.edu.in", "tools", "Casio FX-991EX Scientific Calculator", 650, "sell", "Good", "Works perfectly, moving to final year so selling my spare one.", "/images/tool-calc.svg"),
        ("demo.girls1@jecrcu.edu.in", "tools", "1.5L Electric Kettle (Steel Body)", 450, "sell", "Like New", "Clean and fast boiling, barely used for two months.", "/images/tool-kettle.svg"),
        # Row 2: Food
        ("demo.bh3a@jecrcu.edu.in", "food", "Unopened Roasted Makhana & Trail Mix Pack", 140, "sell", "Unused / Sealed", "Bought extra packs before exams, sealed with 4 months expiry left.", "/images/food-snacks.svg"),
        ("demo.bh2b@jecrcu.edu.in", "food", "Pack of 4 Instant Cup Noodles", 110, "swap", "Unused / Sealed", "Open to swapping for biscuits or cold coffee!", "/images/food-noodles.svg"),
        ("demo.girls2@jecrcu.edu.in", "food", "Sealed Instant Coffee Jar (100g)", 190, "sell", "Unused / Sealed", "Extra jar from home, completely sealed.", "/images/food-coffee.svg"),
        # Row 3: Clothes
        ("demo.bh1b@jecrcu.edu.in", "clothes", "Oversized Olive Cotton Hoodie (L)", 500, "sell", "Like New", "Worn only twice, washed and crisp.", "/images/cloth-hoodie.svg"),
        ("demo.girls1@jecrcu.edu.in", "clothes", "Light Wash Denim Jacket (M)", 680, "sell", "Good", "Comfortable fit for campus evenings, clean condition.", "/images/cloth-jacket.svg"),
        ("demo.bh3b@jecrcu.edu.in", "clothes", "White Canvas Sneakers (UK 9)", 550, "swap", "Like New", "Slightly loose for me. Happy to sell or swap for UK 8.", "/images/cloth-shoes.svg"),
        # Row 4: Books
        ("demo.bh2a@jecrcu.edu.in", "books", "Data Structures & Algorithms (Clean Copy)", 260, "sell", "Good", "Minimal pencil notes, all pages intact.", "/images/book-dsa.svg"),
        ("demo.bh1a@jecrcu.edu.in", "books", "Engineering Mathematics Vol. II", 220, "sell", "Good", "Helpful solved PYQs written lightly in margins.", "/images/book-math.svg"),
        ("demo.girls2@jecrcu.edu.in", "books", "Python Programming Essentials Guide", 200, "free", "Like New", "Giving away free to a junior who needs it for Semester 1.", "/images/book-python.svg"),
        # Row 5: Unused Cosmetics & Skincare
        ("demo.girls1@jecrcu.edu.in", "skincare", "Vitamin C Brightening Serum (30ml)", 320, "sell", "Unused / Sealed", "Box sealed, received as duplicate gift. Expiry: 2027.", "/images/skin-serum.svg"),
        ("demo.girls2@jecrcu.edu.in", "skincare", "SPF 50 Matte Sunscreen Gel (50g)", 290, "sell", "Unused / Sealed", "Factory foil seal intact, unopened.", "/images/skin-sunscreen.svg"),
        ("demo.bh3a@jecrcu.edu.in", "skincare", "Ceramide Barrier Moisturizer (100g)", 240, "sell", "Unused / Sealed", "Completely unused, sealed cap. Wrong skin type order.", "/images/skin-moisturizer.svg"),
    ]

    conn.executemany(
        """
        INSERT INTO products
            (seller_id, category, title, price, exchange_type, condition, description, image_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (user_ids[email], cat, title, price, ex_type, cond, desc, img)
            for email, cat, title, price, ex_type, cond, desc, img in sample_products
        ],
    )
    conn.commit()


# ---------------------------------------------------------------------------
# HTTP Request Handler
# ---------------------------------------------------------------------------
class HostelExchangeHandler(BaseHTTPRequestHandler):
    server_version = "HostelExchange/1.0"

    def log_message(self, fmt: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {fmt % args}")

    # ---- Response helpers ----
    def send_security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Cache-Control", "no-store" if self.path.startswith("/api/") else "public, max-age=300")

    def send_json(self, status: int, payload: dict, extra_headers: list[tuple[str, str]] | None = None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_security_headers()
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> dict | None:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > MAX_BODY_BYTES:
            return None
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else None
        except Exception:
            return None

    def make_session_cookie(self, token: str, clear: bool = False) -> tuple[str, str]:
        c = cookies.SimpleCookie()
        c[SESSION_COOKIE_NAME] = "" if clear else token
        c[SESSION_COOKIE_NAME]["path"] = "/"
        c[SESSION_COOKIE_NAME]["httponly"] = True
        c[SESSION_COOKIE_NAME]["samesite"] = "Lax"
        if COOKIE_SECURE:
            c[SESSION_COOKIE_NAME]["secure"] = True
        c[SESSION_COOKIE_NAME]["max-age"] = 0 if clear else SESSION_DAYS * 86400
        return ("Set-Cookie", c[SESSION_COOKIE_NAME].OutputString())

    def get_current_user(self) -> sqlite3.Row | None:
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        c = cookies.SimpleCookie()
        try:
            c.load(raw_cookie)
        except Exception:
            return None
        morsel = c.get(SESSION_COOKIE_NAME)
        if not morsel or not morsel.value:
            return None

        token_hash = sha256_text(morsel.value)
        with get_db() as conn:
            row = conn.execute(
                """
                SELECT u.id, u.email, u.hostel, u.is_verified, u.created_at
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1
                """,
                (token_hash, utc_now_str()),
            ).fetchone()
            if row:
                conn.execute(
                    "UPDATE users SET last_seen_at = ? WHERE id = ?",
                    (utc_now_str(), row["id"]),
                )
            return row

    def create_session(self, conn: sqlite3.Connection, user_id: int) -> str:
        raw_token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
            (user_id, sha256_text(raw_token), utc_future_str(days=SESSION_DAYS)),
        )
        return raw_token

    def issue_otp(self, conn: sqlite3.Connection, email: str, purpose: str) -> tuple[bool, str, str | None]:
        """Creates a fresh 6-digit OTP and sends it via SMTP. Returns (ok, message, dev_otp)."""
        latest = conn.execute(
            "SELECT created_at FROM otp_codes WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1",
            (email, purpose),
        ).fetchone()
        if latest:
            last_dt = datetime.strptime(latest["created_at"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
            elapsed = (datetime.now(timezone.utc) - last_dt).total_seconds()
            if elapsed < OTP_RESEND_COOLDOWN_SEC:
                wait_left = int(OTP_RESEND_COOLDOWN_SEC - elapsed) + 1
                return False, f"Please wait {wait_left}s before requesting another OTP.", None

        # Mark older unused codes for this purpose as used
        conn.execute(
            "UPDATE otp_codes SET used = 1 WHERE email = ? AND purpose = ? AND used = 0",
            (email, purpose),
        )
        otp_code = generate_otp()
        conn.execute(
            "INSERT INTO otp_codes (email, purpose, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
            (email, purpose, sha256_text(otp_code), utc_future_str(minutes=OTP_EXPIRY_MINUTES), utc_now_str()),
        )
        conn.commit()

        try:
            sent = send_otp_email(email, otp_code, purpose)
        except Exception as exc:
            print(f"[SMTP ERROR] Failed to send email to {email}: {exc}")
            return False, "Could not send email right now. Check SMTP settings in backend/.env.", None

        if sent:
            return True, f"A 6-digit OTP has been sent to {email}.", None
        # Only expose dev_otp when SMTP isn't configured AND client is localhost
        is_local = self.client_address[0] in ("127.0.0.1", "::1")
        return (
            True,
            "SMTP is not configured yet — OTP printed in server terminal for local testing.",
            otp_code if is_local else None,
        )

    def verify_otp_record(self, conn: sqlite3.Connection, email: str, purpose: str, otp_input: str) -> tuple[bool, str]:
        otp_input = (otp_input or "").strip()
        if not re.fullmatch(r"\d{6}", otp_input):
            return False, "Please enter the 6-digit OTP code."

        rec = conn.execute(
            """
            SELECT id, code_hash, attempts, expires_at
            FROM otp_codes
            WHERE email = ? AND purpose = ? AND used = 0
            ORDER BY id DESC LIMIT 1
            """,
            (email, purpose),
        ).fetchone()
        if not rec:
            return False, "No active OTP found. Please request a new code."

        if rec["expires_at"] < utc_now_str():
            conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (rec["id"],))
            return False, "This OTP has expired. Please request a new code."

        if rec["attempts"] >= OTP_MAX_ATTEMPTS:
            conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (rec["id"],))
            return False, "Too many wrong attempts. Please request a new OTP."

        if not hmac.compare_digest(sha256_text(otp_input), rec["code_hash"]):
            conn.execute("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?", (rec["id"],))
            left = OTP_MAX_ATTEMPTS - (rec["attempts"] + 1)
            return False, f"Incorrect OTP. {max(0, left)} attempt(s) remaining."

        conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (rec["id"],))
        return True, "Verified"

    # ---- Routing ----
    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/stats":
            return self.handle_stats()
        if path == "/api/auth/me":
            return self.handle_me()
        if path == "/api/products":
            return self.handle_list_products(qs)
        if path == "/api/chats":
            return self.handle_list_chats()
        if path.startswith("/api/chats/") and path.endswith("/messages"):
            chat_id_str = path.split("/")[3]
            return self.handle_get_messages(chat_id_str)
        if path.startswith("/api/"):
            return self.send_json(404, {"error": "API endpoint not found."})

        return self.serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/auth/") and is_rate_limited(f"auth:{self.client_address[0]}", 20, 60):
            return self.send_json(429, {"error": "Too many requests. Please wait a minute and try again."})

        if path == "/api/auth/signup/request-otp":
            return self.handle_signup_request_otp()
        if path == "/api/auth/signup/verify":
            return self.handle_signup_verify()
        if path == "/api/auth/login":
            return self.handle_login()
        if path == "/a…2387 tokens truncated…raw_token)],
        )

    def handle_reset_request_otp(self) -> None:
        data = self.read_json_body()
        if not data:
            return self.send_json(400, {"error": "Invalid JSON body."})

        email = normalize_email(data.get("email", ""))
        if not is_valid_college_email(email):
            return self.send_json(400, {"error": "Only @jecrcu.edu.in college email IDs are allowed."})

        with get_db() as conn:
            user = conn.execute(
                "SELECT id FROM users WHERE email = ? AND is_verified = 1 AND is_active = 1",
                (email,),
            ).fetchone()
            if not user:
                return self.send_json(404, {"error": "No verified account found for this email."})
            ok, message, dev_otp = self.issue_otp(conn, email, "reset")

        if not ok:
            return self.send_json(429, {"error": message})
        resp = {"ok": True, "message": message, "smtp_configured": SMTP_CONFIGURED}
        if dev_otp:
            resp["dev_otp"] = dev_otp
        self.send_json(200, resp)

    def handle_reset_confirm(self) -> None:
        data = self.read_json_body()
        if not data:
            return self.send_json(400, {"error": "Invalid JSON body."})

        email = normalize_email(data.get("email", ""))
        otp = str(data.get("otp", ""))
        new_password = str(data.get("new_password", ""))
        if not is_valid_college_email(email):
            return self.send_json(400, {"error": "Invalid college email."})
        if len(new_password) < 8:
            return self.send_json(400, {"error": "New password must be at least 8 characters long."})

        with get_db() as conn:
            ok, message = self.verify_otp_record(conn, email, "reset", otp)
            if not ok:
                return self.send_json(400, {"error": message})
            user = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
            if not user:
                return self.send_json(404, {"error": "Account not found."})
            conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(new_password), user["id"]))
            # Invalidate old sessions after password reset
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user["id"],))
            conn.commit()

        self.send_json(200, {"ok": True, "message": "Password updated. You can now log in."})

    def handle_logout(self) -> None:
        raw_cookie = self.headers.get("Cookie", "")
        c = cookies.SimpleCookie()
        try:
            c.load(raw_cookie)
            morsel = c.get(SESSION_COOKIE_NAME)
            if morsel and morsel.value:
                with get_db() as conn:
                    conn.execute("DELETE FROM sessions WHERE token_hash = ?", (sha256_text(morsel.value),))
                    conn.commit()
        except Exception:
            pass
        self.send_json(200, {"ok": True}, extra_headers=[self.make_session_cookie("", clear=True)])

    # ---- Product Handlers (Strictly Anonymous!) ----
    def handle_list_products(self, qs: dict) -> None:
        current_user = self.get_current_user()
        current_uid = current_user["id"] if current_user else -1
        hostel_filter = (qs.get("hostel", [""])[0] or "").strip()
        search_q = (qs.get("q", [""])[0] or "").strip().lower()

        sql = """
            SELECT p.id, p.category, p.title, p.price, p.exchange_type,
                   p.condition, p.description, p.image_data, p.is_sold, p.created_at,
                   u.hostel,
                   CASE WHEN p.seller_id = ? THEN 1 ELSE 0 END AS is_mine
            FROM products p
            JOIN users u ON u.id = p.seller_id
            WHERE p.is_deleted = 0
        """
        params: list = [current_uid]

        if hostel_filter in ALLOWED_HOSTELS:
            sql += " AND u.hostel = ?"
            params.append(hostel_filter)
        if search_q:
            sql += " AND (lower(p.title) LIKE ? OR lower(p.description) LIKE ? OR lower(u.hostel) LIKE ?)"
            like = f"%{search_q}%"
            params.extend([like, like, like])

        sql += " ORDER BY p.is_sold ASC, p.id DESC"

        with get_db() as conn:
            rows = conn.execute(sql, params).fetchall()

        products = [
            {
                "id": r["id"],
                "category": r["category"],
                "title": r["title"],
                "price": r["price"],
                "exchange_type": r["exchange_type"],
                "condition": r["condition"],
                "description": r["description"],
                "image_data": r["image_data"],
                "is_sold": bool(r["is_sold"]),
                "is_mine": bool(r["is_mine"]),
                "hostel": r["hostel"],
                "created_at": r["created_at"],
            }
            for r in rows
        ]
        self.send_json(200, {"products": products})

    def handle_create_product(self) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Please log in with your @jecrcu.edu.in account to post."})

        data = self.read_json_body()
        if not data:
            return self.send_json(400, {"error": "Invalid JSON body."})

        category = str(data.get("category", "")).strip()
        title = str(data.get("title", "")).strip()[:90]
        exchange_type = str(data.get("exchange_type", "sell")).strip()
        condition = str(data.get("condition", "Good")).strip()[:40]
        description = str(data.get("description", "")).strip()[:320]
        image_data = str(data.get("image_data", "")).strip()

        try:
            price = max(0.0, round(float(data.get("price", 0) or 0), 2))
        except Exception:
            return self.send_json(400, {"error": "Price must be a valid number."})

        if category not in ALLOWED_CATEGORIES:
            return self.send_json(400, {"error": "Invalid product category."})
        if len(title) < 3:
            return self.send_json(400, {"error": "Please enter a clear product title (at least 3 characters)."})
        if exchange_type not in ALLOWED_EXCHANGE_TYPES:
            return self.send_json(400, {"error": "Invalid exchange type."})
        if exchange_type == "free":
            price = 0.0

        # Allow safe local SVG paths or image data URLs only (blocks javascript: etc.)
        if not image_data or not (
            image_data.startswith("/images/")
            or image_data.startswith("data:image/png;base64,")
            or image_data.startswith("data:image/jpeg;base64,")
            or image_data.startswith("data:image/webp;base64,")
        ):
            default_images = {
                "tools": "/images/tool-lamp.svg",
                "food": "/images/food-snacks.svg",
                "clothes": "/images/cloth-hoodie.svg",
                "books": "/images/book-dsa.svg",
                "skincare": "/images/skin-serum.svg",
            }
            image_data = default_images[category]

        with get_db() as conn:
            cur = conn.execute(
                """
                INSERT INTO products
                    (seller_id, category, title, price, exchange_type, condition, description, image_data)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user["id"], category, title, price, exchange_type, condition, description, image_data),
            )
            conn.commit()
            new_id = cur.lastrowid

        self.send_json(
            201,
            {
                "ok": True,
                "product": {
                    "id": new_id,
                    "category": category,
                    "title": title,
                    "price": price,
                    "exchange_type": exchange_type,
                    "condition": condition,
                    "description": description,
                    "image_data": image_data,
                    "is_sold": False,
                    "is_mine": True,
                    "hostel": user["hostel"],
                    "created_at": utc_now_str(),
                },
            },
        )

    def handle_toggle_sold(self, product_id_str: str) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Authentication required."})
        if not product_id_str.isdigit():
            return self.send_json(400, {"error": "Invalid product ID."})
        pid = int(product_id_str)

        with get_db() as conn:
            prod = conn.execute(
                "SELECT id, seller_id, is_sold FROM products WHERE id = ? AND is_deleted = 0",
                (pid,),
            ).fetchone()
            if not prod:
                return self.send_json(404, {"error": "Listing not found."})
            if prod["seller_id"] != user["id"]:
                return self.send_json(403, {"error": "You can only update your own listings."})
            new_sold = 0 if prod["is_sold"] else 1
            conn.execute("UPDATE products SET is_sold = ? WHERE id = ?", (new_sold, pid))
            conn.commit()

        self.send_json(200, {"ok": True, "is_sold": bool(new_sold)})

    def handle_delete_product(self, product_id_str: str) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Authentication required."})
        if not product_id_str.isdigit():
            return self.send_json(400, {"error": "Invalid product ID."})
        pid = int(product_id_str)

        with get_db() as conn:
            prod = conn.execute(
                "SELECT id, seller_id FROM products WHERE id = ? AND is_deleted = 0",
                (pid,),
            ).fetchone()
            if not prod:
                return self.send_json(404, {"error": "Listing not found."})
            if prod["seller_id"] != user["id"]:
                return self.send_json(403, {"error": "You can only delete your own listings."})
            conn.execute("UPDATE products SET is_deleted = 1 WHERE id = ?", (pid,))
            conn.commit()

        self.send_json(200, {"ok": True})

    # ---- Private Anonymous Chat Handlers ----
    def handle_open_chat(self) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Please log in to start a private chat."})

        data = self.read_json_body()
        if not data or not str(data.get("product_id", "")).isdigit():
            return self.send_json(400, {"error": "Valid product_id is required."})
        product_id = int(data["product_id"])

        with get_db() as conn:
            prod = conn.execute(
                """
                SELECT p.id, p.seller_id, p.title, p.price, p.exchange_type, p.image_data, p.is_sold, u.hostel
                FROM products p
                JOIN users u ON u.id = p.seller_id
                WHERE p.id = ? AND p.is_deleted = 0
                """,
                (product_id,),
            ).fetchone()
            if not prod:
                return self.send_json(404, {"error": "Product not found."})
            if prod["seller_id"] == user["id"]:
                return self.send_json(400, {"error": "This is your own listing. Open My Chats to reply to buyers."})

            chat = conn.execute(
                "SELECT id FROM chats WHERE product_id = ? AND buyer_id = ?",
                (product_id, user["id"]),
            ).fetchone()
            if not chat:
                cur = conn.execute(
                    "INSERT INTO chats (product_id, buyer_id, seller_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                    (product_id, user["id"], prod["seller_id"], utc_now_str(), utc_now_str()),
                )
                conn.commit()
                chat_id = cur.lastrowid
            else:
                chat_id = chat["id"]

        self.send_json(
            200,
            {
                "chat": {
                    "id": chat_id,
                    "product_id": prod["id"],
                    "product_title": prod["title"],
                    "product_price": prod["price"],
                    "exchange_type": prod["exchange_type"],
                    "product_image": prod["image_data"],
                    "other_hostel": prod["hostel"],
                    "other_role": "Seller",
                }
            },
        )

    def handle_list_chats(self) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Authentication required."})

        with get_db() as conn:
            rows = conn.execute(
                """
                SELECT
                    c.id,
                    c.product_id,
                    c.updated_at,
                    p.title AS product_title,
                    p.price AS product_price,
                    p.exchange_type,
                    p.image_data AS product_image,
                    CASE WHEN c.buyer_id = ? THEN su.hostel ELSE bu.hostel END AS other_hostel,
                    CASE WHEN c.buyer_id = ? THEN 'Seller' ELSE 'Buyer' END AS other_role,
                    (SELECT body FROM messages WHERE chat_id = c.id ORDER BY id DESC LIMIT 1) AS last_message,
                    (SELECT COUNT(*) FROM messages WHERE chat_id = c.id AND sender_id != ? AND is_read = 0) AS unread_count
                FROM chats c
                JOIN products p ON p.id = c.product_id
                JOIN users bu ON bu.id = c.buyer_id
                JOIN users su ON su.id = c.seller_id
                WHERE c.buyer_id = ? OR c.seller_id = ?
                ORDER BY c.updated_at DESC
                """,
                (user["id"], user["id"], user["id"], user["id"], user["id"]),
            ).fetchall()

        self.send_json(200, {"chats": [dict(r) for r in rows]})

    def handle_get_messages(self, chat_id_str: str) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Authentication required."})
        if not chat_id_str.isdigit():
            return self.send_json(400, {"error": "Invalid chat ID."})
        chat_id = int(chat_id_str)

        with get_db() as conn:
            chat = conn.execute(
                "SELECT id, buyer_id, seller_id FROM chats WHERE id = ?",
                (chat_id,),
            ).fetchone()
            if not chat:
                return self.send_json(404, {"error": "Chat not found."})
            # Strict privacy check: ONLY the buyer and seller can read these messages!
            if user["id"] not in (chat["buyer_id"], chat["seller_id"]):
                return self.send_json(403, {"error": "Access denied. This chat is private."})

            conn.execute(
                "UPDATE messages SET is_read = 1 WHERE chat_id = ? AND sender_id != ? AND is_read = 0",
                (chat_id, user["id"]),
            )
            msgs = conn.execute(
                """
                SELECT id, body, created_at,
                       CASE WHEN sender_id = ? THEN 1 ELSE 0 END AS is_mine
                FROM messages
                WHERE chat_id = ?
                ORDER BY id ASC
                """,
                (user["id"], chat_id),
            ).fetchall()
            conn.commit()

        self.send_json(
            200,
            {
                "messages": [
                    {
                        "id": m["id"],
                        "body": m["body"],
                        "created_at": m["created_at"],
                        "is_mine": bool(m["is_mine"]),
                    }
                    for m in msgs
                ]
            },
        )

    def handle_send_message(self, chat_id_str: str) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Authentication required."})
        if not chat_id_str.isdigit():
            return self.send_json(400, {"error": "Invalid chat ID."})
        chat_id = int(chat_id_str)

        data = self.read_json_body()
        body = str((data or {}).get("body", "")).strip()
        if not body or len(body) > 1000:
            return self.send_json(400, {"error": "Message must be between 1 and 1000 characters."})

        with get_db() as conn:
            chat = conn.execute(
                "SELECT id, buyer_id, seller_id FROM chats WHERE id = ?",
                (chat_id,),
            ).fetchone()
            if not chat:
                return self.send_json(404, {"error": "Chat not found."})
            if user["id"] not in (chat["buyer_id"], chat["seller_id"]):
                return self.send_json(403, {"error": "Access denied. This chat is private."})

            now = utc_now_str()
            cur = conn.execute(
                "INSERT INTO messages (chat_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)",
                (chat_id, user["id"], body, now),
            )
            conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))
            conn.commit()
            msg_id = cur.lastrowid

        self.send_json(
            201,
            {"ok": True, "message": {"id": msg_id, "body": body, "created_at": now, "is_mine": True}},
        )

    def handle_create_report(self) -> None:
        user = self.get_current_user()
        if not user:
            return self.send_json(401, {"error": "Please log in to report an item."})
        data = self.read_json_body() or {}
        reason = str(data.get("reason", "")).strip()[:400]
        product_id = int(data["product_id"]) if str(data.get("product_id", "")).isdigit() else None
        chat_id = int(data["chat_id"]) if str(data.get("chat_id", "")).isdigit() else None
        if len(reason) < 5:
            return self.send_json(400, {"error": "Please briefly describe the issue."})

        with get_db() as conn:
            conn.execute(
                "INSERT INTO reports (reporter_id, product_id, chat_id, reason) VALUES (?, ?, ?, ?)",
                (user["id"], product_id, chat_id, reason),
            )
            conn.commit()
        self.send_json(201, {"ok": True, "message": "Report submitted confidentially."})

    # ---- Safe Static File Server ----
    def serve_static(self, req_path: str) -> None:
        if req_path in ("", "/"):
            req_path = "/index.html"
        target = (PROJECT_ROOT / req_path.lstrip("/")).resolve()

        # Block directory traversal & never serve backend/ or dotfiles
        try:
            rel = target.relative_to(PROJECT_ROOT)
        except ValueError:
            return self.send_json(403, {"error": "Forbidden"})
        if rel.parts[0].lower() == "backend" or any(p.startswith(".") for p in rel.parts):
            return self.send_json(403, {"error": "Forbidden"})
        if not target.exists() or not target.is_file():
            return self.send_json(404, {"error": "File not found."})

        mime_type, _ = mimetypes.guess_type(str(target))
        if target.suffix.lower() == ".svg":
            mime_type = "image/svg+xml"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime_type or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_security_headers()
        self.end_headers()
        self.wfile.write(data)


def main() -> None:
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), HostelExchangeHandler)
    print("=" * 60)
    print(f"JECRC Hostel Exchange is running at: http://localhost:{PORT}")
    print(f"SQLite Database: {DB_PATH}")
    print(f"SMTP Email OTP:  {'ENABLED' if SMTP_CONFIGURED else 'DEV MODE (prints OTP here)'}")
    print("Press Ctrl+C to stop.")
    print("=" * 60)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()


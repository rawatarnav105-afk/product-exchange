# JECRC Hostel Exchange

A simple, clean, anonymous product exchange website built exclusively for **JECRC University** hostel students (`@jecrcu.edu.in`).

## What's Inside (Easy to Inspect Manually)

```text
hostel website for excange of products/
├── index.html               Home page (top-left active users box, 5-row feed, private chat, post modal)
├── login.html               Login, Sign Up (@jecrcu.edu.in only), OTP verification & Hostel selection
├── css/
│   └── style.css            All styling in one clean stylesheet
├── js/
│   ├── api.js               Connects to backend/server.py (or runs local preview if double-clicked)
│   ├── auth.js              Login, signup, 6-digit OTP boxes, hostel selector logic
│   └── app.js               5-row home feed, anonymous product cards, post modal, private chat
├── images/                  15 clean product SVG illustrations (3 per category row)
└── backend/
    ├── server.py            Zero-dependency Python server + SQLite DB + SMTP email OTP
    ├── database_schema.sql  Clean SQL schema (users, otp_codes, sessions, products, chats, messages, reports)
    └── .env.example         Email SMTP template for sending real OTPs to @jecrcu.edu.in
```

## Key Features

- **Top-Left Active Users Box:** Displays verified student count live from the database (automatically switches to `100+ active users` format once 100+ students join).
- **Strict College Email Restriction:** Only accepts valid `@jecrcu.edu.in` email IDs (checked on both frontend and backend; rejects fake subdomains like `@fake.jecrcu.edu.in`).
- **6-Digit Email OTP Verification:** Used for Sign Up, passwordless Email OTP Login, and Forgot Password reset. Codes expire in 10 minutes and lock after 5 wrong tries.
- **Exact 4 Hostels Only:** `BH-1`, `BH-2`, `BH-3`, and `GIRLS HOSTEL`.
- **5-Row Anonymous Home Page:**
  1. Tools & Hostel Essentials
  2. Food & Sealed Snacks
  3. Clothes & Wearables
  4. Books & Study Material
  5. Unused Cosmetics & Skincare
  Every card shows **`User from [HOSTEL] has posted`** directly above the product picture — never an email, name, or room number.
- **Private 1-to-1 Safe Chat:** Clicking any product opens a private chat window accessible **only** to that buyer and seller for negotiating prices and choosing a campus meeting spot.

---

## Option 1: Open & Preview Right Now (No Install Needed)

Simply double-click **`index.html`** in File Explorer.  
It runs in **Local Preview Mode** (using your browser's `localStorage`) so you can immediately check the 5-row layout, Sign Up with a test `@jecrcu.edu.in` email, copy the on-screen preview OTP, post an item, and test private chats.

> **Important:** Browser-only preview mode cannot send real emails or share data between different students' phones. Use Option 2 for real students.

---

## Option 2: Run With Real Secure SQLite Database + Real Email OTP

Because `backend/server.py` uses **only Python's built-in libraries**, you don't need `pip install` or `npm install`.

1. **Install Python 3.10 or newer** from [python.org](https://www.python.org/downloads/). During setup, enable **Add python.exe to PATH**, then restart Antigravity. Its “No base python found” message means Python is missing or not available to the IDE.
2. Double-click **`start_backend.bat`** in this project folder. It checks for a working Python install and starts the backend. You can also run `py -3 backend/server.py` in the project terminal.
3. Open **`http://localhost:8000`**. Use this address for the real backend; the Antigravity Live Server address on port 5500 only serves the static files.
   - The database file `backend/hostel_exchange.db` is created automatically on first run.
   - To enable real OTP delivery, copy `backend/.env.example` to `backend/.env`, fill in the SMTP settings, and restart the server.

**Public Netlify site:** Netlify currently serves the static preview only. It cannot run this SQLite Python server, and each visitor’s preview data stays in their own browser. Real shared accounts, email OTP, listings, and chats need a separately hosted backend and database; local setup does not turn those features on for the public site.

**Before launching to real students:** Set `SEED_SAMPLE_DATA=false` in `backend/.env` and delete `backend/hostel_exchange.db` so only real student accounts and listings appear. Host behind HTTPS and set `COOKIE_SECURE=true` in `backend/.env`.

---

## Security Highlights Built Into `backend/server.py`

- **Password Hashing:** `scrypt` with a unique random 16-byte salt per student (never plain text).
- **OTP Protection:** Random 6-digit codes stored only as SHA-256 hashes, 10-minute expiry, 60-second resend cooldown, max 5 guesses per code.
- **Sessions:** Random 32-byte tokens stored hashed in SQLite, sent via `HttpOnly; SameSite=Lax` cookies.
- **SQL Injection Prevention:** Every query uses parameterized `?` placeholders.
- **XSS Prevention:** All user titles, descriptions, and chat messages are HTML-escaped before display.
- **Strict Anonymity & Chat Privacy:** Public product APIs never return emails or user IDs. Chat endpoints verify `user_id IN (buyer_id, seller_id)` before returning or saving any message.
- **Safe Static Serving:** Blocks path traversal (`../`) and prevents anyone from downloading `backend/`, `.db`, or `.env` files.

## Netlify preview deployment

This project can be published on Netlify as a **static preview** from the repository root. Netlify does not run `backend/server.py`, so the deployed page uses browser-local preview data: email OTPs are simulated, data stays in one browser, and listings/chats are not shared between students. Do not use this preview for real student accounts or private conversations. The real shared database, email OTP, and chat require deploying the Python backend separately and configuring SMTP and HTTPS.


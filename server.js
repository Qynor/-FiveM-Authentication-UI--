import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import express from "express";
import Database from "better-sqlite3";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";
const SESSION_COOKIE = "sid";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // "remember me"
const SESSION_SHORT_TTL_MS = 24 * 60 * 60 * 1000; // without "remember me"

// ---------- DB ----------
fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });
const db = new Database(path.join(__dirname, "data", "auth.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    promo         TEXT,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
`);

const q = {
  userByName: db.prepare("SELECT * FROM users WHERE name = ?"),
  userById: db.prepare("SELECT id, name, email FROM users WHERE id = ?"),
  userByEmail: db.prepare("SELECT id FROM users WHERE email = ?"),
  insertUser: db.prepare(
    "INSERT INTO users (name, email, password_hash, promo, created_at) VALUES (?, ?, ?, ?, ?)",
  ),
  insertSession: db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
  ),
  sessionByHash: db.prepare(
    "SELECT user_id, expires_at FROM sessions WHERE token_hash = ?",
  ),
  deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
  purgeSessions: db.prepare("DELETE FROM sessions WHERE expires_at < ?"),
};
setInterval(() => q.purgeSessions.run(Date.now()), 60 * 60 * 1000).unref();

// ---------- passwords (scrypt, no external dependencies) ----------
const scrypt = promisify(crypto.scrypt);
const KEYLEN = 64;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt") return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Dummy hash: equalizes response time when the user does not exist.
const DUMMY_HASH = await hashPassword(crypto.randomBytes(8).toString("hex"));

// ---------- sessions ----------
const sha256 = (v) => crypto.createHash("sha256").update(v).digest("hex");

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createSession(res, userId, remember) {
  const token = crypto.randomBytes(32).toString("base64url");
  const ttl = remember ? SESSION_TTL_MS : SESSION_SHORT_TTL_MS;
  q.insertSession.run(sha256(token), userId, Date.now() + ttl);

  const attrs = [`${SESSION_COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  if (remember) attrs.push(`Max-Age=${Math.floor(ttl / 1000)}`); // otherwise it is a session cookie
  if (IS_PROD) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

function clearSessionCookie(res) {
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${IS_PROD ? "; Secure" : ""}`,
  );
}

function currentUser(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const row = q.sessionByHash.get(sha256(token));
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    q.deleteSession.run(sha256(token));
    return null;
  }
  return q.userById.get(row.user_id) ?? null;
}

// ---------- rate limit (in-memory; multiple instances need Redis) ----------
function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();

  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    if (++entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ message });
    }
    next();
  };
}

// ---------- validation (mirrors the client-side rules) ----------
const NAME_RE = /^[\p{L}\p{N}_.-]{3,32}$/u;
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128; // guards against DoS via huge passwords hitting scrypt

const str = (v) => (typeof v === "string" ? v : "");

// ---------- app ----------
const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1);

app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
  });
  next();
});

// application/json only: a cross-site form cannot send it, extra CSRF protection
app.use("/api", express.json({ limit: "10kb" }));

app.post(
  "/api/register",
  rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: "Too many attempts, try again later" }),
  async (req, res, next) => {
    try {
      const name = str(req.body?.name).trim();
      const email = str(req.body?.email).trim();
      const password = str(req.body?.password);
      const promo = str(req.body?.promo).trim();

      const errors = {};
      if (!NAME_RE.test(name)) errors.name = "3–32 characters: letters, digits, _ . -";
      if (!EMAIL_RE.test(email) || email.length > 254) errors.email = "Invalid email";
      if (password.length < MIN_PASSWORD) errors.password = `At least ${MIN_PASSWORD} characters`;
      else if (password.length > MAX_PASSWORD) errors.password = `At most ${MAX_PASSWORD} characters`;
      if (promo.length > 64) errors.promo = "Promo is too long";
      if (req.body?.terms !== true) errors.checkbox = "You must accept the rules";

      if (!errors.name && q.userByName.get(name)) errors.name = "This name is already taken";
      if (!errors.email && q.userByEmail.get(email)) errors.email = "This email is already registered";

      if (Object.keys(errors).length) {
        return res.status(errors.name?.includes("taken") || errors.email?.includes("registered") ? 409 : 400)
          .json({ message: "Please check the form", errors });
      }

      const info = q.insertUser.run(name, email, await hashPassword(password), promo || null, Date.now());
      res.status(201).json({ message: "Account created", user: { id: info.lastInsertRowid, name } });
    } catch (e) {
      // race between the check and INSERT: the unique index still catches it
      if (e?.code === "SQLITE_CONSTRAINT_UNIQUE") {
        return res.status(409).json({ message: "Name or email is already in use" });
      }
      next(e);
    }
  },
);

app.post(
  "/api/login",
  rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: "Too many attempts, try again in a few minutes" }),
  async (req, res, next) => {
    try {
      const name = str(req.body?.name).trim();
      const password = str(req.body?.password);

      if (!name || !password || password.length > MAX_PASSWORD) {
        return res.status(400).json({ message: "Enter your name and password" });
      }

      const user = q.userByName.get(name);
      const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
      if (!user || !ok) {
        // same response in both cases so we don't reveal whether the name exists
        return res.status(401).json({ message: "Invalid name or password" });
      }

      createSession(res, user.id, req.body?.remember === true);
      res.json({ message: "Signed in", user: { id: user.id, name: user.name } });
    } catch (e) {
      next(e);
    }
  },
);

app.post("/api/logout", (req, res) => {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) q.deleteSession.run(sha256(token));
  clearSessionCookie(res);
  res.status(204).end();
});

app.get("/api/me", (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ message: "Not authenticated" });
  res.json({ user });
});

app.use("/api", (_req, res) => res.status(404).json({ message: "Not found" }));

// ---------- static: serve only /src, not the whole project ----------
app.use("/src", express.static(path.join(__dirname, "src")));
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "src", "index.html")));

// ---------- errors ----------
app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON" });
  if (err.type === "entity.too.large") return res.status(413).json({ message: "Payload too large" });
  console.error(err);
  res.status(500).json({ message: "Internal server error" });
});

app.listen(PORT, () => console.log(`http://localhost:${PORT}`));

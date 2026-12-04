const fs = require("fs");
const path = require("path");

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_FILE = IS_VERCEL
  ? "/tmp/spotify_clone_db.json"
  : path.join(__dirname, "data", "db.json");

const TRIAL_DURATION_MS = 24 * 60 * 60 * 1000;
let memoryDb = { users: [], events: [], payments: [], otps: {}, jwtSecret: "" };

function ensureDir() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const REDIS_KEY = "spotify_clone_db";
let pendingRedisWrite = Promise.resolve();

function normalizeDbShape(parsed) {
  return {
    users: Array.isArray(parsed?.users) ? parsed.users : [],
    events: Array.isArray(parsed?.events) ? parsed.events : [],
    payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
    otps: parsed?.otps && typeof parsed.otps === "object" ? parsed.otps : {},
    jwtSecret: typeof parsed?.jwtSecret === "string" ? parsed.jwtSecret : ""
  };
}

async function syncFromRedis() {
  if (!REDIS_URL || !REDIS_TOKEN) return;
  try {
    await pendingRedisWrite;
    const resp = await fetch(`${REDIS_URL}/get/${REDIS_KEY}`, {
      headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
    });
    if (!resp.ok) return;
    const data = await resp.json();
    if (data && data.result) {
      const parsed = typeof data.result === "string" ? JSON.parse(data.result) : data.result;
      memoryDb = normalizeDbShape(parsed);
    }
  } catch (_) {}
}

function readDb() {
  if (REDIS_URL && REDIS_TOKEN) {
    return memoryDb;
  }
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      memoryDb = normalizeDbShape(parsed);
    }
  } catch (_) {}
  return memoryDb;
}

function writeDb(db) {
  memoryDb = db;
  if (REDIS_URL && REDIS_TOKEN) {
    pendingRedisWrite = pendingRedisWrite
      .then(() =>
        fetch(`${REDIS_URL}/set/${REDIS_KEY}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${REDIS_TOKEN}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(db)
        })
      )
      .catch(() => {});
  }
  try {
    ensureDir();
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), "utf8");
  } catch (_) {}
}

function normalizePhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

function formatPhoneDisplay(phone) {
  const clean = normalizePhone(phone);
  return clean.length === 10 ? `+91 ${clean}` : (phone || "Not added");
}

function createOneDayTrial() {
  const now = Date.now();
  return {
    active: true,
    isTrial: true,
    plan: "1-Day Free Trial",
    price: 0,
    duration: "24 Hours",
    activatedAt: new Date(now).toISOString(),
    expiresAt: now + TRIAL_DURATION_MS
  };
}

function syncSubscription(user) {
  if (!user || !user.premium) return { user, changed: false };
  if (user.premium.isTrial && user.premium.expiresAt && Date.now() >= user.premium.expiresAt) {
    user.premium = { ...user.premium, active: false, expired: true };
    return { user, changed: true };
  }
  return { user, changed: false };
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

module.exports = {
  readDb,
  writeDb,
  syncFromRedis,
  normalizePhone,
  formatPhoneDisplay,
  createOneDayTrial,
  syncSubscription,
  sanitizeUser
};

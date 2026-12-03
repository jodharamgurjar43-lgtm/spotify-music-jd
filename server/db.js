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

function readDb() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      memoryDb = {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        otps: parsed.otps && typeof parsed.otps === "object" ? parsed.otps : {},
        jwtSecret: typeof parsed.jwtSecret === "string" ? parsed.jwtSecret : ""
      };
    }
  } catch (_) {}
  return memoryDb;
}

function writeDb(db) {
  memoryDb = db;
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
  normalizePhone,
  formatPhoneDisplay,
  createOneDayTrial,
  syncSubscription,
  sanitizeUser
};

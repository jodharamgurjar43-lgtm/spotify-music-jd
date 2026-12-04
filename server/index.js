const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const {
  readDb,
  writeDb,
  syncFromRedis,
  normalizePhone,
  formatPhoneDisplay,
  createOneDayTrial,
  syncSubscription,
  sanitizeUser
} = require("./db");
const { notifyOwner } = require("./notify");

// Load .env cleanly without extra dependency
function loadEnvFile() {
  const envPath = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (key && !(key in process.env)) process.env[key] = val;
    }
  } catch (_) {}
}
loadEnvFile();

const PORT = Number(process.env.PORT || 4174);
const ADMIN_SECRET = (process.env.ADMIN_SECRET || "").trim();
const UPI_ID = (process.env.UPI_ID || "ankushgurja12-1@okicici").trim();
const OTP_TTL_MS = 5 * 60 * 1000;

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
    return process.env.JWT_SECRET.trim();
  }
  const db = readDb();
  if (!db.jwtSecret) {
    db.jwtSecret = crypto.randomBytes(24).toString("hex");
    writeDb(db);
  }
  return db.jwtSecret;
}

function hashOtp(phone, otp) {
  return crypto.createHash("sha256").update(`${phone}:${otp}`).digest("hex");
}

async function sendLiveOtpSms(phone, otp) {
  // 1. Fast2SMS (India)
  const fast2smsKey = (process.env.FAST2SMS_API_KEY || "").trim();
  if (fast2smsKey) {
    const route = (process.env.FAST2SMS_ROUTE || "otp").trim();
    const payload = route === "q"
      ? { route: "q", message: `Your Spotify Clone OTP is ${otp}. Valid for 5 minutes.`, numbers: phone }
      : { route: "otp", variables_values: otp, numbers: phone };
    try {
      const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: { authorization: fast2smsKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.return) return { liveSms: true, provider: "fast2sms" };
    } catch (_) {}
  }

  // 2. 2Factor.in (India)
  const twoFactorKey = (process.env.TWOFACTOR_API_KEY || "").trim();
  if (twoFactorKey) {
    try {
      const url = `https://2factor.in/API/V1/${encodeURIComponent(twoFactorKey)}/SMS/+91${phone}/${otp}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.Status === "Success") return { liveSms: true, provider: "2factor" };
    } catch (_) {}
  }

  // 3. Twilio Programmable SMS
  const twSid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const twToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const twFrom = (process.env.TWILIO_PHONE || "").trim();
  if (twSid && twToken && twFrom) {
    try {
      const auth = Buffer.from(`${twSid}:${twToken}`).toString("base64");
      const form = new URLSearchParams({
        To: `+91${phone}`,
        From: twFrom,
        Body: `Your Spotify Clone verification OTP is ${otp}. Valid for 5 minutes.`
      });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twSid)}/Messages.json`, {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: form.toString()
      });
      if (res.ok) return { liveSms: true, provider: "twilio" };
    } catch (_) {}
  }

  return { liveSms: false };
}

async function sendLiveEmailOtp(email, otp) {
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();
  if (!user || !pass || !email || !email.includes("@")) return { liveEmail: false };

  try {
    const transporter = nodemailer.createTransport({
      host: (process.env.SMTP_HOST || "smtp.gmail.com").trim(),
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user, pass }
    });
    await transporter.sendMail({
      from: `"Spotify Clone" <${user}>`,
      to: email,
      subject: `${otp} is your Spotify Clone Verification Code`,
      text: `Your 6-digit Spotify Clone OTP is ${otp}. Valid for 5 minutes.`,
      html: `<div style="font-family:sans-serif;padding:16px"><h2>Spotify Clone OTP</h2><p>Your 6-digit verification code is:</p><h1 style="color:#1db954;letter-spacing:4px">${otp}</h1><p>Valid for 5 minutes.</p></div>`
    });
    return { liveEmail: true };
  } catch (_) {
    return { liveEmail: false };
  }
}

const PLANS = [
  { name: "Weekly", price: 15, suffix: "/wk", duration: "5 Days", desc: "1 account • Ad-free full songs • 5 Days", featured: false },
  { name: "Monthly", price: 29, suffix: "/mo", duration: "1 Month", desc: "1 account • Ad-free full songs • 1 Month", featured: false, tag: "POPULAR" },
  { name: "Yearly", price: 119, suffix: "/yr", duration: "1 Year", desc: "1 account • Ad-free full songs • 12 Months", featured: true, tag: "BEST VALUE" },
  { name: "Family", price: 150, suffix: "/yr", duration: "1 Year", desc: "Up to 6 accounts • Shared playlists • 12 Months", featured: false }
];

const app = express();
app.use(async (req, res, next) => {
  await syncFromRedis();
  next();
});
app.use(express.json({ limit: "1mb" }));

function signToken(user) {
  return jwt.sign({ id: user.id, phone: user.phone, email: user.email }, getJwtSecret(), { expiresIn: "30d" });
}

function authMiddleware(req, _res, next) {
  const hdr = req.headers.authorization || "";
  const token = hdr.startsWith("Bearer ") ? hdr.slice(7).trim() : "";
  if (token) {
    try {
      req.authPayload = jwt.verify(token, getJwtSecret());
    } catch (_) {
      req.authPayload = null;
    }
  }
  next();
}
app.use(authMiddleware);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

function hasLiveOtpGateway() {
  const fast2sms = Boolean((process.env.FAST2SMS_API_KEY || "").trim());
  const twoFactor = Boolean((process.env.TWOFACTOR_API_KEY || "").trim());
  const twilio = Boolean((process.env.TWILIO_ACCOUNT_SID || "").trim() && (process.env.TWILIO_AUTH_TOKEN || "").trim() && (process.env.TWILIO_PHONE || "").trim());
  const smtp = Boolean((process.env.SMTP_USER || "").trim() && (process.env.SMTP_PASS || "").trim());
  return fast2sms || twoFactor || twilio || smtp;
}

app.get("/api/config", (_req, res) => {
  res.json({ upiId: UPI_ID, plans: PLANS, otpEnabled: hasLiveOtpGateway() });
});

const FIREBASE_WEB_API_KEY = (process.env.FIREBASE_WEB_API_KEY || "AIzaSyChdjaGCmfGnViGJG-88LQAohDB2IWBfik").trim();

async function verifyFirebaseIdToken(idToken, expectedPhone10) {
  if (!idToken || !FIREBASE_WEB_API_KEY) {
    return { ok: false, status: 400, error: "Firebase ID token missing!" };
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: String(idToken) })
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.users) || data.users.length === 0) {
      return { ok: false, status: 401, error: "Firebase OTP verification invalid or expired!" };
    }
    const verifiedPhone = normalizePhone(data.users[0].phoneNumber || "");
    if (verifiedPhone !== expectedPhone10) {
      return { ok: false, status: 403, error: "Verified phone number match nahi hua!" };
    }
    return { ok: true, phone: verifiedPhone };
  } catch (_) {
    return { ok: false, status: 502, error: "Firebase verification server se connect nahi ho paaya!" };
  }
}

function validateOtpRecord(db, phone, otpRaw) {
  const otp = String(otpRaw || "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, status: 400, error: "6-digit Mobile OTP daalein!" };
  }
  const record = db.otps && db.otps[phone];
  if (!record) {
    return { ok: false, status: 400, error: "Pehle Send OTP button par click karein!" };
  }
  if (Date.now() > record.expiresAt) {
    delete db.otps[phone];
    writeDb(db);
    return { ok: false, status: 400, error: "OTP expire ho gaya hai — dobara Send OTP karein!" };
  }
  if (record.attempts >= 5) {
    delete db.otps[phone];
    writeDb(db);
    return { ok: false, status: 429, error: "Bahut zyada galat attempts — naya OTP bhejein!" };
  }
  if (hashOtp(phone, otp) !== record.otpHash) {
    record.attempts += 1;
    writeDb(db);
    return { ok: false, status: 401, error: "Galat OTP! Dobara check karein." };
  }
  delete db.otps[phone];
  return { ok: true };
}

app.post("/api/auth/signup", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const phone = normalizePhone(req.body.phone);
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!name) return res.status(400).json({ error: "Apna poora naam daalein!" });
    if (!/^\d{10}$/.test(phone)) return res.status(400).json({ error: "Valid 10-digit mobile number daalein!" });
    if (password.length < 6) return res.status(400).json({ error: "Password kam se kam 6 characters ka hona chahiye!" });

    const db = readDb();
    const dup = db.users.find(u => (u.phone && u.phone === phone) || (email && u.email === email));
    if (dup) {
      return res.status(409).json({ error: "Yeh mobile number ya email pehle se registered hai — Log In karein!" });
    }

    if (hasLiveOtpGateway() || req.body.firebaseIdToken || req.body.otp) {
      const otpCheck = req.body.firebaseIdToken
        ? await verifyFirebaseIdToken(req.body.firebaseIdToken, phone)
        : validateOtpRecord(db, phone, req.body.otp);
      if (!otpCheck.ok) {
        return res.status(otpCheck.status).json({ error: otpCheck.error });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const trial = createOneDayTrial();
    const newUser = {
      id: "u_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      phone,
      email,
      passwordHash,
      trialUsed: true,
      premium: trial,
      createdAt: new Date().toISOString()
    };

    db.users.push(newUser);
    writeDb(db);

    const safeUser = sanitizeUser(newUser);
    const token = signToken(newUser);

    notifyOwner("SIGNUP (OTP Verified) + 1-Day Trial", {
      name,
      phone: formatPhoneDisplay(phone),
      email: email || "Not linked",
      plan: "1-Day Free Trial (24h)",
      amount: "₹0",
      ref: "Mobile OTP Verified"
    }, req.headers.origin);

    return res.status(201).json({ token, user: safeUser });
  } catch (err) {
    return res.status(500).json({ error: "Signup failed: " + err.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const identifier = String(req.body.identifier || "").trim();
    const password = String(req.body.password || "");
    if (!identifier || !password) {
      return res.status(400).json({ error: "Mobile/Email aur password dono daalein!" });
    }

    const phoneCand = normalizePhone(identifier);
    const emailCand = identifier.toLowerCase();
    const db = readDb();

    if (db.users.length === 0) {
      return res.status(404).json({ error: "Abhi koi account registered nahi hai — pehle Sign Up karein!" });
    }

    const found = db.users.find(u =>
      (phoneCand.length === 10 && u.phone === phoneCand) ||
      (emailCand && u.email === emailCand)
    );
    if (!found) {
      return res.status(404).json({ error: "Yeh Mobile/Email registered nahi hai — pehle Sign Up karein!" });
    }

    const match = await bcrypt.compare(password, found.passwordHash || "");
    if (!match) {
      return res.status(401).json({ error: "Password galat hai! Sahi password daalein." });
    }

    const synced = syncSubscription(found);
    if (synced.changed) writeDb(db);

    const safeUser = sanitizeUser(synced.user);
    const token = signToken(synced.user);
    const planLabel = safeUser.premium && safeUser.premium.active ? safeUser.premium.plan : "Free Plan";

    notifyOwner("LOGIN", {
      name: safeUser.name,
      phone: formatPhoneDisplay(safeUser.phone),
      email: safeUser.email || "Not linked",
      plan: planLabel,
      amount: "-",
      ref: "User Login"
    }, req.headers.origin);

    return res.json({ token, user: safeUser });
  } catch (err) {
    return res.status(500).json({ error: "Login failed: " + err.message });
  }
});

app.post("/api/auth/check-phone", (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const mode = String(req.body.mode || "login");
  if (!/^\d{10}$/.test(phone)) {
    return res.status(400).json({ error: "Valid 10-digit mobile number daalein!" });
  }
  const db = readDb();
  const existing = db.users.find(u => u.phone === phone);
  if (mode === "signup" && existing) {
    return res.status(409).json({ error: "Yeh mobile number pehle se registered hai — Log In karein!" });
  }
  return res.json({ ok: true, exists: Boolean(existing) });
});

app.post("/api/auth/send-otp", async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const email = String(req.body.email || "").trim().toLowerCase();
    const mode = String(req.body.mode || "login");
    if (!/^\d{10}$/.test(phone)) {
      return res.status(400).json({ error: "Valid 10-digit mobile number daalein!" });
    }

    const db = readDb();
    const existing = db.users.find(u => u.phone === phone);
    if (mode === "signup" && existing) {
      return res.status(409).json({ error: "Yeh mobile number pehle se registered hai — Log In karein!" });
    }
    const otp = String(crypto.randomInt(100000, 1000000));

    db.otps[phone] = {
      otpHash: hashOtp(phone, otp),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0
    };
    writeDb(db);

    const smsRes = await sendLiveOtpSms(phone, otp);
    const emailRes = !smsRes.liveSms ? await sendLiveEmailOtp(email, otp) : { liveEmail: false };
    const deliveredLive = smsRes.liveSms || emailRes.liveEmail;
    const demoAllowed = !deliveredLive && process.env.OTP_DEMO_MODE !== "false";

    if (!deliveredLive && !demoAllowed) {
      delete db.otps[phone];
      writeDb(db);
      return res.status(503).json({
        error: "Live OTP delivery configured nahi hai (.env me SMS API key ya Gmail SMTP_USER/SMTP_PASS set karein)."
      });
    }

    return res.json({
      ok: true,
      exists: Boolean(existing),
      liveSms: smsRes.liveSms,
      liveEmail: emailRes.liveEmail,
      demoOtp: demoAllowed ? otp : undefined,
      expiresInSec: 300
    });
  } catch (err) {
    return res.status(500).json({ error: "OTP send failed: " + err.message });
  }
});

app.post("/api/auth/verify-otp", async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();

    if (!/^\d{10}$/.test(phone)) return res.status(400).json({ error: "Valid 10-digit mobile number daalein!" });

    const db = readDb();
    if (hasLiveOtpGateway() || req.body.firebaseIdToken || req.body.otp) {
      const otpCheck = req.body.firebaseIdToken
        ? await verifyFirebaseIdToken(req.body.firebaseIdToken, phone)
        : validateOtpRecord(db, phone, req.body.otp);
      if (!otpCheck.ok) {
        return res.status(otpCheck.status).json({ error: otpCheck.error });
      }
    }

    let user = db.users.find(u => u.phone === phone);
    let isNewUser = false;

    if (!user) {
      if (!name) {
        writeDb(db);
        return res.status(400).json({ error: "Naya account banane ke liye apna Full Name daalein!", needsName: true });
      }
      isNewUser = true;
      const randomPassHash = await bcrypt.hash(crypto.randomBytes(16).toString("hex"), 8);
      user = {
        id: "u_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name,
        phone,
        email,
        passwordHash: randomPassHash,
        trialUsed: true,
        premium: createOneDayTrial(),
        createdAt: new Date().toISOString()
      };
      db.users.push(user);
    } else {
      const synced = syncSubscription(user);
      user = synced.user;
    }

    writeDb(db);

    const safeUser = sanitizeUser(user);
    const token = signToken(user);
    const planLabel = safeUser.premium && safeUser.premium.active ? safeUser.premium.plan : "Free Plan";

    notifyOwner(isNewUser ? "SIGNUP (Mobile OTP + 1-Day Trial)" : "LOGIN (Mobile OTP)", {
      name: safeUser.name,
      phone: formatPhoneDisplay(safeUser.phone),
      email: safeUser.email || "Not linked",
      plan: planLabel,
      amount: isNewUser ? "₹0" : "-",
      ref: "Mobile OTP Verified"
    }, req.headers.origin);

    return res.status(isNewUser ? 201 : 200).json({ token, user: safeUser, isNewUser });
  } catch (err) {
    return res.status(500).json({ error: "OTP verification failed: " + err.message });
  }
});

app.get("/api/auth/me", (req, res) => {
  if (!req.authPayload) return res.status(401).json({ error: "Unauthorized" });
  const db = readDb();
  const user = db.users.find(u => u.id === req.authPayload.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  const synced = syncSubscription(user);
  if (synced.changed) writeDb(db);
  return res.json({ user: sanitizeUser(synced.user) });
});

app.post("/api/subscription/claim-trial", (req, res) => {
  if (!req.authPayload) return res.status(401).json({ error: "Please Log In first" });
  const db = readDb();
  const user = db.users.find(u => u.id === req.authPayload.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  if (user.trialUsed || (user.premium && user.premium.active)) {
    return res.status(400).json({ error: "Trial pehle hi use ho chuka hai ya plan active hai." });
  }

  user.trialUsed = true;
  user.premium = createOneDayTrial();
  writeDb(db);

  notifyOwner("1-Day Free Trial Activated", {
    name: user.name,
    phone: formatPhoneDisplay(user.phone),
    email: user.email || "Not linked",
    plan: "1-Day Free Trial (24h)",
    amount: "₹0",
    ref: "Free Trial"
  }, req.headers.origin);

  return res.json({ user: sanitizeUser(user) });
});

app.post("/api/subscription/activate", (req, res) => {
  if (!req.authPayload) {
    return res.status(401).json({ error: "Payment submit karne ke liye pehle Sign Up ya Log In karein!" });
  }

  const planName = String(req.body.planName || "");
  const plan = PLANS.find(p => p.name === planName);
  if (!plan) return res.status(400).json({ error: "Invalid plan selected" });

  const utr = String(req.body.ref || "").replace(/[^a-zA-Z0-9]/g, "");
  if (!/^[a-zA-Z0-9]{10,24}$/.test(utr)) {
    return res.status(400).json({ error: "Valid 12-digit UPI UTR / Reference ID daalein!" });
  }

  const db = readDb();
  const user = db.users.find(u => u.id === req.authPayload.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  const dupUtr = db.payments.find(p => p.utr.toUpperCase() === utr.toUpperCase() && p.status !== "rejected");
  if (dupUtr) {
    return res.status(409).json({ error: "Yeh UTR ID pehle hi submit ho chuki hai — naya UTR check karein!" });
  }

  const payment = {
    id: "pay_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    userId: user.id,
    userName: user.name,
    userPhone: formatPhoneDisplay(user.phone),
    userEmail: user.email || "-",
    plan: plan.name,
    price: plan.price,
    duration: plan.duration,
    utr,
    status: "pending",
    createdAt: new Date().toISOString()
  };

  db.payments.unshift(payment);
  user.pendingPayment = {
    id: payment.id,
    plan: plan.name,
    price: plan.price,
    duration: plan.duration,
    utr,
    submittedAt: payment.createdAt
  };
  writeDb(db);

  notifyOwner("PAYMENT PENDING VERIFICATION", {
    name: user.name,
    phone: formatPhoneDisplay(user.phone),
    email: user.email || "Not linked",
    plan: `${plan.name} (${plan.duration})`,
    amount: `₹${plan.price}`,
    ref: utr
  }, req.headers.origin);

  return res.status(202).json({
    ok: true,
    status: "pending",
    payment,
    user: sanitizeUser(user)
  });
});

function requireAdminKey(req, res) {
  if (!ADMIN_SECRET) {
    res.status(503).json({ error: "ADMIN_SECRET env variable is not configured on the server." });
    return false;
  }
  const supplied = String(req.body.adminKey || "");
  if (!supplied || supplied !== ADMIN_SECRET) {
    res.status(403).json({ error: "Invalid Admin key" });
    return false;
  }
  return true;
}

app.post("/api/admin/overview", (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const db = readDb();
  return res.json({
    users: db.users.map(sanitizeUser),
    payments: db.payments,
    events: db.events
  });
});

app.post("/api/admin/payment-action", (req, res) => {
  if (!requireAdminKey(req, res)) return;
  const paymentId = String(req.body.paymentId || "");
  const action = String(req.body.action || "");
  if (!paymentId || (action !== "approve" && action !== "reject")) {
    return res.status(400).json({ error: "Valid paymentId aur action (approve/reject) zaroori hai" });
  }

  const db = readDb();
  const payment = db.payments.find(p => p.id === paymentId);
  if (!payment) return res.status(404).json({ error: "Payment record not found" });

  payment.status = action === "approve" ? "approved" : "rejected";
  payment.reviewedAt = new Date().toISOString();

  const user = db.users.find(u => u.id === payment.userId);
  if (user) {
    if (action === "approve") {
      user.premium = {
        active: true,
        isTrial: false,
        plan: payment.plan,
        price: payment.price,
        duration: payment.duration,
        ref: payment.utr,
        activatedAt: payment.reviewedAt
      };
    }
    if (user.pendingPayment && user.pendingPayment.id === payment.id) {
      user.pendingPayment = null;
    }
  }
  writeDb(db);

  notifyOwner(action === "approve" ? "PAYMENT APPROVED" : "PAYMENT REJECTED", {
    name: payment.userName,
    phone: payment.userPhone,
    email: payment.userEmail,
    plan: `${payment.plan} (${payment.duration})`,
    amount: `₹${payment.price}`,
    ref: payment.utr
  }, req.headers.origin);

  return res.json({
    ok: true,
    payment,
    users: db.users.map(sanitizeUser),
    payments: db.payments,
    events: db.events
  });
});

app.get("/api/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const limit = Math.min(Number(req.query.limit) || 25, 30);
  if (!q) return res.json({ items: [] });
  try {
    const ytRes = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9"
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!ytRes.ok) return res.json({ items: [] });
    const html = await ytRes.text();
    const match = html.match(/var ytInitialData\s*=\s*(\{.+?\});<\/script>/s);
    if (!match) return res.json({ items: [] });
    const data = JSON.parse(match[1]);
    const contents = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const items = [];
    for (const sec of contents) {
      const list = sec?.itemSectionRenderer?.contents || [];
      for (const entry of list) {
        const vr = entry?.videoRenderer;
        if (!vr || !vr.videoId) continue;
        const title = vr.title?.runs?.map(r => r.text).join("") || "Hindi Song";
        const artist = vr.ownerText?.runs?.map(r => r.text).join("") || "YouTube";
        const duration = vr.lengthText?.simpleText || "";
        if (!duration) continue; // skip live streams
        items.push({ videoId: vr.videoId, title, artist, duration });
        if (items.length >= limit) break;
      }
      if (items.length >= limit) break;
    }
    res.json({ items });
  } catch (err) {
    res.json({ items: [] });
  }
});

// Serve built React app in production/single-server mode
const distDir = path.join(__dirname, "..", "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(distDir, "index.html"));
  });
}

if (require.main === module) {
  app.listen(PORT, "127.0.0.1", () => {
    console.log(`Spotify React Fullstack running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = app;

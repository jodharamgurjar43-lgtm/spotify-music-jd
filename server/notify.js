const { readDb, writeDb } = require("./db");

async function sendTelegramAlert(text) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !chatId) return false;

  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text })
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

async function sendEmailAlert(entry, text, originHeader) {
  const ownerEmail = (process.env.OWNER_EMAIL || "").trim();
  if (!ownerEmail) return false;

  try {
    const res = await fetch(`https://formsubmit.co/ajax/${ownerEmail}`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: originHeader || "https://spotify-clone-react.vercel.app",
        Referer: originHeader || "https://spotify-clone-react.vercel.app"
      },
      body: JSON.stringify({
        name: entry.name,
        email: entry.email.includes("@") ? entry.email : ownerEmail,
        message: text,
        _subject: `Spotify Clone: ${entry.event} (${entry.name})`,
        _captcha: "false",
        Event: entry.event,
        Mobile_Number: entry.phone,
        Plan: entry.plan,
        Amount: entry.amount,
        UTR_Ref: entry.ref,
        Time: entry.time
      })
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

async function notifyOwner(eventType, details = {}, originHeader = "") {
  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    event: String(eventType || "ACTIVITY"),
    name: String(details.name || "Guest"),
    phone: String(details.phone || "-"),
    email: String(details.email || "-"),
    plan: String(details.plan || "Free Plan"),
    amount: String(details.amount || "-"),
    ref: String(details.ref || "-"),
    time: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
  };

  const db = readDb();
  db.events.unshift(entry);
  if (db.events.length > 200) db.events.length = 200;
  writeDb(db);

  const text = [
    "Spotify Clone Alert",
    `Event: ${entry.event}`,
    `Name: ${entry.name}`,
    `Mobile: ${entry.phone}`,
    `Email: ${entry.email}`,
    `Plan: ${entry.plan}`,
    `Amount: ${entry.amount}`,
    `Ref: ${entry.ref}`,
    `Time: ${entry.time}`
  ].join("\n");

  await Promise.allSettled([
    sendTelegramAlert(text),
    sendEmailAlert(entry, text, originHeader)
  ]);

  return entry;
}

module.exports = { notifyOwner };

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  console.error("Set ADMIN_PASSWORD before starting the server.");
  process.exit(1);
}
const DATA_FILE = path.join(__dirname, "data.json");
const sessions = new Map();

function loadData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); }
  catch { return { keys: [] }; }
}
let data = loadData();
function saveData() {
  const temp = DATA_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  fs.renameSync(temp, DATA_FILE);
}
function send(res, status, body, type = "application/json; charset=utf-8", headers = {}) {
  res.writeHead(status, { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", ...headers });
  res.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => { raw += chunk; if (raw.length > 10000) reject(new Error("Body too large")); });
    req.on("end", () => { try { resolve(JSON.parse(raw || "{}")); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}
function getSession(req) {
  const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("roal_session="));
  return cookie ? sessions.get(cookie.slice("roal_session=".length)) : null;
}
function requireAdmin(req, res) {
  if (!getSession(req)) { send(res, 401, { error: "Yönetici girişi gerekli." }); return false; }
  return true;
}
function makeKey() {
  let key;
  do {
    key = "ROAL-" + crypto.randomBytes(4).toString("hex").toUpperCase();
  } while (data.keys.some(x => x.key === key));
  return key;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && url.pathname === "/") {
      return send(res, 200, fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/admin") {
      return send(res, 200, fs.readFileSync(path.join(__dirname, "public", "admin.html"), "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "POST" && url.pathname === "/api/redeem") {
      const { key } = await readBody(req);
      const normalized = String(key || "").trim().toUpperCase();
      const item = data.keys.find(x => x.key === normalized);
      if (!item) return send(res, 400, { error: "Geçersiz KEY." });
      if (item.used) return send(res, 409, { error: "Bu KEY daha önce kullanılmış." });
      item.used = true;
      item.usedAt = new Date().toISOString();
      saveData();
      return send(res, 200, { reward: item.reward });
    }
    if (req.method === "POST" && url.pathname === "/api/admin/login") {
      const { password } = await readBody(req);
      const a = Buffer.from(String(password || ""));
      const b = Buffer.from(ADMIN_PASSWORD);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(res, 401, { error: "Şifre yanlış." });
      const token = crypto.randomBytes(32).toString("hex");
      sessions.set(token, true);
      return send(res, 200, { ok: true }, "application/json; charset=utf-8", {
        "Set-Cookie": `roal_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`
      });
    }
    if (req.method === "POST" && url.pathname === "/api/admin/logout") {
      const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("roal_session="));
      if (cookie) sessions.delete(cookie.slice("roal_session=".length));
      return send(res, 200, { ok: true }, "application/json; charset=utf-8", {
        "Set-Cookie": "roal_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
      });
    }
    if (url.pathname.startsWith("/api/admin/")) {
      if (!requireAdmin(req, res)) return;
      if (req.method === "GET" && url.pathname === "/api/admin/keys") {
        return send(res, 200, { keys: data.keys });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/keys") {
        const { reward } = await readBody(req);
        const cleanReward = String(reward || "").trim().slice(0, 200);
        if (!cleanReward) return send(res, 400, { error: "Ödül açıklaması gerekli." });
        const item = { key: makeKey(), reward: cleanReward, used: false, createdAt: new Date().toISOString(), usedAt: null };
        data.keys.unshift(item);
        saveData();
        return send(res, 201, { item });
      }
      if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/keys/")) {
        const key = decodeURIComponent(url.pathname.slice("/api/admin/keys/".length));
        const before = data.keys.length;
        data.keys = data.keys.filter(x => x.key !== key);
        if (data.keys.length === before) return send(res, 404, { error: "KEY bulunamadı." });
        saveData();
        return send(res, 200, { ok: true });
      }
    }
    send(res, 404, { error: "Sayfa bulunamadı." });
  } catch (err) {
    console.error(err);
    send(res, 400, { error: "İstek işlenemedi." });
  }
});
server.listen(PORT, () => console.log(`RoAl Redeem running on http://localhost:${PORT}`));


const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const DATABASE_URL = process.env.DATABASE_URL;

if (!ADMIN_PASSWORD || !DATABASE_URL) {
  console.error("ADMIN_PASSWORD ve DATABASE_URL gerekli.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.NODE_ENV === "production"
    ? { rejectUnauthorized: false }
    : undefined
});

const sessions = new Map();

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(body));
}
function readBody(req, maxBytes = 500000) {
  return new Promise((resolve, reject) => {
    let raw = "";

    req.on("data", chunk => {
      raw += chunk;

      if (Buffer.byteLength(raw, "utf8") > maxBytes) {
        reject(new Error("İstek çok büyük."));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch {
        reject(new Error("Geçersiz JSON."));
      }
    });

    req.on("error", reject);
  });
}
function cookie(req) {
  const item = (req.headers.cookie || "")
    .split(";")
    .map(x => x.trim())
    .find(x => x.startsWith("roal_session="));

  return item ? item.slice("roal_session=".length) : null;
}

function getSession(req) {
  const token = cookie(req);
  return token ? sessions.get(token) : null;
}

function setSession(res, session) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, session);

  res.setHeader("Set-Cookie",
    `roal_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800; Secure`
  );
}

function clearSession(req, res) {
  const token = cookie(req);
  if (token) sessions.delete(token);

  res.setHeader("Set-Cookie",
    "roal_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure"
  );
}

function requireAdmin(req, res) {
  const session = getSession(req);
  if (!session || session.role !== "admin") {
    send(res, 401, { error: "Yönetici girişi gerekli." });
    return false;
  }
  return true;
}

function requireUser(req, res) {
  const session = getSession(req);
  if (!session || session.role !== "user") {
    send(res, 401, { error: "Önce giriş yapmalısın." });
    return null;
  }
  return session;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password, salt, hash) {
  const a = Buffer.from(hashPassword(password, salt), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function clean(value, max = 500) {
  return String(value || "").trim().slice(0, max);
}

function makeKey() {
  return "ROAL-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS keys (
      key TEXT PRIMARY KEY,
      reward TEXT NOT NULL,
      used BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      used_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  avatar_data TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS keys (
      key TEXT PRIMARY KEY,
      reward TEXT NOT NULL,
      used BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      used_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      avatar_data TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS posts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS giveaways (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      prize TEXT NOT NULL,
      end_at TIMESTAMPTZ NOT NULL,
      status TEXT DEFAULT 'active',
      winner_id INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS giveaway_entries (
      id SERIAL PRIMARY KEY,
      giveaway_id INTEGER REFERENCES giveaways(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(giveaway_id, user_id)
    );
  `);

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar_data TEXT;
  `);

    CREATE TABLE IF NOT EXISTS posts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS giveaways (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      prize TEXT NOT NULL,
      end_at TIMESTAMPTZ NOT NULL,
      status TEXT DEFAULT 'active',
      winner_id INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS giveaway_entries (
      id SERIAL PRIMARY KEY,
      giveaway_id INTEGER REFERENCES giveaways(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(giveaway_id, user_id)
    );
  `);

  // Eski data.json dosyasındaki KEY'leri koru.
  const oldFile = path.join(__dirname, "data.json");

  if (fs.existsSync(oldFile)) {
    try {
      const oldData = JSON.parse(fs.readFileSync(oldFile, "utf8"));

      for (const item of oldData.keys || []) {
        await pool.query(
          `INSERT INTO keys (key, reward, used, created_at, used_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (key) DO NOTHING`,
          [
            item.key,
            item.reward,
            Boolean(item.used),
            item.createdAt || new Date(),
            item.usedAt || null
          ]
        );
      }

      console.log("Eski KEY verileri kontrol edildi.");
    } catch (err) {
      console.error("Eski KEY verileri aktarılamadı:", err.message);
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;

  try {
    // SAYFALAR
    if (req.method === "GET" && p === "/") {
      return res.end(fs.readFileSync(
        path.join(__dirname, "public", "index.html")
      ));
    }

    if (req.method === "GET" && p === "/admin") {
      return res.end(fs.readFileSync(
        path.join(__dirname, "public", "admin.html")
      ));
    }

    // KEY KULLANMA
    if (req.method === "POST" && p === "/api/redeem") {
      const body = await readBody(req);
      const key = clean(body.key, 40).toUpperCase();

      const result = await pool.query(
        "SELECT * FROM keys WHERE key=$1",
        [key]
      );

      if (!result.rows.length)
        return send(res, 400, { error: "Geçersiz KEY." });

      const item = result.rows[0];

      if (item.used)
        return send(res, 409, { error: "Bu KEY daha önce kullanılmış." });

      await pool.query(
        "UPDATE keys SET used=TRUE, used_at=NOW() WHERE key=$1",
        [key]
      );

      return send(res, 200, { reward: item.reward });
    }

    // ADMIN GİRİŞ
    if (req.method === "POST" && p === "/api/admin/login") {
      const body = await readBody(req);
      const a = Buffer.from(String(body.password || ""));
      const b = Buffer.from(ADMIN_PASSWORD);

      if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
        return send(res, 401, { error: "Şifre yanlış." });

      setSession(res, { role: "admin" });
      return send(res, 200, { ok: true });
    }

    // KULLANICI KAYIT
    if (req.method === "POST" && p === "/api/auth/register") {
      const body = await readBody(req);
      const username = clean(body.username, 20);
      const password = String(body.password || "");

      if (!/^[a-zA-Z0-9_]{3,20}$/.test(username))
        return send(res, 400, {
          error: "Kullanıcı adı 3-20 karakter olmalı. Harf, sayı ve _ kullanabilirsin."
        });

      if (password.length < 8 || password.length > 100)
        return send(res, 400, {
          error: "Şifre en az 8 karakter olmalı."
        });

      const exists = await pool.query(
        "SELECT id FROM users WHERE LOWER(username)=LOWER($1)",
        [username]
      );

      if (exists.rows.length)
        return send(res, 409, { error: "Bu kullanıcı adı alınmış." });

      const salt = crypto.randomBytes(16).toString("hex");
      const passwordHash = hashPassword(password, salt);

      const result = await pool.query(
        `INSERT INTO users (username, password_hash, salt)
         VALUES ($1,$2,$3)
         RETURNING id, username`,
        [username, passwordHash, salt]
      );

      setSession(res, {
        role: "user",
        id: result.rows[0].id,
        username: result.rows[0].username
      });

      return send(res, 201, { user: result.rows[0] });
    }

    // KULLANICI GİRİŞ
    if (req.method === "POST" && p === "/api/auth/login") {
      const body = await readBody(req);
      const username = clean(body.username, 20);

      const result = await pool.query(
        "SELECT * FROM users WHERE LOWER(username)=LOWER($1)",
        [username]
      );

      if (!result.rows.length)
        return send(res, 401, { error: "Kullanıcı adı veya şifre yanlış." });

      const user = result.rows[0];

      if (!verifyPassword(String(body.password || ""), user.salt, user.password_hash))
        return send(res, 401, { error: "Kullanıcı adı veya şifre yanlış." });

      setSession(res, {
        role: "user",
        id: user.id,
        username: user.username
      });

      return send(res, 200, {
  user: {
    id: user.id,
    username: user.username,
    avatar_data: user.avatar_data
  }
});

    // OTURUM BİLGİSİ
    if (req.method === "GET" && p === "/api/auth/me") {
      const session = getSession(req);
      return send(res, 200, {
        user: session?.role === "user"
          ? { id: session.id, username: session.username }
          : null
      });
    }

    // ÇIKIŞ
    if (req.method === "POST" && p === "/api/auth/logout") {
      clearSession(req, res);
      return send(res, 200, { ok: true });
    }

    if (req.method === "POST" && p === "/api/admin/logout") {
      clearSession(req, res);
      return send(res, 200, { ok: true });
    }
// TOPLULUK PAYLAŞIMLARI
if (req.method === "GET" && p === "/api/posts") {
  const result = await pool.query(
    `SELECT
       p.id,
       p.user_id,
       p.content,
       p.created_at,
       u.username,
       u.avatar_data
     FROM posts p
     JOIN users u ON u.id = p.user_id
     ORDER BY p.created_at DESC
     LIMIT 50`
  );

  return send(res, 200, { posts: result.rows });
}
    // PROFİL GÖRÜNTÜLEME
    if (req.method === "GET" && p.startsWith("/api/profile/")) {
      const username = decodeURIComponent(p.slice("/api/profile/".length));

      const userResult = await pool.query(
        "SELECT id, username, created_at FROM users WHERE LOWER(username)=LOWER($1)",
        [username]
      );

      if (!userResult.rows.length)
        return send(res, 404, { error: "Profil bulunamadı." });

      const user = userResult.rows[0];

      const posts = await pool.query(
        `SELECT id, content, created_at
         FROM posts WHERE user_id=$1
         ORDER BY created_at DESC`,
        [user.id]
      );

      return send(res, 200, {
        user,
        posts: posts.rows
      });
    }
// PROFİL FOTOĞRAFI YÜKLEME
if (req.method === "POST" && p === "/api/profile/avatar") {
  const session = requireUser(req, res);
  if (!session) return;

  const body = await readBody(req, 500000);
  const avatar = String(body.avatar || "");

  const match = avatar.match(
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!match)
    return send(res, 400, { error: "Geçerli bir JPG, PNG veya WEBP fotoğrafı seç." });

  const image = Buffer.from(match[2], "base64");

  if (image.length > 300000 || image.length === 0)
    return send(res, 400, { error: "Fotoğraf en fazla 300 KB olmalı." });

  const valid =
    (match[1] === "jpeg" && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff) ||
    (match[1] === "png" && image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
    (match[1] === "webp" && image.toString("ascii", 0, 4) === "RIFF" &&
      image.toString("ascii", 8, 12) === "WEBP");

  if (!valid)
    return send(res, 400, { error: "Fotoğraf dosyası doğrulanamadı." });

  await pool.query(
    "UPDATE users SET avatar_data=$1 WHERE id=$2",
    [avatar, session.id]
  );

  return send(res, 200, { ok: true, avatar });
}
    // KENDİ PROFİLİNE PAYLAŞIM
    if (req.method === "POST" && p === "/api/profile/posts") {
      const session = requireUser(req, res);
      if (!session) return;

      const body = await readBody(req);
      const content = clean(body.content, 1000);

      if (content.length < 1)
        return send(res, 400, { error: "Paylaşım boş olamaz." });

      const result = await pool.query(
        `INSERT INTO posts (user_id, content)
         VALUES ($1,$2)
         RETURNING id, content, created_at`,
        [session.id, content]
      );

      return send(res, 201, { post: result.rows[0] });
    }

    // KENDİ PAYLAŞIMINI SİL
    if (req.method === "DELETE" && p.startsWith("/api/profile/posts/")) {
      const session = requireUser(req, res);
      if (!session) return;

      const id = Number(p.split("/").pop());
      if (!Number.isInteger(id))
        return send(res, 400, { error: "Geçersiz paylaşım." });

      const result = await pool.query(
        "DELETE FROM posts WHERE id=$1 AND user_id=$2 RETURNING id",
        [id, session.id]
      );

      if (!result.rowCount)
        return send(res, 404, { error: "Paylaşım bulunamadı." });

      return send(res, 200, { ok: true });
    }

    // AKTİF ÇEKİLİŞ
    if (req.method === "GET" && p === "/api/giveaway") {
      const result = await pool.query(
        `SELECT g.*,
          (SELECT COUNT(*) FROM giveaway_entries e WHERE e.giveaway_id=g.id) AS participants
         FROM giveaways g
         WHERE g.status='active' AND g.end_at > NOW()
         ORDER BY g.created_at DESC LIMIT 1`
      );

      return send(res, 200, { giveaway: result.rows[0] || null });
    }

    // ÇEKİLİŞE KATIL
    if (req.method === "POST" && p === "/api/giveaway/join") {
      const session = requireUser(req, res);
      if (!session) return;

      const body = await readBody(req);
      const id = Number(body.giveawayId);

      const giveaway = await pool.query(
        "SELECT id FROM giveaways WHERE id=$1 AND status='active' AND end_at>NOW()",
        [id]
      );

      if (!giveaway.rows.length)
        return send(res, 400, { error: "Çekiliş sona ermiş." });

      try {
        await pool.query(
          "INSERT INTO giveaway_entries (giveaway_id,user_id) VALUES ($1,$2)",
          [id, session.id]
        );
      } catch {
        return send(res, 409, { error: "Bu çekilişe zaten katıldın." });
      }

      return send(res, 200, { ok: true });
    }

    // ADMIN API'LERİ
    if (p.startsWith("/api/admin/")) {
      if (!requireAdmin(req, res)) return;

      // KEY LİSTELE
      if (req.method === "GET" && p === "/api/admin/keys") {
        const result = await pool.query(
          "SELECT key, reward, used, created_at AS \"createdAt\", used_at AS \"usedAt\" FROM keys ORDER BY created_at DESC"
        );
        return send(res, 200, { keys: result.rows });
      }

      // KEY OLUŞTUR
      if (req.method === "POST" && p === "/api/admin/keys") {
        const body = await readBody(req);
        const reward = clean(body.reward, 200);

        if (!reward)
          return send(res, 400, { error: "Ödül açıklaması gerekli." });

        const key = makeKey();

        const result = await pool.query(
          `INSERT INTO keys (key,reward)
           VALUES ($1,$2)
           RETURNING key,reward,used,created_at AS "createdAt"`,
          [key, reward]
        );

        return send(res, 201, { item: result.rows[0] });
      }

      // KEY SİL
      if (req.method === "DELETE" && p.startsWith("/api/admin/keys/")) {
        const key = decodeURIComponent(p.slice("/api/admin/keys/".length));
        const result = await pool.query(
          "DELETE FROM keys WHERE key=$1",
          [key]
        );

        if (!result.rowCount)
          return send(res, 404, { error: "KEY bulunamadı." });

        return send(res, 200, { ok: true });
      }

      // ÇEKİLİŞLERİ LİSTELE
      if (req.method === "GET" && p === "/api/admin/giveaways") {
        const result = await pool.query(
          `SELECT g.*,
            (SELECT COUNT(*) FROM giveaway_entries e WHERE e.giveaway_id=g.id) AS participants
           FROM giveaways g ORDER BY created_at DESC`
        );
        return send(res, 200, { giveaways: result.rows });
      }

      // ÇEKİLİŞ OLUŞTUR
      if (req.method === "POST" && p === "/api/admin/giveaways") {
        const body = await readBody(req);
        const title = clean(body.title, 100);
        const prize = clean(body.prize, 200);
        const endAt = new Date(body.endAt);

        if (!title || !prize || !Number.isFinite(endAt.getTime()) || endAt <= new Date())
          return send(res, 400, { error: "Başlık, ödül ve gelecekteki bitiş tarihi gerekli." });

        const active = await pool.query(
          "SELECT id FROM giveaways WHERE status='active' AND end_at>NOW()"
        );

        if (active.rows.length)
          return send(res, 409, { error: "Önce mevcut çekilişi bitir veya iptal et." });

        const result = await pool.query(
          `INSERT INTO giveaways (title,prize,end_at)
           VALUES ($1,$2,$3) RETURNING *`,
          [title, prize, endAt]
        );

        return send(res, 201, { giveaway: result.rows[0] });
      }

      // KAZANAN SEÇ
      const drawMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/draw$/);

      if (req.method === "POST" && drawMatch) {
        const id = Number(drawMatch[1]);

        const client = await pool.connect();

        try {
          await client.query("BEGIN");

          const giveaway = await client.query(
            "SELECT * FROM giveaways WHERE id=$1 AND status='active' FOR UPDATE",
            [id]
          );

          if (!giveaway.rows.length)
            throw new Error("Çekiliş aktif değil veya bulunamadı.");

          if (new Date(giveaway.rows[0].end_at) > new Date())
            throw new Error("Çekilişin bitiş tarihi henüz gelmedi.");

          const entries = await client.query(
            "SELECT id, username, avatar_data, created_at FROM users WHERE LOWER(username)=LOWER($1)",
          );
          const posts = await pool.query(
  `SELECT id, user_id, content, created_at
   FROM posts WHERE user_id=$1
   ORDER BY created_at DESC`,
  [user.id]
);

          if (!entries.rows.length)
            throw new Error("Katılımcı bulunamadı.");

          const winner = entries.rows[
            crypto.randomInt(entries.rows.length)
          ];

          await client.query(
            "UPDATE giveaways SET status='completed',winner_id=$1 WHERE id=$2",
            [winner.id, id]
          );

          await client.query("COMMIT");

          return send(res, 200, { winner });
        } catch (err) {
          await client.query("ROLLBACK");
          return send(res, 400, { error: err.message });
        } finally {
          client.release();
        }
      }

      // ÇEKİLİŞ İPTAL
      const cancelMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/cancel$/);

      if (req.method === "POST" && cancelMatch) {
        const result = await pool.query(
          "UPDATE giveaways SET status='cancelled' WHERE id=$1 AND status='active'",
          [Number(cancelMatch[1])]
        );

        if (!result.rowCount)
          return send(res, 404, { error: "Aktif çekiliş bulunamadı." });

        return send(res, 200, { ok: true });
      }

      // ADMIN TÜM PAYLAŞIMLARI LİSTELE
      if (req.method === "GET" && p === "/api/admin/posts") {
        const result = await pool.query(
          `SELECT p.id,p.content,p.created_at,u.username
           FROM posts p JOIN users u ON u.id=p.user_id
           ORDER BY p.created_at DESC`
        );
        return send(res, 200, { posts: result.rows });
      }

      // ADMIN PAYLAŞIM SİL
      const postMatch = p.match(/^\/api\/admin\/posts\/(\d+)$/);

      if (req.method === "DELETE" && postMatch) {
        const result = await pool.query(
          "DELETE FROM posts WHERE id=$1",
          [Number(postMatch[1])]
        );

        if (!result.rowCount)
          return send(res, 404, { error: "Paylaşım bulunamadı." });

        return send(res, 200, { ok: true });
      }

      // ADMIN KULLANICILARI LİSTELE
      if (req.method === "GET" && p === "/api/admin/users") {
        const result = await pool.query(
          "SELECT id,username,created_at FROM users ORDER BY created_at DESC"
        );
        return send(res, 200, { users: result.rows });
      }

      return send(res, 404, { error: "Admin API bulunamadı." });
    }

    return send(res, 404, { error: "Sayfa bulunamadı." });

  } catch (err) {
    console.error(err);
    if (!res.headersSent)
      send(res, 500, { error: "Sunucu hatası oluştu." });
  }
});

initDatabase()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`RoAl Redeem running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error("Veritabanı başlatılamadı:", err);
    process.exit(1);
  });

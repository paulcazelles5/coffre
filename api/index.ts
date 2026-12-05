import { Hono } from "hono";
import { handle } from "hono/vercel";
import { cors } from "hono/cors";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";

export const config = {
  runtime: "nodejs",
  maxDuration: 30,
};

const app = new Hono().basePath("/api");

app.use(
  "*",
  cors({
    origin: (origin) => origin || "*",
    credentials: true,
  }),
);

function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");
  return neon(url);
}

function getSecret() {
  const s = process.env.APP_SECRET || "dev-secret-change-me";
  return new TextEncoder().encode(s);
}

async function ensureSchema(sql: ReturnType<typeof neon>) {
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email VARCHAR(320) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name VARCHAR(255),
      created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
      last_sign_in_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS notes (
      id SERIAL PRIMARY KEY,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(512) NOT NULL DEFAULT 'Sans titre',
      content TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
    )
  `;
}

async function signToken(userId: number, email: string) {
  return new SignJWT({ sub: String(userId), email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getSecret());
}

async function getUserId(c: any): Promise<number | null> {
  const token = getCookie(c, "coffre_session");
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret());
    const id = Number(payload.sub);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

app.get("/health", async (c) => {
  try {
    const sql = getDb();
    await ensureSchema(sql);
    const rows = await sql`SELECT 1 as ok`;
    return c.json({ ok: true, db: rows[0]?.ok === 1, ts: Date.now() });
  } catch (e: any) {
    return c.json({ ok: false, error: e?.message || String(e) }, 500);
  }
});

app.post("/auth/register", async (c) => {
  try {
    const body = await c.req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const name = body.name ? String(body.name).trim() : null;
    if (!email || !password || password.length < 6) {
      return c.json({ error: "Email et mot de passe (min 6) requis" }, 400);
    }
    const sql = getDb();
    await ensureSchema(sql);
    const hash = await bcrypt.hash(password, 10);
    const rows = await sql`
      INSERT INTO users (email, password_hash, name)
      VALUES (${email}, ${hash}, ${name})
      RETURNING id, email, name
    `;
    const user = rows[0];
    const token = await signToken(user.id, user.email);
    setCookie(c, "coffre_session", token, {
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return c.json({ user });
  } catch (e: any) {
    const msg = e?.message || String(e);
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return c.json({ error: "Cet email est déjà utilisé" }, 409);
    }
    return c.json({ error: msg }, 500);
  }
});

app.post("/auth/login", async (c) => {
  try {
    const body = await c.req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) return c.json({ error: "Email et mot de passe requis" }, 400);
    const sql = getDb();
    await ensureSchema(sql);
    const rows = await sql`SELECT id, email, name, password_hash FROM users WHERE email = ${email} LIMIT 1`;
    const user = rows[0];
    if (!user) return c.json({ error: "Identifiants invalides" }, 401);
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return c.json({ error: "Identifiants invalides" }, 401);
    await sql`UPDATE users SET last_sign_in_at = NOW() WHERE id = ${user.id}`;
    const token = await signToken(user.id, user.email);
    setCookie(c, "coffre_session", token, {
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return c.json({ user: { id: user.id, email: user.email, name: user.name } });
  } catch (e: any) {
    return c.json({ error: e?.message || String(e) }, 500);
  }
});

app.post("/auth/logout", async (c) => {
  deleteCookie(c, "coffre_session", { path: "/" });
  return c.json({ ok: true });
});

app.get("/auth/me", async (c) => {
  try {
    const userId = await getUserId(c);
    if (!userId) return c.json({ user: null });
    const sql = getDb();
    const rows = await sql`SELECT id, email, name FROM users WHERE id = ${userId} LIMIT 1`;
    return c.json({ user: rows[0] || null });
  } catch (e: any) {
    return c.json({ error: e?.message || String(e) }, 500);
  }
});

app.get("/notes", async (c) => {
  try {
    const userId = await getUserId(c);
    if (!userId) return c.json({ error: "Non authentifié" }, 401);
    const sql = getDb();
    await ensureSchema(sql);
    const rows = await sql`
      SELECT id, title, content, created_at, updated_at
      FROM notes WHERE owner_id = ${userId}
      ORDER BY updated_at DESC
    `;
    return c.json({ notes: rows });
  } catch (e: any) {
    return c.json({ error: e?.message || String(e) }, 500);
  }
});

app.post("/notes", async (c) => {
  try {
    const userId = await getUserId(c);
    if (!userId) return c.json({ error: "Non authentifié" }, 401);
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title || "Sans titre").slice(0, 512);
    const content = String(body.content || "");
    const sql = getDb();
    await ensureSchema(sql);
    const rows = await sql`
      INSERT INTO notes (owner_id, title, content)
      VALUES (${userId}, ${title}, ${content})
      RETURNING id, title, content, created_at, updated_at
    `;
    return c.json({ note: rows[0] });
  } catch (e: any) {
    return c.json({ error: e?.message || String(e) }, 500);
  }
});

app.put("/notes/:id", async (c) => {
  try {
    const userId = await getUserId(c);
    if (!userId) return c.json({ error: "Non authentifié" }, 401);
    const id = Number(c.req.param("id"));
    const body = await c.req.json();
    const title = String(body.title || "Sans titre").slice(0, 512);
    const content = String(body.content || "");
    const sql = getDb();
    const rows = await sql`
      UPDATE notes SET title = ${title}, content = ${content}, updated_at = NOW()
      WHERE id = ${id} AND owner_id = ${userId}
      RETURNING id, title, content, created_at, updated_at
    `;
    if (!rows[0]) return c.json({ error: "Note introuvable" }, 404);
    return c.json({ note: rows[0] });
  } catch (e: any) {
    return c.json({ error: e?.message || String(e) }, 500);
  }
});

app.delete("/notes/:id", async (c) => {
  try {
    const userId = await getUserId(c);
    if (!userId) return c.json({ error: "Non authentifié" }, 401);
    const id = Number(c.req.param("id"));
    const sql = getDb();
    await sql`DELETE FROM notes WHERE id = ${id} AND owner_id = ${userId}`;
    return c.json({ ok: true });
  } catch (e: any) {
    return c.json({ error: e?.message || String(e) }, 500);
  }
});

app.all("*", (c) => c.json({ error: "Not Found" }, 404));

export default handle(app);

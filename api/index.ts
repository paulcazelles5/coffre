// @ts-nocheck
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";

export const runtime = "nodejs";
export const maxDuration = 30;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");
  return neon(url);
}

function getSecret() {
  return new TextEncoder().encode(process.env.APP_SECRET || "dev-secret-change-me");
}

function parseCookies(req) {
  const header = req.headers.get("cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k) out[k] = decodeURIComponent(rest.join("=") || "");
  }
  return out;
}

function sessionCookie(token) {
  return `coffre_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;
}
function clearSessionCookie() {
  return `coffre_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function ensureSchema(sql) {
  await sql`CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(320) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name VARCHAR(255),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    last_sign_in_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
  )`;
  await sql`CREATE TABLE IF NOT EXISTS folders (
    id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
  )`;
  await sql`CREATE TABLE IF NOT EXISTS notes (
    id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
    title VARCHAR(512) NOT NULL DEFAULT 'Sans titre',
    content TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
  )`;
  // migrate folder_id if table existed without it
  try {
    await sql`ALTER TABLE notes ADD COLUMN IF NOT EXISTS folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL`;
  } catch {}
}

async function signToken(userId, email) {
  return new SignJWT({ sub: String(userId), email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getSecret());
}

async function getUserId(req) {
  const token = parseCookies(req).coffre_session;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret());
    const id = Number(payload.sub);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

function pathOf(req) {
  let p = new URL(req.url).pathname;
  if (p.startsWith("/api/index")) p = p.slice("/api/index".length) || "/";
  else if (p.startsWith("/api")) p = p.slice("/api".length) || "/";
  return p;
}

async function handle(req) {
  try {
    const path = pathOf(req);
    const method = req.method;

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Allow-Credentials": "true",
        },
      });
    }

    if (method === "GET" && (path === "/health" || path === "/")) {
      const sql = getDb();
      await ensureSchema(sql);
      const rows = await sql`SELECT 1 as ok`;
      return json({ ok: true, db: rows[0]?.ok === 1, ts: Date.now() });
    }

    if (method === "POST" && path === "/auth/register") {
      const body = await req.json();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const name = body.name ? String(body.name).trim() : null;
      if (!email || !password || password.length < 6) {
        return json({ error: "Email et mot de passe (min 6) requis" }, 400);
      }
      const sql = getDb();
      await ensureSchema(sql);
      const hash = await bcrypt.hash(password, 10);
      try {
        const rows = await sql`
          INSERT INTO users (email, password_hash, name)
          VALUES (${email}, ${hash}, ${name})
          RETURNING id, email, name
        `;
        const user = rows[0];
        const token = await signToken(user.id, user.email);
        return json({ user }, 200, { "Set-Cookie": sessionCookie(token) });
      } catch (e) {
        const msg = e?.message || String(e);
        if (msg.includes("unique") || msg.includes("duplicate")) {
          return json({ error: "Cet email est déjà utilisé" }, 409);
        }
        throw e;
      }
    }

    if (method === "POST" && path === "/auth/login") {
      const body = await req.json();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!email || !password) return json({ error: "Email et mot de passe requis" }, 400);
      const sql = getDb();
      await ensureSchema(sql);
      const rows = await sql`SELECT id, email, name, password_hash FROM users WHERE email = ${email} LIMIT 1`;
      const user = rows[0];
      if (!user) return json({ error: "Identifiants invalides" }, 401);
      const ok = await bcrypt.compare(password, user.password_hash);
      if (!ok) return json({ error: "Identifiants invalides" }, 401);
      await sql`UPDATE users SET last_sign_in_at = NOW() WHERE id = ${user.id}`;
      const token = await signToken(user.id, user.email);
      return json(
        { user: { id: user.id, email: user.email, name: user.name } },
        200,
        { "Set-Cookie": sessionCookie(token) },
      );
    }

    if (method === "POST" && path === "/auth/logout") {
      return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
    }

    if (method === "GET" && path === "/auth/me") {
      const userId = await getUserId(req);
      if (!userId) return json({ user: null });
      const sql = getDb();
      const rows = await sql`SELECT id, email, name FROM users WHERE id = ${userId} LIMIT 1`;
      return json({ user: rows[0] || null });
    }

    // FOLDERS
    if (method === "GET" && path === "/folders") {
      const userId = await getUserId(req);
      if (!userId) return json({ error: "Non authentifié" }, 401);
      const sql = getDb();
      await ensureSchema(sql);
      const rows = await sql`
        SELECT id, parent_id, name, created_at FROM folders
        WHERE owner_id = ${userId} ORDER BY name ASC
      `;
      return json({ folders: rows });
    }

    if (method === "POST" && path === "/folders") {
      const userId = await getUserId(req);
      if (!userId) return json({ error: "Non authentifié" }, 401);
      const body = await req.json();
      const name = String(body.name || "Nouveau dossier").slice(0, 255);
      const parentId = body.parent_id != null ? Number(body.parent_id) : null;
      const sql = getDb();
      await ensureSchema(sql);
      const rows = await sql`
        INSERT INTO folders (owner_id, parent_id, name)
        VALUES (${userId}, ${parentId}, ${name})
        RETURNING id, parent_id, name, created_at
      `;
      return json({ folder: rows[0] });
    }

    const folderMatch = path.match(/^\/folders\/(\d+)$/);
    if (folderMatch) {
      const id = Number(folderMatch[1]);
      const userId = await getUserId(req);
      if (!userId) return json({ error: "Non authentifié" }, 401);
      const sql = getDb();
      if (method === "PUT") {
        const body = await req.json();
        const name = String(body.name || "Dossier").slice(0, 255);
        const parentId = body.parent_id !== undefined ? (body.parent_id == null ? null : Number(body.parent_id)) : undefined;
        let rows;
        if (parentId !== undefined) {
          rows = await sql`
            UPDATE folders SET name = ${name}, parent_id = ${parentId}
            WHERE id = ${id} AND owner_id = ${userId}
            RETURNING id, parent_id, name, created_at
          `;
        } else {
          rows = await sql`
            UPDATE folders SET name = ${name}
            WHERE id = ${id} AND owner_id = ${userId}
            RETURNING id, parent_id, name, created_at
          `;
        }
        if (!rows[0]) return json({ error: "Dossier introuvable" }, 404);
        return json({ folder: rows[0] });
      }
      if (method === "DELETE") {
        await sql`DELETE FROM folders WHERE id = ${id} AND owner_id = ${userId}`;
        return json({ ok: true });
      }
    }

    // NOTES
    if (method === "GET" && path === "/notes") {
      const userId = await getUserId(req);
      if (!userId) return json({ error: "Non authentifié" }, 401);
      const sql = getDb();
      await ensureSchema(sql);
      const rows = await sql`
        SELECT id, folder_id, title, content, created_at, updated_at
        FROM notes WHERE owner_id = ${userId}
        ORDER BY updated_at DESC
      `;
      return json({ notes: rows });
    }

    if (method === "POST" && path === "/notes") {
      const userId = await getUserId(req);
      if (!userId) return json({ error: "Non authentifié" }, 401);
      const body = await req.json().catch(() => ({}));
      const title = String(body.title || "Sans titre").slice(0, 512);
      const content = String(body.content || "");
      const folderId = body.folder_id != null ? Number(body.folder_id) : null;
      const sql = getDb();
      await ensureSchema(sql);
      const rows = await sql`
        INSERT INTO notes (owner_id, folder_id, title, content)
        VALUES (${userId}, ${folderId}, ${title}, ${content})
        RETURNING id, folder_id, title, content, created_at, updated_at
      `;
      return json({ note: rows[0] });
    }

    const noteMatch = path.match(/^\/notes\/(\d+)$/);
    if (noteMatch) {
      const id = Number(noteMatch[1]);
      const userId = await getUserId(req);
      if (!userId) return json({ error: "Non authentifié" }, 401);
      const sql = getDb();
      if (method === "PUT") {
        const body = await req.json();
        const title = String(body.title || "Sans titre").slice(0, 512);
        const content = String(body.content ?? "");
        const folderId =
          body.folder_id !== undefined
            ? body.folder_id == null
              ? null
              : Number(body.folder_id)
            : undefined;
        let rows;
        if (folderId !== undefined) {
          rows = await sql`
            UPDATE notes SET title = ${title}, content = ${content}, folder_id = ${folderId}, updated_at = NOW()
            WHERE id = ${id} AND owner_id = ${userId}
            RETURNING id, folder_id, title, content, created_at, updated_at
          `;
        } else {
          rows = await sql`
            UPDATE notes SET title = ${title}, content = ${content}, updated_at = NOW()
            WHERE id = ${id} AND owner_id = ${userId}
            RETURNING id, folder_id, title, content, created_at, updated_at
          `;
        }
        if (!rows[0]) return json({ error: "Note introuvable" }, 404);
        return json({ note: rows[0] });
      }
      if (method === "DELETE") {
        await sql`DELETE FROM notes WHERE id = ${id} AND owner_id = ${userId}`;
        return json({ ok: true });
      }
    }

    return json({ error: "Not Found", path, method }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: e?.message || String(e) }, 500);
  }
}

export async function GET(request) {
  return handle(request);
}
export async function POST(request) {
  return handle(request);
}
export async function PUT(request) {
  return handle(request);
}
export async function DELETE(request) {
  return handle(request);
}
export async function OPTIONS(request) {
  return handle(request);
}

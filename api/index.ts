import { Hono } from "hono";
import { handle } from "hono/vercel";
import { cors } from "hono/cors";

export const config = {
  runtime: "nodejs",
  maxDuration: 30,
};

const app = new Hono().basePath("/api");

app.use("*", cors({ origin: "*", credentials: true }));

app.get("/health", (c) => c.json({ ok: true, ts: Date.now() }));

app.get("/trpc/ping", (c) => c.json({ result: { data: { ok: true, ts: Date.now() } } }));

// Placeholder auth endpoints until full tRPC is wired
app.post("/trpc/auth.me", (c) => c.json({ error: { message: "Not authenticated" } }, 401));

app.all("*", (c) => c.json({ error: "Not Found" }, 404));

export default handle(app);

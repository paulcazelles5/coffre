import type { Context } from "hono";
export async function handleClientLog(c: Context) {
  return c.body(null, 204);
}

import { handle } from "hono/vercel";
import app from "./boot";

export const config = {
  runtime: "nodejs",
  maxDuration: 30,
};

export default handle(app);

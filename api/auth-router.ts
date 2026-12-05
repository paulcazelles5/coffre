import { z } from "zod";
import { TRPCError } from "@trpc/server";
import * as cookie from "cookie";
import bcrypt from "bcryptjs";
import { Session } from "@contracts/constants";
import { getSessionCookieOptions } from "./lib/cookies";
import { createRouter, publicQuery, authedQuery } from "./middleware";
import { signSessionToken } from "./lib/session";
import {
  findUserByEmail,
  createUser,
  touchLastSignIn,
} from "./queries/users";
import { env } from "./lib/env";
import { getDb } from "./queries/connection";
import { users } from "@db/schema";
import { count } from "drizzle-orm";

const credentialsSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(255).optional(),
});

function setSessionCookie(
  resHeaders: Headers,
  reqHeaders: Headers,
  token: string,
) {
  const opts = getSessionCookieOptions(reqHeaders);
  resHeaders.append(
    "set-cookie",
    cookie.serialize(Session.cookieName, token, {
      httpOnly: opts.httpOnly,
      path: opts.path,
      sameSite: (opts.sameSite?.toLowerCase() as "lax" | "none") || "lax",
      secure: opts.secure,
      maxAge: Math.floor(Session.maxAgeMs / 1000),
    }),
  );
}

export const authRouter = createRouter({
  me: authedQuery.query((opts) => {
    const { passwordHash: _, ...safe } = opts.ctx.user;
    return safe;
  }),

  register: publicQuery
    .input(credentialsSchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await findUserByEmail(input.email);
      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Un compte existe déjà avec cet email",
        });
      }

      const [{ value: userCount }] = await getDb()
        .select({ value: count() })
        .from(users);
      const isFirst = Number(userCount ?? 0) === 0;
      const isOwner =
        env.ownerEmail &&
        input.email.toLowerCase() === env.ownerEmail.toLowerCase();

      const passwordHash = await bcrypt.hash(input.password, 12);
      const user = await createUser({
        email: input.email,
        passwordHash,
        name: input.name,
        role: isFirst || isOwner ? "admin" : "user",
      });

      const token = await signSessionToken({
        userId: user.id,
        email: user.email,
      });
      setSessionCookie(ctx.resHeaders, ctx.req.headers, token);
      await touchLastSignIn(user.id);

      const { passwordHash: _, ...safe } = user;
      return safe;
    }),

  login: publicQuery
    .input(
      z.object({
        email: z.string().email(),
        password: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const user = await findUserByEmail(input.email);
      if (!user) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Email ou mot de passe incorrect",
        });
      }
      const ok = await bcrypt.compare(input.password, user.passwordHash);
      if (!ok) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Email ou mot de passe incorrect",
        });
      }

      const token = await signSessionToken({
        userId: user.id,
        email: user.email,
      });
      setSessionCookie(ctx.resHeaders, ctx.req.headers, token);
      await touchLastSignIn(user.id);

      const { passwordHash: _, ...safe } = user;
      return safe;
    }),

  logout: authedQuery.mutation(async ({ ctx }) => {
    const opts = getSessionCookieOptions(ctx.req.headers);
    ctx.resHeaders.append(
      "set-cookie",
      cookie.serialize(Session.cookieName, "", {
        httpOnly: opts.httpOnly,
        path: opts.path,
        sameSite: (opts.sameSite?.toLowerCase() as "lax" | "none") || "lax",
        secure: opts.secure,
        maxAge: 0,
      }),
    );
    return { success: true };
  }),
});

export const Session = {
  cookieName: "coffre_sid",
  maxAgeMs: 30 * 24 * 60 * 60 * 1000, // 30 days
} as const;

export const ErrorMessages = {
  unauthenticated: "Authentification requise",
  insufficientRole: "Permissions insuffisantes",
} as const;

export const Paths = {
  login: "/login",
} as const;

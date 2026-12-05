import { createRequire } from "module";
const require = createRequire(import.meta.url);

if (!process.env.VERCEL) {
  try {
    require("dotenv").config();
  } catch {
    // ignore
  }
}

function read(name: string): string {
  return process.env[name] ?? "";
}

function required(name: string): string {
  return process.env[name] ?? "";
}

export const env = {
  appSecret: required("APP_SECRET") || "dev-secret-change-me",
  isProduction: process.env.NODE_ENV === "production",
  databaseUrl: required("DATABASE_URL"),

  s3Endpoint: read("S3_ENDPOINT"),
  s3Region: read("S3_REGION") || "auto",
  s3AccessKey: read("S3_ACCESS_KEY_ID"),
  s3SecretKey: read("S3_SECRET_ACCESS_KEY"),
  s3Bucket: read("S3_BUCKET"),
  s3PublicUrl: read("S3_PUBLIC_URL"),

  ownerEmail: read("OWNER_EMAIL"),
};

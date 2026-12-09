import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHmac } from "node:crypto";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";

const scrypt = promisify(scryptCallback);
export const AUTH_FILE = "auth.json";
export const SESSION_FILE = "session.secret";
export const LOCKOUT_FILE = "auth-lockout.json";
export const PASSCODE_SKIP_FILE = "passcode-skip.json";
export const SESSION_COOKIE = "nd_session";
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000;
export const PASSCODE_SKIP_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_SCRYPT = Object.freeze({ N: 16384, r: 8, p: 1, keylen: 64 });
const MAX_LOCK_SECONDS = 15 * 60;

export function userDirectory() {
  if (process.env.NDR_USER_DATA_DIR) return process.env.NDR_USER_DATA_DIR;
  const local = process.env.LOCALAPPDATA || join(homedir(), ".local", "share");
  return process.platform === "win32"
    ? join(local, "NiveshDristi", "user")
    : join(local, "niveshdristi", "user");
}

export async function atomicWrite(path, contents) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try { await handle.writeFile(contents); } finally { await handle.close(); }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

async function readJson(path) {
  try {
    const value = JSON.parse(await readFile(path, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

export async function readAuth(directory = userDirectory()) {
  return readJson(join(directory, AUTH_FILE));
}

export async function readSessionSecret(directory = userDirectory()) {
  try {
    const secret = await readFile(join(directory, SESSION_FILE));
    return secret.length === 32 ? secret : null;
  } catch { return null; }
}

export async function isPasscodeSet(directory = userDirectory()) {
  try { return (await readFile(join(directory, AUTH_FILE))).length > 0; }
  catch { return false; }
}

export async function isPasscodeSetupSkipped(directory = userDirectory(), now = Date.now()) {
  const state = await readJson(join(directory, PASSCODE_SKIP_FILE));
  return Number.isFinite(state?.expires_at) && state.expires_at > now;
}

export async function skipPasscodeSetup(directory = userDirectory(), now = Date.now()) {
  await atomicWrite(join(directory, PASSCODE_SKIP_FILE), `${JSON.stringify({
    expires_at: now + PASSCODE_SKIP_MS,
  })}\n`);
}

export async function clearPasscodeSetupSkip(directory = userDirectory()) {
  await rm(join(directory, PASSCODE_SKIP_FILE), { force: true });
}

export function shouldRedirectToPasscodeSetup(pathname, { configured = false, skipped = false } = {}) {
  if (configured || skipped || pathname === "/login" || pathname === "/set-passcode" ||
      pathname === "/api" || pathname.startsWith("/api/") ||
      pathname === "/auth" || pathname.startsWith("/auth/") ||
      pathname === "/design-preview" || pathname.startsWith("/design-preview/") ||
      pathname.startsWith("/_next/") || pathname === "/favicon.ico" ||
      pathname === "/robots.txt" || pathname === "/sitemap.xml" ||
      /\.[a-z0-9]{1,8}$/i.test(pathname)) return false;
  return true;
}

async function storePasscode(passcode, createdAt = new Date().toISOString()) {
  const salt = randomBytes(16);
  const derived = await scrypt(passcode, salt, DEFAULT_SCRYPT.keylen, {
    N: DEFAULT_SCRYPT.N, r: DEFAULT_SCRYPT.r, p: DEFAULT_SCRYPT.p, maxmem: 64 * 1024 * 1024,
  });
  return {
    hash: derived.toString("base64"),
    salt: salt.toString("base64"),
    parameters: { ...DEFAULT_SCRYPT },
    created_at: createdAt,
  };
}

export async function setPasscode(passcode, directory = userDirectory()) {
  if (typeof passcode !== "string" || passcode.length < 8 || passcode.length > 1024) {
    throw new Error("passcode must contain at least 8 characters");
  }
  const authPath = join(directory, AUTH_FILE);
  const lockPath = join(directory, ".auth-setup.lock");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  let lock;
  try { lock = await open(lockPath, "wx", 0o600); }
  catch { throw new Error("passcode is already set"); }
  try {
    if (await isPasscodeSet(directory)) throw new Error("passcode is already set");
    await atomicWrite(join(directory, SESSION_FILE), randomBytes(32));
    await atomicWrite(authPath, `${JSON.stringify(await storePasscode(passcode), null, 2)}\n`);
    await rm(join(directory, LOCKOUT_FILE), { force: true });
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

function validParameters(parameters) {
  if (!parameters || !Number.isInteger(parameters.N) || parameters.N < 2 ||
      (parameters.N & (parameters.N - 1)) !== 0) return false;
  return Number.isInteger(parameters.r) && parameters.r > 0 &&
    Number.isInteger(parameters.p) && parameters.p > 0 &&
    Number.isInteger(parameters.keylen) && parameters.keylen >= 32 && parameters.keylen <= 128;
}

export async function verifyPasscode(passcode, directory = userDirectory()) {
  const authPath = join(directory, AUTH_FILE);
  const stored = await readAuth(directory);
  if (typeof passcode !== "string" || passcode.length > 1024 || !stored || typeof stored.hash !== "string" ||
      typeof stored.salt !== "string" || !validParameters(stored.parameters)) return false;
  let expected;
  let salt;
  try {
    expected = Buffer.from(stored.hash, "base64");
    salt = Buffer.from(stored.salt, "base64");
  } catch { return false; }
  if (expected.length !== stored.parameters.keylen || salt.length < 16 || salt.length > 64) return false;
  let actual;
  try {
    actual = await scrypt(passcode, salt, expected.length, {
      N: stored.parameters.N, r: stored.parameters.r, p: stored.parameters.p,
      maxmem: 64 * 1024 * 1024,
    });
  } catch { return false; }
  if (!timingSafeEqual(expected, actual)) return false;
  const p = stored.parameters;
  if (p.N < DEFAULT_SCRYPT.N || p.r < DEFAULT_SCRYPT.r || p.p < DEFAULT_SCRYPT.p ||
      p.keylen < DEFAULT_SCRYPT.keylen) {
    await atomicWrite(authPath, `${JSON.stringify(
      await storePasscode(passcode, stored.created_at), null, 2,
    )}\n`);
  }
  return true;
}

export async function lockoutStatus(directory = userDirectory(), now = Date.now()) {
  const state = await readJson(join(directory, LOCKOUT_FILE));
  const until = Number.isFinite(state?.locked_until) ? state.locked_until : 0;
  return {
    failures: Number.isInteger(state?.failures) ? Math.max(0, state.failures) : 0,
    locked_until: until,
    wait_seconds: Math.max(0, Math.ceil((until - now) / 1000)),
  };
}

export async function recordFailure(directory = userDirectory(), now = Date.now()) {
  const current = await lockoutStatus(directory, now);
  const failures = current.failures + 1;
  const seconds = failures < 5 ? 0 : Math.min(MAX_LOCK_SECONDS, 2 ** Math.min(failures - 5, 10));
  const lockedUntil = Math.max(current.locked_until, now + seconds * 1000);
  await atomicWrite(join(directory, LOCKOUT_FILE), `${JSON.stringify({
    failures, locked_until: lockedUntil,
  })}\n`);
  return { failures, locked_until: lockedUntil, wait_seconds: Math.ceil((lockedUntil - now) / 1000) };
}

export async function clearFailures(directory = userDirectory()) {
  await rm(join(directory, LOCKOUT_FILE), { force: true });
}

function signature(encoded, secret) {
  return createHmac("sha256", secret).update(encoded).digest("base64url");
}

function validPayload(payload, now) {
  return payload && Number.isFinite(payload.iat) && Number.isFinite(payload.last) &&
    Number.isFinite(payload.exp) && typeof payload.sid === "string" &&
    payload.iat <= now + 60_000 && payload.last <= now + 60_000 &&
    now - payload.last <= IDLE_TIMEOUT_MS && now < payload.exp &&
    payload.exp - payload.iat <= ABSOLUTE_LIFETIME_MS && payload.last >= payload.iat;
}

export function verifySessionCookie(cookie, secret, now = Date.now()) {
  if (typeof cookie !== "string" || cookie.length > 2048 || !Buffer.isBuffer(secret) || secret.length !== 32) return null;
  const parts = cookie.split(".");
  if (parts.length !== 2) return null;
  const expected = Buffer.from(signature(parts[0], secret), "base64url");
  const provided = Buffer.from(parts[1], "base64url");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    return validPayload(payload, now) ? payload : null;
  } catch { return null; }
}

export function signSessionCookie(secret, now = Date.now()) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error("invalid session secret");
  const payload = {
    iat: now, last: now, exp: now + ABSOLUTE_LIFETIME_MS,
    sid: randomBytes(16).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${signature(encoded, secret)}`;
}

export function refreshSessionCookie(cookie, secret, now = Date.now()) {
  const payload = verifySessionCookie(cookie, secret, now);
  if (!payload) return null;
  const next = { ...payload, last: now };
  const encoded = Buffer.from(JSON.stringify(next)).toString("base64url");
  return `${encoded}.${signature(encoded, secret)}`;
}

export function serializeSessionCookie(value, secure = false, maxAgeSeconds = IDLE_TIMEOUT_MS / 1000) {
  const parts = [`${SESSION_COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Strict"];
  if (secure) parts.push("Secure");
  parts.push(`Max-Age=${Math.max(1, Math.floor(maxAgeSeconds))}`);
  return parts.join("; ");
}

export function clearSessionCookie(secure = false) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function cookieValue(header, name = SESSION_COOKIE) {
  for (const part of String(header || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

export function safeReturnPath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") ||
      value.startsWith("/\\") || value.includes("\\") || /[\u0000-\u001f]/.test(value) ||
      /%(?:2f|5c)/i.test(value)) return "/";
  try {
    const parsed = new URL(value, "http://local.invalid");
    return parsed.origin === "http://local.invalid" ? `${parsed.pathname}${parsed.search}${parsed.hash}` : "/";
  } catch { return "/"; }
}

export async function resetAuth(directory = userDirectory()) {
  await Promise.all([
    rm(join(directory, AUTH_FILE), { force: true }),
    rm(join(directory, SESSION_FILE), { force: true }),
    rm(join(directory, LOCKOUT_FILE), { force: true }),
    rm(join(directory, PASSCODE_SKIP_FILE), { force: true }),
  ]);
}

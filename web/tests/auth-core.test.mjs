import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, mkdir, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scryptSync, randomBytes } from "node:crypto";
import {
  AUTH_FILE, DEFAULT_SCRYPT, IDLE_TIMEOUT_MS, LOCKOUT_FILE,
  clearFailures, lockoutStatus, recordFailure, safeReturnPath,
  serializeSessionCookie, setPasscode, signSessionCookie, verifyPasscode,
  verifySessionCookie,
} from "../src/lib/auth-core.mjs";

async function withDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), "ndr-auth-test-"));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}

test("passcode hash verifies correct and rejects wrong values", async () => {
  await withDirectory(async (directory) => {
    await setPasscode("sample-passcode", directory);
    assert.equal(await verifyPasscode("sample-passcode", directory), true);
    assert.equal(await verifyPasscode("not-the-passcode", directory), false);
    assert.equal(await verifyPasscode("x".repeat(1025), directory), false);
    const auth = JSON.parse(await readFile(join(directory, AUTH_FILE), "utf8"));
    assert.equal(auth.hash.includes("sample-passcode"), false);
    assert.equal((await stat(join(directory, "session.secret"))).size, 32);
  });
});

test("setting a passcode twice is refused", async () => {
  await withDirectory(async (directory) => {
    await setPasscode("sample-passcode", directory);
    await assert.rejects(setPasscode("another-passcode", directory), /already set/);
  });
});

test("a successful legacy verification upgrades scrypt parameters", async () => {
  await withDirectory(async (directory) => {
    await mkdir(directory, { recursive: true });
    const salt = randomBytes(16);
    const old = { N: 4096, r: 8, p: 1, keylen: 64 };
    const hash = scryptSync("sample-passcode", salt, old.keylen, {
      N: old.N, r: old.r, p: old.p, maxmem: 64 * 1024 * 1024,
    });
    await writeFile(
      join(directory, AUTH_FILE), JSON.stringify({
        hash: hash.toString("base64"), salt: salt.toString("base64"),
        parameters: old, created_at: "2026-12-01T00:00:00.000Z",
      }),
    );
    assert.equal(await verifyPasscode("sample-passcode", directory), true);
    const upgraded = JSON.parse(await readFile(join(directory, AUTH_FILE), "utf8"));
    assert.deepEqual(upgraded.parameters, DEFAULT_SCRYPT);
    assert.equal(upgraded.created_at, "2026-12-01T00:00:00.000Z");
  });
});

test("lockout backoff persists and clears", async () => {
  await withDirectory(async (directory) => {
    const now = 1_800_000_000_000;
    for (let i = 0; i < 4; i += 1) await recordFailure(directory, now);
    assert.equal((await lockoutStatus(directory, now)).wait_seconds, 0);
    const locked = await recordFailure(directory, now);
    assert.equal(locked.wait_seconds, 1);
    assert.equal((await lockoutStatus(directory, now)).wait_seconds, 1);
    assert.equal((await readFile(join(directory, LOCKOUT_FILE), "utf8")).includes("locked_until"), true);
    assert.equal((await recordFailure(directory, now)).wait_seconds, 2);
    await clearFailures(directory);
    assert.equal((await lockoutStatus(directory, now)).wait_seconds, 0);
  });
});

test("signed session validates, expires, and rejects tampering", () => {
  const now = 1_800_000_000_000;
  const secret = randomBytes(32);
  const cookie = signSessionCookie(secret, now);
  assert.ok(verifySessionCookie(cookie, secret, now));
  assert.equal(verifySessionCookie(cookie, secret, now + IDLE_TIMEOUT_MS + 1), null);
  const [payload, signature] = cookie.split(".");
  const tampered = `${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  assert.equal(verifySessionCookie(tampered, secret, now), null);
  assert.match(serializeSessionCookie(cookie, true), /HttpOnly; SameSite=Strict; Secure/);
  assert.doesNotMatch(serializeSessionCookie(cookie, false), /; Secure/);
});

test("return paths cannot escape the local app origin", () => {
  assert.equal(safeReturnPath("/goals?tab=1"), "/goals?tab=1");
  for (const value of ["https://attacker.invalid", "//attacker.invalid", "/\\attacker", "/%2f%2fattacker"]) {
    assert.equal(safeReturnPath(value), "/");
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PASSCODE_SKIP_FILE, PASSCODE_SKIP_MS, isPasscodeSetupSkipped,
  safeReturnPath, shouldRedirectToPasscodeSetup, skipPasscodeSetup,
} from "../src/lib/auth-core.mjs";

test("first run sends private pages to passcode setup and exempts public routes", () => {
  assert.equal(shouldRedirectToPasscodeSetup("/"), true);
  assert.equal(shouldRedirectToPasscodeSetup("/stock/RELIANCE"), true);
  for (const path of ["/login", "/set-passcode", "/auth/status", "/api/health",
    "/design-preview", "/_next/static/app.js", "/favicon.ico"]) {
    assert.equal(shouldRedirectToPasscodeSetup(path), false, path);
  }
});

test("skip preference allows pages for seven days and expires", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ndr-passcode-skip-"));
  try {
    const now = 1_800_000_000_000;
    await skipPasscodeSetup(directory, now);
    assert.equal(await isPasscodeSetupSkipped(directory, now), true);
    assert.equal(await isPasscodeSetupSkipped(directory, now + PASSCODE_SKIP_MS), false);
    const saved = JSON.parse(await readFile(join(directory, PASSCODE_SKIP_FILE), "utf8"));
    assert.equal(saved.expires_at, now + PASSCODE_SKIP_MS);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("skip and configured states prevent the first-run redirect", () => {
  assert.equal(shouldRedirectToPasscodeSetup("/", { skipped: true }), false);
  assert.equal(shouldRedirectToPasscodeSetup("/", { configured: true }), false);
});

test("setup return paths stay on this app", () => {
  assert.equal(safeReturnPath("/stock/RELIANCE?tab=history"), "/stock/RELIANCE?tab=history");
  assert.equal(safeReturnPath("//other.example/"), "/");
  assert.equal(safeReturnPath("https://other.example/"), "/");
});

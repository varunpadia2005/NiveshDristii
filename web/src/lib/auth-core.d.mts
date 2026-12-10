export const AUTH_FILE: string;
export const SESSION_FILE: string;
export const LOCKOUT_FILE: string;
export const PASSCODE_SKIP_FILE: string;
export const SESSION_COOKIE: string;
export const IDLE_TIMEOUT_MS: number;
export const ABSOLUTE_LIFETIME_MS: number;
export const PASSCODE_SKIP_MS: number;
export function userDirectory(): string;
export function isPasscodeSet(directory?: string): Promise<boolean>;
export function isPasscodeSetupSkipped(directory?: string, now?: number): Promise<boolean>;
export function skipPasscodeSetup(directory?: string, now?: number): Promise<void>;
export function clearPasscodeSetupSkip(directory?: string): Promise<void>;
export function shouldRedirectToPasscodeSetup(
  pathname: string, options?: { configured?: boolean; skipped?: boolean },
): boolean;
export function readAuth(directory?: string): Promise<Record<string, unknown> | null>;
export function readSessionSecret(directory?: string): Promise<Buffer | null>;
export function setPasscode(passcode: string, directory?: string): Promise<void>;
export function verifyPasscode(passcode: string, directory?: string): Promise<boolean>;
export function lockoutStatus(directory?: string, now?: number): Promise<{
  failures: number; locked_until: number; wait_seconds: number;
}>;
export function recordFailure(directory?: string, now?: number): Promise<{
  failures: number; locked_until: number; wait_seconds: number;
}>;
export function clearFailures(directory?: string): Promise<void>;
export function verifySessionCookie(cookie: string | null, secret: Buffer | null, now?: number):
  { iat: number; last: number; exp: number; sid: string } | null;
export function signSessionCookie(secret: Buffer, now?: number): string;
export function refreshSessionCookie(cookie: string, secret: Buffer, now?: number): string | null;
export function serializeSessionCookie(value: string, secure?: boolean, maxAgeSeconds?: number): string;
export function clearSessionCookie(secure?: boolean): string;
export function cookieValue(header: string | null, name?: string): string | null;
export function safeReturnPath(value: unknown): string;

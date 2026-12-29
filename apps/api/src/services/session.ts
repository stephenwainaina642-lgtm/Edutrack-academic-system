import { createHash } from "node:crypto";

/**
 * A short fingerprint of the current password hash, carried inside the sign-in token. When the password
 * changes or is reset, the fingerprint changes and every older token stops working, so a stolen
 * token does not outlive the password it was issued under.
 */
export function passwordVersion(passwordHash: string): string {
  return createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);
}

/** A token with no fingerprint, or the wrong one, is refused. */
export function tokenMatchesPassword(claim: unknown, passwordHash: string): boolean {
  return typeof claim === "string" && claim === passwordVersion(passwordHash);
}

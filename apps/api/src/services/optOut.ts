/** True when the phone number (already in +254 form) is on the school's stop list. */
export function phoneOptedOut(phone: string | null, stopped: ReadonlySet<string>): boolean {
  return phone !== null && stopped.has(phone);
}

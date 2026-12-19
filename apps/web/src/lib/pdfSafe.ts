import type { jsPDF } from "jspdf";

/**
 * Turns a finished document into a Blob without the fingerprints PDF libraries leave behind.
 *
 * jsPDF writes its own name and version into every file's /Producer entry, which tells anyone who
 * opens the file exactly which library, and which version, produced it. That is useful to an
 * attacker looking for known flaws and useful to nobody else, so it is blanked out. The text is
 * overwritten with spaces of the same length, which keeps every byte offset in the file valid.
 * Author and creator are left empty, and the title is only a plain description of the document.
 */
export function blankProducer(bytes: Uint8Array): number {
  const needle = [0x6a, 0x73, 0x50, 0x44, 0x46, 0x20]; // "jsPDF "
  let blanked = 0;
  for (let i = 0; i <= bytes.length - needle.length; i++) {
    let hit = true;
    for (let k = 0; k < needle.length; k++) {
      if (bytes[i + k] !== needle[k]) {
        hit = false;
        break;
      }
    }
    if (!hit) continue;
    // Only the version after the name: digits and dots.
    let end = i + needle.length;
    while (end < bytes.length && ((bytes[end] >= 0x30 && bytes[end] <= 0x39) || bytes[end] === 0x2e)) end++;
    if (end === i + needle.length) continue; // "jsPDF " with no version is not the producer line
    bytes.fill(0x20, i, end);
    blanked++;
  }
  return blanked;
}

export function pdfBlob(doc: jsPDF, title: string): Blob {
  doc.setProperties({ title, subject: "", author: "", keywords: "", creator: "" });
  const bytes = new Uint8Array(doc.output("arraybuffer"));
  blankProducer(bytes);
  return new Blob([bytes], { type: "application/pdf" });
}

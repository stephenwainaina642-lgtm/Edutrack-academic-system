export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadXlsx(filename: string, bytes: Uint8Array) {
  downloadBlob(filename, new Blob([new Uint8Array(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}

export function downloadCsv(filename: string, csv: string) {
  // The BOM makes Excel open UTF-8 names correctly.
  downloadBlob(filename, new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
}

export function safeFilename(s: string): string {
  return s.replace(/[^A-Za-z0-9 ._-]/g, "").replace(/\s+/g, " ").trim() || "file";
}

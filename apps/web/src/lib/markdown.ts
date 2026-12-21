/** A deliberately small subset of Markdown for the assistant's answers: paragraphs, lists and bold. Nothing is ever rendered as HTML. */
export type Inline = { text: string; bold: boolean };
export type Block = { type: "p"; inline: Inline[] } | { type: "ul" | "ol"; items: Inline[][] };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  text.split(/\*\*(.+?)\*\*/g).forEach((part, i) => {
    if (part) out.push({ text: part, bold: i % 2 === 1 });
  });
  return out.length ? out : [{ text, bold: false }];
}

export function parseMarkdown(src: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", inline: parseInline(para.join(" ")) });
    para = [];
  };
  for (const raw of src.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (!line) {
      flush();
    } else if (bullet || numbered) {
      flush();
      const type = bullet ? "ul" : "ol";
      const item = parseInline((bullet ?? numbered)![1]);
      const last = blocks[blocks.length - 1];
      if (last && last.type === type) last.items.push(item);
      else blocks.push({ type, items: [item] });
    } else {
      // Headings are shown as bold lines; the assistant is told not to use them, but models drift.
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      if (heading) {
        flush();
        blocks.push({ type: "p", inline: [{ text: heading[1].replace(/\*\*/g, ""), bold: true }] });
      } else {
        para.push(line);
      }
    }
  }
  flush();
  return blocks;
}

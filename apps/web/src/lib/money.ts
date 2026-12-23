/** Whole Kenya shillings, shown the way a receipt book shows them. */
export function kes(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}KES ${Math.abs(Math.round(n)).toLocaleString("en-KE")}`;
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function below1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
    if (n > 0) parts.push("and");
  }
  if (n >= 20) {
    parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  } else if (n > 0) {
    parts.push(ONES[n]);
  }
  return parts.join(" ");
}

/** "Twelve thousand five hundred shillings only", for the line a receipt needs. */
export function amountInWords(amount: number): string {
  const n = Math.abs(Math.round(amount));
  if (n === 0) return "Zero shillings only";
  const groups: [number, string][] = [
    [1_000_000, "million"],
    [1_000, "thousand"],
  ];
  let rest = n;
  const parts: string[] = [];
  for (const [size, name] of groups) {
    if (rest >= size) {
      parts.push(`${below1000(Math.floor(rest / size))} ${name}`);
      rest %= size;
    }
  }
  if (rest > 0) {
    // "and" joins the last group when it is under a hundred, as in "one thousand and fifty".
    parts.push(parts.length > 0 && rest < 100 ? `and ${below1000(rest)}` : below1000(rest));
  }
  const text = parts.join(" ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} shillings only`;
}

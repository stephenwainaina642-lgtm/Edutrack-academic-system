import { describe, expect, it } from "vitest";
import { amountInWords, kes } from "./money";

describe("money", () => {
  it("formats shillings", () => {
    expect(kes(0)).toBe("KES 0");
    expect(kes(12500)).toBe("KES 12,500");
    expect(kes(-300)).toBe("-KES 300");
  });

  it("writes amounts in words", () => {
    expect(amountInWords(0)).toBe("Zero shillings only");
    expect(amountInWords(1)).toBe("One shillings only");
    expect(amountInWords(15)).toBe("Fifteen shillings only");
    expect(amountInWords(21)).toBe("Twenty-one shillings only");
    expect(amountInWords(100)).toBe("One hundred shillings only");
    expect(amountInWords(115)).toBe("One hundred and fifteen shillings only");
    expect(amountInWords(1050)).toBe("One thousand and fifty shillings only");
    expect(amountInWords(12500)).toBe("Twelve thousand five hundred shillings only");
    expect(amountInWords(35000)).toBe("Thirty-five thousand shillings only");
    expect(amountInWords(125750)).toBe("One hundred and twenty-five thousand seven hundred and fifty shillings only");
    expect(amountInWords(2_000_000)).toBe("Two million shillings only");
    expect(amountInWords(1_000_001)).toBe("One million and one shillings only");
  });
});

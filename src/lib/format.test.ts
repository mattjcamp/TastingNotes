import { describe, expect, it } from "vitest";
import { formatValue, parseNumber, safeUrl } from "./format";

describe("parseNumber", () => {
  it.each([
    ["12.50", 12.5],
    ["12,50", 12.5],
    ["$1,250.75", 1250.75],
    ["2019", 2019],
    [".5", 0.5],
    ["", null],
    ["abc", undefined],
    ["1.2.3", undefined],
  ])("%s", (input, expected) => expect(parseNumber(input)).toBe(expected));
});

describe("safeUrl", () => {
  it.each([
    ["example.com/wine", "https://example.com/wine"],
    ["http://example.com", "http://example.com/"],
    ["javascript:alert(1)", null],
    ["", null],
  ])("%s", (input, expected) => expect(safeUrl(input)).toBe(expected));
});

describe("formatValue", () => {
  it("formats by type", () => {
    expect(formatValue("stars", null, 4)).toBe("★★★★☆");
    expect(formatValue("points100", null, 91)).toBe("91 out of 100");
    expect(formatValue("currency", null, 12.5)).toBe("$12.50");
    expect(formatValue("number", null, 2019)).toBe("2019");
    expect(formatValue("text", null, null)).toBeNull();
  });
});

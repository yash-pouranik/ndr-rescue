import { describe, expect, it } from "vitest";
import { hashPhone, maskPhone, maskText, redact } from "../src/safety/mask.ts";

describe("masking", () => {
  it("keeps only the last four digits of a phone", () => {
    expect(maskPhone("9876500000")).toBe("••••••0000");
  });
  it("masks phones and pincodes in free text", () => {
    expect(maskText("call 9876500000 pin 400021")).toBe("call ••••••0000 pin [pin]");
  });
  it("drops customer fields from log fields", () => {
    expect(redact({ id: "c1", phone: "9876500000", line1: "Flat 2", text: "hi", awb: "DLV1" })).toEqual({
      id: "c1", phone: "[redacted]", line1: "[redacted]", text: "[redacted]", awb: "DLV1",
    });
  });
  it("hashes phones the same way every time, without the number", () => {
    expect(hashPhone("98765 00000")).toBe(hashPhone("9876500000"));
    expect(hashPhone("9876500000")).not.toContain("9876500000");
  });
});

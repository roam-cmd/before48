import { describe, expect, it } from "vitest";

import { evaluatePasswordStrength } from "../passwordUtils";

describe("evaluatePasswordStrength", () => {
  it("accepts a strong password meeting all criteria", () => {
    const result = evaluatePasswordStrength("Before48!");
    expect(result.isValid).toBe(true);
    expect(result.minLength).toBe(true);
    expect(result.hasUpper).toBe(true);
    expect(result.hasLower).toBe(true);
    expect(result.hasDigit).toBe(true);
    expect(result.hasSpecial).toBe(true);
    expect(result.missingRequirements).toEqual([]);
  });

  it("rejects passwords missing length, uppercase, lowercase, digit, or special character", () => {
    expect(evaluatePasswordStrength("Aa1!").isValid).toBe(false);
    expect(evaluatePasswordStrength("before48!").hasUpper).toBe(false);
    expect(evaluatePasswordStrength("BEFORE48!").hasLower).toBe(false);
    expect(evaluatePasswordStrength("BeforeForty!").hasDigit).toBe(false);
    expect(evaluatePasswordStrength("Before4899").hasSpecial).toBe(false);
    expect(evaluatePasswordStrength("Before48 99").hasSpecial).toBe(false);
  });
});

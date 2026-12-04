export interface PasswordStrengthResult {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  hasSpecial: boolean;
  isValid: boolean;
  missingRequirements: string[];
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  const missingRequirements: string[] = [];
  if (!minLength) missingRequirements.push("at least 8 characters");
  if (!hasUpper) missingRequirements.push("an uppercase letter");
  if (!hasLower) missingRequirements.push("a lowercase letter");
  if (!hasDigit) missingRequirements.push("a number");
  if (!hasSpecial) missingRequirements.push("a special character");

  return {
    minLength,
    hasUpper,
    hasLower,
    hasDigit,
    hasSpecial,
    isValid: missingRequirements.length === 0,
    missingRequirements,
  };
}

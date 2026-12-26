export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_.-]*$/;
export const USERNAME_RULES = "3–30 letters, numbers, dots, dashes or underscores";

/** Trims whitespace, lowercases and drops any leading "@" people type. */
export function normalizeUsernameInput(value: string): string {
  return value.trim().replace(/^@+/, "").toLowerCase();
}

export function isValidUsername(value: string): boolean {
  return (
    value.length >= USERNAME_MIN_LENGTH &&
    value.length <= USERNAME_MAX_LENGTH &&
    USERNAME_PATTERN.test(value)
  );
}

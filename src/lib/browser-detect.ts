export type BrowserKey = "chrome" | "edge" | "firefox";

/** Picks the install guide tab for the visitor's desktop browser, or null if unknown. */
export function detectBrowser(userAgent: string): BrowserKey | null {
  if (/Edg\//i.test(userAgent)) return "edge";
  if (/Firefox\//i.test(userAgent)) return "firefox";
  if (/Chrome\//i.test(userAgent)) return "chrome";
  return null;
}

/** True for phones and tablets, where the desktop browser extension cannot be installed. */
export function isMobileUserAgent(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|IEMobile|Opera Mini|Mobile/i.test(userAgent);
}

// Browser-only helpers for the status bar. Client hints first, then a coarse user agent fallback.
type Brand = { brand: string; version: string };
type UAData = { brands?: Brand[]; platform?: string };

export type ClientInfo = {
  browser: string;
  platform: string;
  language: string;
  timezone: string;
  viewport: string;
};

const NONE = "Unavailable";

function browserName(hints: UAData | undefined, ua: string): string {
  // Chromium adds a decoy brand such as "Not;A=Brand"; skip it.
  const brands = (hints?.brands ?? []).filter((b) => !/not.*brand/i.test(b.brand));
  const brand = brands.find((b) => b.brand !== "Chromium") ?? brands[0];
  if (brand) return `${brand.brand} ${brand.version}`;
  const match = ua.match(/(Edg|OPR|Firefox|Chrome)\/(\d+)/) ?? ua.match(/Version\/(\d+).*(Safari)/);
  if (!match) return NONE;
  if (match[2] === "Safari") return `Safari ${match[1]}`;
  const names: Record<string, string> = { Edg: "Microsoft Edge", OPR: "Opera" };
  return `${names[match[1]] ?? match[1]} ${match[2]}`;
}

export function readClientInfo(): ClientInfo {
  const hints = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
  return {
    browser: browserName(hints, navigator.userAgent),
    platform: hints?.platform || NONE,
    language: navigator.language || NONE,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || NONE,
    viewport: `${window.innerWidth} × ${window.innerHeight}`,
  };
}

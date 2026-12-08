export interface MarketFormatProfile {
  currency_code: string;
  timezone: string;
  digit_grouping: string;
}

function locale(profile?: MarketFormatProfile | null): string {
  return profile?.digit_grouping === "indian" ? "en-IN" : "en-US";
}

export function formatNumber(
  value: number | null | undefined,
  profile?: MarketFormatProfile | null,
  maximumFractionDigits = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "n/a";
  return new Intl.NumberFormat(locale(profile), { maximumFractionDigits }).format(value);
}

export function formatMoney(
  value: number | null | undefined,
  profile?: MarketFormatProfile | null,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "n/a";
  if (!profile?.currency_code) return formatNumber(value, profile, 2);
  return new Intl.NumberFormat(locale(profile), {
    style: "currency", currency: profile.currency_code, maximumFractionDigits: 2,
  }).format(value);
}

export function formatCompactMoney(
  value: number | null | undefined,
  profile?: MarketFormatProfile | null,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "n/a";
  if (!profile?.currency_code) return formatNumber(value, profile, 1);
  return new Intl.NumberFormat(locale(profile), {
    style: "currency", currency: profile.currency_code, notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatSignedPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "n/a";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export function formatMarketDate(
  value: string | null | undefined,
  profile?: MarketFormatProfile | null,
): string {
  if (!value) return "n/a";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "n/a";
  return new Intl.DateTimeFormat(locale(profile), {
    dateStyle: "medium", timeStyle: "short", timeZone: profile?.timezone || "UTC",
  }).format(date);
}

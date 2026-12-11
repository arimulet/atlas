import type { MoneyTotal } from "@atlas/web/app/types";
import { getSokkerSeason, normalizeSeasonWeek } from "@atlas/domain";

export type DiagnosticParameterValue = string | number | boolean | null;

export function formatMoney(
  total: MoneyTotal | null,
  countryDetails?: { currencyName: string; currencyRate: number } | null
): string {
  if (total === null) {
    return "\u2014";
  }

  let value: string;

  if (countryDetails) {
    const convertedAmount = Math.round(total.amount / countryDetails.currencyRate);
    value = `${countryDetails.currencyName} ${convertedAmount.toLocaleString("en-US")}`;
  } else {
    value = `${total.currency ?? "mixed"} ${total.amount.toLocaleString("en-US")}`;
  }

  return total.isComplete ? value : `${value} (incomplete)`;
}

export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? "\u2014" : value.toLocaleString("en-US");
}

export function formatPercentage(value: number | null | undefined): string {
  return value === null || value === undefined
    ? "\u2014"
    : `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

export function formatTalent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function formatAge(value: number | null | undefined): string {
  return value === null || value === undefined
    ? "—"
    : `~${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
}

export interface FormatWeeksOptions {
  unit?: "short" | "long";
  fallback?: string;
}

export function formatWeeks(
  value: number | null | undefined,
  options?: FormatWeeksOptions
): string {
  const fallback = options?.fallback ?? "—";
  if (value === null || value === undefined) {
    return fallback;
  }

  if (options?.unit === "long") {
    if (value < 1) {
      return "less than 1 week";
    }
    const rounded = Math.round(value * 10) / 10;
    return `~${rounded} ${rounded === 1 ? "week" : "weeks"}`;
  }

  if (value > 0 && value < 1) {
    return "<1w";
  }

  return `~${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}w`;
}

export const formatEta = formatWeeks;

const SOKKER_SEASON_WEEKS = 13;

export function formatSeasonDuration(
  value: number | null | undefined,
  fallback = "Unknown"
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return fallback;
  }

  if (value < 1) {
    return "less than 1 week";
  }

  const totalWeeks = Math.round(value);
  const seasons = Math.floor(totalWeeks / SOKKER_SEASON_WEEKS);
  const weeks = totalWeeks % SOKKER_SEASON_WEEKS;

  const parts: string[] = [];
  if (seasons > 0) {
    parts.push(`${seasons} ${seasons === 1 ? "season" : "seasons"}`);
  }
  if (weeks > 0) {
    parts.push(`${weeks} ${weeks === 1 ? "week" : "weeks"}`);
  }

  return `~${parts.join(" ")}`;
}

export function formatSignedWeeks(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "—";
  }

  return `${value >= 0 ? "+" : ""}${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}w`;
}

export function capitalize(value: string | null | undefined): string {
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatGameWeek(value: number | null | undefined, fallback = "Unknown"): string {
  return value === null || value === undefined ? fallback : `~GW ${value}`;
}

export function formatSokkerSeasonWeek(value: number | null | undefined): string {
  if (value === null || value === undefined) return "Unknown";
  try {
    return `~Season ${getSokkerSeason(value)} · Week ${normalizeSeasonWeek(value)}`;
  } catch {
    return "Unknown";
  }
}

export function formatRank(value: number | null | undefined, fallback = "Unknown"): string {
  return value === null || value === undefined ? fallback : `#${value}`;
}

export function formatDate(
  value: Date | string | null | undefined,
  options?: Intl.DateTimeFormatOptions,
  fallback = "—"
): string {
  if (value === null || value === undefined) {
    return fallback;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return fallback;
  }

  return date.toLocaleDateString("en-US", options);
}

export function formatDateTime(
  value: Date | string | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  if (value === null || value === undefined) {
    return "\u2014";
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "\u2014";
  }

  return date.toLocaleString("en-US", options ?? {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatBooleanCheck(value: boolean | null | undefined): string {
  return value ? "\u2713" : "\u2014";
}

export const formatAdvanced = formatBooleanCheck;

export function formatDiagnosticNumber(
  value: DiagnosticParameterValue | undefined
): string {
  if (typeof value === "number") {
    return value.toLocaleString("en-US");
  }
  if (value === null || value === undefined) {
    return "data unavailable";
  }
  return String(value);
}

export function formatTrainingPriority(value: number): string {
  const mapping: Record<number, string> = {
    0: "Form",
    1: "Stamina",
    2: "Keeper",
    3: "Playmaking",
    4: "Passing",
    5: "Technique",
    6: "Defending",
    7: "Scoring",
    8: "Pace"
  };

  return mapping[value] ?? value.toString();
}

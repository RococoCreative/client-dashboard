// The dates a QuickBooks period means on a given day, in the company's own time zone. Calendar
// months, quarters and years; "last 12 months" is the twelve whole months up to and including
// this one. Pure, so the same day always asks QuickBooks for the same dates.
import type { QboPeriod } from "./types.ts";

export interface DateSpan { start: string; end: string } // "YYYY-MM-DD", inclusive

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// The calendar date it is in a time zone at an instant. An unknown zone reads as UTC.
export function localDate(now: Date, timeZone: string): { year: number; month: number; day: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  }
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

// A month counted from year 0, so stepping back across a January is plain arithmetic.
function monthSpan(firstIndex: number, lastIndex: number): DateSpan {
  const y1 = Math.floor(firstIndex / 12);
  const m1 = (firstIndex % 12) + 1;
  const y2 = Math.floor(lastIndex / 12);
  const m2 = (lastIndex % 12) + 1;
  return { start: iso(y1, m1, 1), end: iso(y2, m2, lastDay(y2, m2)) };
}

export function periodDates(period: QboPeriod, now: Date, timeZone: string): DateSpan {
  const { year, month } = localDate(now, timeZone);
  const index = year * 12 + (month - 1);
  const quarterStart = index - ((month - 1) % 3);
  switch (period) {
    case "this_month":
      return monthSpan(index, index);
    case "last_month":
      return monthSpan(index - 1, index - 1);
    case "this_quarter":
      return monthSpan(quarterStart, quarterStart + 2);
    case "last_quarter":
      return monthSpan(quarterStart - 3, quarterStart - 1);
    case "this_year":
      return monthSpan(year * 12, year * 12 + 11);
    case "last_year":
      return monthSpan((year - 1) * 12, (year - 1) * 12 + 11);
    case "last_12_months":
      return monthSpan(index - 11, index);
  }
}

// A balance is a figure on a day, not over a span: the period's last day, or today while the
// period is still running.
export function balanceDate(period: QboPeriod, now: Date, timeZone: string): string {
  const { year, month, day } = localDate(now, timeZone);
  const today = iso(year, month, day);
  const end = periodDates(period, now, timeZone).end;
  return end < today ? end : today;
}

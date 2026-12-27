import {
  getLocalDateString,
  getLocalParts,
  safeTimezone,
} from '../common/time/timezone';
import {
  AnalyticsFiltersDto,
  SalesDateRangeKey,
} from './dto/analytics-filters.dto';

const DEFAULT_DATE_RANGE: SalesDateRangeKey = '7d';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar days each preset covers, today included. */
const RANGE_DAYS = { today: 1, '7d': 7, '30d': 30 } as const;

export interface AnalyticsWindow {
  from: Date;
  to: Date;
}

/**
 * The one date-window resolver behind every Sales Analytics block, so
 * the KPIs, the heatmap and AI spend always cover the same period.
 *
 * Presets are whole calendar days in `timezone`: today up to now plus
 * the full days before it. A rolling N × 24 hours would touch N + 1
 * dates, leave the oldest one partial and, for `7d`, put last week's
 * tail of the current weekday into today's row.
 */
export function resolveAnalyticsWindow(
  filters: AnalyticsFiltersDto,
  now: Date,
  timezone: string,
): AnalyticsWindow {
  const range = effectiveRange(filters);
  if (range === 'custom') {
    return {
      from: new Date(filters.customFrom!),
      to: new Date(filters.customTo!),
    };
  }
  return {
    from: startOfLocalDay(now, timezone, RANGE_DAYS[range] - 1),
    to: new Date(now),
  };
}

/**
 * The period a KPI trend compares against. Presets step back by their
 * own number of days and stop at the same time of day, so an unfinished
 * today is never measured against a full day. `custom` uses the equally
 * long period right before it.
 */
export function previousAnalyticsWindow(
  filters: AnalyticsFiltersDto,
  current: AnalyticsWindow,
  timezone: string,
): AnalyticsWindow {
  const range = effectiveRange(filters);
  if (range === 'custom') {
    const durationMs = current.to.getTime() - current.from.getTime();
    return {
      from: new Date(current.from.getTime() - durationMs),
      to: new Date(current.from),
    };
  }
  const days = RANGE_DAYS[range];
  return {
    from: startOfLocalDay(current.to, timezone, 2 * days - 1),
    to: new Date(current.to.getTime() - days * DAY_MS),
  };
}

/** `custom` without both bounds falls back to the 7-day window. */
function effectiveRange(filters: AnalyticsFiltersDto): SalesDateRangeKey {
  const range = filters.dateRange ?? DEFAULT_DATE_RANGE;
  if (range === 'custom' && !(filters.customFrom && filters.customTo)) {
    return '7d';
  }
  return range;
}

/** Every local calendar day the window touches, as `YYYY-MM-DD`. */
export function localDatesIn(window: AnalyticsWindow, timezone: string): string[] {
  const tz = safeTimezone(timezone);
  const last = getLocalDateString(new Date(window.to.getTime() - 1), tz);
  const dates: string[] = [];
  const day = new Date(`${getLocalDateString(window.from, tz)}T00:00:00.000Z`);
  for (;;) {
    const date = day.toISOString().slice(0, 10);
    if (date > last) return dates;
    dates.push(date);
    day.setUTCDate(day.getUTCDate() + 1);
  }
}

/** The UTC instant of local midnight, `daysAgo` calendar days back. */
export function startOfLocalDay(
  now: Date,
  timezone: string,
  daysAgo = 0,
): Date {
  const tz = safeTimezone(timezone);
  const { year, month, day } = getLocalParts(now, tz);
  const utcMidnight = Date.UTC(year, month - 1, day - daysAgo);
  // The offset is re-read at the guessed midnight: on a DST day it can
  // differ from the one in force at UTC midnight.
  const guess = utcMidnight - offsetMs(new Date(utcMidnight), tz);
  return new Date(utcMidnight - offsetMs(new Date(guess), tz));
}

function offsetMs(instant: Date, tz: string): number {
  const p = getLocalParts(instant, tz);
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
  return local - Math.floor(instant.getTime() / 60_000) * 60_000;
}

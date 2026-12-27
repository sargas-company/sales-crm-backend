import { describe, it, expect } from '@jest/globals';

import {
  localDatesIn,
  previousAnalyticsWindow,
  resolveAnalyticsWindow,
  startOfLocalDay,
} from './date-window';

const KYIV = 'Europe/Kyiv';
const iso = (d: Date) => d.toISOString();

describe('resolveAnalyticsWindow', () => {
  // Sunday 27 Dec 2026, 15:30 in Kyiv (UTC+2).
  const sunday = new Date('2026-12-27T13:30:00.000Z');

  it('7d: today up to now plus the six full days before it', () => {
    const w = resolveAnalyticsWindow({ dateRange: '7d' }, sunday, KYIV);
    // Monday 21 Dec, 00:00 Kyiv.
    expect(iso(w.from)).toBe('2026-12-20T22:00:00.000Z');
    expect(iso(w.to)).toBe(iso(sunday));
  });

  it('7d: leaves out last week’s tail of the current weekday', () => {
    const w = resolveAnalyticsWindow({ dateRange: '7d' }, sunday, KYIV);
    const lastSundayEvening = new Date('2026-12-20T18:00:00.000Z');
    expect(lastSundayEvening < w.from).toBe(true);
  });

  it('7d: follows the Kyiv date just after local midnight', () => {
    // 00:10 Monday in Kyiv is still Sunday in UTC.
    const now = new Date('2026-12-27T22:10:00.000Z');
    const w = resolveAnalyticsWindow({ dateRange: '7d' }, now, KYIV);
    expect(iso(w.from)).toBe('2026-12-21T22:00:00.000Z');
  });

  it('7d: starts at local midnight across a DST change', () => {
    // Clocks go back on Sunday 25 Oct 2026: UTC+3 becomes UTC+2.
    const now = new Date('2026-10-27T10:00:00.000Z');
    const w = resolveAnalyticsWindow({ dateRange: '7d' }, now, KYIV);
    expect(iso(w.from)).toBe('2026-10-20T21:00:00.000Z');
  });

  it('custom without bounds falls back to 7d', () => {
    expect(resolveAnalyticsWindow({ dateRange: 'custom' }, sunday, KYIV)).toEqual(
      resolveAnalyticsWindow({ dateRange: '7d' }, sunday, KYIV),
    );
  });

  it('today: from local midnight up to now', () => {
    const w = resolveAnalyticsWindow({ dateRange: 'today' }, sunday, KYIV);
    expect(iso(w.from)).toBe('2026-12-26T22:00:00.000Z');
    expect(iso(w.to)).toBe(iso(sunday));
  });

  it('30d: exactly thirty calendar days, the oldest one in full', () => {
    const w = resolveAnalyticsWindow({ dateRange: '30d' }, sunday, KYIV);
    // Saturday 28 Nov, 00:00 Kyiv.
    expect(iso(w.from)).toBe('2026-11-27T22:00:00.000Z');
    expect(iso(w.to)).toBe(iso(sunday));
  });
});

describe('previousAnalyticsWindow', () => {
  const now = new Date('2026-12-27T13:30:00.000Z');

  it('7d: the same weekdays one week earlier, up to the same hour', () => {
    const f = { dateRange: '7d' as const };
    const prev = previousAnalyticsWindow(
      f,
      resolveAnalyticsWindow(f, now, KYIV),
      KYIV,
    );
    expect(iso(prev.from)).toBe('2026-12-13T22:00:00.000Z');
    expect(iso(prev.to)).toBe('2026-12-20T13:30:00.000Z');
  });

  it('today: yesterday up to the same hour', () => {
    const f = { dateRange: 'today' as const };
    const prev = previousAnalyticsWindow(
      f,
      resolveAnalyticsWindow(f, now, KYIV),
      KYIV,
    );
    expect(iso(prev.from)).toBe('2026-12-25T22:00:00.000Z');
    expect(iso(prev.to)).toBe('2026-12-26T13:30:00.000Z');
  });

  it('30d: the thirty days before, up to the same hour', () => {
    const f = { dateRange: '30d' as const };
    const prev = previousAnalyticsWindow(
      f,
      resolveAnalyticsWindow(f, now, KYIV),
      KYIV,
    );
    expect(iso(prev.from)).toBe('2026-10-28T22:00:00.000Z');
    expect(iso(prev.to)).toBe('2026-11-27T13:30:00.000Z');
  });

  it('custom: the equally long period right before', () => {
    const f = {
      dateRange: 'custom' as const,
      customFrom: '2026-12-10T00:00:00.000Z',
      customTo: '2026-12-15T00:00:00.000Z',
    };
    const prev = previousAnalyticsWindow(
      f,
      resolveAnalyticsWindow(f, now, KYIV),
      KYIV,
    );
    expect(iso(prev.from)).toBe('2026-12-05T00:00:00.000Z');
    expect(iso(prev.to)).toBe('2026-12-10T00:00:00.000Z');
  });
});

describe('localDatesIn', () => {
  const now = new Date('2026-12-27T13:30:00.000Z');
  const dates = (dateRange: 'today' | '7d' | '30d') =>
    localDatesIn(resolveAnalyticsWindow({ dateRange }, now, KYIV), KYIV);

  it('lists one, seven and thirty days ending today', () => {
    expect(dates('today')).toEqual(['2026-12-27']);
    expect(dates('7d')).toHaveLength(7);
    expect(dates('7d')[0]).toBe('2026-12-21');
    expect(dates('30d')).toHaveLength(30);
    expect(dates('30d')[0]).toBe('2026-11-28');
    expect(dates('30d')[29]).toBe('2026-12-27');
  });
});

describe('startOfLocalDay', () => {
  it('handles a zone whose DST change falls before UTC midnight', () => {
    // Sydney moves to UTC+11 at 02:00 on Sunday 4 Oct 2026.
    const now = new Date('2026-10-04T05:00:00.000Z');
    expect(iso(startOfLocalDay(now, 'Australia/Sydney'))).toBe(
      '2026-10-03T14:00:00.000Z',
    );
  });
});

import { Injectable } from '@nestjs/common';
import { PaymentStatus, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';
import { visibleEntriesWhere } from './visible-entries';

// Only these statuses represent money (actual or expected). `no_work` is
// excluded from every aggregation — it is a scheduling signal, not revenue.
const MONEY_STATUSES: PaymentStatus[] = [
  'received',
  'in_transit',
  'expected_this_month',
  'expected_later',
  'planned_invoice',
];
const PIPELINE_STATUSES: PaymentStatus[] = [
  'in_transit',
  'expected_this_month',
  'expected_later',
  'planned_invoice',
];

function formatClientName(
  c: { firstName: string; lastName: string | null; company: string | null } | null,
): string {
  if (!c) return 'Unassigned';
  const person = `${c.firstName} ${c.lastName ?? ''}`.trim();
  const company = (c.company ?? '').trim();
  if (company && person) return `${company} · ${person}`;
  return company || person || 'Unassigned';
}

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function toNumber(v: Prisma.Decimal | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v.toString());
  return Number.isFinite(n) ? n : 0;
}

export interface AnalyticsSnapshot {
  receivedThisMonth: number;
  pipelineThisMonth: number;
  receivedYtd: number;
  prevMonthReceived: number;
  prevMonthPipeline: number;
  /** received + pipeline, kept on the same basis for apples-to-apples MoM. */
  thisMonthTotal: number;
  prevMonthTotal: number;
  /** percent, basis = (received + pipeline) on both sides; null when prev total is 0. */
  deltaMoM: number | null;
}

export interface AnalyticsMonthly {
  year: number;
  months: Array<{
    monthId: string;
    label: string;
    sequenceInYear: number;
    received: number;
    pipeline: number;
    entriesReceived: number;
  }>;
  average: number;
}

export interface AnalyticsBreakdown {
  key: string;
  label: string;
  sub: string | null;
  received: number;
  pipeline: number;
  entriesReceived: number;
  percent: number;
}

export interface AnalyticsPipeline {
  in_transit: { total: number; count: number };
  expected_this_month: { total: number; count: number };
  expected_later: { total: number; count: number };
  planned_invoice: { total: number; count: number };
  totalPipeline: number;
}

export interface AnalyticsMonthlyPnl {
  year: number;
  months: Array<{
    monthId: string;
    label: string;
    sequenceInYear: number;
    revenueReceived: number;
    /* Booked but not yet received revenue for this fiscal month —
     * strict subset: `in_transit` + `planned_invoice` only.
     * Softer forecasts (expected_this_month, expected_later) stay
     * out so the badge reflects money that is practically
     * guaranteed to land. */
    revenuePipeline: number;
    salaryCost: number;
    /* Both null when the per-month rule hides the pair:
     * `salaryCost==0` OR both `revenuePipeline==0` and
     * `revenueReceived==0`. Otherwise margin basis is
     * `revenueReceived + revenuePipeline`. */
    margin: number | null;
    marginPercent: number | null;
    headcount: number;
  }>;
  totals: {
    revenueReceived: number;
    salaryCost: number;
    /* YTD aggregates sum per-month margin for months whose margin
     * is non-null; marginPercent is null when no month qualifies. */
    margin: number;
    marginPercent: number | null;
  };
}

export interface AnalyticsYear {
  year: number;
  totalReceived: number;
  avgMonthly: number;
  bestMonth: { label: string; total: number } | null;
  worstMonth: { label: string; total: number } | null;
  paymentsCount: number;
  activeProjects: number;
  activeClients: number;
  /* Margin signals (year-to-date, cash-basis, fiscal boundaries). */
  totalSalaryPaid: number;
  marginYtd: number;
  marginPercentYtd: number | null;
  avgMonthlyMargin: number;
  avgMonthlyMarginPercent: number | null;
  bestMarginMonth: {
    label: string;
    margin: number;
    marginPercent: number | null;
  } | null;
  worstMarginMonth: {
    label: string;
    margin: number;
    marginPercent: number | null;
  } | null;
  distinctEmployeesPaid: number;
}

export interface AnalyticsConcentration {
  topClientPercent: number;
  topThreePercent: number;
  atRisk: boolean;
}

export interface AnalyticsResponse {
  filters: {
    year: number;
    from: string | null;
    to: string | null;
    projectId: string | null;
    clientId: string | null;
    rangeLabel: string;
  };
  snapshot: AnalyticsSnapshot;
  monthly: AnalyticsMonthly;
  monthlyPnl: AnalyticsMonthlyPnl;
  byProject: AnalyticsBreakdown[];
  byClient: AnalyticsBreakdown[];
  concentration: AnalyticsConcentration;
  pipeline: AnalyticsPipeline;
  yearOverview: AnalyticsYear;
}

@Injectable()
export class FinanceAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(query: AnalyticsQueryDto): Promise<AnalyticsResponse> {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const year = query.year ?? today.getUTCFullYear();

    /* Fetch fiscal months first — resolveRange needs them to turn
     * preset scopes (`thisYear` / `thisMonth` / `last3Months`) into
     * concrete fiscalMonth IDs. That lets the query filter by
     * fiscal membership instead of calendar-date overlap, which is
     * the fix for the year-end straddle-week bug: a fiscal week
     * that fiscally belongs to Dec 2026 but physically spans
     * 4-10 Jan 2027 used to be silently dropped when the query
     * clamped weeks to `2026-01-01..2026-12-31`. */
    const fiscalMonths = await this.prisma.fiscalMonth.findMany({
      where: { year },
      orderBy: { sequenceInYear: 'asc' },
      select: {
        id: true,
        label: true,
        sequenceInYear: true,
        startDate: true,
        endDate: true,
      },
    });

    const currentMonth = fiscalMonths.find(
      (m) => m.startDate <= today && m.endDate >= today,
    );
    const currentMonthIdx = currentMonth ? currentMonth.sequenceInYear - 1 : -1;
    const prevMonth = currentMonthIdx > 0 ? fiscalMonths[currentMonthIdx - 1] : null;

    // Resolve the range for by-project / by-client / pipeline.
    const range = this.resolveRange(query, today, year, fiscalMonths, currentMonth);

    const visible = await visibleEntriesWhere(this.prisma);

    /* Year-wide entries — anchored to the fiscal year, not the
     * calendar year. All fiscal weeks whose `fiscalMonth.year`
     * equals the requested year get included, including straddle
     * weeks that physically land in Jan of next calendar year. */
    const yearEntries = await this.prisma.weeklyEntry.findMany({
      where: {
        ...visible,
        status: { in: MONEY_STATUSES },
        fiscalWeek: { fiscalMonth: { year } },
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.clientId
          ? {
              project: {
                OR: [
                  { crmClientId: query.clientId },
                  { clientId: query.clientId },
                ],
              },
            }
          : {}),
      },
      include: {
        fiscalWeek: {
          include: {
            fiscalMonth: { select: { id: true, label: true, sequenceInYear: true, year: true } },
          },
        },
        project: {
          select: {
            id: true,
            name: true,
            clientId: true,
            client: { select: { firstName: true, lastName: true, company: true } },
            crmClientId: true,
            crmClient: { select: { firstName: true, lastName: true, company: true } },
          },
        },
      },
    });

    /* Range entries — for by-project / by-client / pipeline. Preset
     * scopes drive it by fiscalMonth membership so straddle weeks
     * are preserved. Custom date ranges keep the raw week-overlap
     * semantics so user-typed narrow windows stay narrow. */
    const rangeFiscalFilter = range.fiscalMonthIds !== null
      ? { fiscalMonthId: { in: range.fiscalMonthIds } }
      : {
          ...(range.fromDate ? { endDate: { gte: range.fromDate } } : {}),
          ...(range.toDate ? { startDate: { lte: range.toDate } } : {}),
        };
    const rangeEntries = await this.prisma.weeklyEntry.findMany({
      where: {
        ...visible,
        status: { in: MONEY_STATUSES },
        fiscalWeek: rangeFiscalFilter,
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.clientId
          ? {
              project: {
                OR: [
                  { crmClientId: query.clientId },
                  { clientId: query.clientId },
                ],
              },
            }
          : {}),
      },
      include: {
        fiscalWeek: { select: { startDate: true, endDate: true } },
        project: {
          select: {
            id: true,
            name: true,
            clientId: true,
            client: { select: { firstName: true, lastName: true, company: true } },
            crmClientId: true,
            crmClient: { select: { firstName: true, lastName: true, company: true } },
          },
        },
      },
    });

    /* Snapshot ─────────────────────────────────────── */
    let receivedThisMonth = 0;
    let pipelineThisMonth = 0;
    let receivedYtd = 0;
    let prevMonthReceived = 0;
    let prevMonthPipeline = 0;

    for (const e of yearEntries) {
      const amount = toNumber(e.amount);
      const mid = e.fiscalWeek.fiscalMonth.id;
      if (e.status === 'received') {
        receivedYtd += amount;
        if (currentMonth && mid === currentMonth.id) receivedThisMonth += amount;
        if (prevMonth && mid === prevMonth.id) prevMonthReceived += amount;
      } else {
        if (currentMonth && mid === currentMonth.id) pipelineThisMonth += amount;
        if (prevMonth && mid === prevMonth.id) prevMonthPipeline += amount;
      }
    }

    /* Apples-to-apples MoM: use (received + pipeline) on both sides.
     * Matches the Monthly margin block's basis — pipeline counts as
     * "money that landed this month" so a cash-light-but-invoiced
     * current month is not reported as −100%. */
    const thisMonthTotal = receivedThisMonth + pipelineThisMonth;
    const prevMonthTotal = prevMonthReceived + prevMonthPipeline;
    const deltaMoM =
      prevMonthTotal > 0
        ? ((thisMonthTotal - prevMonthTotal) / prevMonthTotal) * 100
        : null;

    /* Monthly history ─────────────────────────────── */
    const monthAgg = new Map<
      string,
      {
        received: number;
        pipeline: number;
        /* Booked = in_transit + planned_invoice only. Monthly margin's
         * "incoming" badge uses this strict subset so the admin sees
         * money that is practically guaranteed to land, not the softer
         * expected_this_month / expected_later forecasts. The wider
         * `pipeline` field keeps feeding Monthly received + Pipeline
         * breakdown as before. */
        booked: number;
        entriesReceived: number;
      }
    >();
    for (const m of fiscalMonths)
      monthAgg.set(m.id, { received: 0, pipeline: 0, booked: 0, entriesReceived: 0 });

    for (const e of yearEntries) {
      const mid = e.fiscalWeek.fiscalMonth.id;
      const bucket = monthAgg.get(mid);
      if (!bucket) continue;
      const amount = toNumber(e.amount);
      if (e.status === 'received') {
        bucket.received += amount;
        bucket.entriesReceived += 1;
      } else {
        bucket.pipeline += amount;
        if (e.status === 'in_transit' || e.status === 'planned_invoice') {
          bucket.booked += amount;
        }
      }
    }

    const monthlyRows = fiscalMonths.map((m) => {
      const agg =
        monthAgg.get(m.id) ??
        { received: 0, pipeline: 0, booked: 0, entriesReceived: 0 };
      return {
        monthId: m.id,
        label: m.label,
        sequenceInYear: m.sequenceInYear,
        received: agg.received,
        pipeline: agg.pipeline,
        entriesReceived: agg.entriesReceived,
      };
    });
    const withReceived = monthlyRows.filter((m) => m.received > 0);
    const avgMonthly = withReceived.length
      ? withReceived.reduce((s, m) => s + m.received, 0) / withReceived.length
      : 0;

    /* By project ─────────────────────────────────── */
    type BucketKey = string;
    const projectBuckets = new Map<
      BucketKey,
      { label: string; sub: string | null; received: number; pipeline: number; entriesReceived: number }
    >();
    const clientBuckets = new Map<
      BucketKey,
      { label: string; sub: string | null; received: number; pipeline: number; entriesReceived: number }
    >();

    for (const e of rangeEntries) {
      const amount = toNumber(e.amount);
      const isReceived = e.status === 'received';

      // Resolve effective client — new CRM link takes priority, legacy
      // Counterparty link stays as a fallback for pre-migration rows.
      const effectiveClient = e.project.crmClient ?? e.project.client;
      const effectiveClientId = e.project.crmClientId ?? e.project.clientId;

      // Project bucket
      const pKey = e.project.id;
      const pBucket = projectBuckets.get(pKey) ?? {
        label: e.project.name,
        sub: formatClientName(effectiveClient),
        received: 0,
        pipeline: 0,
        entriesReceived: 0,
      };
      if (isReceived) {
        pBucket.received += amount;
        pBucket.entriesReceived += 1;
      } else {
        pBucket.pipeline += amount;
      }
      projectBuckets.set(pKey, pBucket);

      // Client bucket
      const cKey = effectiveClientId ?? '__unassigned__';
      const cBucket = clientBuckets.get(cKey) ?? {
        label: formatClientName(effectiveClient),
        sub: null,
        received: 0,
        pipeline: 0,
        entriesReceived: 0,
      };
      if (isReceived) {
        cBucket.received += amount;
        cBucket.entriesReceived += 1;
      } else {
        cBucket.pipeline += amount;
      }
      clientBuckets.set(cKey, cBucket);
    }

    const totalRangeReceived = Array.from(projectBuckets.values()).reduce(
      (s, b) => s + b.received,
      0,
    );

    const byProject: AnalyticsBreakdown[] = Array.from(projectBuckets.entries())
      .map(([key, b]) => ({
        key,
        label: b.label,
        sub: b.sub,
        received: b.received,
        pipeline: b.pipeline,
        entriesReceived: b.entriesReceived,
        percent: totalRangeReceived > 0 ? (b.received / totalRangeReceived) * 100 : 0,
      }))
      .sort((a, b) => b.received - a.received);

    const byClient: AnalyticsBreakdown[] = Array.from(clientBuckets.entries())
      .map(([key, b]) => ({
        key,
        label: b.label,
        sub: null,
        received: b.received,
        pipeline: b.pipeline,
        entriesReceived: b.entriesReceived,
        percent: totalRangeReceived > 0 ? (b.received / totalRangeReceived) * 100 : 0,
      }))
      .sort((a, b) => b.received - a.received);

    const topClientPercent = byClient[0]?.percent ?? 0;
    const topThreePercent = byClient.slice(0, 3).reduce((s, c) => s + c.percent, 0);

    /* Pipeline breakdown (across range) ─────────── */
    const pipeline: AnalyticsPipeline = {
      in_transit: { total: 0, count: 0 },
      expected_this_month: { total: 0, count: 0 },
      expected_later: { total: 0, count: 0 },
      planned_invoice: { total: 0, count: 0 },
      totalPipeline: 0,
    };
    for (const e of rangeEntries) {
      if (!PIPELINE_STATUSES.includes(e.status)) continue;
      const bucket = pipeline[e.status as keyof AnalyticsPipeline] as
        | { total: number; count: number }
        | undefined;
      if (!bucket) continue;
      const amount = toNumber(e.amount);
      bucket.total += amount;
      bucket.count += 1;
      pipeline.totalPipeline += amount;
    }

    /* Year overview (whole year, ignores range filter) ─ */
    let paymentsCount = 0;
    let totalReceivedYear = 0;
    const activeProjectsYear = new Set<string>();
    const activeClientsYear = new Set<string>();
    for (const e of yearEntries) {
      if (e.status !== 'received') continue;
      paymentsCount += 1;
      totalReceivedYear += toNumber(e.amount);
      activeProjectsYear.add(e.project.id);
      if (e.project.clientId) activeClientsYear.add(e.project.clientId);
    }
    /* Monthly P&L — revenue uses received-cash fiscal bucketing (same
     * as "Monthly received" above); salary uses the payroll run's
     * accrual month (year + month on PayrollEntry) so a September
     * run that gets paid on Oct 2 lands in the September row where
     * the admin expects it, not in the fiscal October bucket its
     * paidAt would fall into. We count every PayrollEntry for the
     * year regardless of status — matches the "Monthly run" summary
     * total exactly (which also sums DRAFT + PAID + anything else). */
    const payroll = await this.prisma.payrollEntry.findMany({
      where: { year },
      select: {
        id: true,
        employeeId: true,
        companyCost: true,
        year: true,
        month: true,
      },
    });
    const pnlAgg = new Map<
      string,
      { salaryCost: number; employeeIds: Set<string> }
    >();
    for (const m of fiscalMonths)
      pnlAgg.set(m.id, { salaryCost: 0, employeeIds: new Set<string>() });
    const fmBySeq = new Map(fiscalMonths.map((m) => [m.sequenceInYear, m]));
    for (const p of payroll) {
      const fm = fmBySeq.get(p.month);
      if (!fm) continue;
      const bucket = pnlAgg.get(fm.id);
      if (!bucket) continue;
      bucket.salaryCost += toNumber(p.companyCost);
      bucket.employeeIds.add(p.employeeId);
    }
    const monthlyPnlRows = fiscalMonths.map((m) => {
      const revAgg =
        monthAgg.get(m.id) ??
        { received: 0, pipeline: 0, booked: 0, entriesReceived: 0 };
      const pnl = pnlAgg.get(m.id) ?? { salaryCost: 0, employeeIds: new Set<string>() };
      /* Per-month margin rule (2026-12-03):
       *   salary==0                       -> null, null
       *   received==0 && booked==0        -> null, null
       *   otherwise                       -> base = received + booked
       * Both received cash AND still-incoming (in_transit +
       * planned_invoice) contribute to the margin basis — the number
       * reads as a forecast before the month's payments all land. */
      const marginBasis = revAgg.received + revAgg.booked;
      const marginAvailable = pnl.salaryCost > 0 && marginBasis > 0;
      const margin = marginAvailable ? marginBasis - pnl.salaryCost : null;
      const marginPercent = marginAvailable
        ? ((marginBasis - pnl.salaryCost) / marginBasis) * 100
        : null;
      return {
        monthId: m.id,
        label: m.label,
        sequenceInYear: m.sequenceInYear,
        revenueReceived: revAgg.received,
        /* Monthly margin "incoming" badge: booked only
         * (in_transit + planned_invoice). */
        revenuePipeline: revAgg.booked,
        salaryCost: pnl.salaryCost,
        margin,
        marginPercent,
        headcount: pnl.employeeIds.size,
      };
    });
    const pnlTotalsRevenue = monthlyPnlRows.reduce((s, r) => s + r.revenueReceived, 0);
    const pnlTotalsSalary = monthlyPnlRows.reduce((s, r) => s + r.salaryCost, 0);
    const marginAvailableMonths = monthlyPnlRows.filter(
      (r): r is typeof r & { margin: number; marginPercent: number } =>
        r.margin !== null && r.marginPercent !== null,
    );
    const pnlTotalsMargin = marginAvailableMonths.reduce(
      (s, r) => s + r.margin,
      0,
    );
    /* YTD % uses the sum of per-month bases (received + booked for
     * each qualifying month) — mirrors the per-month calc. Null when
     * no month qualifies. */
    const pnlTotalsMarginBasis = marginAvailableMonths.reduce(
      (s, r) => s + r.revenueReceived + r.revenuePipeline,
      0,
    );
    const pnlTotalsMarginPct =
      pnlTotalsMarginBasis > 0
        ? (pnlTotalsMargin / pnlTotalsMarginBasis) * 100
        : null;

    const yearDistinctEmployeesPaid = new Set<string>();
    for (const p of payroll) yearDistinctEmployeesPaid.add(p.employeeId);
    const avgMonthlyMargin = marginAvailableMonths.length
      ? marginAvailableMonths.reduce((s, r) => s + r.margin, 0) /
        marginAvailableMonths.length
      : 0;
    const avgMonthlyMarginPercent = marginAvailableMonths.length
      ? marginAvailableMonths.reduce((s, r) => s + r.marginPercent, 0) /
        marginAvailableMonths.length
      : null;
    const bestMarginMonth = marginAvailableMonths.length
      ? marginAvailableMonths.reduce((a, b) => (b.margin > a.margin ? b : a))
      : null;
    const worstMarginMonth = marginAvailableMonths.length
      ? marginAvailableMonths.reduce((a, b) => (b.margin < a.margin ? b : a))
      : null;

    const monthTotalsForYear = monthlyRows
      .map((m) => ({ label: m.label, total: m.received }))
      .filter((m) => m.total > 0);
    const bestMonth = monthTotalsForYear.length
      ? monthTotalsForYear.reduce((a, b) => (b.total > a.total ? b : a))
      : null;
    const worstMonth = monthTotalsForYear.length
      ? monthTotalsForYear.reduce((a, b) => (b.total < a.total ? b : a))
      : null;

    return {
      filters: {
        year,
        from: range.fromDate ? toIso(range.fromDate) : null,
        to: range.toDate ? toIso(range.toDate) : null,
        projectId: query.projectId ?? null,
        clientId: query.clientId ?? null,
        rangeLabel: range.label,
      },
      snapshot: {
        receivedThisMonth,
        pipelineThisMonth,
        receivedYtd,
        prevMonthReceived,
        prevMonthPipeline,
        thisMonthTotal,
        prevMonthTotal,
        deltaMoM,
      },
      monthly: {
        year,
        months: monthlyRows,
        average: avgMonthly,
      },
      monthlyPnl: {
        year,
        months: monthlyPnlRows,
        totals: {
          revenueReceived: pnlTotalsRevenue,
          salaryCost: pnlTotalsSalary,
          margin: pnlTotalsMargin,
          marginPercent: pnlTotalsMarginPct,
        },
      },
      byProject,
      byClient,
      concentration: {
        topClientPercent,
        topThreePercent,
        atRisk: topClientPercent > 40 || topThreePercent > 70,
      },
      pipeline,
      yearOverview: {
        year,
        totalReceived: totalReceivedYear,
        avgMonthly,
        bestMonth,
        worstMonth,
        paymentsCount,
        activeProjects: activeProjectsYear.size,
        activeClients: activeClientsYear.size,
        totalSalaryPaid: pnlTotalsSalary,
        marginYtd: pnlTotalsMargin,
        marginPercentYtd: pnlTotalsMarginPct,
        avgMonthlyMargin,
        avgMonthlyMarginPercent,
        bestMarginMonth: bestMarginMonth
          ? {
              label: bestMarginMonth.label,
              margin: bestMarginMonth.margin,
              marginPercent: bestMarginMonth.marginPercent,
            }
          : null,
        worstMarginMonth: worstMarginMonth
          ? {
              label: worstMarginMonth.label,
              margin: worstMarginMonth.margin,
              marginPercent: worstMarginMonth.marginPercent,
            }
          : null,
        distinctEmployeesPaid: yearDistinctEmployeesPaid.size,
      },
    };
  }

  /**
   * Resolves the range filter driving by-project / by-client /
   * pipeline. Returns one of two shapes:
   *  - `fiscalMonthIds: string[]` for preset scopes — queries then
   *    filter by fiscal membership, which preserves straddle weeks
   *    (e.g. a Dec-2026 week physically running 4-10 Jan 2027).
   *  - `fromDate` / `toDate` for custom or allTime — the raw
   *    week-overlap semantics stay, so a user-typed narrow window
   *    doesn't silently balloon into whole fiscal months.
   *
   * `last3Months` only looks within the queried year — year-rollover
   * for Jan/Feb isn't handled here; follow-up if it matters.
   */
  private resolveRange(
    query: AnalyticsQueryDto,
    today: Date,
    year: number,
    fiscalMonths: Array<{ id: string; sequenceInYear: number }>,
    currentMonth: { id: string; sequenceInYear: number } | undefined,
  ): {
    fiscalMonthIds: string[] | null;
    fromDate: Date | null;
    toDate: Date | null;
    label: string;
  } {
    if (query.from || query.to) {
      return {
        fiscalMonthIds: null,
        fromDate: query.from ? new Date(query.from) : null,
        toDate: query.to ? new Date(query.to) : null,
        label:
          query.from && query.to
            ? `${query.from} — ${query.to}`
            : query.from
              ? `From ${query.from}`
              : `Until ${query.to}`,
      };
    }
    const scope = query.scope ?? 'thisYear';
    if (scope === 'allTime') {
      return { fiscalMonthIds: null, fromDate: null, toDate: null, label: 'All time' };
    }
    if (scope === 'thisMonth') {
      return {
        fiscalMonthIds: currentMonth ? [currentMonth.id] : [],
        fromDate: null,
        toDate: null,
        label: 'This month',
      };
    }
    if (scope === 'last3Months') {
      const curIdx = currentMonth ? currentMonth.sequenceInYear - 1 : -1;
      const ids: string[] = [];
      for (let i = Math.max(0, curIdx - 2); i <= curIdx; i++) {
        const m = fiscalMonths[i];
        if (m) ids.push(m.id);
      }
      return { fiscalMonthIds: ids, fromDate: null, toDate: null, label: 'Last 3 months' };
    }
    // thisYear (default)
    return {
      fiscalMonthIds: fiscalMonths.map((m) => m.id),
      fromDate: null,
      toDate: null,
      label: `${year}`,
    };
  }
}

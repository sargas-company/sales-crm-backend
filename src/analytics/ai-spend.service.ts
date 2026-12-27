import { Injectable } from '@nestjs/common';

import { AiUsageLedgerService } from '../ai-usage-ledger/ai-usage-ledger.service';
import { resolveAnalyticsWindow } from './date-window';
import { AnalyticsFiltersDto, SalesDateRangeKey } from './dto/analytics-filters.dto';

const DEFAULT_TIMEZONE = 'Europe/Kyiv';
const DEFAULT_DATE_RANGE: SalesDateRangeKey = '7d';

/**
 * Dedicated service for the Sales Analytics "AI spend" block. Keeps
 * `AnalyticsService` focused on the JobPost pipeline and lets the
 * ledger evolve independently. Both resolve periods through
 * `date-window.ts`, so this block's `today / 7d / 30d` windows line up
 * exactly with the rest of the Overview tab.
 */
@Injectable()
export class AiSpendService {
  constructor(private readonly ledger: AiUsageLedgerService) {}

  async getAiSpend(filters: AnalyticsFiltersDto) {
    const now = new Date();
    const timezone = filters.timezone ?? DEFAULT_TIMEZONE;
    const window = resolveAnalyticsWindow(filters, now, timezone);
    const summary = await this.ledger.summarise(window, timezone);
    return {
      window: {
        from: window.from.toISOString(),
        to: window.to.toISOString(),
        label: this.periodLabel(filters),
      },
      ...summary,
    };
  }

  private periodLabel(filters: AnalyticsFiltersDto): string {
    switch (filters.dateRange ?? DEFAULT_DATE_RANGE) {
      case 'today':
        return 'Today';
      case '7d':
        return 'Last 7 days';
      case '30d':
        return 'Last 30 days';
      case 'custom':
        return 'Custom period';
    }
  }
}

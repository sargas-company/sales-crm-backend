import { Module } from '@nestjs/common';

import { AuditEventModule } from '../audit-event/audit-event.module';

import { UpworkController } from './upwork.controller';
import { UpworkAnalyticsService } from './upwork-analytics.service';
import { UpworkChangeLogService } from './upwork-change-log.service';
import { UpworkClientProfileService } from './upwork-client-profile.service';
import { UpworkKeywordService } from './upwork-keyword.service';
import { UpworkMetricsService } from './upwork-metrics.service';
import { UpworkPositionService } from './upwork-position.service';
import { UpworkProfileService } from './upwork-profile.service';
import { UpworkRemindersService } from './upwork-reminders.service';

@Module({
  imports: [AuditEventModule],
  controllers: [UpworkController],
  providers: [
    UpworkProfileService,
    UpworkChangeLogService,
    UpworkMetricsService,
    UpworkKeywordService,
    UpworkRemindersService,
    UpworkAnalyticsService,
    UpworkClientProfileService,
    UpworkPositionService,
  ],
  exports: [UpworkRemindersService],
})
export class UpworkModule {}

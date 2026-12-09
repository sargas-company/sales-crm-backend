import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional, IsString } from 'class-validator';

import { ProposalType } from '@prisma/client';

export class ProposalAnalyticsDto {
  @ApiPropertyOptional({ example: '2026-11-01T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ enum: ProposalType })
  @IsOptional()
  @IsEnum(ProposalType)
  type?: ProposalType;

  /** Scope aggregates to a single owner. When set, `bidsSinceLastReply`
   *  and `dailyBidCounts` are populated for the personal cockpit. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  userId?: string;
}

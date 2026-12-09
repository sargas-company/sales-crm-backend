import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { ProposalStatus, ProposalType } from '@prisma/client';

export class ListProposalsDto {
  @ApiPropertyOptional({ enum: ProposalType })
  @IsOptional()
  @IsEnum(ProposalType)
  type?: ProposalType;

  @ApiPropertyOptional({
    description:
      'Comma-separated list of ProposalStatus values. When omitted, returns proposals in any status.',
    example: 'Sent,Viewed,Replied',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((part: string) => part.trim())
          .filter(Boolean)
      : value,
  )
  @IsArray()
  @IsEnum(ProposalStatus, { each: true })
  statuses?: ProposalStatus[];

  @ApiPropertyOptional({
    description: 'Partial, case-insensitive match against title / jobUrl.',
    example: 'react',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  search?: string;

  @ApiPropertyOptional({ example: '2026-11-01T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  createdFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  createdTo?: string;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  offset?: number = 0;

  /* When `true`, the service narrows to proposals that are in the
   * Replied status, haven't been closed yet, and either have no
   * follow-ups or whose newest follow-up is older than 7 days. */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value === 'true' || value === '1' : Boolean(value),
  )
  @IsBoolean()
  needsFollowup?: boolean;
}

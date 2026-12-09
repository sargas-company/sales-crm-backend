import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import { ProposalType } from '@prisma/client';

/**
 * Minimal input for the stand-alone "New proposal" button in the
 * proposals list. Only three fields matter at creation time —
 * everything else (status, connects, boost, dates, comment, cover
 * letter) is edited after the fact on the preview page.
 */
export class CreateManualProposalDto {
  @ApiProperty({ example: 'Direct message — architecture consult' })
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title: string;

  @ApiProperty({ enum: ProposalType, example: ProposalType.DirectMessage })
  @IsEnum(ProposalType)
  proposalType: ProposalType;

  @ApiPropertyOptional({ example: 'https://www.upwork.com/jobs/~01abc...' })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  jobUrl?: string;
}

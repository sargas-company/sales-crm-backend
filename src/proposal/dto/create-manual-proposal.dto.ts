import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import { ProposalType } from '@prisma/client';

/**
 * Minimal input for the stand-alone "New proposal" button in the
 * proposals list. Only three fields matter at creation time —
 * everything else (status, connects, boost, dates, comment, cover
 * letter) is edited after the fact on the preview page.
 *
 * Bids can only be created from a Job Post via the convert flow, so
 * the manual DTO only accepts Invite / DirectMessage. The service
 * layer also enforces this as a defence-in-depth check.
 */
const MANUAL_PROPOSAL_TYPES = [
  ProposalType.Invite,
  ProposalType.DirectMessage,
] as const;

export class CreateManualProposalDto {
  @ApiProperty({ example: 'Direct message — architecture consult' })
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title: string;

  @ApiProperty({
    enum: MANUAL_PROPOSAL_TYPES,
    example: ProposalType.DirectMessage,
  })
  @IsIn(MANUAL_PROPOSAL_TYPES as readonly ProposalType[])
  proposalType: Exclude<ProposalType, typeof ProposalType.Bid>;

  @ApiPropertyOptional({ example: 'https://www.upwork.com/jobs/~01abc...' })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  jobUrl?: string;
}

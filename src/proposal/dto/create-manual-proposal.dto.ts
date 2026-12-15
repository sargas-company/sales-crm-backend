import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import { ProposalType } from '@prisma/client';

/**
 * Minimal input for the stand-alone "+ New proposal" button on the
 * proposals list. The UI immediately redirects the caller to the
 * preview page in edit mode after creation, so only the fields
 * required to seed a valid row live here — everything else (status,
 * comment, cover letter, cover vacancy, account, etc.) is edited on
 * the preview page.
 *
 * Bids can only be created from a Job Post via the convert flow, so
 * the manual DTO only accepts Invite / DirectMessage (defence-in-depth
 * check repeated in the service).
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

  @ApiPropertyOptional({ example: 'Owner-only free-text note.' })
  @IsOptional()
  @IsString()
  @MaxLength(8192)
  comment?: string;

  @ApiPropertyOptional({
    description:
      'Optional existing lead to link at creation. The lead becomes the ' +
      'proposal’s linked lead (overwrites any previous link the lead had).',
  })
  @IsOptional()
  @IsUUID()
  leadId?: string;
}

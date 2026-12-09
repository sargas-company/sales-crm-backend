import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateFollowupDto {
  @ApiPropertyOptional({ example: '2026-12-08T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  occurredAt?: string;

  @ApiPropertyOptional({ example: 'Clarified the budget' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

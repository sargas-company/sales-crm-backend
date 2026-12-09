import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateFollowupDto {
  @ApiProperty({ example: '2026-12-08T12:00:00.000Z' })
  @IsDateString()
  occurredAt: string;

  @ApiPropertyOptional({
    example: 'Pinged the client about the brief',
    description:
      'Optional — the owner can record just the fact of a poke without writing what was said.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

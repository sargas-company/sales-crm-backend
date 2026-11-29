import { PartialType } from '@nestjs/mapped-types';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateUpworkClientProfileDto {
  @ApiProperty({ example: 'ACME' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName!: string;

  @ApiPropertyOptional({ example: 'US' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({
    example: 'United States',
    description:
      'Free-text country name (matches the JobPost convention). The UI resolves the flag by iso2 lookup — stored as the full English name.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string;
}

export class UpdateUpworkClientProfileDto extends PartialType(
  CreateUpworkClientProfileDto,
) {}

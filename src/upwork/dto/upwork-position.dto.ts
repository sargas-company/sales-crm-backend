import { PartialType } from '@nestjs/mapped-types';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateUpworkPositionDto {
  @ApiProperty({ example: '2026-11-29' })
  @IsDateString()
  date!: string;

  @ApiProperty({ description: 'Our developer UpworkProfile id' })
  @IsUUID()
  developerProfileId!: string;

  @ApiProperty({ description: 'UpworkClientProfile id' })
  @IsUUID()
  clientProfileId!: string;

  @ApiProperty({
    description:
      'UpworkKeyword id — must belong to the same developer profile.',
  })
  @IsUUID()
  keywordId!: string;

  @ApiProperty({ example: 7, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  position!: number;
}

export class UpdateUpworkPositionDto extends PartialType(
  CreateUpworkPositionDto,
) {}

export class BulkUpworkPositionRow {
  @ApiProperty()
  @IsUUID()
  keywordId!: string;

  @ApiProperty({ example: 7, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  position!: number;
}

export class BulkUpworkPositionsDto {
  @ApiProperty({ example: '2026-11-29' })
  @IsDateString()
  date!: string;

  @ApiProperty()
  @IsUUID()
  developerProfileId!: string;

  @ApiProperty()
  @IsUUID()
  clientProfileId!: string;

  @ApiProperty({
    type: [BulkUpworkPositionRow],
    description:
      'One row per (keyword, position). Rows upsert by the unique quadruple (date, dev, client, keyword) — duplicates overwrite the existing position.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BulkUpworkPositionRow)
  rows!: BulkUpworkPositionRow[];
}

export class ListUpworkPositionsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  developerProfileId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  clientProfileId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  keywordId?: string;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

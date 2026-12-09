import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class SetFollowupsEnabledDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;
}

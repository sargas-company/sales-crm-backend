import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class AddMonthProjectDto {
  @ApiProperty()
  @IsUUID()
  projectId!: string;
}

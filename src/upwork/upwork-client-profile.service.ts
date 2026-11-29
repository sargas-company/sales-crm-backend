import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditResult, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { AuditEventService } from '../audit-event/audit-event.service';
import {
  CreateUpworkClientProfileDto,
  UpdateUpworkClientProfileDto,
} from './dto/upwork-client-profile.dto';

function displayName(r: {
  firstName: string;
  lastName: string | null;
}): string {
  return `${r.firstName} ${r.lastName ?? ''}`.trim();
}

@Injectable()
export class UpworkClientProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditEventService,
  ) {}

  list() {
    return this.prisma.upworkClientProfile.findMany({
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
  }

  async findOne(id: string) {
    const row = await this.prisma.upworkClientProfile.findUnique({
      where: { id },
    });
    if (!row) throw new NotFoundException('upwork client profile not found');
    return row;
  }

  async create(dto: CreateUpworkClientProfileDto, actorUserId: string) {
    const row = await this.prisma.upworkClientProfile.create({
      data: {
        firstName: dto.firstName.trim(),
        lastName: dto.lastName?.trim() || null,
        country: dto.country?.trim() || null,
      },
    });
    await this.audit.recordSafe({
      actorUserId,
      domain: 'SETTINGS',
      action: 'upwork.client-profile.create',
      targetType: 'UpworkClientProfile',
      targetId: row.id,
      targetLabel: displayName(row),
      result: AuditResult.SUCCESS,
    });
    return row;
  }

  async update(
    id: string,
    dto: UpdateUpworkClientProfileDto,
    actorUserId: string,
  ) {
    await this.findOne(id);
    const row = await this.prisma.upworkClientProfile.update({
      where: { id },
      data: {
        ...(dto.firstName !== undefined
          ? { firstName: dto.firstName.trim() }
          : {}),
        ...(dto.lastName !== undefined
          ? { lastName: dto.lastName?.trim() || null }
          : {}),
        ...(dto.country !== undefined
          ? { country: dto.country?.trim() || null }
          : {}),
      },
    });
    await this.audit.recordSafe({
      actorUserId,
      domain: 'SETTINGS',
      action: 'upwork.client-profile.update',
      targetType: 'UpworkClientProfile',
      targetId: row.id,
      targetLabel: displayName(row),
      result: AuditResult.SUCCESS,
    });
    return row;
  }

  async remove(id: string, actorUserId: string) {
    const existing = await this.findOne(id);
    try {
      await this.prisma.upworkClientProfile.delete({ where: { id } });
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        throw new ConflictException(
          'client profile has position entries and cannot be deleted',
        );
      }
      throw err;
    }
    await this.audit.recordSafe({
      actorUserId,
      domain: 'SETTINGS',
      action: 'upwork.client-profile.delete',
      targetType: 'UpworkClientProfile',
      targetId: id,
      targetLabel: displayName(existing),
      result: AuditResult.SUCCESS,
    });
    return { id };
  }
}

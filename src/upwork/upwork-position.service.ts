import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditResult, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { AuditEventService } from '../audit-event/audit-event.service';
import {
  BulkUpworkPositionsDto,
  CreateUpworkPositionDto,
  ListUpworkPositionsDto,
  UpdateUpworkPositionDto,
} from './dto/upwork-position.dto';

const INCLUDE = {
  developerProfile: {
    select: { id: true, firstName: true, lastName: true },
  },
  clientProfile: {
    select: { id: true, firstName: true, lastName: true, country: true },
  },
  keyword: {
    select: { id: true, text: true },
  },
} as const;

@Injectable()
export class UpworkPositionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditEventService,
  ) {}

  async list(query: ListUpworkPositionsDto) {
    const where: Prisma.UpworkPositionWhereInput = {};
    if (query.developerProfileId)
      where.developerProfileId = query.developerProfileId;
    if (query.clientProfileId) where.clientProfileId = query.clientProfileId;
    if (query.keywordId) where.keywordId = query.keywordId;
    if (query.from || query.to) {
      where.date = {};
      if (query.from) where.date.gte = new Date(query.from);
      if (query.to) where.date.lte = new Date(query.to);
    }
    return this.prisma.upworkPosition.findMany({
      where,
      orderBy: [{ date: 'desc' }, { position: 'asc' }],
      take: 500,
      include: INCLUDE,
    });
  }

  async findOne(id: string) {
    const row = await this.prisma.upworkPosition.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!row) throw new NotFoundException('upwork position not found');
    return row;
  }

  async create(dto: CreateUpworkPositionDto, actorUserId: string) {
    await this.ensureDeveloper(dto.developerProfileId);
    await this.ensureClient(dto.clientProfileId);
    await this.ensureKeywordBelongsToDev(dto.keywordId, dto.developerProfileId);

    try {
      const row = await this.prisma.upworkPosition.create({
        data: {
          date: new Date(dto.date),
          developerProfileId: dto.developerProfileId,
          clientProfileId: dto.clientProfileId,
          keywordId: dto.keywordId,
          position: dto.position,
        },
        include: INCLUDE,
      });
      await this.audit.recordSafe({
        actorUserId,
        domain: 'SETTINGS',
        action: 'upwork.position.create',
        targetType: 'UpworkPosition',
        targetId: row.id,
        targetLabel: `${row.keyword.text} @ #${row.position}`,
        result: AuditResult.SUCCESS,
      });
      return row;
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(
          'a position entry for this date / developer / client / keyword already exists',
        );
      }
      throw err;
    }
  }

  async update(
    id: string,
    dto: UpdateUpworkPositionDto,
    actorUserId: string,
  ) {
    const existing = await this.findOne(id);
    if (
      dto.developerProfileId &&
      dto.developerProfileId !== existing.developerProfileId
    ) {
      await this.ensureDeveloper(dto.developerProfileId);
    }
    if (
      dto.clientProfileId &&
      dto.clientProfileId !== existing.clientProfileId
    ) {
      await this.ensureClient(dto.clientProfileId);
    }
    /* Keyword / developer validation runs whenever either end is
     * changing, because the invariant is cross-field. */
    const nextDevId = dto.developerProfileId ?? existing.developerProfileId;
    const nextKeywordId = dto.keywordId ?? existing.keywordId;
    if (
      dto.keywordId !== undefined ||
      dto.developerProfileId !== undefined
    ) {
      await this.ensureKeywordBelongsToDev(nextKeywordId, nextDevId);
    }

    try {
      const row = await this.prisma.upworkPosition.update({
        where: { id },
        data: {
          ...(dto.date !== undefined ? { date: new Date(dto.date) } : {}),
          ...(dto.developerProfileId !== undefined
            ? { developerProfileId: dto.developerProfileId }
            : {}),
          ...(dto.clientProfileId !== undefined
            ? { clientProfileId: dto.clientProfileId }
            : {}),
          ...(dto.keywordId !== undefined ? { keywordId: dto.keywordId } : {}),
          ...(dto.position !== undefined ? { position: dto.position } : {}),
        },
        include: INCLUDE,
      });
      await this.audit.recordSafe({
        actorUserId,
        domain: 'SETTINGS',
        action: 'upwork.position.update',
        targetType: 'UpworkPosition',
        targetId: row.id,
        targetLabel: `${row.keyword.text} @ #${row.position}`,
        result: AuditResult.SUCCESS,
      });
      return row;
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(
          'a position entry for this date / developer / client / keyword already exists',
        );
      }
      throw err;
    }
  }

  /* Batch create used by the create-form which lets the owner enter
   * several (keyword, position) rows for the same (date, dev, client)
   * in one shot. Enforces the "one row per (date, dev, client,
   * keyword)" rule: if ANY row would collide with an existing entry,
   * aborts with a 409 listing the conflicting keywords so the user
   * can go and edit those directly instead of silently overwriting. */
  async bulkCreate(dto: BulkUpworkPositionsDto, actorUserId: string) {
    await this.ensureDeveloper(dto.developerProfileId);
    await this.ensureClient(dto.clientProfileId);

    /* Validate every keyword belongs to the chosen dev — one DB round
     * trip instead of N. Any mismatch aborts before writes. */
    const keywordIds = Array.from(new Set(dto.rows.map((r) => r.keywordId)));
    const keywords = await this.prisma.upworkKeyword.findMany({
      where: { id: { in: keywordIds } },
    });
    if (keywords.length !== keywordIds.length) {
      throw new NotFoundException('one or more keywords not found');
    }
    for (const kw of keywords) {
      if (kw.profileId !== dto.developerProfileId) {
        throw new BadRequestException(
          `keyword "${kw.text}" does not belong to the selected developer profile`,
        );
      }
    }

    const date = new Date(dto.date);

    /* Collision check — list every keyword that already has a row
     * for this (date, dev, client). Cheaper than relying on the
     * UNIQUE constraint to fail one row at a time, and lets us
     * surface a human-readable list in the error. */
    const existing = await this.prisma.upworkPosition.findMany({
      where: {
        date,
        developerProfileId: dto.developerProfileId,
        clientProfileId: dto.clientProfileId,
        keywordId: { in: keywordIds },
      },
      include: { keyword: { select: { text: true } } },
    });
    if (existing.length > 0) {
      const words = existing
        .map((e) => `"${e.keyword.text}"`)
        .join(', ');
      throw new ConflictException(
        `Already recorded for this date, developer and client: ${words}. Edit those entries instead of re-creating them.`,
      );
    }

    const result = await this.prisma.$transaction(
      dto.rows.map((row) =>
        this.prisma.upworkPosition.create({
          data: {
            date,
            developerProfileId: dto.developerProfileId,
            clientProfileId: dto.clientProfileId,
            keywordId: row.keywordId,
            position: row.position,
          },
          include: INCLUDE,
        }),
      ),
    );

    await this.audit.recordSafe({
      actorUserId,
      domain: 'SETTINGS',
      action: 'upwork.position.bulk-create',
      targetType: 'UpworkPosition',
      targetId: `${dto.developerProfileId}:${dto.clientProfileId}:${dto.date}`,
      targetLabel: `${result.length} row${result.length === 1 ? '' : 's'}`,
      result: AuditResult.SUCCESS,
    });
    return result;
  }

  async remove(id: string, actorUserId: string) {
    const existing = await this.findOne(id);
    await this.prisma.upworkPosition.delete({ where: { id } });
    await this.audit.recordSafe({
      actorUserId,
      domain: 'SETTINGS',
      action: 'upwork.position.delete',
      targetType: 'UpworkPosition',
      targetId: id,
      targetLabel: `${existing.keyword.text} @ #${existing.position}`,
      result: AuditResult.SUCCESS,
    });
    return { id };
  }

  private async ensureDeveloper(id: string) {
    const p = await this.prisma.upworkProfile.findUnique({ where: { id } });
    if (!p) throw new NotFoundException(`developer profile ${id} not found`);
  }

  private async ensureClient(id: string) {
    const p = await this.prisma.upworkClientProfile.findUnique({
      where: { id },
    });
    if (!p) throw new NotFoundException(`client profile ${id} not found`);
  }

  private async ensureKeywordBelongsToDev(keywordId: string, devId: string) {
    const kw = await this.prisma.upworkKeyword.findUnique({
      where: { id: keywordId },
    });
    if (!kw) throw new NotFoundException(`keyword ${keywordId} not found`);
    if (kw.profileId !== devId)
      throw new BadRequestException(
        'keyword does not belong to the selected developer profile',
      );
  }
}

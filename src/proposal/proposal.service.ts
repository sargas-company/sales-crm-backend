import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { Prisma, ProposalSource, ProposalStatus, ProposalType } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { CreateManualProposalDto } from './dto/create-manual-proposal.dto';
import { CreateProposalDto } from './dto/create-proposal.dto';
import { ListProposalsDto } from './dto/list-proposals.dto';
import { ProposalAnalyticsDto } from './dto/proposal-analytics.dto';
import { UpdateProposalDto } from './dto/update-proposal.dto';

const USER_SELECT = { id: true, email: true, firstName: true, lastName: true };
const PROPOSAL_INCLUDE = {
  user: { select: USER_SELECT },
  account: { include: { platform: true } },
  platform: true,
  lead: {
    select: {
      id: true,
      number: true,
      firstName: true,
      lastName: true,
      companyName: true,
    },
  },
  jobPost: {
    select: {
      id: true,
      title: true,
      jobUrl: true,
      budget: true,
      budgetMin: true,
      budgetMax: true,
      budgetCurrency: true,
      budgetType: true,
      country: true,
      city: true,
      experienceLevel: true,
      hoursPerWeek: true,
      postedAt: true,
    },
  },
} as const;

const PROPOSAL_DETAIL_INCLUDE = {
  ...PROPOSAL_INCLUDE,
  statusHistory: {
    orderBy: { changedAt: 'desc' as const },
    include: { changedByUser: { select: USER_SELECT } },
  },
  followups: {
    orderBy: { occurredAt: 'desc' as const },
    include: { createdByUser: { select: USER_SELECT } },
  },
} as const;

// Statuses that pin the proposal as "closed" — setting any of them
// writes closedAt. Moving back out of a terminal status clears it.
const TERMINAL_STATUSES: ReadonlySet<ProposalStatus> = new Set([
  ProposalStatus.Suspended,
  ProposalStatus.Closed,
  ProposalStatus.Won,
  ProposalStatus.Lost,
]);

@Injectable()
export class ProposalService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateProposalDto, userId: string) {
    const isBid = dto.proposalType === ProposalType.Bid;

    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.proposal.create({
        data: {
          title: dto.title,
          accountId: dto.accountId,
          platformId: dto.platformId,
          proposalType: dto.proposalType,
          jobUrl: dto.jobUrl,
          boosted: isBid ? (dto.boosted ?? false) : false,
          connects: isBid ? (dto.connects ?? 0) : 0,
          boostedConnects: isBid && dto.boosted ? (dto.boostedConnects ?? 0) : 0,
          coverLetter: dto.coverLetter,
          vacancy: dto.vacancy,
          userId,
        },
        include: PROPOSAL_INCLUDE,
      });

      await tx.proposalStatusHistory.create({
        data: {
          proposalId: proposal.id,
          status: proposal.status,
          changedByUserId: userId,
        },
      });

      return proposal;
    });
  }

  /** Snapshot numbers for the Proposals analytics dashboard.
   *  Filter by `createdAt` in the given range and (optionally) by
   *  type. All aggregates run in parallel. */
  async analytics(dto: ProposalAnalyticsDto) {
    const to = dto.to ? new Date(dto.to) : new Date();
    const defaultFrom = new Date(to);
    defaultFrom.setDate(defaultFrom.getDate() - 30);
    const from = dto.from ? new Date(dto.from) : defaultFrom;

    const where: Prisma.ProposalWhereInput = {
      createdAt: { gte: from, lte: to },
      ...(dto.type ? { proposalType: dto.type } : {}),
      ...(dto.userId ? { userId: dto.userId } : {}),
    };

    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      total,
      byStatusRows,
      byTypeRows,
      sentCount,
      viewedCount,
      repliedCount,
      wonCount,
      lostCount,
      needsFollowupCount,
      connectsAgg,
      followupsAgg,
      boostedCountRows,
      boostedRepliedRows,
      boostedWonRows,
    ] = await Promise.all([
      this.prisma.proposal.count({ where }),
      this.prisma.proposal.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      this.prisma.proposal.groupBy({
        by: ['proposalType'],
        where,
        _count: { _all: true },
      }),
      // Sent-or-further — anything past Draft.
      this.prisma.proposal.count({
        where: {
          ...where,
          status: { not: ProposalStatus.Draft },
        },
      }),
      this.prisma.proposal.count({
        where: {
          ...where,
          status: {
            in: [
              ProposalStatus.Viewed,
              ProposalStatus.Replied,
              ProposalStatus.Suspended,
              ProposalStatus.Closed,
              ProposalStatus.Won,
              ProposalStatus.Lost,
            ],
          },
        },
      }),
      this.prisma.proposal.count({
        where: {
          ...where,
          status: {
            in: [
              ProposalStatus.Replied,
              ProposalStatus.Suspended,
              ProposalStatus.Closed,
              ProposalStatus.Won,
              ProposalStatus.Lost,
            ],
          },
        },
      }),
      this.prisma.proposal.count({
        where: { ...where, status: ProposalStatus.Won },
      }),
      this.prisma.proposal.count({
        where: { ...where, status: ProposalStatus.Lost },
      }),
      // Needs-follow-up rule — mirrors the list filter. Proposals
      // with follow-up tracking OFF never count as stale.
      this.prisma.proposal.count({
        where: {
          ...where,
          status: ProposalStatus.Replied,
          closedAt: null,
          followupsEnabled: true,
          followups: { none: { occurredAt: { gte: cutoff } } },
        },
      }),
      this.prisma.proposal.aggregate({
        where,
        _sum: { connects: true, boostedConnects: true },
      }),
      this.prisma.proposalFollowup.count({
        where: { proposal: where },
      }),
      this.prisma.proposal.groupBy({
        by: ['boosted'],
        where,
        _count: { _all: true },
      }),
      this.prisma.proposal.groupBy({
        by: ['boosted'],
        where: {
          ...where,
          status: {
            in: [
              ProposalStatus.Replied,
              ProposalStatus.Suspended,
              ProposalStatus.Closed,
              ProposalStatus.Won,
              ProposalStatus.Lost,
            ],
          },
        },
        _count: { _all: true },
      }),
      this.prisma.proposal.groupBy({
        by: ['boosted'],
        where: { ...where, status: ProposalStatus.Won },
        _count: { _all: true },
      }),
    ]);

    const byStatus: Record<ProposalStatus, number> = {
      Draft: 0,
      Sent: 0,
      Viewed: 0,
      Replied: 0,
      Suspended: 0,
      Closed: 0,
      Won: 0,
      Lost: 0,
    };
    for (const row of byStatusRows) {
      byStatus[row.status] = row._count._all;
    }

    const byType: Record<ProposalType, number> = {
      Bid: 0,
      Invite: 0,
      DirectMessage: 0,
    };
    for (const row of byTypeRows) {
      byType[row.proposalType] = row._count._all;
    }

    const baseConnects = connectsAgg._sum.connects ?? 0;
    const boostConnects = connectsAgg._sum.boostedConnects ?? 0;
    const connectsSpent = baseConnects + boostConnects;

    const avgFollowupsPerProposal =
      total > 0 ? followupsAgg / total : 0;

    const byBoostedCount: Record<'true' | 'false', number> = { true: 0, false: 0 };
    for (const row of boostedCountRows) {
      byBoostedCount[row.boosted ? 'true' : 'false'] = row._count._all;
    }
    const byBoostedReplied: Record<'true' | 'false', number> = { true: 0, false: 0 };
    for (const row of boostedRepliedRows) {
      byBoostedReplied[row.boosted ? 'true' : 'false'] = row._count._all;
    }
    const byBoostedWon: Record<'true' | 'false', number> = { true: 0, false: 0 };
    for (const row of boostedWonRows) {
      byBoostedWon[row.boosted ? 'true' : 'false'] = row._count._all;
    }

    /* Personal-cockpit derivations — only when the query is scoped
     * to a single owner. The Overall view gets zeros (no meaningful
     * "progress to next reply" across a whole team).
     *
     *  bidsSinceLastReply: bids sent since the latest Replied status
     *  dailyBidCounts: bids-per-day buckets over the window (one row
     *                  per calendar day, zero-filled on the client). */
    let bidsSinceLastReply = 0;
    let dailyBidCounts: Array<{ date: string; count: number }> = [];
    if (dto.userId) {
      // Pick the most recent Replied transition across all this user's
      // proposals. Querying `proposalStatusHistory` directly (not
      // `proposal` + its history) avoids ordering by the proposal's
      // own updatedAt — a comment edit on an old Replied proposal
      // must not win over a newer Replied on a different proposal.
      const latestReply = await this.prisma.proposalStatusHistory.findFirst({
        where: {
          status: ProposalStatus.Replied,
          proposal: { userId: dto.userId },
        },
        orderBy: { changedAt: 'desc' },
        select: { changedAt: true },
      });
      const lastReplyAt = latestReply?.changedAt ?? null;

      bidsSinceLastReply = await this.prisma.proposal.count({
        where: {
          userId: dto.userId,
          proposalType: ProposalType.Bid,
          sentAt: lastReplyAt
            ? { gt: lastReplyAt }
            : { not: null },
        },
      });

      const rawDaily = await this.prisma.$queryRaw<
        Array<{ day: Date; count: bigint }>
      >`
        SELECT date_trunc('day', "sentAt") AS day, COUNT(*)::bigint AS count
        FROM "Proposal"
        WHERE "userId" = ${dto.userId}
          AND "proposalType" = 'Bid'
          AND "sentAt" IS NOT NULL
          AND "sentAt" >= ${from}
          AND "sentAt" <= ${to}
        GROUP BY day
        ORDER BY day ASC
      `;
      dailyBidCounts = rawDaily.map((r) => ({
        date: r.day.toISOString().slice(0, 10),
        count: Number(r.count),
      }));
    }

    return {
      range: { from: from.toISOString(), to: to.toISOString() },
      total,
      byStatus,
      byType,
      funnel: {
        sent: sentCount,
        viewed: viewedCount,
        replied: repliedCount,
        won: wonCount,
        lost: lostCount,
      },
      needsFollowup: needsFollowupCount,
      connectsSpent,
      avgFollowupsPerProposal,
      boost: {
        boostedCount: byBoostedCount['true'],
        unboostedCount: byBoostedCount['false'],
        baseConnects,
        boostConnects,
        avgConnectsPerProposal: total > 0 ? connectsSpent / total : 0,
        avgBoostConnectsOnBoosted:
          byBoostedCount['true'] > 0 ? boostConnects / byBoostedCount['true'] : 0,
        boostedReplied: byBoostedReplied['true'],
        boostedWon: byBoostedWon['true'],
        unboostedReplied: byBoostedReplied['false'],
        unboostedWon: byBoostedWon['false'],
      },
      personal: {
        bidsSinceLastReply,
        dailyBidCounts,
      },
    };
  }

  /** Manual, stand-alone "New proposal" flow — not tied to a job
   *  post. Bids can only be created via the Job Post path (the DTO
   *  rejects Bid with `IsIn`); Invite / DirectMessage both start at
   *  `Replied` (the client already reached out to us, the invite /
   *  DM IS the reply). */
  async createManual(dto: CreateManualProposalDto, userId: string) {
    const upwork = await this.prisma.platform.findUnique({
      where: { slug: 'upwork' },
      select: { id: true },
    });
    if (!upwork) {
      throw new NotFoundException('Upwork platform not seeded');
    }

    return this.prisma.$transaction(async (tx) => {
      const proposal = await tx.proposal.create({
        data: {
          title: dto.title,
          proposalType: dto.proposalType,
          jobUrl: dto.jobUrl,
          comment: dto.comment,
          platformId: upwork.id,
          source: ProposalSource.manual,
          status: ProposalStatus.Replied,
          userId,
        },
        include: PROPOSAL_DETAIL_INCLUDE,
      });

      await tx.proposalStatusHistory.create({
        data: {
          proposalId: proposal.id,
          status: ProposalStatus.Replied,
          changedByUserId: userId,
        },
      });

      if (dto.leadId) {
        try {
          await tx.lead.update({
            where: { id: dto.leadId },
            data: { proposalId: proposal.id },
          });
        } catch (err) {
          if ((err as { code?: string }).code === 'P2025') {
            throw new NotFoundException('Lead not found');
          }
          throw err;
        }
        // Re-fetch so the returned proposal carries the linked lead's details.
        return tx.proposal.findUniqueOrThrow({
          where: { id: proposal.id },
          include: PROPOSAL_DETAIL_INCLUDE,
        });
      }

      return proposal;
    });
  }

  async list(dto: ListProposalsDto) {
    const where: Prisma.ProposalWhereInput = {};

    if (dto.type) where.proposalType = dto.type;
    if (dto.statuses?.length) where.status = { in: dto.statuses };

    if (dto.search) {
      where.OR = [
        { title: { contains: dto.search, mode: 'insensitive' } },
        { jobUrl: { contains: dto.search, mode: 'insensitive' } },
      ];
    }

    if (dto.createdFrom || dto.createdTo) {
      where.createdAt = {};
      if (dto.createdFrom) where.createdAt.gte = new Date(dto.createdFrom);
      if (dto.createdTo) where.createdAt.lte = new Date(dto.createdTo);
    }

    /* "Needs follow-up" is derived, not stored. The rule mirrors the
     * client-side computation on the proposal list: status == Replied,
     * not yet closed, and no follow-up recorded in the last 7 days
     * (including the "no follow-ups at all" case, which satisfies
     * `followups: { none: { … } }` trivially). */
    if (dto.needsFollowup) {
      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      where.status = ProposalStatus.Replied;
      where.closedAt = null;
      where.followupsEnabled = true;
      where.followups = { none: { occurredAt: { gte: cutoff } } };
    }

    const limit = dto.limit ?? 20;
    const offset = dto.offset ?? 0;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.proposal.findMany({
        where,
        include: {
          ...PROPOSAL_INCLUDE,
          followups: {
            orderBy: { occurredAt: 'desc' as const },
            take: 1,
            select: { id: true, occurredAt: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.proposal.count({ where }),
    ]);

    return {
      rows,
      pagination: { limit, offset, total },
    };
  }

  async findOne(id: string) {
    const proposal = await this.prisma.proposal.findUnique({
      where: { id },
      include: PROPOSAL_DETAIL_INCLUDE,
    });
    if (!proposal) throw new NotFoundException('Proposal not found');
    return proposal;
  }

  /** Owner-only toggle for follow-up tracking on a single proposal.
   *  No history entry is written — this is a minor administrative
   *  flag, not a status transition. */
  async setFollowupsEnabled(id: string, enabled: boolean) {
    const existing = await this.prisma.proposal.findUnique({
      where: { id },
      select: { id: true, proposalType: true, status: true },
    });
    if (!existing) throw new NotFoundException('Proposal not found');

    /* Bids only get follow-up tracking once the client has replied —
     * before that there is nothing to follow up on. Invites / DMs are
     * already at Replied from creation, so they can be toggled any
     * time. */
    if (
      enabled &&
      existing.proposalType === ProposalType.Bid &&
      existing.status !== ProposalStatus.Replied
    ) {
      throw new BadRequestException(
        'Follow-ups become available only after the Bid reaches the Replied status',
      );
    }

    return this.prisma.proposal.update({
      where: { id },
      include: PROPOSAL_DETAIL_INCLUDE,
      data: { followupsEnabled: enabled },
    });
  }

  async update(id: string, dto: UpdateProposalDto, userId: string) {
    const current = await this.prisma.proposal.findUnique({
      where: { id },
      select: { id: true, status: true, proposalType: true },
    });
    if (!current) throw new NotFoundException('Proposal not found');

    const effectiveType = dto.proposalType ?? current.proposalType;
    const isBid = effectiveType === ProposalType.Bid;
    const nextStatus = dto.status;
    const statusChanged = nextStatus !== undefined && nextStatus !== current.status;
    const sentAt =
      statusChanged && nextStatus === ProposalStatus.Sent ? new Date() : undefined;

    let closedAtPatch: { closedAt: Date | null } | undefined;
    if (statusChanged) {
      if (TERMINAL_STATUSES.has(nextStatus!)) {
        closedAtPatch = { closedAt: new Date() };
      } else if (TERMINAL_STATUSES.has(current.status)) {
        closedAtPatch = { closedAt: null };
      }
    }

    const bidFields = isBid
      ? {
          boosted: dto.boosted,
          connects: dto.connects,
          ...(dto.boosted !== undefined && {
            boostedConnects: dto.boosted ? (dto.boostedConnects ?? 0) : 0,
          }),
        }
      : { boosted: false, connects: 0, boostedConnects: 0 };

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.proposal.update({
        where: { id },
        include: PROPOSAL_DETAIL_INCLUDE,
        data: {
          title: dto.title,
          accountId: dto.accountId,
          platformId: dto.platformId,
          proposalType: dto.proposalType,
          status: dto.status,
          jobUrl: dto.jobUrl,
          ...bidFields,
          coverLetter: dto.coverLetter,
          vacancy: dto.vacancy,
          comment: dto.comment,
          ...(sentAt !== undefined && { sentAt }),
          ...closedAtPatch,
        },
      });

      if (statusChanged) {
        await tx.proposalStatusHistory.create({
          data: {
            proposalId: id,
            status: nextStatus!,
            changedByUserId: userId,
          },
        });
      }

      /* Lead link — always unlink first (clears current side-relation),
       * then link the new lead if provided. Unique FK on Lead.proposalId
       * guarantees one lead ↔ one proposal; the new lead may already
       * belong to another proposal, in which case this is a silent
       * takeover (the FE picker filters unlinked to prevent it). */
      if (dto.leadId !== undefined) {
        await tx.lead.updateMany({
          where: { proposalId: id },
          data: { proposalId: null },
        });
        if (dto.leadId !== null) {
          try {
            await tx.lead.update({
              where: { id: dto.leadId },
              data: { proposalId: id },
            });
          } catch (err) {
            if ((err as { code?: string }).code === 'P2025') {
              throw new NotFoundException('Lead not found');
            }
            throw err;
          }
          return tx.proposal.findUniqueOrThrow({
            where: { id },
            include: PROPOSAL_DETAIL_INCLUDE,
          });
        }
        return tx.proposal.findUniqueOrThrow({
          where: { id },
          include: PROPOSAL_DETAIL_INCLUDE,
        });
      }

      return updated;
    });
  }

  async remove(id: string) {
    await this.findOne(id);
    return this.prisma.proposal.delete({ where: { id } });
  }
}

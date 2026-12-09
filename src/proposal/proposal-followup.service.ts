import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';

const USER_SELECT = { id: true, email: true, firstName: true, lastName: true };
const FOLLOWUP_INCLUDE = {
  createdByUser: { select: USER_SELECT },
} as const;

@Injectable()
export class ProposalFollowupService {
  constructor(private readonly prisma: PrismaService) {}

  async list(proposalId: string) {
    await this.assertProposal(proposalId);
    return this.prisma.proposalFollowup.findMany({
      where: { proposalId },
      include: FOLLOWUP_INCLUDE,
      orderBy: { occurredAt: 'desc' },
    });
  }

  async create(proposalId: string, dto: CreateFollowupDto, userId: string) {
    await this.assertProposal(proposalId);
    return this.prisma.proposalFollowup.create({
      data: {
        proposalId,
        occurredAt: new Date(dto.occurredAt),
        note: dto.note,
        createdByUserId: userId,
      },
      include: FOLLOWUP_INCLUDE,
    });
  }

  async update(proposalId: string, followupId: string, dto: UpdateFollowupDto) {
    const existing = await this.prisma.proposalFollowup.findUnique({
      where: { id: followupId },
    });
    if (!existing || existing.proposalId !== proposalId) {
      throw new NotFoundException('Follow-up not found');
    }

    return this.prisma.proposalFollowup.update({
      where: { id: followupId },
      data: {
        ...(dto.occurredAt !== undefined && {
          occurredAt: new Date(dto.occurredAt),
        }),
        ...(dto.note !== undefined && { note: dto.note }),
      },
      include: FOLLOWUP_INCLUDE,
    });
  }

  async remove(proposalId: string, followupId: string) {
    const existing = await this.prisma.proposalFollowup.findUnique({
      where: { id: followupId },
    });
    if (!existing || existing.proposalId !== proposalId) {
      throw new NotFoundException('Follow-up not found');
    }
    await this.prisma.proposalFollowup.delete({ where: { id: followupId } });
  }

  private async assertProposal(proposalId: string) {
    const proposal = await this.prisma.proposal.findUnique({
      where: { id: proposalId },
      select: { id: true },
    });
    if (!proposal) throw new NotFoundException('Proposal not found');
  }
}

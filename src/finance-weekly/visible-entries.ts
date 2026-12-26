import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

/** Filter that drops entries of projects hidden from their fiscal month.
 *  Every query that counts or sums WeeklyEntry rows must include it. An
 *  entry with no FiscalMonthProject row counts as visible, so money can
 *  only leave the totals through an explicit hide. */
export async function visibleEntriesWhere(
  prisma: Pick<PrismaService, 'fiscalMonthProject'>,
  fiscalMonthIds?: string[],
): Promise<Prisma.WeeklyEntryWhereInput> {
  const hidden = await prisma.fiscalMonthProject.findMany({
    where: {
      hiddenAt: { not: null },
      ...(fiscalMonthIds ? { fiscalMonthId: { in: fiscalMonthIds } } : {}),
    },
    select: { fiscalMonthId: true, projectId: true },
  });
  if (hidden.length === 0) return {};

  const projectIdsByMonth = new Map<string, string[]>();
  for (const h of hidden) {
    const ids = projectIdsByMonth.get(h.fiscalMonthId) ?? [];
    ids.push(h.projectId);
    projectIdsByMonth.set(h.fiscalMonthId, ids);
  }
  return {
    NOT: {
      OR: Array.from(projectIdsByMonth, ([fiscalMonthId, projectIds]) => ({
        projectId: { in: projectIds },
        fiscalWeek: { fiscalMonthId },
      })),
    },
  };
}

import { afterAll, describe, expect, it } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { PaymentStatus, Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';

import { PrismaService } from '../prisma/prisma.service';
import { FinanceAnalyticsService } from './finance-analytics.service';
import { FinanceWeeklyService } from './finance-weekly.service';
import { visibleEntriesWhere } from './visible-entries';

/* Integration tests against the local test Postgres. Every case runs in
 * a transaction that is always rolled back, so nothing is left behind. */
const prisma = new PrismaClient();
class Rollback extends Error {}

const YEAR = 2099;

async function seedMonth(tx: Prisma.TransactionClient, seq: number) {
  const start = new Date(Date.UTC(YEAR, seq - 1, 1));
  const end = new Date(Date.UTC(YEAR, seq - 1, 14));
  return tx.fiscalMonth.create({
    data: {
      year: YEAR,
      sequenceInYear: seq,
      startDate: start,
      endDate: end,
      weeksCount: 2,
      label: `M${seq} ${YEAR}`,
      weeks: {
        create: [1, 2].map((i) => ({
          indexInMonth: i,
          startDate: start,
          endDate: end,
          label: `W${i}`,
        })),
      },
    },
    include: { weeks: { orderBy: { indexInMonth: 'asc' } } },
  });
}

async function withScenario(
  run: (ctx: {
    db: PrismaService;
    svc: FinanceWeeklyService;
    analytics: FinanceAnalyticsService;
    june: Awaited<ReturnType<typeof seedMonth>>;
    july: Awaited<ReturnType<typeof seedMonth>>;
    acme: { id: string };
    beta: { id: string };
    pay: (
      weekId: string,
      projectId: string,
      amount: string,
      status?: PaymentStatus,
    ) => Promise<unknown>;
  }) => Promise<void>,
) {
  await prisma
    .$transaction(
      async (tx) => {
        const db = new Proxy(tx, {
          get: (target, key) =>
            key === '$transaction'
              ? (ops: Promise<unknown>[]) => Promise.all(ops)
              : target[key as keyof typeof target],
        }) as unknown as PrismaService;
        const svc = new FinanceWeeklyService(db);
        const tag = randomUUID().slice(0, 8);
        const acme = await tx.project.create({ data: { name: `Acme ${tag}` } });
        const beta = await tx.project.create({ data: { name: `Beta ${tag}` } });
        await run({
          db,
          svc,
          analytics: new FinanceAnalyticsService(db),
          june: await seedMonth(tx, 6),
          july: await seedMonth(tx, 7),
          acme,
          beta,
          pay: (fiscalWeekId, projectId, amount, status = 'received') =>
            svc.upsertEntry({ fiscalWeekId, projectId, amount, status }),
        });
        throw new Rollback();
      },
      { timeout: 30_000 },
    )
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
}

const rowIds = (o: { projects: Array<{ id: string }> }) =>
  o.projects.map((p) => p.id);

afterAll(() => prisma.$disconnect());

describe('payments grid month roster', () => {
  it('starts every month empty and offers all projects', () =>
    withScenario(async ({ svc, july, acme, beta }) => {
      const o = await svc.overview(july.id);
      expect(o.projects).toEqual([]);
      expect(o.kpi.total).toBe('0.00');
      expect(o.availableProjects.map((p) => p.id)).toEqual(
        expect.arrayContaining([acme.id, beta.id]),
      );
    }));

  it('adds a project to one month only', () =>
    withScenario(async ({ svc, june, july, acme }) => {
      await svc.addProjectToMonth(july.id, acme.id);
      await svc.addProjectToMonth(july.id, acme.id);
      expect(rowIds(await svc.overview(july.id))).toEqual([acme.id]);
      expect(rowIds(await svc.overview(june.id))).toEqual([]);
    }));

  it('hides a paid project from one month and restores it untouched', () =>
    withScenario(
      async ({ db, svc, analytics, june, july, acme, beta, pay }) => {
        await pay(june.weeks[0].id, acme.id, '500');
        await pay(july.weeks[0].id, acme.id, '1000.50');
        await pay(july.weeks[1].id, acme.id, '200', 'in_transit');
        await pay(july.weeks[0].id, beta.id, '70');
        const before = await svc.overview(july.id);
        const entriesBefore = await db.weeklyEntry.findMany({
          where: { projectId: acme.id },
          orderBy: { id: 'asc' },
        });

        await svc.removeProjectFromMonth(july.id, acme.id);

        const hidden = await svc.overview(july.id);
        expect(rowIds(hidden)).toEqual([beta.id]);
        expect(hidden.kpi.total).toBe('70.00');
        expect(hidden.predictions.byDate.flatMap((b) => b.projectIds)).toEqual([
          beta.id,
        ]);
        expect(
          hidden.availableProjects.find((p) => p.id === acme.id),
        ).toMatchObject({ savedCount: 2, savedTotal: '1200.50' });
        expect((await svc.listFlat(july.id)).rows).toHaveLength(1);
        const registry = await svc.listEntries({ projectId: acme.id });
        expect(registry.rows.map((r) => r.monthId)).toEqual([june.id]);
        expect(registry.pagination.total).toBe(1);
        const year = await analytics.summary({ year: YEAR });
        expect(year.yearOverview.totalReceived).toBe(570);
        expect(year.pipeline.totalPipeline).toBe(0);
        expect((await svc.overview(june.id)).kpi.total).toBe('500.00');

        await svc.addProjectToMonth(july.id, acme.id);

        expect(await svc.overview(july.id)).toEqual(before);
        expect(
          await db.weeklyEntry.findMany({
            where: { projectId: acme.id },
            orderBy: { id: 'asc' },
          }),
        ).toEqual(entriesBefore);
      },
    ));

  it('drops the roster row when the removed project has no entries', () =>
    withScenario(async ({ db, svc, july, acme }) => {
      await svc.addProjectToMonth(july.id, acme.id);
      await svc.removeProjectFromMonth(july.id, acme.id);
      expect(rowIds(await svc.overview(july.id))).toEqual([]);
      expect(
        await db.fiscalMonthProject.count({ where: { projectId: acme.id } }),
      ).toBe(0);
    }));

  it('keeps an entry without a roster row visible, and can hide it', () =>
    withScenario(async ({ db, svc, july, acme }) => {
      await db.weeklyEntry.create({
        data: {
          fiscalWeekId: july.weeks[0].id,
          projectId: acme.id,
          status: 'received',
          amount: 40,
        },
      });
      expect(await visibleEntriesWhere(db)).toEqual({});
      const o = await svc.overview(july.id);
      expect(rowIds(o)).toEqual([acme.id]);
      expect(o.kpi.total).toBe('40.00');

      await svc.removeProjectFromMonth(july.id, acme.id);
      expect((await svc.overview(july.id)).kpi.total).toBe('0.00');
    }));

  it('keeps a project in the month after its last cell is deleted', () =>
    withScenario(async ({ db, svc, july, acme, pay }) => {
      await pay(july.weeks[0].id, acme.id, '10');
      const entry = await db.weeklyEntry.findFirstOrThrow({
        where: { projectId: acme.id },
      });
      await svc.deleteEntry(entry.id);
      expect(rowIds(await svc.overview(july.id))).toEqual([acme.id]);
    }));

  it('brings a hidden project back when a payment is saved into it', () =>
    withScenario(async ({ svc, july, acme, pay }) => {
      await pay(july.weeks[0].id, acme.id, '10');
      await svc.removeProjectFromMonth(july.id, acme.id);
      await pay(july.weeks[1].id, acme.id, '5');
      expect((await svc.overview(july.id)).kpi.total).toBe('15.00');
    }));

  it('rejects unknown months and projects', () =>
    withScenario(async ({ svc, july, acme }) => {
      await expect(
        svc.addProjectToMonth(randomUUID(), acme.id),
      ).rejects.toThrow(NotFoundException);
      await expect(
        svc.removeProjectFromMonth(july.id, randomUUID()),
      ).rejects.toThrow(NotFoundException);
    }));
});

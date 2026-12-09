/**
 * Personal cadence seed — populates the Proposals list with 30 days
 * of Bid-type proposals so the "My scoreboard" cockpit (ring,
 * streak, daily cadence bars) can be QA'd with realistic shape.
 *
 * Idempotent: identifies its own rows by a title prefix marker
 * (`[cadence] `) and deletes them before re-creating. Does NOT touch
 * proposals without the marker.
 *
 * Local-only. Run via:
 *   APP_ENV=local npx tsx scripts/seed-cadence-demo.ts
 */
import * as dotenv from 'dotenv';
dotenv.config();

import {
  PrismaClient,
  ProposalStatus,
  ProposalType,
  ProposalSource,
} from '@prisma/client';

const prisma = new PrismaClient();

const MARKER = '[cadence] ';

/** How many bids on each day, newest-first (index 0 = today, 29 = 30 days ago). */
const DAILY_BIDS: number[] = [
  5, // today
  12,
  3,
  0, // quiet day
  8,
  15, // heavy day
  7,
  2,
  0,
  11,
  4,
  6,
  10,
  0,
  1,
  9,
  13, // heavy day
  3,
  0,
  5,
  7,
  2,
  14, // heavy day
  0,
  4,
  8,
  1,
  6,
  3,
  10, // 30 days ago
];

async function resolveUserIds(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: {
      isPortalUser: false,
      email: { notIn: ['tg-bot@internal'] },
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (users.length === 0)
    throw new Error('No admin users. Run the main seed first.');
  return users.map((u) => u.id);
}

async function resolveUpworkPlatformId(): Promise<string> {
  const p = await prisma.platform.findUnique({ where: { slug: 'upwork' } });
  if (!p) throw new Error('Upwork platform not found. Run the main seed first.');
  return p.id;
}

async function purgeDemo(): Promise<void> {
  const demo = await prisma.proposal.findMany({
    where: { title: { startsWith: MARKER } },
    select: { id: true },
  });
  if (demo.length) {
    await prisma.proposal.deleteMany({
      where: { id: { in: demo.map((p) => p.id) } },
    });
  }
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function main(): Promise<void> {
  if (process.env.APP_ENV !== 'local') {
    throw new Error('Refusing to run outside local env. Set APP_ENV=local.');
  }

  console.log('[cadence] purging previous demo rows…');
  await purgeDemo();

  const userIds = await resolveUserIds();
  const platformId = await resolveUpworkPlatformId();

  const today = new Date();
  today.setHours(10, 0, 0, 0); // normalize "today" to morning local

  let created = 0;
  for (const userId of userIds) {
    for (let dayOffset = 0; dayOffset < DAILY_BIDS.length; dayOffset++) {
      const count = DAILY_BIDS[dayOffset];
      const dayDate = new Date(today);
      dayDate.setDate(today.getDate() - dayOffset);

      for (let i = 0; i < count; i++) {
        const sentAt = new Date(dayDate);
        sentAt.setHours(randomInt(8, 20), randomInt(0, 59), 0, 0);

        const isBoosted = Math.random() < 0.3;
        const connects = randomInt(6, 16);
        const boostedConnects = isBoosted ? randomInt(10, 30) : 0;

        let status: ProposalStatus = ProposalStatus.Sent;
        if (dayOffset >= 2) {
          const r = Math.random();
          status =
            r < 0.08
              ? ProposalStatus.Replied
              : r < 0.4
                ? ProposalStatus.Viewed
                : r < 0.5
                  ? ProposalStatus.Lost
                  : ProposalStatus.Sent;
        }

        const title = `${MARKER}Bid ${dayOffset}·${i + 1}·${userId.slice(0, 4)}`;
        await prisma.proposal.create({
          data: {
            title,
            proposalType: ProposalType.Bid,
            status,
            platformId,
            boosted: isBoosted,
            connects,
            boostedConnects,
            sentAt,
            closedAt:
              status === ProposalStatus.Lost
                ? new Date(sentAt.getTime() + 3600_000)
                : null,
            userId,
            source: ProposalSource.manual,
            followupsEnabled: Math.random() < 0.15,
            createdAt: sentAt,
          },
        });

        created++;
      }
    }
  }

  console.log(
    `[cadence] created ${created} proposals across 30 days for ${userIds.length} user(s)`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

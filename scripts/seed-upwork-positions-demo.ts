/**
 * Upwork daily position-tracking demo seed:
 *   • UpworkClientProfile — 5 client accounts (firstName + optional
 *     lastName + country).
 *   • UpworkKeyword — upserted per dev-profile so UpworkPosition can
 *     FK to them (shared catalogue with weekly snapshots).
 *   • UpworkPosition — 14 days of daily position entries across the
 *     3 active demo profiles × 5 clients × their keyword catalogue.
 *
 * Idempotent: wipes every UpworkPosition row before reinserting
 * (standalone table — no dependents). Client profiles and keywords
 * are upserted in place.
 *
 * Local-only. Run via:
 *   APP_ENV=local npx tsx scripts/seed-upwork-positions-demo.ts
 */
import * as dotenv from 'dotenv';
dotenv.config();

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/* ─── Fixtures ────────────────────────────────────────────────── */

interface ClientSpec {
  firstName: string;
  lastName: string | null;
  country: string | null;
}

const CLIENTS: ClientSpec[] = [
  { firstName: 'ACME', lastName: 'US', country: 'United States' },
  { firstName: 'Nordic', lastName: 'Studio', country: 'Sweden' },
  { firstName: 'GreenHub', lastName: 'LLC', country: 'Germany' },
  { firstName: 'Daedalus', lastName: 'Labs', country: 'United Kingdom' },
  { firstName: 'ByteWorks', lastName: null, country: null },
];

interface QuerySpec {
  text: string;
  base: number;
  var: number;
}

interface DevSpec {
  firstName: string;
  lastName: string;
  queries: QuerySpec[];
}

const DEV_QUERIES: DevSpec[] = [
  {
    firstName: 'Vadym',
    lastName: 'Chervonchenko',
    queries: [
      { text: 'senior react developer', base: 6, var: 5 },
      { text: 'fullstack typescript engineer', base: 14, var: 8 },
      { text: 'nestjs backend engineer', base: 22, var: 10 },
    ],
  },
  {
    firstName: 'Olha',
    lastName: 'Kovalenko',
    queries: [
      { text: 'llm engineer', base: 11, var: 6 },
      { text: 'rag pipeline developer', base: 19, var: 9 },
    ],
  },
  {
    firstName: 'Anna',
    lastName: 'Petrenko',
    queries: [{ text: 'react native engineer', base: 28, var: 14 }],
  },
];

function seededRand(seed: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ─── Main ────────────────────────────────────────────────────── */

async function main() {
  if (process.env.APP_ENV !== 'local') {
    console.error('APP_ENV must be "local" to run this seed. Refusing.');
    process.exit(1);
  }
  console.log('Upwork position-tracking demo seed starting…');

  /* 1. Client profiles — upsert by (firstName, lastName). */
  const clientIds: string[] = [];
  for (const c of CLIENTS) {
    const existing = await prisma.upworkClientProfile.findFirst({
      where: { firstName: c.firstName, lastName: c.lastName },
    });
    if (existing) {
      const row = await prisma.upworkClientProfile.update({
        where: { id: existing.id },
        data: { country: c.country },
      });
      clientIds.push(row.id);
    } else {
      const row = await prisma.upworkClientProfile.create({
        data: {
          firstName: c.firstName,
          lastName: c.lastName,
          country: c.country,
        },
      });
      clientIds.push(row.id);
    }
  }
  console.log(`✓ Client profiles: ${clientIds.length}`);

  /* 2. Developer profiles + keyword catalogue — upsert keywords per
   *    dev (idempotent). Positions FK them, so they must exist first. */
  const devRows = await prisma.upworkProfile.findMany({
    where: {
      OR: DEV_QUERIES.map((d) => ({
        firstName: d.firstName,
        lastName: d.lastName,
      })),
    },
  });
  const devIdByName = new Map(
    devRows.map((r) => [`${r.firstName} ${r.lastName ?? ''}`.trim(), r.id]),
  );
  const resolvedDevs = DEV_QUERIES.filter((d) =>
    devIdByName.has(`${d.firstName} ${d.lastName}`.trim()),
  );
  if (resolvedDevs.length === 0) {
    console.error(
      'No matching UpworkProfile rows found. Run the upwork-demo seed first:',
    );
    console.error('  APP_ENV=local npx tsx scripts/seed-upwork-demo.ts');
    process.exit(1);
  }
  console.log(
    `✓ Developer profiles resolved: ${resolvedDevs.length}/${DEV_QUERIES.length}`,
  );

  /* keywordId[dev][queryText] */
  const keywordIdByDevQuery = new Map<string, Map<string, string>>();
  let kwN = 0;
  for (const dev of resolvedDevs) {
    const devId = devIdByName.get(`${dev.firstName} ${dev.lastName}`.trim())!;
    const perDev = new Map<string, string>();
    for (const q of dev.queries) {
      const kw = await prisma.upworkKeyword.upsert({
        where: { profileId_text: { profileId: devId, text: q.text } },
        create: {
          profileId: devId,
          text: q.text,
          isPrimary: false,
          isActive: true,
        },
        update: { isActive: true },
      });
      perDev.set(q.text, kw.id);
      kwN++;
    }
    keywordIdByDevQuery.set(devId, perDev);
  }
  console.log(`✓ Keywords upserted: ${kwN}`);

  /* 3. Positions — wipe and regenerate 14 days. */
  await prisma.upworkPosition.deleteMany({});

  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  const dayMs = 24 * 60 * 60 * 1000;
  const DAYS = 14;

  let posN = 0;
  for (let d = DAYS - 1; d >= 0; d--) {
    const date = new Date(now.getTime() - d * dayMs);

    for (const dev of resolvedDevs) {
      const devId = devIdByName.get(`${dev.firstName} ${dev.lastName}`.trim())!;
      const kwByText = keywordIdByDevQuery.get(devId)!;
      const rand = seededRand(`${devId}-${d}`);

      /* Each day each dev is checked from 2-3 clients, not all 5. */
      const clientPickCount = 2 + Math.floor(rand() * 2);
      const shuffledClients = [...clientIds].sort(() => rand() - 0.5);
      const pickedClients = shuffledClients.slice(0, clientPickCount);

      for (const clientId of pickedClients) {
        for (const q of dev.queries) {
          const drift = (rand() - 0.5) * q.var;
          const trend = -((DAYS - d) / DAYS) * 3;
          const position = Math.max(1, Math.round(q.base + drift + trend));
          const keywordId = kwByText.get(q.text)!;
          try {
            await prisma.upworkPosition.create({
              data: {
                date,
                developerProfileId: devId,
                clientProfileId: clientId,
                keywordId,
                position,
              },
            });
            posN++;
          } catch (err) {
            if (
              !(err instanceof Error) ||
              !err.message.includes('Unique constraint')
            ) {
              throw err;
            }
          }
        }
      }
    }
  }
  console.log(`✓ Position entries: ${posN}`);
  console.log('done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

/* eslint-disable no-console */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

import { AI_PRICING_VERSION, estimateUsdCost } from '../src/anthropic/pricing';

/**
 * One-off demo seed for the parts of Sales Analytics NOT covered by
 * `seed-analytics-demo.ts` (which handles JobPost + IngestEvent):
 *
 *   • AiUsageLedger — 30 days of fabricated Claude calls across both
 *     the gate (haiku) and evaluator (sonnet) models.
 *   • NotificationEvent + NotificationDelivery (channel=DISCORD) —
 *     today's Discord alert attempts (mostly SENT, a few FAILED) so
 *     the ScannerStatusCard's Discord Alerts tile is populated.
 *
 * LOCAL ONLY. Run through `make local-seed-analytics`.
 *
 * Idempotent: deletes only its own rows before reinserting — ledger
 * rows whose requestId starts with `demo-`, and notifications tagged
 * with the demo payload marker. No row is dated in the future.
 */

const GATE_MODEL = 'claude-haiku-5-5';
const EVAL_MODEL = 'claude-sonnet-5-5';
const GATE_OP = 'job-eval:gate';
const EVAL_OP = 'job-eval:evaluate';
const DEMO_REQUEST_PREFIX = 'demo-';

type Usage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
};

function rngFactory(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function pick(rng: () => number, min: number, max: number): number {
  return Math.round(min + rng() * (max - min));
}

function fabricateGateUsage(rng: () => number): Usage {
  const warm = rng() < 0.4;
  return {
    inputTokens: pick(rng, 800, 1600),
    outputTokens: pick(rng, 40, 220),
    cacheReadInputTokens: warm ? pick(rng, 300, 900) : 0,
    cacheCreationInputTokens: warm ? 0 : pick(rng, 0, 200),
  };
}

function fabricateEvalUsage(rng: () => number): Usage {
  const coldStart = rng() < 0.15;
  const warm = !coldStart && rng() < 0.65;
  return {
    inputTokens: pick(rng, 2500, 5500),
    outputTokens: pick(rng, 400, 1300),
    cacheReadInputTokens: warm ? pick(rng, 1200, 3400) : 0,
    cacheCreationInputTokens: coldStart ? pick(rng, 2000, 4200) : 0,
  };
}

async function main() {
  const appEnv = process.env.APP_ENV;
  if (appEnv !== 'local') {
    throw new Error(
      `refusing to seed: APP_ENV must be "local" (got "${appEnv ?? ''}")`,
    );
  }

  const prisma = new PrismaClient();
  const rng = rngFactory(20261019);

  const DAYS = 30;
  const now = new Date();
  const startOfTodayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  const deleted = await prisma.aiUsageLedger.deleteMany({
    where: { requestId: { startsWith: DEMO_REQUEST_PREFIX } },
  });
  console.log(
    `[seed-ai-spend-demo] wiped ${deleted.count} prior demo ledger rows`,
  );

  const rows: Array<{
    createdAt: Date;
    model: string;
    operation: string;
    usage: Usage;
    latencyMs: number;
    requestId: string;
  }> = [];

  for (let d = DAYS - 1; d >= 0; d--) {
    const dayStart = new Date(startOfTodayUtc.getTime() - d * 86_400_000);

    const isSilent = d === 24 || d === 17;
    const isSpike = d === 0 || d === 3 || d === 11;
    const base = Math.round(10 + 6 * Math.sin((d / 30) * Math.PI * 2));
    const total = isSilent
      ? pick(rng, 0, 2)
      : isSpike
        ? pick(rng, 38, 55)
        : base + pick(rng, -3, 4);

    for (let i = 0; i < total; i++) {
      const minuteOfDay = pick(rng, 0, 23 * 60 + 59);
      const createdAt = new Date(dayStart.getTime() + minuteOfDay * 60_000);
      if (createdAt > now) continue;

      const isEval = rng() < 0.4;
      const model = isEval ? EVAL_MODEL : GATE_MODEL;
      const operation = isEval ? EVAL_OP : GATE_OP;
      const usage = isEval ? fabricateEvalUsage(rng) : fabricateGateUsage(rng);
      const latencyMs = isEval ? pick(rng, 1800, 7800) : pick(rng, 350, 1500);
      const requestId = `${DEMO_REQUEST_PREFIX}${d}-${i}-${Math.floor(rng() * 1e9).toString(36)}`;

      rows.push({ createdAt, model, operation, usage, latencyMs, requestId });
    }
  }

  const CHUNK = 200;
  let written = 0;
  let totalUsd = 0;

  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    const data = slice.map((r) => {
      const estimatedCostUsd = estimateUsdCost(r.model, r.usage);
      totalUsd += estimatedCostUsd;
      return {
        createdAt: r.createdAt,
        model: r.model,
        operation: r.operation,
        inputTokens: r.usage.inputTokens,
        outputTokens: r.usage.outputTokens,
        cacheReadInputTokens: r.usage.cacheReadInputTokens,
        cacheCreationInputTokens: r.usage.cacheCreationInputTokens,
        latencyMs: r.latencyMs,
        requestId: r.requestId,
        relatedJobPostId: null,
        estimatedCostUsd,
        pricingVersion: AI_PRICING_VERSION,
      };
    });
    await prisma.aiUsageLedger.createMany({ data });
    written += slice.length;
  }

  console.log(
    `[seed-ai-spend-demo] AiUsageLedger: inserted ${written} rows across ${DAYS} days — approx total $${totalUsd.toFixed(
      4,
    )}`,
  );

  // ─── Discord-alert notifications (today window) ────────────────
  //
  // ScannerStatusCard reads `discordAlertsInPeriod` (SENT) and
  // `discordDeliveryErrors` (FAILED), both counted today. We seed
  // JOB_POST_MATCH events because that's the type the live scanner
  // emits for qualified posts; each event gets one Discord delivery
  // row attached.
  const demoMarker = { demo: 'sales-analytics-overview-seed' };
  const deletedEvents = await (prisma as any).notificationEvent.deleteMany({
    where: { payload: { path: ['demo'], equals: demoMarker.demo } },
  });
  console.log(
    `[seed-ai-spend-demo] NotificationEvent: wiped ${deletedEvents.count} prior demo events`,
  );

  const todaySentCount = 42;
  const todayFailedCount = 3;
  const todayStart = startOfTodayUtc;

  const notifRng = rngFactory(0xdc9a1157);
  const notifRows: Array<{ sent: boolean; createdAt: Date }> = [];
  for (let i = 0; i < todaySentCount; i++) {
    const min = pick(notifRng, 0, 23 * 60 + 50);
    notifRows.push({ sent: true, createdAt: new Date(todayStart.getTime() + min * 60_000) });
  }
  for (let i = 0; i < todayFailedCount; i++) {
    const min = pick(notifRng, 0, 23 * 60 + 50);
    notifRows.push({ sent: false, createdAt: new Date(todayStart.getTime() + min * 60_000) });
  }

  let notifWritten = 0;
  let sentWritten = 0;
  for (const r of notifRows) {
    if (r.createdAt > now) continue;
    const event = await (prisma as any).notificationEvent.create({
      data: {
        type: 'JOB_POST_MATCH',
        payload: { ...demoMarker, score: pick(notifRng, 50, 95) },
        createdAt: r.createdAt,
      },
    });
    await (prisma as any).notificationDelivery.create({
      data: {
        eventId: event.id,
        channel: 'DISCORD',
        status: r.sent ? 'SENT' : 'FAILED',
        failedAttempts: r.sent ? 0 : pick(notifRng, 1, 3),
        sentAt: r.sent ? r.createdAt : null,
        error: r.sent ? null : 'simulated: 503 from webhook (demo)',
        createdAt: r.createdAt,
        updatedAt: r.createdAt,
      },
    });
    notifWritten++;
    if (r.sent) sentWritten++;
  }

  console.log(
    `[seed-ai-spend-demo] NotificationDelivery: inserted ${notifWritten} rows (${sentWritten} SENT, ${notifWritten - sentWritten} FAILED) for today`,
  );

  await (prisma as any).$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

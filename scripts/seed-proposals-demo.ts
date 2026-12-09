/**
 * Proposals demo seed — populates the Proposals list with a wide
 * variety of states so an owner can QA every rendered cell: all 8
 * statuses, all 3 types, with/without connects + boost, with/without
 * comment, with/without follow-ups (fresh vs stale), with/without a
 * linked job post, and with/without typical job-post detail fields
 * (budget, rating, location).
 *
 * Idempotent: identifies its own rows by a title prefix marker
 * (`[demo] `) and deletes them before re-creating. Does NOT touch
 * proposals / job posts without the marker.
 *
 * Local-only. Run via:
 *   APP_ENV=local npx tsx scripts/seed-proposals-demo.ts
 */
import * as dotenv from 'dotenv';
dotenv.config();

import {
  PrismaClient,
  type Prisma,
  ProposalStatus,
  ProposalType,
  ProposalSource,
  JobPostStatus,
} from '@prisma/client';

const prisma = new PrismaClient();

const DEMO_MARKER = '[demo] ';
const now = () => new Date();
const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000);
const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);

/* ─── Job post fixtures ──────────────────────────────────────────
 * Each spec feeds a single proposal. Fields deliberately alternate
 * between "full" and "sparse" so the table renders a mix of empty
 * badges ("no budget", "no rate", "no location", …) and real data.
 */
interface JobSpec {
  key: string;
  title: string | null;
  jobUrl: string | null;
  budget: string | null;
  budgetType?: string | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  budgetCurrency?: string | null;
  country?: string | null;
  city?: string | null;
  experienceLevel?: string | null;
  hoursPerWeek?: string | null;
  postedAt?: Date | null;
  clientRating?: number | null;
  clientPaymentVerified?: boolean | null;
  clientHires?: number | null;
  totalSpent?: number | null;
  avgRatePaid?: number | null;
  hireRate?: number | null;
  matchScore?: number | null;
}

interface ProposalSpec {
  key: string;
  title: string;
  job: JobSpec | null; // null → proposal w/o linked job post
  type: ProposalType;
  status: ProposalStatus;
  boosted: boolean;
  connects: number;
  boostedConnects: number;
  comment: string | null;
  sentDaysAgo: number | null; // null → never sent (Draft)
  closedDaysAgo: number | null; // null → not closed
  followups: { hoursAgo?: number; daysAgo?: number; note: string | null }[];
  historyPath: ProposalStatus[]; // transitions after Draft, chronological
}

const JOB_FULL: JobSpec = {
  key: 'full-senior-react',
  title: 'Senior React + Node.js engineer for AI dashboard',
  jobUrl: 'https://www.upwork.com/jobs/~01demo_full_senior_react',
  budget: '$60–$90 /hr',
  budgetType: 'Hourly',
  budgetMin: 60,
  budgetMax: 90,
  budgetCurrency: 'USD',
  country: 'US',
  city: 'Austin',
  experienceLevel: 'Expert',
  hoursPerWeek: '30+ hrs/week',
  postedAt: daysAgo(3),
  clientRating: 4.95,
  clientPaymentVerified: true,
  clientHires: 42,
  totalSpent: 148_000,
  avgRatePaid: 72,
  hireRate: 0.68,
  matchScore: 87,
};

const JOB_FIXED: JobSpec = {
  key: 'fixed-mvp',
  title: 'Build Next.js MVP for B2B SaaS — 3 pages',
  jobUrl: 'https://www.upwork.com/jobs/~01demo_fixed_mvp',
  budget: '$2,500 (fixed)',
  budgetType: 'Fixed',
  budgetMin: 2500,
  budgetMax: 2500,
  budgetCurrency: 'USD',
  country: 'DE',
  city: 'Munich',
  experienceLevel: 'Intermediate',
  hoursPerWeek: null,
  postedAt: daysAgo(10),
  clientRating: 4.6,
  clientPaymentVerified: true,
  clientHires: 8,
  totalSpent: 22_300,
  avgRatePaid: null,
  hireRate: 0.5,
  matchScore: 72,
};

const JOB_SPARSE: JobSpec = {
  key: 'sparse-nestjs',
  title: 'NestJS API help',
  jobUrl: 'https://www.upwork.com/jobs/~01demo_sparse_nestjs',
  budget: null,
  budgetType: null,
  budgetMin: null,
  budgetMax: null,
  budgetCurrency: null,
  country: null,
  city: null,
  experienceLevel: null,
  hoursPerWeek: null,
  postedAt: daysAgo(1),
  clientRating: null,
  clientPaymentVerified: null,
  clientHires: null,
  totalSpent: null,
  avgRatePaid: null,
  hireRate: null,
  matchScore: null,
};

const JOB_NO_URL: JobSpec = {
  key: 'no-url-rn',
  title: 'React Native payment flow rewrite',
  jobUrl: null,
  budget: '$45 /hr',
  budgetType: 'Hourly',
  budgetMin: 45,
  budgetMax: 45,
  budgetCurrency: 'USD',
  country: 'GB',
  city: 'London',
  experienceLevel: 'Intermediate',
  hoursPerWeek: '10–30 hrs/week',
  postedAt: daysAgo(6),
  clientRating: 4.2,
  clientPaymentVerified: false,
  clientHires: 2,
  totalSpent: 3_400,
  avgRatePaid: 38,
  hireRate: null,
  matchScore: 61,
};

const JOB_EU_ENTERPRISE: JobSpec = {
  key: 'eu-enterprise',
  title: 'Enterprise data platform — Postgres + BullMQ migration',
  jobUrl: 'https://www.upwork.com/jobs/~01demo_eu_enterprise',
  budget: '$80–$120 /hr',
  budgetType: 'Hourly',
  budgetMin: 80,
  budgetMax: 120,
  budgetCurrency: 'USD',
  country: 'NL',
  city: 'Amsterdam',
  experienceLevel: 'Expert',
  hoursPerWeek: '30+ hrs/week',
  postedAt: daysAgo(14),
  clientRating: 4.9,
  clientPaymentVerified: true,
  clientHires: 61,
  totalSpent: 412_000,
  avgRatePaid: 95,
  hireRate: 0.74,
  matchScore: 93,
};

const JOB_COLD_CONSULT: JobSpec = {
  key: 'cold-consult',
  title: 'One-off architecture review (2h call)',
  jobUrl: 'https://www.upwork.com/jobs/~01demo_cold_consult',
  budget: null,
  budgetType: 'Fixed',
  budgetMin: null,
  budgetMax: null,
  budgetCurrency: null,
  country: 'US',
  city: null,
  experienceLevel: 'Expert',
  hoursPerWeek: 'Less than 10 hrs/week',
  postedAt: daysAgo(2),
  clientRating: null,
  clientPaymentVerified: null,
  clientHires: 1,
  totalSpent: null,
  avgRatePaid: null,
  hireRate: null,
  matchScore: 55,
};

const JOB_NO_TITLE: JobSpec = {
  key: 'no-title',
  title: null,
  jobUrl: 'https://www.upwork.com/jobs/~01demo_no_title',
  budget: '$20 /hr',
  budgetType: 'Hourly',
  budgetMin: 20,
  budgetMax: 20,
  budgetCurrency: 'USD',
  country: 'IN',
  city: null,
  experienceLevel: 'Entry',
  hoursPerWeek: null,
  postedAt: null,
  clientRating: 3.1,
  clientPaymentVerified: false,
  clientHires: null,
  totalSpent: null,
  avgRatePaid: null,
  hireRate: 0.12,
  matchScore: 23,
};

/* ─── Proposal fixtures ──────────────────────────────────────── */

const PROPOSALS: ProposalSpec[] = [
  /* Draft — never sent, bid with comment, no follow-ups. */
  {
    key: 'draft-bid',
    title: 'Senior React + Node.js engineer for AI dashboard',
    job: JOB_FULL,
    type: ProposalType.Bid,
    status: ProposalStatus.Draft,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: 'Still polishing the cover letter. Wait for US morning window.',
    sentDaysAgo: null,
    closedDaysAgo: null,
    followups: [],
    historyPath: [],
  },

  /* Sent — bid with connects, no boost, no follow-ups, no comment. */
  {
    key: 'sent-bid-plain',
    title: 'Build Next.js MVP for B2B SaaS — 3 pages',
    job: JOB_FIXED,
    type: ProposalType.Bid,
    status: ProposalStatus.Sent,
    boosted: false,
    connects: 8,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 1,
    closedDaysAgo: null,
    followups: [],
    historyPath: [ProposalStatus.Sent],
  },

  /* Sent — bid with boost, has comment. */
  {
    key: 'sent-bid-boost',
    title: 'Enterprise data platform — Postgres + BullMQ migration',
    job: JOB_EU_ENTERPRISE,
    type: ProposalType.Bid,
    status: ProposalStatus.Sent,
    boosted: true,
    connects: 14,
    boostedConnects: 25,
    comment: 'Boosted +25 to land in the first 5 proposals. Keep an eye.',
    sentDaysAgo: 2,
    closedDaysAgo: null,
    followups: [],
    historyPath: [ProposalStatus.Sent],
  },

  /* Viewed — bid with boost, has one fresh follow-up. */
  {
    key: 'viewed-bid-fresh-followup',
    title: 'React Native payment flow rewrite',
    job: JOB_NO_URL,
    type: ProposalType.Bid,
    status: ProposalStatus.Viewed,
    boosted: false,
    connects: 10,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 3,
    closedDaysAgo: null,
    followups: [{ hoursAgo: 20, note: 'Nudged about the Figma link.' }],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed],
  },

  /* Viewed — invite, connects stay 0, no comment. */
  {
    key: 'viewed-invite',
    title: 'NestJS API help',
    job: JOB_SPARSE,
    type: ProposalType.Invite,
    status: ProposalStatus.Viewed,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 4,
    closedDaysAgo: null,
    followups: [],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed],
  },

  /* Replied — fresh follow-up (within 7 days) → should NOT trigger
   * the "needs follow-up" badge. */
  {
    key: 'replied-fresh',
    title: 'One-off architecture review (2h call)',
    job: JOB_COLD_CONSULT,
    type: ProposalType.DirectMessage,
    status: ProposalStatus.Replied,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: 'They want a 2h slot this week. Confirming availability.',
    sentDaysAgo: 5,
    closedDaysAgo: null,
    followups: [
      { daysAgo: 2, note: 'Sent available time slots.' },
      { daysAgo: 4, note: 'Confirmed the scope — only architecture, no code.' },
    ],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed, ProposalStatus.Replied],
  },

  /* Replied — stale follow-up (>7 days) → SHOULD trigger the badge. */
  {
    key: 'replied-stale',
    title: 'Senior React + Node.js engineer for AI dashboard',
    job: null,
    type: ProposalType.Bid,
    status: ProposalStatus.Replied,
    boosted: true,
    connects: 10,
    boostedConnects: 20,
    comment: 'Replied once asking about budget — radio silence since.',
    sentDaysAgo: 22,
    closedDaysAgo: null,
    followups: [{ daysAgo: 12, note: 'Any update on the start date?' }],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed, ProposalStatus.Replied],
  },

  /* Replied — NO follow-ups at all → SHOULD trigger the badge. */
  {
    key: 'replied-nothing',
    title: 'Enterprise data platform — Postgres + BullMQ migration',
    job: null,
    type: ProposalType.Invite,
    status: ProposalStatus.Replied,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 9,
    closedDaysAgo: null,
    followups: [],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed, ProposalStatus.Replied],
  },

  /* Suspended — closedAt set, bid with boost history, comment. */
  {
    key: 'suspended',
    title: 'Build Next.js MVP for B2B SaaS — 3 pages',
    job: JOB_FIXED,
    type: ProposalType.Bid,
    status: ProposalStatus.Suspended,
    boosted: true,
    connects: 12,
    boostedConnects: 15,
    comment: 'Client got suspended by Upwork mid-conversation.',
    sentDaysAgo: 18,
    closedDaysAgo: 2,
    followups: [{ daysAgo: 15, note: 'They said they would come back with a scope doc.' }],
    historyPath: [
      ProposalStatus.Sent,
      ProposalStatus.Viewed,
      ProposalStatus.Replied,
      ProposalStatus.Suspended,
    ],
  },

  /* Closed (job closed), no connects (invite). */
  {
    key: 'closed-invite',
    title: 'Enterprise data platform — Postgres + BullMQ migration',
    job: JOB_EU_ENTERPRISE,
    type: ProposalType.Invite,
    status: ProposalStatus.Closed,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 30,
    closedDaysAgo: 5,
    followups: [],
    historyPath: [
      ProposalStatus.Sent,
      ProposalStatus.Viewed,
      ProposalStatus.Closed,
    ],
  },

  /* Won — the happy case with a full follow-up trail. */
  {
    key: 'won-bid',
    title: 'Senior React + Node.js engineer for AI dashboard',
    job: JOB_FULL,
    type: ProposalType.Bid,
    status: ProposalStatus.Won,
    boosted: true,
    connects: 14,
    boostedConnects: 30,
    comment: 'Signed 20h/week. Invoiced first week on 2026-11-30.',
    sentDaysAgo: 45,
    closedDaysAgo: 20,
    followups: [
      { daysAgo: 42, note: 'Thanks — looking forward to the call.' },
      { daysAgo: 38, note: 'Sent Zoom link for the intro call.' },
      { daysAgo: 30, note: 'Signed MSA + SoW.' },
    ],
    historyPath: [
      ProposalStatus.Sent,
      ProposalStatus.Viewed,
      ProposalStatus.Replied,
      ProposalStatus.Won,
    ],
  },

  /* Won — direct-message consult flow. */
  {
    key: 'won-consult',
    title: 'One-off architecture review (2h call)',
    job: JOB_COLD_CONSULT,
    type: ProposalType.DirectMessage,
    status: ProposalStatus.Won,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 28,
    closedDaysAgo: 12,
    followups: [
      { daysAgo: 25, note: 'Scheduled the call.' },
      { daysAgo: 13, note: 'Delivered the write-up.' },
    ],
    historyPath: [
      ProposalStatus.Sent,
      ProposalStatus.Replied,
      ProposalStatus.Won,
    ],
  },

  /* Lost — ghosted, boosted bid. */
  {
    key: 'lost-ghost',
    title: 'React Native payment flow rewrite',
    job: JOB_NO_URL,
    type: ProposalType.Bid,
    status: ProposalStatus.Lost,
    boosted: true,
    connects: 12,
    boostedConnects: 18,
    comment: 'They ghosted after asking about rate.',
    sentDaysAgo: 60,
    closedDaysAgo: 30,
    followups: [{ daysAgo: 55, note: 'Followed up on the rate question — no reply.' }],
    historyPath: [
      ProposalStatus.Sent,
      ProposalStatus.Viewed,
      ProposalStatus.Replied,
      ProposalStatus.Lost,
    ],
  },

  /* Lost — never got a view. */
  {
    key: 'lost-noview',
    title: 'NestJS API help',
    job: JOB_SPARSE,
    type: ProposalType.Bid,
    status: ProposalStatus.Lost,
    boosted: false,
    connects: 6,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 50,
    closedDaysAgo: 40,
    followups: [],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Lost],
  },

  /* Bid with no linked job post at all — exercises the empty jobPost
   * block on the preview page and null jobUrl in the list. */
  {
    key: 'orphan-bid',
    title: 'TypeScript migration consulting',
    job: null,
    type: ProposalType.Bid,
    status: ProposalStatus.Sent,
    boosted: false,
    connects: 6,
    boostedConnects: 0,
    comment: 'Manually created — not linked to a job post row.',
    sentDaysAgo: 2,
    closedDaysAgo: null,
    followups: [],
    historyPath: [ProposalStatus.Sent],
  },

  /* Invite — linked to a job post with NO title. Verifies the
   * "no title" empty badge both on the list and in the preview. */
  {
    key: 'invite-notitle',
    title: 'Mobile developer invite — retainer',
    job: JOB_NO_TITLE,
    type: ProposalType.Invite,
    status: ProposalStatus.Replied,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: null,
    sentDaysAgo: 4,
    closedDaysAgo: null,
    followups: [{ hoursAgo: 3, note: null }],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed, ProposalStatus.Replied],
  },

  /* DirectMessage from a project catalog — no job post attached. */
  {
    key: 'dm-catalog',
    title: 'Discovery call for a 2-week React engagement',
    job: null,
    type: ProposalType.DirectMessage,
    status: ProposalStatus.Viewed,
    boosted: false,
    connects: 0,
    boostedConnects: 0,
    comment: 'Came in through project catalog DM. Qualifying.',
    sentDaysAgo: 1,
    closedDaysAgo: null,
    followups: [],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed],
  },

  /* Bid that the owner is actively nursing — many follow-ups, still
   * in Replied, badge should NOT fire (latest follow-up fresh). */
  {
    key: 'active-nurture',
    title: 'Senior React + Node.js engineer for AI dashboard',
    job: JOB_FULL,
    type: ProposalType.Bid,
    status: ProposalStatus.Replied,
    boosted: false,
    connects: 10,
    boostedConnects: 0,
    comment: 'Hot lead — keep pinging weekly.',
    sentDaysAgo: 30,
    closedDaysAgo: null,
    followups: [
      { hoursAgo: 18, note: 'Shared updated availability for next week.' },
      { daysAgo: 7, note: 'Pricing recap.' },
      { daysAgo: 14, note: 'Portfolio: sent the 3 most relevant links.' },
      { daysAgo: 21, note: 'Clarified the stack.' },
    ],
    historyPath: [ProposalStatus.Sent, ProposalStatus.Viewed, ProposalStatus.Replied],
  },
];

/* ─── Helpers ────────────────────────────────────────────────── */

async function resolveUserId(): Promise<string> {
  const admin = await prisma.user.findUnique({
    where: { email: 'admin@test.com' },
    select: { id: true },
  });
  if (admin) return admin.id;
  const any = await prisma.user.findFirst({
    where: { isPortalUser: false },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!any) throw new Error('No admin user to attribute demo proposals to. Run the main seed first.');
  return any.id;
}

async function resolveUpworkPlatformId(): Promise<string> {
  const p = await prisma.platform.findUnique({ where: { slug: 'upwork' } });
  if (!p) throw new Error('Upwork platform not found. Run the main seed first.');
  return p.id;
}

function jobRawPayload(spec: JobSpec): Prisma.InputJsonValue {
  return {
    demoKey: spec.key,
    title: spec.title,
    jobUrl: spec.jobUrl,
    budget: spec.budget,
    country: spec.country,
    city: spec.city,
  };
}

async function purgeDemo(): Promise<void> {
  /* Delete demo proposals first (the title marker is unique to this
   * seed). Cascading onDelete removes history + follow-ups. Then
   * delete the demo job posts — they are identified by `rawPayload`
   * containing `demoKey`. */
  const demoProposals = await prisma.proposal.findMany({
    where: { title: { startsWith: DEMO_MARKER } },
    select: { id: true, jobPostId: true },
  });
  const demoJobPostIds = demoProposals
    .map((p) => p.jobPostId)
    .filter((id): id is string => Boolean(id));

  if (demoProposals.length) {
    await prisma.proposal.deleteMany({
      where: { id: { in: demoProposals.map((p) => p.id) } },
    });
  }

  /* Any orphan demo job posts without a linked proposal (previous
   * seed run interrupted, user converted + deleted, etc.). */
  await prisma.jobPost.deleteMany({
    where: {
      OR: [
        { id: { in: demoJobPostIds } },
        {
          AND: [
            { title: { startsWith: DEMO_MARKER } },
            { proposal: null },
          ],
        },
      ],
    },
  });

  console.log(
    `• Purged ${demoProposals.length} demo proposal(s) + ${demoJobPostIds.length} linked job post(s).`,
  );
}

/* ─── Main ────────────────────────────────────────────────────── */

async function main() {
  if (process.env.APP_ENV !== 'local') {
    console.error('❌  APP_ENV must be "local" to run this seed. Refusing.');
    process.exit(1);
  }
  console.log('🌱 Proposals demo seed starting…');

  const userId = await resolveUserId();
  const platformId = await resolveUpworkPlatformId();
  console.log(`✓ Attributing to user ${userId}.`);

  await purgeDemo();

  let proposalN = 0;
  let followupN = 0;
  let historyN = 0;
  let jobN = 0;

  for (const spec of PROPOSALS) {
    /* 1. Job post (optional). */
    let jobPostId: string | null = null;
    if (spec.job) {
      const job = await prisma.jobPost.create({
        data: {
          status: JobPostStatus.PROCESSED,
          rawText:
            spec.job.title ??
            'Untitled demo job (seeded without a title to exercise empty-state rendering).',
          rawPayload: jobRawPayload(spec.job),
          title: spec.job.title ? DEMO_MARKER + spec.job.title : null,
          jobUrl: spec.job.jobUrl,
          budget: spec.job.budget,
          budgetType: spec.job.budgetType ?? null,
          budgetMin: spec.job.budgetMin ?? null,
          budgetMax: spec.job.budgetMax ?? null,
          budgetCurrency: spec.job.budgetCurrency ?? null,
          country: spec.job.country ?? null,
          city: spec.job.city ?? null,
          experienceLevel: spec.job.experienceLevel ?? null,
          hoursPerWeek: spec.job.hoursPerWeek ?? null,
          postedAt: spec.job.postedAt ?? null,
          clientRating: spec.job.clientRating ?? null,
          clientPaymentVerified: spec.job.clientPaymentVerified ?? null,
          clientHires: spec.job.clientHires ?? null,
          totalSpent: spec.job.totalSpent ?? null,
          avgRatePaid: spec.job.avgRatePaid ?? null,
          hireRate: spec.job.hireRate ?? null,
          matchScore: spec.job.matchScore ?? null,
          processedAt: now(),
        },
      });
      jobPostId = job.id;
      jobN += 1;
    }

    /* 2. Proposal. */
    const createdAt = daysAgo(
      Math.max(
        spec.sentDaysAgo ?? 0,
        spec.closedDaysAgo ?? 0,
        spec.followups.reduce(
          (acc, f) => Math.max(acc, f.daysAgo ?? Math.ceil((f.hoursAgo ?? 0) / 24)),
          0,
        ),
      ) + 1,
    );
    const sentAt = spec.sentDaysAgo != null ? daysAgo(spec.sentDaysAgo) : null;
    const closedAt =
      spec.closedDaysAgo != null ? daysAgo(spec.closedDaysAgo) : null;

    const proposal = await prisma.proposal.create({
      data: {
        title: DEMO_MARKER + spec.title,
        jobUrl: spec.job?.jobUrl ?? null,
        status: spec.status,
        platformId,
        proposalType: spec.type,
        boosted: spec.boosted,
        connects: spec.connects,
        boostedConnects: spec.boostedConnects,
        sentAt,
        closedAt,
        comment: spec.comment,
        vacancy: spec.job?.title ?? null,
        userId,
        source: ProposalSource.manual,
        jobPostId,
        createdAt,
      },
    });
    proposalN += 1;

    /* 3. Status history — initial Draft at createdAt, then each
     *    transition pegged relative to sentAt / closedAt. */
    await prisma.proposalStatusHistory.create({
      data: {
        proposalId: proposal.id,
        status: ProposalStatus.Draft,
        changedAt: createdAt,
        changedByUserId: userId,
      },
    });
    historyN += 1;

    for (let i = 0; i < spec.historyPath.length; i += 1) {
      const step = spec.historyPath[i];
      let at: Date;
      if (step === ProposalStatus.Sent && sentAt) at = sentAt;
      else if (
        (step === ProposalStatus.Suspended ||
          step === ProposalStatus.Closed ||
          step === ProposalStatus.Won ||
          step === ProposalStatus.Lost) &&
        closedAt
      )
        at = closedAt;
      else {
        // Intermediate step (Viewed/Replied) — spread evenly between
        // the previous history timestamp and the next anchor.
        const anchorEnd =
          closedAt ??
          (spec.followups[0]?.daysAgo != null
            ? daysAgo(spec.followups[0].daysAgo)
            : now());
        const anchorStart = sentAt ?? createdAt;
        const spread =
          (anchorEnd.getTime() - anchorStart.getTime()) /
          (spec.historyPath.length + 1);
        at = new Date(anchorStart.getTime() + spread * (i + 1));
      }
      await prisma.proposalStatusHistory.create({
        data: {
          proposalId: proposal.id,
          status: step,
          changedAt: at,
          changedByUserId: userId,
        },
      });
      historyN += 1;
    }

    /* 4. Follow-ups. */
    for (const f of spec.followups) {
      const at =
        f.hoursAgo != null ? hoursAgo(f.hoursAgo) : daysAgo(f.daysAgo ?? 0);
      await prisma.proposalFollowup.create({
        data: {
          proposalId: proposal.id,
          occurredAt: at,
          note: f.note,
          createdByUserId: userId,
        },
      });
      followupN += 1;
    }
  }

  console.log(
    `✓ Seeded ${proposalN} proposal(s), ${jobN} job post(s), ${historyN} history row(s), ${followupN} follow-up(s).`,
  );
  console.log('🌱 Done.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

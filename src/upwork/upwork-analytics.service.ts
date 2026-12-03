import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { UPWORK_VPI_WARN_THRESHOLD } from './upwork.constants';

export interface AnalyticsQuery {
  profileId: string;
  from?: string;
  to?: string;
}

export interface WeeklyPoint {
  weekStart: string; // ISO date (Monday)
  views: number;
  invites: number;
  directMessages: number;
}

export interface PositionsDailyRow {
  date: string; // yyyy-mm-dd
  clientProfileId: string;
  phrase: string; // keyword text
  position: number;
}

export interface PositionClient {
  id: string;
  firstName: string;
  lastName: string | null;
  country: string | null;
  name: string; // "firstName lastName" trimmed
}

export interface ChangeLogMarker {
  date: string;
  section: string;
  note: string;
}

export interface AnalyticsResponse {
  profile: {
    id: string;
    firstName: string;
    lastName: string | null;
    name: string;
  };
  weekly: WeeklyPoint[];
  /* Daily position rows for the "Position per phrase" chart —
   * sourced from the UpworkPosition entity (not weekly snapshots).
   * One row per (date, dev, client, keyword). The frontend groups
   * by `phrase` for the selector and by `clientProfileId` for the
   * per-client lines. */
  positionsDaily: PositionsDailyRow[];
  /* Every client profile appearing in `positionsDaily`. Carries
   * the display metadata the chart legend needs (country flag). */
  positionClients: PositionClient[];
  /* Phrases with at least one position record in the range. */
  positionPhrases: string[];
  changeLogMarkers: ChangeLogMarker[];
  viewsPerInvite4w: {
    value: number | null;
    warn: boolean;
    threshold: number;
    views: number;
    invites: number;
  };
}

@Injectable()
export class UpworkAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(query: AnalyticsQuery): Promise<AnalyticsResponse> {
    const profile = await this.prisma.upworkProfile.findUnique({
      where: { id: query.profileId },
    });
    if (!profile) throw new NotFoundException('profile not found');

    const to = query.to ? new Date(query.to) : new Date();
    const defaultFrom = new Date(to);
    defaultFrom.setDate(defaultFrom.getDate() - 90);
    const from = query.from ? new Date(query.from) : defaultFrom;

    const snapshots = await this.prisma.upworkMetricsSnapshot.findMany({
      where: {
        profileId: profile.id,
        date: { gte: from, lte: to },
      },
      orderBy: { date: 'asc' },
    });

    /* Weekly aggregation: Monday-start weeks. views/invites/direct
     * messages are summed within the week. Snapshot positions no
     * longer feed the Position-per-phrase chart — see dailyPositions
     * below. */
    const weeklyMap = new Map<
      string,
      { views: number; invites: number; directMessages: number }
    >();

    for (const s of snapshots) {
      const wk = this.weekStartIso(s.date);
      const w = weeklyMap.get(wk) ?? {
        views: 0,
        invites: 0,
        directMessages: 0,
      };
      w.views += s.views;
      w.invites += s.invites;
      w.directMessages += s.directMessages;
      weeklyMap.set(wk, w);
    }

    const weeks = Array.from(weeklyMap.keys()).sort();
    const weekly: WeeklyPoint[] = weeks.map((wk) => ({
      weekStart: wk,
      ...weeklyMap.get(wk)!,
    }));

    /* Daily position rows — sourced from UpworkPosition (NOT
     * snapshots). One row per (date, dev, client, keyword). The
     * frontend picks a phrase and draws one line per client.
     * Aux arrays carry the de-duped client metadata and phrase
     * list the UI needs for its selector + legend. */
    const dailyPositions = await this.prisma.upworkPosition.findMany({
      where: {
        developerProfileId: profile.id,
        date: { gte: from, lte: to },
      },
      orderBy: { date: 'asc' },
      include: {
        clientProfile: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            country: true,
          },
        },
        keyword: { select: { text: true } },
      },
    });

    const positionsDaily: PositionsDailyRow[] = dailyPositions.map((p) => ({
      date: p.date.toISOString().slice(0, 10),
      clientProfileId: p.clientProfileId,
      phrase: p.keyword.text,
      position: p.position,
    }));

    const clientMap = new Map<string, PositionClient>();
    for (const p of dailyPositions) {
      const c = p.clientProfile;
      if (clientMap.has(c.id)) continue;
      clientMap.set(c.id, {
        id: c.id,
        firstName: c.firstName,
        lastName: c.lastName,
        country: c.country,
        name: `${c.firstName} ${c.lastName ?? ''}`.trim(),
      });
    }
    const positionClients = Array.from(clientMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    const positionPhrases = Array.from(
      new Set(dailyPositions.map((p) => p.keyword.text)),
    ).sort();

    const markerRows = await this.prisma.upworkChangeLog.findMany({
      where: {
        profileId: profile.id,
        date: { gte: from, lte: to },
      },
      orderBy: { date: 'asc' },
      select: { date: true, section: true, note: true },
    });
    const changeLogMarkers: ChangeLogMarker[] = markerRows.map((m) => ({
      date: m.date.toISOString().slice(0, 10),
      section: m.section,
      note: m.note,
    }));

    /* views-per-invite — rolling 4-week window ending at `to`. */
    const vpiFrom = new Date(to);
    vpiFrom.setDate(vpiFrom.getDate() - 28);
    const vpiAgg = await this.prisma.upworkMetricsSnapshot.aggregate({
      where: {
        profileId: profile.id,
        date: { gte: vpiFrom, lte: to },
      },
      _sum: { views: true, invites: true },
    });
    const vpiViews = vpiAgg._sum.views ?? 0;
    const vpiInvites = vpiAgg._sum.invites ?? 0;
    const vpiValue = vpiInvites > 0 ? vpiViews / vpiInvites : null;

    return {
      profile: {
        id: profile.id,
        firstName: profile.firstName,
        lastName: profile.lastName,
        name: `${profile.firstName} ${profile.lastName ?? ''}`.trim(),
      },
      weekly,
      positionsDaily,
      positionClients,
      positionPhrases,
      changeLogMarkers,
      viewsPerInvite4w: {
        value: vpiValue,
        warn: vpiValue !== null && vpiValue > UPWORK_VPI_WARN_THRESHOLD,
        threshold: UPWORK_VPI_WARN_THRESHOLD,
        views: vpiViews,
        invites: vpiInvites,
      },
    };
  }

  /** Monday of the week containing `date`, as ISO yyyy-mm-dd. */
  private weekStartIso(date: Date): string {
    const d = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
    const dow = d.getUTCDay(); // 0 = Sunday … 6 = Saturday
    const diff = dow === 0 ? -6 : 1 - dow;
    d.setUTCDate(d.getUTCDate() + diff);
    return d.toISOString().slice(0, 10);
  }
}

import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type TicketCategory,
  type TicketPriority,
  TicketStatus,
} from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACTIVE_STATUSES } from '../tickets/ticket-status.js';
import type { OverviewQuery } from './analytics.schemas.js';

type Tx = Prisma.TransactionClient;

/** The reporting window, worked out in the requested time zone. */
interface Range {
  /** Midnight, `days - 1` days ago, local time */
  start: Date;
  /** Midnight tonight, local time: today is included */
  end: Date;
  /** The window of the same length just before, for comparison */
  previousStart: Date;
  /** `start` as a local date, YYYY-MM-DD */
  startDay: string;
}

export interface PeriodStats {
  created: number;
  resolved: number;
  /** Tickets created in the window that got a first reply */
  responded: number;
  /** Seconds from creation to first staff reply, [p50, p90] */
  firstResponse: [number, number] | null;
  /** Seconds from creation to resolution, [p50, p90] */
  resolution: [number, number] | null;
}

/** Percentiles come back as a float8[]; an empty set gives null. */
const pair = (values: number[] | null): [number, number] | null =>
  values && values[0] !== null && values[1] !== null
    ? [values[0]!, values[1]!]
    : null;

/**
 * Support metrics for managers, computed in SQL over the organization's
 * tickets. Everything runs in one REPEATABLE READ transaction, so all the
 * numbers come from the same snapshot and add up.
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  overview(actor: AuthUser, query: OverviewQuery) {
    const org = actor.organizationId;
    const team = query.teamId
      ? Prisma.sql`AND t.team_id = ${query.teamId}::uuid`
      : Prisma.empty;

    return this.prisma.$transaction(
      async (tx) => {
        const range = await this.range(tx, query);
        const current = await this.period(
          tx,
          org,
          team,
          range.start,
          range.end,
        );
        const previous = await this.period(
          tx,
          org,
          team,
          range.previousStart,
          range.start,
        );
        return {
          range: {
            days: query.days,
            tz: query.tz,
            from: range.start,
            to: range.end,
          },
          current,
          previous,
          backlog: await this.backlog(tx, org, team),
          daily: await this.daily(tx, org, team, range, query),
          ...(await this.breakdown(tx, org, team, range)),
          agents: await this.agents(tx, org, team, range),
          triage: await this.triage(tx, org, team, range),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 15_000,
      },
    );
  }

  /**
   * Local midnights converted to instants by Postgres, so days that are 23
   * or 25 hours long (daylight saving) are bucketed correctly.
   */
  private async range(tx: Tx, { days, tz }: OverviewQuery): Promise<Range> {
    const [row] = await tx.$queryRaw<Range[]>`
      SELECT (d AT TIME ZONE ${tz}) AS "start",
             ((d + make_interval(days => ${days})) AT TIME ZONE ${tz}) AS "end",
             ((d - make_interval(days => ${days})) AT TIME ZONE ${tz}) AS "previousStart",
             to_char(d, 'YYYY-MM-DD') AS "startDay"
      FROM (
        SELECT date_trunc('day', now() AT TIME ZONE ${tz})
               - make_interval(days => ${days - 1}) AS d
      ) local_start`;
    return row!;
  }

  private async period(
    tx: Tx,
    org: string,
    team: Prisma.Sql,
    from: Date,
    to: Date,
  ): Promise<PeriodStats> {
    const [row] = await tx.$queryRaw<
      {
        created: number;
        responded: number;
        firstResponse: number[] | null;
        resolved: number;
        resolution: number[] | null;
      }[]
    >`
      WITH created AS (
        SELECT t.created_at, t.first_response_at FROM tickets t
        WHERE t.organization_id = ${org}::uuid
          AND t.created_at >= ${from} AND t.created_at < ${to} ${team}
      ), resolved AS (
        SELECT t.created_at, t.resolved_at FROM tickets t
        WHERE t.organization_id = ${org}::uuid
          AND t.resolved_at >= ${from} AND t.resolved_at < ${to} ${team}
      )
      SELECT
        (SELECT count(*) FROM created)::int AS created,
        (SELECT count(*) FROM created WHERE first_response_at IS NOT NULL)::int AS responded,
        (SELECT percentile_cont(ARRAY[0.5, 0.9]) WITHIN GROUP (
           ORDER BY extract(epoch FROM first_response_at - created_at))
         FROM created WHERE first_response_at IS NOT NULL) AS "firstResponse",
        (SELECT count(*) FROM resolved)::int AS resolved,
        (SELECT percentile_cont(ARRAY[0.5, 0.9]) WITHIN GROUP (
           ORDER BY extract(epoch FROM resolved_at - created_at))
         FROM resolved) AS resolution`;
    return {
      created: row!.created,
      resolved: row!.resolved,
      responded: row!.responded,
      firstResponse: pair(row!.firstResponse),
      resolution: pair(row!.resolution),
    };
  }

  /** What's waiting right now, whatever the window. */
  private async backlog(tx: Tx, org: string, team: Prisma.Sql) {
    const rows = await tx.$queryRaw<
      {
        status: TicketStatus;
        total: number;
        unassigned: number;
        oldestUnanswered: Date | null;
      }[]
    >`
      SELECT t.status,
             count(*)::int AS total,
             count(*) FILTER (WHERE t.assignee_id IS NULL)::int AS unassigned,
             min(t.created_at) FILTER (WHERE t.first_response_at IS NULL) AS "oldestUnanswered"
      FROM tickets t
      WHERE t.organization_id = ${org}::uuid
        AND t.status::text = ANY(${[...ACTIVE_STATUSES]}::text[]) ${team}
      GROUP BY t.status`;

    const byStatus = Object.fromEntries(
      ACTIVE_STATUSES.map((status) => [status, 0]),
    ) as Partial<Record<TicketStatus, number>>;
    let oldestUnansweredAt: Date | null = null;
    for (const row of rows) {
      byStatus[row.status] = row.total;
      // Waiting on the customer isn't the team's backlog
      if (
        row.status !== TicketStatus.WAITING_ON_CUSTOMER &&
        row.oldestUnanswered &&
        (!oldestUnansweredAt || row.oldestUnanswered < oldestUnansweredAt)
      ) {
        oldestUnansweredAt = row.oldestUnanswered;
      }
    }
    return {
      total: rows.reduce((sum, r) => sum + r.total, 0),
      unassigned: rows.reduce((sum, r) => sum + r.unassigned, 0),
      byStatus,
      oldestUnansweredAt,
    };
  }

  /** Created and resolved per local day, with empty days filled in. */
  private daily(
    tx: Tx,
    org: string,
    team: Prisma.Sql,
    range: Range,
    { days, tz }: OverviewQuery,
  ) {
    return tx.$queryRaw<{ day: string; created: number; resolved: number }[]>`
      WITH created AS (
        SELECT (t.created_at AT TIME ZONE ${tz})::date AS day, count(*)::int AS n
        FROM tickets t
        WHERE t.organization_id = ${org}::uuid
          AND t.created_at >= ${range.start} AND t.created_at < ${range.end} ${team}
        GROUP BY 1
      ), resolved AS (
        SELECT (t.resolved_at AT TIME ZONE ${tz})::date AS day, count(*)::int AS n
        FROM tickets t
        WHERE t.organization_id = ${org}::uuid
          AND t.resolved_at >= ${range.start} AND t.resolved_at < ${range.end} ${team}
        GROUP BY 1
      )
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
             coalesce(c.n, 0) AS created,
             coalesce(r.n, 0) AS resolved
      FROM generate_series(
             ${range.startDay}::date,
             ${range.startDay}::date + ${days - 1}::int,
             interval '1 day'
           ) AS d(day)
      LEFT JOIN created c ON c.day = d.day::date
      LEFT JOIN resolved r ON r.day = d.day::date
      ORDER BY d.day`;
  }

  /** New tickets by category and by priority, in one pass (GROUPING SETS). */
  private async breakdown(tx: Tx, org: string, team: Prisma.Sql, range: Range) {
    const rows = await tx.$queryRaw<
      {
        category: TicketCategory | null;
        priority: TicketPriority | null;
        byCategory: boolean;
        count: number;
      }[]
    >`
      SELECT t.category, t.priority,
             GROUPING(t.priority) = 1 AS "byCategory",
             count(*)::int AS count
      FROM tickets t
      WHERE t.organization_id = ${org}::uuid
        AND t.created_at >= ${range.start} AND t.created_at < ${range.end} ${team}
      GROUP BY GROUPING SETS ((t.category), (t.priority))
      ORDER BY count DESC`;
    return {
      // A null category here is "not categorized yet", not a grouping
      byCategory: rows
        .filter((r) => r.byCategory)
        .map((r) => ({ category: r.category, count: r.count })),
      byPriority: rows
        .filter((r) => !r.byCategory)
        .map((r) => ({ priority: r.priority!, count: r.count })),
    };
  }

  /**
   * Per staff member, attributed from the record of who did what: public
   * replies sent, tickets they resolved (status events), the first replies
   * on new tickets they gave and how fast, and what's assigned to them now.
   */
  private agents(tx: Tx, org: string, team: Prisma.Sql, range: Range) {
    return tx.$queryRaw<
      {
        id: string;
        firstName: string;
        lastName: string;
        replies: number;
        resolved: number;
        openAssigned: number;
        firstResponses: number;
        firstResponseP50: number | null;
      }[]
    >`
      WITH staff AS (
        SELECT u.id, u.first_name, u.last_name, u.role FROM users u
        WHERE u.organization_id = ${org}::uuid AND u.is_active
          AND u.role IN ('ADMIN', 'MANAGER', 'AGENT')
      ), replies AS (
        SELECT m.author_id, count(*)::int AS n
        FROM ticket_messages m JOIN tickets t ON t.id = m.ticket_id
        WHERE t.organization_id = ${org}::uuid AND NOT m.is_internal
          AND m.created_at >= ${range.start} AND m.created_at < ${range.end} ${team}
        GROUP BY m.author_id
      ), resolved AS (
        SELECT e.actor_id, count(DISTINCT e.ticket_id)::int AS n
        FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id
        WHERE t.organization_id = ${org}::uuid
          AND e.type = 'STATUS_CHANGED' AND e.to_value = 'RESOLVED'
          AND e.created_at >= ${range.start} AND e.created_at < ${range.end} ${team}
        GROUP BY e.actor_id
      ), first_replies AS (
        -- The first public staff message on each ticket opened in the window
        SELECT DISTINCT ON (m.ticket_id) m.author_id,
               extract(epoch FROM m.created_at - t.created_at) AS wait
        FROM ticket_messages m
        JOIN tickets t ON t.id = m.ticket_id
        JOIN staff s ON s.id = m.author_id
        WHERE t.organization_id = ${org}::uuid AND NOT m.is_internal
          AND t.created_at >= ${range.start} AND t.created_at < ${range.end} ${team}
        ORDER BY m.ticket_id, m.created_at, m.id
      ), first_reply_stats AS (
        SELECT author_id, count(*)::int AS n,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY wait) AS p50
        FROM first_replies GROUP BY author_id
      ), open_assigned AS (
        SELECT t.assignee_id, count(*)::int AS n FROM tickets t
        WHERE t.organization_id = ${org}::uuid
          AND t.status::text = ANY(${[...ACTIVE_STATUSES]}::text[]) ${team}
        GROUP BY t.assignee_id
      )
      SELECT s.id, s.first_name AS "firstName", s.last_name AS "lastName",
             coalesce(r.n, 0) AS replies,
             coalesce(v.n, 0) AS resolved,
             coalesce(o.n, 0) AS "openAssigned",
             coalesce(f.n, 0) AS "firstResponses",
             f.p50 AS "firstResponseP50"
      FROM staff s
      LEFT JOIN replies r ON r.author_id = s.id
      LEFT JOIN resolved v ON v.actor_id = s.id
      LEFT JOIN open_assigned o ON o.assignee_id = s.id
      LEFT JOIN first_reply_stats f ON f.author_id = s.id
      -- Every agent, idle ones too; admins and managers when they handled tickets
      WHERE s.role = 'AGENT' OR r.n IS NOT NULL OR v.n IS NOT NULL
         OR o.n IS NOT NULL OR f.n IS NOT NULL
      ORDER BY resolved DESC, replies DESC, s.first_name
      LIMIT 50`;
  }

  /**
   * How AI triage did on tickets triaged in the window, per field:
   * - applied: filled in by the AI because nobody had set it;
   * - overridden: applied, then changed by a person afterwards;
   * - agreed: the ticket's value today is what the AI suggested (also
   *   counts tickets where staff set it first and chose the same).
   */
  private async triage(tx: Tx, org: string, team: Prisma.Sql, range: Range) {
    const [row] = await tx.$queryRaw<
      {
        triaged: number;
        categoryApplied: number;
        categoryOverridden: number;
        categoryAgreed: number;
        priorityApplied: number;
        priorityOverridden: number;
        priorityAgreed: number;
        teamSuggested: number;
        teamApplied: number;
        teamOverridden: number;
        teamAgreed: number;
      }[]
    >`
      WITH tr AS (
        SELECT tr.*, t.category AS now_category, t.priority AS now_priority,
               t.team_id AS now_team,
               EXISTS (
                 SELECT 1 FROM ticket_events e
                 WHERE e.ticket_id = tr.ticket_id AND e.actor_id IS NOT NULL
                   AND e.type = 'CATEGORY_CHANGED' AND e.created_at >= tr.created_at
               ) AS category_changed,
               EXISTS (
                 SELECT 1 FROM ticket_events e
                 WHERE e.ticket_id = tr.ticket_id AND e.actor_id IS NOT NULL
                   AND e.type = 'PRIORITY_CHANGED' AND e.created_at >= tr.created_at
               ) AS priority_changed,
               EXISTS (
                 SELECT 1 FROM ticket_events e
                 WHERE e.ticket_id = tr.ticket_id AND e.actor_id IS NOT NULL
                   AND e.type = 'TEAM_CHANGED' AND e.created_at >= tr.created_at
               ) AS team_changed
        FROM ticket_triages tr JOIN tickets t ON t.id = tr.ticket_id
        WHERE t.organization_id = ${org}::uuid
          AND tr.created_at >= ${range.start} AND tr.created_at < ${range.end} ${team}
      )
      SELECT
        count(*)::int AS triaged,
        count(*) FILTER (WHERE applied_category)::int AS "categoryApplied",
        count(*) FILTER (WHERE applied_category AND category_changed)::int AS "categoryOverridden",
        count(*) FILTER (WHERE now_category = category)::int AS "categoryAgreed",
        count(*) FILTER (WHERE applied_priority)::int AS "priorityApplied",
        count(*) FILTER (WHERE applied_priority AND priority_changed)::int AS "priorityOverridden",
        count(*) FILTER (WHERE now_priority = priority)::int AS "priorityAgreed",
        count(*) FILTER (WHERE team_id IS NOT NULL)::int AS "teamSuggested",
        count(*) FILTER (WHERE applied_team)::int AS "teamApplied",
        count(*) FILTER (WHERE applied_team AND team_changed)::int AS "teamOverridden",
        count(*) FILTER (WHERE team_id IS NOT NULL AND now_team = team_id)::int AS "teamAgreed"
      FROM tr`;
    const r = row!;
    return {
      triaged: r.triaged,
      category: {
        suggested: r.triaged,
        applied: r.categoryApplied,
        overridden: r.categoryOverridden,
        agreed: r.categoryAgreed,
      },
      priority: {
        suggested: r.triaged,
        applied: r.priorityApplied,
        overridden: r.priorityOverridden,
        agreed: r.priorityAgreed,
      },
      team: {
        suggested: r.teamSuggested,
        applied: r.teamApplied,
        overridden: r.teamOverridden,
        agreed: r.teamAgreed,
      },
    };
  }
}

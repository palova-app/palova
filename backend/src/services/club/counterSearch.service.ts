import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';

const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
const fold = (s: Prisma.Sql) => Prisma.sql`replace(replace(translate(lower(${s}), 'àáâäãåçèéêëìíîïñòóôöõùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'), 'œ', 'oe'), 'æ', 'ae')`;
// LIKE remains literal for %, _ and backslash; values are always bound parameters.
const pattern = (s: string) => `%${normalize(s).replace(/[\\%_]/g, '\\$&')}%`;
const textMatches = (s: Prisma.Sql, tokens: string[]) => Prisma.sql`(${Prisma.join(tokens.map((t) => Prisma.sql`${fold(s)} LIKE ${pattern(t)}`), ' AND ')})`;

type MemberRow = { userId: string; firstName: string; lastName: string; phone: string | null; membershipNo: string | null; status: string };
type ReservationRow = { id: string; title: string | null; startTime: Date; endTime: Date; status: string; resourceName: string; firstName: string | null; lastName: string | null };

export class CounterSearchService {
  async search(clubId: string, query: unknown) {
    if (typeof query !== 'string' || query.trim().length < 2 || query.trim().length > 100) throw new Error('VALIDATION_ERROR');
    const q = query.trim();
    const tokens = q.split(/\s+/).slice(0, 20);
    const rawDigits = q.replace(/\D/g, '');
    const digits = rawDigits.length >= 11 ? rawDigits.replace(/^(0033|33)0?/, '0') : rawDigits;
    const phoneQuery = /^[+\d\s().-]+$/.test(q) && digits.length >= 4;
    const phoneMatches = (column: Prisma.Sql) => phoneQuery ? Prisma.sql`regexp_replace(regexp_replace(${column}, '[^0-9]', '', 'g'), '^(0033|33)0?', '0') LIKE ${`%${digits}%`}` : Prisma.sql`FALSE`;
    const userMatches = (alias: 'u' | 'pu') => {
      // alias is a closed, internal choice; no identifier comes from the caller.
      const name = alias === 'u' ? Prisma.sql`concat_ws(' ', u.first_name, u.last_name)` : Prisma.sql`concat_ws(' ', pu.first_name, pu.last_name)`;
      const phone = alias === 'u' ? Prisma.sql`u.phone` : Prisma.sql`pu.phone`;
      return Prisma.sql`(${textMatches(name, tokens)} OR ${phoneMatches(phone)})`;
    };
    const now = new Date();
    const [members, reservations, club] = await Promise.all([
      prisma.$queryRaw<MemberRow[]>(Prisma.sql`
        SELECT u.id AS "userId", u.first_name AS "firstName", u.last_name AS "lastName", u.phone,
               m.membership_no AS "membershipNo", m.status
        FROM club_subscribers m JOIN users u ON u.id = m.user_id
        WHERE m.club_id = ${clubId} AND u.deleted_at IS NULL AND NOT u.is_super_admin
          AND (${userMatches('u')} OR ${textMatches(Prisma.sql`coalesce(m.membership_no, '')`, tokens)})
        ORDER BY u.last_name, u.first_name, u.id LIMIT 9
      `),
      prisma.$queryRaw<ReservationRow[]>(Prisma.sql`
        SELECT r.id, r.title, r.start_time AS "startTime", r.end_time AS "endTime", r.status,
               rs.name AS "resourceName", u.first_name AS "firstName", u.last_name AS "lastName"
        FROM reservations r JOIN resources rs ON rs.id = r.resource_id
        LEFT JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL AND NOT u.is_super_admin
        WHERE rs.club_id = ${clubId} AND (
          ${textMatches(Prisma.sql`concat_ws(' ', r.id, r.title)`, tokens)} OR ${userMatches('u')}
          OR EXISTS (
            SELECT 1 FROM reservation_participants rp JOIN users pu ON pu.id = rp.user_id
            WHERE rp.reservation_id = r.id AND pu.deleted_at IS NULL AND NOT pu.is_super_admin AND ${userMatches('pu')}
          )
        )
        ORDER BY CASE WHEN r.end_time >= ${now} THEN 0 ELSE 1 END,
          CASE WHEN r.end_time >= ${now} THEN r.start_time END ASC,
          CASE WHEN r.end_time < ${now} THEN r.start_time END DESC, r.id
        LIMIT 13
      `),
      prisma.club.findUniqueOrThrow({ where: { id: clubId }, select: { timezone: true } }),
    ]);
    return {
      members: members.slice(0, 8), moreMembers: members.length > 8, moreReservations: reservations.length > 12, timezone: club.timezone,
      reservations: reservations.slice(0, 12).map((r) => ({
        ...r, startTime: r.startTime.toISOString(), endTime: r.endTime.toISOString(),
        date: DateTime.fromJSDate(r.startTime, { zone: club.timezone }).toISODate()!,
      })),
    };
  }
}

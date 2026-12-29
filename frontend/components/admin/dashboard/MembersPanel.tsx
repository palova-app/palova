'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { NAV_TINTS } from '@/lib/theme/theme';
import { DetailPanel } from '@/components/admin/members/memberCardUi';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { ChartNote, Sparkline } from '@/components/admin/stats/MiniCharts';
import { fmtAmount } from '@/lib/caisse/accounting';
import type { MembersPayload } from '@/lib/admin/insights';

const euros = (cents: number) => fmtAmount((cents / 100).toFixed(2));

/**
 * « Vos membres » — qui décroche, et le club grandit-il.
 *
 * ⚠️ **Les deux questions partagent un panneau et un endpoint**, et c'est voulu : elles
 * parlent du même sujet et sont servies par la même requête. Deux sections homonymes de
 * teinte identique se liraient comme un doublon.
 *
 * ⚠️ **L'argent ne s'écrit pas ici** — sauf ce qu'un décrocheur rapportait, qui EST le sujet.
 * Les mêmes euros dans deux blocs finissent par diverger de cadrage.
 */
export function MembersPanel({ data, now }: { data: MembersPayload; now?: Date }) {
  const { th } = useTheme();
  const tint = NAV_TINTS.communaute;
  const maintenant = (now ?? new Date()).getTime();
  const joursDepuis = (ms: number) => Math.max(0, Math.round((maintenant - ms) / 86_400_000));

  const n = data.churned.length;
  const manqueCents = data.churned.reduce((s, c) => s + c.perMonthCents, 0);
  const dernierMois = data.playedByMonth[data.playedByMonth.length - 1];

  return (
    <DetailPanel
      title="Qui suis-je en train de perdre ?"
      tint={tint}
      action={
        <Link href="/admin/members" style={{
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
          color: th.accentInk, textDecoration: 'none',
        }}>
          Le fichier membres →
        </Link>
      }
    >
      {/* ⚠️ Un club sans recul ne nomme personne : il dit ce qui lui manque. Désigner des
          « décrocheurs » sur trois semaines de données, c'est envoyer le gérant appeler des
          gens qui n'ont rien fait. */}
      {data.young ? (
        <ChartNote>
          Pas encore assez de recul pour repérer qui décroche — il faut sept mois d’historique
          de réservations.
        </ChartNote>
      ) : n === 0 ? (
        <ChartNote>
          Personne n’a décroché : tous vos habitués sont venus ces trente derniers jours.
        </ChartNote>
      ) : (
        <>
          <ChartNote tone="warn">
            <span>
              <b>{n} membre{n > 1 ? 's ont' : ' a'} décroché</b> — environ{' '}
              <b>{euros(manqueCents)} par mois</b> qui ne rentrent plus.
            </span>
          </ChartNote>
          <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.churned.map((c) => (
              <li key={c.userId}>
                <Link href={`/admin/members/${c.userId}`} style={{
                  display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                  textDecoration: 'none', borderRadius: 12, padding: '9px 12px',
                  background: th.surface2, color: th.text,
                  fontFamily: th.fontUI, fontSize: 13.5,
                }}>
                  <b>{c.firstName} {c.lastName}</b>
                  <span style={{ color: th.textMute }}>
                    {c.ratePerMonth.toLocaleString('fr-FR')} × par mois · vu il y a {joursDepuis(c.lastMs)} j
                  </span>
                  <span style={{
                    marginLeft: 'auto', fontWeight: 700, color: th.due,
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {euros(c.perMonthCents)} / mois
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '14px 0 16px' }}>
        {data.newThisMonth} nouveau{data.newThisMonth > 1 ? 'x' : ''} venu{data.newThisMonth > 1 ? 's' : ''} ce mois-ci
        {data.lostCount > 0 && (
          <> · {data.lostCount} perdu{data.lostCount > 1 ? 's' : ''} de vue depuis plus de quatre mois</>
        )}
      </p>

      <TileRow>
        <StatTile
          label="Ont joué ce mois-ci"
          value={dernierMois?.players ?? 0}
          tint={tint} icon="users"
          hint="joueurs distincts"
          chart={<Sparkline values={data.playedByMonth.map((m) => m.players)} label="Joueurs distincts par mois sur 12 mois" />}
        />
        {/* Membres qui ont réservé ou joué sur 90 jours glissants — notion plus large que
            « ont joué ce mois-ci », d'où un nom différent. (Servait au palier de l'abonnement
            Palova, supprimé le 2026-11-28 : plus de lien vers la facturation.) */}
        <StatTile
          label="Membres actifs 90 j"
          value={data.activeMembers90d}
          tint={tint} icon="user"
          hint="réservé ou joué sur 90 jours"
        />
        <StatTile
          label="Abonnés"
          value={data.subscriptions.activeCount}
          tint={NAV_TINTS.finances} icon="card"
          hint={data.subscriptions.expiringSoonCount > 0
            ? `${data.subscriptions.expiringSoonCount} expirent sous 30 jours`
            : 'aucun n’expire sous 30 jours'}
        />
        {/* ⚠️ `cancelRate == null` ⇒ pas de tuile, jamais « 0 % » : sur zéro réservation,
            0 % se lirait comme une performance. */}
        {data.cancelRate != null && (
          <StatTile
            label="Annulations"
            value={Math.round(data.cancelRate * 100)} unit="%"
            tone="danger" tint={tint} icon="x"
            hint={data.noShowCount > 0
              ? `${data.noShowCount} absence${data.noShowCount > 1 ? 's' : ''} facturée${data.noShowCount > 1 ? 's' : ''} sur 90 j`
              : 'sur 90 jours'}
          />
        )}
      </TileRow>
    </DetailPanel>
  );
}

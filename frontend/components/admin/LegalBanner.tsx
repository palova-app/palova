'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DIRECTORY_NAME, TOURNAMENT_CALENDAR } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, ClubAdminDetail } from '@/lib/api';
import { clubLegalComplete, missingLegalFields, LEGAL_SOCLE_LABELS } from '@/lib/club/legalSocle';

/** Socle légal incomplet : le référencement (annuaire, calendrier national, parties nationales)
 *  ET l'encaissement en ligne restent fermés côté serveur (cf. legalSocle.ts). Invitation
 *  explicite, jamais un blocage silencieux.
 *
 *  ⚠️ Ce bandeau ne dépend PAS de Stripe. Il l'a fait jusqu'au 2026-08-03, et c'était le pire
 *  cas possible : le référencement est fermé dès la création (un club neuf n'a que son `siret`
 *  sur les 6 champs du socle), alors qu'un club n'a jamais Stripe ACTIVE à ce moment-là. Le seul
 *  écran capable de prévenir se taisait donc exactement pour les clubs concernés — pendant que
 *  le wizard leur annonçait « en ligne » avec des confettis. */
export function LegalBanner({ clubId, token }: { clubId: string; token: string }) {
  const { th } = useTheme();
  const router = useRouter();
  const [club, setClub] = useState<ClubAdminDetail | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.adminGetClub(clubId, token)
      .then((c) => { if (!cancelled) setClub(c); })
      .catch(() => { if (!cancelled) setClub(null); });
    return () => { cancelled = true; };
  }, [clubId, token]);

  if (!club) return null;
  if (clubLegalComplete(club)) return null;
  const missing = missingLegalFields(club).map((f) => LEGAL_SOCLE_LABELS[f]);
  // Stripe ACTIVE : l'encaissement est un manque concret, on le nomme. Sinon le club n'encaisse
  // de toute façon pas en ligne — l'évoquer noierait le seul message qui le concerne aujourd'hui.
  const sellsOnline = club.stripeAccountStatus === 'ACTIVE';

  return (
    <div role="status" style={{
      display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
      background: 'rgba(56,102,176,0.10)', border: '1px solid rgba(56,102,176,0.45)',
      borderRadius: 12, padding: '12px 16px', margin: '0 0 18px',
    }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, flex: 1, minWidth: 220 }}>
        {sellsOnline ? (
          <>
            Votre club est invisible dans l&apos;annuaire et {TOURNAMENT_CALENDAR}, et
            l&apos;encaissement en ligne reste fermé, tant que ces informations manquent :{' '}
          </>
        ) : (
          <>
            Votre club est invisible dans {DIRECTORY_NAME} et {TOURNAMENT_CALENDAR} tant
            que ces informations manquent :{' '}
          </>
        )}
        <strong>{missing.join(' · ')}</strong>.
      </span>
      <button onClick={() => router.push('/admin/pages')} style={{
        padding: '8px 14px', borderRadius: 9, border: 'none', cursor: 'pointer',
        fontFamily: th.fontUI, fontWeight: 700, fontSize: 13, background: th.accent, color: th.onAccent,
      }}>Compléter</button>
    </div>
  );
}

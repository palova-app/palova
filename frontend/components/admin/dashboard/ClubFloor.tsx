'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';
import { kicker } from '@/lib/theme/theme';
import { GapsPanel } from './GapsPanel';
import { MembersPanel } from './MembersPanel';
import { RevenuePanel } from './RevenuePanel';
import type { OccupancyPayload, MembersPayload, RevenuePayload } from '@/lib/admin/insights';

/**
 * L'étage « Votre club » : ce que le comptoir ne dit pas.
 *
 * ⚠️ **Un appel par bloc, et un ÉTAT par bloc.** Un bloc en panne masque sa propre carte et
 * n'éteint pas la page — c'est déjà la règle de cet écran : les appels de l'étage club ne
 * partagent jamais le bandeau d'erreur de la journée, qui ne parle que de la journée.
 */
export function ClubFloor({ clubId, token, isAdmin }: { clubId: string; token: string; isAdmin: boolean }) {
  const { th } = useTheme();
  const [occ, setOcc] = useState<OccupancyPayload | null>(null);
  const [occErr, setOccErr] = useState(false);
  const [membres, setMembres] = useState<MembersPayload | null>(null);
  const [membresErr, setMembresErr] = useState(false);
  const [argent, setArgent] = useState<RevenuePayload | null>(null);
  const [argentErr, setArgentErr] = useState(false);

  useEffect(() => {
    let annule = false;
    api.adminGetOccupancyInsights(clubId, token)
      .then((d) => { if (!annule) setOcc(d); })
      .catch(() => { if (!annule) setOccErr(true); });
    return () => { annule = true; };
  }, [clubId, token]);

  // ⚠️ Son PROPRE effet et son PROPRE état d'erreur : un bloc en panne ne doit pas éteindre
  // l'autre, ni le bandeau d'erreur de la journée, qui ne parle que de la journée.
  useEffect(() => {
    let annule = false;
    api.adminGetMembersInsights(clubId, token)
      .then((d) => { if (!annule) setMembres(d); })
      .catch(() => { if (!annule) setMembresErr(true); });
    return () => { annule = true; };
  }, [clubId, token]);

  // ⚠️ L'appel ne PART PAS pour un staff : la route répond 403, et il le récolterait à
  // chaque ouverture du tableau de bord. La barre de gauche lui cache déjà « Comptabilité ».
  useEffect(() => {
    if (!isAdmin) return;
    let annule = false;
    api.adminGetRevenueInsights(clubId, token)
      .then((d) => { if (!annule) setArgent(d); })
      .catch(() => { if (!annule) setArgentErr(true); });
    return () => { annule = true; };
  }, [clubId, token, isAdmin]);

  // Tant que rien n'est chargé ET que rien n'a échoué, l'étage ne s'annonce pas : un titre
  // seul au-dessus du vide se lit comme une panne.
  const enPanne = occErr && membresErr && (!isAdmin || argentErr);
  if (!occ && !membres && !argent && !enPanne) return null;

  const panne = (quoi: string) => (
    <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: 0 }}>
      {quoi} n’a pas pu être chargé.
    </p>
  );

  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ ...kicker(th), margin: '0 0 12px' }}>Votre club</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {occ && <GapsPanel data={occ} />}
        {occErr && panne('La carte d’occupation')}
        {membres && <MembersPanel data={membres} />}
        {membresErr && panne('Le suivi de vos membres')}
        {isAdmin && argent && <RevenuePanel data={argent} />}
        {isAdmin && argentErr && panne('La tendance de vos recettes')}
      </div>
    </section>
  );
}

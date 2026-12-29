'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { API_BASE_URL } from '../../lib/api';

/**
 * Battement de présence d'un prospect de la campagne d'ouverture.
 *
 * Le compteur de clics du mail ne prouve rien : les antivirus de messagerie (Safe Links,
 * Proofpoint, Barracuda) suivent tous les liens d'un mail entrant pour les vérifier — les six
 * « clics » de clubs reçus entre le 19 et le 21/08/2026 sont tous tombés en moins de 71
 * secondes après l'envoi, aucun n'était un humain. Ce composant émet le signal qui manquait :
 * du JavaScript exécuté par un vrai navigateur, quelques secondes après l'affichage.
 *
 * ⚠️ Monté par le layout racine SEULEMENT quand le cookie d'invitation est valide (il est
 * `httpOnly`, donc c'est le serveur qui tranche) : un visiteur ordinaire n'émet rien.
 * ⚠️ Un battement PAR PAGE vue — le compteur mesure du même coup la profondeur de la visite,
 * qui est exactement la question posée (« ont-ils vraiment regardé ? »).
 * ⚠️ Rien n'est attendu de la réponse et aucune erreur ne remonte : ce battement ne doit
 * jamais peser sur la page qu'il observe.
 */
export const PULSE_DELAY_MS = 5000;

export default function InvitePulse({ prospectId }: { prospectId: string }) {
  const pathname = usePathname();

  useEffect(() => {
    if (!prospectId) return;
    const timer = setTimeout(() => {
      void fetch(`${API_BASE_URL}/api/invite/seen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prospectId }),
        keepalive: true,
      }).catch(() => { /* muet par construction */ });
    }, PULSE_DELAY_MS);
    // Le délai est aussi ce qui écarte les rebonds : quelqu'un qui repart en deux secondes
    // n'a rien regardé, et ne doit pas compter comme s'il l'avait fait.
    return () => clearTimeout(timer);
  }, [prospectId, pathname]);

  return null;
}

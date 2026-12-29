'use client';
import { CardKicker } from '@/components/profile/CardKicker';
import { RadioRow } from '@/components/ui/RadioRow';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { ProfileTabProps, useProfileStyles } from '@/components/profile/shared';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import type { StatsVisibility } from '@/lib/api';

const OPTIONS: { value: StatsVisibility; title: string; description: string }[] = [
  { value: 'NOBODY', title: 'Personne', description: 'Vos statistiques et votre historique de matchs restent privés.' },
  { value: 'FRIENDS', title: 'Mes amis confirmés', description: 'Seuls vos amis confirmés peuvent les consulter.' },
  { value: 'CLUB_MEMBERS', title: 'Les membres de mes clubs', description: 'Tout membre d’un club dont vous êtes adhérent peut les consulter.' },
  { value: 'PALOVA', title: 'Tout joueur Palova connecté', description: 'Tout joueur connecté à Palova peut les consulter.' },
];

export function ProfileConfidentialite({ profile, set }: ProfileTabProps) {
  const { th, card } = useProfileStyles();
  const levelEnabled = useLevelSystemEnabled();
  return (
    <section style={card} aria-label="Confidentialité">
      <CardKicker>Confidentialité</CardKicker>
      <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text, margin: 0 }}>
        Qui peut voir mes statistiques et mon historique de matchs ?
      </p>
      <div role="radiogroup" aria-label="Visibilité de mes statistiques">
        {OPTIONS.map((o, i) => (
          <div key={o.value} style={{ borderBottom: i === OPTIONS.length - 1 ? 'none' : `1px solid ${th.line}`, padding: '4px 0' }}>
            <RadioRow
              selected={profile.statsVisibility === o.value}
              onSelect={() => set('statsVisibility', o.value)}
              title={o.title} description={o.description}
            />
          </div>
        ))}
      </div>
      {/* Affirmation FAUSSE sur un club qui a coupé le classement : le niveau n'y est visible
          nulle part, parties ouvertes comprises.
          ⚠️ Elle nomme l'aperçu partagé depuis le 2026-08-10 : la carte `card.png` d'une partie
          porte le niveau des joueurs et se sert SANS authentification (c'est ce que voit
          WhatsApp). C'était la seule sortie hors de Palova, et la seule que ce texte taisait. */}
      {levelEnabled && (
        <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
          Votre niveau reste visible dans les parties ouvertes, et sur l’aperçu d’une partie
          partagée hors de Palova.
        </span>
      )}

      {/* Le classement est le SEUL endroit où un joueur réglé sur « Personne » apparaît quand
          même — nom et niveau compris. Son interrupteur vivait dans l'onglet Préférences :
          indevinable depuis ici, alors que les deux répondent à la même question. */}
      {levelEnabled && (
        <div style={{ borderTop: `1px solid ${th.line}`, marginTop: 12, paddingTop: 8 }}>
          <SwitchRow
            checked={profile.showInLeaderboard} onChange={(v) => set('showInLeaderboard', v)}
            title="Apparaître dans les classements"
            // ⚠️ La page /classement d'un club est PUBLIQUE depuis le 2026-08-11 (elle reste
            // `noindex`). Le réglage doit le dire : un joueur qui coche en croyant « mes
            // co-adhérents » et découvre « tout visiteur du site » a été trompé par l'écran.
            description="Indépendant du réglage ci-dessus : activé, votre nom et votre niveau figurent au classement de vos clubs — visible par tout visiteur du site du club, même sans compte, et même si vos statistiques sont fermées."
          />
        </div>
      )}
    </section>
  );
}

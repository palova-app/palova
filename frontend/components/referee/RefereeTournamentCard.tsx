'use client';
import { activityTint } from '@/lib/theme/activityTheme';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn, CardStripe } from '@/components/ui/atoms';
import { AgendaCardHeader } from '@/components/agenda/AgendaCardHeader';
import { formatDateShortTimeRange, heroPlacesLabel } from '@/lib/tournament/tournament';
import { GENDER_LABEL } from '@/lib/events/events';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import type { RefereeTournamentRow, TournamentGender } from '@/lib/api';

/** « 12 / 16 binômes · 2 en attente » — maxTeams est nullable (tournoi sans plafond). */
function teamsLabel(t: RefereeTournamentRow): string {
  const base = t.maxTeams != null ? `${t.confirmedCount} / ${t.maxTeams} binômes` : `${t.confirmedCount} binômes`;
  return t.waitlistCount > 0 ? `${base} · ${t.waitlistCount} en attente` : base;
}

/**
 * Carte d'un tournoi de l'espace J/A : en-tête au langage AgendaCard (tuile trophée apricot,
 * catégorie · genre, compte à rebours avant clôture, jauge de remplissage) et une porte —
 * « Gestion des binômes » (les inscrits, avant et pendant).
 *
 * Le panneau « Inscrits » déplié a été retiré (2026-07-28) : la table de marque couvre tout
 * le cycle de vie des binômes (pointage, promotion, retrait via ⋮, forfait, remplacement) —
 * une liste en double ici n'était qu'un aller-retour de plus.
 *
 * La porte « Tableaux » (le déroulé) avait été retirée le 2026-08-03 et remise le 2026-09-20 :
 * c'est l'entrée du cockpit — réglages, binômes, tirage, jour J, résultats.
 *
 * ⚠️ Deux portes, deux objets : « Gestion des binômes » traite les INSCRIPTIONS (pointage,
 * promotion, forfait, remplacement), « Tableaux » traite la COMPÉTITION. Elles ne se
 * remplacent pas, et le tableau lancé fige justement la première.
 */
export function RefereeTournamentCard({ tournament, tz, now, onOpenMarkTable, onOpenDraw }: {
  tournament: RefereeTournamentRow;
  tz: string;
  /** Horloge posée au mount par la page. Absente/null → pas de compte à rebours (hydration-safe). */
  now?: Date | null;
  onOpenMarkTable: () => void;
  /** Absent = porte masquée (le tournoi n'est pas du padel, par exemple). */
  onOpenDraw?: () => void;
}) {
  const { th } = useTheme();
  // Même règle de rareté que /events : coral dès qu'il reste peu de places.
  const urgent = heroPlacesLabel(tournament.confirmedCount, tournament.maxTeams)?.urgent ?? false;
  const gender = GENDER_LABEL[tournament.gender as TournamentGender] ?? tournament.gender;

  return (
    <div style={{ position: 'relative', overflow: 'hidden', ...cardStyle(th), background: th.bgElev, padding: '14px 16px 12px' }}>
      <CardStripe color={activityTint('tournament', th.mode, th.text)} />
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 13 }}>
        <AgendaCardHeader
          startTime={tournament.startTime} endTime={tournament.endTime} timezone={tz}
          icon="trophy"
          accent={activityTint('tournament', th.mode, th.text)}
          tag={`${tournament.category} · ${gender}`}
          title={tournament.name}
          dateLabel={formatDateShortTimeRange(tournament.startTime, tournament.endTime, tz)}
          deadline={tournament.registrationDeadline}
          now={now ?? null}
          ratio={tournament.maxTeams != null ? Math.min(1, tournament.confirmedCount / tournament.maxTeams) : null}
          // Le J/A veut le compte exact (9 / 12 · 2 en attente), pas « plus que 3 places ».
          places={{ text: teamsLabel(tournament), urgent }}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 14, paddingTop: 14, borderTop: `1px solid ${th.line}` }}>
        <Btn variant="surface" onClick={onOpenMarkTable} style={{ height: 42, fontSize: 14, padding: '0 16px' }}>
          Gestion des binômes
        </Btn>
        {onOpenDraw && (
          <Btn variant="primary" onClick={onOpenDraw} style={{ height: 42, fontSize: 14, padding: '0 16px' }}>
            Tableaux
          </Btn>
        )}
      </div>
    </div>
  );
}

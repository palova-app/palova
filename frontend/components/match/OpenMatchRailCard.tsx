'use client';
import { OpenMatchGender, OpenMatchPlayer, PlayingSide } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { ACCENTS } from '@/lib/theme/theme';
import { rangeLabel } from '@/lib/level/levelMatch';
import { formatDateShort, formatDateShortTimeRange, formatHourRange } from '@/lib/tournament/tournament';
import { distanceLabel } from '@/lib/club/discover';
import { Chip } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { MatchTeams } from '@/components/match/MatchTeams';
import { MatchBalanceHint } from '@/components/match/MatchBalanceHint';

/** Forme structurelle commune à `OpenMatch` (club) et `NationalOpenMatch` (plateforme). */
export interface RailMatch {
  id: string;
  resourceName: string;
  startTime: string;
  endTime: string;
  maxPlayers: number;
  spotsLeft: number;
  full?: boolean;
  players: OpenMatchPlayer[];
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
  competitive?: boolean;
  gender?: OpenMatchGender | null;
  pricePerPlayer?: string;
  /** Ce qu'un arrivant devrait RÉELLEMENT régler, en centimes — plafonné au reste dû du
   *  terrain (0 si déjà soldé). Jamais recalculé côté client. */
  amountDueCents?: number;
  /** Sport de la partie — présent sur `OpenMatch` comme sur `NationalOpenMatch`. */
  sport?: { key: string; name: string };
}

// LA carte de partie ouverte des rails (spec 2026-06-24 carte-partie-unifiée ; mini-terrain +
// rejoindre sur place : spec 2026-07-27 carte-partie-mini-terrain-join) : partagée entre les
// surfaces cross-club (/decouvrir, vitrine, Mon Palova — prop `club` fournie → liseré
// identitaire + « club · ville · distance ») et le Club-house (« Ça joue bientôt » — `club`
// omis, contexte mono-club).
//
// Le lien plein-cadre est un CALQUE DE FOND (`<a>` absolument positionnée derrière le contenu,
// qui passe en `pointer-events: none`) plutôt qu'un `<a>` englobant : on ne peut pas imbriquer
// les boutons de place du mini-terrain dans une ancre. Les places du mini-terrain repassent en
// `pointer-events: auto` (cf. MatchTeams), donc restent tapables ; le reste de la carte (texte,
// chips, cellules occupées) laisse le tap traverser jusqu'au lien de fond, exactement comme
// avant la restructuration.
//
// `onJoinFree` absent = mini-terrain en lecture seule (pages d'archive figées) ; fourni = tap
// sur une place libre → l'appelant décide quoi faire (cf. useRailJoin : confirmation, invite
// compte, appel réseau, patch local). Pure : pas de fetch, pas de state.
export function OpenMatchRailCard({ match: m, club, distanceKm, href, timezone, viewerIsParticipant, onJoinFree, busy, viewerLevel = null, viewerSide = null, showSport }: {
  match: RailMatch;
  club?: { name: string; city: string | null; accentColor: string } | null;
  distanceKm?: number | null;
  href: string;
  timezone: string;
  /** Le viewer participe déjà (ou organise) cette partie : fanion « Vous jouez », places non tapables. */
  viewerIsParticipant?: boolean;
  /** Tap sur une place libre du mini-terrain → (équipe, place). Absent = lecture seule. */
  onJoinFree?: (team: 1 | 2, slot: number) => void;
  /** Appel de join en cours pour CETTE carte : désactive ses places. */
  busy?: boolean;
  /** Niveau du viewer (padel) — sert la phrase d'équilibre de la place libre. */
  viewerLevel?: number | null;
  /** Côté déclaré du viewer — sert la mention « ton côté » de la phrase d'équilibre. */
  viewerSide?: PlayingSide | null;
  /** L'ensemble affiché couvre plusieurs sports → pastille sport. Décidé par l'APPELANT
   *  (`setSpansMultipleSports` en cross-club, les sports du club en mono-club) : la carte ne
   *  voit qu'une partie et ne peut pas trancher seule. */
  showSport?: boolean;
}) {
  const { th } = useTheme();
  const levelSystemEnabled = useLevelSystemEnabled();
  const full = m.full === true;
  const joined = viewerIsParticipant === true;
  const joinable = !!onJoinFree && !joined && !full;
  const urgent = !full && m.spotsLeft === 1;
  const level = (m.targetLevelMin != null || m.targetLevelMax != null)
    ? rangeLabel(m.targetLevelMin ?? null, m.targetLevelMax ?? null) : null;
  const genderLabel = m.gender === 'WOMEN' ? 'Féminine' : m.gender === 'MIXED' ? 'Mixte' : null;
  const when = formatDateShortTimeRange(m.startTime, m.endTime, timezone);
  // Date et heure sur 2 lignes distinctes (nowrap chacune) → hauteur de carte CONSTANTE,
  // que le libellé soit court ou long (un seul champ laissait l'heure sauter à la ligne).
  const dateLabel = formatDateShort(m.startTime, timezone);
  const timeLabel = formatHourRange(m.startTime, m.endTime, timezone);
  return (
    <div
      className="pl-lift"
      style={{
        position: 'relative',
        background: th.surface, borderRadius: 20, padding: '16px 16px 15px',
        boxShadow: `${th.shadowSoft}, inset 0 0 0 1px ${th.line}`,
        overflow: 'hidden',
      }}
    >
      {/* Calque de fond : couvre toute la carte, porte la navigation (Enter/tap partout hors
          des places libres du mini-terrain). Doit rester le SEUL <a> de la carte. */}
      <a
        href={href}
        aria-label={`${full || joined ? 'Voir' : 'Rejoindre'} la partie du ${when}${club ? ` à ${club.name}` : ''}`}
        style={{ position: 'absolute', inset: 0, zIndex: 0, textDecoration: 'none' }}
      />

      <div style={{ position: 'relative', zIndex: 1, pointerEvents: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {club && (
          <>
            {/* liseré identitaire du club (surfaces cross-club uniquement) */}
            <span aria-hidden="true" data-club-band style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: club.accentColor }} />
            {/* marginTop : respire sous le liseré (4px) au lieu d'y coller ; marginBottom
                négatif : réduit le `gap: 12` du parent pour ce couple précis (headerRow →
                bloc date), sans toucher aux autres espacements de la carte. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, marginTop: 10, marginBottom: -8 }}>
              <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', background: club.accentColor, flexShrink: 0 }} />
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {club.name}
              </span>
              {club.city && (
                <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, whiteSpace: 'nowrap', flexShrink: 0 }}>· {club.city}</span>
              )}
              {distanceKm != null && (
                <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, whiteSpace: 'nowrap', flexShrink: 0 }}>· {distanceLabel(distanceKm)}</span>
              )}
            </div>
          </>
        )}

        <div>
          <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 18, letterSpacing: -0.2, color: th.text, whiteSpace: 'nowrap' }}>{dateLabel}</div>
          <div style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 18, letterSpacing: -0.2, color: th.text, whiteSpace: 'nowrap' }}>{timeLabel}</div>
          {/* Terrain + places restantes sur la même ligne (places à droite). */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 3 }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {m.resourceName}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {joined && (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap',
                  background: th.accent, color: th.onAccent, borderRadius: 999, padding: '4px 9px 4px 7px',
                  fontFamily: th.fontUI, fontWeight: 800, fontSize: 12, letterSpacing: 0.2,
                }}>
                  <Icon name="check" size={12} color={th.onAccent} />
                  Vous jouez
                </span>
              )}
              <span
                aria-label={full ? 'Complet' : `${m.spotsLeft} place${m.spotsLeft > 1 ? 's' : ''} à prendre`}
                style={{
                  fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', borderRadius: 999, padding: '4px 10px',
                  background: full ? th.surface2 : urgent ? (th.mode === 'floodlit' ? `${ACCENTS.coral}26` : `${ACCENTS.coral}33`) : (th.mode === 'floodlit' ? `${th.accent}26` : `${th.accent}33`),
                  color: full ? th.textMute : urgent ? (th.mode === 'floodlit' ? ACCENTS.coral : th.ink) : (th.mode === 'floodlit' ? th.accentInk : th.ink),
                }}>
                {full ? 'Complet' : `${m.spotsLeft} place${m.spotsLeft > 1 ? 's' : ''}`}
              </span>
            </span>
          </div>
          {/* Niveau + Classée/Amicale (si le club a activé le système, à gauche) + genre (si
              féminine/mixte, à droite), sur une même ligne — mêmes libellés que /parties.
              « Classée » en teinte chaude (apricot) pour se distancier visuellement du niveau,
              contour neutre. Classée/Amicale n'a de sens que si le club fait du classement
              (Glicko) : sans lui, aucun résultat ne change jamais rien, la chip serait un
              mensonge. `justifyContent: flex-end` sans la chip de niveau : `space-between`
              avec un seul enfant l'aurait collé à gauche. */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: levelSystemEnabled ? 'space-between' : 'flex-end', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {levelSystemEnabled && <Chip tone="line">{level ?? 'Tous niveaux'}</Chip>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {showSport && m.sport && <Chip tone="line">{m.sport.name}</Chip>}
              {levelSystemEnabled && (m.competitive === false
                ? <Chip tone="line">Amicale</Chip>
                : <Chip color={ACCENTS.apricot}>Classée</Chip>)}
              {genderLabel && <Chip tone="line">{genderLabel}</Chip>}
            </div>
          </div>
        </div>

        {/* mini-terrain : places tapables seulement si `onJoinFree` fourni et la partie n'est
            ni complète, ni déjà rejointe par le viewer (`joinable`). */}
        <MatchTeams
          size="sm"
          showTeamLabels
          busy={busy}
          players={m.players.map((p) => ({
            userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo,
            avatarUrl: p.avatarUrl, isOrganizer: p.isOrganizer, level: p.level,
            team: (p.team ?? 1) as 1 | 2, slot: p.slot,
          }))}
          capacity={m.maxPlayers}
          onJoinFree={joinable ? onJoinFree : undefined}
        />
        {joinable && (
          <MatchBalanceHint
            players={m.players.map((p) => ({ team: (p.team ?? 1) as 1 | 2, slot: p.slot, level: p.level?.level ?? null, isProvisional: p.level?.isProvisional }))}
            capacity={m.maxPlayers}
            viewerLevel={viewerLevel}
            viewerSide={viewerSide}
            levelSystemEnabled={levelSystemEnabled}
          />
        )}
      </div>
    </div>
  );
}

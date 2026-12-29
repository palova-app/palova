'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ClubDetail, MyRating, PlayerAggregate, PlayerMatchSummary, RatingPoint, Sport, StatsVisibility } from '@/lib/api';
import { statsAudienceSentence, levelTrend } from '@/lib/level/playerStats';
import { buildPortrait } from '@/lib/level/leaderboardPortrait';
import { PillTabs } from '@/components/ui/atoms';
import { LevelHero } from '@/components/player/LevelHero';
import { ReliabilityMeter } from '@/components/player/ReliabilityMeter';
import { LevelCalibration } from '@/components/player/LevelCalibration';
import { LevelSourceNote } from '@/components/player/LevelSourceNote';
import { LevelCurve } from '@/components/player/LevelCurve';
import { PlayerStatsBilan } from '@/components/player/PlayerStatsBilan';
import { PlayerPeers } from '@/components/player/PlayerPeers';
import { PlayerMatchHistoryList } from '@/components/player/PlayerMatchHistoryList';
import { Leaderboard } from '@/components/match/Leaderboard';
import { Icon } from '@/components/ui/Icon';
import { CardKicker } from '@/components/profile/CardKicker';
import { useProfileStyles } from '@/components/profile/shared';
import { MyFftRanking } from '@/components/fftRanking/MyFftRanking';
import { clubHasPadel } from '@/lib/booking/sport';

// Mon niveau ET ce qui le produit : le réglage (calibrage, fiabilité, provenance), puis les
// chiffres de jeu et la courbe, puis (hôte club) le classement DU CLUB — ex-onglet « Classement »
// de /parties, qui n'a plus lieu d'être séparé : le foyer unique du niveau et de tout ce qui le
// contextualise, c'est ici. Mon agenda › Matchs garde la liste des matchs.
//
// ⚠️ **Les blocs de chiffres sont ceux de la fiche joueur, à l'identique** (2026-08-11) :
// `PlayerStatsBilan`, `LevelCurve`, `PlayerPeers`, alimentés par le MÊME agrégat serveur.
// Avant, cet onglet avait son propre panneau (`StatsPanel`, supprimé) et son propre calcul
// client (`computePlayerStats`, supprimé) : un joueur lisait sur sa page un bilan qui ne
// ressemblait pas à celui que son partenaire lisait sur sa fiche — anneau contre tuiles,
// pourcentages absents d'un côté, partenaires et adversaires absents tout court, et trois
// dessins de courbe de niveau en circulation. Ne pas refabriquer de variante locale ici :
// toute évolution des chiffres se fait dans les composants partagés, pour les deux écrans.
//
// Ce qui reste PROPRE à cette page, parce que ça n'appartient qu'à moi : le réglage du niveau
// (réévaluer, provenance, fiabilité en %), la phrase « qui voit ces chiffres » avec sa sortie,
// et le classement du club.

interface Props {
  sports: Sport[];
  ratingSport: string;
  onRatingSport: (key: string) => void;
  rating: MyRating | null;
  /** Courbe de progression (padel), servie par le serveur — même source que la fiche. */
  levelPoints: RatingPoint[];
  /** Bilan calculé par le SERVEUR sur tout l'historique — null tant qu'il n'est pas chargé.
   *  ⚠️ Jamais un agrégat refait côté client : c'est exactement ce qui faisait diverger les
   *  deux écrans. */
  stats: PlayerAggregate | null;
  /** Ce que l'agrégat couvre, quand on est sur l'app d'un club (il le dépasse). */
  statsScopeLabel?: string;
  /** Historique paginé + cherchable, tel que servi à qui consulte ma fiche. */
  matches: PlayerMatchSummary[];
  matchesTotal: number;
  hasMoreMatches: boolean;
  onLoadMoreMatches: () => void;
  loadingMoreMatches: boolean;
  matchQuery: string;
  onMatchQuery: (value: string) => void;
  calibrating: boolean;
  ratingBusy: boolean;
  onStartCalibrate: () => void;
  onCalibrate: (level: number | null) => void;
  /** Club de l'hôte courant — null sur la plateforme : le classement est du contenu de club. */
  club: ClubDetail | null;
  viewerUserId: string | null;
  /** Réglage courant (brouillon compris : on annonce ce que l'utilisateur vient de choisir). */
  statsVisibility: StatsVisibility;
  /** Emmène à l'onglet Confidentialité — la sortie doit être à un clic de l'endroit où l'on
   *  regarde ses stats, pas cachée dans un onglet qu'on ne visite jamais. */
  onOpenPrivacy: () => void;
}

// Niveau : padel uniquement aujourd'hui. Le sélecteur de sport réapparaîtra quand
// l'utilisateur aura un niveau sur 2+ sports (drapeau à repasser true à ce moment-là).
const showLevelSportPicker = false;

export function ProfileLevel({
  sports, ratingSport, onRatingSport, rating, levelPoints, stats, statsScopeLabel,
  matches, matchesTotal, hasMoreMatches, onLoadMoreMatches, loadingMoreMatches,
  matchQuery, onMatchQuery,
  calibrating, ratingBusy, onStartCalibrate, onCalibrate, club, viewerUserId,
  statsVisibility, onOpenPrivacy,
}: Props) {
  const { th, card, label } = useProfileStyles();
  const levelSportName = sports.find((s) => s.key === ratingSport)?.name ?? 'Padel';
  const linkBtn = {
    fontFamily: th.fontUI, fontSize: 13, textDecoration: 'underline', opacity: 0.7,
    background: 'none', border: 'none', cursor: 'pointer', color: th.text,
  };

  // Le calibrage prend tout l'écran : y superposer des stats brouillerait le geste en cours.
  const showPlay = !calibrating && rating != null && rating.level != null;
  const hasPeers = !!stats && (stats.partners.length > 0 || stats.opponents.length > 0);

  // Le portrait qui coiffe la carte du niveau. ⚠️ **Aucun appel réseau de plus** : tout vient
  // de ce que la page a déjà en main.
  // ⚠️ La trajectoire se calcule avec `levelTrend`, la MÊME fonction que la carte Progression
  // plus bas : deux calculs sur 30 jours donneraient deux chiffres voisins et différents, et
  // le lecteur ne saurait pas lequel croire.
  // ⚠️ Ni `rank` ni `total` : le rang est club-scopé et la carte « Ma place » le porte déjà en
  // bas de page. `buildPortrait` sort alors sans trait de rang, ce qui est le comportement voulu.
  // ⚠️ Aucun chiffre de jeu n'est passé ni attendu : le pourcentage de victoires, la série et
  // les habitudes ont chacun leur carte plus bas sur CETTE page (cf. `leaderboardPortrait.ts`).
  // ⚠️ Horloge posée en EFFET, jamais lue au rendu : « joué il y a 14 jours » calculé côté
  // serveur puis recalculé côté client donnerait un écart d'hydratation (même règle que
  // `Leaderboard` et `OpenMatches`). Le portrait n'apparaît donc qu'au second rendu.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, []);

  const lastPoint = levelPoints.length > 0 ? levelPoints[levelPoints.length - 1] : null;
  const portrait = stats && rating?.level != null && now != null
    ? buildPortrait({
        delta30d: levelPoints.length >= 2 ? levelTrend(levelPoints, 30) : undefined,
        lastPlayedAt: lastPoint?.playedAt,
        favouritePartner: stats.partners[0] ?? null,
        playPattern: stats.playPattern,
        totalPlayed: stats.played,
      }, now)
    : null;

  return (
    <>
    <section style={card} aria-label="Mon niveau">
      <CardKicker>Mon niveau · {levelSportName}</CardKicker>
      {showLevelSportPicker && sports.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={label}>Sport du niveau</span>
          <div role="group" aria-label="Sport du niveau">
            <PillTabs options={sports.map((s) => ({ value: s.key, label: s.name }))} value={ratingSport} onChange={onRatingSport} size="sm" />
          </div>
        </div>
      )}
      {calibrating ? (
        <LevelCalibration onSelect={(l) => onCalibrate(l)} onSkip={() => onCalibrate(null)} busy={ratingBusy} />
      ) : rating && rating.level != null ? (
        <>
          <LevelHero rating={rating} portrait={portrait} onRecalibrate={onStartCalibrate} />
          <LevelSourceNote style={{ marginTop: 12 }} />
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text, margin: 0 }}>
            Niveau en cours de calibrage — joue tes premiers matchs et ton niveau s’affinera tout seul.
          </p>
          {rating && <ReliabilityMeter pct={rating.reliability} />}
          <button type="button" onClick={onStartCalibrate} style={{ ...linkBtn, alignSelf: 'flex-start' }}>
            Affiner mon niveau (optionnel)
          </button>
        </div>
      )}
    </section>

    {showPlay && stats && stats.played > 0 && (
      <section style={card} aria-label="Bilan">
        {/* ⚠️ Pas de « · Padel » ici, contrairement à la carte du niveau : l'agrégat serveur
            porte TOUS les sports (c'est aussi ce que voit qui consulte ma fiche). Le suffixer
            d'un sport en ferait un chiffre faux le jour où un club vend autre chose. */}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <CardKicker>Bilan</CardKicker>
          {statsScopeLabel && (
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>{statsScopeLabel}</span>
          )}
        </div>
        <PlayerStatsBilan stats={stats} self />
        {/* Qui voit ces chiffres, dit LÀ où on les regarde — et les deux sorties à un clic.
            ⚠️ **C'est ici que vit l'accès à ma propre fiche**, pas sous la carte du niveau où
            il était d'abord posé : « qui voit ça ? » et « qu'est-ce qu'ils voient, au juste ? »
            sont la même question, et elle se pose devant les chiffres, pas devant le réglage
            de mon niveau. Rien d'autre ne mène à `/joueurs/<moi>` : sans ce lien, le seul
            joueur qui ne peut pas lire sa fiche est celui qu'elle décrit. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', borderTop: `1px solid ${th.line}`, paddingTop: 12 }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, flex: '1 1 220px', minWidth: 0 }}>
            {statsAudienceSentence(statsVisibility)}
          </span>
          <button type="button" onClick={onOpenPrivacy} style={{ ...linkBtn, fontSize: 12.5, padding: 0 }}>
            Modifier
          </button>
          {viewerUserId && (
            // Pastille sobre plutôt qu'un lien souligné de plus : c'est une NAVIGATION vers un
            // autre écran, là où « Modifier » n'est qu'un saut d'onglet dans la même page.
            <Link
              href={`/joueurs/${encodeURIComponent(viewerUserId)}`}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none',
                border: `1px solid ${th.line}`, borderRadius: 999, padding: '6px 12px',
                fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text,
                background: th.surface, whiteSpace: 'nowrap',
              }}
            >
              <Icon name="eye" size={14} color={th.textMute} />
              Voir ma fiche
            </Link>
          )}
        </div>
      </section>
    )}

    {/* Ni kicker ni titre de carte : `LevelCurve` et `PlayerPeers` portent déjà le leur, comme
        sur la fiche. En ajouter un afficherait « Progression » deux fois de suite. */}
    {showPlay && levelPoints.length >= 2 && (
      <section style={card} aria-label="Progression">
        <LevelCurve points={levelPoints} />
      </section>
    )}

    {showPlay && hasPeers && (
      <section style={card} aria-label="Avec qui je joue">
        <PlayerPeers
          partners={stats!.partners}
          opponents={stats!.opponents}
          nemesis={stats!.nemesis}
          favouriteOpponent={stats!.favouriteOpponent}
          self
        />
      </section>
    )}

    {/* ⚠️ **Mes matchs, ici aussi** (2026-08-11). L'ancienne règle « Mon agenda › Matchs garde
        la liste » laissait cet onglet montrer un bilan de 41 matchs sans qu'aucun de ces matchs
        ne soit visible — et surtout, ma propre page était la seule à ne pas les porter, alors
        que n'importe qui les lisait sur ma fiche. Ce n'est pas un doublon de Mon agenda ›
        Matchs : là-bas on CONFIRME et on conteste un résultat, ici on relit son historique,
        cherchable par joueur, avec le gain de niveau de chaque match. */}
    {showPlay && stats && stats.played > 0 && (
      <section style={card} aria-label="Mes derniers matchs">
        <CardKicker>Mes derniers matchs</CardKicker>
        <PlayerMatchHistoryList
          matches={matches}
          total={matchesTotal}
          hasMore={hasMoreMatches}
          onLoadMore={onLoadMoreMatches}
          loadingMore={loadingMoreMatches}
          query={matchQuery}
          onQueryChange={onMatchQuery}
        />
      </section>
    )}

    {/* Classement FFT : padel seulement ; sur l'hôte plateforme (pas de club), toujours. */}
    {(!club || clubHasPadel(club)) && <MyFftRanking />}

    {/* ⚠️ **Ma place, pas la ladder** (2026-08-11). La liste complète des joueurs du club vit
        sur `/parties` : c'est du contenu de CLUB, sa place est là où l'on cherche avec qui
        jouer. Ici ne reste que le fait qui me concerne — mon rang — avec la sortie vers elle.
        Jamais sur la plateforme (pas de club = pas de classement). Masqué pendant le calibrage
        plein écran. */}
    {!calibrating && club && (
      <section style={card} aria-label="Ma place au classement">
        <CardKicker>Ma place · {club.name}</CardKicker>
        <Leaderboard club={club} viewerUserId={viewerUserId} variant="mine" />
      </section>
    )}
    </>
  );
}

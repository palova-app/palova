'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, cardShadow } from '@/lib/theme/theme';
import type { PlayerMatchSummary, PlayerMatchParticipant } from '@/lib/api';
import { playerLabel } from '@/lib/names';
import { PlayerLink } from '@/components/player/PlayerLink';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { Icon } from '@/components/ui/Icon';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Historique en lecture seule (pas de confirmation ni de litige, contrairement à
 * MyMatchesList — cette liste est celle du profil d'un AUTRE joueur). Ne montre jamais
 * « Vous » : `players[].isMe` désigne ici le SUJET de la page, pas le visiteur.
 *
 * Présenté en **tableau de score** — une ligne par équipe, une colonne par manche — et non
 * plus en « 6-0 / 7-5 avec X contre Y ». La ligne de texte obligeait à reconstruire mentalement
 * qui avait gagné quelle manche, alors que c'est la seule chose qu'on lit dans un score ; et
 * elle n'avait aucune place où loger le niveau des joueurs.
 *
 * Le vocabulaire visuel est celui des **tableaux de tournoi** (`DrawMatchCard`/`TeamsGrid`) :
 * avatars de paire superposés, niveau en pastille, ligne gagnante sur fond d'accent avec son
 * liseré, manches en chiffres monospacés. Deux surfaces qui montrent la même chose — un score
 * de padel à quatre — ne doivent pas avoir deux graphismes.
 *
 * ⚠️ **Le liseré d'accent marque le VAINQUEUR, pas le sujet de la fiche** — c'est le sens qu'il
 * a dans les tableaux, et lui en donner un autre ici rendrait les deux écrans contradictoires.
 * Le sujet, lui, se repère à l'anneau d'accent autour de son avatar et à sa place en tête de
 * ligne ; le badge Gagné/Perdu de l'en-tête, lui, est bien de son point de vue.
 */
export function PlayerMatchHistoryList({ matches, total, hasMore, onLoadMore, loadingMore, query, onQueryChange }: {
  matches: PlayerMatchSummary[];
  /** Matchs répondant à la recherche — jamais `matches.length`, qui n'est que la page servie. */
  total?: number;
  hasMore: boolean;
  onLoadMore: () => void;
  loadingMore: boolean;
  /** Recherche par partenaire/adversaire. Absente = pas de champ (liste nue). */
  query?: string;
  onQueryChange?: (value: string) => void;
}) {
  const { th } = useTheme();
  const searchable = onQueryChange != null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {searchable && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px 12px' }}>
          <PlayerSearchField value={query ?? ''} onChange={onQueryChange!} />
          {/* ⚠️ Le compte vient du serveur, pas de `matches.length` : avec la pagination, une
              recherche à 12 résultats afficherait « 10 matchs trouvés » — et le « Voir plus »
              juste dessous contredirait le compte. */}
          {query && total != null && matches.length > 0 && (
            <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute }}>
              {total} match{total > 1 ? 's' : ''} trouvé{total > 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}

      {matches.length === 0 ? (
        <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textFaint, margin: 0 }}>
          {query
            ? `Aucun match avec « ${query} ».`
            : 'Aucun match confirmé pour l’instant.'}
        </p>
      ) : (
        <>
          {/* ⚠️ `auto-fill`, jamais `auto-fit` : la largeur d'une carte ne doit pas dépendre du
              nombre de matchs restants, sinon la dernière page s'affiche en cartes plus larges
              que les précédentes. Une seule colonne sous ~840 px.
              ⚠️ Le plancher de 400 px vise DEUX colonnes, pas trois : à 320 px une paire ne
              tenait plus sur une ligne, et les cartes alternaient entre une et deux lignes de
              noms selon la longueur des patronymes — la grille paraissait bancale.
              ⚠️ `min(400px, 100%)` et NON `400px` : un plancher fixe ne descend jamais sous sa
              valeur, donc sur un écran de 390 px la colonne restait à 400 et toutes les cartes
              débordaient à droite — scores et badge « Gagné » coupés hors du cadre. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(400px, 100%), 1fr))', gap: 10 }}>
            {matches.map((m) => <MatchCard key={m.matchId} match={m} />)}
          </div>
          {hasMore && (
            <button type="button" onClick={onLoadMore} disabled={loadingMore} style={{
              alignSelf: 'flex-start', background: 'none', border: 'none', cursor: 'pointer',
              fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.accentInk, opacity: loadingMore ? 0.6 : 1,
            }}>
              {loadingMore ? 'Chargement…' : 'Voir plus'}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Champ de recherche d'un partenaire/adversaire. Le filtrage est fait par le SERVEUR (cf.
 *  playerMatchSearch.ts) : filtrer ici ne verrait que la page chargée. */
function PlayerSearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { th } = useTheme();
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, maxWidth: 340,
      background: th.surface, borderRadius: 11, padding: '8px 12px',
      boxShadow: `inset 0 0 0 1px ${th.line}`,
    }}>
      <Icon name="search" size={15} color={th.textFaint} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Chercher un joueur"
        aria-label="Chercher un joueur dans les matchs"
        style={{
          flex: 1, minWidth: 0, border: 'none', background: 'transparent', outline: 'none',
          fontFamily: th.fontUI, fontSize: 14, color: th.text,
        }}
      />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Effacer la recherche" style={{
          background: 'none', border: 'none', cursor: 'pointer', padding: 0,
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute,
        }}>
          Effacer
        </button>
      )}
    </div>
  );
}

function MatchCard({ match }: { match: PlayerMatchSummary }) {
  const { th } = useTheme();
  const won = match.winningTeam === match.myTeam;
  const otherTeam = match.myTeam === 1 ? 2 : 1;
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 7, padding: '11px 12px', borderRadius: 14,
      background: th.surface,
      boxShadow: `${cardShadow('0 6px 18px rgba(24,21,16,0.06), 0 1px 2px rgba(24,21,16,0.04)')}, inset 0 0 0 1px ${th.line}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>{formatDate(match.playedAt)}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <LevelDelta delta={match.levelDelta} />
          {match.winningTeam != null && (
            <span style={{
              fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 0.3, textTransform: 'uppercase',
              borderRadius: 999, padding: '3px 9px',
              background: won ? `${ACCENTS.emerald}1f` : `${ACCENTS.coral}1f`,
              color: won ? ACCENTS.emerald : ACCENTS.coral,
            }}>
              {won ? 'Gagné' : 'Perdu'}
            </span>
          )}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <TeamRow match={match} team={match.myTeam} />
        <TeamRow match={match} team={otherTeam} />
      </div>
    </div>
  );
}

function TeamRow({ match, team }: { match: PlayerMatchSummary; team: number }) {
  const { th } = useTheme();
  // Le sujet de la fiche ouvre sa propre ligne : sur une fiche, on cherche d'abord son nom, et
  // l'ordre de la base le plaçait au hasard en deuxième. (`isMe` = le sujet, pas le visiteur.)
  const players = match.players
    .filter((p) => p.team === team)
    .sort((a, b) => Number(b.isMe) - Number(a.isMe));
  const teamWon = match.winningTeam === team;

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8,
      padding: '4px 6px', margin: '0 -6px', borderRadius: 8,
      background: teamWon ? `${th.accent}0e` : 'transparent',
      boxShadow: teamWon ? `inset 2.5px 0 0 0 ${th.accent}` : 'none',
    }}>
      <span style={{ display: 'flex', flexShrink: 0 }}>
        {players.map((p, i) => (
          <span
            key={p.userId}
            style={{
              borderRadius: '50%', marginLeft: i > 0 ? -9 : 0,
              // Anneau d'accent = le sujet de la fiche ; anneau de surface = simple
              // superposition, comme sur les cartes de binôme d'un tournoi.
              boxShadow: `0 0 0 2px ${p.isMe ? th.accent : th.surface}`,
            }}
          >
            <Avatar firstName={p.firstName} lastName={p.lastName} avatarUrl={null} size={24} color={colorForSeed(p.userId)} />
          </span>
        ))}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: '2px 10px', alignItems: 'center' }}>
        {players.map((p) => (
          <span key={p.userId} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            <span style={{
              fontFamily: th.fontUI, fontSize: 12.5, fontWeight: teamWon ? 800 : 600,
              color: teamWon ? th.text : th.textMute,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140,
            }}>
              <PlayerLink userId={p.userId}>{playerLabel(p)}</PlayerLink>
            </span>
            <PlayerLevel player={p} />
          </span>
        ))}
      </span>
      {/* Étiqueté : lus à la suite des noms, « 6 4 » ne veut rien dire pour un lecteur d'écran
          — et rien ne relie les chiffres aux manches. */}
      <span
        aria-label={`Manches : ${match.sets.map((s) => s[team - 1]).join(', ')}`}
        style={{ display: 'flex', gap: 3, flexShrink: 0 }}
      >
        {match.sets.map((s, i) => (
          <span key={i} aria-hidden="true" style={{
            minWidth: 16, textAlign: 'center',
            fontFamily: th.fontMono, fontSize: 13.5, fontWeight: teamWon ? 700 : 500,
            color: teamWon ? th.text : th.textMute,
          }}>
            {s[team - 1]}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * Ce que le match a fait au niveau du sujet — le « +0.06 ».
 *
 * ⚠️ **Muet à zéro comme à `null`** : un match qui n'a rien changé au niveau n'a rien à dire,
 * et « +0.00 » se lit comme une donnée quand ce n'en est pas une. Il vaut `null` sur un match
 * non classé (amicale) et sur un match dont le rating n'a pas encore été appliqué.
 *
 * ⚠️ Signe TOUJOURS affiché, y compris le « + » : sans lui, « 0.06 » ressemble à un niveau
 * (il y en a quatre autres sur la même carte) plutôt qu'à une variation.
 */
function LevelDelta({ delta }: { delta: number | null }) {
  const { th } = useTheme();
  if (delta == null || delta === 0) return null;
  const up = delta > 0;
  return (
    <span
      title="Effet de ce match sur son niveau"
      style={{
        fontFamily: th.fontMono, fontSize: 11.5, fontWeight: 700,
        color: up ? ACCENTS.emerald : ACCENTS.coral,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {up ? '+' : '−'}{Math.abs(delta).toFixed(2)}
    </span>
  );
}

/**
 * Niveau au moment du match — muet quand le match n'était pas classé (`level` null) : un
 * « 0.0 » y serait une information fausse, pas une absence.
 *
 * ⚠️ Même graphisme que `LevelChip` en taille `xs` (fond `surface2`, pastille arrondie), mais
 * ce n'est PAS ce composant : `LevelChip` attend un niveau vivant (palier, fiabilité, calibrage)
 * quand on n'a ici qu'un nombre figé, celui du jour du match. Lui passer un objet reconstitué
 * ferait afficher au survol une fiabilité inventée.
 */
function PlayerLevel({ player }: { player: PlayerMatchParticipant }) {
  const { th } = useTheme();
  if (player.level == null) return null;
  return (
    <span
      title="Niveau au moment du match"
      style={{
        display: 'inline-flex', alignItems: 'center', borderRadius: 999, padding: '1px 5px',
        fontFamily: th.fontUI, fontSize: 10, fontWeight: 700, color: th.textMute,
        background: th.surface2, lineHeight: 1.2, flexShrink: 0,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {player.level.toFixed(1)}
    </span>
  );
}

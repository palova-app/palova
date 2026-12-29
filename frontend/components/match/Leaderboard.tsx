'use client';
import { useEffect, useState, useCallback } from 'react';
import { api, ClubDetail, ClubLeaderboard, LeaderboardMe } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { useAuth } from '@/lib/hooks/useAuth';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { playerLabel } from '@/lib/names';
import { PlayerLink } from '@/components/player/PlayerLink';
import { LEVEL_SPORT_KEY, sportHasLevels } from '@/lib/level/level';
import { ACCENTS } from '@/lib/theme/theme';
import { LevelScale } from '@/components/match/LevelScale';
import { Icon } from '@/components/ui/Icon';
import { SelectionChip } from '@/components/ui/SelectionChip';
import {
  groupByTier, isActive, lastPlayedLabel, matchesQuery, sortEntries, sortNotice, SORT_LABELS,
  type LeaderboardSort,
} from '@/lib/level/leaderboard';

// Classement des joueurs du club par niveau. Content-only (pas de Screen/ClubNav ni padding
// de page — embarqué dans une carte de `/me/profile` › onglet Niveau, hôte club uniquement).
//
// Ne porte QUE du contenu de club : la ladder, ma place dedans, et l'opt-in pour y figurer.
// Mes stats personnelles (niveau, forme, sets, partenaire favori) vivent plus haut dans le
// même onglet (StatsPanel) — ici, ce qui appartient au club ; au-dessus, ce qui m'appartient.
/**
 * Ma ligne de contexte au-dessus de la ladder : où je me situe DANS ce club, ou la porte
 * pour y entrer. Volontairement compact (un en-tête, pas un tableau de bord) — le détail
 * est à un lien d'ici.
 */
function MyRankCard({ me, totalRanked, tier, onOptIn, optingIn, linkHref, linkLabel }: {
  me: LeaderboardMe;
  totalRanked: number;
  tier: string | null;
  onOptIn: () => void;
  optingIn: boolean;
  /** Où mène la sortie de la tuile : la ladder depuis mon profil, mes stats depuis la ladder. */
  linkHref: string;
  linkLabel: string;
}) {
  const { th } = useTheme();
  const wash: React.CSSProperties = {
    background: `${th.accent}1f`, borderRadius: 16, padding: '13px 16px',
    display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10,
  };
  const line: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text };

  if (me.ranked && me.rank != null) {
    return (
      <div style={wash}>
        <span style={{ ...line, minWidth: 0 }}>
          {/* « 1er », pas « 1e » : l'ordinal français de 1 n'est pas régulier. */}
          Vous êtes {me.rank}<sup>{me.rank === 1 ? 'er' : 'e'}</sup> sur {totalRanked} au classement
          {me.level != null && (
            <span style={{ fontWeight: 600, color: th.textMute }}>
              {' · '}{me.level.toFixed(1)}{tier ? ` ${tier}` : ''}
            </span>
          )}
        </span>
        <a href={linkHref} style={{
          marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700,
          color: th.text, textDecoration: 'underline', textUnderlineOffset: 3, whiteSpace: 'nowrap',
        }}>
          {linkLabel}
        </a>
      </div>
    );
  }
  if (!me.optedIn) {
    return (
      <div style={{ ...wash, flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
        <span style={line}>Vous n&apos;apparaissez pas dans le classement.</span>
        <button onClick={onOptIn} disabled={optingIn}
          style={{ background: th.accent, color: th.onAccent, border: 'none', borderRadius: 999, padding: '8px 16px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, cursor: 'pointer', opacity: optingIn ? 0.6 : 1 }}>
          Apparaître dans le classement
        </button>
      </div>
    );
  }
  if (me.matchesToGo > 0) {
    return (
      <div style={wash}>
        <span style={line}>Encore {me.matchesToGo} match{me.matchesToGo > 1 ? 's' : ''} pour être classé.</span>
      </div>
    );
  }
  // Assez de matchs, mais toujours contre les mêmes personnes. Sans cette phrase, l'écran
  // n'aurait plus rien à dire (le cas tombait dans le `return null` ci-dessous) : le joueur
  // verrait « 0 match restant » et resterait non classé, sans le moindre indice.
  const opponentsToGo = me.opponentsToGo ?? 0;
  if (opponentsToGo > 0) {
    const s = opponentsToGo > 1 ? 's' : '';
    return (
      <div style={wash}>
        <span style={line}>
          Encore {opponentsToGo} adversaire{s} différent{s} pour être classé — le classement
          compare des joueurs qui se sont rencontrés.
        </span>
      </div>
    );
  }
  // Opté, assez de matchs, assez d'adversaires, et pourtant pas classé. La ladder, elle, a son
  // état vide pour le dire — mais la tuile sert AUSSI seule (variante « ma place », dans mon
  // profil), où rendre `null` laisserait une carte vide. Une phrase, donc, toujours.
  return (
    <div style={wash}>
      <span style={line}>Vous n’êtes pas encore classé dans ce club.</span>
      <a href={linkHref} style={{
        marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700,
        color: th.text, textDecoration: 'underline', textUnderlineOffset: 3, whiteSpace: 'nowrap',
      }}>
        {linkLabel}
      </a>
    </div>
  );
}

/**
 * Progression du niveau sur 30 jours.
 *
 * ⚠️ **Trois états, pas deux.** `undefined` = le serveur ne le dit pas (backend antérieur) → on
 * se tait. `null` = n'a pas joué du mois → « — », qui n'est PAS la même chose que « 0,0 » (a
 * joué et n'a pas bougé). Confondre les deux ferait passer un joueur absent pour un joueur
 * stable, exactement l'information qu'on cherchait à donner.
 *
 * ⚠️ Largeur fixe : c'est la dernière colonne, elle ne doit pas faire respirer la précédente
 * d'une ligne à l'autre.
 */
function DeltaChip({ delta }: { delta?: number | null }) {
  const { th } = useTheme();
  const box: React.CSSProperties = {
    width: 84, textAlign: 'right', fontFamily: th.fontUI, fontSize: 12, fontWeight: 700,
    whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
  };
  if (delta === undefined) return <span style={{ ...box }} />;
  if (delta === null) return <span style={{ ...box, color: th.textFaint, fontWeight: 600 }}>—</span>;
  const up = delta >= 0.05, down = delta <= -0.05;
  return (
    <span style={{ ...box, color: up ? ACCENTS.emerald : down ? ACCENTS.coral : th.textMute, fontWeight: up || down ? 700 : 600 }}>
      {up ? `▲ +${delta.toFixed(1)}` : down ? `▼ ${delta.toFixed(1)}` : 'stable'}
    </span>
  );
}

// Nombre de lignes rendues avant de replier le reste derrière « Charger plus » — un club avec
// beaucoup de joueurs classés ne doit pas tout afficher d'un coup (même mécanique que
// « Passées »/Mon agenda). `MyRankCard` continue de lire `entries.length` (le vrai total),
// seul le rendu de la ladder est plafonné.
const LEADERBOARD_PAGE_SIZE = 20;

export function Leaderboard({ club, viewerUserId, variant = 'full' }: {
  club: ClubDetail;
  viewerUserId: string | null;
  /** `full` = la ladder du club (sur /parties). `mine` = ma seule place dedans, avec la
   *  sortie vers la ladder (dans « Mon profil › Niveau »). Le classement est du contenu de
   *  CLUB : il vit là où l'on cherche avec qui jouer, pas dans les réglages de mon compte —
   *  mon profil n'en garde que le fait qui me concerne. */
  variant?: 'full' | 'mine';
}) {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const isDesktop = useIsDesktop();
  const [sort, setSort] = useState<LeaderboardSort>('level');
  // Horloge posée en effet, jamais lue au rendu : « joué aujourd'hui » calculé côté serveur
  // puis re-calculé côté client donnerait un écart d'hydratation (même règle qu'OpenMatches).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, []);
  const [data, setData] = useState<ClubLeaderboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [optingIn, setOptingIn] = useState(false);
  const [visibleCount, setVisibleCount] = useState(LEADERBOARD_PAGE_SIZE);
  const [query, setQuery] = useState('');

  // ⚠️ **Seuls les sports QUI ONT un niveau** (2026-08-11). La liste partait des sports du
  // club : un club qui vend aussi du tennis proposait « Tennis » dans un sélecteur de
  // CLASSEMENT — or le système de niveau est padel-uniquement (`sportHasLevels`), donc le
  // choisir ne pouvait servir qu'un classement vide. Ce filtre ramène la liste à un seul
  // sport partout aujourd'hui, ce qui fait disparaître le sélecteur (masqué sous 2 entrées) ;
  // il se rallumera tout seul le jour où un 2ᵉ sport sera noté, sans retoucher cet écran.
  const clubSportsList = (club.clubSports ?? [])
    .map((cs) => ({ key: cs.sport.key, name: cs.sport.name }))
    .filter((s) => sportHasLevels(s.key));
  const firstSportKey = clubSportsList[0]?.key ?? LEVEL_SPORT_KEY;

  // Sport sélectionné pour le leaderboard : initialisé à la préférence (si disponible dans le club), sinon 1er sport
  const [lbSport, setLbSport] = useState<string>(firstSportKey);
  const [sportInitialized, setSportInitialized] = useState(false);

  // Charge le profil pour connaître le sport préféré, SEULEMENT si plusieurs sports disponibles
  useEffect(() => {
    if (!token || sportInitialized || clubSportsList.length <= 1) {
      // Pas de choix possible → considéré comme initialisé
      if (!sportInitialized) setSportInitialized(true);
      return;
    }
    api.getMyProfile(token).then((profile) => {
      const preferred = profile?.preferredSport?.key;
      if (preferred && clubSportsList.some((s) => s.key === preferred)) {
        setLbSport(preferred);
      }
      setSportInitialized(true);
    }).catch(() => {
      setSportInitialized(true);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // ⚠️ Plus de garde `if (!token)` : le classement se charge aussi pour un visiteur SANS
  // COMPTE (page publique depuis le 2026-08-11). C'est le serveur qui décide de ce qu'il
  // montre — il rend les mêmes entrées et `me: null`.
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.getClubLeaderboard(club.slug, token ?? null, lbSport));
      setError(false);
    }
    catch { setData(null); setError(true); }
    finally { setLoading(false); }
  }, [club.slug, token, lbSport]);

  // Charge le leaderboard dès que ready ET sport initialisé
  useEffect(() => {
    if (!ready || !sportInitialized) return;
    load();
  }, [ready, load, sportInitialized]);

  const optIn = async () => {
    if (!token) return;
    setOptingIn(true);
    try { await api.updateMyProfile({ showInLeaderboard: true }, token); await load(); }
    catch { /* best-effort : la CTA reste affichée */ }
    finally { setOptingIn(false); }
  };

  const card: React.CSSProperties = { background: th.surface, borderRadius: 16, padding: '14px 16px', boxShadow: `inset 0 0 0 1px ${th.line}` };
  const muted: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.5 };

  if (!ready || loading) {
    return <div style={{ padding: '12px 0', textAlign: 'center', ...muted }}>Chargement…</div>;
  }
  // ⚠️ `variant="mine"` (la tuile « Ma place » du profil) n'a rien à dire sans session : elle
  // vit dans /me, donc ce cas n'arrive pas, mais elle ne doit surtout pas afficher la ladder.
  if (!token && variant === 'mine') {
    return <div style={{ padding: '12px 0', textAlign: 'center', ...muted }}>Connectez-vous pour voir votre place.</div>;
  }
  if (error || !data) {
    return (
      <div style={{ padding: '12px 0', textAlign: 'center', ...muted }}>
        Impossible de charger le classement pour le moment.
        <div style={{ marginTop: 12 }}>
          <button onClick={load} style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 999, padding: '8px 16px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700 }}>Réessayer</button>
        </div>
      </div>
    );
  }

  const { entries, me } = data;
  const searching = query.trim().length > 0;
  const ordered = sortEntries(entries, sort);
  // ⚠️ Le filtre porte sur TOUTES les entrées, jamais sur la tranche déjà visible : chercher
  // quelqu'un qui est 47ᵉ doit le trouver sans avoir à charger trois pages d'abord.
  const found = searching ? ordered.filter((e) => matchesQuery(e, query)) : ordered;
  // ⚠️ On pagine AVANT de grouper : grouper d'abord puis couper trancherait un palier en deux
  // et laisserait un en-tête « Intermédiaire · 5 joueurs » au-dessus de deux lignes.
  // Une recherche, elle, ne pagine pas : un jeu filtré est petit, et paginer ce qu'on vient
  // de chercher est absurde.
  const shown = searching ? found : found.slice(0, visibleCount);
  // Le regroupement par palier n'a de sens que dans l'ordre du niveau : sur « qui monte », il
  // contredirait le tri demandé (des paliers entrelacés). Un seul groupe sans en-tête, alors.
  // Sous recherche il devient du bruit : un en-tête « Intermédiaire · 1 joueur » au-dessus de
  // chaque résultat épars ne donne aucun rythme.
  const groups = sort === 'level' && !searching
    ? groupByTier(shown).map((g) => ({ ...g, header: true }))
    : [{ tier: 'tous', entries: shown, header: false }];
  // Se lit sur TOUTES les entrées, pas sur la page affichée : « personne n'a bougé » est une
  // propriété du classement, pas des vingt premières lignes. Muet sous recherche : il parle
  // d'un ordre que le filtre vient de remplacer.
  const notice = searching ? null : sortNotice(entries, sort);

  // ⚠️ `me` est `null` pour un VISITEUR SANS COMPTE (la page est publique depuis le 2026-08-11) :
  // il n'a pas de place à situer, et l'inviter à cocher un réglage qu'il ne peut pas atteindre
  // serait un cul-de-sac. On ne rend alors pas la carte du tout — la liste se suffit.
  // ⚠️ Ça ne contredit pas « la tuile ne rend jamais null » : cette règle vise `variant="mine"`,
  // servie SEULE dans le profil, donc toujours à quelqu'un de connecté.
  const myRank = me === null ? null : (
    <MyRankCard
      me={me}
      totalRanked={entries.length}
      tier={entries.find((e) => e.userId === viewerUserId)?.tier ?? null}
      onOptIn={optIn}
      optingIn={optingIn}
      linkHref={variant === 'mine' ? '/classement' : '/me/profile?tab=niveau'}
      linkLabel={variant === 'mine' ? 'Voir le classement →' : 'Voir mes stats →'}
    />
  );

  if (variant === 'mine') return myRank;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Sélecteur de sport (masqué s'il n'y a qu'un sport noté — donc toujours, aujourd'hui) */}
      {clubSportsList.length > 1 && (
        <select
          value={lbSport}
          onChange={(e) => setLbSport(e.target.value)}
          style={{
            alignSelf: 'flex-start',
            fontFamily: th.fontUI,
            fontSize: 14,
            color: th.text,
            background: th.surface,
            border: `1px solid ${th.line}`,
            borderRadius: 8,
            padding: '6px 10px',
            cursor: 'pointer',
          }}
        >
          {clubSportsList.map((s) => (
            <option key={s.key} value={s.key}>{s.name}</option>
          ))}
        </select>
      )}

      {/* Ma place dans CE classement — le reste de mes stats vit dans « Mon profil › Niveau ». */}
      {myRank}

      {/* Liste */}
      {entries.length === 0 ? (
        <div style={{ padding: '20px 0', textAlign: 'center', ...muted }}>
          Aucun joueur classé pour le moment. Activez l&apos;affichage et jouez des matchs pour apparaître.
        </div>
      ) : (
        <>
          {/* Retrouver quelqu'un dans un club de quatre-vingts classés. ⚠️ Rendu seulement
              quand il y a une liste : au-dessus de l'état vide, il promettrait des joueurs
              qui n'existent pas. */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <span aria-hidden="true" style={{ position: 'absolute', left: 13, display: 'inline-flex', pointerEvents: 'none' }}>
              <Icon name="search" size={16} color={th.textFaint} />
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un joueur"
              aria-label="Rechercher un joueur"
              style={{
                width: '100%', boxSizing: 'border-box', padding: '10px 38px',
                borderRadius: 999, border: `1px solid ${th.line}`, background: th.surface,
                color: th.text, fontFamily: th.fontUI, fontSize: 14,
              }}
            />
            {searching && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Effacer la recherche"
                style={{
                  position: 'absolute', right: 9, border: 'none', background: 'transparent',
                  cursor: 'pointer', padding: 6, display: 'inline-flex', borderRadius: 999,
                }}
              >
                <Icon name="x" size={15} color={th.textMute} />
              </button>
            )}
          </div>

          {/* La carte du club AVANT sa liste : on situe, puis on détaille. Masquée sous
              recherche — on cherche une personne, pas une vue d'ensemble. */}
          {!searching && (
            <div style={{ ...card, padding: '14px 16px 8px' }}>
              <LevelScale entries={entries} viewerUserId={viewerUserId} />
            </div>
          )}

          {/* Trois lectures du même classement. ⚠️ Le rang affiché reste TOUJOURS celui du
              niveau : trier par progression ne sacre pas « 1ᵉʳ » celui qui monte le plus. */}
          <div role="group" aria-label="Trier le classement" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {SORT_LABELS.map((s) => {
              const on = sort === s.value;
              return (
                <SelectionChip key={s.value} label={s.label} active={on} onClick={() => setSort(s.value)} />
              );
            })}
          </div>

          {/* ⚠️ Quand la colonne triée est entièrement vide, `sortEntries` retombe sur le rang :
              « Qui monte » sert alors la liste « Niveau » à l'identique, et le lecteur croit que
              le 1ᵉʳ du club est celui qui progresse le plus. Le bandeau dit ce que la liste ne
              peut pas dire — et se tait dès qu'une seule valeur est connue. */}
          {notice && (
            <div style={{
              ...card, padding: '10px 14px', fontFamily: th.fontUI, fontSize: 13,
              color: th.textMute, textAlign: 'center',
            }}>{notice}</div>
          )}

          {/* ⚠️ **UNE liste, pas N cartes** (2026-08-11). Chaque ligne était une carte à liseré
              posée dans la carte de la section : onze boîtes encadrées empilées à 8 px les unes
              des autres, dans une boîte encadrée — un classement se lit en colonnes alignées,
              pas en pavés. Les lignes sont désormais séparées par un simple filet, dans un seul
              cadre, et les colonnes (rang, joueur, niveau) tombent d'aplomb.
              ⚠️ Le palier est porté par un EN-TÊTE de groupe, plus par chaque ligne : répété
              onze fois, « Intermédiaire » n'était que du bruit ; en en-tête, il donne le rythme
              et dit combien ils sont. Les tris « qui monte » / « les plus actifs » cassent
              volontairement ce regroupement (il contredirait l'ordre demandé). */}
          {searching && found.length === 0 && (
            <div style={{ padding: '20px 0', textAlign: 'center', ...muted }}>
              Aucun joueur ne correspond à «&nbsp;{query.trim()}&nbsp;».
            </div>
          )}

          {/* Enveloppe sans ré-indentation du bloc : une liste vide rendrait un cadre bordé
              vide sous le message ci-dessus. */}
          {shown.length > 0 && (
          <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
            {groups.map((g) => (
              <div key={g.tier}>
                {g.header && (
                  <div style={{
                    display: 'flex', alignItems: 'baseline', gap: 8, padding: '9px 14px 7px',
                    background: th.surfaceHi, borderTop: `1px solid ${th.line}`,
                  }}>
                    {/* `data-testid` : le nom du palier s'affiche aussi dans le portrait,
                        juste au-dessus. Sans cible précise, les tests des en-têtes de groupe
                        attrapent les deux. */}
                    <span data-testid="lb-tier" style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textMute }}>
                      {g.tier}
                    </span>
                    <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint }}>
                      {g.entries.length} joueur{g.entries.length > 1 ? 's' : ''}
                    </span>
                  </div>
                )}
                {g.entries.map((e, i) => {
              const mine = e.userId === viewerUserId;
              return (
                <div key={e.userId} style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px 10px 11px',
                  borderTop: i === 0 ? 'none' : `1px solid ${th.line}`,
                  background: mine ? `${th.accent}14` : 'transparent',
                  // Rail plutôt qu'anneau : sur une liste continue, un anneau complet
                  // redécouperait une carte au milieu des lignes — exactement ce qu'on retire.
                  boxShadow: mine ? `inset 3px 0 0 ${th.accent}` : 'none',
                }}>
                  {/* Podium : la marche est portée par une pastille pleine, le reste par un
                      chiffre nu. `tabular-nums` pour que 1 et 11 gardent la même gouttière. */}
                  <span style={{
                    fontFamily: th.fontUI, fontWeight: 800, fontSize: 13, flexShrink: 0,
                    width: 26, height: 26, borderRadius: 999,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    fontVariantNumeric: 'tabular-nums',
                    // ⚠️ Une seule pastille PLEINE, la première. Les marches 2 et 3 sont des
                    // lavis clairs : à mi-opacité, l'accent donnait un bleu franc sous une
                    // encre sombre — le contraste dépendait alors de la teinte choisie par le
                    // club, donc invérifiable. Plein → encre d'accent (`inkOn`, qui tranche) ;
                    // lavis → encre de texte, sûre sur un fond presque blanc.
                    background: e.rank === 1 ? th.accent : e.rank === 2 ? `${th.accent}33` : e.rank === 3 ? `${th.accent}1a` : 'transparent',
                    color: e.rank === 1 ? inkOn(th.accent) : e.rank <= 3 ? th.text : th.textMute,
                  }}>{e.rank}</span>
                  <Avatar firstName={e.firstName} lastName={e.lastName} avatarUrl={e.avatarUrl} size={32} color={colorForSeed(e.userId)} />
                  {/* Le nom mène à la fiche, comme partout ailleurs (historique, partenaires) :
                      un classement où l'on ne peut pas cliquer sur un joueur est un cul-de-sac.
                      Sous lui, la VIE du joueur : combien de matchs, et depuis quand il n'a pas
                      joué — la différence entre un 4.2 qui grimpe et un 4.2 endormi depuis trois
                      mois, qu'un rang seul ne dira jamais. */}
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 1, flex: 1, minWidth: 0 }}>
                    <span data-testid="lb-name" style={{ fontFamily: th.fontUI, fontWeight: mine ? 800 : 600, fontSize: 14.5, color: th.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <PlayerLink userId={e.userId}>{playerLabel(e)}</PlayerLink>
                    </span>
                    {now != null && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {/* Pastille de vie : verte s'il a joué dans les 30 jours. C'est le
                            premier coup d'œil avant d'écrire à quelqu'un. */}
                        <span aria-hidden="true" style={{
                          width: 6, height: 6, borderRadius: 999, flexShrink: 0,
                          background: isActive(e.lastPlayedAt, now) ? ACCENTS.emerald : th.lineStrong,
                        }} />
                        {e.matchesPlayed} match{e.matchesPlayed > 1 ? 's' : ''}
                        {lastPlayedLabel(e.lastPlayedAt, now) && <> · {lastPlayedLabel(e.lastPlayedAt, now)}</>}
                      </span>
                    )}
                  </span>
                  {/* ⚠️ Les cellules de droite sont de largeur FIXE. Laissées libres, le palier
                      (« Avancé » vs « Intermédiaire ») poussait le niveau d'une ligne à l'autre :
                      la colonne des chiffres ondulait, alors que c'est précisément la colonne
                      qu'on descend du regard dans un classement.
                      ⚠️ Le palier ne se répète plus sur la ligne — il est en en-tête de groupe.
                      Sa place sert désormais à la progression, qui, elle, change d'une ligne à
                      l'autre. Elle tombe sous 768 px : le nom est la seule colonne élastique et
                      « Théo Lechampion » finissait en « Théo Lecham… ». */}
                  <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, fontFamily: th.fontUI, flexShrink: 0 }}>
                    <strong style={{ fontSize: 15, color: th.text, fontVariantNumeric: 'tabular-nums', width: 30, textAlign: 'right' }}>{e.level.toFixed(1)}</strong>
                    {isDesktop && <DeltaChip delta={e.delta30d} />}
                  </span>
                </div>
              );
                })}
              </div>
            ))}
          </div>
          )}
          {!searching && entries.length > visibleCount && (
            <button type="button" onClick={() => setVisibleCount((v) => v + LEADERBOARD_PAGE_SIZE)} style={{
              marginTop: 2, width: '100%', padding: '10px 0', borderRadius: 10,
              border: `1px solid ${th.line}`, background: th.surface, color: th.text, cursor: 'pointer',
              fontFamily: th.fontUI, fontWeight: 600,
            }}>Charger plus</button>
          )}
        </>
      )}
    </div>
  );
}

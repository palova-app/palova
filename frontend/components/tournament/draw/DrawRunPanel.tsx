'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import type { DrawMatch } from '@/lib/api';
import { formatElapsed, formatRest, isLive, liveMinutes, matchNumber, readyQueue } from '@/lib/tournament/tournamentDraw';
import { DrawPanel } from './DrawShell';
import { DrawRounds } from '../DrawRounds';
import { DrawMatchList } from '../DrawMatchList';
import { inkOn } from '@/lib/theme/theme';
import { PalettePicker } from '../PalettePicker';
import type { TournoiPaletteKey } from '@/lib/tournament/tournamentPalette';
import { LIVE, RADIUS_TAP, figure, heading, liveInk, meta, notionInk, notionWash, rowRule, seatInk, sectionRule } from '@/lib/tournament/tournamentTheme';
import { Icon } from '@/components/ui/Icon';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';

/** Cadence du chrono : une minute affichée n'a pas besoin d'être rafraîchie plus souvent. */
const TICK_MS = 30_000;

/** Les deux vues du tableau. Le classement n'en est plus une : il vit à l'étape Résultats. */
export type DrawView = 'arbre' | 'liste';

/** Largeur du rail d'ordre des matchs. Assez pour deux noms de paire, pas plus. */
const RAIL_W = 310;

/**
 * **Étape 04 — le jour J : l'ordre des matchs à gauche, la feuille à droite.**
 *
 * C'est la pièce qui manquait au produit. Le serveur savait lancer un match sur un terrain
 * (`startMatch`) depuis juillet, mais aucune surface ne l'offrait : pour lancer, il fallait
 * ouvrir le tableau, trouver le match, ouvrir sa feuille de score et passer par un sous-bouton.
 * Un J/A qui tient six terrains ne travaille pas comme ça — il regarde ce qui est libre et il
 * envoie la paire suivante.
 *
 * ⚠️ **LA FILE EST UN RAIL ÉTROIT, PLUS UN PANNEAU PLEINE LARGEUR** (refonte du 2026-09-21).
 * Les deux files étaient des grilles `auto-fill` de 268 px dans un panneau teinté de 1 850 px :
 * sur un tournoi de quatre paires, deux cartes à gauche et quatre colonnes de vide coloré à
 * droite — c'est la capture qui a déclenché la refonte. Un rail de 310 px a la bonne taille pour
 * deux matchs comme pour douze, et il libère la largeur pour ce qui en a besoin : le tableau.
 *
 * ⚠️ **La file ne montre QUE les matchs réellement jouables** (`playableMatches` : deux équipes
 * réelles connues, pas de vainqueur). Un match dont l'amont n'est pas résolu n'y a pas sa place —
 * l'y mettre ferait appeler des joueurs qui ne savent pas encore contre qui ils jouent.
 */
export function DrawRunPanel({
  matches, rounds, teamCount, view, onStart, onAnnounce, onScore, onShowQr, onOpenTv, onReset, restMinutes,
  palette, onPalette,
}: {
  matches: DrawMatch[];
  rounds: number;
  /** Repos réglementaire entre deux matchs d'une paire (`restMinutes` du format de score). */
  restMinutes: number;
  /** Effectif réel : sans lui, un tableau de 32 tiré pour 24 binômes montre les places 25 à 32, que personne ne peut atteindre. */
  teamCount?: number;
  /** Vue du tableau, choisie par la bascule posée au bout de la ligne des étapes (`DrawBoard`). */
  view: DrawView;
  onStart: (m: DrawMatch) => void;
  /** Dire « à suivre sur ce terrain » sans lancer le match. */
  onAnnounce: (m: DrawMatch) => void;
  onScore: (m: DrawMatch) => void;
  /** Ouvre le QR à montrer aux joueurs — geste du jour J, pas un réglage. */
  onShowQr: () => void;
  /** Ouvre l'écran de salle dans un nouvel onglet (on ne quitte pas le cockpit pour ça). */
  onOpenTv: () => void;
  /** La couleur de l'épreuve — réglable ICI aussi, cf. le commentaire du rail. */
  palette: string | null | undefined;
  onPalette: (k: TournoiPaletteKey) => void;
  /** Ouvre la garde de réinitialisation. Rendu au pied du rail, en texte. */
  onReset?: () => void;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  // ⚠️ 1100 px, pas le défaut : un arbre a autant de colonnes que de tours, et dès 820 px il
  // tronque tous les noms. En dessous, la liste est la vue.
  const isWide = useIsDesktop(1100);
  // `null` au premier rendu : l'heure du serveur et celle du navigateur diffèrent, et un chrono
  // rendu côté serveur ferait diverger l'hydratation.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const live = matches.filter((m) => isLive(m));
  // ⚠️ Rangée par `readyQueue` (repos respecté, tour, paire la moins reposée) : la file se
  // relit quand un terrain se libère, sa tête doit être le match à envoyer. Au premier rendu
  // (`now` nul), horloge à 0 : l'ordre reste stable et aucun repos ne s'affiche.
  const ready = readyQueue(matches, restMinutes, now ?? new Date(0));

  /**
   * Le rail : ce qui se joue, ce qui peut partir, et les deux gestes du jour J qui ne
   * concernent aucun match en particulier.
   */
  const rail = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* ⚠️ Les deux tuiles du jour J passent EN TÊTE du rail (demande d'Emil, 2026-09-23) :
          QR et écran de salle sont les premiers gestes qu'on fait en ouvrant la journée. */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <ToolTile onClick={onShowQr} glyph={<QrGlyph />} title="QR joueurs" hint="À montrer ou afficher" />
        <ToolTile onClick={onOpenTv} glyph={<ScreenGlyph />} title="Écran de salle" hint="Nouvel onglet" external />
      </div>

      <DrawPanel tint={LIVE} title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: LIVE }} />
          Sur le court
          <span style={{ ...figure(th, 14), color: liveInk(th.mode) }}>{live.length}</span>
        </span>
      }>
        {live.length === 0 ? (
          <Empty>Aucun match en cours.</Empty>
        ) : live.map((m, i) => (
          <QueueRow key={m.id} m={m} all={matches} last={i === live.length - 1}
            court={m.courtLabel}
            meta={[now ? formatElapsed(liveMinutes(m.startedAt, now)) : null]}
            tone={liveInk(th.mode)}
            action="Saisir le score" onAction={() => onScore(m)} />
        ))}
      </DrawPanel>

      {/* ⚠️ La teinte « prêt », pas celle du « maintenant » : c'est la file que le J/A consulte
          quand un terrain se libère, et la confondre avec les matchs en cours ferait exactement
          la lecture inverse. Les deux teintes sont donc franchement différentes. */}
      <DrawPanel tint={tints.ready} title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          À lancer
          <span style={{ ...figure(th, 14), color: notionInk(th.mode, tints.ready) }}>{ready.length}</span>
        </span>
      }>
        {ready.length === 0 ? (
          <Empty>
            {live.length > 0
              ? 'Tous les matchs jouables sont sur le court. Les suivants apparaîtront dès qu’un résultat sera saisi.'
              : 'Rien à lancer pour l’instant. Saisissez les résultats en cours pour débloquer la suite.'}
          </Empty>
        ) : ready.map(({ match: m, rest, tooEarly }, i) => (
          // ⚠️ « Lancer sur un terrain », jamais « Lancer » tout court : le dialogue de
          // confirmation qui s'ouvre porte DÉJÀ un bouton « Lancer », et deux boutons homonymes
          // sur le même écran ne se départagent ni à l'œil ni au lecteur d'écran.
          <QueueRow key={m.id} m={m} all={matches} last={i === ready.length - 1}
            meta={[m.label]} court={m.courtLabel}
            rest={now ? rest : undefined} restMinutes={restMinutes} tooEarly={now ? tooEarly : false}
            action="Lancer sur un terrain" onAction={() => onStart(m)}
            secondary="Saisir sans lancer" onSecondary={() => onScore(m)}
            announce={m.courtLabel ? 'Changer de terrain' : 'Annoncer le terrain'} onAnnounce={() => onAnnounce(m)} />
        ))}
      </DrawPanel>

      {onReset && (
        <div style={{ ...sectionRule(th), paddingTop: 14, display: 'flex', flexDirection: 'column' }}>
          {/* ⚠️ Le geste destructeur reste DISCRET : il efface tous
              les scores. Un vrai bouton, mais en contour et à l'encre de danger — jamais un aplat
              au rang de « Lancer ». Sa garde (taper REINITIALISER) vit dans le dialogue. */}
          <button type="button" onClick={onReset} className="pl-sheet-tap"
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                height: 36, borderRadius: RADIUS_TAP, cursor: 'pointer', background: 'transparent',
                border: `1px solid ${th.danger}55`, color: th.danger,
                fontFamily: th.fontUI, fontSize: 13, fontWeight: 600,
              }}>
              <Icon name="repeat" size={15} stroke={1.9} />
              Réinitialiser le tableau
            </button>
        </div>
      )}

      {/* Tout en bas (demande d'Emil) : la couleur se règle rarement le jour J. Elle vit AUSSI dans « Réglages ». */}
      <div style={{ ...sectionRule(th), paddingTop: 12 }}>
        <div style={{ ...meta(th, 12), marginBottom: 8 }}>Couleur du tournoi</div>
        <PalettePicker value={palette} onChange={onPalette} />
      </div>
    </div>
  );

  const board = (
    <div style={{ minWidth: 0 }}>
      {view === 'liste'
          ? <DrawMatchList matches={matches} teamCount={teamCount} now={now ?? new Date(0)} onTapMatch={(m) => onScore(m as DrawMatch)} />
          : <DrawRounds matches={matches} rounds={rounds} teamCount={teamCount} onTapMatch={(m) => onScore(m as DrawMatch)} />}
    </div>
  );

  // ⚠️ Deux colonnes seulement là où le tableau a la place d'exister. Sous 1100 px, le rail
  // passe AU-DESSUS : le jour J, « qui joue maintenant » prime sur « à quoi ressemble l'arbre ».
  if (!isWide) {
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{rail}{board}</div>;
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `${RAIL_W}px minmax(0, 1fr)`, gap: 34, alignItems: 'start' }}>
      {rail}
      {board}
    </div>
  );
}

/** Une ligne de la file : le match, ce qui le distingue, et le geste qui le fait avancer. */
function QueueRow({ m, all, tone, court, meta: bits, action, onAction, secondary, onSecondary, announce, onAnnounce, last, rest, restMinutes, tooEarly }: {
  m: DrawMatch;
  /**
   * Repos de chaque paire en minutes (`null` = pas encore jouée), écrit au bout de SA ligne :
   * c'est la paire qui sort du court qu'on cherche des yeux, pas une moyenne des deux.
   */
  rest?: [number | null, number | null];
  restMinutes?: number;
  /** Repos réglementaire pas atteint : on PRÉVIENT, on ne bloque jamais — le J/A tranche. */
  tooEarly?: boolean;
  all: DrawMatch[];
  tone?: string;
  /**
   * Le terrain, rendu à part et dans SA teinte.
   *
   * ⚠️ Il voyageait dans `meta` et héritait donc de la couleur du chrono. C'est pourtant le
   * repère de celui qui tient six courts à la fois : « T3 » se cherche des yeux, et il n'avait
   * aucune couleur propre pour se laisser trouver.
   */
  court?: string | null;
  /** Chrono, tour… — les vides sont écartés. */
  meta: (string | null)[];
  action: string;
  onAction: () => void;
  secondary?: string;
  onSecondary?: () => void;
  announce?: string;
  onAnnounce?: () => void;
  last: boolean;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const shown = bits.filter((x): x is string => Boolean(x));
  return (
    <div style={{ ...rowRule(th, last), padding: '9px 0 11px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
        <span style={{ ...figure(th, 11), color: th.textFaint }}>M{matchNumber(m, all)}</span>
        {court && (
          // Aplat plein + `inkOn` : la recette maison d'une teinte qu'on veut VOIR. Un lavis
          // d'une teinte désaturée ne se distinguerait pas du fond.
          <span style={{
            ...figure(th, 11, 700), background: tints.court, color: inkOn(tints.court),
            borderRadius: 4, padding: '1px 5px',
          }}>{court}</span>
        )}
        {shown.map((b) => (
          <span key={b} style={{ ...meta(th, 11.5), ...(tone ? { color: tone } : null) }}>{b}</span>
        ))}
      </div>
      {[m.teamA, m.teamB].map((t, i) => {
        const r = rest?.[i] ?? null;
        const short = r !== null && restMinutes !== undefined && r < restMinutes;
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <div style={{
              flex: 1, minWidth: 0,
              fontFamily: th.fontUI, fontSize: 14,
              ...seatInk(th, { known: t != null, decided: false, winner: false }),
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {t ? t.players.join(' / ') : '—'}
            </div>
            {r !== null && (
              <span style={{ ...figure(th, 11.5, short ? 700 : 500), color: short ? th.danger : th.textFaint, whiteSpace: 'nowrap' }}>
                repos {formatRest(r)}
              </span>
            )}
          </div>
        );
      })}
      {/* ⚠️ Écrit en toutes lettres, pas seulement en rouge : la couleur seule ne porte jamais le sens. */}
      {tooEarly && restMinutes !== undefined && (
        <div style={{ ...meta(th, 11.5), color: th.danger, marginTop: 4 }}>
          Repos de {restMinutes} min pas encore atteint
        </div>
      )}
      {/* ⚠️ **Un bouton COMPACT, jamais pleine largeur.** Au démarrage d'un tableau de 16, les
          huit matchs du tour 1 sont prêts EN MÊME TEMPS — c'est le cas normal, pas l'exception.
          En pleine largeur, ça faisait huit pavés bleus identiques empilés sur 1 300 px : le
          mur de blocs répétés que la refonte est censée supprimer. Compact et aligné à droite,
          la file redevient une liste où l'œil suit les NOMS, et le bleu ne pèse plus qu'un
          tiers de la surface. Ne pas le repasser en pleine largeur « pour la cible tactile » :
          36 px de haut sur 150 de large est déjà au-dessus du minimum. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 9 }}>
        {announce && onAnnounce && <TextAction onClick={onAnnounce}>{announce}</TextAction>}
        {secondary && onSecondary && <TextAction onClick={onSecondary}>{secondary}</TextAction>}
        <button type="button" onClick={onAction} className="pl-sheet-tap"
          style={{
            marginLeft: 'auto', height: 34, border: 'none', borderRadius: RADIUS_TAP,
            padding: '0 14px', background: th.accent, color: th.ink, cursor: 'pointer',
            fontFamily: th.fontUI, fontSize: 13, fontWeight: 650, whiteSpace: 'nowrap',
          }}>{action}</button>
      </div>
    </div>
  );
}

/** Une tuile d'outil du jour J : pastille teintée à la signature, titre, et ce qu'elle ouvre. */
function ToolTile({ onClick, glyph, title, hint, external }: {
  onClick: () => void; glyph: React.ReactNode; title: string; hint: string; external?: boolean;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const ink = notionInk(th.mode, tints.signature);
  return (
    <button type="button" onClick={onClick} className="pl-sheet-tap"
      style={{
        position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10,
        padding: '12px 12px 11px', borderRadius: 10, cursor: 'pointer', textAlign: 'left',
        background: notionWash(th.mode, tints.signature, 0.1, th.surface),
        border: 'none', boxShadow: `inset 0 0 0 1px ${tints.signature}33`,
        fontFamily: th.fontUI, minWidth: 0,
      }}>
      <span aria-hidden="true" style={{
        width: 34, height: 34, borderRadius: 9, display: 'grid', placeItems: 'center',
        background: tints.signature, color: inkOn(tints.signature),
      }}>{glyph}</span>
      {external && (
        <span aria-hidden="true" style={{ position: 'absolute', top: 10, right: 10, color: ink, lineHeight: 0 }}>
          <Icon name="arrowR" size={14} stroke={2} style={{ transform: 'rotate(-45deg)' }} />
        </span>
      )}
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 650, color: th.text }}>{title}</span>
        <span style={{ ...meta(th, 11.5) }}>{hint}</span>
      </span>
    </button>
  );
}

function QrGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <path d="M14 14h3v3M21 14v.01M14 21h.01M17.5 21H21v-3.5" strokeLinecap="round" />
    </svg>
  );
}

function ScreenGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M8 20.5h8M12 16.5v4" />
    </svg>
  );
}

/** Un geste secondaire : du texte souligné, jamais un bouton de plus. */
function TextAction({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  const { th } = useTheme();
  return (
    <button type="button" onClick={onClick} className="pl-sheet-step"
      style={{
        border: 'none', background: 'transparent', padding: '2px 0', cursor: 'pointer',
        fontFamily: th.fontUI, fontSize: 13, fontWeight: 550, color: th.textMute,
        textDecoration: 'underline', textUnderlineOffset: 3,
      }}>{children}</button>
  );
}

/**
 * L'état vide d'un bloc de la file. ⚠️ Il DIT ce qui débloquera la suite : « rien à lancer » tout
 * seul se lit comme une panne, et le jour J un J/A qui doute de son écran perd du temps.
 */
function Empty({ children }: { children: React.ReactNode }) {
  const { th } = useTheme();
  return <p style={{ ...meta(th, 13), margin: 0, lineHeight: 1.45 }}>{children}</p>;
}

/** Réexport : la coquille utilise le même titre de section que le rail. */
export { heading };

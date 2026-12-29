'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn } from '@/components/ui/atoms';
import { TournamentTabs } from '@/components/tournament/TournamentTabs';
import { bracketExplanation, seedChoices } from '@/lib/tournament/tournamentDraw';
import type { DrawMatch, DrawMode } from '@/lib/api';
import { DrawPanel } from './DrawShell';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { RADIUS_TAP, figure } from '@/lib/tournament/tournamentTheme';
import type { BracketPreview } from './DrawSettingsStep';
import type { SlotRef } from './useDrawBoard';

/**
 * Étape 03 — LE TIRAGE : on choisit comment on tire, on tire, puis on retouche.
 *
 * ⚠️ **Le choix du mode vit ICI, pas dans les réglages.** Il y était rangé à côté du format de
 * match, à deux écrans du geste qu'il commande : un J/A qui vient tirer au sort ne trouvait
 * nulle part le mot « tirage au sort » sur l'écran nommé « Tirage ». Le format de match, lui,
 * reste aux réglages — il décide des manches, pas de la composition.
 *
 * ⚠️ **L'écran s'ouvre AVANT le premier tirage**, avec son état vide : c'est l'endroit où l'on
 * vient pour tirer, pas la preuve qu'on a tiré.
 *
 * Deux touchers échangent deux équipes. ⚠️ **Jamais un exempt** : un bye occupe une position
 * STRUCTURELLE (il fait face à une tête de série), l'échanger casserait la règle qui veut que
 * les mieux classés soient exemptés. Le serveur le refuse ; l'écran ne le propose même pas.
 */
export function DrawComposeStep({
  matches, composed, drawMode, onMode, seedCount, onSeedCount, preview, onSwap, onCeremony, tableauPublic = false,
  readOnly = false,
}: {
  /** Tableau lancé : on relit le tirage, on ne le retouche plus (ni mode, ni échange). */
  readOnly?: boolean;
  /** Le tableau tiré est déjà sur la page des joueurs (mode « avant le tournoi »). */
  tableauPublic?: boolean;
  matches: DrawMatch[];
  /** Vrai dès qu'un tableau existe (`drawStatus === 'COMPOSING'`). */
  composed: boolean;
  drawMode: DrawMode;
  onMode: (m: DrawMode) => void;
  /** Combien de paires protéger, ou `null` pour le nombre fédéral. */
  seedCount: number | null;
  onSeedCount: (k: number | null) => void;
  preview: BracketPreview | null;
  onSwap: (a: SlotRef, b: SlotRef) => void;
  /** Ouvre la ceremonie de revelation devant la salle. */
  onCeremony: () => void;
}) {
  const { th } = useTheme();
  const [from, setFrom] = useState<SlotRef | null>(null);

  const tap = (matchId: string, slot: 1 | 2) => {
    if (!from) { setFrom({ matchId, slot }); return; }
    if (from.matchId === matchId && from.slot === slot) { setFrom(null); return; }
    const a = from;
    setFrom(null);
    onSwap(a, { matchId, slot });
  };

  const hint = {
    fontFamily: th.fontUI, fontSize: 13, color: th.textMute, lineHeight: 1.5,
  } as const;

  const choices = preview ? seedChoices(preview.size, preview.teamCount) : [];
  // Préférence du J/A (réglage par défaut) plus grande que ce que ce tableau permet : on montre
  // le plus grand choix possible — c'est aussi ce que le moteur protégera (il plafonne).
  const shownSeeds = seedCount == null ? null
    : choices.includes(seedCount) ? seedCount
    : (choices.filter((k) => k <= seedCount).pop() ?? null);
  // Ce que le tirage protégera vraiment — ce que le J/A a demandé, ou le nombre fédéral.
  const effectiveSeeds = drawMode === 'RANDOM' ? 0 : (shownSeeds ?? preview?.seedCount ?? 0);

  return (
    <>
      {readOnly ? (
        <p style={{ ...hint, margin: '0 0 14px' }}>
          Le tableau est lancé : voici le premier tour tel qu’il a été tiré. Il ne se retouche
          plus — pour repartir de zéro, « Réinitialiser le tableau » au Jour J.
        </p>
      ) : (
      <DrawPanel title="Comment tirer">
        <div style={{ marginTop: 10 }}>
          <TournamentTabs
            variant="segment"
            ariaLabel="Comment tirer"
            value={drawMode}
            onChange={onMode}
            options={[
              { value: 'SEEDED' as DrawMode, label: 'Réglementaire' },
              { value: 'RANDOM' as DrawMode, label: 'Tirage au sort intégral' },
            ]}
          />
        </div>
        <p style={{ ...hint, margin: '12px 0 0' }}>
          {drawMode === 'SEEDED'
            ? 'Les têtes de série sont placées à leur rang par le poids de la paire, et tout le reste est tiré au sort — c’est la règle fédérale.'
            : 'Toutes les paires sont tirées au sort, sans tenir compte des classements. Les têtes de série ne sont pas protégées.'}
        </p>
        {/* Le nombre de têtes de série protégées — la décision du J/A, pas un automatisme.
            ⚠️ Masqué en tirage au sort intégral : par définition, personne n'y est protégé,
            et offrir le réglage laisserait croire le contraire. */}
        {drawMode === 'SEEDED' && preview && choices.length > 0 && (
          <>
            <div style={{
              fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
              color: th.textMute, margin: '16px 0 6px',
            }}>Têtes de série protégées</div>
            <TournamentTabs
              variant="segment"
              ariaLabel="Têtes de série protégées"
              value={shownSeeds == null ? 'auto' : String(shownSeeds)}
              onChange={(v) => onSeedCount(v === 'auto' ? null : Number(v))}
              options={[
                { value: 'auto', label: `Règle FFT (${preview.seedCount})` },
                ...choices.map((k) => ({ value: String(k), label: String(k) })),
              ]}
            />
            {/* ⚠️ On DIT la conséquence au lieu de corriger en douce : sous le nombre
                d'exempts, la règle fédérale ne tient plus et les exemptions se tirent
                au sort au lieu de revenir aux mieux classées. */}
            {effectiveSeeds < preview.byes && (
              <p style={{ ...hint, margin: '10px 0 0', color: th.text, fontWeight: 600 }}>
                Avec {effectiveSeeds === 0 ? 'aucune' : effectiveSeeds} tête{effectiveSeeds > 1 ? 's' : ''} de série
                protégée{effectiveSeeds > 1 ? 's' : ''} et {preview.byes} exempt{preview.byes > 1 ? 's' : ''},
                les exemptions seront tirées au sort — elles ne reviendront pas forcément aux mieux classées.
              </p>
            )}
          </>
        )}

        {/* ⚠️ `bracketExplanation` annonce que « les têtes de série 1 à N sont exemptées » —
            vrai SEULEMENT si on en protège au moins autant qu'il y a d'exempts. En dessous,
            elle contredirait l'avertissement juste au-dessus : on la remplace par ce qui va
            réellement se passer. Deux phrases qui se contredisent à 30 px d'écart, c'est pire
            que pas de phrase du tout. */}
        {preview && (
          <p style={{ ...hint, margin: '12px 0 0' }}>
            {effectiveSeeds >= preview.byes
              ? bracketExplanation(preview.teamCount, preview.size, preview.byes, preview.seedCount)
              : `${preview.teamCount} binômes → tableau de ${preview.size} : ${preview.byes} paires seront exemptées du premier tour et entreront directement au tour suivant.`}
          </p>
        )}
        <p style={{ ...hint, margin: '10px 0 0', fontWeight: 600, color: th.text }}>
          {/* ⚠️ Cette phrase NOMME le bouton : si le bouton est renommé, elle doit suivre,
              sinon elle envoie le J/A chercher quelque chose qui n'existe pas. */}
          {composed
            ? 'Refaire le tirage remplace le tableau actuel, échanges compris.'
            : 'Choisissez le mode, puis « Faire le tirage » en bas de l’écran.'}
        </p>
      </DrawPanel>
      )}

      {composed || readOnly ? (
        <DrawPanel title="Tour 1">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '6px 0 10px' }}>
            <p style={{ ...hint, margin: 0, flex: 1, minWidth: 200 }}>
              {readOnly ? '' : from ? 'Touchez la place à échanger avec la sélection.' : 'Touchez deux équipes pour les échanger.'}
            </p>
            {/* La cérémonie RÉVÈLE ce tirage-ci ; elle n'en refait pas un. D'où sa place
                juste au-dessus du tableau qu'elle va dévoiler. */}
            <Btn variant="surface" onClick={onCeremony} style={{ height: 38, fontSize: 13.5 }}>
              Tirage au sort public
            </Btn>
          </div>
          {/* Le trou de la révélation : en mode « avant le tournoi », ce tableau est déjà sur la
              page des joueurs. Le dire ici, au moment où l'on s'apprête à le « dévoiler ». */}
          {tableauPublic && !readOnly && (
            <p style={{ ...hint, margin: '0 0 10px' }}>
              Ce tableau est déjà visible par les joueurs, marqué « provisoire ». Pour le révéler
              devant la salle, réglez le tableau sur « Au lancement » dans Réglages.
            </p>
          )}
          {/* ⚠️ Des LIGNES sur la feuille, plus une grille de cartes bordées : huit encadrés
              pour huit matchs, c'était le même empilement que la file du jour J et le plateau
              avaient déjà perdu. Et chaque carte réécrivait « Tour 1 » — le titre du panneau,
              à 40 px au-dessus, le dit une fois pour toutes. */}
          {/* ⚠️ **Le filet est EN HAUT de chaque cellule, et c'est le conteneur qui ferme le bas.**
              Posé en bas de chaque cellule comme ailleurs, il faut savoir quelles cellules sont
              sur la DERNIÈRE rangée — or le nombre de colonnes dépend de la largeur (`auto-fill`),
              donc l'index ne le dit pas : à trois colonnes pour huit matchs, un filet pendait
              sous le dernier de la colonne du milieu, sans rien dessous. En haut, chaque rangée
              est bornée de la même façon quel que soit le nombre de colonnes. */}
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))',
            columnGap: 26, borderBottom: `1px solid ${th.line}`,
          }}>
            {matches.filter((m) => m.round === 1).map((m) => (
              <div key={m.id} style={{ padding: '7px 0 8px', borderTop: `1px solid ${th.line}` }}>
                <div style={{ ...figure(th, 10.5), color: th.textFaint, marginBottom: 3 }}>M{m.position}</div>
                {([1, 2] as const).map((slot) => {
                  const t = slot === 1 ? m.teamA : m.teamB;
                  const bye = slot === 1 ? m.teamABye : m.teamBBye;
                  const selected = from?.matchId === m.id && from?.slot === slot;
                  if (readOnly && t && !bye) {
                    return (
                      <div key={slot} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 4px' }}>
                        {t.seed != null && <SeedBadge seed={t.seed} strong={t.seed <= effectiveSeeds} size={10.5} />}
                        <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 500, color: th.text }}>
                          {t.players.join(' / ')}
                        </span>
                      </div>
                    );
                  }
                  if (bye || !t) {
                    return (
                      <div key={slot} style={{
                        fontFamily: th.fontUI, fontSize: 13.5, fontStyle: 'italic',
                        color: th.textFaint, padding: '4px 0',
                      }}>exempt</div>
                    );
                  }
                  return (
                    <button key={slot} type="button" onClick={() => tap(m.id, slot)}
                      aria-label={`Échanger ${t.players[0]} / ${t.players[1]}`} aria-pressed={selected}
                      className="pl-sheet-tap"
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
                        border: 'none', borderRadius: RADIUS_TAP, padding: '4px 4px', cursor: 'pointer',
                        // ⚠️ La sélection passe par l'accent du CLUB : c'est la réponse à un
                        // GESTE du juge-arbitre, pas un état du match. Même règle que le focus.
                        background: selected ? `${th.accent}22` : 'transparent',
                        boxShadow: selected ? `inset 0 0 0 2px ${th.accent}` : 'none',
                        WebkitTapHighlightColor: 'transparent',
                      }}>
                      {t.seed != null && <SeedBadge seed={t.seed} strong={t.seed <= effectiveSeeds} size={10.5} />}
                      <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 500, color: th.text }}>
                        {t.players.join(' / ')}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </DrawPanel>
      ) : (
        <DrawPanel title="Tour 1">
          {/* ⚠️ On dit ce qui va se passer, pas « aucune donnée ». L'écran est ouvert AVANT le
              tirage : c'est un point de départ, pas un vide.
              ⚠️ Et on ne REDIT pas la taille du tableau : le panneau du dessus la porte déjà,
              à 150 px d'ici. Une notion, un chiffre à l'écran. */}
          <p style={{ ...hint, margin: '8px 0 0' }}>
            {preview
              ? 'Le tableau n’est pas encore tiré. Il apparaîtra ici, place par place.'
              : 'Il faut entre 4 et 50 binômes confirmés pour tirer un tableau.'}
          </p>
        </DrawPanel>
      )}
    </>
  );
}

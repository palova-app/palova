'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { DrawMatch } from '@/lib/api';
import { isLive, playedRatio, previewBracket, progressLabel } from '@/lib/tournament/tournamentDraw';
import { SCORE_FORMATS, DEFAULT_SCORE_FORMAT, formatLabel } from '@/lib/tournament/scoreFormat';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Btn } from '@/components/ui/atoms';
import { DrawScoreSheet } from './DrawScoreSheet';
import { DrawStartSheet } from './DrawStartSheet';
import { DrawAlert, DrawShell, type DrawStep, type StepDef } from './draw/DrawShell';
import { DrawSettingsStep } from './draw/DrawSettingsStep';
import { TournoiPaper } from '@/components/tournament/TournoiPaper';
import { TournoiPaletteProvider } from './TournoiPaletteProvider';
import { DrawTeamsStep } from './draw/DrawTeamsStep';
import { DrawConvocationsStep } from './draw/DrawConvocationsStep';
import { DrawComposeStep } from './draw/DrawComposeStep';
import { DrawRunPanel, type DrawView } from './draw/DrawRunPanel';
import { TournamentTabs } from './TournamentTabs';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { DrawResultsPanel } from './draw/DrawResultsPanel';
import { DrawQrSheet } from './draw/DrawQrSheet';
import { DrawImportSheet } from './draw/DrawImportSheet';
import { DrawCeremony } from './draw/DrawCeremony';
import { useDrawBoard, type DrawBoardMode } from './draw/useDrawBoard';

const GENDER_LABEL: Record<string, string> = { MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte' };

/**
 * Étapes accessibles selon l'avancement — le reste du fil est lisible mais pas cliquable.
 * ⚠️ Tableau lancé, les trois premières RESTENT ouvertes (2026-09-23, demande d'Emil) : le J/A
 * veut relire ses binômes et son tirage en plein tournoi. Elles s'ouvrent en LECTURE SEULE pour
 * ce que le lancement fige (format, poids, échanges) — le serveur le refuserait de toute façon.
 */
const COMPOSING_STEPS: DrawStep[] = ['reglages', 'binomes', 'tirage', 'convocations'];
const RUNNING_STEPS: DrawStep[] = ['reglages', 'binomes', 'tirage', 'convocations', 'jourj', 'resultats'];

/**
 * Le cockpit du juge-arbitre — un seul composant pour les DEUX portes : l'espace J/A
 * (`mode="referee"`, scopé slug) et le back-office staff (`mode="staff"`, scopé clubId).
 *
 * Il n'orchestre plus que le parcours : l'état et le réseau vivent dans `useDrawBoard`,
 * chaque étape dans son propre fichier sous `draw/`. Il portait avant tout ça d'un bloc —
 * vingt états, douze appels et trois cents lignes de JSX dans la même fonction.
 *
 * ⚠️ Le ✕ de sortie appartient à la PAGE, pas au composant : les deux routes hôtes sont en
 * chrome minimal et savent seules vers où revenir.
 */
export function DrawBoard({ mode, slug, clubId, tournamentId, token }: {
  mode: DrawBoardMode;
  slug?: string; // requis en mode 'referee'
  clubId?: string; // requis en mode 'staff'
  tournamentId: string;
  token: string;
}) {
  const { th } = useTheme();
  const d = useDrawBoard({ mode, slug, clubId, tournamentId, token });
  const { view } = d;

  const [step, setStep] = useState<DrawStep | null>(null);
  const [scoreFor, setScoreFor] = useState<DrawMatch | null>(null);
  const [startFor, setStartFor] = useState<DrawMatch | null>(null);
  const [announceFor, setAnnounceFor] = useState<DrawMatch | null>(null);
  const [confirm, setConfirm] = useState<'recompose' | 'start' | 'discard' | null>(null);
  const [resetText, setResetText] = useState<string | null>(null); // null = dialogue fermé
  const [qrOpen, setQrOpen] = useState(false);
  const [ceremony, setCeremony] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // Vue du tableau au Jour J. null = personne n'a choisi, la largeur décide ; un choix explicite
  // l'emporte ensuite. ⚠️ 1100 px, pas le défaut : un arbre a autant de colonnes que de tours,
  // et dès 820 px il tronque tous les noms. En dessous, la liste est la vue.
  const [boardView, setBoardView] = useState<DrawView | null>(null);
  const isWide = useIsDesktop(1100);
  const shownView: DrawView = boardView ?? (isWide ? 'arbre' : 'liste');

  if (!view) {
    return (
      <div style={{ minHeight: '100vh', background: th.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>{d.error ?? 'Chargement…'}</span>
      </div>
    );
  }

  const composing = view.drawStatus === 'NONE' || view.drawStatus === 'COMPOSING';
  const composed = view.drawStatus === 'COMPOSING';
  const preview = view.config ?? (previewBracket(view.registrations.length)
    ? { ...previewBracket(view.registrations.length)!, teamCount: view.registrations.length }
    : null);
  const fmt = SCORE_FORMATS[view.tournament.scoreFormat] ?? SCORE_FORMATS[DEFAULT_SCORE_FORMAT];
  const liveCount = view.matches.filter((m) => isLive(m)).length;

  // L'étape courante se corrige toute seule quand le tableau change de phase : après le
  // lancement, « Tirage » n'existe plus et l'écran bascule sur le jour J sans qu'on le demande.
  const allowed = composing ? COMPOSING_STEPS : RUNNING_STEPS;
  const fallback: DrawStep = composing
    ? (composed ? 'tirage' : 'reglages')
    : (view.drawStatus === 'COMPLETED' ? 'resultats' : 'jourj');
  const active = step && allowed.includes(step) ? step : fallback;

  /**
   * Composer, c'est produire un tirage — donc on l'affiche. Sans ce saut, le J/A qui compose
   * depuis l'étape « Binômes » reste sur sa liste et rien ne lui dit que le tableau existe.
   * ⚠️ Seulement au SUCCÈS : sur un refus (effectif hors bornes, tournoi annulé), sauter
   * montrerait un tirage vide à la place du message qui explique le refus.
   */
  const doCompose = async () => { if (await d.compose()) setStep('tirage'); };

  const steps: StepDef[] = [
    { key: 'reglages', label: 'Réglages', done: !composing },
    { key: 'binomes', label: 'Binômes', done: !composing },
    // ⚠️ Atteignable DÈS LE DÉPART. Elle ne s'ouvrait qu'une fois le tableau composé : l'étape
    // qui s'appelle « Tirage » ne s'ouvrait donc qu'APRÈS le tirage, et le geste qui le lance
    // vivait dans la barre du bas d'un autre écran. Un J/A qui cherche où tirer au sort ne
    // pouvait pas le trouver à l'endroit qui porte le mot.
    { key: 'tirage', label: 'Tirage', done: !composing },
    { key: 'convocations', label: 'Convocations', done: !composing },
    { key: 'jourj', label: 'Jour J', locked: composing },
    { key: 'resultats', label: 'Résultats', locked: composing },
  ];

  return (
    <TournoiPaletteProvider palette={view.tournament.palette}>
    {/* ⚠️ Le MÊME papier que la page joueur (2026-09-23) : le cockpit était posé sur le blanc
        du thème, et le J/A ne voyait pas son épreuve comme les joueurs la voient. */}
    <TournoiPaper>
    <DrawShell
      // ⚠️ Plus « Tableaux · » en tête : on est sur l'écran des tableaux, le dire est du bruit.
      kickerText={`${view.tournament.category} · ${GENDER_LABEL[view.tournament.gender] ?? view.tournament.gender}`}
      title={view.tournament.name}
      /**
       * ⚠️ **Trois faits, pas cinq.** L'en-tête portait aussi le statut du tableau (que le fil
       * des étapes montre déjà) et le nombre de matchs en cours (que la coquille rend elle-même,
       * en couleur, à côté du titre). Ce qui reste est ce qu'aucune étape ne porte : la taille du
       * tableau, le format de match, et le compte exact des matchs joués — la jauge de l'en-tête
       * en donne la forme, ce chiffre en donne la valeur.
       */
      facts={[
        ...(preview ? [`tableau de ${preview.size}`, `${preview.teamCount} binômes`] : []),
        formatLabel(fmt.key),
        ...(composing ? [] : [progressLabel(view.matches)]),
      ]}
      steps={steps}
      active={active}
      onStep={setStep}
      error={d.error}
      progress={composing ? null : playedRatio(view.matches)}
      liveCount={liveCount}
      stepsAside={!composing && active === 'jourj' ? (
        <TournamentTabs variant="segment" ariaLabel="Vue du tableau" value={shownView} onChange={(v) => setBoardView(v)}
          options={[{ value: 'arbre' as DrawView, label: 'Arbre' }, { value: 'liste' as DrawView, label: 'Liste' }]} />
      ) : undefined}
    >
      {composing && view.compositionStale && (
        <DrawAlert>Les inscriptions ont changé depuis la composition — recomposez le tableau.</DrawAlert>
      )}

      {active === 'reglages' && (
        <DrawSettingsStep scoreFormat={view.tournament.scoreFormat} onFormat={d.setFormat}
          palette={view.tournament.palette} onPalette={d.setPalette}
          pairsVisibility={view.tournament.pairsVisibility} drawVisibility={view.tournament.drawVisibility}
          showRankPoints={view.tournament.showRankPoints} announceOnly={view.tournament.groupChatAnnounceOnly}
          onVisibility={d.setVisibility} drawn={view.drawStatus !== 'NONE'} formatLocked={!composing} />
      )}

      {active === 'binomes' && (
        <DrawTeamsStep registrations={view.registrations} preview={preview} onSave={d.saveWeights} onSaveAll={d.saveAllWeights}
          onImport={composing ? () => setImportOpen(true) : undefined} readOnly={!composing} />
      )}

      {active === 'tirage' && (
        <DrawComposeStep
          matches={view.matches}
          composed={composed}
          drawMode={d.drawMode}
          onMode={d.setDrawMode}
          seedCount={d.seedCount}
          onSeedCount={d.setSeedCount}
          preview={preview}
          onSwap={d.swap}
          onCeremony={() => setCeremony(true)}
          tableauPublic={view.tournament.drawVisibility === 'OPEN'}
          readOnly={!composing}
        />
      )}

      {active === 'convocations' && (
        <DrawConvocationsStep view={d.convocations} busy={d.convBusy} sent={d.convSent}
          onLoad={d.loadConvocations} onPlan={d.planConvocations}
          onSetTime={d.setConvocation} onAsk={d.setAskParticipation} onSend={d.sendConvocations} />
      )}

      {active === 'jourj' && (
        <DrawRunPanel
          matches={view.matches}
          rounds={view.rounds}
          restMinutes={fmt.restMinutes}
          teamCount={view.config?.teamCount}
          palette={view.tournament.palette}
          onPalette={d.setPalette}
          view={shownView}
          onStart={setStartFor}
          onAnnounce={setAnnounceFor}
          onScore={setScoreFor}
          onShowQr={() => setQrOpen(true)}
          // Nouvel onglet : le J/A garde son cockpit ouvert, il caste l'autre sur la télé.
          // `noopener` : la page ouverte ne doit pas pouvoir reprendre la main sur celle-ci.
          onOpenTv={() => window.open(`/tournois/${tournamentId}/ecran`, '_blank', 'noopener')}
          onReset={() => setResetText('')}
        />
      )}

      {active === 'resultats' && (
        <DrawResultsPanel
          matches={view.matches}
          ranking={view.ranking}
          registrations={view.registrations}
          seedCount={view.config?.seedCount ?? 0}
          drawStatus={view.drawStatus}
          onExport={d.exportRanking}
        />
      )}

      {/* Barre d'action collante — le geste qui fait avancer l'étape courante. */}
      {composing && active !== 'convocations' && (
        <div style={{
          position: 'sticky', bottom: 0, zIndex: 20,
          display: 'flex', gap: 10, flexWrap: 'wrap',
          background: th.bg, borderTop: `1px solid ${th.line}`,
          margin: '0 -16px', padding: '12px 16px calc(12px + env(safe-area-inset-bottom))',
        }}>
          {/* ⚠️ « Tirage » et non « Composer » : c'est le mot du métier, celui de l'étape qui
              porte le geste, et celui que cherche un J/A. « Composer le tableau » décrivait
              exactement la même chose sans jamais nommer le tirage au sort. */}
          <Btn variant="primary" onClick={() => (composed ? setConfirm('recompose') : void doCompose())}
            style={{ height: 46, fontSize: 14.5 }}>
            {composed ? 'Refaire le tirage' : 'Faire le tirage'}
          </Btn>
          {composed && (
            <>
              <Btn variant="dark" onClick={() => setConfirm('start')} style={{ height: 46, fontSize: 14.5 }}>
                Lancer le tournoi
              </Btn>
              <Btn variant="surface" onClick={() => setConfirm('discard')} style={{ height: 46, fontSize: 14.5 }}>
                Abandonner
              </Btn>
            </>
          )}
        </div>
      )}

      {/* ⚠️ « Réinitialiser le tableau » vivait ICI, en pavé, tout en bas de la page — donc
          après 1 900 px de tableau sur un tournoi de 16, et dans un langage visuel que plus
          rien d'autre ne parlait. Il est passé au pied du rail du jour J, en texte, avec les
          deux autres gestes de bureau (`onReset`). Sa garde — taper REINITIALISER — n'a pas
          bougé, elle vit dans le dialogue ci-dessous. */}

      {qrOpen && (
        <DrawQrSheet tournamentId={tournamentId} tournamentName={view.tournament.name}
          onClose={() => setQrOpen(false)} />
      )}

      {importOpen && (
        <DrawImportSheet onImport={d.importRegistrations} onClose={() => setImportOpen(false)} />
      )}

      {/* ⚠️ `seedCount` vient de la COMPOSITION enregistrée (`view.config`), jamais du choix en
          cours dans l'écran : la cérémonie dévoile le tirage qui EXISTE, pas celui qu'on
          referait. Un J/A qui change le réglage sans retirer ne doit pas voir la salle
          découvrir des têtes de série qui ne sont pas dans le tableau. */}
      {ceremony && view.config && (
        <DrawCeremony
          matches={view.matches}
          seedCount={view.config.seedCount}
          tournamentName={view.tournament.name}
          onClose={() => setCeremony(false)}
        />
      )}

      {scoreFor && (
        <DrawScoreSheet match={scoreFor} scoreFormat={view.tournament.scoreFormat}
          onSubmit={(body) => void d.submitScore(scoreFor.id, body).then((ok) => { if (ok) setScoreFor(null); })}
          onClear={() => void d.clearScore(scoreFor.id).then((ok) => { if (ok) setScoreFor(null); })}
          onClose={() => setScoreFor(null)}
          onStart={scoreFor.startedAt === null ? () => { setScoreFor(null); setStartFor(scoreFor); } : undefined}
          onUnstart={scoreFor.startedAt !== null ? () => { d.unstartMatch(scoreFor); setScoreFor(null); } : undefined} />
      )}

      {confirm === 'recompose' && (
        <ConfirmDialog title="Refaire le tirage ?"
          message="Le tableau actuel, échanges compris, sera remplacé par un nouveau tirage."
          confirmLabel="Refaire le tirage"
          onConfirm={() => { setConfirm(null); void doCompose(); }}
          onCancel={() => setConfirm(null)} />
      )}
      {confirm === 'start' && (
        <ConfirmDialog title="Lancer le tournoi ?"
          message="La composition sera figée : plus d'inscription ni de retrait, les exemptions entrent automatiquement au tour suivant. Les remplacements de joueurs restent possibles à la table de marque."
          confirmLabel="Lancer"
          onConfirm={() => { setConfirm(null); d.start(); }}
          onCancel={() => setConfirm(null)} />
      )}
      {confirm === 'discard' && (
        <ConfirmDialog title="Abandonner la composition ?"
          message="Le tableau composé sera supprimé (les inscriptions restent intactes)."
          confirmLabel="Abandonner"
          onConfirm={() => { setConfirm(null); d.discard(); }}
          onCancel={() => setConfirm(null)} />
      )}
      {resetText !== null && (
        <ConfirmDialog title="Réinitialiser le tableau ?"
          message="TOUS les scores saisis seront effacés et le tableau repassera en composition. Tapez REINITIALISER pour confirmer."
          detail={
            <input value={resetText} onChange={(e) => setResetText(e.target.value)}
              aria-label="Tapez REINITIALISER pour confirmer" placeholder="REINITIALISER"
              style={{ width: '100%', height: 42, borderRadius: 10, border: 'none', background: 'transparent', fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, color: th.text, outline: 'none' }} />
          }
          confirmLabel="Réinitialiser" confirmDisabled={resetText !== 'REINITIALISER'}
          onConfirm={() => { setResetText(null); d.reset(); }}
          onCancel={() => setResetText(null)} />
      )}
      {d.cascade && (
        <ConfirmDialog title="Des matchs suivants sont déjà scorés"
          message="Corriger ce résultat efface aussi les scores des matchs suivants qui en dépendent. Ils devront être re-saisis."
          confirmLabel="Effacer et corriger"
          onConfirm={() => { setScoreFor(null); void d.confirmCascade(); }}
          onCancel={() => d.setCascade(null)} />
      )}
      {(startFor ?? announceFor) && (
        <DrawStartSheet match={(startFor ?? announceFor)!} announce={!startFor} scoreFormat={view.tournament.scoreFormat}
          courts={[...new Set(view.matches.map((m) => m.courtLabel).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))}
          busyCourts={new Set(view.matches.filter((m) => isLive(m) && m.courtLabel).map((m) => m.courtLabel as string))}
          onConfirm={(court) => {
            setStartFor(null); setAnnounceFor(null);
            if (startFor) d.startMatch(startFor, court);
            else if (announceFor) d.announceCourt(announceFor, court);
          }}
          onClose={() => { setStartFor(null); setAnnounceFor(null); }} />
      )}
    </DrawShell>
    </TournoiPaper>
    </TournoiPaletteProvider>
  );
}

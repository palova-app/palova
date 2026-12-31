'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api, DrawMatch, DrawMode, DrawWeightInput, TournamentDraw, type DrawVisibilityPatch,
  type ConvocationPlanBody, type ConvocationsView,
  type RegistrationImportPayload, type RegistrationImportResult,
} from '@/lib/api';
import { drawErrorLabel } from '@/lib/tournament/tournamentDraw';
import type { ScoreFormatKey } from '@/lib/tournament/scoreFormat';
import type { TournoiPaletteKey } from '@/lib/tournament/tournamentPalette';
import type { Visibility } from '@/lib/tournament/detailsVisibility';
import type { ScoreBody } from '../DrawScoreSheet';

export type DrawBoardMode = 'referee' | 'staff';

type VisibilityPatch = DrawVisibilityPatch;

/**
 * Sélectionne le bon jeu de méthodes `api.*` selon le mode — deux portes, un seul cœur.
 * L'espace J/A est scopé par `slug`, le back-office staff par `clubId` ; tout le reste est
 * identique, et c'est exactement pourquoi les deux écrans doivent rester le même composant.
 */
function bindApi(mode: DrawBoardMode, idOrSlug: string, token: string) {
  return mode === 'referee' ? {
    get: (t: string) => api.refereeGetDraw(idOrSlug, t, token),
    weights: (t: string, w: DrawWeightInput[]) => api.refereeUpdateDrawWeights(idOrSlug, t, w, token),
    setFormat: (t: string, f: ScoreFormatKey) => api.refereeSetDrawScoreFormat(idOrSlug, t, f, token),
    setPalette: (t: string, p: TournoiPaletteKey) => api.refereeSetDrawPalette(idOrSlug, t, p, token),
    setVisibility: (t: string, v: VisibilityPatch) => api.refereeSetDrawVisibility(idOrSlug, t, v, token),
    compose: (t: string, m: DrawMode, k: number | null) => api.refereeComposeDraw(idOrSlug, t, m, token, k),
    swap: (t: string, a: SlotRef, b: SlotRef) => api.refereeSwapDrawSlots(idOrSlug, t, a, b, token),
    start: (t: string) => api.refereeStartDraw(idOrSlug, t, token),
    discard: (t: string) => api.refereeDiscardDraw(idOrSlug, t, token),
    reset: (t: string) => api.refereeResetDraw(idOrSlug, t, token),
    score: (t: string, m: string, body: ScoreBody) => api.refereeEnterScore(idOrSlug, t, m, body, token),
    clear: (t: string, m: string, cascade: boolean) => api.refereeClearScore(idOrSlug, t, m, cascade, token),
    announceCourt: (t: string, m: string, court: string | null) => api.refereeAnnounceDrawCourt(idOrSlug, t, m, court, token),
    startMatch: (t: string, m: string, court: string | null) => api.refereeStartDrawMatch(idOrSlug, t, m, court, token),
    unstartMatch: (t: string, m: string) => api.refereeUnstartDrawMatch(idOrSlug, t, m, token),
    exportRanking: (t: string) => api.refereeExportDrawRanking(idOrSlug, t, token),
    importRegs: (t: string, rows: RegistrationImportPayload[]) => api.refereeImportRegistrations(idOrSlug, t, rows, token),
    convGet: (t: string) => api.refereeGetConvocations(idOrSlug, t, token),
    convPlan: (t: string, b: ConvocationPlanBody) => api.refereePlanConvocations(idOrSlug, t, b, token),
    convSet: (t: string, r: string, at: string) => api.refereeSetConvocation(idOrSlug, t, r, at, token),
    convAsk: (t: string, ask: boolean) => api.refereeSetAskParticipation(idOrSlug, t, ask, token),
    convSend: (t: string) => api.refereeSendConvocations(idOrSlug, t, token),
  } : {
    get: (t: string) => api.adminGetDraw(idOrSlug, t, token),
    weights: (t: string, w: DrawWeightInput[]) => api.adminUpdateDrawWeights(idOrSlug, t, w, token),
    setFormat: (t: string, f: ScoreFormatKey) => api.adminSetDrawScoreFormat(idOrSlug, t, f, token),
    setPalette: (t: string, p: TournoiPaletteKey) => api.adminSetDrawPalette(idOrSlug, t, p, token),
    setVisibility: (t: string, v: VisibilityPatch) => api.adminSetDrawVisibility(idOrSlug, t, v, token),
    compose: (t: string, m: DrawMode, k: number | null) => api.adminComposeDraw(idOrSlug, t, m, token, k),
    swap: (t: string, a: SlotRef, b: SlotRef) => api.adminSwapDrawSlots(idOrSlug, t, a, b, token),
    start: (t: string) => api.adminStartDraw(idOrSlug, t, token),
    discard: (t: string) => api.adminDiscardDraw(idOrSlug, t, token),
    reset: (t: string) => api.adminResetDraw(idOrSlug, t, token),
    score: (t: string, m: string, body: ScoreBody) => api.adminEnterScore(idOrSlug, t, m, body, token),
    clear: (t: string, m: string, cascade: boolean) => api.adminClearScore(idOrSlug, t, m, cascade, token),
    announceCourt: (t: string, m: string, court: string | null) => api.adminAnnounceDrawCourt(idOrSlug, t, m, court, token),
    startMatch: (t: string, m: string, court: string | null) => api.adminStartDrawMatch(idOrSlug, t, m, court, token),
    unstartMatch: (t: string, m: string) => api.adminUnstartDrawMatch(idOrSlug, t, m, token),
    exportRanking: (t: string) => api.adminExportDrawRanking(idOrSlug, t, token),
    importRegs: (t: string, rows: RegistrationImportPayload[]) => api.adminImportRegistrations(idOrSlug, t, rows, token),
    convGet: (t: string) => api.adminGetConvocations(idOrSlug, t, token),
    convPlan: (t: string, b: ConvocationPlanBody) => api.adminPlanConvocations(idOrSlug, t, b, token),
    convSet: (t: string, r: string, at: string) => api.adminSetConvocation(idOrSlug, t, r, at, token),
    convAsk: (t: string, ask: boolean) => api.adminSetAskParticipation(idOrSlug, t, ask, token),
    convSend: (t: string) => api.adminSendConvocations(idOrSlug, t, token),
  };
}

export interface SlotRef { matchId: string; slot: 1 | 2 }

/** Correction bloquée par un résultat humain en aval — `body: null` = simple effacement. */
export interface CascadeAsk { matchId: string; body: ScoreBody | null }

/**
 * Tout l'état du cockpit et **le seul endroit qui parle à l'API**.
 *
 * Il vivait dans `DrawBoard.tsx`, mêlé à 300 lignes de JSX : vingt `useState` et douze appels
 * réseau dans la même fonction que le rendu. Les écrans qui le consomment ne connaissent plus
 * que des fonctions nommées — aucun d'eux n'importe `api`.
 *
 * Patron MarkTable : **write-then-refetch, sans optimisme**. Un geste écrit, puis relit ; on ne
 * devine jamais l'état d'après localement, parce que le moteur repropage tout le tableau à
 * chaque score et qu'une prédiction fausse se verrait sur l'arbre entier.
 */
export function useDrawBoard({ mode, slug, clubId, tournamentId, token }: {
  mode: DrawBoardMode;
  slug?: string;
  clubId?: string;
  tournamentId: string;
  token: string;
}) {
  const idOrSlug = (mode === 'referee' ? slug : clubId)!;
  const bound = useMemo(() => bindApi(mode, idOrSlug, token), [mode, idOrSlug, token]);

  const [view, setView] = useState<TournamentDraw | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawMode, setDrawMode] = useState<DrawMode>('SEEDED');
  // `null` = pas de consigne, le serveur applique le nombre fédéral de têtes de série.
  const [seedCount, setSeedCount] = useState<number | null>(null);
  const [cascade, setCascade] = useState<CascadeAsk | null>(null);
  // Terrain mémorisé d'un lancement à l'autre : le J/A enchaîne souvent sur le même court.

  const reload = useCallback(async () => {
    try { setError(null); setView(await bound.get(tournamentId)); }
    catch (e) { setError(drawErrorLabel(e)); }
  }, [bound, tournamentId]);

  useEffect(() => { void reload(); }, [reload]);

  // Les préférences de tirage du J/A désigné PRÉ-SÉLECTIONNENT le choix, une seule fois, au
  // premier chargement : jamais par-dessus ce que l'utilisateur vient de toucher.
  const defaultsApplied = useRef(false);
  useEffect(() => {
    const dd = view?.tournament.drawDefaults;
    if (!view || defaultsApplied.current) return;
    defaultsApplied.current = true;
    if (!dd) return;
    if (dd.drawMode) setDrawMode(dd.drawMode);
    if (dd.seedCount !== undefined) setSeedCount(dd.seedCount);
  }, [view]);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    try { setError(null); await fn(); await reload(); }
    catch (e) { setError(drawErrorLabel(e)); }
  }, [reload]);

  /**
   * La réponse du compose EST l'état frais : pas de relecture derrière, elle écraserait l'aperçu.
   * Rend `true` au succès — l'appelant s'en sert pour avancer d'étape, et surtout pour NE PAS
   * avancer sur un échec (on afficherait un tirage vide au lieu du message d'erreur).
   */
  const compose = useCallback(async (): Promise<boolean> => {
    try { setError(null); setView(await bound.compose(tournamentId, drawMode, seedCount)); return true; }
    catch (e) { setError(drawErrorLabel(e)); return false; }
  }, [bound, tournamentId, drawMode, seedCount]);

  const saveAllWeights = useCallback((rows: DrawWeightInput[]) => {
    void run(() => bound.weights(tournamentId, rows));
  }, [run, bound, tournamentId]);
  const saveWeights = useCallback((row: DrawWeightInput) => saveAllWeights([row]), [saveAllWeights]);

  const submitScore = useCallback(async (matchId: string, body: ScoreBody) => {
    try { setError(null); await bound.score(tournamentId, matchId, body); await reload(); return true; }
    catch (e) {
      // Le moteur refuse une correction qui invaliderait des scores déjà saisis en aval :
      // ce n'est pas une erreur, c'est une question à poser.
      if ((e as Error).message === 'DOWNSTREAM_SCORED') { setCascade({ matchId, body }); return false; }
      setError(drawErrorLabel(e));
      return false;
    }
  }, [bound, tournamentId, reload]);

  const clearScore = useCallback(async (matchId: string) => {
    try { setError(null); await bound.clear(tournamentId, matchId, false); await reload(); return true; }
    catch (e) {
      if ((e as Error).message === 'DOWNSTREAM_SCORED') { setCascade({ matchId, body: null }); return false; }
      setError(drawErrorLabel(e));
      return false;
    }
  }, [bound, tournamentId, reload]);

  const confirmCascade = useCallback(async () => {
    if (!cascade) return;
    const { matchId, body } = cascade;
    setCascade(null);
    try {
      setError(null);
      await bound.clear(tournamentId, matchId, true);
      if (body) await bound.score(tournamentId, matchId, body);
      await reload();
    } catch (e) { setError(drawErrorLabel(e)); }
  }, [cascade, bound, tournamentId, reload]);

  /**
   * Télécharge le classement final. Le nom du fichier est reconstruit ici plutôt que lu dans
   * `Content-Disposition` : cet en-tête n'est pas exposé au JS sans `Access-Control-Expose-Headers`,
   * et un fichier nommé « download » serait le seul symptôme visible.
   */
  const exportRanking = useCallback(async () => {
    try {
      setError(null);
      const blob = await bound.exportRanking(tournamentId);
      const name = (view?.tournament.name ?? 'tournoi')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'tournoi';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `classement-${name}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { setError(drawErrorLabel(e)); }
  }, [bound, tournamentId, view]);

  /**
   * Import du fichier d'inscriptions. ⚠️ Il RELIT après écriture (patron write-then-refetch du
   * reste du cockpit) et rend le compte rendu à l'appelant, qui l'affiche : avaler le nombre de
   * lignes refusées ferait croire à un import complet.
   *
   * ⚠️ **Seul geste du cockpit qui LAISSE REMONTER son erreur** au lieu de la poser dans
   * `error` : il part d'une modale, et le bandeau de la coquille vit DERRIÈRE le voile. Un
   * import refusé y était donc parfaitement invisible — on appuyait sur « Importer » et il ne
   * se passait rien. C'est la feuille qui l'affiche, dans son pied (règle de `DialogShell`).
   */
  const importRegistrations = useCallback(async (
    rows: RegistrationImportPayload[],
  ): Promise<RegistrationImportResult> => {
    setError(null);
    const out = await bound.importRegs(tournamentId, rows);
    await reload();
    return out;
  }, [bound, tournamentId, reload]);

  // Convocations : chaque geste rend la vue fraîche, donc pas de relecture derrière.
  const [convocations, setConvocations] = useState<ConvocationsView | null>(null);
  const [convBusy, setConvBusy] = useState(false);
  const [convSent, setConvSent] = useState<number | null>(null);
  const runConv = useCallback(async (fn: () => Promise<ConvocationsView & { sent?: number }>) => {
    setConvBusy(true); setConvSent(null);
    try { setError(null); const v = await fn(); setConvocations(v); setConvSent(v.sent ?? null); }
    catch (e) { setError(drawErrorLabel(e)); }
    finally { setConvBusy(false); }
  }, []);
  const loadConvocations = useCallback(() => { void runConv(() => bound.convGet(tournamentId)); }, [runConv, bound, tournamentId]);

  return {
    view, error, setError, reload, importRegistrations,
    convocations, convBusy, convSent, loadConvocations,
    planConvocations: (b: ConvocationPlanBody) => void runConv(() => bound.convPlan(tournamentId, b)),
    setConvocation: (regId: string, at: string) => void runConv(() => bound.convSet(tournamentId, regId, at)),
    setAskParticipation: (ask: boolean) => void runConv(() => bound.convAsk(tournamentId, ask)),
    sendConvocations: () => void runConv(() => bound.convSend(tournamentId)),
    drawMode, setDrawMode,
    seedCount, setSeedCount,
    cascade, setCascade, confirmCascade,
    compose, saveWeights, saveAllWeights, exportRanking,
    setFormat: (f: ScoreFormatKey) => void run(() => bound.setFormat(tournamentId, f)),
    setPalette: (p: TournoiPaletteKey) => void run(() => bound.setPalette(tournamentId, p)),
    setVisibility: (v: VisibilityPatch) => void run(() => bound.setVisibility(tournamentId, v)),
    swap: (a: SlotRef, b: SlotRef) => void run(() => bound.swap(tournamentId, a, b)),
    start: () => void run(() => bound.start(tournamentId)),
    discard: () => void run(() => bound.discard(tournamentId)),
    reset: () => void run(() => bound.reset(tournamentId)),
    announceCourt: (m: DrawMatch, court: string | null) => void run(() => bound.announceCourt(tournamentId, m.id, court)),
    startMatch: (m: DrawMatch, court: string | null) => void run(() => bound.startMatch(tournamentId, m.id, court)),
    unstartMatch: (m: DrawMatch) => void run(() => bound.unstartMatch(tournamentId, m.id)),
    submitScore, clearScore,
  };
}

export type DrawBoardApi = ReturnType<typeof useDrawBoard>;

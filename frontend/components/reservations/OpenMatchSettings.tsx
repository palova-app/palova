'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, MyReservation, type OpenMatchGender } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { MatchFineSettings } from '@/components/reservations/MatchFineSettings';
import {
  JOIN_SEGMENTS, SegmentCard, SegmentGroup, TYPE_SEGMENTS, TYPE_TINT,
  visibilityErrMsg as msg,
} from '@/components/reservations/MatchSegments';
import { sportHasLevels, sportHasOpenMatches } from '@/lib/level/level';
import { loadLevelPref, saveLevelPref } from '@/lib/level/levelPrefs';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';

/**
 * Les réglages d'une partie — type (Classée/Amicale), visibilité (Ouverte/Privée) et, une fois
 * ouverte, ses réglages fins (genre, fourchette de niveau) — en UN SEUL exemplaire.
 *
 * ⚠️ Ils se règlent sur DEUX surfaces : l'écran de succès de réservation (dans la modale de la
 * page Réserver) et la carte de Mon agenda. Elles ont vécu jusqu'au 2026-09-12 sur deux
 * composants jumeaux (`OpenMatchQuickSwitch` / `OpenMatchToggle`) qui avaient déjà divergé de
 * quatre façons, dont trois invisibles :
 *   1. la modale débounçait l'interrupteur « Limiter le niveau » → le geste se perdait en
 *      silence (faux → vrai → faux dans la même fenêtre de 400 ms), défaut corrigé d'un seul
 *      côté ;
 *   2. elle n'avait pas la garde `dirtyRef`, donc une prop encore périmée réécrivait le geste
 *      qu'on venait de faire ;
 *   3. elle n'envoyait pas `competitive` en republiant les bornes ;
 *   4. et surtout OUVRIR une partie n'y produisait pas le même résultat : la modale préremplit
 *      la fourchette sur le niveau du joueur ±1, l'agenda ne posait aucune fourchette.
 * Même famille que les « DEUX grilles jumelles » des horaires : c'est le même réglage, il doit
 * se comporter ET se présenter pareil. Demandé par Emil le 2026-09-12 (« je veux le même
 * affichage que sur la réservation »).
 *
 * Ce qui reste propre à chaque surface est passé en prop, et rien d'autre : le titre de section
 * et le choix du côté de jeu, qui n'existent qu'à la création.
 */
export function OpenMatchSettings({ reservation, token, now, onChanged, header, sidePicker }: {
  reservation: MyReservation;
  token: string;
  /** Horloge du parent (carte de Mon agenda, qui en tient une pour toute la liste). L'écran de
   *  succès n'en a pas : la réservation vient d'être confirmée, on pose la nôtre au montage. */
  now?: number;
  onChanged: () => void;
  /** Kicker « VOTRE PARTIE » — l'écran de succès enchaîne plusieurs sections, la carte d'agenda
   *  est déjà tout entière cette réservation. */
  header?: boolean;
  /** Encart rendu sous « Type de partie » — le choix du côté de jeu, quand il reste à faire.
   *  Fourni par l'appelant (BookingSuccess) : ce n'est pas un réglage DE LA PARTIE, mais du
   *  joueur ; il vit ici parce que c'est la liste de réglages que le regard descend déjà. */
  sidePicker?: ReactNode;
}) {
  const { th } = useTheme();
  const levelEnabled = useLevelSystemEnabled();
  const [mountNow] = useState(() => Date.now());
  const nowMs = now ?? mountNow;

  const hasRangeProp = reservation.targetLevelMin != null && reservation.targetLevelMax != null;
  const [limit, setLimit] = useState(hasRangeProp); // « Limiter le niveau » activé ?
  const [lmin, setLmin] = useState(reservation.targetLevelMin ?? 3);
  const [lmax, setLmax] = useState(reservation.targetLevelMax ?? 5);
  const [competitive, setCompetitive] = useState(reservation.competitive ?? true);
  const [gender, setGender] = useState<OpenMatchGender | null>(reservation.gender ?? null);
  const [busy, setBusy] = useState(false);
  const [competitiveBusy, setCompetitiveBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sexe du viewer : sert uniquement à griser « Féminine » en amont (le serveur reste la
  // garde). Échec silencieux → null → aucune restriction côté client.
  const [viewerSex, setViewerSex] = useState<'MALE' | 'FEMALE' | null>(null);
  /**
   * DEUX refs, deux questions.
   *
   * `rangeTouchedRef` : les BORNES ont été bougées à la main. Passe à `true` seulement sur une
   * interaction manuelle avec la fourchette — jamais depuis un préremplissage. C'est la garde de
   * l'effet débouncé plus bas.
   *
   * `dirtyRef` : le joueur a touché CE bloc, quel que soit le réglage. Coupe la
   * resynchronisation depuis la prop — sans quoi une prop encore périmée (le parent n'a pas fini
   * de recharger) réécrirait le geste qu'on vient de faire : exactement le « faux → vrai → faux »
   * qui avait déjà piégé l'interrupteur débouncé. Chaque écrivain gère son propre retour arrière
   * en cas de refus serveur, la resynchronisation n'a donc rien à rattraper.
   */
  const rangeTouchedRef = useRef(false);
  const dirtyRef = useRef(false);
  /**
   * « La partie est-elle ouverte ? », en OPTIMISTE.
   *
   * ⚠️ Ne pas relire `reservation.visibility` directement. C'est une prop, et elle ne devient
   * `PUBLIC` qu'au retour du rafraîchissement du parent : entre le tap et ce retour, tout ce qui
   * s'y fie croit la partie encore privée. Or les réglages fins s'affichent DÈS ce tap — c'est
   * exactement la fenêtre où le joueur règle son niveau, et son geste serait ignoré en silence
   * (l'effet débouncé se gatait sur cette prop).
   * ⚠️ Le serveur reste juge : l'effet ci-dessous resynchronise à chaque nouvelle prop, et un
   * refus remet la valeur d'avant.
   */
  const [publicNow, setPublicNow] = useState(reservation.visibility === 'PUBLIC');
  useEffect(() => { setPublicNow(reservation.visibility === 'PUBLIC'); }, [reservation.visibility]);

  const sportKey = reservation.resource.sport?.key;
  // ⚠️ DEUX prédicats, pas un (2026-08-22) : ouvrir sa partie vaut au padel ET au tennis
  // (`sportHasOpenMatches`), la fourchette de NIVEAU au padel seul. Sur un seul drapeau, le
  // tennis n'avait pas de bouton « Ouvrir » alors que le serveur l'accepte.
  const canOpen = sportHasOpenMatches(sportKey);
  const levelForSport = levelEnabled && sportHasLevels(sportKey);
  // Ce que les réglages fins peuvent contenir : la fourchette de niveau (elle-même gatée sur le
  // réglage du club) ET le genre — tous deux padel. ⚠️ Au tennis il n'y a donc RIEN à montrer :
  // sans cette porte, une partie ouverte porterait un bloc vide entre le segmenté et les
  // joueurs. Le genre survivant à un club qui coupe le niveau, la condition est bien
  // `sportHasLevels` et non `levelForSport`.
  const hasFineSettings = sportHasLevels(sportKey);
  const isPublic = publicNow;
  const future = new Date(reservation.startTime).getTime() > nowMs;
  // ⚠️ NE PAS conditionner le segmenté aux places restantes. L'ancien « Ouvrir » l'était
  // (`spotsLeft > 0`), parce qu'il n'y avait rien à proposer sur une partie complète encore
  // privée. Repris tel quel pour le segmenté, ça faisait disparaître les DEUX cartes dès qu'on
  // refermait une partie complète — plus aucun retour en arrière, pour un état que le serveur
  // accepte parfaitement (`setReservationVisibility` n'exige aucune place libre) et que
  // /parties affiche déjà : une partie ouverte qui s'est remplie s'y montre « Complet ».
  const canToggleVisibility = canOpen && reservation.status === 'CONFIRMED' && future;
  const showType = levelForSport && reservation.status === 'CONFIRMED' && future;
  /**
   * Les réglages fins d'une partie OUVERTE, à l'écran EN PERMANENCE et DÉROULÉS — exactement
   * comme sur l'écran de succès de réservation.
   *
   * ⚠️ Ils ont vécu du 2026-08-19 au 2026-09-05 derrière un tap sur la carte « Ouverte » déjà
   * active, que RIEN n'annonçait, puis du 2026-09-05 au 2026-09-12 en pastilles compactes propres
   * à l'agenda. Les deux formes sont abandonnées : Emil veut le même affichage des deux côtés.
   */
  const showFineSettings = canToggleVisibility && isPublic && hasFineSettings;

  // Chargé SEULEMENT quand les réglages fins sont à l'écran : ce composant est monté une fois par
  // carte d'agenda, un fetch au montage ferait une requête de profil par réservation affichée.
  useEffect(() => {
    if (!showFineSettings || viewerSex) return;
    let alive = true;
    api.getMyProfile(token).then((p) => { if (alive) setViewerSex(p.sex ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [showFineSettings, viewerSex, token]);

  /**
   * Resynchronisation depuis l'état SERVEUR (source de vérité).
   *
   * ⚠️ Gaté par `dirtyRef` : dès que le joueur a touché un réglage, l'écran ne se laisse plus
   * réécrire par une prop (voir la note sur les deux refs plus haut).
   * ⚠️ `hasRange` protège les bornes AFFICHÉES : une partie publiée sans fourchette porte
   * `null/null`, les reprendre ramènerait le curseur au défaut alors que le joueur vient
   * peut-être d'ouvrir avec sa préférence 4–6 en poche, prête à être recochée.
   */
  useEffect(() => {
    if (dirtyRef.current) return;
    const hasRange = reservation.targetLevelMin != null && reservation.targetLevelMax != null;
    setLimit(hasRange);
    if (hasRange) { setLmin(reservation.targetLevelMin as number); setLmax(reservation.targetLevelMax as number); }
    setGender(reservation.gender ?? null);
    setCompetitive(reservation.competitive ?? true);
  }, [reservation.targetLevelMin, reservation.targetLevelMax, reservation.gender, reservation.competitive]);

  /**
   * Republication des BORNES, débouncée pour ne pas spammer l'API pendant le glissement.
   *
   * ⚠️ Seules les bornes sont débouncées, PAS l'interrupteur « Limiter » (qui, lui, enregistre
   * tout de suite — cf. `saveLimit`). Débouncer les deux perdait le geste en silence : la valeur
   * repassait faux → vrai → faux dans la même fenêtre de 400 ms, la valeur débouncée ne changeait
   * jamais, l'effet ne partait pas, et l'écran montrait décoché quand la base gardait la
   * fourchette. Un tap est une décision, un glissement est un flux : ils n'ont pas le même régime.
   * ⚠️ `rangeTouchedRef` reste indispensable : sans lui, la resynchronisation ci-dessus — qui
   * repose aussi `lmin`/`lmax` — déclencherait un PATCH que personne n'a demandé, sur CHAQUE
   * carte affichée.
   * ⚠️ Déclaré ICI, avant le `return null` plus bas : un hook ne peut pas être conditionnel.
   */
  const debMin = useDebouncedValue(lmin, 400);
  const debMax = useDebouncedValue(lmax, 400);
  useEffect(() => {
    if (!rangeTouchedRef.current || !publicNow || !levelForSport || !limit) return;
    saveLevelPref({ enabled: true, min: debMin, max: debMax });
    setBusy(true); setError(null);
    api.setReservationVisibility(reservation.id, 'PUBLIC', token, {
      competitive, matchGender: gender, targetLevelMin: debMin, targetLevelMax: debMax,
    }).then(() => onChanged())
      .catch((e) => setError(msg((e as Error).message)))
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debMin, debMax]);

  // Rien à proposer sur une partie déjà commencée (ouvrir n'a plus de sens, et fermer est
  // sans effet — elle est déjà hors de /parties qui filtre startTime > now), ni sur un sport
  // sans partie ouverte et sans Classée/Amicale à régler.
  // ⚠️ `sidePicker` n'est PAS un réglage de la partie : le côté de jeu se demande quels que
  // soient le sport, l'heure et la visibilité. Le faire disparaître avec les segments ferait
  // dépendre une question de profil de conditions qui ne la concernent pas — et c'est arrivé :
  // sur une réservation hors fenêtre, l'écran de succès ne posait plus la question du tout.
  if (!showType && !canToggleVisibility && !sidePicker) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try {
      await fn();
      onChanged();
      // Le compteur de parties ouvertes de ClubNav (onglet Parties) ne se rafraîchit que sur
      // notification SSE ou changement de route — une ouverture/fermeture par soi-même n'en
      // déclenche aucun, d'où ce signal local explicite.
      window.dispatchEvent(new Event('palova:openmatch-unread'));
    }
    catch (e) { setError(msg((e as Error).message)); }
    finally { setBusy(false); }
  };

  /**
   * La fourchette que porte une partie qu'on vient d'OUVRIR — le formulaire qui la demandait
   * avant de publier n'existe plus.
   *
   * ⚠️ Trois sources, dans cet ordre : la préférence MÉMORISÉE, sinon le niveau du joueur ±1,
   * sinon aucune fourchette. Les deux surfaces s'arrêtaient à des étages différents (la carte
   * d'agenda ignorait le niveau du joueur), donc le MÊME geste, par le même joueur, publiait
   * deux parties différentes selon l'écran d'où il partait.
   * ⚠️ Le niveau est lu À LA DEMANDE, jamais au montage : ce composant est monté une fois par
   * carte d'agenda, un préchargement ferait une requête par réservation affichée.
   * ⚠️ Best-effort de bout en bout — une préférence ne doit pas faire échouer une publication.
   * ⚠️ Club sans classement : jamais de fourchette, même si la partie en portait une d'avant la
   * coupure du niveau.
   */
  const openingRange = async (): Promise<{ min: number | null; max: number | null }> => {
    const none = { min: null, max: null };
    if (!levelForSport) return none;
    const pref = loadLevelPref();
    if (pref) return pref.enabled ? { min: pref.min, max: pref.max } : none;
    try {
      const clamp = (v: number) => Math.max(1, Math.min(8, Math.round(v * 10) / 10));
      const r = await api.getMyRating(token, sportKey);
      const lvl = r?.level ?? null;
      return lvl == null ? none : { min: clamp(lvl - 1), max: clamp(lvl + 1) };
    } catch { return none; }
  };

  /**
   * Segmenté « Qui peut rejoindre » — les DEUX sens publient tout de suite.
   *
   * ⚠️ « Ouverte » dépliait une feuille avec un bouton « Publier », et la paire DISPARAISSAIT le
   * temps du formulaire : les deux sens ne se comportaient pas pareil (« Privée » publiait, lui,
   * immédiatement), et rien n'était enregistré tant qu'on n'avait pas validé. Demandé par Emil le
   * 2026-08-16 : la paire reste, le changement s'enregistre seul.
   * ⚠️ Ça ne tient que parce que `onPlayersChanged` ne recharge plus tout l'agenda (correctif
   * `refreshReservations`, page `/me/reservations`) : avec l'ancien `load`, chaque tap repassait la
   * liste entière par « Chargement… » pendant 4 requêtes — immédiat aurait voulu dire clignotant.
   * ⚠️ Taper la carte DÉJÀ active ne fait RIEN : un segmenté n'est pas un interrupteur, republier
   * à l'identique ferait clignoter l'écran pour reposer l'état déjà affiché.
   */
  const choose = async (open: boolean) => {
    if (busy || open === isPublic) return;
    // Optimiste : la coche suit le doigt, sans attendre l'aller-retour. Revient en arrière si le
    // serveur refuse (cf. `revert`).
    setPublicNow(open);
    const revert = () => setPublicNow(!open);
    if (!open) {
      return run(() => api.setReservationVisibility(reservation.id, 'PRIVATE', token).catch((e) => { revert(); throw e; }));
    }
    const range = await openingRange();
    const withRange = range.min != null && range.max != null;
    // ⚠️ `dirtyRef` : ce préremplissage est un état LOCAL que la prop ne porte pas encore. Sans
    // lui, la resynchronisation le balaierait au premier rafraîchissement du parent.
    dirtyRef.current = true;
    setLimit(withRange);
    if (withRange) { setLmin(range.min as number); setLmax(range.max as number); }
    if (levelForSport) saveLevelPref({ enabled: withRange, min: range.min ?? lmin, max: range.max ?? lmax });
    return run(() => api.setReservationVisibility(reservation.id, 'PUBLIC', token, {
      competitive,
      matchGender: gender,
      targetLevelMin: range.min,
      targetLevelMax: range.max,
    }).catch((e) => { revert(); throw e; }));
  };

  /** Classée/Amicale s'applique à TOUTE réservation (ouverte ou privée) : contrôle toujours
   *  visible, au-dessus du segmenté, qui republie en direct — busy dédié pour ne pas geler les
   *  réglages fins pendant ce PATCH indépendant. */
  const setCompetitiveLive = (next: boolean) => {
    dirtyRef.current = true;
    setCompetitive(next);
    setCompetitiveBusy(true);
    setError(null);
    api.setReservationVisibility(reservation.id, isPublic ? 'PUBLIC' : 'PRIVATE', token, { competitive: next })
      .then(() => onChanged())
      // ⚠️ Le choix est optimiste : sans ce retour à l'état serveur, un refus
      // (MATCH_ALREADY_RECORDED, quand un score est déjà saisi) laisse la carte sur « Amicale »
      // alors que la base a gardé « Classée ». Même réflexe que le genre.
      .catch((e) => { setCompetitive(reservation.competitive ?? true); setError(msg((e as Error).message)); })
      .finally(() => setCompetitiveBusy(false));
  };

  /**
   * La fourchette telle qu'elle doit PARTIR, pour tous les écrivains de ce composant.
   *
   * ⚠️ `levelForSport` n'est pas décoratif : l'état local est prérempli depuis l'état SERVEUR, or
   * une partie ouverte AVANT que le club coupe le niveau porte encore sa fourchette en base. Sans
   * cette porte, le moindre changement de genre la republierait telle quelle, sur un club qui n'a
   * plus de classement.
   */
  const rangePayload = () => {
    const withRange = levelForSport && limit;
    return { targetLevelMin: withRange ? lmin : null, targetLevelMax: withRange ? lmax : null };
  };

  /**
   * Genre — republication IMMÉDIATE. Le genre est une info de recherche : la laisser périmée
   * tromperait les joueurs qui parcourent les rails.
   */
  const changeGender = (next: OpenMatchGender | null) => {
    dirtyRef.current = true;
    setGender(next);
    if (busy) return;
    setBusy(true); setError(null);
    api.setReservationVisibility(reservation.id, 'PUBLIC', token, {
      competitive,
      matchGender: next,
      ...rangePayload(),
    })
      .then(() => onChanged())
      // Genre refusé (joueurs déjà présents incompatibles) : on remet le sélecteur sur l'état
      // serveur, sinon l'écran affiche un genre que la partie n'a pas.
      .catch((e) => { setGender(reservation.gender ?? null); setError(msg((e as Error).message)); })
      .finally(() => setBusy(false));
  };

  /** « Limiter le niveau » — un tap, donc un enregistrement IMMÉDIAT (jamais débouncé, cf. l'effet
   *  plus haut). Décocher efface les bornes ; cocher republie celles affichées. */
  const saveLimit = (next: boolean) => {
    dirtyRef.current = true;
    setLimit(next);
    if (busy) return;
    saveLevelPref({ enabled: next, min: lmin, max: lmax });
    setBusy(true); setError(null);
    api.setReservationVisibility(reservation.id, 'PUBLIC', token, {
      competitive,
      matchGender: gender,
      targetLevelMin: next ? lmin : null,
      targetLevelMax: next ? lmax : null,
    }).then(() => onChanged())
      .catch((e) => { setLimit(!next); setError(msg((e as Error).message)); })
      .finally(() => setBusy(false));
  };

  /** Glissement du curseur : marque l'interaction MANUELLE que lit l'effet débouncé. */
  const touchRange = (a: number, b: number) => {
    rangeTouchedRef.current = true;
    dirtyRef.current = true;
    setLmin(a); setLmax(b);
  };

  return (
    <div style={{ marginBottom: header ? 16 : 10 }}>
      {header && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
          <Icon name="users" size={13} color={th.textMute} />
          <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: th.textMute }}>Votre partie</span>
        </div>
      )}

      {error && (
        <div style={{ ...dangerBanner(th), marginBottom: 8 }}>{error}</div>
      )}

      {/* Classée/Amicale s'applique à TOUTE réservation (ouverte ou privée), y compris une
          réservation privée déjà complète qui n'a aucune autre UI d'organisation à montrer :
          contrôle toujours visible, qui republie en direct au clic. */}
      {showType && (
        <SegmentGroup label="Type de partie" style={{ marginBottom: 14 }}>
          {TYPE_SEGMENTS.map(({ competitive: value, label, sub }) => (
            <SegmentCard key={label} label={label} sub={sub} tint={TYPE_TINT} active={value === competitive}
              disabled={competitiveBusy} onClick={() => setCompetitiveLive(value)} />
          ))}
        </SegmentGroup>
      )}

      {/* Côté de jeu — sous « Type de partie », au-dessus de « Qui peut rejoindre ». Rendu même
          si le niveau est désactivé (donc sans le groupe ci-dessus) : le placement sur le
          terrain n'a rien à voir avec le niveau. */}
      {sidePicker && <div style={{ marginBottom: 14 }}>{sidePicker}</div>}

      {/* Visibilité en SEGMENTÉ, plus en interrupteur : la même question binaire se posait en
          deux langages à 14 px d'écart (deux cartes lisibles pour Classée/Amicale, une pastille
          grise collée au bord droit pour l'ouverture). Les libellés visibles restent courts
          (rythme de la paire jumelle) et c'est `aria-label` qui porte la phrase entière. */}
      {canToggleVisibility && (
        <SegmentGroup label="Qui peut rejoindre">
          {JOIN_SEGMENTS.map(({ open, label, sub, aria }) => (
            <SegmentCard key={label} label={label} sub={sub} ariaLabel={aria} active={isPublic === open}
              disabled={busy} onClick={() => choose(open)} />
          ))}
        </SegmentGroup>
      )}

      {/* Réglages fins d'une partie ouverte — genre, puis fourchette de niveau.
          ⚠️ Ils n'ont rien à dire tant que la partie est privée : le backend force
          `matchGender: null` hors PUBLIC (`genderOk` dans reservation.service), et affiché
          au-dessus du choix de visibilité, le genre montrait « Ouverte à tous » sélectionné sur
          une réservation privée. Ils vivent donc SOUS ce choix, dont ils précisent la réponse.
          ⚠️ Aucun bouton de validation : chaque changement s'enregistre seul (genre et
          interrupteur → tout de suite, bornes → débouncées). */}
      {showFineSettings && (
        <div data-testid="open-match-settings">
          <MatchFineSettings
            style={{ marginTop: 14 }}
            showGender={hasFineSettings}
            gender={gender} onGender={changeGender} viewerSex={viewerSex}
            showLevel={levelForSport}
            limited={limit} onLimited={saveLimit}
            min={lmin} max={lmax} onRange={touchRange}
            busy={busy}
          />
        </div>
      )}
    </div>
  );
}

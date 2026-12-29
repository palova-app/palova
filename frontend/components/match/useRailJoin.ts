'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, JoinTarget, MemberPackage } from '@/lib/api';
import { JOIN_ERRORS } from '@/lib/match/matchJoinErrors';
import { inRange } from '@/lib/level/levelMatch';
import { RailMatch } from './OpenMatchRailCard';

/** Identité minimale d'un club pour le join — structurellement compatible avec
 *  `NationalOpenMatchClub` (accueil) et `ClubDetail` (club-house) : les deux ont
 *  au moins `slug`/`name`, le reste est ignoré.
 *
 *  `stripeActive`/`requireOnlinePayment` : capacité de paiement en ligne DU CLUB DE CETTE
 *  CARTE — chaque carte d'un rail peut appartenir à un club différent, donc ce n'est PAS une
 *  config globale du hook (contrairement à `token`/`viewerLevel`/`myClubSlugs`, constants pour
 *  tout le rail). ⚠️ `NationalOpenMatchClub` (rail cross-club `DiscoverMatches`, accueil) ne
 *  porte PAS ces deux champs aujourd'hui — la route nationale n'expose pas la capacité Stripe
 *  par club (hors périmètre de ce lot, cf. spec paiement). Ces cartes retombent donc sur
 *  `payable = false` (« Rejoindre », réglé au club), comme avant ce lot — jamais une punition
 *  côté serveur, seulement une option en moins affichée. `OpenMatchesShowcase` (club-house,
 *  mono-club), lui, les reçoit du `ClubDetail` déjà en scope de son appelant. */
export interface RailJoinClub {
  slug: string;
  name: string;
  stripeActive?: boolean;
  requireOnlinePayment?: boolean;
  /** Fuseau du club — la feuille de participation affiche la date et l'heure DU CLUB, jamais
   *  celles du navigateur. Absent (payload qui ne le porte pas) → repli Europe/Paris. */
  timezone?: string;
}

interface PendingJoin {
  match: RailMatch;
  club: RailJoinClub;
  target: JoinTarget;
  levelWarning: boolean;
  newClub: boolean;
}

/** Partie dont l'étape Stripe (« Payer maintenant ») est ouverte — le join est DÉJÀ acquis
 *  (place tenue 15 min), cette étape ne fait que régler la part. */
interface PayingMatch {
  match: RailMatch;
  club: RailJoinClub;
}

/** Ce que `getOpenMatch` change réellement après un join : les places, le compteur, complet. */
type PatchedMatchData = Pick<RailMatch, 'players' | 'spotsLeft' | 'full'>;

// Rejoindre une partie ouverte DEPUIS UN RAIL (accueil, club-house) en tapant une place
// libre du mini-terrain : contrairement à useOpenMatchActions (mono-club, page club),
// chaque carte du rail peut appartenir à un club différent — `club` est donc fourni PAR
// APPEL (à la carte tapée), tandis que `token`/`viewerLevel`/`myClubSlugs` sont ceux du
// viewer, constants pour tout le rail (spec 2026-07-27 carte-partie-mini-terrain-join).
//
// `patched` est un Set (pas une map team/slot) : après un join réussi, la carte affiche
// « Vous jouez » et n'a plus de place tapable. On ne SYNTHÉTISE pas la position du viewer
// (ça demanderait son avatar/niveau, pas toujours disponibles côté appelant) — à la place on
// REFETCH cette partie précise (`getOpenMatch`, déjà utilisé par la page club) et on garde le
// résultat dans `patchedData`, appliqué via `applyPatch(match)`. Sans ça, la place prise
// restait une « Place libre » grisée et non tapable jusqu'au prochain rechargement du rail —
// le viewer ne se voyait plus dans sa propre partie (bug rapporté 2026-07-30).
export function useRailJoin({ token, viewerLevel, myClubSlugs }: {
  token: string | null;
  /** Niveau Glicko du viewer (padel) — null si inconnu ou non connecté : aucune restriction. */
  viewerLevel: number | null;
  /** Slugs des clubs dont le viewer est déjà membre ACTIF — sert à annoncer l'adhésion silencieuse. */
  myClubSlugs: Set<string>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingJoin | null>(null);
  const [paying, setPaying] = useState<PayingMatch | null>(null);
  const [authPrompt, setAuthPrompt] = useState<{ match: RailMatch; club: RailJoinClub } | null>(null);
  // Partie rejointe ET réglée : ouvre « Vous êtes dans la partie » (`JoinSuccessSheet`).
  const [joinedDone, setJoinedDone] = useState<PayingMatch | null>(null);
  const [patched, setPatched] = useState<Set<string>>(new Set());
  const [patchedData, setPatchedData] = useState<Map<string, PatchedMatchData>>(new Map());
  // Soldes prépayés du viewer, PAR CLUB — chaque carte du rail peut appartenir à un club
  // différent (cf. `RailJoinClub`), donc pas de fetch unique comme `OpenMatchModals` (mono-club) :
  // on charge à la demande, au moment où une feuille s'ouvre sur ce club, et on garde le
  // résultat pour ne pas re-fetcher à chaque ouverture du même club.
  const [packagesByClub, setPackagesByClub] = useState<Map<string, MemberPackage[]>>(new Map());
  const openClubSlug = pending?.club.slug ?? paying?.club.slug ?? null;
  useEffect(() => {
    if (!openClubSlug || !token) return;
    if (packagesByClub.has(openClubSlug)) return;
    api.getMyClubPackages(openClubSlug, token)
      .then((pkgs) => setPackagesByClub((m) => new Map(m).set(openClubSlug, pkgs)))
      .catch(() => {});
  }, [openClubSlug, token, packagesByClub]);


  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 5000);
    return () => clearTimeout(t);
  }, [error]);

  /** `settlement` : 'CLUB' (défaut, comportement historique), 'ONLINE' (tenue de place, la part
   *  reste due jusqu'à `payPending`) ou 'PACKAGE' (règlement immédiat par carnet/porte-monnaie).
   *  Renvoie `true` si le join a réussi — `payPending` s'en sert pour ne monter l'étape Stripe
   *  qu'après une place réellement acquise. */
  const doJoin = useCallback((
    match: RailMatch,
    club: RailJoinClub,
    target: JoinTarget,
    settlement: { settle: 'CLUB' | 'ONLINE' } | { settle: 'PACKAGE'; packageId: string } = { settle: 'CLUB' },
    // `null` = échec. Sinon le résultat du serveur, dont `dueCents` : ce qui reste à régler UNE
    // FOIS l'abonnement du joueur appliqué — un rail multi-clubs ne connaît pas les abonnements
    // du viewer, seul le serveur peut le dire.
  ): Promise<{ dueCents?: number } | null> => {
    setBusyId(match.id); setError('');
    return api.joinOpenMatch(club.slug, match.id, token!, target, settlement)
      .then((joined) =>
        // Refetch la partie précise pour connaître sa vraie composition (le viewer y figure
        // désormais) — si cet appel échoue, on dégrade sans bloquer le join déjà acquis (le
        // prochain rechargement du rail corrigera l'affichage).
        api.getOpenMatch(club.slug, match.id, token!)
          .then((fresh) => setPatchedData((p) => {
            const next = new Map(p);
            next.set(match.id, { players: fresh.players, spotsLeft: fresh.spotsLeft, full: fresh.full });
            return next;
          }))
          .catch(() => {})
          .then(() => joined),
      )
      .then((joined) => {
        setPatched((p) => new Set(p).add(match.id));
        return joined ?? {};
      })
      .catch((e: Error) => {
        setError(JOIN_ERRORS[e.message] ?? e.message);
        return null;
      })
      .finally(() => setBusyId(null));
  }, [token]);

  const requestJoin = useCallback((match: RailMatch, club: RailJoinClub, target: JoinTarget) => {
    if (!token) { setAuthPrompt({ match, club }); return; }
    // ⚠️ Confirmation INCONDITIONNELLE depuis le 2026-08-08 : rejoindre engage à payer une part
    // du terrain. Les deux avertissements ci-dessous ne décident plus SI l'on confirme, seulement
    // ce que la confirmation raconte en plus du montant.
    const levelWarning = !inRange(viewerLevel, match.targetLevelMin ?? null, match.targetLevelMax ?? null);
    const newClub = !myClubSlugs.has(club.slug);
    setPending({ match, club, target, levelWarning, newClub });
  }, [token, viewerLevel, myClubSlugs]);

  /** « Régler au club » : le chemin historique, sans échéance.
   *  ⚠️ La feuille reste ouverte pendant l'appel (bouton en attente) et ne se ferme qu'au
   *  SUCCÈS : sur échec (place prise entre-temps), l'erreur s'affiche là où le geste a eu lieu
   *  plutôt que derrière un dialogue refermé. */
  const confirmPending = useCallback(async () => {
    if (!pending) return;
    const { match, club, target } = pending;
    const ok = await doJoin(match, club, target, { settle: 'CLUB' });
    if (ok) { setPending(null); setJoinedDone({ match, club }); }
  }, [pending, doJoin]);

  /**
   * « Payer maintenant » : on rejoint D'ABORD (la place est tenue 15 min), puis on ouvre
   * l'étape Stripe. Payer avant de rejoindre obligerait à rembourser chaque fois que la place
   * part entre-temps — la tenue de place existe précisément pour éviter ça.
   *
   * ⚠️ N'ouvre l'étape Stripe que si le join a RÉUSSI (`doJoin` renvoie `null` sur échec, ex.
   * place prise entre-temps) : sinon on présenterait un formulaire de paiement pour une place
   * jamais obtenue.
   *
   * ⚠️ …ET que s'il reste quelque chose à régler. Un abonné dont l'abonnement couvre la place
   * arrive ici (les rails multi-clubs ignorent ses abonnements, donc l'avenue « Payer en ligne »
   * lui est proposée) : sans ce garde, il traversait un formulaire de carte pour une place que
   * le serveur venait de solder. `undefined` (serveur antérieur) ⇒ comportement d'avant.
   */
  const payPending = useCallback(async () => {
    if (!pending) return;
    const { match, club, target } = pending;
    const joined = await doJoin(match, club, target, { settle: 'ONLINE' });
    // ⚠️ `pending` n'est retiré qu'ICI, une fois le résultat connu : la feuille de participation
    // reste montée du choix au formulaire de carte (une seule page). La vider avant l'appel la
    // démonterait le temps du réseau, et « rejoindre » puis « payer » redeviendraient deux
    // écrans successifs. Échec → la feuille reste ouverte avec son erreur.
    if (!joined) return;
    setPending(null);
    if (joined.dueCents !== 0) setPaying({ match, club });
    else setJoinedDone({ match, club });
  }, [pending, doJoin]);

  /** Régler sa part sur-le-champ avec un carnet ou un porte-monnaie — consommation immédiate,
   *  aucune tenue de place ni étape Stripe (pendant de `confirmPending`/`payPending`). */
  const payWithPackage = useCallback(async (packageId: string) => {
    if (!pending) return;
    const { match, club, target } = pending;
    const ok = await doJoin(match, club, target, { settle: 'PACKAGE', packageId });
    if (ok) { setPending(null); setJoinedDone({ match, club }); }
  }, [pending, doJoin]);

  /** Applique le patch post-join (le cas échéant) au match affiché — à passer en prop `match`
   *  à `OpenMatchRailCard` au lieu du match d'origine. */
  const applyPatch = useCallback((match: RailMatch): RailMatch => {
    const p = patchedData.get(match.id);
    return p ? { ...match, ...p } : match;
  }, [patchedData]);

  return {
    token, busyId, error, pending, paying, authPrompt, joinedDone, patched, applyPatch,
    // Soldes prépayés DU CLUB actuellement ouvert (feuille montée) — jamais tous les clubs.
    packages: openClubSlug ? packagesByClub.get(openClubSlug) ?? [] : [],
    requestJoin, confirmPending, payPending, payWithPackage,
    cancelPending: () => setPending(null),
    dismissPaying: () => setPaying(null),
    /** Carte acceptée : la place est réglée, on passe à « Vous êtes dans la partie ». */
    paidOnline: () => { setJoinedDone(paying); setPaying(null); },
    closeJoinedDone: () => setJoinedDone(null),
    dismissAuthPrompt: () => setAuthPrompt(null),
    dismissError: () => setError(''),
  };
}

export type RailJoin = ReturnType<typeof useRailJoin>;

import { sportHasOpenMatches } from '@/lib/level/level';

// Deux questions DISTINCTES, à ne jamais fusionner (même famille que `sportHasLevels` /
// `sportHasOpenMatches` côté backend) :
//   - `clubHasPadel`          → le club a-t-il le sport qui porte le NIVEAU ? (classement,
//     fourchette, Classée/Amicale). Consommé par /classement, /me/matches et le
//     `levelEnabled` de /parties.
//   - `clubHasOpenMatchSport` → le club a-t-il un sport où l'on OUVRE des parties ?
//     (padel ET tennis depuis le 2026-08-22). Consommé par l'onglet Parties de ClubNav,
//     /parties et /parties/[id].
// Les confondre referme /parties aux clubs de tennis, ou fait apparaître un classement là
// où aucun match n'est noté.
export const PADEL_KEY = 'padel';

export const clubHasPadel = (club: { clubSports?: { sport: { key: string } }[] }): boolean =>
  club.clubSports?.some((cs) => cs.sport.key === PADEL_KEY) ?? false;

type ClubWithSports = { clubSports?: { sport: { key: string; name: string } }[] } | null | undefined;

/** Sports du club où l'on peut ouvrir une partie, DANS L'ORDRE DU CLUB (c'est l'ordre des
 *  chips de la facette Sport). Source de vérité des clés : `OPEN_MATCH_SPORT_KEYS`
 *  (`lib/level/level.ts`), miroir du backend gardé par un test qui LIT le fichier backend —
 *  jamais une liste réécrite ici, qui dériverait au premier sport ajouté. */
export const clubOpenMatchSports = (club: ClubWithSports): { key: string; name: string }[] =>
  (club?.clubSports ?? [])
    .filter((cs) => sportHasOpenMatches(cs.sport.key))
    .map((cs) => ({ key: cs.sport.key, name: cs.sport.name }));

/** Le club a-t-il au moins un sport à parties ouvertes ? */
export const clubHasOpenMatchSport = (club: ClubWithSports): boolean =>
  clubOpenMatchSports(club).length > 0;

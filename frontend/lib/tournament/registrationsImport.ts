// Import du fichier d'inscriptions d'un tournoi — le fichier que le club envoie au juge-arbitre.
//
// C'est le premier « non » d'un J/A à qui on demande de
// ressaisir quarante binômes à la main.
//
// ⚠️ **La mécanique CSV est PARTAGÉE avec l'import des adhérents** (`splitCsvLine`,
// `guessSeparator`, `normHeader`) : deux découpeurs finiraient par ne plus accepter les mêmes
// fichiers, et c'est le club qui paierait la différence. Même tolérance ici : `;` comme `,` et
// la tabulation, le BOM d'Excel, les guillemets, les colonnes dans n'importe quel ORDRE, les
// libellés accentués ou non.
//
// ⚠️ Ce module ne VALIDE rien au sens où le serveur l'entend : la route revalide chaque ligne
// (genre du tournoi, doublons, tableau déjà lancé). Ce qui sort d'ici n'est qu'un APERÇU à
// montrer avant d'écrire.
import { guessSeparator, normHeader, splitCsvLine } from '../admin/membersImport';

/** Un joueur de la ligne : ce qu'il faut pour le retrouver, ou le créer. */
export interface ImportPlayer {
  firstName: string;
  lastName: string;
  /** null = pas d'adresse dans le fichier — le cas courant d'une liste papier recopiée. */
  email: string | null;
  /** Rang fédéral, qui alimente le poids de la paire et donc les têtes de série. */
  rankPoints: number | null;
}

export interface RegistrationImportRow {
  captain: ImportPlayer;
  partner: ImportPlayer;
}

export interface RegistrationImportParse {
  rows: RegistrationImportRow[];
  /** Lignes écartées, numérotées comme dans le TABLEUR (en-tête = ligne 1). */
  errors: Array<{ line: number; reason: string }>;
  /** En-têtes lus, pour que l'écran puisse dire ce qu'il a reconnu. */
  headers: string[];
}

/**
 * Libellés acceptés, normalisés. Deux familles de fichiers coexistent dans la vraie vie et il
 * faut accepter les deux :
 *  - le tableur propre, une colonne par champ (`Prénom capitaine`, `Nom capitaine`, …) ;
 *  - la liste recopiée à la main, deux colonnes de noms complets (`Joueur 1`, `Joueur 2`).
 * ⚠️ Jamais une colonne « Points » pour le classement : des points lus comme des rangs
 * placeraient les têtes de série à l'envers.
 */
const ALIASES = {
  captainFirst: ['prenom capitaine', 'prenom joueur 1', 'prenom 1', 'prenom j1', 'captain firstname'],
  captainLast: ['nom capitaine', 'nom joueur 1', 'nom 1', 'nom j1', 'captain lastname'],
  captainFull: ['capitaine', 'joueur 1', 'joueur1', 'j1', 'equipier 1', 'player 1'],
  captainEmail: ['email capitaine', 'mail capitaine', 'email joueur 1', 'email 1', 'email j1'],
  captainRank: ['classement capitaine', 'rang capitaine', 'classement joueur 1', 'rang joueur 1', 'rang 1', 'classement 1'],
  partnerFirst: ['prenom coequipier', 'prenom partenaire', 'prenom joueur 2', 'prenom 2', 'prenom j2', 'partner firstname'],
  partnerLast: ['nom coequipier', 'nom partenaire', 'nom joueur 2', 'nom 2', 'nom j2', 'partner lastname'],
  partnerFull: ['coequipier', 'partenaire', 'joueur 2', 'joueur2', 'j2', 'equipier 2', 'player 2'],
  partnerEmail: ['email coequipier', 'mail coequipier', 'email partenaire', 'email joueur 2', 'email 2', 'email j2'],
  partnerRank: ['classement coequipier', 'rang coequipier', 'classement partenaire', 'rang partenaire', 'classement joueur 2', 'rang joueur 2', 'rang 2', 'classement 2'],
} as const;

type Col = keyof typeof ALIASES;

/** Adresse plausible. Le serveur reste juge — c'est un filtre d'aperçu, pas une validation. */
const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@.]+\.[^\s@]+$/.test(s);

/**
 * « Emil Norvilède » → prénom « Emil », nom « Norvilède ».
 *
 * ⚠️ **Coupé au PREMIER espace, jamais au dernier.** Une liste française s'écrit « Prénom Nom »,
 * et les noms composés sont bien plus fréquents que les prénoms composés (« Jean De La Croix »
 * donne « Jean » + « De La Croix », ce qui est juste ; couper au dernier espace donnerait
 * « Jean De La » + « Croix »). Le découpage est de toute façon montré dans l'aperçu AVANT
 * l'import : c'est le club qui tranche, pas nous.
 */
export function splitFullName(raw: string): { firstName: string; lastName: string } | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  const i = s.indexOf(' ');
  if (i < 0) return { firstName: s, lastName: '' };
  return { firstName: s.slice(0, i), lastName: s.slice(i + 1) };
}

/**
 * Plafond d'un rang fédéral.
 *
 * ⚠️ **Miroir de `MAX_RANK_POINTS`** (`backend/src/services/tournamentDraw/pairWeight.ts`), la
 * borne que le serveur fait respecter à la saisie manuelle comme à l'import — gardé aligné par
 * un test qui LIT le fichier backend. Une borne plus étroite ici écarterait en silence un
 * classement que le serveur accepte ; une borne plus large donnerait un aperçu qui ment.
 */
export const MAX_RANK_POINTS = 1_000_000;

/** Rang à partir de 1, ou `null` : un classement illisible (ou 0, qui n'existe pas) est une absence. */
function parseRank(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= MAX_RANK_POINTS ? n : null;
}

/**
 * Fichier d'inscriptions → binômes importables.
 *
 * ⚠️ **Seuls les deux NOMS sont exigés.** Ni email, ni classement : un J/A reçoit très souvent
 * une liste sans adresses, et le serveur sait créer un joueur sans email (adresse de synthèse
 * sur un domaine bloqué au transport, cf. `NO_MAIL_DOMAIN`). Exiger l'email ferait échouer
 * l'import de la moitié des fichiers réels — le défaut exact que cette fonctionnalité répare.
 */
/**
 * Ce texte ne vient pas d'un fichier texte.
 *
 * ⚠️ **C'est l'erreur la PLUS probable du club** : il envoie son `.xlsx`. Et lire un `.xlsx`
 * comme du texte ne lève RIEN — un classeur est une archive zip, que le décodeur UTF-8 rend
 * sous forme de charabia avec des octets nuls. Sans ce contrôle, le J/A lisait « Aucun binôme
 * lisible dans ce fichier », c'est-à-dire le message le moins utile au moment où il suffit de
 * dire « Enregistrer sous… CSV ».
 *
 * Deux signatures, et rien de plus subtil : l'octet nul (aucun fichier texte n'en porte) et le
 * `PK` d'une archive zip, qui ouvre tout `.xlsx`, `.ods` et `.numbers`.
 */
function looksBinary(text: string): boolean {
  return text.startsWith('PK\u0003\u0004') || text.slice(0, 4096).includes('\u0000');
}

/** Ce qu'on dit quand le fichier n'est pas du texte — un geste d'une seconde dans Excel. */
export const NOT_TEXT_REASON = 'Ce fichier n’est pas un CSV. Depuis Excel : « Enregistrer sous… » puis « CSV UTF-8 ».';

export function parseRegistrationsCsv(text: string): RegistrationImportParse {
  if (looksBinary(text)) return { rows: [], errors: [{ line: 1, reason: NOT_TEXT_REASON }], headers: [] };
  const clean = text.replace(/^﻿/, '');
  /**
   * ⚠️ Les lignes vides sont SAUTÉES, jamais filtrées : filtrer décalerait la numérotation, et
   * les numéros annoncés au club ne correspondraient plus à ce qu'il voit dans son tableur —
   * exactement ce qu'on lui demande d'aller corriger.
   */
  const lines = clean.split(/\r\n|\n|\r/);
  const headerIdx = lines.findIndex((l) => l.trim() !== '');
  if (headerIdx < 0) return { rows: [], errors: [{ line: 1, reason: 'Fichier vide' }], headers: [] };

  const sep = guessSeparator(lines[headerIdx]);
  const headers = splitCsvLine(lines[headerIdx], sep);
  const at = {} as Record<Col, number>;
  for (const key of Object.keys(ALIASES) as Col[]) {
    at[key] = headers.findIndex((h) => (ALIASES[key] as readonly string[]).includes(normHeader(h)));
  }

  const rows: RegistrationImportRow[] = [];
  const errors: Array<{ line: number; reason: string }> = [];

  const hasCaptain = at.captainFull >= 0 || (at.captainFirst >= 0 && at.captainLast >= 0);
  const hasPartner = at.partnerFull >= 0 || (at.partnerFirst >= 0 && at.partnerLast >= 0);
  if (!hasCaptain || !hasPartner) {
    errors.push({
      line: headerIdx + 1,
      reason: 'Colonnes manquantes : il faut les deux joueurs de chaque binôme '
        + '(« Joueur 1 » et « Joueur 2 », ou « Prénom/Nom capitaine » et « Prénom/Nom coéquipier »).',
    });
    return { rows, errors, headers };
  }

  /** Lit un joueur sur la ligne, quelle que soit la forme du fichier. */
  const player = (cells: string[], side: 'captain' | 'partner'): ImportPlayer | null => {
    const cell = (c: Col) => (at[c] >= 0 ? (cells[at[c]] ?? '').trim() : '');
    const full = cell(side === 'captain' ? 'captainFull' : 'partnerFull');
    const first = cell(side === 'captain' ? 'captainFirst' : 'partnerFirst');
    const last = cell(side === 'captain' ? 'captainLast' : 'partnerLast');
    const name = first || last
      ? { firstName: first, lastName: last }
      : splitFullName(full);
    if (!name || !name.firstName) return null;
    const rawEmail = cell(side === 'captain' ? 'captainEmail' : 'partnerEmail').toLowerCase();
    return {
      firstName: name.firstName,
      lastName: name.lastName,
      email: rawEmail && looksLikeEmail(rawEmail) ? rawEmail : null,
      rankPoints: parseRank(cell(side === 'captain' ? 'captainRank' : 'partnerRank')),
    };
  };

  /** Une adresse ne peut pas apparaître deux fois : le second binôme écraserait le premier. */
  const seenEmails = new Map<string, number>();

  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const at1 = i + 1; // numéro tel que le club le voit dans son tableur
    if (line.trim() === '') continue;
    const cells = splitCsvLine(line, sep);

    const captain = player(cells, 'captain');
    const partner = player(cells, 'partner');
    if (!captain || !partner) {
      errors.push({ line: at1, reason: 'Il manque un des deux joueurs du binôme.' });
      continue;
    }

    // ⚠️ Deux fois la même personne dans un binôme : le serveur le refuserait, mais l'annoncer
    // ICI évite au club d'aller chercher la ligne fautive dans un compte rendu d'erreurs.
    const same = captain.email && partner.email && captain.email === partner.email;
    if (same) {
      errors.push({ line: at1, reason: 'Le même joueur est inscrit deux fois dans le binôme.' });
      continue;
    }

    let dup: number | null = null;
    for (const p of [captain, partner]) {
      if (!p.email) continue;
      const before = seenEmails.get(p.email);
      if (before != null) dup = before;
    }
    if (dup != null) {
      errors.push({ line: at1, reason: `Joueur déjà inscrit ligne ${dup}.` });
      continue;
    }
    for (const p of [captain, partner]) if (p.email) seenEmails.set(p.email, at1);

    rows.push({ captain, partner });
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push({ line: headerIdx + 1, reason: 'Aucun binôme lisible dans ce fichier.' });
  }
  return { rows, errors, headers };
}

/** Nom affichable d'un joueur importé — utilisé par l'aperçu, qui montre ce qui sera écrit. */
export function importedPlayerLabel(p: ImportPlayer): string {
  return [p.firstName, p.lastName].filter(Boolean).join(' ');
}

/**
 * Le poids de la paire tel que le SERVEUR l'enregistrera.
 *
 * ⚠️ **Miroir de `pairWeight`** (`backend/src/services/tournamentDraw/pairWeight.ts`) : la somme
 * n'existe que si les DEUX classements sont connus. Un aperçu qui additionne en traitant
 * l'absent comme un zéro annonce un poids de 300 à une paire que le serveur inscrit SANS poids —
 * il promet une tête de série qui ne sera jamais placée. C'est ici, et nulle part dans le JSX,
 * que la règle vit : deux additions jumelles finiraient par ne plus placer les mêmes paires.
 */
export function importedPairWeight(row: RegistrationImportRow): number | null {
  const { rankPoints: a } = row.captain;
  const { rankPoints: b } = row.partner;
  return a !== null && b !== null ? a + b : null;
}

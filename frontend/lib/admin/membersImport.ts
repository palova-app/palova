// Import du fichier adhérents d'un club (export ADOC de la FFT, ou n'importe quel tableur).
//
// Pendant symétrique de `membersCsv` (lib/admin/members.ts), et volontairement TOLÉRANT : un club qui
// doit nettoyer son fichier avant de l'importer ne l'importera pas. On accepte donc `;` comme
// `,` et la tabulation, le BOM d'Excel, les guillemets, les colonnes dans n'importe quel ORDRE,
// les libellés accentués ou non — et on rend les lignes refusées AVEC leur motif plutôt que
// d'échouer en bloc sur un fichier de 400 lignes.
//
// ⚠️ Ce module ne VALIDE rien au sens où le serveur l'entend : `POST /admin/members/import`
// revalide chaque ligne. Ce qui sort d'ici n'est qu'un aperçu à montrer avant d'écrire.
import { norm } from './members';

export interface MemberImportRow {
  firstName: string;
  lastName: string;
  /** null = licencié sans adresse (les enfants de l'école, surtout) — le cas NORMAL. */
  email: string | null;
  phone: string | null;
  membershipNo: string | null;
  /** ISO `yyyy-mm-dd`. */
  birthDate: string | null;
}

export interface MemberImportParse {
  rows: MemberImportRow[];
  /** Lignes écartées ou amendées, numérotées comme dans le tableur (en-tête = ligne 1). */
  errors: Array<{ line: number; reason: string }>;
  /** En-têtes lus, pour que l'écran puisse dire ce qu'il a reconnu. */
  headers: string[];
}

/** Libellés acceptés par colonne, normalisés (sans accent, minuscules, sans ponctuation). */
const HEADER_ALIASES: Record<keyof MemberImportRow, string[]> = {
  firstName:    ['prenom', 'prenoms', 'firstname', 'first name'],
  lastName:     ['nom', 'nom de famille', 'lastname', 'last name', 'nom usuel'],
  email:        ['email', 'e mail', 'mail', 'courriel', 'adresse email', 'adresse mail'],
  phone:        ['telephone', 'tel', 'portable', 'mobile', 'phone', 'tel portable', 'numero de telephone'],
  membershipNo: ['no licence', 'n licence', 'numero de licence', 'licence', 'no adherent', 'n adherent', 'numero adherent', 'membershipno'],
  birthDate:    ['date de naissance', 'naissance', 'ne le', 'nee le', 'birthdate', 'date naissance'],
};

/** Minuscules, accents et ponctuation retirés — « N° Licence » et « no licence » se rejoignent. */
export const normHeader = (s: string) =>
  norm(s).replace(/[°ºª]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Découpe une ligne CSV en respectant les guillemets (`""` = un guillemet littéral). */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { quoted = false; }
      } else cur += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === sep) {
      out.push(cur); cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/**
 * Séparateur du fichier : celui qui découpe l'en-tête en le plus de colonnes.
 * ⚠️ Deviné sur l'EN-TÊTE seul, jamais sur tout le fichier : une cellule contenant
 * « Dupont, absent » ferait pencher la virgule sur un fichier pourtant à points-virgules.
 */
export function guessSeparator(header: string): string {
  const bySemi = splitCsvLine(header, ';').length;
  const byComma = splitCsvLine(header, ',').length;
  const byTab = splitCsvLine(header, '\t').length;
  if (byTab > 1 && byTab >= bySemi && byTab >= byComma) return '\t';
  return byComma > bySemi ? ',' : ';';
}

/** `14/03/1985`, `1985-03-14`, `14-03-1985` → `1985-03-14`. null si illisible ou impossible. */
export function parseImportedBirthDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const fr = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : fr ? [Number(fr[3]), Number(fr[2]), Number(fr[1])] : [0, 0, 0];
  if (!y || !m || !d || m > 12 || d > 31 || y < 1900 || y > new Date().getUTCFullYear()) return null;
  // ⚠️ Date RÉELLE : sans ce contrôle, `Date` décale le 31/02 au 3 mars en silence.
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${y}-${p(m)}-${p(d)}`;
}

/** Adresse plausible. Le serveur reste juge — c'est un filtre d'aperçu, pas une validation. */
const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@.]+\.[^\s@]+$/.test(s);

/**
 * Fichier adhérents → lignes importables.
 *
 * ⚠️ `Prénom` et `Nom` sont les SEULES colonnes exigées : un licencié sans email est le cas
 * normal (le serveur lui posera une adresse sur un domaine bloqué au transport) et son numéro
 * de licence peut manquer. Exiger l'email ferait échouer l'import de toute l'école de tennis.
 */
export function parseMembersCsv(text: string): MemberImportParse {
  const clean = text.replace(/^﻿/, '');
  // ⚠️ Les lignes vides sont SAUTÉES, jamais filtrées : filtrer décalerait la numérotation, et
  // les numéros annoncés au club ne correspondraient plus à ce qu'il voit dans son tableur —
  // exactement ce qu'on lui demande d'aller corriger.
  const lines = clean.split(/\r\n|\n|\r/);
  const headerIdx = lines.findIndex((l) => l.trim() !== '');
  if (headerIdx < 0) return { rows: [], errors: [{ line: 1, reason: 'Fichier vide' }], headers: [] };

  const sep = guessSeparator(lines[headerIdx]);
  const headers = splitCsvLine(lines[headerIdx], sep);
  const index = {} as Record<keyof MemberImportRow, number>;
  for (const key of Object.keys(HEADER_ALIASES) as Array<keyof MemberImportRow>) {
    index[key] = headers.findIndex((h) => HEADER_ALIASES[key].includes(normHeader(h)));
  }

  const errors: Array<{ line: number; reason: string }> = [];
  if (index.firstName < 0 || index.lastName < 0) {
    errors.push({ line: headerIdx + 1, reason: 'Colonnes « Prénom » et « Nom » introuvables dans l’en-tête' });
    return { rows: [], errors, headers };
  }

  const rows: MemberImportRow[] = [];
  const seenEmail = new Set<string>();
  for (let i = headerIdx + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') continue;
    const cells = splitCsvLine(lines[i], sep);
    const at = (k: keyof MemberImportRow) => (index[k] >= 0 ? (cells[index[k]] ?? '') : '');
    const firstName = at('firstName');
    const lastName = at('lastName');
    const line = i + 1;
    if (!firstName || !lastName) { errors.push({ line, reason: 'Prénom ou nom manquant' }); continue; }

    const rawEmail = at('email').toLowerCase();
    let email: string | null = null;
    if (rawEmail) {
      if (!looksLikeEmail(rawEmail)) { errors.push({ line, reason: `Adresse illisible (${rawEmail})` }); continue; }
      // ⚠️ Doublon d'adresse DANS LE FICHIER : sans ce contrôle, la 2ᵉ ligne se rattacherait au
      // compte de la 1ʳᵉ (`createMember` retrouve un compte par son email) et un membre en
      // écraserait un autre — en silence, et sans que rien ne le rende visible ensuite.
      if (seenEmail.has(rawEmail)) { errors.push({ line, reason: `Adresse en double dans le fichier (${rawEmail})` }); continue; }
      seenEmail.add(rawEmail);
      email = rawEmail;
    }

    const rawBirth = at('birthDate');
    const birthDate = rawBirth ? parseImportedBirthDate(rawBirth) : null;
    // La ligne est GARDÉE : une date illisible ne vaut pas de perdre l'adhérent.
    if (rawBirth && !birthDate) errors.push({ line, reason: `Date de naissance illisible (${rawBirth}) — ignorée` });

    rows.push({
      firstName, lastName, email,
      phone: at('phone') || null,
      membershipNo: at('membershipNo') || null,
      birthDate,
    });
  }
  return { rows, errors, headers };
}

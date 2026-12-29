/**
 * Texte de présentation d'un club → blocs mis en page (page « Le club »).
 *
 * Le club écrit en texte brut dans un simple champ ; on ne lui impose aucune syntaxe. Trois
 * conventions que tout le monde utilise déjà suffisent à donner du relief :
 *  - le PREMIER paragraphe est l'accroche, rendue plus grande ;
 *  - une ligne seule, courte et sans ponctuation finale (« L'équipe ») est un intertitre ;
 *  - un paragraphe dont chaque ligne commence par « - », « • » ou « * » est une liste.
 * Tout le reste est un paragraphe ordinaire — un texte d'avant s'affiche donc comme avant,
 * seule son ouverture prend de la taille.
 */
export type PresentationBlock =
  | { type: 'lead'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'list'; items: string[] };

const BULLET = /^\s*[-•*]\s+/;
const HEADING_MAX = 60;

export function parsePresentation(text: string | null | undefined): PresentationBlock[] {
  if (!text?.trim()) return [];
  const paragraphs = text.replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const blocks: PresentationBlock[] = [];
  for (const para of paragraphs) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.every((l) => BULLET.test(l))) {
      blocks.push({ type: 'list', items: lines.map((l) => l.replace(BULLET, '')) });
      continue;
    }
    // Un intertitre suivi de sa liste s'écrit souvent SANS ligne vide entre les deux
    // (« L'équipe » puis « - Vincent… ») : on le détache avant de juger la suite.
    if (lines.length > 1 && isHeading(lines[0]) && lines.slice(1).every((l) => BULLET.test(l))) {
      blocks.push({ type: 'heading', text: lines[0] });
      blocks.push({ type: 'list', items: lines.slice(1).map((l) => l.replace(BULLET, '')) });
      continue;
    }
    if (lines.length === 1 && isHeading(lines[0])) {
      blocks.push({ type: 'heading', text: lines[0] });
      continue;
    }
    const isFirstText = !blocks.some((b) => b.type === 'lead' || b.type === 'paragraph');
    blocks.push({ type: isFirstText ? 'lead' : 'paragraph', text: lines.join('\n') });
  }
  return blocks;
}

function isHeading(line: string): boolean {
  return line.length <= HEADING_MAX && !/[.!?:;,…]$/.test(line);
}

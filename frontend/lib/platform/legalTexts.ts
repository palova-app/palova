import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { headers } from 'next/headers';
import { PLATFORM_CGU, PLATFORM_CGV, PLATFORM_CONFIDENTIALITE, PLATFORM_MENTIONS } from './platformContent';
import { CONTACT_EMAIL, OPERATOR_NAME, SELF_HOSTED } from './operator';

export type LegalText = 'mentions-legales' | 'cgu' | 'cgv' | 'confidentialite';

const OURS: Record<LegalText, { title: string; body: string }> = {
  'mentions-legales': { title: 'Mentions légales', body: PLATFORM_MENTIONS },
  cgu: { title: 'Conditions générales d’utilisation', body: PLATFORM_CGU },
  cgv: { title: 'Conditions générales pour les clubs', body: PLATFORM_CGV },
  confidentialite: { title: 'Politique de confidentialité', body: PLATFORM_CONFIDENTIALITE },
};

/** Texte affiché tant que l'exploitant n'a pas déposé le sien. */
export function missingLegalText(kind: LegalText): string {
  return `# ${OURS[kind].title}

Cette page n’a pas encore été publiée par l’exploitant de ce site.

Exploitant : **${OPERATOR_NAME}** — contact : ${CONTACT_EMAIL}
`;
}

/**
 * Texte légal de la plateforme. Sur palova.fr, le nôtre (dans le code). Sur une installation
 * tierce, le fichier `exploitant/<kind>.md` déposé par l'exploitant (monté dans le conteneur, relu
 * à chaque visite : aucune reconstruction).
 * ⚠️ Fichier absent ou vide : on le DIT. Ne jamais se rabattre sur nos textes, qui engageraient
 * notre entreprise à la place de l'exploitant.
 */
export async function platformLegalText(kind: LegalText): Promise<string> {
  if (!SELF_HOSTED) return OURS[kind].body;
  await headers(); // page dynamique : sinon le texte serait figé à la construction du site
  try {
    const text = await readFile(join(process.cwd(), 'exploitant', `${kind}.md`), 'utf8');
    if (text.trim()) return text;
  } catch { /* pas encore déposé */ }
  return missingLegalText(kind);
}

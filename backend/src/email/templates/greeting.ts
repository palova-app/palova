/**
 * « Bonjour Alain Simonneaux, » ou « Bonjour, » — module PUR, aucun I/O.
 *
 * Le nom du dirigeant vient d'une recherche manuelle (site du club, annuaire d'entreprises,
 * procès-verbal d'assemblée générale), il arrive donc dans toutes les orthographes possibles :
 * `SIMONNEAUX Alain`, `alain simonneaux`, `M. Alain Simonneaux`. Il est écrit dans une lettre
 * signée d'Emil et envoyée à 40 clubs par jour : mal écrit, il fait plus de mal que pas de nom
 * du tout.
 *
 * ⚠️ DOCTRINE : dans le doute, on n'écrit RIEN. Un nom douteux retombe sur « Bonjour, », comme
 * `CONTACT_PHONE` vide fait disparaître la ligne téléphone au lieu d'afficher un gabarit.
 */

/** Ce qui ne peut pas être le nom d'une personne. */
const INTERDITS = [
  'contact', 'accueil', 'info', 'information', 'secretariat', 'secrétariat', 'bureau',
  'direction', 'club', 'tennis', 'padel', 'association', 'reservation', 'réservation',
  'president', 'président', 'gerant', 'gérant', 'proprietaire', 'propriétaire',
];

/** Particules qui restent en minuscules quand elles ne commencent pas le nom. */
const PARTICULES = ['de', 'du', 'des', 'la', 'le', 'les', 'van', 'von', 'da', 'di', 'del', 'dos'];

/** Civilités retirées : la lettre dit « Bonjour Alain Simonneaux », jamais « Bonjour M. Alain ». */
const CIVILITES = /^(m\.|mr\.?|mme\.?|monsieur|madame|mlle\.?|dr\.?)\s+/i;

const capitaliseSegment = (mot: string): string =>
  // Un mot peut être composé (`Jean-Pierre`) ou porter une apostrophe (`D'Alessandro`) : on
  // capitalise APRÈS chaque séparateur, pas seulement en tête.
  mot.replace(/(^|[-'’])([\p{L}])/gu, (_, sep: string, lettre: string) => sep + lettre.toUpperCase());

/**
 * `SIMONNEAUX Alain` → `Alain SIMONNEAUX`, avant toute normalisation de casse.
 *
 * ⚠️ On ne devine JAMAIS quel mot est le prénom : on lit une convention typographique française
 * — le nom de famille s'écrit en capitales — et elle ne vaut que si la chaîne porte les DEUX
 * formes. `ALAIN SIMONNEAUX` (tout en capitales) et `alain simonneaux` n'en donnent aucune, on
 * garde alors l'ordre reçu. Sans ce passage, la lettre ouvre sur « Bonjour Simonneaux Alain, »,
 * qui sonne comme un listing administratif.
 *
 * ⚠️ Les mots capitalisés partent ENSEMBLE et dans leur ordre : `DE LA TOUR Pierre` doit donner
 * `Pierre DE LA TOUR`, pas `Pierre TOUR DE LA`.
 */
function remetPrenomDevant(nom: string): string {
  const mots = nom.split(' ');
  if (mots.length < 2) return nom;
  const estCapitale = (m: string) => /\p{Lu}/u.test(m) && !/\p{Ll}/u.test(m) && m.length > 1;
  const capitales = mots.filter(estCapitale);
  // Aucun indice, ou QUE des capitales : rien à réordonner.
  if (capitales.length === 0 || capitales.length === mots.length) return nom;
  return [...mots.filter((m) => !estCapitale(m)), ...capitales].join(' ');
}

/**
 * ⚠️ La casse se juge MOT PAR MOT, jamais sur la chaîne entière. `SIMONNEAUX Alain` — la forme
 * la plus courante des annuaires et des procès-verbaux — est déjà « mixte » vu de loin : une
 * règle globale la laisserait crier. Un mot est retouché s'il est tout en majuscules ou tout en
 * minuscules ; un mot qui porte DÉJÀ les deux a été écrit exprès (`McCarthy`, `d'Alessandro`)
 * et on n'y touche pas.
 */
function normaliseCasse(nom: string): string {
  return nom
    .split(' ')
    .map((mot, i) => {
      const bas = mot.toLocaleLowerCase('fr');
      // ⚠️ La casse VOULUE passe AVANT la règle des particules, sinon le `La` de
      // `de La Fontaine` — écrit exprès — serait rabaissé en `la`. Un `LA` tout en majuscules,
      // lui, n'exprime aucune intention : il tombe dans la règle suivante.
      const aMinuscule = /\p{Ll}/u.test(mot);
      const aMajuscule = /\p{Lu}/u.test(mot);
      if (aMinuscule && aMajuscule) return mot;
      // Particule en position non initiale : en minuscules (`Pierre de la Tour`).
      if (i > 0 && PARTICULES.includes(bas)) return bas;
      return capitaliseSegment(bas);
    })
    .join(' ');
}

/**
 * Le nom tel qu'on ose l'écrire, ou `null` s'il ne faut pas l'écrire.
 *
 * ⚠️ Un chiffre, une arobase ou une URL trahissent un champ mal rempli (on a vu des listes où
 * la colonne « contact » portait un téléphone). Un mot de la liste `INTERDITS` trahit une
 * fonction recopiée à la place d'un nom (« Le Président »), qui donnerait « Bonjour Le
 * Président, » — pire que rien.
 */
export function displayContactName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const nettoye = raw.replace(CIVILITES, '').replace(/\s+/g, ' ').trim();
  if (nettoye.length < 3 || nettoye.length > 60) return null;
  if (/[@\d]|https?:/i.test(nettoye)) return null;
  // ⚠️ Un nom est fait de lettres, d'espaces, de traits d'union et d'apostrophes. Rien d'autre.
  if (!/^[\p{L}][\p{L}\s'’.-]*$/u.test(nettoye)) return null;

  const mots = nettoye.toLocaleLowerCase('fr').split(' ');
  if (mots.some((m) => INTERDITS.includes(m.replace(/[.'’-]/g, '')))) return null;
  // ⚠️ Un prénom seul est acceptable (`Ali`, `Léa`) : c'est le plancher de 3 caractères ci-dessus
  // qui écarte les sigles (`JP`), pas une règle de plus.

  return normaliseCasse(remetPrenomDevant(nettoye));
}

/**
 * La ligne d'ouverture, prête à écrire. Point de passage UNIQUE des TROIS lettres : trois
 * salutations jumelles finiraient par diverger sur la virgule ou sur le repli.
 */
export function greetingLine(contactName: string | null | undefined): string {
  const nom = displayContactName(contactName);
  return nom ? `Bonjour ${nom},` : 'Bonjour,';
}

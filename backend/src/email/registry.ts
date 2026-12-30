import sanitizeHtml from 'sanitize-html';
import { Brand, InfoRow, PALOVA_BRAND, escapeHtml, renderLayout } from './templates/layout';
import { absoluteAsset, clubAppUrl } from './links';

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** Vrai si `vars` porte la clé en propre (jamais une clé héritée du prototype, ex. `toString`). */
const hasVar = (vars: Record<string, string>, k: string): boolean =>
  Object.prototype.hasOwnProperty.call(vars, k);

/** Substitution texte : valeur brute, placeholder inconnu → retiré. */
export function substituteText(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(PLACEHOLDER, (_m, k: string) => (hasVar(vars, k) ? vars[k] : ''));
}

/** Substitution dans du HTML : valeur HTML-échappée, placeholder inconnu → retiré. */
export function substituteHtml(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(PLACEHOLDER, (_m, k: string) => (hasVar(vars, k) ? escapeHtml(vars[k]) : ''));
}

/** Clés `{{…}}` uniques présentes dans un gabarit. */
export function collectPlaceholders(tpl: string): string[] {
  const set = new Set<string>();
  for (const m of tpl.matchAll(PLACEHOLDER)) set.add(m[1]);
  return [...set];
}

const SANITIZE_OPTS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'span', 'h2', 'h3', 'blockquote', 'img'],
  allowedAttributes: { a: ['href'], p: ['style'], span: ['style'], h2: ['style'], h3: ['style'], img: ['src', 'alt'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  // Une image n'est gardée que si sa source est http(s) ou un chemin /uploads/ de Palova
  // (allowedSchemes ne filtre pas les chemins relatifs — on le fait ici explicitement).
  exclusiveFilter: (frame) =>
    frame.tag === 'img' &&
    !(/^https?:\/\//i.test(frame.attribs.src || '') || (frame.attribs.src || '').startsWith('/uploads/')),
  allowedStyles: {
    '*': {
      color: [/^#[0-9a-fA-F]{3,6}$/, /^rgb\(/],
      'font-weight': [/^(normal|bold|[1-9]00)$/],
      'font-style': [/^(normal|italic)$/],
      'text-align': [/^(left|right|center|justify)$/],
      'text-decoration': [/^(none|underline|line-through)$/],
    },
  },
  disallowedTagsMode: 'discard',
};

/** Assainit le corps HTML **personnalisé** d'un club (allowlist serrée). */
export function sanitizeBodyHtml(html: string): string {
  return sanitizeHtml(html, SANITIZE_OPTS);
}

/**
 * Décore le corps AU RENDU (jamais au stockage) : sources /uploads absolutisées,
 * style des images, liens à l'accent, blockquotes/h2/h3 sans style → style du gabarit.
 * Limitation assumée : un h2/h3 déjà stylé (ex. text-align de l'éditeur) garde son style
 * et ne reçoit pas la police serif.
 */
export function decorateBodyHtml(html: string, accent: string): string {
  return html
    .replace(/(<img\b[^>]*\bsrc=")(\/uploads\/[^"]+)"/gi, (_m, pre: string, p: string) => `${pre}${absoluteAsset(p)}"`)
    .replace(/<img\b/gi, '<img style="max-width:100%;height:auto;border-radius:12px;"')
    .replace(/<a\b(?![^>]*\bstyle=)/gi, `<a style="color:${accent};"`)
    .replace(/<blockquote\b(?![^>]*\bstyle=)/gi, '<blockquote style="margin:14px 0;padding:8px 16px;border-left:3px solid #d8dce3;color:#5d6675;font-style:italic;"')
    .replace(/<h2\b(?![^>]*\bstyle=)/gi, `<h2 style="font-family:Georgia,'Times New Roman',serif;font-size:19px;line-height:26px;font-weight:600;color:#181d26;margin:18px 0 8px;"`)
    .replace(/<h3\b(?![^>]*\bstyle=)/gi, `<h3 style="font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:24px;font-weight:600;color:#181d26;margin:16px 0 6px;"`);
}

/** Brand email d'un club (logo en URL absolue, coordonnées pour le pied de page, repli Palova). */
export function brandFromClub(club: {
  name: string; logoUrl: string | null; logoWideUrl?: string | null; accentColor: string;
  slug?: string | null; address?: string | null; city?: string | null;
  contactPhone?: string | null; contactEmail?: string | null;
  legalPhone?: string | null; legalEmail?: string | null;
}): Brand {
  const address = [club.address, club.city].filter(Boolean).join(', ');
  const name = club.name || PALOVA_BRAND.name;
  // Repli sur l'identité légale : `legalEmail`/`legalPhone` font partie du socle bloquant
  // (legalSocle.ts), pas `contactEmail`/`contactPhone` — sans ce repli, un club peut envoyer
  // des emails qui n'identifient pas leur expéditeur.
  const email = club.contactEmail || club.legalEmail || null;
  return {
    name,
    logoUrl: absoluteAsset(club.logoWideUrl ?? club.logoUrl),
    accentColor: club.accentColor || PALOVA_BRAND.accentColor,
    address: address || null,
    phone: club.contactPhone || club.legalPhone || null,
    email,
    // Vise l'onglet Préférences : la page profil est en onglets et s'ouvre sur Identité.
    manageUrl: club.slug ? clubAppUrl(club.slug, '/me/profile?tab=preferences') : null,
    // Toujours servie, même si le club n'a rien publié (repli sur le modèle Palova côté page).
    privacyUrl: club.slug ? clubAppUrl(club.slug, '/confidentialite') : null,
    receiptNote: `Vous recevez cet email en tant que membre de ${name}.`,
    // Le club est responsable de traitement : c'est chez LUI qu'on exerce ses droits.
    rightsEmail: email,
  };
}

export interface EmailVar { key: string; label: string; sample: string; }

export interface EmailDef {
  type: string;
  group: 'inscriptions' | 'organisateur' | 'parties' | 'reservations' | 'messages' | 'matchs' | 'paiement' | 'abonnements';
  title: string;
  description: string;
  vars: EmailVar[];
  defaults: { subject: string; heading: string; bodyHtml: string; ctaLabel?: string; footerNote?: string };
  infoRows?: (v: Record<string, string>) => InfoRow[];
  hasCta: boolean;
  /**
   * Placeholders que le club NE PEUT PAS supprimer en réécrivant l'email : ils portent une
   * mention légalement obligatoire. Absent ou vide pour la quasi-totalité des types.
   * Doit rester un sous-ensemble de `vars` (invariant vérifié par registry.test.ts).
   */
  requiredVars?: string[];
}

/** Valeurs d'exemple (pour l'aperçu admin), une par variable déclarée. */
export function sampleVars(def: EmailDef): Record<string, string> {
  return Object.fromEntries(def.vars.map((v) => [v.key, v.sample]));
}

// Helpers infoRows réutilisables (les valeurs sont rendues échappées par renderLayout).
const row = (label: string, value: string): InfoRow => ({ label, value });
const terrainRows = (v: Record<string, string>): InfoRow[] =>
  [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Club', v.club)];

export const EMAIL_DEFS: Record<string, EmailDef> = {
  // ----------------------------------------------------------- Inscriptions
  'registration.confirmed': {
    type: 'registration.confirmed', group: 'inscriptions',
    title: 'Inscription confirmée',
    description: 'Au joueur (et son coéquipier) quand son inscription est validée.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: "Nom de l'activité", sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: "Référence (le tournoi / l'événement / le cours)", sample: 'le tournoi' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date lisible', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'coequipier', label: 'Coéquipier (tournoi, sinon vide)', sample: 'Lucas Martin' },
      { key: 'phrase_coequipier', label: 'Phrase coéquipier (auto)', sample: ' Vous êtes inscrit·e en binôme avec Lucas Martin.' },
      { key: 'date_limite_annulation', label: "Date limite d'annulation (tournoi/event, sinon vide)", sample: 'mardi 30 juin 2026 à 23h59' },
      { key: 'lien', label: 'Lien vers l\'activité', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: 'Inscription confirmée — {{activite}}',
      heading: 'Inscription confirmée ✅',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Votre inscription à <strong>{{activite}}</strong> est confirmée.{{phrase_coequipier}}</p>',
      ctaLabel: 'Voir {{ref_activite}}',
    },
    infoRows: (v) => [
      row('Date', v.date),
      row('Club', v.club),
      ...(v.coequipier ? [row('Coéquipier', v.coequipier)] : []),
      ...(v.date_limite_annulation ? [row('Annulable jusqu’au', v.date_limite_annulation)] : []),
    ],
  },

  'registration.waitlisted': {
    type: 'registration.waitlisted', group: 'inscriptions',
    title: "Inscription en liste d'attente",
    description: "Au joueur quand l'épreuve est complète : mise en liste d'attente.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'activite', label: 'Activité', sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: 'Référence', sample: 'le tournoi' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'coequipier', label: 'Coéquipier', sample: 'Lucas Martin' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: "Liste d'attente — {{activite}}",
      heading: "Vous êtes en liste d'attente",
      bodyHtml: "<p>Bonjour {{prenom}},</p><p>C'est complet pour le moment : votre inscription à <strong>{{activite}}</strong> est enregistrée en <strong>liste d'attente</strong>.</p>",
      ctaLabel: 'Voir {{ref_activite}}',
      footerNote: 'Vous serez prévenu·e par email dès qu’une place se libère.',
    },
    infoRows: (v) => [row('Date', v.date), row('Club', v.club), ...(v.coequipier ? [row('Coéquipier', v.coequipier)] : [])],
  },

  'registration.cancelled': {
    type: 'registration.cancelled', group: 'inscriptions',
    title: 'Désinscription confirmée',
    description: 'Au joueur après sa désinscription.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'activite', label: 'Activité', sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: 'Référence', sample: 'le tournoi' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: 'Désinscription confirmée — {{activite}}',
      heading: 'Désinscription confirmée',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Votre inscription à <strong>{{activite}}</strong> a bien été annulée.</p>',
      ctaLabel: 'Voir {{ref_activite}}',
      footerNote: 'Vous pouvez vous réinscrire tant que les inscriptions sont ouvertes.',
    },
    infoRows: (v) => [row('Date', v.date), row('Club', v.club)],
  },

  'registration.promoted': {
    type: 'registration.promoted', group: 'inscriptions',
    title: 'Place libérée (promotion)',
    description: "Au joueur promu de la liste d'attente à confirmé.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'activite', label: 'Activité', sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: 'Référence', sample: 'le tournoi' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'coequipier', label: 'Coéquipier', sample: 'Lucas Martin' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: "Une place s'est libérée — {{activite}}",
      heading: 'Bonne nouvelle, une place s’est libérée 🎉',
      bodyHtml: "<p>Bonjour {{prenom}},</p><p>Une place vient de se libérer : vous passez de la liste d'attente à <strong>inscrit·e confirmé·e</strong> à <strong>{{activite}}</strong> !</p>",
      ctaLabel: 'Voir {{ref_activite}}',
    },
    infoRows: (v) => [row('Date', v.date), row('Club', v.club), ...(v.coequipier ? [row('Coéquipier', v.coequipier)] : [])],
  },

  'activity.cancelled_by_club': {
    type: 'activity.cancelled_by_club', group: 'inscriptions',
    title: 'Activité annulée par le club',
    description: "À tous les inscrits quand le club annule l'activité.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'activite', label: 'Activité', sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: 'Référence', sample: 'le tournoi' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: 'Activité annulée — {{activite}}',
      heading: 'Activité annulée',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{activite}}</strong> a été annulé par le club.</p>',
      ctaLabel: 'Voir {{ref_activite}}',
    },
    infoRows: (v) => [row('Date', v.date), row('Club', v.club)],
  },

  // ----------------------------------------------------------- Organisateur
  'organizer.registration': {
    type: 'organizer.registration', group: 'organisateur',
    title: 'Organisateur — nouvelle inscription',
    description: 'Au staff (OWNER/ADMIN) à chaque nouvelle inscription.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du staff', sample: 'Émil' },
      { key: 'joueurs', label: 'Joueur(s) inscrit(s)', sample: 'Marie Durand & Lucas Martin' },
      { key: 'statut', label: 'Statut', sample: 'confirmée' },
      { key: 'nb_inscrits', label: 'Inscriptions confirmées', sample: '12' },
      { key: 'activite', label: 'Activité', sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: 'Référence', sample: 'le tournoi' },
      { key: 'lien', label: 'Lien admin', sample: 'https://club.palova.fr/admin/tournaments' },
    ],
    defaults: {
      subject: 'Nouvelle inscription — {{activite}}',
      heading: 'Nouvelle inscription',
      bodyHtml: "<p>Bonjour {{prenom}},</p><p><strong>{{joueurs}}</strong> vient de s'inscrire ({{statut}}) à <strong>{{activite}}</strong>.</p>",
      ctaLabel: 'Gérer {{ref_activite}}',
    },
    infoRows: (v) => (v.nb_inscrits ? [row('Inscriptions confirmées', v.nb_inscrits)] : []),
  },

  'organizer.cancellation': {
    type: 'organizer.cancellation', group: 'organisateur',
    title: 'Organisateur — désinscription',
    description: 'Au staff (OWNER/ADMIN) à chaque désinscription.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du staff', sample: 'Émil' },
      { key: 'joueurs', label: 'Joueur(s)', sample: 'Marie Durand & Lucas Martin' },
      { key: 'activite', label: 'Activité', sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: 'Référence', sample: 'le tournoi' },
      { key: 'lien', label: 'Lien admin', sample: 'https://club.palova.fr/admin/tournaments' },
    ],
    defaults: {
      subject: 'Désinscription — {{activite}}',
      heading: 'Désinscription',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{joueurs}}</strong> vient de se désinscrire de <strong>{{activite}}</strong>.</p>',
      ctaLabel: 'Gérer {{ref_activite}}',
    },
  },

  // -------------------------------------------------------- Parties ouvertes
  'open_match.joined': {
    type: 'open_match.joined', group: 'parties',
    title: 'Partie — un joueur a rejoint',
    description: "À l'organisateur quand un joueur rejoint sa partie ouverte.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom organisateur', sample: 'Émil' },
      { key: 'joueur', label: 'Joueur qui rejoint', sample: 'Marie Durand' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'phrase_places', label: 'Places restantes (auto)', sample: 'Il reste 2 places.' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/parties' },
    ],
    defaults: {
      subject: '{{joueur}} a rejoint votre partie',
      heading: 'Un joueur a rejoint votre partie 🎾',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{joueur}}</strong> a rejoint votre partie ouverte. {{phrase_places}}</p>',
      ctaLabel: 'Voir la partie',
    },
    infoRows: terrainRows,
  },

  'open_match.added': {
    type: 'open_match.added', group: 'parties',
    title: 'Partie — vous avez été ajouté·e',
    description: "Au membre ajouté à une partie (partenaire, ajout organisateur ou rattachement club).",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'phrase_par', label: 'Phrase « ajouté par » (auto)', sample: 'Camille Durand vous a ajouté·e à une partie de padel.' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Vous avez été ajouté·e à une partie — {{club}}',
      heading: 'Vous jouez ! 🎾',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>{{phrase_par}}</p>',
      ctaLabel: 'Voir mes parties',
    },
    infoRows: terrainRows,
  },

  'open_match.removed': {
    type: 'open_match.removed', group: 'parties',
    title: 'Partie — vous avez été retiré·e',
    description: "Au joueur retiré d'une partie par l'organisateur.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/parties' },
    ],
    defaults: {
      subject: "Vous avez été retiré·e d'une partie — {{club}}",
      heading: 'Changement dans une partie',
      bodyHtml: "<p>Bonjour {{prenom}},</p><p>L'organisateur vous a retiré·e de cette partie de padel.</p>",
      ctaLabel: 'Voir les parties ouvertes',
    },
    infoRows: terrainRows,
  },

  'open_match.left': {
    type: 'open_match.left', group: 'parties',
    title: 'Partie — un joueur a quitté',
    description: "À l'organisateur quand un joueur quitte sa partie ouverte.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom organisateur', sample: 'Émil' },
      { key: 'joueur', label: 'Joueur qui quitte', sample: 'Marie Durand' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'phrase_places', label: 'Places restantes (auto)', sample: 'Il reste 1 place.' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/parties' },
    ],
    defaults: {
      subject: '{{joueur}} a quitté votre partie',
      heading: 'Un joueur a quitté votre partie',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{joueur}}</strong> a quitté votre partie ouverte. {{phrase_places}}</p>',
      ctaLabel: 'Voir la partie',
    },
    infoRows: terrainRows,
  },

  'open_match.proposed': {
    type: 'open_match.proposed', group: 'parties',
    title: 'Partie — proposée à votre niveau',
    description: "Aux membres opt-in « à mon niveau » dont le niveau correspond.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'niveau', label: 'Fourchette de niveau', sample: 'Niveau 2 à 5' },
      { key: 'phrase_places', label: 'Places restantes (auto)', sample: 'Il reste 2 places.' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/parties' },
    ],
    defaults: {
      subject: 'Une partie à votre niveau — {{club}}',
      heading: 'Une partie pour vous ! 🎾',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Une partie ouverte correspond à votre niveau et cherche des joueurs. {{phrase_places}}</p>',
      ctaLabel: 'Voir la partie',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Niveau', v.niveau), row('Club', v.club)],
  },

  'open_match.alert': {
    type: 'open_match.alert', group: 'parties',
    title: 'Partie — alerte horaire',
    description: 'Au joueur ayant créé une alerte, quand une partie correspond à son créneau.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'jeudi 16 juillet 2026 · 18h30 → 20h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'niveau', label: 'Fourchette de niveau', sample: 'Niveau 2 à 5' },
      { key: 'phrase_places', label: 'Places restantes (auto)', sample: 'Il reste 2 places.' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/parties/1' },
    ],
    defaults: {
      subject: 'Une partie pour ton alerte — {{club}}',
      heading: 'Ça joue à ton créneau ! 🔔',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Une partie ouverte correspond à ton alerte et cherche des joueurs. {{phrase_places}}</p>',
      ctaLabel: 'Voir la partie',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Niveau', v.niveau), row('Club', v.club)],
  },

  // ----------------------------------------------------------- Réservations
  // ⚠️ Le seul email que TOUT joueur attend d'un site de réservation — et le seul écrit qui
  // lui reste de son créneau. Il a manqué jusqu'au 2026-08-10 : l'annulation, le déplacement
  // et le remboursement avaient chacun le leur, la confirmation non.
  'reservation.confirmed': {
    type: 'reservation.confirmed', group: 'reservations',
    title: 'Réservation confirmée',
    description: 'Au joueur (et à ses partenaires) quand une réservation de terrain est confirmée.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Terrain 2' },
      { key: 'date', label: 'Date', sample: 'mercredi 1 juillet 2026 · 12h00 → 13h30' },
      { key: 'prix', label: 'Prix total', sample: '25 €' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Réservation confirmée — {{date}}',
      heading: 'C\'est réservé ! 🎾',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Votre terrain est réservé. Vous retrouvez ce créneau — et pouvez l\'annuler ou inviter des joueurs — depuis vos réservations.</p>',
      ctaLabel: 'Voir ma réservation',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Prix', v.prix), row('Club', v.club)],
  },

  'access.code': {
    type: 'access.code', group: 'reservations',
    title: 'Code de la porte',
    description: 'Aux joueurs de la réservation, quand le club ouvre sa porte avec un code.',
    hasCta: true,
    // Sans le code, cet email ne sert à rien : le club ne peut pas l'enlever de son texte.
    requiredVars: ['code'],
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'code', label: 'Code de la porte', sample: '4821' },
      { key: 'validite', label: 'Heures où il ouvre', sample: 'de 11h45 à 13h40' },
      { key: 'terrain', label: 'Terrain', sample: 'Terrain 2' },
      { key: 'date', label: 'Date', sample: 'mercredi 1 juillet 2026 · 12h00 → 13h30' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Votre code d\'accès : {{date}}',
      heading: 'Votre code d\'accès',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Tapez <strong>{{code}}</strong> sur le clavier de la porte. Il ouvre {{validite}}.</p>',
      ctaLabel: 'Voir ma réservation',
    },
    infoRows: (v) => [row('Code', v.code), row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Club', v.club)],
  },

  'reservation.rescheduled': {
    type: 'reservation.rescheduled', group: 'reservations',
    title: 'Réservation déplacée par le club',
    description: 'Aux joueurs de la réservation, quand le club change son terrain ou son horaire.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Nouveau terrain', sample: 'Terrain 2' },
      { key: 'date', label: 'Nouvelle date', sample: 'mercredi 1 juillet 2026 · 12h00 → 13h30' },
      { key: 'ancienne_date', label: 'Ancienne date', sample: 'mardi 30 juin 2026 · 18h00 → 19h30' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Réservation déplacée — {{date}}',
      heading: 'Votre réservation a été déplacée',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Votre club a déplacé votre réservation. Voici votre nouveau créneau. S\'il ne vous convient pas, contactez votre club.</p>',
      ctaLabel: 'Voir ma réservation',
    },
    infoRows: (v) => [
      row(v.terrain_label || 'Terrain', v.terrain), row('Nouvelle date', v.date),
      ...(v.ancienne_date ? [row('Ancienne date', v.ancienne_date)] : []), row('Club', v.club),
    ],
  },

  'reservation.cancelled': {
    type: 'reservation.cancelled', group: 'reservations',
    title: 'Réservation annulée',
    description: 'Aux joueurs de la réservation, quand le club l\'annule — et aux partenaires, quand c\'est l\'organisateur.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Terrain 2' },
      { key: 'date', label: 'Date', sample: 'mercredi 1 juillet 2026 · 12h00 → 13h30' },
      { key: 'phrase_par', label: 'Qui a annulé', sample: 'Votre club a annulé votre réservation.' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Réservation annulée — {{date}}',
      heading: 'Votre réservation est annulée',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>{{phrase_par}}</p><p>Le créneau ci-dessous n\'est plus à vous.</p>',
      ctaLabel: 'Voir mes réservations',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Club', v.club)],
  },

  'slot.alert': {
    type: 'slot.alert', group: 'reservations',
    title: 'Créneau — un terrain s\'est libéré',
    description: 'Au joueur ayant créé une alerte de créneau, quand une réservation est annulée sur sa fenêtre.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Terrain 2' },
      { key: 'date', label: 'Date', sample: 'jeudi 13 août 2026 · 19h00 → 20h30' },
      { key: 'prix', label: 'Prix du créneau', sample: '25 €' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'phrase_autres', label: 'Autres créneaux libérés (auto)', sample: 'Deux autres créneaux se sont libérés en même temps.' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/reserver' },
    ],
    defaults: {
      subject: 'Un créneau s\'est libéré — {{club}}',
      heading: 'Un terrain vient de se libérer ! 🎾',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Une réservation vient d\'être annulée sur le créneau que vous surveillez. {{phrase_autres}}</p><p>Premier arrivé, premier servi.</p>',
      ctaLabel: 'Réserver ce créneau',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Prix', v.prix), row('Club', v.club)],
  },

  'open_match.message': {
    type: 'open_match.message', group: 'parties',
    title: 'Partie — nouveau message (chat)',
    description: 'Aux membres du chat absents quand un message est posté.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'auteur', label: 'Auteur du message', sample: 'Camille Durand' },
      { key: 'message', label: 'Extrait du message', sample: 'On se retrouve à 17h45 ?' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/parties' },
    ],
    defaults: {
      subject: 'Nouveau message — {{terrain}}',
      heading: 'Nouveau message dans votre partie 💬',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Un nouveau message a été posté dans votre partie :</p><blockquote><strong>{{auteur}}</strong> : {{message}}</blockquote>',
      ctaLabel: 'Voir la discussion',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Club', v.club)],
  },

  'group_chat.message': {
    type: 'group_chat.message', group: 'inscriptions',
    title: 'Groupe de discussion — nouveau message',
    description: 'Aux membres du groupe (tournoi/event) absents quand un message est posté.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'auteur', label: 'Auteur du message', sample: 'Camille Durand' },
      { key: 'message', label: 'Extrait du message', sample: 'RDV à 9h devant le club !' },
      { key: 'objet', label: 'Tournoi/event', sample: 'Open de Printemps' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/tournois/xxx' },
    ],
    defaults: {
      subject: 'Nouveau message — {{objet}}',
      heading: 'Nouveau message dans le groupe 💬',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Un nouveau message a été posté dans le groupe de discussion de « {{objet}} » :</p><blockquote><strong>{{auteur}}</strong> : {{message}}</blockquote>',
      ctaLabel: 'Voir la discussion',
    },
    infoRows: (v) => [row('Tournoi/event', v.objet), row('Club', v.club)],
  },

  // ------------------------------------------------------------- Messagerie
  'dm.message': {
    type: 'dm.message', group: 'messages',
    title: 'Message privé reçu',
    description: 'Au destinataire absent quand un message privé arrive (1 email par rafale de messages).',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'auteur', label: 'Auteur du message', sample: 'Camille Durand' },
      { key: 'message', label: 'Extrait du message', sample: 'On se fait un match samedi ?' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/messages' },
    ],
    defaults: {
      subject: 'Nouveau message de {{auteur}}',
      heading: 'Nouveau message privé 💬',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Vous avez reçu un message privé :</p><blockquote><strong>{{auteur}}</strong> : {{message}}</blockquote>',
      ctaLabel: 'Répondre',
    },
    infoRows: (v) => [row('Club', v.club)],
  },

  // ---------------------------------------------------------------- Matchs
  'match.pending_confirmation': {
    type: 'match.pending_confirmation', group: 'matchs',
    title: 'Match — confirme le résultat',
    description: 'Aux 3 autres joueurs quand un résultat est saisi.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'auteur', label: 'Auteur de la saisie', sample: 'Camille Durand' },
      { key: 'score', label: 'Score', sample: '6-4 / 6-3' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/matches' },
    ],
    defaults: {
      subject: 'Confirme le résultat de ton match',
      heading: 'Résultat en attente de confirmation',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{auteur}}</strong> a saisi le résultat de votre match : <strong>{{score}}</strong>. Confirmez-le, ou proposez un autre score, depuis votre espace.</p>',
      ctaLabel: 'Voir mes matchs',
    },
  },

  'match.comment': {
    type: 'match.comment', group: 'matchs',
    title: 'Match — message sur le score',
    description: 'Aux autres joueurs à chaque message dans la discussion d’un match.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'auteur', label: 'Auteur', sample: 'Camille Durand' },
      { key: 'score', label: 'Score', sample: '6-4 / 6-3' },
      { key: 'extrait', label: 'Message', sample: 'D’accord, on valide alors.' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/matches' },
    ],
    defaults: {
      subject: 'Nouveau message sur votre match',
      heading: 'Nouveau message',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{auteur}}</strong> a écrit à propos du score (<strong>{{score}}</strong>) :</p><blockquote>{{extrait}}</blockquote>',
      ctaLabel: 'Voir la discussion',
    },
  },

  // -------------------------------------------------------------- Paiement
  'payment.refunded': {
    type: 'payment.refunded', group: 'paiement',
    title: 'Remboursement',
    description: "Au joueur quand sa réservation annulée est remboursée.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marie' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'montant', label: 'Montant remboursé', sample: '20,00 €' },
      { key: 'support_solde', label: 'Mention solde (auto)', sample: ' recrédité sur votre solde (carnet / porte-monnaie)' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Remboursement de votre réservation — {{club}}',
      heading: 'Réservation remboursée 💶',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Votre réservation annulée a été remboursée : <strong>{{montant}}</strong>{{support_solde}}.</p>',
      ctaLabel: 'Voir mes réservations',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Club', v.club), row('Remboursé', v.montant)],
  },

  'payment.no_show_charged': {
    type: 'payment.no_show_charged', group: 'paiement',
    title: 'Débit pour absence (no-show)',
    description: "Au joueur quand le club le débite pour une réservation non honorée.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom', sample: 'Marc' },
      { key: 'terrain', label: 'Terrain', sample: 'Court 2' },
      { key: 'date', label: 'Date', sample: 'samedi 5 juillet 2026 à 18h00' },
      { key: 'club', label: 'Club', sample: 'Padel Arena Paris' },
      { key: 'montant', label: 'Montant débité', sample: '25,00 €' },
      { key: 'lien', label: 'Lien', sample: 'https://club.palova.fr/me/reservations' },
    ],
    defaults: {
      subject: 'Débit pour absence non signalée — {{club}}',
      heading: 'Réservation non honorée',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Vous ne vous êtes pas présenté·e à votre réservation du {{date}} sans prévenir le club. Un débit de <strong>{{montant}}</strong> a été appliqué sur votre carte enregistrée, conformément à la politique du club.</p>',
      ctaLabel: 'Voir mes réservations',
    },
    infoRows: (v) => [row(v.terrain_label || 'Terrain', v.terrain), row('Date', v.date), row('Club', v.club), row('Débité', v.montant)],
  },

  'registration.deadline_reminder': {
    type: 'registration.deadline_reminder', group: 'inscriptions',
    title: "Rappel — clôture des inscriptions",
    description: "Aux inscrits confirmés, la veille de la date limite d'inscription (changer de coéquipier, annuler).",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: "Nom de l'activité", sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: "Référence (le tournoi / l'événement)", sample: 'le tournoi' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'date_limite', label: "Date limite d'inscription", sample: 'mardi 30 juin 2026 à 23h59' },
      { key: 'coequipier', label: 'Coéquipier (tournoi, sinon vide)', sample: 'Lucas Martin' },
      { key: 'phrase_coequipier', label: 'Phrase coéquipier (auto)', sample: ' Vous êtes inscrit·e en binôme avec Lucas Martin.' },
      { key: 'lien', label: "Lien vers l'activité", sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: 'Dernier délai pour {{activite}}',
      heading: '⏰ La clôture des inscriptions approche',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>La date limite pour modifier ton inscription (changer de coéquipier, annuler) à <strong>{{activite}}</strong> est <strong>demain, le {{date_limite}}</strong>.{{phrase_coequipier}}</p>',
      ctaLabel: 'Voir {{ref_activite}}',
    },
    infoRows: (v) => [
      row('Date limite', v.date_limite),
      row('Club', v.club),
      ...(v.coequipier ? [row('Coéquipier', v.coequipier)] : []),
    ],
  },

  'registration.upcoming_reminder': {
    type: 'registration.upcoming_reminder', group: 'inscriptions',
    title: 'Rappel — jour J',
    description: "Aux inscrits confirmés, la veille (J-1) et 2h avant (H-2) le début de l'activité.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: "Nom de l'activité", sample: 'Tournoi P100 du dimanche' },
      { key: 'ref_activite', label: "Référence (le tournoi / l'événement)", sample: 'le tournoi' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date et heure de début', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'delai', label: 'Délai avant le début (auto)', sample: 'demain' },
      { key: 'coequipier', label: 'Coéquipier (tournoi, sinon vide)', sample: 'Lucas Martin' },
      { key: 'phrase_coequipier', label: 'Phrase coéquipier (auto)', sample: ' Vous êtes inscrit·e en binôme avec Lucas Martin.' },
      { key: 'lien', label: "Lien vers l'activité", sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: '{{activite}}, c\'est {{delai}} !',
      heading: '🎾 Rappel',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{activite}}</strong>, c’est {{delai}} — rendez-vous le {{date}}.{{phrase_coequipier}}</p>',
      ctaLabel: 'Voir {{ref_activite}}',
    },
    infoRows: (v) => [
      row('Date', v.date),
      row('Club', v.club),
      ...(v.coequipier ? [row('Coéquipier', v.coequipier)] : []),
    ],
  },

  'registration.convocation': {
    type: 'registration.convocation', group: 'inscriptions',
    title: 'Convocation à un tournoi',
    description: "Aux deux joueurs d'une paire, quand le juge-arbitre envoie les convocations ou change leur heure.",
    hasCta: true,
    // Une convocation sans son heure ne sert à rien : le club ne peut pas l'effacer du mail.
    requiredVars: ['heure'],
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: 'Nom du tournoi', sample: 'Tournoi P100 du dimanche' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'objet', label: 'Convocation ou Nouvel horaire (auto)', sample: 'Convocation' },
      { key: 'date', label: 'Jour du premier match', sample: 'dimanche 6 juillet 2026' },
      { key: 'heure', label: 'Heure du premier match', sample: '14h00' },
      { key: 'avance', label: "Minutes d'avance demandées", sample: '10' },
      { key: 'adresse', label: 'Adresse du club', sample: '12 rue du Padel, Paris' },
      { key: 'coequipier', label: 'Coéquipier', sample: 'Lucas Martin' },
      { key: 'phrase_transmettre', label: 'Coéquipier sans mail (auto, sinon vide)', sample: " Lucas Martin n'a pas d'adresse mail enregistrée : pensez à lui transmettre cet horaire." },
      { key: 'contact', label: 'Contact du juge-arbitre (sinon vide)', sample: 'Camille Durand · 06 00 00 00 00' },
      { key: 'lien', label: 'Lien vers le tournoi', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: '{{objet}} : {{activite}}, {{heure}}',
      heading: '{{objet}}',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Pour <strong>{{activite}}</strong>, votre premier match est prévu le {{date}} à <strong>{{heure}}</strong>. Merci d’arriver {{avance}} minutes en avance.{{phrase_transmettre}}</p>',
      ctaLabel: 'Voir mon horaire',
      footerNote: 'Cet horaire peut changer en cas de désistement : vérifiez-le sur la page du tournoi avant de partir.',
    },
    infoRows: (v) => [
      row('Heure', v.heure),
      row('Date', v.date),
      row('Lieu', v.club),
      ...(v.adresse ? [row('Adresse', v.adresse)] : []),
      row('Coéquipier', v.coequipier),
      ...(v.contact ? [row('Juge-arbitre', v.contact)] : []),
    ],
  },

  'registration.participation_request': {
    type: 'registration.participation_request', group: 'inscriptions',
    title: 'Vous venez toujours ?',
    description: "Aux deux joueurs d'une paire, 6 jours avant le tournoi, puis 3 jours avant sans réponse.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: 'Nom du tournoi', sample: 'Tournoi P100 du dimanche' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'question', label: 'Question ou relance (auto)', sample: 'vous venez toujours ?' },
      { key: 'date', label: 'Date du tournoi', sample: 'dimanche 6 juillet 2026 à 9h00' },
      { key: 'adresse', label: 'Adresse du club', sample: '12 rue du Padel, Paris' },
      { key: 'coequipier', label: 'Coéquipier', sample: 'Lucas Martin' },
      { key: 'phrase_empechement', label: 'Que faire en cas d’empêchement (auto)', sample: 'Un empêchement ? Dites-le au même endroit, le juge-arbitre sera prévenu.' },
      { key: 'contact', label: 'Contact du juge-arbitre (sinon vide)', sample: 'Camille Durand · 06 00 00 00 00' },
      { key: 'lien', label: 'Lien vers le tournoi', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: '{{activite}} : {{question}}',
      heading: 'On compte sur vous ?',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Le tournoi <strong>{{activite}}</strong> approche. Dites-nous si vous serez là avec {{coequipier}} : une seule réponse suffit pour vous deux.</p><p>{{phrase_empechement}}</p>',
      ctaLabel: 'Répondre',
    },
    infoRows: (v) => [row('Date', v.date), row('Lieu', v.club), ...(v.adresse ? [row('Adresse', v.adresse)] : []), row('Coéquipier', v.coequipier), ...(v.contact ? [row('Juge-arbitre', v.contact)] : [])],
  },
  'registration.partner_changed': {
    type: 'registration.partner_changed', group: 'inscriptions',
    title: 'Changement de coéquipier',
    description: 'Au joueur qui reste, quand le juge-arbitre remplace son coéquipier.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: 'Nom du tournoi', sample: 'Tournoi P100 du dimanche' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'ancien', label: 'Joueur qui ne joue plus', sample: 'Paul Petit' },
      { key: 'date', label: 'Date du tournoi', sample: 'dimanche 6 juillet 2026 à 9h00' },
      { key: 'adresse', label: 'Adresse du club', sample: '12 rue du Padel, Paris' },
      { key: 'coequipier', label: 'Coéquipier', sample: 'Lucas Martin' },
      { key: 'contact', label: 'Contact du juge-arbitre (sinon vide)', sample: 'Camille Durand · 06 00 00 00 00' },
      { key: 'lien', label: 'Lien vers le tournoi', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: '{{activite}} : vous jouerez avec {{coequipier}}',
      heading: 'Nouveau coéquipier',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>{{ancien}} ne participera pas à <strong>{{activite}}</strong>. Votre place est conservée : vous faites maintenant équipe avec <strong>{{coequipier}}</strong>.</p>',
      ctaLabel: 'Voir mon inscription',
      footerNote: 'Un souci avec ce changement ? Parlez-en au juge-arbitre ou au club.',
    },
    infoRows: (v) => [row('Date', v.date), row('Lieu', v.club), ...(v.adresse ? [row('Adresse', v.adresse)] : []), row('Coéquipier', v.coequipier), ...(v.contact ? [row('Juge-arbitre', v.contact)] : [])],
  },
  'registration.replaced': {
    type: 'registration.replaced', group: 'inscriptions',
    title: 'Joueur remplacé',
    description: 'Au joueur qui ne joue plus, quand le club, le juge-arbitre ou son coéquipier l’a remplacé.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: 'Nom du tournoi', sample: 'Tournoi P100 du dimanche' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Date du tournoi', sample: 'dimanche 6 juillet 2026 à 9h00' },
      { key: 'coequipier', label: 'Ancien coéquipier', sample: 'Lucas Martin' },
      { key: 'raison', label: 'Qui a fait le changement (auto)', sample: 'Lucas Martin a choisi un autre coéquipier' },
      { key: 'lien', label: 'Lien vers le tournoi', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: '{{activite}} : vous avez été remplacé·e',
      heading: 'Vous avez été remplacé·e',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>{{raison}} pour <strong>{{activite}}</strong>. Vous n’êtes donc plus inscrit·e à ce tournoi.</p>',
      ctaLabel: 'Voir le tournoi',
      footerNote: 'Vous n’étiez pas au courant ? Parlez-en au club.',
    },
    infoRows: (v) => [row('Date', v.date), row('Club', v.club)],
  },
  'registration.tournament_moved': {
    type: 'registration.tournament_moved', group: 'inscriptions',
    title: 'Tournoi déplacé',
    description: "À tous les inscrits, quand le club change la date ou l'heure de début du tournoi.",
    hasCta: true,
    requiredVars: ['date'],
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'activite', label: 'Nom du tournoi', sample: 'Tournoi P100 du dimanche' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'date', label: 'Nouvelle date', sample: 'dimanche 6 juillet 2026 à 14h00' },
      { key: 'ancienne_date', label: 'Ancienne date', sample: 'dimanche 6 juillet 2026 à 9h00' },
      { key: 'phrase_convocation', label: 'Convocation ou liste d’attente (auto)', sample: "Si vous aviez déjà reçu une heure de convocation, elle n'est plus valable : attendez la nouvelle." },
      { key: 'adresse', label: 'Adresse du club', sample: '12 rue du Padel, Paris' },
      { key: 'coequipier', label: 'Coéquipier', sample: 'Lucas Martin' },
      { key: 'contact', label: 'Contact du juge-arbitre (sinon vide)', sample: 'Camille Durand · 06 00 00 00 00' },
      { key: 'lien', label: 'Lien vers le tournoi', sample: 'https://club.palova.fr/tournois/1' },
    ],
    defaults: {
      subject: '{{activite}} change d’horaire : {{date}}',
      heading: 'Le tournoi change d’horaire',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{activite}}</strong> aura lieu le <strong>{{date}}</strong>, et non plus le {{ancienne_date}}.</p><p>{{phrase_convocation}}</p>',
      ctaLabel: 'Voir le tournoi',
      footerNote: 'Cette date ne vous convient pas ? Dites-le depuis la page du tournoi, ou parlez-en au club.',
    },
    infoRows: (v) => [row('Nouvelle date', v.date), row('Lieu', v.club), ...(v.adresse ? [row('Adresse', v.adresse)] : []), row('Coéquipier', v.coequipier), ...(v.contact ? [row('Juge-arbitre', v.contact)] : [])],
  },
  'organizer.participation_declined': {
    type: 'organizer.participation_declined', group: 'organisateur',
    title: 'Organisateur — une paire ne vient pas',
    description: "Au juge-arbitre du tournoi (ou à l'équipe du club), quand une paire annonce son absence.",
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'joueurs', label: 'Joueurs de la paire', sample: 'Lucas Martin & Marie Dubois' },
      { key: 'activite', label: 'Nom du tournoi', sample: 'Tournoi P100 du dimanche' },
      { key: 'date', label: 'Date du tournoi', sample: 'dimanche 6 juillet 2026 à 9h00' },
      { key: 'lien', label: 'Lien vers la gestion du tournoi', sample: 'https://club.palova.fr/me/refereeing/1' },
    ],
    defaults: {
      subject: '{{joueurs}} ne viendront pas : {{activite}}',
      heading: 'Une paire se retire',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p><strong>{{joueurs}}</strong> ne pourront pas jouer <strong>{{activite}}</strong>. Leur inscription est toujours en place : à vous de les remplacer ou de libérer la place.</p>',
      ctaLabel: 'Gérer les paires',
    },
    infoRows: (v) => [row('Paire', v.joueurs), row('Tournoi', v.activite), row('Date', v.date)],
  },

  // ----------------------------------------------------------- Abonnements
  'subscription.renewal_notice': {
    type: 'subscription.renewal_notice', group: 'abonnements',
    title: 'Avis de reconduction d’abonnement',
    description: "À l'abonné, deux mois avant la reconduction tacite. Obligatoire (art. L215-1) : faute d'avis, l'abonné peut résilier à tout moment.",
    hasCta: true,
    // La date limite de refus est LA mention qui donne sa valeur à l'avis : sans elle,
    // l'abonné ne sait pas jusqu'à quand il peut sortir, et l'engagement tombe.
    requiredVars: ['date_limite_refus'],
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'offre', label: "Nom de l'offre", sample: 'Padel illimité' },
      { key: 'club', label: 'Nom du club', sample: 'Padel Arena Paris' },
      { key: 'date_reconduction', label: 'Date de reconduction', sample: 'mardi 1 septembre 2026 à 00h00' },
      { key: 'date_limite_refus', label: 'Date limite pour refuser la reconduction', sample: 'lundi 31 août 2026 à 00h00' },
      { key: 'prix_periode', label: 'Prix de la prochaine période', sample: '30,00 €' },
      { key: 'lien', label: "Lien vers l'écran d'arrêt", sample: 'https://club.palova.fr/me/abonnements' },
    ],
    defaults: {
      subject: 'Votre abonnement {{offre}} sera reconduit le {{date_reconduction}}',
      heading: 'Reconduction de votre abonnement',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Votre abonnement <strong>{{offre}}</strong> au club {{club}} sera reconduit le {{date_reconduction}} pour {{prix_periode}}.</p><p>Si vous ne souhaitez pas le reconduire, vous pouvez y mettre fin jusqu’au <strong>{{date_limite_refus}}</strong>, sans frais.</p>',
      ctaLabel: 'Gérer mon abonnement',
    },
    infoRows: (v) => [
      row('Reconduction le', v.date_reconduction),
      row('À refuser avant le', v.date_limite_refus),
      row('Montant', v.prix_periode),
      row('Club', v.club),
    ],
  },

  // ----------------------------------------------------------- Pré-inscriptions
  // Une DEMANDE d'offre, payée ensuite au comptoir (preRegistration.service).
  'preregistration.new': {
    type: 'preregistration.new', group: 'abonnements',
    title: 'Nouvelle pré-inscription (au club)',
    description: "Au club, à chaque demande d'un joueur — seulement si l'option est allumée dans Réglages › Encaissement.",
    hasCta: true,
    vars: [
      { key: 'joueur', label: 'Nom du joueur', sample: 'Marie Dupont' },
      { key: 'offre', label: "Nom de l'offre", sample: 'Adhésion famille' },
      { key: 'commentaire', label: 'Commentaire du joueur', sample: 'Pour Léa et Tom' },
      { key: 'club', label: 'Nom du club', sample: 'Tennis Club Exemple' },
      { key: 'lien', label: 'Lien vers les demandes', sample: 'https://club.palova.fr/admin/members#pre-inscriptions' },
    ],
    defaults: {
      subject: 'Nouvelle pré-inscription : {{joueur}} — {{offre}}',
      heading: 'Nouvelle pré-inscription',
      bodyHtml: '<p><strong>{{joueur}}</strong> demande l’offre <strong>{{offre}}</strong>.</p><p>{{commentaire}}</p>',
      ctaLabel: 'Voir la demande',
    },
    infoRows: (v) => [row('Joueur', v.joueur), row('Offre', v.offre)],
  },
  'preregistration.accepted': {
    type: 'preregistration.accepted', group: 'abonnements',
    title: 'Pré-inscription acceptée',
    description: 'Au joueur, quand le club accepte sa demande.',
    hasCta: true,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'offre', label: "Nom de l'offre", sample: 'Adhésion famille' },
      { key: 'prix', label: 'Prix à régler', sample: '190,00 €' },
      { key: 'club', label: 'Nom du club', sample: 'Tennis Club Exemple' },
      { key: 'lien', label: 'Lien vers le club', sample: 'https://club.palova.fr/club' },
    ],
    defaults: {
      subject: 'Votre demande « {{offre}} » est acceptée',
      heading: 'Demande acceptée',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Le club {{club}} a accepté votre demande pour <strong>{{offre}}</strong>. Il vous reste à régler {{prix}} à l’accueil du club.</p>',
      ctaLabel: 'Voir le club',
    },
    infoRows: (v) => [row('Offre', v.offre), row('À régler au club', v.prix), row('Club', v.club)],
  },
  'preregistration.refused': {
    type: 'preregistration.refused', group: 'abonnements',
    title: 'Pré-inscription refusée',
    description: "Au joueur, quand le club refuse sa demande (avec son mot, s'il en a laissé un).",
    hasCta: false,
    vars: [
      { key: 'prenom', label: 'Prénom du destinataire', sample: 'Marie' },
      { key: 'offre', label: "Nom de l'offre", sample: 'Adhésion famille' },
      { key: 'mot_du_club', label: 'Mot du club', sample: 'Nous sommes complets cette saison.' },
      { key: 'club', label: 'Nom du club', sample: 'Tennis Club Exemple' },
    ],
    defaults: {
      subject: 'Votre demande « {{offre}} »',
      heading: 'Demande non retenue',
      bodyHtml: '<p>Bonjour {{prenom}},</p><p>Le club {{club}} n’a pas pu donner suite à votre demande pour <strong>{{offre}}</strong>.</p><p>{{mot_du_club}}</p>',
    },
    infoRows: (v) => [row('Offre', v.offre), row('Club', v.club)],
  },
};

/** Surcharge club minimale (sous-ensemble du modèle ClubEmailTemplate). */
export interface EmailOverride {
  subject: string; heading: string; bodyHtml: string;
  ctaLabel: string | null; footerNote: string | null;
}

export interface BuiltEmail { subject: string; html: string; text: string; }

/** Convertit du HTML en texte brut : balises de bloc → saut de ligne, autres balises retirées. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*(p|li|h2|h3|blockquote|ul|ol)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function buildText(textBody: string, infoRows: InfoRow[], ctaLabel: string | undefined, ctaUrl: string | undefined, footerNote: string | undefined): string {
  const lines = [textBody, ''];
  for (const r of infoRows) lines.push(`${r.label} : ${r.value}`);
  if (ctaLabel && ctaUrl) { lines.push('', `${ctaLabel} : ${ctaUrl}`); }
  if (footerNote) { lines.push('', footerNote); }
  return lines.filter((l, i) => !(l === '' && lines[i - 1] === '')).join('\n').trim();
}

/**
 * Construit un email club : surcharge si fournie, sinon défaut du registre.
 * Le corps PAR DÉFAUT est de confiance (non assaini, styles préservés) ; le corps
 * PERSONNALISÉ est assaini. Les valeurs de variables sont HTML-échappées dans le corps.
 */
export function renderClubEmail(
  type: string,
  vars: Record<string, string>,
  brand: Brand,
  override?: EmailOverride | null,
): BuiltEmail {
  const def = EMAIL_DEFS[type];
  if (!def) throw new Error('EMAIL_TYPE_UNKNOWN');

  const usingCustomBody = override?.bodyHtml != null;
  const subjectTpl = override?.subject ?? def.defaults.subject;
  const headingTpl = override?.heading ?? def.defaults.heading;
  const bodyTpl = override?.bodyHtml ?? def.defaults.bodyHtml;
  const ctaTpl = (override?.ctaLabel ?? def.defaults.ctaLabel) || undefined;
  const footerTpl = (override?.footerNote ?? def.defaults.footerNote) || '';

  const subject = substituteText(subjectTpl, vars);
  const heading = substituteText(headingTpl, vars);
  const substitutedBody = substituteHtml(bodyTpl, vars);
  const introHtml = usingCustomBody ? sanitizeBodyHtml(substitutedBody) : substitutedBody;
  // Texte brut dérivé du gabarit substitué AVEC valeurs brutes (non échappées) :
  // évite les entités HTML (&amp;) et fusionne pas les paragraphes (sauts de ligne).
  const textBody = htmlToText(substituteText(bodyTpl, vars));
  const ctaLabel = ctaTpl ? substituteText(ctaTpl, vars) : undefined;
  const footerNote = substituteText(footerTpl, vars) || undefined;
  const infoRows = def.infoRows ? def.infoRows(vars) : [];
  const ctaUrl = def.hasCta ? vars.lien : undefined;

  const accent = brand.accentColor || PALOVA_BRAND.accentColor;
  const decoratedIntro = decorateBodyHtml(introHtml, accent);
  // « Ajouter à mon agenda » : dès que l'envoi fournit ses liens (`agendaVars`), sans rien à
  // écrire dans le gabarit — un club qui a personnalisé son texte les a donc aussi.
  const links = vars.agenda_google && vars.agenda_ics
    ? { label: 'Ajouter à mon agenda :', items: [{ label: 'Google', url: vars.agenda_google }, { label: 'iPhone, Outlook et autres', url: vars.agenda_ics }] }
    : undefined;
  const html = renderLayout({ brand, preheader: subject, heading, introHtml: decoratedIntro, infoRows, ctaLabel, ctaUrl, footerNote, links });
  const text = buildText(textBody, infoRows, ctaLabel, ctaUrl, footerNote)
    + (links ? `\n\n${links.label}\n${links.items.map((l) => `${l.label} : ${l.url}`).join('\n')}` : '');
  return { subject, html, text };
}

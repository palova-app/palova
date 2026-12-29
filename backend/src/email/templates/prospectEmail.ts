import { PLATFORM_FEE_PER_PLACE_CENTS } from '../../services/caisse/platformFee';
import { greetingLine } from './greeting';
import { deClub } from './clubArticle';

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Le mobile du fondateur. ⚠️ VIDE = la ligne n'est pas rendue du tout : un gabarit visible
 * (« 06 XX ») dans une lettre envoyée à 40 clubs par jour est pire que pas de numéro.
 * ⚠️ Un gérant de club RAPPELLE, il n'écrit pas — c'est la ligne qui fait le plus de retours.
 */
export const CONTACT_PHONE = '06 39 98 00 01';

/** `06 39 98 00 01` → `+33639980001` : un lien `tel:` doit être international pour être appelable. */
export const telHref = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('0') ? `+33${digits.slice(1)}` : `+${digits}`;
};

/**
 * Retire les commentaires HTML avant l'envoi.
 *
 * ⚠️ Ils sont écrits pour le mainteneur, pas pour le prospect : le gabarit en porte une dizaine,
 * qui nomment des décisions internes, des dates et des tests. Un destinataire qui affiche la
 * source les lit — et ça ressemble exactement à ce qu'Emil a signalé le 2026-09-12 (« on voit trop
 * que c'est de l'IA »). Ils pèsent en plus ~2 ko par envoi, 40 fois par jour.
 *
 * ⚠️ Les commentaires conditionnels Outlook (`<!--[if mso]>`) sont PRÉSERVÉS : ce sont des
 * instructions de rendu, pas des notes. Le gabarit n'en a aucun aujourd'hui, mais en retirer un
 * le jour où on en ajoutera casserait la mise en page sur Outlook, en silence.
 */
export const stripHtmlComments = (html: string) => html.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');

/**
 * La signature des trois lettres de prospection.
 *
 * ⚠️ LA MARQUE, ET RIEN D'AUTRE (décision d'Emil, 2026-09-22, en deux temps : le nom de famille
 * d'abord, puis le prénom) : la lettre part à des dizaines de clubs par jour, l'identité du
 * fondateur n'a pas à s'y retrouver. ⚠️ Ne pas la « réchauffer » en « L'équipe Palova » : c'est
 * un « nous » d'agence, et personne n'y croit dans une lettre écrite à la première personne.
 * ⚠️ Le CORPS dit « nous », jamais « je » (2026-12-28 : la lettre « ouverture » en gardait un).
 *
 * ⚠️ Cette constante part DANS DU HTML ET DANS DU TEXTE NU : elle doit rester sans accent, ou
 * l'entité (`&egrave;`) s'écrirait telle quelle dans la version texte.
 *
 * ⚠️ L'identification exigée par la LCEN ne repose donc plus sur une personne mais sur
 * `LEGAL_LINE` (l'éditeur, sa forme juridique, son SIRET) + le téléphone + l'adresse email :
 * ces trois-là ne s'allègent jamais « pour faire plus court ».
 */
export const SENDER_NAME = 'Palova';

/** Les pages de Palova sur les réseaux, en pied des deux lettres (Emil, 2026-09-24). */
export const FACEBOOK_URL = 'https://www.facebook.com/profile.php?id=61594311737490';
export const LINKEDIN_URL = 'https://www.linkedin.com/feed/update/urn:li:activity:7508608560054902785';
export const INSTAGRAM_URL = 'https://www.instagram.com/palova.fr/';

/**
 * La page vitrine `/pour-les-clubs`, CODE COMPRIS : elle est bâtie sur le lien plateforme codé,
 * pour que la visite compte au prospect et que le cookie d'invitation soit posé comme ailleurs.
 */
export const clubsPageUrl = (platformUrl: string) => platformUrl.replace('/?c=', '/pour-les-clubs?c=');
export const LEGAL_LINE =
  'Palova est &eacute;dit&eacute; en France par Exemple Studio (entreprise individuelle, SIRET 123&nbsp;456&nbsp;789&nbsp;00014). '
  + 'Donn&eacute;es h&eacute;berg&eacute;es en Europe, conformes au RGPD.';

// ⚠️ MODÈLE GRATUIT (2026-11-29) : Palova est gratuit pour le club, plus de paliers ni d'offre
// « clubs fondateurs ». La ligne dit AUSSI, honnêtement, que le joueur qui paie en ligne règle un
// petit frais : un gérant qui le découvre après coup se sentirait trompé. Le montant est DÉRIVÉ
// de `platformFee.ts`, jamais recopié. ⚠️ Jamais « aucune commission » (test de garde).
const feeEuro = (PLATFORM_FEE_PER_PLACE_CENTS / 100).toFixed(2).replace('.', ',');
export const PRICE_LINE_TEXT = 'Palova est gratuit pour votre club, sans abonnement ni engagement. '
  + `Au comptoir, 0 € pour tous ; en ligne, le joueur ajoute ${feeEuro} € par place.`;

/**
 * ⚠️ PARTAGÉ AVEC LA VARIANTE COURTE (`prospectShortEmail.ts`), et c'est délibéré : le test des
 * deux lettres ne fait varier QUE la forme. Deux objets différents, et un écart de résultat ne
 * dirait plus lequel des deux a joué.
 */
// ⚠️ MODÈLE GRATUIT (Emil, 2026-11-29) : l'objet dit le prix, parce que le prix EST l'argument.
// 36 caractères : il tient presque entier avant la coupe d'un téléphone (~35).
export const PROSPECT_SUBJECT = 'Votre logiciel de club, 0 € par mois';

// Les trois lettres (longue, courte, relance) disent la même chose (Emil, 2026-12-04) : Palova
// démarre, on l'ouvre à quelques clubs. Sans s'excuser (« bêta », « en test » font peur à un
// gérant) : on donne envie d'être parmi les premiers.
export const FIRST_CLUBS_TEXT = 'Nous ouvrons Palova à quelques clubs pour commencer. Vous seriez '
  + 'parmi les premiers, avec un accès direct à celui qui le construit.';
export const FIRST_CLUBS_HTML = 'Nous ouvrons Palova &agrave; quelques clubs pour commencer. Vous seriez '
  + '<strong>parmi les premiers</strong>, avec un acc&egrave;s direct &agrave; '
  + 'celui qui le construit.';

export interface ProspectEmailInput {
  clubName: string;
  /**
   * Le dirigeant, quand on le connaît : la lettre s'ouvre alors sur « Bonjour Alain Simonneaux, ».
   * ⚠️ Un nom douteux ou absent retombe sur « Bonjour, » — c'est `greetingLine` qui tranche, et
   * lui seul (les TROIS lettres l'appellent).
   */
  contactName?: string | null;
  /** Lien plateforme, code compris. */
  platformUrl: string;
  /** Lien démo, code compris. */
  demoUrl: string;
  unsubscribeUrl: string;
  /**
   * Lien « Ouvrir votre espace gérant » (`/api/invite/gerant`). ⚠️ SA PRÉSENCE fait la lettre
   * « ouverture prochaine » : elle n'a de sens qu'avec une démo dédiée, donc avec ce lien.
   */
  managerUrl?: string | null;
}

export interface BuiltEmail { subject: string; html: string; text: string }

// Une fonction de Palova, en une ligne : ce que c'est, puis le gain quand il tient en trois mots.
// ⚠️ Une LIGNE chacune, jamais un paragraphe : cette liste est faite pour être balayée en deux
// secondes sur un téléphone. C'est la version longue (six blocs titrés, trois lignes de prose
// chacun) qui ne se lisait pas.
const feature = (label: string, detail: string) => `
              <tr>
                <td width="14" valign="top" style="width:14px;padding:3px 0;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:23px;color:#5e93da;">&bull;</td>
                <td valign="top" style="padding:3px 0;font-family:Helvetica,Arial,sans-serif;font-size:14.5px;line-height:23px;color:#454d5c;"><strong style="color:#181d26;">${label}</strong>${detail}</td>
              </tr>`;

// ⚠️ CES QUATRE-LÀ, ET DANS CET ORDRE (décision d'Emil, 2026-09-12). Le métier (planning, caisse,
// abonnements, carnets, tournois, site du club) tient en une demi-phrase juste au-dessus : tout
// logiciel de club le fait, l'énumérer en liste dilue ce qui suit. Ces quatre lignes sont celles
// qui distinguent Palova, et c'est à elles que revient la liste.
//
// ⚠️ ÉCRITES DIFFÉREMMENT LES UNES DES AUTRES, VOLONTAIREMENT : une phrase longue, une courte, une
// question, un fragment. Aucun tiret cadratin. Ne pas « harmoniser » cette liste.
//
// ⚠️ Le niveau dit « AU PADEL », toujours : `sportHasLevels` ne rend vrai que pour lui, et la
// lettre part aussi à des clubs de tennis, qui ont déjà le classement FFT. Promettre un classement
// à un club de tennis serait faux.
// ⚠️ « Sans rafraîchir » est vrai et vérifiable en 10 secondes sur la démo (canal SSE par club,
// `slot_held`/`confirmed`/`released` + la pastille LiveDot) : c'est ce qui en fait un bon argument.
const FEATURES = [
  feature('Les parties ouvertes.', ' Un joueur r&eacute;serve un terrain et cherche des partenaires, les autres le rejoignent. Vos heures creuses se remplissent sans que personne ait &agrave; t&eacute;l&eacute;phoner.'),
  feature('Le niveau.', ' Au padel, chaque joueur a un niveau qui bouge apr&egrave;s chaque match. Des parties plus &eacute;quilibr&eacute;es, et le classement du club.'),
  feature('Le chat.', ' Chaque partie a son fil, chaque tournoi le sien. Plus de groupe WhatsApp &agrave; tenir &agrave; jour.'),
  feature('Les alertes.', ' Un joueur annule &agrave; 18&nbsp;h&nbsp;? Ceux qui attendaient ce cr&eacute;neau sont pr&eacute;venus dans la minute.'),
  feature('Le direct.', ' Quand quelqu&rsquo;un r&eacute;serve, le cr&eacute;neau se ferme chez tout le monde. Sans rafra&icirc;chir la page.'),
].join('');

// ⚠️ REFONTE DU 2026-11-29 (demande d'Emil : « un beau mail html », offensif sur la gratuité).
// Un en-tête clair (filet bleu, titre en Georgia) porte « 0 € par mois. » — le bandeau foncé
// du 29/11 a été jugé « grossier » par Emil le 2026-12-04 ;, puis deux cases disent les deux cas (comptoir / en
// ligne) : c'est le même message, les mêmes couleurs que la page /pour-les-clubs et les réseaux.
// ⚠️ Le corps reste COURT (garde de longueur dans le test) : la plaquette de 690 mots du
// 2026-08 a fait 0 réponse sur 230 envois. Le décor est dans le bandeau, pas dans la prose.
// ⚠️ Un email n'est pas une page web : tables + styles en ligne, aucune webfont, aucune image.
// ⚠️ Deux cases en deux colonnes : `width="50%"` sur des td, qui se lisent encore sur un
// téléphone (texte court dans chaque case).
// ── Les morceaux qui changent entre la lettre habituelle et la lettre « ouverture prochaine ».
// ⚠️ Les versions LONG sont le texte EXACT d'avant le 2026-12-06 : la lettre habituelle ne doit
// pas bouger d'un caractère (test de garde dans prospectEmail.test.ts).
const LONG_PREHEADER = 'Pas un essai, pas une version au rabais. Gratuit, avec toutes les fonctions.';
const OPENING_PREHEADER = 'Votre club existe d&eacute;j&agrave; sur Palova&nbsp;: planning, caisse, r&eacute;glages, tout est ouvert.';

const LONG_INTRO = '          <p style="margin:0;"><strong style="color:#181d26;">Palova</strong>, c&rsquo;est le logiciel de votre club&nbsp;: planning, caisse, abonnements, tournois, site web. Tous vos sports de raquette dans la m&ecirc;me grille. Et <strong style="color:#181d26;">Palova est gratuit pour votre club</strong>.</p>';
const OPENING_INTRO = '          <p style="margin:0;">Vous pr&eacute;parez l&rsquo;ouverture {{DE_CLUB}}. Nous avons mont&eacute; votre club sur <strong style="color:#181d26;">Palova</strong> avant m&ecirc;me la premi&egrave;re balle&nbsp;: vos terrains, vos horaires, un planning d&eacute;j&agrave; rempli pour voir &agrave; quoi il ressemblera. <strong style="color:#181d26;">Palova est gratuit pour votre club</strong>.</p>';

const LONG_COST_QUESTION = '          <p style="margin:0 0 14px;"><strong style="color:#181d26;">Combien vous co&ucirc;te votre logiciel aujourd&rsquo;hui&nbsp;?</strong></p>';
const OPENING_COST_QUESTION = '          <p style="margin:0 0 14px;"><strong style="color:#181d26;">Un logiciel qui ne vous co&ucirc;tera rien, d&egrave;s le premier jour.</strong></p>';

const ctaButton = (href: string, label: string) => `
          <table role="presentation" cellpadding="0" cellspacing="0" align="center">
            <tr><td bgcolor="#24508a" style="border-radius:6px;background:#24508a;">
              <a href="${href}" style="display:inline-block;padding:14px 30px;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;letter-spacing:0.3px;color:#ffffff;text-decoration:none;border-radius:6px;">${label}</a>
            </td></tr>
          </table>`;

const LONG_MAIN_CTA = `        <tr><td align="center" style="padding:22px 32px 0;">${ctaButton('{{DEMO_URL}}', 'Essayer le club de d&eacute;monstration')}
          <div style="margin-top:10px;font-size:13.5px;line-height:21px;color:#6b7382;">Vous pouvez y r&eacute;server un terrain, rejoindre une partie, vous inscrire &agrave; un tournoi. Rien n&rsquo;est en lecture seule.</div>
          <div style="margin-top:6px;font-size:13.5px;line-height:21px;color:#6b7382;">Tout Palova en une page&nbsp;: <a href="{{CLUBS_PAGE_URL}}" style="color:#3772bc;text-decoration:underline;">palova.fr/pour-les-clubs</a></div>
        </td></tr>`;
// ⚠️ DEUX boutons de même poids visuel ? Non : le gérant (back-office) est le bouton plein, c'est
// ce qu'un club qui n'a pas encore ouvert vient chercher ; la vue joueur passe en contour.
const OPENING_MAIN_CTA = `        <tr><td align="center" style="padding:22px 32px 0;">${ctaButton('{{MANAGER_URL}}', 'Ouvrir votre espace g&eacute;rant')}
          <div style="margin-top:10px;font-size:13.5px;line-height:21px;color:#6b7382;">Planning, caisse, abonnements, tournois, r&eacute;glages&nbsp;: tout se modifie. C&rsquo;est votre club de d&eacute;monstration, rien ne part chez de vrais joueurs.</div>
          <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin-top:14px;">
            <tr><td style="border-radius:6px;border:1px solid #181d26;background:#ffffff;">
              <a href="{{DEMO_URL}}" style="display:inline-block;padding:12px 32px;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#181d26;text-decoration:none;border-radius:6px;">Voir votre club c&ocirc;t&eacute; joueur</a>
            </td></tr>
          </table>
          <div style="margin-top:10px;font-size:13.5px;line-height:21px;color:#6b7382;">Tout Palova en une page&nbsp;: <a href="{{CLUBS_PAGE_URL}}" style="color:#3772bc;text-decoration:underline;">palova.fr/pour-les-clubs</a></div>
        </td></tr>`;

const LONG_OFFER_BLOCK = `        <tr><td style="padding:20px 32px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
            <tr><td style="background:#f7f8fa;border-left:2px solid #24508a;padding:15px 18px;font-size:15.5px;line-height:24px;color:#181d26;">
              <strong>Nous pouvons aussi monter une d&eacute;monstration aux couleurs {{DE_CLUB}}</strong>&nbsp;: votre logo, vos terrains, vos horaires, vos tarifs. C&rsquo;est gratuit, elle aussi.
            </td></tr>
          </table>
        </td></tr>`;
const OPENING_OFFER_BLOCK = `        <tr><td style="padding:20px 32px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
            <tr><td style="background:#f7f8fa;border-left:2px solid #24508a;padding:15px 18px;font-size:15.5px;line-height:24px;color:#181d26;">
              <strong>Un terrain, un tarif, une heure qui ne vont pas&nbsp;?</strong> Changez-les dans l&rsquo;espace g&eacute;rant, ou dites-le-nous et nous nous en occupons. Le jour de l&rsquo;ouverture, ce club devient le v&ocirc;tre.
            </td></tr>
          </table>
        </td></tr>`;

const LONG_COMPARE = '          <p style="margin:0;">Vous avez d&eacute;j&agrave; un logiciel&nbsp;? Mettez votre facture du mois &agrave; c&ocirc;t&eacute;, et comparez.</p>';
const OPENING_COMPARE = '          <p style="margin:0;">Le logiciel se choisit avant d&rsquo;ouvrir, et on le garde des ann&eacute;es. Prenez le temps de comparer.</p>';

const LONG_REPLY_BLOCK = `        <tr><td align="center" style="padding:20px 32px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" align="center">
            <tr><td style="border-radius:6px;border:1px solid #181d26;background:#ffffff;">
              <a href="{{MAILTO_URL}}" style="display:inline-block;padding:12px 32px;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#181d26;text-decoration:none;border-radius:6px;">Je veux ma d&eacute;mo gratuite</a>
            </td></tr>
          </table>
          <div style="margin-top:9px;font-size:13px;line-height:20px;color:#7f8797;">ou r&eacute;pondez &agrave; ce mail&nbsp;: &laquo;&nbsp;oui&nbsp;&raquo; et nous nous en occupons, &laquo;&nbsp;plus tard&nbsp;&raquo; et nous n&rsquo;insistons pas.</div>
        </td></tr>`;
const OPENING_REPLY_BLOCK = `        <tr><td align="center" style="padding:20px 32px 0;">
          <div style="font-size:13px;line-height:20px;color:#7f8797;">R&eacute;pondez &agrave; ce mail&nbsp;: &laquo;&nbsp;on en parle&nbsp;&raquo; et nous vous appelons, &laquo;&nbsp;plus tard&nbsp;&raquo; et nous n&rsquo;insistons pas.</div>
        </td></tr>`;

export const OPENING_SUBJECT = 'Votre club ouvre bientôt : il est déjà prêt sur Palova';

const PROSPECT_HTML = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <title>Palova</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;">
  <!-- Aperçu de la boîte de réception : il COMPLÈTE l'objet, il ne le répète pas. -->
  <span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden;mso-hide:all;">{{PREHEADER}}</span>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f4f6;padding:28px 10px;font-family:Helvetica,Arial,sans-serif;">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" width="580" style="max-width:580px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e4e7ec;border-top:3px solid #24508a;">

        <tr><td style="padding:28px 32px 26px;border-bottom:1px solid #eef0f3;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td width="28" height="28" style="width:28px;height:28px;background:#24508a;border-radius:7px;text-align:center;vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
                <td width="12" height="12" style="width:12px;height:12px;border:2px solid #ffffff;border-radius:50%;font-size:0;line-height:0;">&nbsp;</td>
              </tr></table>
            </td>
            <td style="padding-left:10px;font-size:12px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:#181d26;">Palova</td>
          </tr></table>
          <div style="margin-top:28px;font-size:11.5px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:#8a93a3;">Le logiciel de votre club</div>
          <div style="margin-top:10px;font-family:Georgia,'Times New Roman',serif;font-size:36px;line-height:42px;font-weight:normal;color:#181d26;">0&nbsp;&euro; par mois.</div>
          <div style="margin-top:8px;font-size:15.5px;line-height:24px;color:#5d6675;">Pas un essai. Pas une version au rabais. Gratuit, tout le temps, avec tout dedans.</div>
        </td></tr>

        <tr><td style="padding:24px 32px 0;font-size:15.5px;line-height:25px;color:#242a35;">
          <p style="margin:0 0 14px;">{{GREETING}}</p>
{{INTRO}}
        </td></tr>

        <tr><td style="padding:20px 32px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
            <td width="50%" valign="top" style="padding-right:5px;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td style="border:1px solid #e4e7ec;border-radius:6px;padding:16px 16px;">
                <div style="font-size:11.5px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#8a93a3;">Paiement au comptoir</div>
                <div style="margin-top:4px;font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:36px;font-weight:normal;color:#24508a;">0&nbsp;&euro;</div>
                <div style="margin-top:3px;font-size:13.5px;line-height:20px;color:#5d6675;">pour vous, et 0&nbsp;&euro; pour vos joueurs.</div>
              </td></tr></table>
            </td>
            <td width="50%" valign="top" style="padding-left:5px;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td style="border:1px solid #e4e7ec;border-radius:6px;padding:16px 16px;">
                <div style="font-size:11.5px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#8a93a3;">Paiement en ligne</div>
                <div style="margin-top:4px;font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:36px;font-weight:normal;color:#24508a;">100&nbsp;%</div>
                <div style="margin-top:3px;font-size:13.5px;line-height:20px;color:#5d6675;">du prix pour vous. Le joueur ajoute {{FEE}}&nbsp;&euro; par place.</div>
              </td></tr></table>
            </td>
          </tr></table>
        </td></tr>

        <tr><td style="padding:20px 32px 0;font-size:15.5px;line-height:25px;color:#242a35;">
{{COST_QUESTION}}
          <p style="margin:0;">Et Palova ne se contente pas de g&eacute;rer vos terrains, <strong style="color:#181d26;">il les remplit</strong>&nbsp;:</p>
        </td></tr>

        <tr><td style="padding:8px 32px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">${FEATURES}
          </table>
        </td></tr>

        <tr><td style="padding:16px 32px 0;font-size:15.5px;line-height:25px;color:#242a35;">
          <p style="margin:0;">Tout se fait sans jamais quitter l&rsquo;appli, et vous touchez 100&nbsp;% du prix de vos r&eacute;servations.</p>
        </td></tr>

{{MAIN_CTA}}

{{OFFER_BLOCK}}

        <tr><td style="padding:16px 32px 0;font-size:15.5px;line-height:25px;color:#242a35;">
{{COMPARE}}
          <p style="margin:14px 0 0;">{{FIRST_CLUBS}}</p>
        </td></tr>

{{REPLY_BLOCK}}

        <tr><td style="padding:22px 32px 22px;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td style="border-top:1px solid #eef1f5;padding-top:15px;font-size:11.5px;line-height:19px;color:#9aa2b0;">
            <span style="font-size:14px;line-height:21px;color:#181d26;"><strong>${SENDER_NAME}</strong></span><br/>
            <span style="color:#5d6675;">{{PHONE}}<a href="mailto:contact@palova.fr" style="color:#5d6675;text-decoration:underline;">contact@palova.fr</a> &middot; <a href="{{PLATFORM_URL}}" style="color:#5d6675;text-decoration:underline;">palova.fr</a></span><br/>
            <span style="color:#5d6675;"><a href="{{FACEBOOK_URL}}" style="color:#5d6675;text-decoration:underline;">Facebook</a> &middot; <a href="{{LINKEDIN_URL}}" style="color:#5d6675;text-decoration:underline;">LinkedIn</a> &middot; <a href="{{INSTAGRAM_URL}}" style="color:#5d6675;text-decoration:underline;">Instagram</a></span><br/>
            <span style="display:inline-block;margin-top:10px;">Palova est gratuit pour votre club, sans abonnement ni engagement. ${LEGAL_LINE}</span><br/>
            Vous recevez cet email car votre club figure parmi les clubs de sports de raquette que nous avons identifi&eacute;s.<br/>
            <a href="{{UNSUBSCRIBE_URL}}" style="color:#9aa2b0;text-decoration:underline;">Ne plus recevoir nos messages</a>
          </td></tr></table>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>
`;

/**
 * La lettre d'ouverture aux clubs.
 *
 * ⚠️ Source de vérité UNIQUE : les fichiers `~/Documents/palova-email-demarchage.{md,html}`
 * sont périmés (deux versions d'une même lettre dérivent toujours).
 *
 * ⚠️ La seule personnalisation est le NOM DU CLUB — décision d'Emil du 2026-08-08, la « raison
 * personnalisée » a été retirée.
 *
 * ⚠️ COURTE, et c'est une propriété, pas un effet de bord (gardée par un test) : ~190 mots de
 * corps, dont six lignes de fonctions. La version de 690 mots a produit 0 réponse sur 230 envois.
 * Tout ce qu'on rajoute ici se paie sur le seul chiffre qui compte : le nombre de gérants qui
 * répondent. Ce qui a été retiré, ce ne sont pas les fonctions du produit — c'est la PROSE qui
 * les entourait : un hero centré, un ornement dessiné, trois sections titrées et six paragraphes
 * de bénéfices là où six lignes disent la même chose.
 *
 * ⚠️ L'objet ne fait aucune promesse et ne pose aucune question rhétorique (« Et si tout le
 * padel de X tenait dans une seule appli ? », jusqu'au 2026-09-12) : une question publicitaire
 * est la signature d'un envoi de masse, pour les filtres comme pour le lecteur. Il nomme le club,
 * puis trois fonctions — dans cet ordre, parce qu'un téléphone coupe vers 35 caractères et que
 * le nom du club est la seule raison d'ouvrir.
 *
 * ⚠️ Le club de démonstration est montré en vue JOUEUR seulement : pas d'accès au back-office
 * partagé (plusieurs prospects s'y marcheraient dessus, et l'un verrait ce que l'autre a saisi)
 * — le back-office se montre sur la démo dédiée.
 */
export function buildProspectEmail({ clubName, contactName, platformUrl, demoUrl, unsubscribeUrl, managerUrl }: ProspectEmailInput): BuiltEmail {
  const club = escapeHtml(clubName);
  const opening = !!managerUrl;
  // ⚠️ L'OBJET DIT CE QUE C'EST, RIEN DE PLUS (décision d'Emil, 2026-09-12, après trois essais
  // rejetés). Il annonce un logiciel de réservation de terrains, sans promesse, sans question
  // rhétorique (« Et si tout le padel de X tenait dans une seule appli ? »), sans vendre la
  // démonstration (« Une démo aux couleurs de X ») et sans réciter le catalogue
  // (« X : réservation, caisse et tournois »).
  // ⚠️ TOUT LE MAIL TIENT DANS LE MOT « AUSSI ». Il sous-entend le métier (planning, caisse,
  // abonnements, tournois, site) sans l'énumérer, et pose la différence dans la foulée : ce
  // logiciel-là remplit les terrains en plus de les gérer. La deuxième phrase de la lettre reprend
  // le mot, pour qu'elle tienne la promesse de son titre tout de suite.
  // ⚠️ 42 caractères : un téléphone coupe vers 35, il reste « Le logiciel qui remplit aussi v… ».
  // ⚠️ Ne pas y ajouter le nom du club ni un sport : les deux tomberaient après la coupe, donc ils
  // coûteraient la lisibilité sans rien apporter.
  // ⚠️ Essais rejetés par Emil, à ne pas refaire : « Et si tout le padel de X tenait dans une seule
  // appli ? » (question publicitaire), « Une démo aux couleurs de X » (vend la démo, pas le
  // logiciel), « X : réservation, caisse et tournois » (le catalogue que tous récitent),
  // « Un logiciel de réservation fait pour le padel » (juste, mais plat, et Palova n'est pas
  // qu'un logiciel de padel).
  const subject = opening ? OPENING_SUBJECT : PROSPECT_SUBJECT;

  // ⚠️ `&amp;` et non `&` : c'est un attribut href dans un document HTML, le client mail le décode.
  const mailtoUrl = 'mailto:contact@palova.fr'
    + `?subject=${encodeURIComponent(`Démo Palova pour ${clubName}`)}`
    + `&amp;body=${encodeURIComponent(`Bonjour,\n\nJe souhaite voir la démo Palova aux couleurs ${deClub(clubName)}.\n\n`)}`;

  const text = [
    greetingLine(contactName),
    '',
    '0 € par mois. Pas un essai, pas une version au rabais : gratuit, tout le temps, avec tout dedans.',
    '',
    opening
      ? `Vous préparez l'ouverture ${deClub(clubName)}. Nous avons monté votre club sur Palova avant même la première balle : vos terrains, vos horaires, un planning déjà rempli pour voir à quoi il ressemblera. Palova est gratuit pour votre club.`
      : 'Palova, c\'est le logiciel de votre club : planning, caisse, abonnements, tournois, site web. Tous vos sports de raquette dans la même grille. Et Palova est gratuit pour votre club.',
    '',
    '- Paiement au comptoir : 0 € pour vous, et 0 € pour vos joueurs.',
    `- Paiement en ligne : 100 % du prix pour vous. Le joueur ajoute ${feeEuro} € par place.`,
    '',
    opening ? 'Un logiciel qui ne vous coûtera rien, dès le premier jour.' : 'Combien vous coûte votre logiciel aujourd\'hui ?',
    '',
    'Et Palova ne se contente pas de gérer vos terrains, il les remplit :',
    '',
    '- Les parties ouvertes. Un joueur réserve un terrain et cherche des partenaires, les autres le rejoignent. Vos heures creuses se remplissent sans que personne ait à téléphoner.',
    '- Le niveau. Au padel, chaque joueur a un niveau qui bouge après chaque match. Des parties plus équilibrées, et le classement du club.',
    '- Le chat. Chaque partie a son fil, chaque tournoi le sien. Plus de groupe WhatsApp à tenir à jour.',
    '- Les alertes. Un joueur annule à 18 h ? Ceux qui attendaient ce créneau sont prévenus dans la minute.',
    '- Le direct. Quand quelqu\'un réserve, le créneau se ferme chez tout le monde. Sans rafraîchir la page.',
    '',
    'Tout se fait sans jamais quitter l\'appli, et vous touchez 100 % du prix de vos réservations.',
    '',
    ...(opening ? [
      `Ouvrir votre espace gérant : ${managerUrl}`,
      'Planning, caisse, abonnements, tournois, réglages : tout se modifie. C\'est votre club de démonstration, rien ne part chez de vrais joueurs.',
      `Voir votre club côté joueur : ${demoUrl}`,
      `Tout Palova en une page : ${clubsPageUrl(platformUrl)}`,
      '',
      'Un terrain, un tarif, une heure qui ne vont pas ? Changez-les dans l\'espace gérant, ou dites-le-nous et nous nous en occupons. Le jour de l\'ouverture, ce club devient le vôtre.',
      '',
      'Le logiciel se choisit avant d\'ouvrir, et on le garde des années. Prenez le temps de comparer.',
    ] : [
      `Essayer le club de démonstration : ${demoUrl}`,
      'Vous pouvez y réserver un terrain, rejoindre une partie, vous inscrire à un tournoi. Rien n\'est en lecture seule.',
      `Tout Palova en une page : ${clubsPageUrl(platformUrl)}`,
      '',
      `Nous pouvons aussi monter une démonstration aux couleurs ${deClub(clubName)} : votre logo, vos terrains, vos horaires, vos tarifs. C'est gratuit, elle aussi.`,
      '',
      'Vous avez déjà un logiciel ? Mettez votre facture du mois à côté, et comparez.',
    ]),
    '',
    FIRST_CLUBS_TEXT,
    '',
    opening
      ? 'Répondez-nous : « on en parle » et nous vous appelons, « plus tard » et nous n\'insistons pas.'
      : 'Répondez-nous : « oui » et nous nous en occupons, « plus tard » et nous n\'insistons pas.',
    '',
    PRICE_LINE_TEXT,
    '',
    SENDER_NAME,
    [CONTACT_PHONE, 'contact@palova.fr', platformUrl].filter(Boolean).join(' · '),
    `Facebook : ${FACEBOOK_URL}`,
    `LinkedIn : ${LINKEDIN_URL}`,
    `Instagram : ${INSTAGRAM_URL}`,
    '',
    'Palova est édité en France par Exemple Studio (entreprise individuelle, SIRET 123 456 789 00014). Données hébergées en Europe, conformes au RGPD.',
    `Vous recevez cet email car votre club figure parmi les clubs de sports de raquette que nous avons identifiés. Pour ne plus rien recevoir : ${unsubscribeUrl}`,
  ].join('\n');

  const html = stripHtmlComments(PROSPECT_HTML)
    // Les morceaux d'abord : ils portent eux-mêmes des {{…}} remplacés juste après.
    .replaceAll('{{PREHEADER}}', opening ? OPENING_PREHEADER : LONG_PREHEADER)
    .replaceAll('{{INTRO}}', opening ? OPENING_INTRO : LONG_INTRO)
    .replaceAll('{{COST_QUESTION}}', opening ? OPENING_COST_QUESTION : LONG_COST_QUESTION)
    .replaceAll('{{MAIN_CTA}}', opening ? OPENING_MAIN_CTA : LONG_MAIN_CTA)
    .replaceAll('{{OFFER_BLOCK}}', opening ? OPENING_OFFER_BLOCK : LONG_OFFER_BLOCK)
    .replaceAll('{{COMPARE}}', opening ? OPENING_COMPARE : LONG_COMPARE)
    .replaceAll('{{REPLY_BLOCK}}', opening ? OPENING_REPLY_BLOCK : LONG_REPLY_BLOCK)
    .replaceAll('{{MANAGER_URL}}', managerUrl ?? '')
    .replaceAll('{{CLUB}}', club)
    .replaceAll('{{DE_CLUB}}', escapeHtml(deClub(clubName)))
    .replaceAll('{{FEE}}', feeEuro)
    .replaceAll('{{FIRST_CLUBS}}', FIRST_CLUBS_HTML)
    .replaceAll('{{DEMO_URL}}', demoUrl)
    .replaceAll('{{PLATFORM_URL}}', platformUrl)
    .replaceAll('{{CLUBS_PAGE_URL}}', clubsPageUrl(platformUrl))
    .replaceAll('{{FACEBOOK_URL}}', FACEBOOK_URL)
    .replaceAll('{{LINKEDIN_URL}}', LINKEDIN_URL)
    .replaceAll('{{INSTAGRAM_URL}}', INSTAGRAM_URL)
    .replaceAll('{{MAILTO_URL}}', mailtoUrl)
    // ⚠️ Lien `tel:` (appelable d'un pouce depuis le téléphone) et numéro insécable : coupé en fin
    // de ligne, il n'est plus composable.
    // ⚠️ Le séparateur est SUFFIXÉ, jamais préfixé : depuis que la signature ne porte plus de
    // rôle, le téléphone OUVRE la ligne de contact, et un « · » en tête se lirait comme un trou.
    .replaceAll('{{PHONE}}', CONTACT_PHONE
      ? `<a href="tel:${telHref(CONTACT_PHONE)}" style="color:#181d26;font-weight:700;text-decoration:none;white-space:nowrap;">${escapeHtml(CONTACT_PHONE).replace(/ /g, '&nbsp;')}</a> &middot; `
      : '')
    // ⚠️ `escapeHtml` : le nom vient d'une saisie manuelle après recherche sur le web, il entre
    // dans un document HTML envoyé à un tiers. Aucune raison de lui faire confiance.
    .replaceAll('{{GREETING}}', escapeHtml(greetingLine(contactName)))
    .replaceAll('{{UNSUBSCRIBE_URL}}', unsubscribeUrl);

  return { subject, html, text };
}

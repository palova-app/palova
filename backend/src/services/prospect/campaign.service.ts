import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { buildProspectEmail } from '../../email/templates/prospectEmail';
import type { BuiltEmail } from '../../email/templates/prospectEmail';
import { buildProspectFollowUpEmail } from '../../email/templates/prospectFollowUpEmail';
import { buildProspectShortEmail } from '../../email/templates/prospectShortEmail';
import type { LetterVariant } from './letterVariant';
import { prospectToken } from './prospectToken';
import { managerToken } from './managerToken';
import { campaignMailerReady, sendCampaignMail } from './campaignMailer';
import { inviteLinks } from './inviteLinks';
import { apiPublicUrl } from '../../email/links';
import { reportError } from '../../observability/reportError';
import { isUnreadableEmail } from './emailShape';

// ⚠️ Seuils nommés, jamais des nombres écrits dans la condition : sans arrêt automatique, une
// liste périmée continue de taper des adresses mortes jour après jour — c'est exactement ce
// qui abîme une réputation d'expéditeur.
export const MAX_BOUNCES_PER_DAY = 3;
export const MAX_BOUNCES_TOTAL = 8;

/**
 * Délai avant la relance, en jours. Une seule relance, jamais une séquence — au-delà, on
 * n'insiste pas par écrit : c'est le téléphone qui prend le relais.
 * ⚠️ Assez long pour qu'un gérant ait eu ses vacances ou sa semaine chargée, assez court pour
 * que la première lettre soit encore quelque part dans sa boîte.
 */
export const FOLLOW_UP_AFTER_DAYS = 10;

/**
 * ⚠️ RELANCES COUPÉES (décision d'Emil, 2026-12-05) : plus aucune relance ne part, ni par la
 * file automatique ni par le bouton ciblé, tant que la lettre de relance n'a pas été revue.
 * Pour les rétablir : repasser `followUpsPaused` à `false`. Objet modifiable pour que les tests
 * de la relance puissent la rallumer le temps d'un test.
 */
export const campaignSwitches = { followUpsPaused: true };

/**
 * ⚠️ UNE SEULE LETTRE (décision d'Emil, 2026-12-05) : tout premier envoi part avec la lettre
 * HTML (`LONG`), même pour un prospect tiré `SHORT` pendant le test A/B. L'envoi ET l'aperçu
 * lisent cette fonction, donc ils ne peuvent pas diverger ; la variante enregistrée à l'envoi
 * dit ce qui est réellement parti.
 * Seule exception (2026-12-06) : `OPENING`, la lettre « ouverture prochaine », posée à la main
 * sur un club qui n'a pas encore ouvert.
 */
const letterFor = (stored: string | null | undefined): LetterVariant =>
  (stored === 'OPENING' ? 'OPENING' : 'LONG');

/**
 * La date avant laquelle un premier envoi doit être tombé pour qu'une relance soit permise.
 *
 * ⚠️ **Point de passage UNIQUE du délai**, partagé par la file automatique (`sendNext`) et le
 * geste ciblé (`sendTo`) : deux calculs jumeaux dériveraient, et c'est précisément par là que
 * la règle s'était perdue — le bouton ciblé relançait sans aucun délai.
 */
export const followUpCutoff = (now: number = Date.now()): Date =>
  new Date(now - FOLLOW_UP_AFTER_DAYS * 24 * 3600 * 1000);

/** Vrai si ce premier envoi est assez ancien pour qu'on relance. Pas de date ⇒ jamais. */
export const followUpDue = (sentAt: Date | null, now: number = Date.now()): boolean =>
  !!sentAt && sentAt.getTime() <= followUpCutoff(now).getTime();

/**
 * Plafond d'un lot déclenché à la main. ⚠️ Le quota quotidien reste au-dessus : ce plafond-ci
 * borne un CLIC, pour qu'une faute de frappe dans le champ n'envoie pas la liste entière.
 */
export const MANUAL_SEND_MAX = 20;

export type SendOutcome =
  | 'NOT_RUNNING' | 'QUOTA_REACHED' | 'DONE' | 'SENT' | 'FOLLOWED_UP' | 'BOUNCED'
  | 'NOT_CONFIGURED' | 'SUSPENDED'
  /** La reservation a echoue : quelqu'un d'autre venait de prendre ce prospect. Rien n'est parti. */
  | 'ALREADY_SENT'
  /** Adresse impossible (domaine reserve type .invalid) : prospect passe en EXCLUDED, rien n'est parti, pas un rejet. */
  | 'EXCLUDED';

/** Compte rendu d'un lot : ce qui est parti, et pourquoi on s'est arrêté. */
export interface ManualSendReport {
  requested: number;
  sent: number;
  followedUp: number;
  bounced: number;
  stoppedBy: 'COUNT' | 'DONE' | 'QUOTA_REACHED' | 'BOUNCED' | 'SUSPENDED' | 'NOT_CONFIGURED' | 'NOT_RUNNING';
}

const CAMPAIGN_ID = 'campaign';
const startOfDayParis = () => DateTime.now().setZone('Europe/Paris').startOf('day').toJSDate();

/**
 * Ce qui compte comme « parti aujourd'hui ». ⚠️ Point de passage UNIQUE du quota et du
 * compteur affiché : deux comptages jumeaux divergeraient, et l'écran annoncerait une marge
 * que la campagne n'a plus. Une relance pèse autant qu'un premier envoi pour le fournisseur
 * de messagerie — c'est la même adresse d'expédition et la même réputation.
 */
const sentTodayWhere = () => {
  const since = startOfDayParis();
  return { OR: [{ sentAt: { gte: since } }, { followUpAt: { gte: since } }] };
};

export class CampaignService {
  private async state() {
    return prisma.prospectCampaign.findUnique({ where: { id: CAMPAIGN_ID } });
  }

  /**
   * Envoie un lot, à la demande — le geste d'Emil depuis `/superadmin/prospection`, à côté du
   * cron (`jobs/prospectCampaign.job.ts`, un envoi toutes les 10 min de 9h à 18h).
   *
   * ⚠️ **Ce chemin passe outre la pause** (`{ manual: true }`) : `running` arme la CADENCE,
   * pas le bouton. La suspension pour rejets en série, elle, arrête les deux.
   *
   * ⚠️ Le lot s'interrompt au premier rejet : la suite taperait des adresses de la même liste,
   * et c'est l'enchaînement de rejets qui abîme un domaine expéditeur.
   */
  async sendMany(count: number): Promise<ManualSendReport> {
    const asked = Number.isFinite(count) ? Math.floor(count) : 1;
    const requested = Math.min(MANUAL_SEND_MAX, Math.max(1, asked));
    const report: ManualSendReport = {
      requested, sent: 0, followedUp: 0, bounced: 0, stoppedBy: 'COUNT',
    };

    for (let i = 0; i < requested; i++) {
      const outcome = await this.sendNext({ manual: true });
      if (outcome === 'SENT') { report.sent++; continue; }
      if (outcome === 'FOLLOWED_UP') { report.followedUp++; continue; }
      if (outcome === 'BOUNCED') { report.bounced++; report.stoppedBy = 'BOUNCED'; break; }
      // ⚠️ Une réservation perdue n'arrête PAS le lot : quelqu'un d'autre vient de prendre ce
      // prospect, rien n'est parti de notre côté — on passe au suivant. La boucle reste bornée
      // par `requested`, donc pas de tour infini.
      if (outcome === 'ALREADY_SENT') continue;
      // Adresse impossible écartée sans rien envoyer : ce n'est pas un rejet, on passe au suivant.
      if (outcome === 'EXCLUDED') continue;
      report.stoppedBy = outcome;
      break;
    }
    return report;
  }

  /**
   * Envoie AU PLUS un mail — le geste élémentaire, sur lequel `sendMany` boucle.
   *
   * Deux files, dans cet ordre : les clubs jamais écrits, puis les RELANCES. ⚠️ L'ordre est
   * un invariant — un import frais doit partir avant un rappel, sinon une liste neuve
   * attendrait derrière la file des relances.
   */
  async sendNext({ manual = false }: { manual?: boolean } = {}): Promise<SendOutcome> {
    const campaign = await this.state();
    if (!campaign) return 'NOT_RUNNING';
    // ⚠️ La suspension automatique (rejets en série) survit au déclenchement manuel : c'est le
    // garde-fou de réputation, et il vaut pour les DEUX chemins.
    if (campaign.suspendedAt) return 'SUSPENDED';
    // ⚠️ `running` arme le CRON, jamais le bouton : un envoi demandé explicitement par un
    // humain n'a pas à se heurter à un drapeau qui ne pilote qu'une cadence.
    if (!manual && !campaign.running) return 'NOT_RUNNING';
    if (!campaignMailerReady()) return 'NOT_CONFIGURED';

    const sentToday = await prisma.prospectClub.count({ where: sentTodayWhere() });
    if (sentToday >= campaign.dailyQuota) return 'QUOTA_REACHED';

    // ⚠️ `status: 'TO_SEND'` est la SEULE porte d'entrée : un EXCLUDED (adresse personnelle)
    // ou un UNSUBSCRIBED ne peut pas être choisi, même par erreur d'appelant.
    const next = await prisma.prospectClub.findFirst({
      where: { status: 'TO_SEND' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, email: true, code: true, demoClubId: true, letterVariant: true, contactName: true },
    });
    if (next) return this.deliver(next, 'FIRST', campaign.bounceTotal);
    if (campaignSwitches.followUpsPaused) return 'DONE';

    // La file des relances. ⚠️ `status: 'SENT'` exclut d'un coup ceux qui ont répondu, qui se
    // sont désinscrits et ceux dont l'adresse a rebondi ; `followUpAt: null` garantit qu'on ne
    // relance qu'UNE fois — c'est la colonne, pas un statut, qui porte cette garantie.
    const again = await prisma.prospectClub.findFirst({
      where: { status: 'SENT', followUpAt: null, sentAt: { lte: followUpCutoff() } },
      orderBy: { sentAt: 'asc' },
      select: { id: true, name: true, email: true, code: true, demoClubId: true, letterVariant: true, contactName: true },
    });
    if (!again) return 'DONE';
    return this.deliver(again, 'FOLLOW_UP', campaign.bounceTotal);
  }

  /**
   * Envoie à UN prospect désigné, en ignorant l'ordre de la file — le geste chirurgical qui
   * complète `sendMany` (qui suit toujours la file, la plus ancienne d'abord).
   *
   * ⚠️ « Ciblé » veut dire choisir la CIBLE, jamais contourner ce qui protège le destinataire
   * ou la réputation d'expédition : suspension, quota, transport configuré — et **le délai de
   * relance** (décision d'Emil, 2026-09-05). Ce geste a d'abord été livré sans le délai, au
   * motif qu'Emil aurait une raison de ne pas attendre ; relancer un club trois jours après la
   * première lettre est du harcèlement, et vaut une plainte plutôt qu'une réponse.
   */
  async sendTo(prospectId: string, kind: 'FIRST' | 'FOLLOW_UP'): Promise<SendOutcome> {
    const campaign = await this.state();
    if (!campaign) return 'NOT_RUNNING';
    if (campaign.suspendedAt) return 'SUSPENDED';
    if (!campaignMailerReady()) return 'NOT_CONFIGURED';

    const sentToday = await prisma.prospectClub.count({ where: sentTodayWhere() });
    if (sentToday >= campaign.dailyQuota) return 'QUOTA_REACHED';

    const prospect = await prisma.prospectClub.findUnique({
      where: { id: prospectId },
      select: {
        id: true, name: true, email: true, code: true, demoClubId: true, letterVariant: true, contactName: true,
        status: true, followUpAt: true, sentAt: true,
      },
    });
    if (!prospect) throw new Error('PROSPECT_NOT_FOUND');

    // ⚠️ Mêmes conditions que la file automatique : un TO_SEND pour le premier envoi, un SENT
    // jamais relancé pour la relance — sinon ce geste écrirait un 2ᵉ premier envoi, ou une 2ᵉ
    // relance à quelqu'un qui l'a déjà reçue (`followUpAt` est la garde de non-répétition).
    if (kind === 'FIRST' && prospect.status !== 'TO_SEND') throw new Error('PROSPECT_NOT_ELIGIBLE');
    if (kind === 'FOLLOW_UP' && (prospect.status !== 'SENT' || prospect.followUpAt !== null)) {
      throw new Error('PROSPECT_NOT_ELIGIBLE');
    }
    // ⚠️ Code DISTINCT de `PROSPECT_NOT_ELIGIBLE` : « pas encore » et « jamais » n'appellent pas
    // le même geste. Confondus, l'écran dirait « ce club ne peut pas être relancé » d'un club
    // qui le pourra dans trois jours.
    if (kind === 'FOLLOW_UP' && !followUpDue(prospect.sentAt)) throw new Error('FOLLOW_UP_TOO_EARLY');
    if (kind === 'FOLLOW_UP' && campaignSwitches.followUpsPaused) throw new Error('FOLLOW_UP_PAUSED');

    return this.deliver(prospect, kind, campaign.bounceTotal);
  }

  /**
   * Compose la lettre d'un prospect : slug de la démonstration préparée, liens codés, gabarit du
   * bon type.
   *
   * ⚠️ POINT DE PASSAGE UNIQUE de « à quoi ressemble la lettre de ce club » : l'envoi réel
   * (`deliver`) ET l'aperçu (`previewFor`) passent tous deux par ici. Deux compositions jumelles
   * divergeraient, et l'aperçu mentirait précisément sur ce qu'on s'apprête à envoyer sous son
   * propre nom, à un vrai club — même famille de piège que les « DEUX grilles jumelles ».
   *
   * Rend AUSSI l'URL de désinscription : elle alimente les en-têtes `List-Unsubscribe`, et doit
   * être exactement celle que porte le corps de la lettre.
   */
  private async composeFor(
    prospect: { id: string; name: string; code: string; demoClubId: string | null; contactName?: string | null },
    kind: 'FIRST' | 'FOLLOW_UP',
    variant: LetterVariant,
  ): Promise<{ mail: BuiltEmail; unsubscribeUrl: string; sent: LetterVariant }> {
    // ⚠️ Si une démonstration a été préparée à l'enseigne de ce club, le lien doit pointer
    // DESSUS : c'est tout l'intérêt de l'avoir préparée. Une lecture, jamais une jointure
    // obligatoire — un club supprimé entre-temps retombe simplement sur la démo générique.
    const demoClub = prospect.demoClubId
      ? await prisma.club.findUnique({ where: { id: prospect.demoClubId }, select: { slug: true } })
      : null;

    const unsubscribeUrl = apiPublicUrl(`/api/invite/stop?token=${prospectToken(prospect.id)}`);
    const links = inviteLinks(prospect.code, demoClub?.slug ?? null);
    // ⚠️ La variante ne s'applique qu'au PREMIER envoi : la relance est déjà courte et nue par
    // construction (moins du tiers de la lettre longue, test de garde), elle n'a pas de jumelle
    // à tester. Elle reste donc la même pour les deux colonnes, ce qui est exactement ce qu'il
    // faut : seule la première lettre varie, donc seul son effet est mesuré.
    const build = kind === 'FOLLOW_UP'
      ? buildProspectFollowUpEmail
      : (variant === 'SHORT' ? buildProspectShortEmail : buildProspectEmail);
    // ⚠️ La lettre « ouverture prochaine » n'existe qu'avec une démo DÉDIÉE : sans elle, le bouton
    // gérant n'ouvrirait rien (`managerAccessFor`). Pas de démo ⇒ la lettre habituelle, et c'est
    // elle que la réservation enregistre (`sent`).
    const opening = kind === 'FIRST' && variant === 'OPENING' && !!demoClub && demoClub.slug !== 'demo';
    const managerUrl = opening ? apiPublicUrl(`/api/invite/gerant?t=${managerToken(prospect.id)}`) : null;
    return {
      mail: build({
        clubName: prospect.name,
        contactName: prospect.contactName,
        platformUrl: links.platformUrl,
        demoUrl: links.demoUrl,
        unsubscribeUrl,
        managerUrl,
      }),
      unsubscribeUrl,
      sent: opening ? 'OPENING' : (variant === 'SHORT' ? 'SHORT' : 'LONG'),
    };
  }

  /**
   * Les DEUX lettres de ce prospect, telles qu'elles partiraient maintenant — pour les relire
   * avant d'envoyer, et pour savoir ce qu'un club a reçu.
   *
   * ⚠️ Aucun effet de bord : rien n'est écrit, aucun quota n'est consommé, l'état de la campagne
   * n'est même pas lu. Un aperçu n'est pas un envoi — il doit rester consultable campagne
   * suspendue ou transport non configuré, précisément quand on cherche à comprendre.
   */
  async previewFor(prospectId: string): Promise<{ first: BuiltEmail; followUp: BuiltEmail }> {
    const prospect = await prisma.prospectClub.findUnique({
      where: { id: prospectId },
      select: { id: true, name: true, code: true, demoClubId: true, letterVariant: true, contactName: true },
    });
    if (!prospect) throw new Error('PROSPECT_NOT_FOUND');

    // ⚠️ MÊME lecture que `deliver`, sans tirage : c'est ce qui garantit que l'aperçu montre la
    // lettre qui partira vraiment.
    const variant = letterFor(prospect.letterVariant);
    const [first, followUp] = await Promise.all([
      this.composeFor(prospect, 'FIRST', variant),
      this.composeFor(prospect, 'FOLLOW_UP', variant),
    ]);
    return { first: first.mail, followUp: followUp.mail };
  }

  /**
   * L'envoi proprement dit, commun aux deux files : mêmes liens codés, mêmes en-têtes de
   * désinscription, même traitement du rejet. ⚠️ Un seul chemin d'envoi — deux copies
   * finiraient par diverger sur les en-têtes légaux, qui sont exactement ce qu'il ne faut
   * pas perdre.
   */
  private async deliver(
    prospect: {
      id: string; name: string; email: string; code: string; demoClubId: string | null;
      letterVariant?: string | null; contactName?: string | null;
    },
    kind: 'FIRST' | 'FOLLOW_UP',
    bounceTotal: number,
  ): Promise<SendOutcome> {
    // ⚠️ Une adresse IMPOSSIBLE (domaine réservé, cf. emailShape) n'est jamais tentée : le refus du
    // serveur compterait comme un rejet et suspendrait toute la campagne (incident du 2026-12-07).
    // On l'écarte (EXCLUDED, visible et corrigeable à l'écran) — sans toucher au compteur de rejets.
    if (isUnreadableEmail(prospect.email)) {
      await prisma.prospectClub.updateMany({
        where: { id: prospect.id, status: { in: ['TO_SEND', 'SENT'] } },
        data: { status: 'EXCLUDED' },
      });
      return 'EXCLUDED';
    }

    // ⚠️ On LIT la variante, on ne la tire pas : elle a été tirée à l'import. L'aperçu lit la
    // même, donc les deux ne peuvent pas diverger — un test de garde ci-dessous compare
    // caractère pour caractère ce que `previewFor` montre et ce que `deliver` envoie.
    const { mail, unsubscribeUrl, sent: variant } = await this.composeFor(prospect, kind, letterFor(prospect.letterVariant));

    // ⚠️ RÉSERVER AVANT D'ENVOYER, jamais l'inverse — même doctrine que le décrément
    // conditionnel des carnets et le SET NX des créneaux. Deux fenêtres se refermaient ici :
    //   1. la lettre partait AVANT l'écriture du statut : une écriture perdue (base qui hoquette,
    //      conteneur redémarré en plein vol) laissait le club en « À envoyer » alors qu'il avait
    //      reçu — le clic suivant lui écrivait une DEUXIÈME fois ;
    //   2. lecture-puis-écriture non atomique : le lot (`sendNext`, qui prend le plus ancien
    //      TO_SEND) et l'envoi ciblé (`sendTo`) sont deux chemins distincts. Déclenchés à
    //      quelques instants d'écart sur le même club, tous deux lisaient TO_SEND et envoyaient.
    // Le `where` porte la condition d'éligibilité : c'est Postgres qui arbitre, pas nous.
    // ⚠️ Le compromis est ASSUMÉ et dans ce sens-là : si le process meurt entre la réservation
    // et l'envoi, le club est marqué écrit sans avoir reçu — un silence, rattrapable à la main.
    // L'inverse serait une lettre en double sous le nom d'Emil, qui ne se rattrape pas.
    const claim = await prisma.prospectClub.updateMany({
      where: kind === 'FIRST'
        ? { id: prospect.id, status: 'TO_SEND' }
        : { id: prospect.id, status: 'SENT', followUpAt: null },
      // ⚠️ La variante est posée PAR LA RÉSERVATION, dans la même écriture atomique que `sentAt` :
      // c'est ce qui garantit qu'aucune lettre ne part sans qu'on sache laquelle, même si le
      // process meurt juste après. Une deuxième écriture pourrait, elle, ne jamais avoir lieu.
      data: kind === 'FIRST'
        ? { status: 'SENT', sentAt: new Date(), letterVariant: variant }
        : { followUpAt: new Date() },
    });
    if (claim.count === 0) return 'ALREADY_SENT';

    try {
      await sendCampaignMail({
        to: prospect.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
    } catch (err) {
      reportError(err, { source: 'prospection:send', prospectId: prospect.id, kind });
      await prisma.prospectClub.update({ where: { id: prospect.id }, data: { status: 'BOUNCED' } });
      await this.checkBounces(bounceTotal + 1);
      return 'BOUNCED';
    }

    // ⚠️ Plus rien à écrire ici : la réservation ci-dessus a DÉJÀ posé `sentAt` / `followUpAt`.
    // ⚠️ La relance ne touche PAS au statut : `SENT` dit d'où vient ce prospect, pas combien
    // de fois on lui a écrit. C'est `followUpAt` qui porte le compte, et c'est lui qui interdit
    // la deuxième relance.
    return kind === 'FIRST' ? 'SENT' : 'FOLLOWED_UP';
  }

  private async checkBounces(bounceTotal: number): Promise<void> {
    const bouncedToday = await prisma.prospectClub.count({
      where: { status: 'BOUNCED', updatedAt: { gte: startOfDayParis() } },
    });
    const reason =
      bouncedToday >= MAX_BOUNCES_PER_DAY ? `${bouncedToday} rejets aujourd'hui`
      : bounceTotal >= MAX_BOUNCES_TOTAL ? `${bounceTotal} rejets depuis le lancement ou la dernière réactivation`
      : null;
    const data = reason
      ? { bounceTotal, running: false, suspendedAt: new Date(), suspendedReason: reason }
      : { bounceTotal };
    await prisma.prospectCampaign.update({ where: { id: CAMPAIGN_ID }, data });
  }

  async start() {
    if (!campaignMailerReady()) throw new Error('CAMPAIGN_SMTP_NOT_CONFIGURED');
    // « Réactiver » une campagne SUSPENDUE remet aussi le compteur de rejets à zéro : sinon il
    // reste au-dessus de MAX_BOUNCES_TOTAL et le tout premier rejet suivant re-suspend aussitôt
    // (constaté le 2026-12-11 : 85 rejets cumulés pour une limite de 8). La garde reprend donc de
    // zéro après chaque réactivation — une décision humaine, prise en voyant la raison affichée.
    // Une simple reprise après « Pause » (non suspendue) ne touche pas au compteur.
    const current = await prisma.prospectCampaign.findUnique({ where: { id: CAMPAIGN_ID } });
    const reset = current?.suspendedAt ? { bounceTotal: 0 } : {};
    return prisma.prospectCampaign.upsert({
      where: { id: CAMPAIGN_ID },
      create: { id: CAMPAIGN_ID, running: true, startedAt: new Date() },
      update: { running: true, suspendedAt: null, suspendedReason: null, ...reset },
    });
  }

  async pause() {
    return prisma.prospectCampaign.upsert({
      where: { id: CAMPAIGN_ID },
      create: { id: CAMPAIGN_ID, running: false },
      update: { running: false },
    });
  }

  async overview() {
    const campaign = await prisma.prospectCampaign.findUnique({ where: { id: CAMPAIGN_ID } });
    const sentToday = await prisma.prospectClub.count({ where: sentTodayWhere() });
    return { campaign, sentToday, ready: campaignMailerReady() };
  }
}

import { cronOnce } from './cronLock';
import { CampaignService } from '../services/prospect/campaign.service';

const service = new CampaignService();

/**
 * Cadence les envois de prospection.
 *
 * ⚠️ **C'est `ProspectCampaign.running` qui arme ce cron, et lui seul** (bouton Démarrer /
 * Pause de `/superadmin/prospection`) : `sendNext()` rend `NOT_RUNNING` sans envoyer tant que
 * la campagne est en pause. Le tick continue de tomber, il ne fait simplement rien — l'écran
 * doit donc dire lequel des deux états est en cours, sinon des lettres partent sous le nom
 * d'Emil pendant qu'il regarde ailleurs.
 *
 * ⚠️ L'envoi MANUEL, lui, passe outre la pause (`sendMany`/`sendTo`, `{ manual: true }`) :
 * un geste humain explicite n'a pas à se heurter à un drapeau qui n'arme qu'un automate.
 * En revanche la SUSPENSION (rejets en série) arrête les deux — c'est le garde-fou de
 * réputation, pas un interrupteur de confort.
 */
export function startProspectCampaignJob(): void {
  // ⚠️ La CADENCE naît de l'espacement des ticks, pas d'un ordonnanceur maison : un tick
  // toutes les 10 min entre 9h et 17h59 = 54 occasions d'envoyer UN mail, pour un plafond
  // quotidien de 40. Un envoi massif d'un coup est le signal le plus repérable par les
  // filtres anti-spam ; 10 min entre deux lettres reste un rythme humain.
  // ⚠️ **Le nombre d'occasions est le VRAI plafond** : monter `ProspectCampaign.dailyQuota`
  // sans resserrer ce cron ne change rien, la campagne avance simplement moins vite que ce que
  // l'écran annonce. La marge (54 pour 40) absorbe les ticks perdus (verrou, rejet, erreur) —
  // c'est le même facteur qu'avant (27 pour 20).
  // ⚠️ Le verrou compte double ici : un envoi de prospection dupliqué, c'est le même club
  // démarché deux fois — exactement ce que le bridage cherche à éviter. Son TTL doit rester
  // SOUS la période (600 s) et AU-DESSUS de la durée d'un envoi (timeouts SMTP cumulés, ~30 s
  // au pire) : à 1400 s, l'ancienne valeur, un worker garderait le verrou d'un tick sur le
  // suivant et sauterait un envoi sur deux.
  cronOnce('prospection', 300, '*/10 9-17 * * *', () => service.sendNext(), { timezone: 'Europe/Paris' });
}

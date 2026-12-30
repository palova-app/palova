import { Router, Request, Response, NextFunction } from 'express';
import { ProspectService } from '../services/prospect/prospect.service';
import { verifyProspectToken } from '../services/prospect/prospectToken';
import { rateLimit } from '../middleware/rateLimit';
import { verifyManagerToken } from '../services/prospect/managerToken';
import { managerAccessFor } from '../services/prospect/managerAccess';
import { inviteLinks } from '../services/prospect/inviteLinks';
import { signToken } from '../utils/token';
import { issueSession } from '../utils/sessionCookie';
import { operatorContactEmail } from '../utils/operator';

// Routes PUBLIQUES de la campagne de prospection : un prospect n'a pas de compte.
// Montées avant les routeurs authentifiés, comme /api/unsubscribe.
const router = Router();
const service = new ProspectService();

/**
 * Page de sortie de la campagne. C'est la DERNIÈRE image qu'un club démarché garde de nous :
 * elle porte donc l'identité de l'expéditeur et une adresse pour nous répondre — une page
 * anonyme, sans un nom ni un contact, ressemble à un formulaire de spammeur.
 * ⚠️ Aucune ressource distante (ni police, ni image) : elle doit s'afficher partout, tout de
 * suite, y compris derrière le proxy filtrant d'un club.
 */
const page = (title: string, body: string) =>
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Palova</title></head>` +
  `<body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:480px;margin:0 auto;padding:72px 20px;color:#181d26;">` +
  `<div style="font-size:12.5px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#4d7fc4;">Palova</div>` +
  `<h1 style="font-size:22px;font-weight:600;margin:14px 0 0;">${title}</h1>` +
  `<p style="line-height:1.6;color:#5d6675;margin:12px 0 0;">${body}</p>` +
  `<p style="line-height:1.6;color:#9aa2b0;font-size:13px;margin:28px 0 0;border-top:1px solid #edeff3;padding-top:18px;">` +
  `Palova — logiciel de réservation pour les clubs de padel et de sports de raquette.<br>` +
  `Une question&nbsp;? <a href="mailto:${operatorContactEmail()}" style="color:#4d7fc4;">${operatorContactEmail()}</a></p>` +
  `</body></html>`;

// Appelée par `frontend/proxy.ts` à la PREMIÈRE visite d'un navigateur (ensuite le cookie
// suffit). Limitée par IP : c'est une route publique qui interroge la base.
router.post('/visit', rateLimit({ bucket: 'invite-visit', by: 'ip', max: 60, windowSec: 60 }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as { code?: unknown; userAgent?: unknown };
      // ⚠️ Le user-agent vient du CORPS, pas de l'en-tête : l'appelant est le middleware Next,
      // côté serveur — l'en-tête de cette requête-ci serait celui de `fetch`, jamais celui du
      // visiteur. C'est le proxy qui relaie l'en-tête reçu du navigateur.
      const visit = await service.recordVisit(
        String(body?.code ?? ''),
        typeof body?.userAgent === 'string' ? body.userAgent : null,
      );
      if (!visit) { res.status(404).json({ error: 'INVALID_CODE' }); return; }
      res.json(visit);
    } catch (err) { next(err as Error); }
  });

/**
 * Battement de présence émis par le NAVIGATEUR quelques secondes après l'affichage. C'est le
 * seul signal qui distingue un club qui regarde d'un antivirus de messagerie qui pré-clique.
 *
 * ⚠️ Répond 204 dans tous les cas — id absent, inconnu, ou base en panne. Un battement de fond
 * ne doit jamais rougir la console d'un visiteur, ni faire échouer sa page.
 * ⚠️ Plafond par IP plus haut que `/visit` : c'est un battement par page affichée.
 */
router.post('/seen', rateLimit({ bucket: 'invite-seen', by: 'ip', max: 120, windowSec: 60 }),
  async (req: Request, res: Response) => {
    const prospectId = (req.body as { prospectId?: unknown })?.prospectId;
    if (typeof prospectId === 'string' && prospectId) {
      try { await service.recordHumanVisit(prospectId); } catch { /* jamais bloquant */ }
    }
    res.status(204).end();
  });

/**
 * « Voir la démo » depuis la page vitrine : l'email, sans vérification, contre l'entrée dans la
 * démo. Appelée par la route Next `app/api/vitrine/demo`, qui pose ensuite le cookie
 * d'invitation (signé côté frontend, cf. `lib/access/inviteCookie.ts`).
 *
 * ⚠️ Pot de miel `website` : 200 sans rien écrire, comme `/api/contact`.
 * ⚠️ Champs lus UN À UN et seulement s'ils sont des chaînes : un objet relayé tel quel finirait
 * dans une requête Prisma.
 */
router.post('/demo-request', rateLimit({ bucket: 'invite-demo', by: 'ip', max: 10, windowSec: 3600 }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const str = (v: unknown) => (typeof v === 'string' ? v : '');
      if (str(body.website)) { res.json({ prospectId: null }); return; }
      const prospectId = await service.registerInbound({
        email: str(body.email), club: str(body.club) || null, via: str(body.via) || null,
      });
      res.json({ prospectId });
    } catch (err) {
      if ((err as Error).message === 'INVALID_EMAIL') { res.status(400).json({ error: 'INVALID_EMAIL' }); return; }
      next(err as Error);
    }
  });

// Désinscription en un clic depuis le mail de prospection. Aucune confirmation à cliquer :
// exigence des en-têtes List-Unsubscribe-Post (RFC 8058).
const stop = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const prospectId = verifyProspectToken(String(req.query.token ?? ''));
    if (!prospectId) {
      res.status(400).send(page('Lien invalide', 'Ce lien de désinscription est invalide ou incomplet.'));
      return;
    }
    await service.unsubscribe(prospectId);
    res.send(page('C’est noté', 'Vous ne recevrez plus aucun message de notre part. Merci de nous avoir lus.'));
  } catch (err) { next(err as Error); }
};

// GET = le lien cliqué dans le corps du mail.
router.get('/stop', stop);
// ⚠️ POST = le bouton « Se désabonner » de Gmail/Yahoo, qui n'envoie JAMAIS de GET dès lors
// que l'en-tête List-Unsubscribe-Post est annoncé (il l'est, cf. campaign.service). Sans cette
// route, ce clic tombait sur un 404 : le prospect restait démarchable, et le fournisseur
// comptait un one-click non honoré — exactement le signal que la campagne cherche à éviter.
router.post('/stop', stop);

/**
 * Bouton « Ouvrir votre espace gérant » de la lettre « ouverture prochaine » : ouvre une session
 * sur le compte gérant FICTIF de la démonstration de ce prospect, puis l'envoie sur le
 * back-office de SA démo (le `?c=` pose au passage le cookie d'invitation qui ouvre le site).
 *
 * ⚠️ Un lien de mail est suivi par les antivirus de messagerie : ils reçoivent une session sur
 * un compte de démonstration, sans conséquence. C'est pourquoi ce lien n'ouvre JAMAIS autre
 * chose qu'une démo dédiée (cf. `managerAccessFor`).
 * ⚠️ Lien refusé ⇒ une page d'explication, jamais une session.
 */
router.get('/gerant', rateLimit({ bucket: 'invite-manager', by: 'ip', max: 30, windowSec: 3600 }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prospectId = verifyManagerToken(String(req.query.t ?? ''));
      const access = prospectId ? await managerAccessFor(prospectId) : null;
      if (!access) {
        res.status(404).send(page('Lien expiré',
          'Cette démonstration n’est plus disponible. Écrivez-nous et nous la remettons en place.'));
        return;
      }
      issueSession(req, res, signToken(access.user));
      res.redirect(302, inviteLinks(access.code, access.slug).demoUrl.replace('/?c=', '/admin?c='));
    } catch (err) { next(err as Error); }
  });

export default router;

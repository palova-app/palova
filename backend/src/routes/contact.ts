import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { SupportService } from '../services/platform/support.service';
import { rateLimit } from '../middleware/rateLimit';
import { saveSupportAttachments, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from '../services/platform/supportAttachment';
import { CONTACT_ERROR_STATUS } from '../errors/statusTables/contact';
import { routeErrorHandler } from '../errors/routeErrorHandler';
import { contactSpamSignals, isContactSpam, parseElapsed } from '../services/platform/contactSpam';

const router = Router();
const supportService = new SupportService();

const handleError = routeErrorHandler(CONTACT_ERROR_STATUS);

const attachmentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES } });

/**
 * Formulaire public de contact (prospects). SANS authentification — d'où deux gardes :
 *
 * 1. Limitation par IP : sans elle, cette route est un relais d'e-mails ouvert.
 * 2. Pot de miel `website` : champ masqué en CSS que seuls les robots remplissent. On répond
 *    200 sans rien transmettre — un 4xx leur apprendrait que le piège existe, et il leur
 *    suffirait de vider le champ au coup suivant. ⚠️ Le pot de miel est vérifié APRÈS le
 *    parsing multer (le champ n'existe qu'une fois le formulaire décodé) mais AVANT tout appel
 *    à saveSupportAttachments : un robot piégé ne laisse jamais de fichier sur le disque.
 * 3. Signes de robot (`contactSpam.ts`, 2026-12-07) : chrono du formulaire absent ou trop court,
 *    adresse jetable, lien dans le message. UN signe → la demande part, marquée « robot ? » ;
 *    DEUX ou plus → 200 muet, comme le pot de miel. Le log garde la trace de ce qui est écarté.
 *
 * ⚠️ Les champs texte sont lus UN À UN, jamais par spread : un `req.body` étalé laisserait un
 * appelant injecter ce qu'il veut dans le payload de l'issue (labels, titre…).
 */
router.post(
  '/',
  rateLimit({ bucket: 'contact', by: 'ip', max: 5, windowSec: 3600 }),
  (req: Request, res: Response, next: NextFunction) => {
    attachmentUpload.array('files', MAX_ATTACHMENTS)(req, res, async (err: unknown) => {
      try {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') throw new Error('ATTACHMENT_TOO_LARGE');
        if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') throw new Error('TOO_MANY_ATTACHMENTS');
        if (err) throw err as Error;

        const body = (req.body ?? {}) as Record<string, unknown>;
        if (typeof body.website === 'string' && body.website.trim() !== '') {
          res.status(200).json({ ok: true });
          return;
        }
        const inquiry = {
          name: String(body.name ?? ''),
          email: String(body.email ?? ''),
          club: String(body.club ?? ''),
          message: String(body.message ?? ''),
        };
        const signals = contactSpamSignals({ ...inquiry, elapsedMs: parseElapsed(body.elapsedMs) });
        if (isContactSpam(signals)) {
          console.log('[contact] demande écartée (robot probable) :', signals.join(', '), '—', inquiry.name.slice(0, 80));
          res.status(200).json({ ok: true });
          return;
        }
        const files = Array.isArray(req.files) ? req.files : [];
        const attachments = await saveSupportAttachments(files);
        await supportService.createPublicInquiry({ ...inquiry, spamSignals: signals }, attachments);
        res.status(200).json({ ok: true });
      } catch (e) { handleError(e, res, next); }
    });
  },
);

export default router;

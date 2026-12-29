import { Router, Request, Response } from 'express';
import path from 'path';
import { SUPPORT_DIR } from '../utils/uploads';
import { ATTACHMENT_NAME_RE, verifyAttachment } from '../services/platform/supportAttachment';

const router = Router();

const CONTENT_TYPE: Record<string, string> = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
};

/**
 * Fichier privé de pièce jointe support, servi sur lien signé (posé dans l'issue GitHub par
 * support.service.ts). Nom hors ATTACHMENT_NAME_RE, signature absente/fausse ou fichier déjà
 * purgé → 404 dans TOUS les cas : un 403 confirmerait au tâtonnement qu'un fichier a existé
 * à ce nom. Image → inline (GitHub l'affiche en vignette) ; PDF → attachment + nosniff,
 * jamais rendu en ligne sur notre domaine.
 */
router.get('/:name', (req: Request, res: Response) => {
  const name = typeof req.params.name === 'string' ? req.params.name : '';
  const sig = typeof req.query.t === 'string' ? req.query.t : '';
  if (!ATTACHMENT_NAME_RE.test(name) || !verifyAttachment(name, sig)) { res.status(404).end(); return; }

  const ext = path.extname(name).slice(1);
  const disposition = ext === 'pdf' ? 'attachment' : 'inline';
  res.sendFile(
    path.join(SUPPORT_DIR, name),
    {
      headers: {
        'Content-Type': CONTENT_TYPE[ext],
        'Content-Disposition': `${disposition}; filename="${name}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    },
    (err) => { if (err && !res.headersSent) res.status(404).end(); },
  );
});

export default router;

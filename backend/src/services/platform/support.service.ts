// backend/src/services/platform/support.service.ts
// Tickets support club → Palova : crée une issue GitHub dans le repo privé dédié
// (GITHUB_SUPPORT_REPO) via un fine-grained PAT scopé Issues-only — le staff club ne
// voit jamais GitHub. Rien n'est stocké en base : GitHub Issues est la source de vérité.
import { prisma } from '../../db/prisma';
import { sendMail } from '../../email/mailer';
import { PALOVA_BRAND } from '../../email/templates/layout';
import { buildSupportAckEmail } from '../../email/templates/support';
import { operatorContactEmail, siteDomain } from '../../utils/operator';
import { AttachmentRef, attachmentExpiryLabel } from './supportAttachment';

export type SupportCategory = 'BUG' | 'QUESTION' | 'SUGGESTION' | 'BILLING';

export const SUPPORT_CATEGORIES: Record<SupportCategory, { label: string; ghLabel: string }> = {
  BUG:        { label: 'Bug',         ghLabel: 'bug' },
  QUESTION:   { label: 'Question',    ghLabel: 'question' },
  SUGGESTION: { label: 'Suggestion',  ghLabel: 'suggestion' },
  BILLING:    { label: 'Facturation', ghLabel: 'facturation' },
};

export interface SupportTicketInput { category: SupportCategory; subject: string; description: string }
export interface TicketContext {
  clubName: string; clubSlug: string;
  senderName: string; senderEmail: string; senderRole: string;
  /** Palier billing observé (Club.activeMemberCount) — contexte de tri, null si inconnu. */
  activeMemberCount: number | null;
}

const GITHUB_TIMEOUT_MS = 10_000;

/**
 * Crée l'issue. N'est appelée QUE si les deux variables sont posées (`submitTicket` le vérifie).
 * throw = échec réseau ou HTTP → repli e-mail ; `null` = HTTP 200 sans numéro exploitable,
 * cas où l'issue EXISTE quand même : surtout pas de repli, il ferait un doublon.
 */
async function createGithubIssue(p: { title: string; body: string; labels: string[] }): Promise<number | null> {
  const token = process.env.GITHUB_SUPPORT_TOKEN;
  const repo = process.env.GITHUB_SUPPORT_REPO;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GITHUB_TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(p),
    });
    if (!res.ok) throw new Error(`GITHUB_HTTP_${res.status}`);
    const data = (await res.json()) as { number?: number };
    return typeof data.number === 'number' ? data.number : null;
  } finally {
    clearTimeout(timer);
  }
}

/** Repli : le ticket part par e-mail. Lève `SUPPORT_UNAVAILABLE` si même ça échoue. */
async function emailFallback(payload: { title: string; body: string }): Promise<null> {
  const fallbackTo = process.env.SUPPORT_FALLBACK_EMAIL || operatorContactEmail();
  try {
    await sendMail({ to: fallbackTo, subject: payload.title, text: payload.body });
  } catch (e) {
    console.error('[support] repli email échoué aussi', (e as Error).message);
    throw new Error('SUPPORT_UNAVAILABLE');
  }
  return null;
}

/**
 * Dépose un ticket : issue GitHub, repli e-mail si GitHub échoue, erreur seulement si les DEUX
 * échouent — jamais de ticket perdu en silence.
 *
 * Partagé par le support club (authentifié) et le formulaire public /contact : un prospect ne
 * doit pas être moins bien servi qu'un client, et surtout ne pas emprunter un second chemin
 * d'envoi qui dériverait de celui-ci.
 *
 * ⚠️ **GitHub NON CONFIGURÉ est un cas de repli en production**, pas un cas neutre. Jusqu'au
 * 2026-08-12 il rendait `null` sans rien envoyer : le ticket finissait dans les logs du
 * conteneur, l'appelant recevait un 201 « bien reçu », et personne n'était prévenu — soit
 * l'exact contraire de ce que promet le paragraphe ci-dessus, sur une prod où les trois
 * variables `GITHUB_SUPPORT_*` / `SUPPORT_FALLBACK_EMAIL` n'ont jamais été posées. Le
 * formulaire public en dépend aussi, donc les demandes d'ouverture de club des prospects.
 * ⚠️ **En dev et sous jest, on s'en tient au log** : le repli exigerait un SMTP joignable, et
 * son échec ferait lever `SUPPORT_UNAVAILABLE` à un poste de développement.
 */
export async function submitTicket(payload: { title: string; body: string; labels: string[] }): Promise<number | null> {
  if (!process.env.GITHUB_SUPPORT_TOKEN || !process.env.GITHUB_SUPPORT_REPO) {
    console.log('[support] GitHub non configuré — ticket :', payload.title);
    if (process.env.NODE_ENV !== 'production') return null;
    return emailFallback(payload);
  }
  try {
    return await createGithubIssue(payload);
  } catch (err) {
    console.error('[support] issue GitHub échouée, repli email', (err as Error).message);
    return emailFallback(payload);
  }
}

function attachmentLines(attachments: AttachmentRef[], nowIso: string): string[] {
  if (attachments.length === 0) return [];
  const expiry = attachmentExpiryLabel(new Date(nowIso));
  return [
    '',
    '---',
    '',
    `**Pièces jointes** — conservées jusqu'au ${expiry}`,
    ...attachments.map((a) => (a.kind === 'image' ? `![${a.label}](${a.url})` : `[${a.label}](${a.url})`)),
  ];
}

/** Payload d'issue GitHub. La description est citée (`> `) : neutralise titres/mentions markdown. */
export function buildIssuePayload(
  ctx: TicketContext, input: SupportTicketInput, nowIso: string, attachments: AttachmentRef[] = [],
): { title: string; body: string; labels: string[] } {
  const meta = SUPPORT_CATEGORIES[input.category];
  const quoted = input.description.split('\n').map((l) => `> ${l}`).join('\n');
  return {
    title: `[${meta.label}] ${input.subject} — ${ctx.clubName}`,
    labels: [meta.ghLabel],
    body: [
      `**Club** : ${ctx.clubName} (${ctx.clubSlug}.${siteDomain()})`,
      `**Expéditeur** : ${ctx.senderName} (${ctx.senderEmail}) — ${ctx.senderRole}`,
      `**Catégorie** : ${meta.label}`,
      `**Membres actifs** : ${ctx.activeMemberCount ?? '?'}`,
      `**Date** : ${nowIso}`,
      '',
      '---',
      '',
      quoted,
      ...attachmentLines(attachments, nowIso),
    ].join('\n'),
  };
}

export interface PublicInquiryInput {
  name: string; email: string; club?: string; message: string;
  /** Un seul signe de robot (cf. contactSpam.ts) : la demande part, mais marquée. */
  spamSignals?: string[];
}

/**
 * Payload d'issue pour une demande de prospect (formulaire public /contact).
 *
 * ⚠️ Le message est cité (`> `) comme celui d'un ticket club : une saisie ANONYME mérite encore
 * moins de confiance, elle ne doit pas pouvoir forger titres ni mentions dans nos issues.
 */
export function buildInquiryPayload(
  input: PublicInquiryInput, nowIso: string, attachments: AttachmentRef[] = [],
): { title: string; body: string; labels: string[] } {
  const name = input.name.trim();
  const club = (input.club ?? '').trim();
  const quoted = input.message.split('\n').map((l) => `> ${l}`).join('\n');
  const suspect = (input.spamSignals ?? []).length > 0;
  return {
    title: `[Prospect${suspect ? ' — robot ?' : ''}] ${club || name}`,
    labels: ['prospect'],
    body: [
      ...(suspect ? [`**⚠️ Robot possible** : ${input.spamSignals!.join(', ')}`, ''] : []),
      `**Nom** : ${name}`,
      `**E-mail** : ${input.email.trim()}`,
      `**Club** : ${club || '—'}`,
      `**Date** : ${nowIso}`,
      '',
      '---',
      '',
      quoted,
      ...attachmentLines(attachments, nowIso),
    ].join('\n'),
  };
}

function assertValidInquiry(input: PublicInquiryInput): void {
  const name = (input.name ?? '').trim();
  const email = (input.email ?? '').trim();
  const message = (input.message ?? '').trim();
  if (name.length < 2 || name.length > 80) throw new Error('VALIDATION_ERROR');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 160) throw new Error('VALIDATION_ERROR');
  if ((input.club ?? '').length > 120) throw new Error('VALIDATION_ERROR');
  if (message.length < 10 || message.length > 5000) throw new Error('VALIDATION_ERROR');
}

function assertValidInput(input: SupportTicketInput): void {
  const subject = (input.subject ?? '').trim();
  const description = (input.description ?? '').trim();
  if (!SUPPORT_CATEGORIES[input.category]) throw new Error('VALIDATION_ERROR');
  if (subject.length < 3 || subject.length > 120) throw new Error('VALIDATION_ERROR');
  if (description.length < 10 || description.length > 5000) throw new Error('VALIDATION_ERROR');
}

export class SupportService {
  async createTicket(
    clubId: string, userId: string, input: SupportTicketInput, attachments: AttachmentRef[] = [],
  ): Promise<{ number: number | null }> {
    assertValidInput(input);
    const [club, user, member] = await Promise.all([
      prisma.club.findUnique({ where: { id: clubId }, select: { name: true, slug: true, activeMemberCount: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } }),
      prisma.clubMember.findUnique({ where: { userId_clubId: { userId, clubId } }, select: { role: true } }),
    ]);
    if (!club || !user) throw new Error('VALIDATION_ERROR');

    const clean: SupportTicketInput = { ...input, subject: input.subject.trim(), description: input.description.trim() };
    const payload = buildIssuePayload({
      clubName: club.name, clubSlug: club.slug,
      senderName: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim(),
      senderEmail: user.email, senderRole: member?.role ?? 'STAFF',
      activeMemberCount: club.activeMemberCount ?? null,
    }, clean, new Date().toISOString(), attachments);

    const number = await submitTicket(payload);

    const ack = buildSupportAckEmail({ number, subject: clean.subject, clubName: club.name, brand: PALOVA_BRAND });
    sendMail({ to: user.email, subject: ack.subject, html: ack.html, text: ack.text })
      .catch((e) => console.error('[support] accusé de réception échoué', (e as Error).message));

    return { number };
  }

  /**
   * Demande d'un prospect (formulaire public, NON authentifié).
   *
   * Rien n'est stocké en base : GitHub Issues — ou l'e-mail de repli — reste la source de
   * vérité, comme pour les tickets club. Pas d'accusé de réception : il partirait vers une
   * adresse non vérifiée, ce qui ferait de cette route un émetteur d'e-mails vers des tiers.
   */
  async createPublicInquiry(input: PublicInquiryInput, attachments: AttachmentRef[] = []): Promise<{ number: number | null }> {
    assertValidInquiry(input);
    const number = await submitTicket(buildInquiryPayload(input, new Date().toISOString(), attachments));
    return { number };
  }
}

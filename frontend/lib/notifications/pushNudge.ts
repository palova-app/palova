import type { PushStatus } from '@/lib/hooks/usePush';

/** Ce que l'invitation doit proposer — ou rien du tout. */
export type PushNudgeState = 'hidden' | 'ask' | 'install';

/**
 * Décision PURE de l'invitation à activer les notifications.
 * cf. docs/superpowers/specs/2026-09-13-demande-activation-push-design.md
 *
 * ⚠️ `denied` rend `hidden`, et c'est le point central : une permission refusée ne se rouvre
 * que dans les réglages du navigateur, hors de portée de la page. Proposer « Activer » à
 * quelqu'un pour qui ça ne peut pas marcher est pire que ne rien proposer.
 * ⚠️ Sans session, rien à faire non plus : l'abonnement se range sur un compte.
 */
export function pushNudgeState(o: { signedIn: boolean; push: PushStatus }): PushNudgeState {
  if (!o.signedIn) return 'hidden';
  if (o.push === 'ios-needs-install') return 'install';
  if (o.push === 'default') return 'ask';
  return 'hidden';
}

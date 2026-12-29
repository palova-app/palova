/** Longueur plancher des mots de passe fictifs — ils vivent dans la base de PRODUCTION. */
export const DEMO_PASSWORD_MIN = 12;

export interface DemoPasswords {
  /** Comptes gérant et staff. ⚠️ N'est JAMAIS annoncé nulle part. */
  password: string;
  /** Comptes joueurs, et eux seuls. `undefined` = non configuré, rien n'est annoncé. */
  playerPassword?: string;
}

/**
 * Les deux mots de passe des comptes de démonstration, lus dans l'environnement.
 *
 * ⚠️ **Pourquoi deux.** `populateDemoClub` n'en posait qu'un, sur les joueurs, le staff ET le
 * gérant — dont l'adresse est `gerant.<slug>@demo.palova.fr`, où le slug est le sous-domaine
 * écrit dans la lettre. Annoncer ce mot de passe donnait donc le back-office de toutes les
 * démonstrations à qui possède un lien.
 *
 * ⚠️ **`DEMO_PLAYER_PASSWORD` absente ou trop courte ⇒ traitée comme absente, sans lever.**
 * Le déploiement se défait en retirant la variable (motif `INVITE_COOKIE_SECRET`), et la tâche
 * de nuit ne doit pas s'arrêter parce qu'un environnement ne l'a pas posée.
 *
 * ⚠️ **Aucun repli sur `password`** : ce serait rouvrir la faille en silence.
 */
export function demoPasswordsFromEnv(): DemoPasswords {
  const password = process.env.DEMO_PASSWORD || '';
  if (password.length < DEMO_PASSWORD_MIN) throw new Error('DEMO_PASSWORD_MISSING');

  const player = process.env.DEMO_PLAYER_PASSWORD || '';
  return { password, playerPassword: player.length >= DEMO_PASSWORD_MIN ? player : undefined };
}

/**
 * Valeur témoin de `token` quand une session existe (spec 2026-09-30). Le vrai jeton vit dans
 * un cookie HttpOnly que la page ne peut pas lire. Les ~65 composants qui se passent `token`
 * et testent `if (!token)` gardent leur sens ; `lib/api.ts` ne transforme jamais ce marqueur
 * en en-tête. Le paramètre disparaît à l'étape 3.
 *
 * Module NEUTRE (ni client ni serveur) : `useAuth.ts` est `'use client'`, et `api.ts` est
 * aussi importé par du code serveur — une constante lue depuis un module client y serait une
 * référence client, pas la chaîne.
 */
export const SESSION_MARKER = 'session-cookie';

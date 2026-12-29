/**
 * Coupe les notifications « fire-and-forget » (`safeNotify`) pendant les tests sur vraie base.
 *
 * Pourquoi : `confirmReservation` et `addReservationParticipant` lancent des emails sans les
 * attendre. Ces envois lisent la base APRÈS la fin du test, donc après `prisma.$disconnect()` :
 * Prisma se reconnecte tout seul, ouvre un nouveau pool pg… alors que Jest a déjà démonté
 * l'environnement du fichier. `require('net')` y rend `undefined`, d'où l'erreur aléatoire de
 * la CI : « TypeError: Cannot read properties of undefined (reading 'Socket') » (pg/lib/stream.js),
 * qui fait échouer un fichier dont tous les tests sont pourtant verts.
 *
 * Ces tests éprouvent les transactions, pas les emails : on remplace les notifications par des
 * fonctions vides.
 */
jest.mock('../email/notifications');

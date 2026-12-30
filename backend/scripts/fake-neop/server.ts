/**
 * Lance la fausse serrure : npx ts-node scripts/fake-neop/server.ts → http://localhost:4010
 * N'écoute que sur ce poste, et refuse de démarrer sur un serveur de production.
 */
import { createFakeNeop, FAKE_LOGIN, FAKE_PASSWORD } from './fakeNeop';

if (process.env.NODE_ENV === 'production') {
  console.error('Faux Neop : interdit en production.');
  process.exit(1);
}
const port = Number(process.env.FAKE_NEOP_PORT ?? 4010);
createFakeNeop().app.listen(port, '127.0.0.1', () => {
  console.log(`Fausse serrure : http://localhost:${port}`);
  console.log(`Dans Palova : identifiant « ${FAKE_LOGIN} », mot de passe « ${FAKE_PASSWORD} »`);
});

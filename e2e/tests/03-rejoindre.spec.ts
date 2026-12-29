import { test, expect, enter, login } from '../fixtures';

test('un deuxième joueur rejoint une partie et l’organisateur le voit', async ({ page, newPlayer }) => {
  await enter(page);
  await login(page, 'player2');
  await page.goto('/parties');
  const card = page.locator('[id^="open-match-"]');
  await expect(card).toHaveCount(1);
  const matchId = (await card.getAttribute('id'))!.slice('open-match-'.length);
  await card.getByRole('button', { name: "Rejoindre l'équipe 2", exact: true }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Rejoindre cette partie', exact: true });
  await expect(sheet.getByText('Régler au club', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Rejoindre la partie', exact: true }).click();
  await expect(sheet).toBeHidden();
  // Le lien partagé et la page détaillée portent le même identifiant que la carte.
  await page.goto('/parties/' + matchId);
  await expect(page).toHaveURL(/\/parties\/[^/?#]+$/);
  const matchUrl = page.url();
  // Le nom est abrégé sur téléphone, pour le joueur comme pour l'organisateur.
  const joinedPlayerName = /Jade (?:Second|S\.)/;
  await expect(page.getByRole('button', { name: joinedPlayerName }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quitter', exact: true })).toBeVisible();
  const organizer = await newPlayer('player1');
  await organizer.goto(matchUrl);
  await expect(organizer.getByRole('button', { name: joinedPlayerName }).first()).toBeVisible();
});

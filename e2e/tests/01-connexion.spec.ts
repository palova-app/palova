import { test, expect, enter, login } from '../fixtures';

test('un joueur se connecte puis se déconnecte', async ({ page, errors }) => {
  await enter(page);
  await login(page, 'player1');
  await page.getByRole('button', { name: /^Mon profil/ }).click();
  const menu = page.getByRole('menu', { name: 'Mon profil' });
  await expect(menu.getByText('Jules Premier')).toBeVisible();
  await menu.getByText('Se déconnecter').click();
  // La déconnexion renvoie sur l'écran de connexion.
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  void errors;
});

import { test as base, expect, Page, BrowserContext } from '@playwright/test';
import { DateTime } from 'luxon';

export const ACCOUNTS = {
  staff: 'staff@e2e.palova.test',
  player1: 'joueur1@e2e.palova.test',
  player2: 'joueur2@e2e.palova.test',
} as const;
export type Account = keyof typeof ACCOUNTS;

/** Même valeur que `E2E.inviteCode` (backend/src/utils/e2eGuard.ts) — les deux doivent rester égales. */
export const INVITE_CODE = 'E2ETST';
export const COURT_1 = 'Terrain E2E 1';
export const COURT_2 = 'Terrain E2E 2';

const PASSWORD = process.env.E2E_PASSWORD ?? '';

/** Libellé du jour dans le sélecteur de dates (`DateSelector` : « Jeu 1 »), au fuseau du club. */
export function dayChipLabel(plusDays: number): string {
  const WEEKDAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const d = DateTime.now().setZone('Europe/Paris').plus({ days: plusDays });
  return `${WEEKDAYS[d.weekday % 7]} ${d.day}`;
}

/**
 * Garde console et réseau : un parcours échoue sur toute erreur console ou toute réponse 5xx de
 * l'API — un écran qui « s'affiche » en avalant une 500 n'est pas un écran qui marche.
 */
function watch(page: Page, errors: string[]) {
  page.on('console', (m) => {
    // Le traçage Playwright instrumente aussi srcdoc : Chrome refuse son script
    // dans l'aperçu sandboxé. Reproduit avec un simple <p>, sans script applicatif.
    // Le parcours communication vérifie séparément le sandbox et le HTML reçu.
    const expectedPreviewBlock = new URL(page.url()).pathname === '/admin/broadcast'
      && m.text() === "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.";
    if (m.type() === 'error' && !expectedPreviewBlock) errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
}

/** Pose le cookie d'invitation (page « sur invitation ») puis écarte la bannière de consentement. */
export async function enter(page: Page) {
  await page.goto(`/?c=${INVITE_CODE}`);
  const refuse = page.getByRole('button', { name: 'Refuser' });
  // La bannière apparaît APRÈS l'hydratation : un `isVisible()` immédiat la ratait, et elle
  // restait posée en bas d'écran pour tout le parcours. On lui laisse quelques secondes.
  const shown = await refuse.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false);
  if (shown) await refuse.click();
}

/** Connexion PAR L'ÉCRAN (jamais par l'API : c'est la session réelle qu'on veut prouver). */
export async function login(page: Page, who: Account) {
  if (!PASSWORD) throw new Error('E2E_PASSWORD absent');
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill(ACCOUNTS[who]);
  // Le champ porte aussi le bouton « Afficher le mot de passe » : on vise le champ, pas le bouton.
  await page.getByRole('textbox', { name: /^Mot de passe/ }).fill(PASSWORD);
  const signedIn = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const response = await signedIn;
  expect(response.ok(), 'connexion serveur acceptée').toBe(true);
  const identity = await response.json();
  expect(identity.user.email, 'le compte réellement connecté').toBe(ACCOUNTS[who]);
  if (who === 'staff') {
    await expect(page).toHaveURL(/\/admin(?:\/|$)/);
    await expect(page.getByRole('button', { name: /^Mon profil/ })
      .or(page.getByRole('button', { name: 'Afficher le menu', exact: true }))).toBeVisible();
  } else {
    await expect(page.getByRole('button', { name: /^Mon profil/ })).toBeVisible();
  }
}

type Fixtures = { errors: string[]; newPlayer: (who: Account) => Promise<Page> };

export const test = base.extend<Fixtures>({
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    watch(page, errors);
    await use(errors);
    expect(errors, 'erreurs console ou 5xx pendant le parcours').toEqual([]);
  }, { auto: true }],
  /** Un second joueur dans son PROPRE contexte (cookies séparés). */
  newPlayer: async ({ browser, baseURL, locale, timezoneId, viewport, isMobile, hasTouch, errors }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (who) => {
      const ctx = await browser.newContext({ baseURL, locale, timezoneId, viewport, isMobile, hasTouch });
      opened.push(ctx);
      const p = await ctx.newPage();
      watch(p, errors);
      await enter(p);
      await login(p, who);
      return p;
    });
    for (const c of opened) await c.close();
  },
});

export { expect };

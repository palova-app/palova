import { readThemeMode, writeThemeMode, THEME_COOKIE, THEME_LEGACY_KEY } from '@/lib/theme/themeMode';

afterEach(() => {
  document.cookie = `${THEME_COOKIE}=; path=/; max-age=0`;
  localStorage.clear();
});

test('readThemeMode renvoie null quand rien n’a été choisi', () => {
  expect(readThemeMode()).toBeNull();
});

test('aller-retour cookie : nuit', () => {
  writeThemeMode('floodlit');
  expect(document.cookie).toContain(`${THEME_COOKIE}=floodlit`);
  expect(readThemeMode()).toBe('floodlit');
});

test('aller-retour cookie : jour', () => {
  writeThemeMode('daylight');
  expect(readThemeMode()).toBe('daylight');
});

test('une valeur inconnue est ignorée', () => {
  document.cookie = `${THEME_COOKIE}=midnight; path=/`;
  expect(readThemeMode()).toBeNull();
});

// Repli : le choix des visiteurs déjà passés vit encore dans le localStorage de LEUR
// origine — il doit continuer d'être lu (c'est aussi ce dont se sert la skill `verify`).
test('le localStorage historique sert de repli', () => {
  localStorage.setItem(THEME_LEGACY_KEY, 'floodlit');
  expect(readThemeMode()).toBe('floodlit');
});

test('le cookie partagé l’emporte sur le localStorage historique', () => {
  localStorage.setItem(THEME_LEGACY_KEY, 'floodlit');
  writeThemeMode('daylight');
  expect(readThemeMode()).toBe('daylight');
});

test('un localStorage historique illisible ne fait pas tomber la lecture', () => {
  localStorage.setItem(THEME_LEGACY_KEY, 'sepia');
  expect(readThemeMode()).toBeNull();
});

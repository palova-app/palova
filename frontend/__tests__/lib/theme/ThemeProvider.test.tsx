import { render, screen, act } from '@testing-library/react';
import { ThemeProvider, useTheme } from '@/lib/theme/ThemeProvider';
import { THEME_COOKIE, THEME_LEGACY_KEY } from '@/lib/theme/themeMode';

function Probe() {
  const { mode, toggle } = useTheme();
  return <button onClick={toggle}>{mode}</button>;
}

afterEach(() => {
  document.cookie = `${THEME_COOKIE}=; path=/; max-age=0`;
  localStorage.clear();
});

test('sans choix mémorisé, le mode par défaut du club s’applique', () => {
  render(<ThemeProvider defaultMode="floodlit"><Probe /></ThemeProvider>);
  expect(screen.getByRole('button')).toHaveTextContent('floodlit');
});

// LE bug : le mode nuit choisi sur le site d'un club (`demo.palova.fr`) était rangé en
// localStorage, cloisonné par ORIGINE — la plateforme (`palova.fr`) repartait en jour.
test('le mode choisi ailleurs sur le domaine est repris (cookie partagé)', () => {
  document.cookie = `${THEME_COOKIE}=floodlit; path=/`;
  render(<ThemeProvider><Probe /></ThemeProvider>);
  expect(screen.getByRole('button')).toHaveTextContent('floodlit');
});

test('le choix l’emporte sur le mode par défaut du club', () => {
  document.cookie = `${THEME_COOKIE}=daylight; path=/`;
  render(<ThemeProvider defaultMode="floodlit"><Probe /></ThemeProvider>);
  expect(screen.getByRole('button')).toHaveTextContent('daylight');
});

test('basculer écrit le choix dans le cookie partagé', () => {
  render(<ThemeProvider><Probe /></ThemeProvider>);
  act(() => { screen.getByRole('button').click(); });
  expect(screen.getByRole('button')).toHaveTextContent('floodlit');
  expect(document.cookie).toContain(`${THEME_COOKIE}=floodlit`);
});

// Migration : un visiteur qui avait déjà choisi avant ce correctif ne doit pas avoir à
// re-basculer — sa préférence remonte dans le cookie dès sa première page.
test('un choix historique en localStorage est repris ET migré vers le cookie', () => {
  localStorage.setItem(THEME_LEGACY_KEY, 'floodlit');
  render(<ThemeProvider><Probe /></ThemeProvider>);
  expect(screen.getByRole('button')).toHaveTextContent('floodlit');
  expect(document.cookie).toContain(`${THEME_COOKIE}=floodlit`);
});

test('sans choix mémorisé, rien n’est écrit (le défaut du club reste maître)', () => {
  render(<ThemeProvider defaultMode="floodlit"><Probe /></ThemeProvider>);
  expect(document.cookie).not.toContain(THEME_COOKIE);
});

jest.mock('@sentry/nextjs');
import * as Sentry from '@sentry/nextjs';
import { initSentry, IGNORED_ERRORS } from '@/lib/observability';

// Sentry compare en SOUS-CHAINE, sur le message de l'exception (getPossibleEventMessages
// + stringMatchesSomePattern) : le test reproduit exactement cette semantique.
const ignored = (message: string) => IGNORED_ERRORS.some((p) => message.includes(p));

describe('initSentry (frontend)', () => {
  beforeEach(() => (Sentry.init as jest.Mock).mockClear());

  it('ne fait rien sans DSN', () => {
    expect(initSentry(undefined)).toBe(false);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it('initialise avec un DSN', () => {
    expect(initSentry('https://k@glitchtip.example/2')).toBe(true);
    expect(Sentry.init).toHaveBeenCalledTimes(1);
  });

  it('passe la liste des bruits a ignorer', () => {
    initSentry('https://k@glitchtip.example/2');
    expect((Sentry.init as jest.Mock).mock.calls[0][0]).toMatchObject({
      ignoreErrors: IGNORED_ERRORS,
    });
  });

  it('ignore la coupure de flux d un prefetch annule', () => {
    // Message exact remonte par GlitchTip (PALOVA-FRONTEND-2, 12/09/2026) sur un
    // GET /?_rsc=... porteur de next-router-prefetch: 1.
    expect(ignored('The destination stream closed early.')).toBe(true);
  });

  it('ne masque pas une vraie panne', () => {
    // Garde non-vacante : la liste doit rester etroite. Un backend injoignable ou un
    // plantage de rendu doivent continuer a remonter.
    expect(ignored('connect ECONNREFUSED 127.0.0.1:3001')).toBe(false);
    expect(ignored("Cannot read properties of undefined (reading 'slug')")).toBe(false);
  });
});

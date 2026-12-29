jest.mock('next/headers', () => ({
  headers: jest.fn(async () => ({ get: (k: string) => (k === 'x-club-slug' ? (globalThis as any).__slug : null) })),
}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('@/components/content/ContentShell', () => ({ ContentShell: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/content/FaqView', () => ({ FaqView: () => null }));

import { redirect } from 'next/navigation';
import FaqPage, { generateMetadata } from '../app/faq/page';

const redirectMock = redirect as unknown as jest.Mock;

afterEach(() => {
  jest.clearAllMocks();
  (globalThis as any).__slug = undefined;
});

describe('generateMetadata /faq', () => {
  it('titre plateforme, toujours (la page redirige avant sur un hôte club)', async () => {
    const meta = await generateMetadata();
    expect(meta.title).toBe('FAQ | Palova');
  });
});

describe('FaqPage', () => {
  it('hôte club → redirige vers /aide', async () => {
    (globalThis as any).__slug = 'demo';
    await FaqPage();
    expect(redirectMock).toHaveBeenCalledWith('/aide');
  });

  it('hôte plateforme → pas de redirection', async () => {
    await FaqPage();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

import '@testing-library/jest-dom';

// jsdom n'implémente pas matchMedia (utilisé par useInstallPrompt pour détecter
// le mode standalone PWA) : stub neutre « ne matche jamais ».
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});

// jsdom n'implémente ni IntersectionObserver ni ResizeObserver. Stubs neutres :
// les tests qui veulent piloter l'intersection surchargent global.IntersectionObserver localement.
class IOStub {
  constructor(_cb: unknown, _opts?: unknown) {}
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}
class ROStub {
  constructor(_cb: unknown) {}
  observe() {}
  unobserve() {}
  disconnect() {}
}
// @ts-expect-error - stub jsdom (IOStub n'expose pas root/rootMargin/thresholds)
global.IntersectionObserver = IOStub;
global.ResizeObserver = ROStub;

// jsdom n'implémente pas le défilement programmatique d'un élément (pas de layout) :
// sans ces stubs, tout composant qui appelle scrollTo/scrollBy au montage plante la suite
// (kiosque d'annonces, rails de cartes). Inertes ; les suites qui veulent observer les
// appels posent leur propre jest.fn() par-dessus — d'où `configurable`.
for (const name of ['scrollTo', 'scrollBy'] as const) {
  Object.defineProperty(Element.prototype, name, { value: () => {}, writable: true, configurable: true });
}

// jsdom n'implémente pas `Blob.text()` (donc `File.text()`), que tout navigateur sert depuis
// 2020. ⚠️ Sans ce comblement, un composant qui lit un fichier déposé par l'utilisateur part
// dans sa branche d'ERREUR sous jest — et un test qui croit vérifier la lecture d'un CSV
// vérifie en réalité le message « fichier illisible ». Implémentation par FileReader, que
// jsdom fournit, lui.
if (typeof Blob !== 'undefined' && typeof Blob.prototype.text !== 'function') {
  Object.defineProperty(Blob.prototype, 'text', {
    configurable: true, writable: true,
    value(this: Blob) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    },
  });
}

// jsdom n'implémente pas la géolocalisation : stub par défaut « refuse » (les tests
// qui veulent un succès surchargent navigator.geolocation.getCurrentPosition localement).
Object.defineProperty(global.navigator, 'geolocation', {
  configurable: true,
  value: { getCurrentPosition: (_ok: PositionCallback, err?: PositionErrorCallback) => err?.({ code: 1 } as GeolocationPositionError) },
});

// jsdom n'implémente pas EventSource. Stub inerte pour les composants qui ouvrent
// un flux SSE au montage (ClubReserve…) ; les suites qui testent le flux lui-même
// (chat, live) définissent leur propre fake par-dessus.
if (typeof (global as any).EventSource === 'undefined') {
  class EventSourceStub {
    onmessage: unknown = null;
    onerror: unknown = null;
    onopen: unknown = null;
    close(): void { /* inerte */ }
    addEventListener(): void { /* inerte */ }
    removeEventListener(): void { /* inerte */ }
  }
  (global as any).EventSource = EventSourceStub;
}

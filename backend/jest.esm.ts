/**
 * sanitize-html (≥ 2.18) s'appuie sur des paquets publiés en modules ES seulement. Node 22.12+ les
 * charge tel quel, Jest sous Node 22 non : on les convertit, eux seuls, pour les tests.
 */
export const esmTransform = {
  transform: {
    '^.+\\.ts$': 'ts-jest',
    '^.+\\.js$': ['ts-jest', { isolatedModules: true, diagnostics: false, tsconfig: { allowJs: true, module: 'commonjs', target: 'es2022', esModuleInterop: true } }],
  } as Record<string, string | [string, Record<string, unknown>]>,
  transformIgnorePatterns: ['/node_modules/(?!(?:htmlparser2|domutils|domhandler|dom-serializer|domelementtype|entities)/)'],
};

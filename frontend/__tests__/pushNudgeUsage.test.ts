import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Garde de PORTÉE (idiome de fontTitleUsage.test.ts) : `usePush` ne doit être appelé que par le
// rendu unique de l'invitation et par la page de réglages, qui porte l'interrupteur historique.
// Toute autre surface doit monter <PushNudge/>, jamais refabriquer le geste — c'est exactement
// le piège des « calculs jumeaux » qui a déjà mordu trois fois sur ce produit.
const ROOT = join(__dirname, '..');

function sources(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${e}`;
    if (statSync(join(ROOT, rel)).isDirectory()) sources(rel, acc);
    else if (/\.tsx?$/.test(e)) acc.push(rel);
  }
  return acc;
}

describe('portée de usePush', () => {
  it('n’est appelé que par PushNudge et par la page de réglages', () => {
    const callers = ['app', 'components', 'lib']
      .flatMap((d) => sources(d))
      .filter((f) => readFileSync(join(ROOT, f), 'utf8').includes('usePush('));
    expect(callers.sort()).toEqual([
      'app/me/notifications/settings/page.tsx',
      'components/notifications/PushNudge.tsx',
      'lib/hooks/usePush.ts',
    ]);
  });
});

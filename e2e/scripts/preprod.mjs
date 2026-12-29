import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const key = process.env.E2E_SSH_KEY;
if (!key) throw new Error('E2E_SSH_KEY requis (chemin de la clé SSH de préproduction).');
const host = 'root@203.0.113.10'; // VM préprod dédiée, jamais la prod.
const sshArgs = ['-i', key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host];
function remote(python) {
  const result = spawnSync('ssh', [...sshArgs, 'python3 -'], { input: python, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || 'Commande préprod interrompue.\n');
    throw new Error('Vérification préprod échouée.');
  }
  return result.stdout;
}
const verify = `from pathlib import Path
import subprocess
env = dict(line.split('=', 1) for line in Path('/srv/palova/.env.preprod').read_text().splitlines() if '=' in line and not line.startswith('#'))
assert subprocess.check_output(['docker', 'exec', 'palova-backend-1', 'node', '-p', 'process.env.FRONTEND_ROOT_DOMAINS'], text=True).strip() == 'preprod.palova.fr', 'Cette machine doit être la préprod'
`;

if (process.argv.includes('--prepare')) {
  remote(verify + "Path('/tmp/palova-e2e-tools').mkdir(mode=0o700, exist_ok=True)\n");
  for (const [source, name] of [
    ['backend/scripts/e2eReset.ts', 'e2eReset.ts'],
    ['backend/src/utils/e2eGuard.ts', 'e2eGuard.ts'],
  ]) {
    const copy = spawnSync('scp', ['-i', key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10',
      resolve(root, source), host + ':/tmp/palova-e2e-tools/' + name], { encoding: 'utf8', windowsHide: true });
    if (copy.status !== 0) throw new Error('Copie des outils E2E échouée.');
  }
  const result = remote(verify + `
import secrets
import subprocess
p = Path('/srv/palova/.env.preprod')
password = env.get('E2E_PASSWORD') or secrets.token_urlsafe(24)
assert len(password) >= 12, 'Mot de passe E2E trop court'
lines = [line for line in p.read_text().splitlines() if not line.startswith(('E2E_RESET_ALLOWED=', 'E2E_PASSWORD='))]
lines += ['E2E_RESET_ALLOWED=1', 'E2E_PASSWORD=' + password]
p.write_text('\\n'.join(lines) + '\\n')
commands = [
    ['docker', 'cp', '/tmp/palova-e2e-tools/e2eReset.ts', 'palova-backend-1:/app/scripts/e2eReset.ts'],
    ['docker', 'cp', '/tmp/palova-e2e-tools/e2eGuard.ts', 'palova-backend-1:/app/src/utils/e2eGuard.ts'],
    ['docker', 'exec', '-e', 'E2E_RESET_ALLOWED=1', '-e', 'E2E_PASSWORD=' + password,
     'palova-backend-1', 'node', '-r', 'ts-node/register', 'scripts/e2eReset.ts'],
]
for command in commands:
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        print(result.stderr)
        raise SystemExit(result.returncode)
    print(result.stdout, end='')
`);
  process.stdout.write(result);
}

if (process.argv.includes('--test')) {
  const password = remote(verify + "assert len(env.get('E2E_PASSWORD', '')) >= 12, 'E2E_PASSWORD absent'\nprint(env['E2E_PASSWORD'], end='')\n");
  const result = spawnSync(process.execPath,
    [resolve(root, 'e2e/node_modules/@playwright/test/cli.js'), 'test', '--output=test-results-preprod'],
    { cwd: resolve(root, 'e2e'), stdio: 'inherit', windowsHide: true,
      env: { ...process.env, E2E_BASE_URL: 'https://e2e.preprod.palova.fr', E2E_PASSWORD: password } });
  process.exitCode = result.status ?? 1;
}
if (!process.argv.includes('--prepare') && !process.argv.includes('--test')) {
  throw new Error('Choisir --prepare et/ou --test.');
}

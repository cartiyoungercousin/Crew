import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const out = resolve(value('out', join(root, '.store-test')));
const subject = value('subject', 'CN=CrewLocalTest');
const password = value('password', 'crewtest');
if (!/^CN=[A-Za-z0-9 ._-]+$/.test(subject))
  throw new Error(`Use a simple subject like CN=CrewLocalTest (got ${subject}).`);
mkdirSync(out, { recursive: true });

const key = join(out, 'test-cert.key');
const crt = join(out, 'test-cert.crt');
const cnf = join(out, 'test-cert.cnf');
const pfx = join(out, 'test-cert.pfx');
// A code-signing certificate
writeFileSync(
  cnf,
  [
    '[req]',
    'distinguished_name = dn',
    'x509_extensions = ext',
    'prompt = no',
    '[dn]',
    `CN = ${subject.slice(3)}`,
    '[ext]',
    'basicConstraints = critical,CA:FALSE',
    'keyUsage = critical,digitalSignature',
    'extendedKeyUsage = critical,codeSigning',
    '',
  ].join('\n'),
);

const openssl = (opensslArgs) => {
  const result = spawnSync('openssl', opensslArgs, { stdio: 'inherit' });
  if (result.error || result.status !== 0)
    throw new Error(
      `openssl ${opensslArgs[0]} failed${result.error ? `: ${result.error.message}` : ''}. Is openssl on the PATH?`,
    );
};
openssl([
  'req',
  '-x509',
  '-newkey',
  'rsa:2048',
  '-nodes',
  '-keyout',
  key,
  '-out',
  crt,
  '-days',
  '30',
  '-sha256',
  '-config',
  cnf,
]);
openssl([
  'pkcs12',
  '-export',
  '-inkey',
  key,
  '-in',
  crt,
  '-out',
  pfx,
  '-passout',
  `pass:${password}`,
  '-keypbe',
  'PBE-SHA1-3DES',
  '-certpbe',
  'PBE-SHA1-3DES',
  '-macalg',
  'sha1',
]);
rmSync(key, { force: true });
rmSync(cnf, { force: true });
console.log(
  `\nTest certificate written (valid 30 days): ${pfx}\n  password: ${password}\n  public part: ${crt}`,
);

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = parseEnv(readFileSync(resolve(root, '.env'), 'utf8'));
const origin = `http://localhost:${env.ADMIN_HTTP_PORT || 4555}`;
async function json(path, options = {}) {
  const response = await fetch(origin + path, {...options, signal: AbortSignal.timeout(30000)});
  const result = await response.json();
  assert.ok(response.ok, `${path}: ${response.status}`);
  return result;
}
const page = await fetch(origin);
assert.equal(page.status, 200);
assert.equal(new URL(page.url).pathname, '/admin');
assert.equal((await fetch(origin + '/images/fish.svg')).status, 200);
assert.equal((await json('/api/v1/health')).ok, true);
const cors = await fetch(origin + '/api/v1/me/avatar', {method: 'OPTIONS', headers: {
  Origin: 'http://localhost:9099', 'Access-Control-Request-Method': 'PUT',
  'Access-Control-Request-Headers': 'authorization,content-type'
}});
assert.equal(cors.status, 204);
assert.equal(cors.headers.get('access-control-allow-origin'), 'http://localhost:9099');
const login = await json('/api/v1/auth/login', {method: 'POST', headers: {
  'Content-Type': 'application/json', Origin: origin
}, body: JSON.stringify({email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD})});
const headers = {Authorization: `Bearer ${login.token}`, Origin: origin};
let overview;
let sharedPictures = 0;
try {
  overview = await json('/api/v1/admin/overview', {headers});
  const bundled = JSON.parse(readFileSync(resolve(root, '../app-side/assets/data/catalog.json'), 'utf8'));
  const images = [...new Set([...bundled.fish,...bundled.recipes].map(item=>item.image))];
  for (const image of images) {
    const picture = await fetch(origin+'/api/v1/media/bundled?image='+encodeURIComponent(image));
    assert.equal(picture.status,200);
    const expected = readFileSync(resolve(root,'../app-side',image));
    const actual = Buffer.from(await picture.arrayBuffer());
    assert.equal(createHash('sha256').update(actual).digest('hex'),createHash('sha256').update(expected).digest('hex'));
    sharedPictures++;
  }
  assert.equal(overview.fish, bundled.fish.length);
  assert.equal(overview.recipes, bundled.recipes.length);
  assert.ok((await json('/api/v1/sync/manifest')).release, 'Publish the shared catalog first');
} finally {
  await json('/api/v1/auth/logout', {method: 'POST', headers: {...headers, 'Content-Type': 'application/json'}, body: '{}'});
}
const services = execFileSync('docker', ['compose', 'ps', '--services', '--status', 'running'], {
  cwd: root, encoding: 'utf8'
}).trim().split(/\r?\n/).sort();
assert.deepEqual(services, ['admin', 'mysql', 'phpmyadmin']);
const report = {origin, rootRedirect: '/admin', apiHealth: true, administratorLogin: true,
  browserCors: true, services, applicationContainers: 1, databaseContainers: 1, phpMyAdmin: (await fetch('http://localhost:9909')).ok,
  sharedPictures, exactImageBytesMatch: true, fish: overview.fish, recipes: overview.recipes, publishedCatalog: true,
  checkedAt: new Date().toISOString()};
mkdirSync(resolve(root, 'reports'), {recursive: true});
writeFileSync(resolve(root, 'reports/unified-docker-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));

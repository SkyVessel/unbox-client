import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));

test('desktop uses a separate identifier and no production update channel', () => {
  const config = json('src-tauri/tauri.conf.json');
  assert.equal(config.identifier, 'dev.unbox.community');
  assert.deepEqual(config.plugins.updater.endpoints, []);
  assert.equal(config.plugins.updater.pubkey, '');
  assert.equal(config.version, json('package.json').version);
  assert.equal(existsSync('src-tauri/resources/social-config.json'), false);
});

test('private services and beta roster are absent', () => {
  for (const path of ['cloudflare', 'deploy', 'cape-studio/service', 'src-tauri/src/shared_worlds']) {
    assert.equal(existsSync(path), false, path);
  }
  for (const path of ['app/src/Updates.tsx', 'app/src/cape/gallery.js', 'src-tauri/src/social.rs',
    'src-tauri/src/main.rs', 'src-tauri/src/updates.rs', 'src-tauri/src/auth.rs']) {
    assert.doesNotMatch(read(path), /\.workers\.dev|beta-accounts\.json|\.hobing\.link/i, path);
  }
});

test('desktop and game module use the same code license', () => {
  assert.equal(json('package.json').license, 'GPL-3.0-only');
  assert.equal(json('client-mod/src/main/resources/fabric.mod.json').license, 'GPL-3.0-only');
  assert.match(read('src-tauri/Cargo.toml'), /^license = "GPL-3\.0-only"$/m);
});

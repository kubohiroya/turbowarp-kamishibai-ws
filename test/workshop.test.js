import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {buildOptions, projectFiles, describeBuildError} from '../src/sb3-build.js';
import {createBuildHandler, buildInWorker} from '../src/worker.js';
import {fetchVerifiedFile} from '../src/materials.js';
import {createWorkshopStore} from '../src/store.js';
import {activeMediaCount, trackMedia, stopAllMedia} from '../src/media.js';

test('the public modules load without a DOM or a Node-only application dependency', async () => {
  for (const file of await readdir(new URL('../src/', import.meta.url))) {
    await import('@kubohiroya/turbowarp-kamishibai-ws/' + file);
  }
});

test('browser build accepts two unrelated file sets and rejects collisions and escaping paths', async () => {
  const app = {
    dsl4BuildDefaultLimits: {maxSourceBytes: 100},
    validateDsl4ExternalSourceManifest: (data) => data,
    createDsl4ProductionSourceFrontend: () => ({}),
    createDsl4MemoryFileSystem: (files) => files,
    createDsl4PoseNetRemoteDescriptor: () => 'pose',
  };
  for (const name of ['sky', 'ocean']) {
    const entryPath = name + '.k4.yml';
    const files = projectFiles({[entryPath]: 'title: ' + name}, {'art/main.svg': new Uint8Array(2)});
    const options = buildOptions(app, {
      entryPath,
      files,
      runtimeExtensionSource: name,
      baseSb3Bytes: new Uint8Array(),
    });
    assert.equal(options.sourceManifest.path, entryPath);
    assert.equal(options.fileSystem['/project/' + entryPath], 'title: ' + name);
    assert.equal(await options.poseNetBundle({network: 'allowed'}), 'pose');
    await assert.rejects(options.poseNetBundle({network: 'forbidden'}), {code: 'WS-NETWORK'});
  }
  assert.throws(() => projectFiles({a: 1}, {a: 2}), {code: 'WS-PROJECT-FILE'});
  assert.throws(() => projectFiles({'../x': 1}), {code: 'WS-PROJECT-FILE'});
});

test('material downloads verify size and digest', async () => {
  const entry = {path: 'a', size: 3, sha256: createHash('sha256').update('abc').digest('hex')};
  const fetchBody = (value) =>
    fetchVerifiedFile(entry, 'https://example.org/', async () => new Response(value));
  assert.equal(new TextDecoder().decode(await fetchBody('abc')), 'abc');
  await assert.rejects(fetchBody('abd'), /壊れ/);
  await assert.rejects(fetchBody('abcd'), /壊れ/);
});

test('worker transfers only the selected slice and returns build diagnostics', async () => {
  const results = [];
  const handle = createBuildHandler(
    async ({fail}) => {
      if (fail) throw Object.assign(new Error('invalid'), {code: 'K4-TEST'});
      return {bytes: new Uint8Array([0, 1, 2, 3]).subarray(1, 3)};
    },
    describeBuildError,
    (...args) => results.push(args),
  );
  await handle({data: {}});
  assert.deepEqual([...new Uint8Array(results[0][1][0])], [1, 2]);
  await handle({data: {fail: true}});
  assert.equal(results[1][0].error.code, 'K4-TEST');
  await assert.rejects(buildInWorker({request: {signal: AbortSignal.abort()}}), {name: 'AbortError'});
});

test('storage namespace is explicit and media cleanup is idempotent', () => {
  assert.throws(() => createWorkshopStore(''), TypeError);
  assert.notEqual(createWorkshopStore('a').store, createWorkshopStore('b').store);
  let stopped = 0;
  trackMedia({getTracks: () => [{stop: () => stopped++}]});
  stopAllMedia();
  stopAllMedia();
  assert.equal(stopped, 1);
  assert.equal(activeMediaCount(), 0);
});

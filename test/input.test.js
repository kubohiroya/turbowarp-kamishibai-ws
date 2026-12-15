import assert from 'node:assert/strict';
import test from 'node:test';
import {detectImageFormat, validateImageFile} from '../src/image-format.js';
import {applyChromaKey, computeImageLayout} from '../src/image-layout.js';
import {
  ModelUrlError,
  normalizeModelUrl,
  validateModelMetadata,
  verifyTeachableMachineModel,
} from '../src/model-url.js';
import {
  ERROR_MESSAGES,
  buildEmbedUrl,
  describeChildError,
  isStickState,
  parseChildMessage,
} from '../src/stick-figure-bridge.js';
const DEFAULT_ADJUST = {offsetX: 0, offsetY: 0, scale: 1};
const ALLOWED_MODEL_HOSTS = ['teachablemachine.withgoogle.com', 'models.example.org'];
const REQUIRED_MODEL_CLASSES = ['stand', 'jump'];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1];
const WEBP = [...Buffer.from('RIFF'), 0x24, 0, 0, 0, ...Buffer.from('WEBPVP8 ')];

test('画像形式をマジックバイトで判定する', () => {
  assert.equal(detectImageFormat(Uint8Array.from(PNG)), 'image/png');
  assert.equal(detectImageFormat(Uint8Array.from(JPEG)), 'image/jpeg');
  assert.equal(detectImageFormat(Uint8Array.from(WEBP)), 'image/webp');
  assert.equal(detectImageFormat(Uint8Array.from(Buffer.from('GIF89a......'))), null);
  assert.equal(detectImageFormat(Uint8Array.from(Buffer.from('<svg xmlns="'))), null);
  assert.equal(detectImageFormat(Uint8Array.from(Buffer.from('RIFF\0\0\0\0WAVE'))), null);
  assert.equal(detectImageFormat(Uint8Array.from([0x89, 0x50])), null);
});

test('拡張子やMIMEではなく中身で検証し、日本語で理由を返す', async () => {
  const maxBytes = 1024;
  assert.deepEqual(
    await validateImageFile(new Blob([Uint8Array.from(PNG)], {type: 'image/jpeg'}), {maxBytes}),
    {ok: true, mime: 'image/png'},
  );
  const fake = await validateImageFile(new Blob(['not an image'], {type: 'image/png'}), {maxBytes});
  assert.equal(fake.ok, false);
  assert.match(fake.ok ? '' : fake.message, /PNG・JPEG・WebP/u);
  const empty = await validateImageFile(new Blob([]), {maxBytes});
  assert.match(empty.ok ? '' : empty.message, /空/u);
  const large = await validateImageFile(new Blob([new Uint8Array(2 * 1024 * 1024)]), {
    maxBytes: 1024 * 1024,
  });
  assert.match(large.ok ? '' : large.message, /1MBまで/u);
});

test('モデルURLを正規化し、HTTPS・許可ホスト・パスを検証する', () => {
  const options = {allowedHosts: ALLOWED_MODEL_HOSTS};
  assert.equal(
    normalizeModelUrl(' https://teachablemachine.withgoogle.com/models/AbC-12_x/ ', options),
    'https://teachablemachine.withgoogle.com/models/AbC-12_x/',
  );
  assert.equal(
    normalizeModelUrl('https://teachablemachine.withgoogle.com/models/AbC/model.json?x=1#y', options),
    'https://teachablemachine.withgoogle.com/models/AbC/',
  );
  assert.equal(
    normalizeModelUrl('https://teachablemachine.withgoogle.com/models/AbC', options),
    'https://teachablemachine.withgoogle.com/models/AbC/',
  );
  assert.equal(
    normalizeModelUrl('https://models.example.org/kamishibai/20260630/6and7/metadata.json', options),
    'https://models.example.org/kamishibai/20260630/6and7/',
  );
  const cases = [
    ['', 'empty'],
    ['teachablemachine', 'invalid'],
    ['http://teachablemachine.withgoogle.com/models/AbC/', 'not-https'],
    ['https://example.com/models/AbC/', 'host'],
    ['https://teachablemachine.withgoogle.com:8080/models/AbC/', 'host'],
    ['https://teachablemachine.withgoogle.com.evil.example/models/AbC/', 'host'],
    ['https://user:pw@teachablemachine.withgoogle.com/models/AbC/', 'invalid'],
    ['https://teachablemachine.withgoogle.com/train/pose', 'path'],
  ];
  for (const [input, code] of cases) {
    assert.throws(
      () => normalizeModelUrl(input, options),
      (error) => {
        assert(error instanceof ModelUrlError);
        assert.equal(error.code, code, input);
        assert.match(error.message, /[ぁ-んァ-ン]/u);
        return true;
      },
    );
  }
});

const poseMetadata = {
  packageName: '@teachablemachine/pose',
  labels: ['stand', 'jump', 'rejected'],
  modelSettings: {posenet: {}},
};

test('metadata.json のモデル種別とクラス名を検証する', () => {
  assert.deepEqual(
    validateModelMetadata(poseMetadata, {requiredClasses: REQUIRED_MODEL_CLASSES}).labels,
    ['stand', 'jump', 'rejected'],
  );
  assert.throws(
    () =>
      validateModelMetadata(
        {...poseMetadata, packageName: '@teachablemachine/image'},
        {requiredClasses: ['stand']},
      ),
    /「画像」のモデル/u,
  );
  assert.throws(
    () =>
      validateModelMetadata(
        {...poseMetadata, labels: ['Stand', 'jump']},
        {requiredClasses: ['stand', 'jump']},
      ),
    /クラス名「stand」が見つかりません（今のクラス：Stand、jump）/u,
  );
  assert.throws(() => validateModelMetadata(null, {requiredClasses: ['stand']}), /metadata\.json/u);
});

function fakeFetch(routes) {
  return async (url) => {
    const body = routes[url];
    if (body === undefined) return new Response('not found', {status: 404});
    if (body instanceof Error) throw body;
    if (typeof body === 'string') return new Response(body, {status: 200});
    return Response.json(body);
  };
}

test('model.json / metadata.json を取得して検証する', async () => {
  const base = 'https://teachablemachine.withgoogle.com/models/AbC/';
  const model = {modelTopology: {}, weightsManifest: [{paths: ['./weights.bin']}]};
  const ok = await verifyTeachableMachineModel(base, {
    fetch: fakeFetch({
      [base + 'model.json']: model,
      [base + 'metadata.json']: poseMetadata,
      [base + 'weights.bin']: 'weight',
    }),
    requiredClasses: REQUIRED_MODEL_CLASSES,
  });
  assert.deepEqual(ok.labels, ['stand', 'jump', 'rejected']);
  for (const [paths, reason] of [
    [['weights.bin'], /weights\.bin/u],
    [['../other'], /場所/u],
    [['https://example.org/model'], /場所/u],
    [[], /一覧/u],
  ]) {
    const broken = {...model, weightsManifest: [{paths}]};
    await assert.rejects(
      verifyTeachableMachineModel(base, {
        fetch: fakeFetch({[base + 'model.json']: broken, [base + 'metadata.json']: poseMetadata}),
        requiredClasses: REQUIRED_MODEL_CLASSES,
      }),
      reason,
    );
  }
  await assert.rejects(
    verifyTeachableMachineModel(base, {
      fetch: fakeFetch({[base + 'metadata.json']: poseMetadata}),
      requiredClasses: ['stand'],
    }),
    /model\.json が見つかりません/u,
  );
  await assert.rejects(
    verifyTeachableMachineModel(base, {
      fetch: fakeFetch({
        [base + 'model.json']: new TypeError('Failed to fetch'),
        [base + 'metadata.json']: poseMetadata,
      }),
      requiredClasses: ['stand'],
    }),
    /通信の状態/u,
  );
  await assert.rejects(
    verifyTeachableMachineModel(base, {
      fetch: fakeFetch({[base + 'model.json']: '<html>', [base + 'metadata.json']: poseMetadata}),
      requiredClasses: ['stand'],
    }),
    /読み取れません/u,
  );
});

test('回転中心が書き出し画像の中央に来るよう配置する', () => {
  const adjust = {...DEFAULT_ADJUST, padding: 40, pivotX: 240, pivotY: 240};
  const centered = computeImageLayout({imageWidth: 800, imageHeight: 400, canvasSize: 480, adjust});
  assert.deepEqual(centered.preview, {dx: 40, dy: 140, dw: 400, dh: 200});
  assert.deepEqual(centered.export, centered.preview);
  const moved = computeImageLayout({
    imageWidth: 800,
    imageHeight: 400,
    canvasSize: 480,
    adjust: {...adjust, offsetX: 10, pivotX: 200, pivotY: 300},
  });
  assert.deepEqual(moved.preview, {dx: 50, dy: 140, dw: 400, dh: 200});
  assert.deepEqual(moved.export, {dx: 90, dy: 80, dw: 400, dh: 200});
  assert.throws(
    () => computeImageLayout({imageWidth: 0, imageHeight: 1, canvasSize: 480, adjust}),
    /大きさ/u,
  );
});

test('緑の背景を透明にし、境界はなめらかにする', () => {
  const pixels = Uint8ClampedArray.from([0, 255, 0, 255, 200, 40, 30, 255, 45, 225, 45, 255]);
  const cleared = applyChromaKey(pixels, {tolerance: 40});
  assert.equal(cleared, 1);
  assert.equal(pixels[3], 0);
  assert.equal(pixels[7], 255);
  assert(pixels[11] > 0 && pixels[11] < 255, '緑に近い色は半透明にする');
});

test('契約1: 埋め込みURLと子からのメッセージを検証する', () => {
  const url = new URL(
    buildEmbedUrl('https://example.test/demo/vendor/stick-figure-draw/index.html', {
      parentOrigin: 'https://example.test',
      slots: 1,
      ws: 'demo',
    }),
  );
  assert.equal(url.searchParams.get('embed'), '1');
  assert.equal(url.searchParams.get('slots'), '1');
  assert.equal(url.searchParams.get('parentOrigin'), 'https://example.test');
  assert.equal(url.searchParams.get('ws'), 'demo');
  assert.throws(() => buildEmbedUrl('https://example.test/', {parentOrigin: '*'}));
  const child = {};
  const expected = {childWindow: child, childOrigin: 'https://example.test'};
  const png = new Blob([Uint8Array.from(PNG)], {type: 'image/png'});
  const envelope = {
    protocol: 'stick-figure-draw',
    version: 1,
    type: 'exported',
    requestId: 'r1',
    payload: {slot: 1, png, width: 720, height: 720},
  };
  assert.equal(
    parseChildMessage({origin: 'https://example.test', source: child, data: envelope}, expected)
      ?.requestId,
    'r1',
  );
  assert.equal(
    parseChildMessage({origin: 'https://evil.example', source: child, data: envelope}, expected),
    null,
  );
  assert.equal(
    parseChildMessage({origin: 'https://example.test', source: {}, data: envelope}, expected),
    null,
  );
  assert.equal(
    parseChildMessage(
      {origin: 'https://example.test', source: child, data: {...envelope, version: 2}},
      expected,
    ),
    null,
  );
  assert.equal(
    parseChildMessage(
      {
        origin: 'https://example.test',
        source: child,
        data: {...envelope, payload: {slot: 1, png: new Blob(['x'], {type: 'image/jpeg'})}},
      },
      expected,
    ),
    null,
  );
  assert.equal(
    parseChildMessage(
      {origin: 'https://example.test', source: child, data: {...envelope, type: 'export'}},
      expected,
    ),
    null,
  );
  assert.equal(
    parseChildMessage(
      {
        origin: 'https://example.test',
        source: child,
        data: {...envelope, payload: {...envelope.payload, slot: 0}},
      },
      expected,
    ),
    null,
    'slot は1はじまり',
  );
  const state = {
    current: 1,
    poses: [
      {
        x: 360,
        y: 400,
        spine: -90,
        head: 0,
        armL: [195, 0],
        armR: [165, 0],
        legL: [97, 0],
        legR: [83, 0],
      },
    ],
  };
  assert.equal(
    parseChildMessage(
      {
        origin: 'https://example.test',
        source: child,
        data: {
          protocol: 'stick-figure-draw',
          version: 1,
          type: 'state',
          requestId: 'r2',
          payload: {state},
        },
      },
      expected,
    )?.type,
    'state',
  );
  assert.equal(
    parseChildMessage(
      {
        origin: 'https://example.test',
        source: child,
        data: {
          protocol: 'stick-figure-draw',
          version: 1,
          type: 'state',
          requestId: 'r2',
          payload: {state: {}},
        },
      },
      expected,
    ),
    null,
  );
});

test('契約1: state の形とエラーコードの説明', () => {
  assert.equal(isStickState({current: 1, poses: [{x: 1, y: 2}]}), true);
  assert.equal(isStickState({current: 0, poses: [{x: 1, y: 2}]}), false);
  assert.equal(isStickState({current: 2, poses: [{x: 1, y: 2}]}), false);
  assert.equal(isStickState({current: 1, poses: []}), false);
  for (const code of [
    'invalid-message',
    'invalid-slot',
    'invalid-state',
    'export-failed',
    'invalid-ws',
  ]) {
    assert.equal(describeChildError({code}), ERROR_MESSAGES[code]);
    assert.match(ERROR_MESSAGES[code], /[ぁ-ん]/u);
  }
  assert.match(describeChildError({code: 'something'}), /something/u);
});

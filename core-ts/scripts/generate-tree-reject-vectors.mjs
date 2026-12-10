/**
 * Sinh `spec/vectors/tree/rejects.json` — các cây/commit sai mà server và client
 * phải **từ chối** (`spec/format.md` §7.1–§7.4, §8).
 *
 * Chạy: `npm run vectors:tree-reject` (build rồi chạy script này).
 *
 * Mỗi ca có `objects` (các object của cây, kèm mã băm đúng với thân), `root`
 * (mã băm của object cần đọc) và `error` (mã lỗi mong đợi).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonicalize, hashObject } from '../dist/index.js';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(dirname(scriptDir));
const outFile = join(repoRoot, 'spec', 'vectors', 'tree', 'rejects.json');

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const BLOB_BODY = canonicalize({
  geom: { position: [0, 0, 0] },
  props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  type: 'Point',
  v: 1,
});
const BLOB_HASH = hashObject('blob', BLOB_BODY);

const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

/**
 * Dựng một cây (root + layer tree + bucket + blob).
 *
 * @param layers mỗi lớp: `{ name, props, buckets: [[key, objects]] }`
 * @param rootLayers mỗi mục: `[KEY, chi so layer]` — thứ tự giữ nguyên để tạo cây
 *   không sắp xếp
 * @param extra khoá lạ thêm vào bucket / layer / root
 */
function buildTree({ layers, rootLayers, extraBucket, extraLayer, extraRoot }) {
  const objects = [{ kind: 'blob', value: JSON.parse(BLOB_BODY) }];
  const layerHashes = [];

  for (const layer of layers) {
    const bucketEntries = [];
    for (const [key, bucketObjects] of layer.buckets) {
      const bucketBody = canonicalize({
        objects: bucketObjects,
        t: 'bucket',
        v: 1,
        ...(extraBucket ?? {}),
      });
      const bucketHash = hashObject('tree', bucketBody);
      objects.push({ kind: 'tree', value: JSON.parse(bucketBody) });
      bucketEntries.push([key, bucketHash]);
    }
    const layerBody = canonicalize({
      buckets: bucketEntries,
      name: layer.name,
      props: layer.props ?? PROPS,
      t: 'layer',
      v: 1,
      ...(extraLayer ?? {}),
    });
    const layerHash = hashObject('tree', layerBody);
    objects.push({ kind: 'tree', value: JSON.parse(layerBody) });
    layerHashes.push(layerHash);
  }

  const rootBody = canonicalize({
    layers: rootLayers.map(([key, index]) => [key, layerHashes[index]]),
    t: 'root',
    v: 1,
    ...(extraRoot ?? {}),
  });
  const rootHash = hashObject('tree', rootBody);
  objects.push({ kind: 'tree', value: JSON.parse(rootBody) });
  return { objects, root: rootHash };
}

/** Cây đơn giản: một layer, một bucket, một oid. */
function simpleTree(options = {}) {
  return buildTree({
    layers: [
      {
        name: options.name ?? 'A',
        props: options.props ?? PROPS,
        buckets: options.buckets ?? [['3f', [[OID_1, BLOB_HASH]]]],
      },
    ],
    rootLayers: options.rootLayers ?? [['A', 0]],
    extraBucket: options.extraBucket,
    extraLayer: options.extraLayer,
    extraRoot: options.extraRoot,
  });
}

const cases = [];

function add(name, built, reason) {
  cases.push({ name, ...built, error: { code: 'bad_object', reason } });
}

// ---------------------------------------------------------------- bat bien cay
add(
  'oid-o-hai-layer',
  (() => {
    const bucketBody = canonicalize({ objects: [[OID_1, BLOB_HASH]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerA = canonicalize({
      buckets: [['3f', bucketHash]],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const layerB = canonicalize({
      buckets: [['3f', bucketHash]],
      name: 'B',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const rootBody = canonicalize({
      layers: [
        ['A', hashObject('tree', layerA)],
        ['B', hashObject('tree', layerB)],
      ],
      t: 'root',
      v: 1,
    });
    return {
      objects: [
        { kind: 'blob', value: JSON.parse(BLOB_BODY) },
        { kind: 'tree', value: JSON.parse(bucketBody) },
        { kind: 'tree', value: JSON.parse(layerA) },
        { kind: 'tree', value: JSON.parse(layerB) },
        { kind: 'tree', value: JSON.parse(rootBody) },
      ],
      root: hashObject('tree', rootBody),
    };
  })(),
  'tree_invariant',
);

add('bucket-sai-tien-to', simpleTree({ buckets: [['aa', [[OID_1, BLOB_HASH]]]] }), 'tree_invariant');
add(
  'bucket-khong-sap-xep',
  simpleTree({
    buckets: [
      [
        '3f',
        [
          [OID_2, BLOB_HASH],
          [OID_1, BLOB_HASH],
        ],
      ],
    ],
  }),
  'tree_invariant',
);
add(
  'bucket-trung-oid',
  simpleTree({
    buckets: [
      [
        '3f',
        [
          [OID_1, BLOB_HASH],
          [OID_1, BLOB_HASH],
        ],
      ],
    ],
  }),
  'tree_invariant',
);
add('bucket-rong', simpleTree({ buckets: [['3f', []]] }), 'tree_invariant');
add(
  'layer-buckets-khong-sap-xep',
  simpleTree({
    buckets: [
      ['cf', [[OID_3, BLOB_HASH]]],
      ['3f', [[OID_1, BLOB_HASH]]],
    ],
  }),
  'tree_invariant',
);
add(
  'root-layers-khong-sap-xep',
  buildTree({
    layers: [
      { name: 'A', buckets: [['3f', [[OID_1, BLOB_HASH]]]] },
      { name: 'B', buckets: [['3f', [[OID_2, BLOB_HASH]]]] },
    ],
    rootLayers: [
      ['B', 1],
      ['A', 0],
    ],
  }),
  'tree_invariant',
);
add('key-lech-ten-layer', simpleTree({ rootLayers: [['B', 0]] }), 'tree_invariant');

// ---------------------------------------------------------------- ten layer co ky tu cam
for (const [label, ch] of [
  ['lt', '<'],
  ['gt', '>'],
  ['slash', '/'],
  ['backslash', '\\'],
  ['quote', '"'],
  ['colon', ':'],
  ['semicolon', ';'],
  ['question', '?'],
  ['star', '*'],
  ['pipe', '|'],
  ['comma', ','],
  ['equal', '='],
]) {
  add(`ten-layer-ky-tu-cap-${label}`, simpleTree({ name: `A${ch}B` }), 'bad_schema');
}
add('ten-layer-ky-tu-dieu-khien', simpleTree({ name: 'AB' }), 'bad_schema');

// ---------------------------------------------------------------- props sai
add('props-color-sai', simpleTree({ props: { ...PROPS, color: 'purple' } }), 'bad_schema');
add('props-linetype-bylayer', simpleTree({ props: { ...PROPS, linetype: 'bylayer' } }), 'bad_schema');
add('props-lineweight-byblock', simpleTree({ props: { ...PROPS, lineweight: 'byblock' } }), 'bad_schema');
add(
  'props-thieu-color',
  simpleTree({ props: { linetype: 'continuous', lineweight: 'default' } }),
  'bad_schema',
);
add(
  'props-description-qua-255',
  simpleTree({ props: { ...PROPS, description: 'x'.repeat(256) } }),
  'bad_schema',
);

// ---------------------------------------------------------------- khoa la
add('khoa-la-o-bucket', simpleTree({ extraBucket: { extra: 1 } }), 'bad_schema');
add('khoa-la-o-layer', simpleTree({ extraLayer: { extra: 1 } }), 'bad_schema');
add('khoa-la-o-root', simpleTree({ extraRoot: { extra: 1 } }), 'bad_schema');

// ---------------------------------------------------------------- oid / hash sai
add(
  'oid-khong-phai-uuid-v4',
  simpleTree({ buckets: [['3f', [['3f2a9c10-7b1e-1d2a-9c55-0a1b2c3d4e5f', BLOB_HASH]]]] }),
  'bad_schema',
);
add(
  'hash-khong-phai-64-hex',
  simpleTree({ buckets: [['3f', [[OID_1, 'zz'.repeat(32)]]]] }),
  'bad_schema',
);

// ---------------------------------------------------------------- tham chieu sai loai
add(
  'tham-chieu-sai-loai',
  (() => {
    const layerBody = canonicalize({
      buckets: [['3f', BLOB_HASH]],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const rootBody = canonicalize({
      layers: [['A', hashObject('tree', layerBody)]],
      t: 'root',
      v: 1,
    });
    return {
      objects: [
        { kind: 'blob', value: JSON.parse(BLOB_BODY) },
        { kind: 'tree', value: JSON.parse(layerBody) },
        { kind: 'tree', value: JSON.parse(rootBody) },
      ],
      root: hashObject('tree', rootBody),
    };
  })(),
  'bad_reference_kind',
);

// ---------------------------------------------------------------- commit sai
function commitCase(name, value, reason = 'bad_schema') {
  const body = canonicalize(value);
  cases.push({
    name,
    objects: [{ kind: 'commit', value: JSON.parse(body) }],
    root: hashObject('commit', body),
    error: { code: 'bad_object', reason },
  });
}

const GOOD_COMMIT = {
  author: { id: 12, name: 'Thăm dò' },
  message: 'Hiện trạng 01/2020',
  parents: [],
  time: '2026-10-16T09:00:00Z',
  tree: 'a'.repeat(64),
  v: 1,
};

commitCase('commit-time-rac', { ...GOOD_COMMIT, time: 'khong-phai-thoi-gian' });
commitCase('commit-time-ngay-gia', { ...GOOD_COMMIT, time: '2026-02-30T09:00:00Z' });
commitCase('commit-ba-cha', {
  ...GOOD_COMMIT,
  parents: ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)],
});
commitCase('commit-cha-trung', { ...GOOD_COMMIT, parents: ['a'.repeat(64), 'a'.repeat(64)] });
commitCase('commit-message-rong', { ...GOOD_COMMIT, message: '' });
commitCase('commit-message-toan-khoang-trang', { ...GOOD_COMMIT, message: '   ' });
commitCase('commit-author-id-am', { ...GOOD_COMMIT, author: { id: -1, name: 'X' } });
commitCase('commit-author-id-0', { ...GOOD_COMMIT, author: { id: 0, name: 'X' } });
commitCase('commit-thieu-author-name', { ...GOOD_COMMIT, author: { id: 12 } });
commitCase('commit-thieu-tree', { ...GOOD_COMMIT, tree: undefined });
commitCase('commit-v-khong-phai-1', { ...GOOD_COMMIT, v: 2 });

// ---------------------------------------------------------------- ghi file
const vectors = cases.map((entry) => ({
  name: entry.name,
  objects: entry.objects.map((object) => {
    const body = canonicalize(object.value);
    return { kind: object.kind, body, hash: hashObject(object.kind, body) };
  }),
  root: entry.root,
  error: entry.error,
}));

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(vectors, null, 2)}\n`, { encoding: 'utf8' });
console.log(`tree/rejects.json: ${vectors.length} ca`);
console.log(outFile);

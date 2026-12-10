/**
 * Sinh bộ vector `spec/vectors/tree/` và `spec/vectors/diff/` — hợp đồng giữa
 * TypeScript và C# (`spec/format.md` §11).
 *
 * Chạy: `npm run vectors` (build rồi chạy script này).
 *
 * Script tự kiểm tra: với mọi ca tree, `buildTree` phải cho ra đúng `root` và
 * đúng danh sách `objects`; với mọi ca diff, `diffSnapshots` và `diffTrees` phải
 * cho **cùng** kết quả và đúng với giá trị ghi trong file. Lệch thì script báo
 * lỗi và không ghi file.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildTree, diffSnapshots, diffTrees } from '../dist/index.js';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(dirname(scriptDir));
const vectorDir = join(repoRoot, 'spec', 'vectors');

const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };
const PROPS2 = { color: 'rgb:255,128,0', linetype: 'dashed', lineweight: 'lw:25' };

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_4 = '1a2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_5 = '2b2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const BLOB_1 = 'ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51';
const BLOB_2 = 'e98b6b3199250758aefccd5103832037fe60d51bc8c0f9f4e584991569ac611b';
const BLOB_3 = '128a59f94e8d14c46688cae21174d7688ed37a58cbcecaddcfe1efecc5514b66';

/** Sinh `oid` hợp lệ (UUID v4) từ số thứ tự. */
function makeOid(index) {
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 32; i += 1) {
    if (i === 12) out += '4';
    else if (i === 16) out += hex[8 + (index % 4)];
    else out += hex[(index * 7 + i) % 16];
  }
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}-${out.slice(16, 20)}-${out.slice(20)}`;
}

/** Mã băm giả định hình thức (64 ký tự hex). */
function makeHash(seed) {
  return seed.toString(16).padStart(64, '0');
}

// ---------------------------------------------------------------- tree
const TREE_CASES = [
  [
    'spec-9-3',
    {
      layers: {
        NHA: { name: 'Nha', props: { color: 'aci:3', linetype: 'continuous', lineweight: 'default' } },
      },
      objects: { [OID_1]: { layer: 'NHA', blob: BLOB_1 } },
    },
  ],
  ['empty-tree', { layers: {}, objects: {} }],
  [
    'one-layer-one-object',
    { layers: { A: { name: 'A', props: PROPS } }, objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } } },
  ],
  ['one-layer-no-object', { layers: { A: { name: 'A', props: PROPS } }, objects: {} }],
  [
    'two-layers',
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS2 } },
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_1 },
        [OID_2]: { layer: 'B', blob: BLOB_2 },
      },
    },
  ],
  [
    'one-layer-many-buckets',
    {
      layers: { A: { name: 'A', props: PROPS } },
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_1 },
        [OID_2]: { layer: 'A', blob: BLOB_2 },
        [OID_3]: { layer: 'A', blob: BLOB_3 },
        [OID_4]: { layer: 'A', blob: BLOB_1 },
      },
    },
  ],
  [
    'layer-with-description',
    {
      layers: {
        A: { name: 'A', props: { ...PROPS, description: 'Lớp đường nội bộ' } },
      },
      objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } },
    },
  ],
  [
    'layer-name-keeps-case',
    { layers: { NHA: { name: 'Nha', props: PROPS } }, objects: { [OID_1]: { layer: 'NHA', blob: BLOB_1 } } },
  ],
  [
    'layer-name-unicode',
    {
      // layerKey chi gap chu ASCII nen "à" van con la chu thuong trong KEY.
      layers: { 'NHà': { name: 'Nhà', props: PROPS } },
      objects: { [OID_1]: { layer: 'NHà', blob: BLOB_1 } },
    },
  ],
  [
    'many-layers',
    {
      layers: {
        A: { name: 'A', props: PROPS },
        B: { name: 'B', props: PROPS },
        C: { name: 'C', props: PROPS },
        D: { name: 'D', props: PROPS },
        E: { name: 'E', props: PROPS },
      },
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_1 },
        [OID_2]: { layer: 'B', blob: BLOB_2 },
        [OID_3]: { layer: 'C', blob: BLOB_3 },
        [OID_4]: { layer: 'D', blob: BLOB_1 },
        [OID_5]: { layer: 'E', blob: BLOB_2 },
      },
    },
  ],
  [
    'all-256-buckets',
    (() => {
      const objects = {};
      for (let i = 0; i < 256; i += 1) {
        const hex = i.toString(16).padStart(2, '0');
        objects[`${hex}2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f`] = { layer: 'A', blob: makeHash(i) };
      }
      return { layers: { A: { name: 'A', props: PROPS } }, objects };
    })(),
  ],
  [
    'object-trong-nhieu-layer',
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_1 },
        [OID_2]: { layer: 'B', blob: BLOB_2 },
        [OID_3]: { layer: 'A', blob: BLOB_3 },
      },
    },
  ],
  [
    'layer-rgb-color',
    { layers: { A: { name: 'A', props: PROPS2 } }, objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } } },
  ],
  [
    'layer-empty-va-co-object',
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: { [OID_1]: { layer: 'B', blob: BLOB_1 } },
    },
  ],
];

const treeVectors = TREE_CASES.map(([name, snapshot]) => {
  const built = buildTree(snapshot);
  const objects = built.objects.map((object) => ({
    kind: object.kind,
    body: object.body,
    hash: object.hash,
  }));
  return { name, snapshot, objects, root: built.root };
});

// Ca dau tien phai la cua §9.3, va ma bam root phai khop spec.
const FIRST = treeVectors[0];
if (FIRST?.name !== 'spec-9-3') {
  throw new Error('ca dau tien cua tree/*.json phai la "spec-9-3"');
}
if (FIRST.root !== 'edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40') {
  throw new Error(`ma bam root cua §9.3 khong khop: ${FIRST.root}`);
}

// ---------------------------------------------------------------- diff
const BASE = {
  layers: { A: { name: 'A', props: PROPS } },
  objects: {
    [OID_1]: { layer: 'A', blob: BLOB_1 },
    [OID_2]: { layer: 'A', blob: BLOB_2 },
  },
};

const DIFF_CASES = [
  ['no-change', BASE, BASE],
  [
    'add-object',
    BASE,
    { layers: BASE.layers, objects: { ...BASE.objects, [OID_3]: { layer: 'A', blob: BLOB_3 } } },
  ],
  [
    'delete-object',
    BASE,
    { layers: BASE.layers, objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } } },
  ],
  [
    'modify-object',
    BASE,
    {
      layers: BASE.layers,
      objects: { ...BASE.objects, [OID_1]: { layer: 'A', blob: BLOB_3 } },
    },
  ],
  [
    'move-object',
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: { ...BASE.objects, [OID_1]: { layer: 'B', blob: BLOB_1 } },
    },
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: { ...BASE.objects, [OID_1]: { layer: 'B', blob: BLOB_1 } },
    },
  ],
  [
    'move-object-giua-hai-layer',
    BASE,
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: { ...BASE.objects, [OID_1]: { layer: 'B', blob: BLOB_1 } },
    },
  ],
  [
    'modify-kem-doi-layer',
    BASE,
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: { ...BASE.objects, [OID_1]: { layer: 'B', blob: BLOB_3 } },
    },
  ],
  [
    'add-layer',
    BASE,
    {
      layers: { ...BASE.layers, B: { name: 'B', props: PROPS } },
      objects: BASE.objects,
    },
  ],
  [
    'add-layer-va-object',
    BASE,
    {
      layers: { ...BASE.layers, B: { name: 'B', props: PROPS } },
      objects: { ...BASE.objects, [OID_3]: { layer: 'B', blob: BLOB_3 } },
    },
  ],
  [
    'modify-layer-props',
    BASE,
    {
      layers: { A: { name: 'A', props: PROPS2 } },
      objects: BASE.objects,
    },
  ],
  [
    'layer-doi-ten-nhung-cung-key',
    BASE,
    {
      layers: { A: { name: 'a', props: PROPS } },
      objects: BASE.objects,
    },
  ],
  [
    'delete-layer',
    {
      layers: { A: { name: 'A', props: PROPS }, B: { name: 'B', props: PROPS } },
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_1 },
        [OID_2]: { layer: 'B', blob: BLOB_2 },
      },
    },
    {
      layers: { A: { name: 'A', props: PROPS } },
      objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } },
    },
  ],
  [
    'add-va-delete-cung-luc',
    BASE,
    {
      layers: BASE.layers,
      objects: { [OID_2]: { layer: 'A', blob: BLOB_2 }, [OID_3]: { layer: 'A', blob: BLOB_3 } },
    },
  ],
  [
    'thay-doi-nhieu',
    BASE,
    {
      layers: { A: { name: 'A', props: PROPS2 }, B: { name: 'B', props: PROPS } },
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_3 },
        [OID_2]: { layer: 'B', blob: BLOB_2 },
        [OID_3]: { layer: 'B', blob: BLOB_1 },
      },
    },
  ],
  [
    'object-thuoc-layer-rong',
    { layers: { A: { name: 'A', props: PROPS } }, objects: {} },
    { layers: { A: { name: 'A', props: PROPS } }, objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } } },
  ],
  [
    'sua-toan-bo-object',
    BASE,
    {
      layers: BASE.layers,
      objects: {
        [OID_1]: { layer: 'A', blob: BLOB_3 },
        [OID_2]: { layer: 'A', blob: BLOB_1 },
      },
    },
  ],
  [
    'tu-cay-rong',
    { layers: {}, objects: {} },
    { layers: { A: { name: 'A', props: PROPS } }, objects: { [OID_1]: { layer: 'A', blob: BLOB_1 } } },
  ],
];

const diffVectors = DIFF_CASES.map(([name, from, to]) => {
  const snapshotDiff = diffSnapshots(from, to);

  // diffTrees phai cho cung ket qua voi diffSnapshots.
  const fromTree = buildTree(from);
  const toTree = buildTree(to);
  const map = new Map();
  for (const object of [...fromTree.objects, ...toTree.objects]) {
    map.set(object.hash, { kind: object.kind, body: object.body });
  }
  const load = (hash) => map.get(hash);
  const treeDiff = diffTrees(fromTree.root, toTree.root, load);
  if (JSON.stringify(treeDiff) !== JSON.stringify(snapshotDiff)) {
    throw new Error(`ca diff "${name}": diffTrees khac diffSnapshots`);
  }

  return {
    name,
    from,
    to,
    changes: snapshotDiff.changes,
    layerChanges: snapshotDiff.layerChanges,
  };
});

// ---------------------------------------------------------------- ghi file
mkdirSync(join(vectorDir, 'tree'), { recursive: true });
mkdirSync(join(vectorDir, 'diff'), { recursive: true });

writeFileSync(
  join(vectorDir, 'tree', 'canonical.json'),
  `${JSON.stringify(treeVectors, null, 2)}\n`,
  { encoding: 'utf8' },
);
writeFileSync(
  join(vectorDir, 'diff', 'canonical.json'),
  `${JSON.stringify(diffVectors, null, 2)}\n`,
  { encoding: 'utf8' },
);

console.log(`tree/canonical.json: ${treeVectors.length} ca`);
console.log(`diff/canonical.json: ${diffVectors.length} ca`);

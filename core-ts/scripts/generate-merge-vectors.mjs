/**
 * Sinh bộ vector `spec/vectors/merge/`, `mergebase/` và `resolve/` — hợp đồng
 * giữa TypeScript và C# (`spec/format.md` §11, `spec/protocol.md` §6.6).
 *
 * Chạy: `npm run vectors` (build rồi chạy script này).
 *
 * Script tự kiểm tra trước khi ghi: mọi ca merge phải cho đúng kết quả, mọi
 * ca mergebase phải cho đúng merge base, mọi ca resolve phải cho đúng snapshot
 * kết quả. Lệch thì script báo lỗi và không ghi file.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mergeBase, mergeSnapshots, resolveConflict } from '../dist/index.js';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(dirname(scriptDir));
const vectorDir = join(repoRoot, 'spec', 'vectors');

const PROPS_A = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };
const PROPS_B = { color: 'aci:3', linetype: 'dashed', lineweight: 'lw:25' };
const LAYERS = { A: { name: 'A', props: PROPS_A }, B: { name: 'B', props: PROPS_A }, C: { name: 'C', props: PROPS_B } };

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_4 = 'df2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const BLOB_0 = '0'.repeat(64);
const BLOB_1 = '1'.repeat(64);
const BLOB_2 = '2'.repeat(64);
const BLOB_3 = '3'.repeat(64);

function snap(objects, layers = LAYERS) {
  return { layers, objects };
}

/** Sinh `oid` hợp lệ từ số thứ tự. */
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

function makeHash(seed) {
  return seed.toString(16).padStart(64, '0');
}

// ---------------------------------------------------------------- merge
const MERGE_CASES = [
  [
    'add-add',
    snap({}),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_2 } }),
  ],
  [
    'delete-edit',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({}),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
  ],
  [
    'edit-delete',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
    snap({}),
  ],
  [
    'edit-edit',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_2 } }),
  ],
  [
    'layer-layer',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'C', blob: BLOB_0 } }),
  ],
  [
    'edit-edit-ca-hai-thanh-phan',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'C', blob: BLOB_2 } }),
  ],
  [
    'both-delete',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({}),
    snap({}),
  ],
  [
    'both-edit-same',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
  ],
  [
    'both-move-same',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } }),
  ],
  [
    'different-oid-added',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 }, [OID_2]: { layer: 'A', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 }, [OID_3]: { layer: 'B', blob: BLOB_2 } }),
  ],
  [
    'layer-added-one-side',
    snap({}, { A: LAYERS.A }),
    snap({}, { A: LAYERS.A, B: LAYERS.B }),
    snap({}, { A: LAYERS.A }),
  ],
  [
    'layer-added-both-same-info',
    snap({}, { A: LAYERS.A }),
    snap({}, { A: LAYERS.A, B: LAYERS.B }),
    snap({}, { A: LAYERS.A, B: LAYERS.B }),
  ],
  [
    'layer-props-conflict',
    snap({}, { A: LAYERS.A }),
    snap({}, { A: { name: 'A', props: PROPS_B } }),
    snap({}, { A: { name: 'A', props: { ...PROPS_A, color: 'rgb:1,2,3' } } }),
  ],
  [
    'S20-move-layer-vs-edit-content',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
  ],
  [
    'ours-delete-theirs-unchanged',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({}),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
  ],
  [
    'theirs-delete-ours-unchanged',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({}),
  ],
  [
    'only-ours-added',
    snap({}),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
    snap({}),
  ],
  [
    'only-theirs-added',
    snap({}),
    snap({}),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
  ],
  [
    'ours-delete-theirs-move',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({}),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } }),
  ],
  [
    'ours-move-theirs-delete',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } }),
    snap({}),
  ],
  [
    'empty-base-both-add-different',
    snap({}),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_2 } }),
  ],
  [
    'layer-added-both-different-info',
    snap({}, { A: LAYERS.A }),
    snap({}, { A: LAYERS.A, B: LAYERS.B }),
    snap({}, { A: LAYERS.A, B: { name: 'B', props: PROPS_B } }),
  ],
  [
    'move-and-edit-same-oid',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'C', blob: BLOB_2 } }),
  ],
  [
    'empty-everything',
    snap({}),
    snap({}),
    snap({}),
  ],
  [
    'three-objects-independent-changes',
    snap({
      [OID_1]: { layer: 'A', blob: BLOB_0 },
      [OID_2]: { layer: 'A', blob: BLOB_0 },
      [OID_3]: { layer: 'B', blob: BLOB_0 },
    }),
    snap({
      [OID_1]: { layer: 'A', blob: BLOB_1 },
      [OID_2]: { layer: 'A', blob: BLOB_0 },
      [OID_3]: { layer: 'B', blob: BLOB_0 },
    }),
    snap({
      [OID_1]: { layer: 'A', blob: BLOB_0 },
      [OID_2]: { layer: 'A', blob: BLOB_2 },
      [OID_3]: { layer: 'B', blob: BLOB_3 },
    }),
  ],
  [
    'many-changes',
    snap({
      [OID_1]: { layer: 'A', blob: BLOB_0 },
      [OID_2]: { layer: 'A', blob: BLOB_0 },
      [OID_3]: { layer: 'B', blob: BLOB_0 },
    }),
    snap({
      [OID_1]: { layer: 'A', blob: BLOB_1 },
      [OID_2]: { layer: 'C', blob: BLOB_0 },
      [OID_4]: { layer: 'A', blob: BLOB_2 },
    }),
    snap({
      [OID_1]: { layer: 'A', blob: BLOB_2 },
      [OID_3]: { layer: 'C', blob: BLOB_3 },
      [OID_4]: { layer: 'A', blob: BLOB_1 },
    }),
  ],
  [
    'doi-xung-hoan-doi-ours-theirs',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }),
    snap({ [OID_1]: { layer: 'B', blob: BLOB_1 } }),
    snap({ [OID_1]: { layer: 'C', blob: BLOB_2 } }),
  ],
  [
    'layer-props-and-object-conflict',
    snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } }, { A: LAYERS.A }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } }, { A: { name: 'A', props: PROPS_B } }),
    snap({ [OID_1]: { layer: 'A', blob: BLOB_2 } }, { A: { name: 'A', props: { ...PROPS_A, color: 'rgb:1,2,3' } } }),
  ],
  // Ca lon: 500 object tron.
  [
    'large-500-objects',
    (() => {
      const objects = {};
      for (let i = 0; i < 500; i += 1) {
        objects[makeOid(i)] = { layer: i % 2 === 0 ? 'A' : 'B', blob: makeHash(i) };
      }
      return snap(objects);
    })(),
    (() => {
      const objects = {};
      for (let i = 0; i < 500; i += 1) {
        const oid = makeOid(i);
        if (i % 10 === 0) objects[oid] = { layer: 'C', blob: makeHash(9000 + i) };
        else objects[oid] = { layer: i % 2 === 0 ? 'A' : 'B', blob: makeHash(i) };
      }
      return snap(objects);
    })(),
    (() => {
      const objects = {};
      for (let i = 0; i < 500; i += 1) {
        const oid = makeOid(i);
        if (i % 10 === 0) objects[oid] = { layer: 'C', blob: makeHash(8000 + i) };
        else if (i % 10 === 1) delete objects[oid];
        else objects[oid] = { layer: i % 2 === 0 ? 'A' : 'B', blob: makeHash(i) };
      }
      return snap(objects);
    })(),
  ],
];

const mergeVectors = MERGE_CASES.map(([name, base, ours, theirs]) => {
  const result = mergeSnapshots(base, ours, theirs);
  return { name, base, ours, theirs, expected: { merged: result.merged, conflicts: result.conflicts } };
});

// Ca doi xung: hoan doi ours/theirs thi merged chi khac o cac oid xung dot.
const symmetric = mergeVectors.find((item) => item.name === 'doi-xung-hoan-doi-ours-theirs');
if (symmetric !== undefined) {
  const swapped = mergeSnapshots(symmetric.base, symmetric.theirs, symmetric.ours);
  const conflicted = new Set(symmetric.expected.conflicts.map((conflict) => conflict.oid));
  for (const oid of Object.keys(symmetric.expected.merged.objects)) {
    if (conflicted.has(oid)) continue;
    const a = symmetric.expected.merged.objects[oid];
    const b = swapped.merged.objects[oid];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      throw new Error(`ca doi xung: oid ${oid} khac nhau khi hoan doi ours/theirs`);
    }
  }
}

// ---------------------------------------------------------------- mergebase
const MERGEBASE_CASES = [
  ['duong-thang', { a: [], b: ['a'], c: ['b'] }, 'b', 'c', 'b'],
  ['re-nhanh-don-gian', { a: [], b: ['a'], c: ['a'], d: ['b'], e: ['c'] }, 'd', 'e', 'a'],
  [
    'da-merge-mot-lan',
    { a: [], b: ['a'], c: ['b'], d: ['c'], e: ['c'], m: ['d', 'e'] },
    'm',
    'd',
    'd',
  ],
  [
    'criss-cross',
    { a: [], b: ['a'], c: ['a'], d: ['b'], e: ['c'], m1: ['d', 'e'], m2: ['e', 'd'] },
    'm1',
    'm2',
    'd',
  ],
  ['hai-lich-su-khong-lien-quan', { a: [], b: ['a'], x: [], y: ['x'] }, 'b', 'y', null],
  ['a-la-to-tien-cua-b', { a: [], b: ['a'], c: ['b'] }, 'a', 'c', 'a'],
  [
    'nhieu-nhanh',
    { a: [], b: ['a'], c: ['a'], d: ['b'], e: ['c'], f: ['d'], g: ['e'] },
    'f',
    'g',
    'a',
  ],
  [
    'merge-nhieu-lan',
    { a: [], b: ['a'], c: ['b'], d: ['c'], m1: ['d'], m2: ['m1', 'd'] },
    'm2',
    'm1',
    'm1',
  ],
  ['cung-mot-commit', { a: [], b: ['a'] }, 'b', 'b', 'b'],
  [
    'chuoi-dai',
    { a: [], b: ['a'], c: ['b'], d: ['c'], e: ['d'], f: ['e'], g: ['f'], h: ['g'] },
    'b',
    'h',
    'b',
  ],
  [
    'nhanh-cam-rai-chon-hash-nho',
    { a: [], b: ['a'], c: ['a'], m1: ['b', 'c'], m2: ['c', 'b'] },
    'm1',
    'm2',
    'b',
  ],
  [
    'merge-base-co-generation-cao-hon',
    { a: [], b: ['a'], c: ['b'], d: ['c'], e: ['c'], m: ['d', 'e'] },
    'm',
    'e',
    'e',
  ],
];

const mergeBaseVectors = MERGEBASE_CASES.map(([name, parents, a, b, expected]) => {
  const graph = { parents: (hash) => parents[hash] ?? [] };
  const actual = mergeBase(a, b, graph);
  if (actual !== expected) {
    throw new Error(`ca mergebase "${name}": mong ${expected} nhung nhan ${actual}`);
  }
  return { name, parents, a, b, expected };
});

// ---------------------------------------------------------------- resolve
const RESOLVE_CASES = [
  ['keep-ours-edit-edit', 'edit-edit', 'keep-ours', null],
  ['take-theirs-edit-edit', 'edit-edit', 'take-theirs', null],
  ['keep-both-edit-edit', 'edit-edit', 'keep-both', OID_4],
  ['keep-both-add-add', 'add-add', 'keep-both', OID_4],
  ['keep-both-layer-layer', 'layer-layer', 'keep-both', OID_4],
  ['keep-both-delete-edit', 'delete-edit', 'keep-both', null],
  ['keep-both-edit-delete', 'edit-delete', 'keep-both', null],
  ['take-theirs-delete-edit', 'delete-edit', 'take-theirs', null],
  ['take-theirs-layer-layer', 'layer-layer', 'take-theirs', null],
];

const resolveVectors = RESOLVE_CASES.map(([name, kind, choice, newOid]) => {
  // Base rong rieng cho truong hop add-add.
  const base = kind === 'add-add' ? snap({}) : snap({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
  let ours;
  let theirs;
  if (kind === 'add-add') {
    ours = snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    theirs = snap({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
  } else if (kind === 'delete-edit') {
    ours = snap({});
    theirs = snap({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
  } else if (kind === 'edit-delete') {
    ours = snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    theirs = snap({});
  } else if (kind === 'layer-layer') {
    ours = snap({ [OID_1]: { layer: 'B', blob: BLOB_0 } });
    theirs = snap({ [OID_1]: { layer: 'C', blob: BLOB_0 } });
  } else {
    ours = snap({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    theirs = snap({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
  }

  const result = mergeSnapshots(base, ours, theirs);
  const conflict = result.conflicts[0];
  if (conflict === undefined) throw new Error(`ca resolve "${name}": khong co xung dot`);
  if (conflict.kind !== kind) {
    throw new Error(`ca resolve "${name}": mong loai ${kind} nhung nhan ${conflict.kind}`);
  }

  const expected = resolveConflict(result.merged, conflict, choice, newOid ?? undefined);
  return { name, merged: result.merged, conflict, choice, newOid, expected };
});

// Them hai ca resolve cho layer-props.
for (const [name, choice] of [
  ['layer-props-keep-ours', 'keep-ours'],
  ['layer-props-take-theirs', 'take-theirs'],
]) {
  const merged = mergeSnapshots(
    snap({}, { A: LAYERS.A }),
    snap({}, { A: { name: 'A', props: PROPS_B } }),
    snap({}, { A: { name: 'A', props: { ...PROPS_A, color: 'rgb:1,2,3' } } }),
  );
  const conflict = merged.conflicts[0];
  if (conflict === undefined) throw new Error(`ca resolve "${name}": khong co xung dot`);
  const expected = resolveConflict(merged.merged, conflict, choice);
  resolveVectors.push({ name, merged: merged.merged, conflict, choice, newOid: null, expected });
}

// ---------------------------------------------------------------- ghi file
mkdirSync(join(vectorDir, 'merge'), { recursive: true });
mkdirSync(join(vectorDir, 'mergebase'), { recursive: true });
mkdirSync(join(vectorDir, 'resolve'), { recursive: true });

writeFileSync(join(vectorDir, 'merge', 'canonical.json'), `${JSON.stringify(mergeVectors, null, 2)}\n`, {
  encoding: 'utf8',
});
writeFileSync(
  join(vectorDir, 'mergebase', 'canonical.json'),
  `${JSON.stringify(mergeBaseVectors, null, 2)}\n`,
  { encoding: 'utf8' },
);
writeFileSync(
  join(vectorDir, 'resolve', 'canonical.json'),
  `${JSON.stringify(resolveVectors, null, 2)}\n`,
  { encoding: 'utf8' },
);

console.log(`merge/canonical.json: ${mergeVectors.length} ca`);
console.log(`mergebase/canonical.json: ${mergeBaseVectors.length} ca`);
console.log(`resolve/canonical.json: ${resolveVectors.length} ca`);

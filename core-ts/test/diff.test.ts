import { describe, expect, it } from 'vitest';

import {
  buildTree,
  diffSnapshots,
  diffTrees,
  flatten,
  type LoadedObject,
  type ObjectLoader,
  type Snapshot,
} from '../src/index.js';

const BLOB_A = 'a'.repeat(64);
const BLOB_B = 'b'.repeat(64);
const BLOB_C = 'c'.repeat(64);

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const LAYER_A = { name: 'A', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' } };
const LAYER_B = { name: 'B', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' } };

interface Store {
  readonly load: ObjectLoader;
  readonly loads: string[];
}

function makeStore(objects: ReadonlyArray<{ hash: string; kind: 'tree' | 'blob'; body: string }>): Store {
  const map = new Map<string, LoadedObject>();
  for (const object of objects) {
    map.set(object.hash, { kind: object.kind, body: object.body });
  }
  const loads: string[] = [];
  const load: ObjectLoader = (hash) => {
    loads.push(hash);
    return map.get(hash);
  };
  return { load, loads };
}

/** Sinh số ngẫu nhiên có seed cố định (mulberry32). */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeOid(random: () => number): string {
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 32; i += 1) {
    if (i === 12) out += '4';
    else if (i === 16) out += hex[8 + Math.floor(random() * 4)];
    else out += hex[Math.floor(random() * 16)];
  }
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}-${out.slice(16, 20)}-${out.slice(20)}`;
}

function makeHash(seed: number): string {
  return seed.toString(16).padStart(64, '0');
}

describe('diffSnapshots (spec/protocol.md §7)', () => {
  const base: Snapshot = {
    layers: { A: LAYER_A },
    objects: {
      [OID_1]: { layer: 'A', blob: BLOB_A },
      [OID_2]: { layer: 'A', blob: BLOB_B },
    },
  };

  it('khong doi gi: khong co thay doi', () => {
    const diff = diffSnapshots(base, base);
    expect(diff.changes).toEqual([]);
    expect(diff.layerChanges).toEqual([]);
  });

  it('add', () => {
    const to: Snapshot = {
      layers: base.layers,
      objects: { ...base.objects, [OID_3]: { layer: 'A', blob: BLOB_C } },
    };
    expect(diffSnapshots(base, to).changes).toEqual([
      {
        oid: OID_3,
        change: 'add',
        oldLayer: null,
        newLayer: 'A',
        oldBlob: null,
        newBlob: BLOB_C,
      },
    ]);
  });

  it('delete', () => {
    const to: Snapshot = { layers: base.layers, objects: { [OID_1]: base.objects[OID_1]! } };
    expect(diffSnapshots(base, to).changes).toEqual([
      {
        oid: OID_2,
        change: 'delete',
        oldLayer: 'A',
        newLayer: null,
        oldBlob: BLOB_B,
        newBlob: null,
      },
    ]);
  });

  it('modify', () => {
    const to: Snapshot = {
      layers: base.layers,
      objects: { ...base.objects, [OID_1]: { layer: 'A', blob: BLOB_C } },
    };
    expect(diffSnapshots(base, to).changes).toEqual([
      {
        oid: OID_1,
        change: 'modify',
        oldLayer: 'A',
        newLayer: 'A',
        oldBlob: BLOB_A,
        newBlob: BLOB_C,
      },
    ]);
  });

  it('move', () => {
    const to: Snapshot = {
      layers: { ...base.layers, B: LAYER_B },
      objects: { ...base.objects, [OID_1]: { layer: 'B', blob: BLOB_A } },
    };
    expect(diffSnapshots(base, to).changes).toEqual([
      {
        oid: OID_1,
        change: 'move',
        oldLayer: 'A',
        newLayer: 'B',
        oldBlob: BLOB_A,
        newBlob: BLOB_A,
      },
    ]);
  });

  it('modify kem doi layer van la modify', () => {
    const to: Snapshot = {
      layers: { ...base.layers, B: LAYER_B },
      objects: { ...base.objects, [OID_1]: { layer: 'B', blob: BLOB_C } },
    };
    expect(diffSnapshots(base, to).changes).toEqual([
      {
        oid: OID_1,
        change: 'modify',
        oldLayer: 'A',
        newLayer: 'B',
        oldBlob: BLOB_A,
        newBlob: BLOB_C,
      },
    ]);
  });

  it('layer moi', () => {
    const to: Snapshot = {
      layers: { ...base.layers, B: LAYER_B },
      objects: base.objects,
    };
    expect(diffSnapshots(base, to).layerChanges).toEqual([
      { layer: 'B', change: 'add', old: null, new: LAYER_B },
    ]);
  });

  it('layer doi thuoc tinh', () => {
    const to: Snapshot = {
      layers: { A: { ...LAYER_A, props: { ...LAYER_A.props, color: 'aci:5' } } },
      objects: base.objects,
    };
    expect(diffSnapshots(base, to).layerChanges).toEqual([
      {
        layer: 'A',
        change: 'modify',
        old: LAYER_A,
        new: { name: 'A', props: { ...LAYER_A.props, color: 'aci:5' } },
      },
    ]);
  });

  it('changes sap theo oid, layerChanges theo KEY', () => {
    const to: Snapshot = {
      layers: { ...base.layers, B: LAYER_B },
      objects: {
        [OID_1]: { layer: 'B', blob: BLOB_C },
        [OID_2]: { layer: 'B', blob: BLOB_B },
        [OID_3]: { layer: 'B', blob: BLOB_C },
      },
    };
    const diff = diffSnapshots(base, to);
    expect(diff.changes.map((change) => change.oid)).toEqual([OID_1, OID_2, OID_3]);
    expect(diff.layerChanges.map((change) => change.layer)).toEqual(['B']);
  });
});

describe('diffTrees (spec/protocol.md §7, tang dan)', () => {
  function storeFor(snapshots: ReadonlyArray<Snapshot>): Store {
    const objects: Array<{ hash: string; kind: 'tree' | 'blob'; body: string }> = [];
    for (const snapshot of snapshots) {
      objects.push(...buildTree(snapshot).objects);
    }
    return makeStore(objects);
  }

  it('cay rong: moi thu la add', () => {
    const snapshot: Snapshot = { layers: { A: LAYER_A }, objects: { [OID_1]: { layer: 'A', blob: BLOB_A } } };
    const built = buildTree(snapshot);
    const store = storeFor([snapshot]);
    const diff = diffTrees(null, built.root, store.load);
    expect(diff.changes).toHaveLength(1);
    expect(diff.changes[0]?.change).toBe('add');
    expect(diff.layerChanges).toHaveLength(1);
    expect(diff.layerChanges[0]?.change).toBe('add');
  });

  it('trung voi diffSnapshots tren cac thay doi', () => {
    const before: Snapshot = {
      layers: { A: LAYER_A },
      objects: { [OID_1]: { layer: 'A', blob: BLOB_A }, [OID_2]: { layer: 'A', blob: BLOB_B } },
    };
    const after: Snapshot = {
      layers: { A: LAYER_A, B: LAYER_B },
      objects: { [OID_1]: { layer: 'B', blob: BLOB_C }, [OID_3]: { layer: 'A', blob: BLOB_A } },
    };
    const builtBefore = buildTree(before);
    const builtAfter = buildTree(after);
    const store = storeFor([before, after]);
    expect(diffTrees(builtBefore.root, builtAfter.root, store.load)).toEqual(
      diffSnapshots(before, after),
    );
  });

  it('trung voi diffSnapshots tren 100 cap ngau nhien co seed', () => {
    const random = makeRandom(20261022);
    for (let round = 0; round < 100; round += 1) {
      const before = randomSnapshot(random, round);
      const after = randomSnapshot(random, round + 1000);
      const builtBefore = buildTree(before);
      const builtAfter = buildTree(after);
      const store = storeFor([before, after]);
      expect(diffTrees(builtBefore.root, builtAfter.root, store.load)).toEqual(
        diffSnapshots(before, after),
      );
    }
  });

  it('sua 1 object trong cay 10.000 object chi nap vai object', () => {
    const random = makeRandom(99);
    const before = bigSnapshot(random, 10000, 20);
    const afterObjects: Record<string, { layer: string; blob: string }> = { ...before.objects };
    const after: Snapshot = { layers: before.layers, objects: afterObjects };
    const oids = Object.keys(afterObjects);
    const first = oids[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    // doi noi dung cua mot object
    afterObjects[first] = { layer: afterObjects[first]?.layer ?? 'L0', blob: 'f'.repeat(64) };

    const builtBefore = buildTree(before);
    const builtAfter = buildTree(after);
    const store = storeFor([before, after]);

    const diff = diffTrees(builtBefore.root, builtAfter.root, store.load);
    expect(diff.changes).toHaveLength(1);
    expect(diff.changes[0]?.change).toBe('modify');

    // "3 + so layer": 3 la root + layer tree doi + bucket doi.
    expect(store.loads.length).toBeLessThanOrEqual(3 + 20);
    // Va khong phu thuoc so object.
    expect(store.loads.length).toBeLessThan(30);
  });
});

function randomSnapshot(random: () => number, salt: number): Snapshot {
  const layers: Record<string, { name: string; props: { color: string; linetype: string; lineweight: string } }> = {};
  const layerCount = 1 + Math.floor(random() * 4);
  for (let i = 0; i < layerCount; i += 1) {
    const name = `L${i}`;
    layers[name.toUpperCase()] = {
      name,
      props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' },
    };
  }
  const objects: Record<string, { layer: string; blob: string }> = {};
  const layerKeys = Object.keys(layers);
  const objectCount = Math.floor(random() * 12);
  for (let i = 0; i < objectCount; i += 1) {
    const oid = makeOid(random);
    const layer = layerKeys[Math.floor(random() * layerKeys.length)];
    if (layer === undefined) continue;
    objects[oid] = { layer, blob: makeHash(salt + i) };
  }
  return { layers, objects };
}

function bigSnapshot(random: () => number, objectCount: number, layerCount: number): Snapshot {
  const layers: Record<string, { name: string; props: { color: string; linetype: string; lineweight: string } }> = {};
  for (let i = 0; i < layerCount; i += 1) {
    const name = `L${i}`;
    layers[name.toUpperCase()] = {
      name,
      props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' },
    };
  }
  const objects: Record<string, { layer: string; blob: string }> = {};
  const layerKeys = Object.keys(layers);
  for (let i = 0; i < objectCount; i += 1) {
    const oid = makeOid(random);
    const layer = layerKeys[i % layerKeys.length];
    if (layer === undefined) continue;
    objects[oid] = { layer, blob: makeHash(i) };
  }
  return { layers, objects };
}

// Bien dich giup kiem tra flatten + diffTrees cung ra ket qua nhu nhau.
export function flattenForTest(root: string, load: ObjectLoader): Snapshot {
  return flatten(root, load);
}

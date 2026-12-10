import { describe, expect, it } from 'vitest';

import {
  CoreError,
  buildTree,
  canonicalize,
  flatten,
  hashObject,
  type LoadedObject,
  type ObjectLoader,
  type Snapshot,
  validateSnapshot,
  validateTree,
  checkInvariantsIncremental,
} from '../src/index.js';

/** Mã băm blob E1 của `spec/format.md` §9.2. */
const E1_BLOB = 'ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51';
const E1_OID = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

/** Snapshot của `spec/format.md` §9.3. */
const SNAPSHOT_93: Snapshot = {
  layers: {
    NHA: {
      name: 'Nha',
      props: { color: 'aci:3', linetype: 'continuous', lineweight: 'default' },
    },
  },
  objects: {
    [E1_OID]: { layer: 'NHA', blob: E1_BLOB },
  },
};

interface Store {
  readonly load: ObjectLoader;
  readonly loads: string[];
  readonly map: Map<string, LoadedObject>;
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
  return { load, loads, map };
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

/** Sinh `oid` hợp lệ (UUID v4). */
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

/** Sinh snapshot ngẫu nhiên có seed cố định. */
function makeRandomSnapshot(
  random: () => number,
  objectCount: number,
  layerCount: number,
): Snapshot {
  const layers: Record<string, { name: string; props: { color: string; linetype: string; lineweight: string } }> = {};
  for (let i = 0; i < layerCount; i += 1) {
    const name = `L${i}`;
    const key = name.toUpperCase();
    layers[key] = {
      name,
      props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' },
    };
  }

  const objects: Record<string, { layer: string; blob: string }> = {};
  const layerKeys = Object.keys(layers);
  for (let i = 0; i < objectCount; i += 1) {
    const oid = makeOid(random);
    const layer = layerKeys[Math.floor(random() * layerKeys.length)];
    if (layer === undefined) continue;
    objects[oid] = { layer, blob: makeHash(i) };
  }

  return { layers, objects };
}

describe('buildTree (spec/format.md §7)', () => {
  it('snapshot §9.3 cho ra dung ma bam root, layer tree va bucket', () => {
    const result = buildTree(SNAPSHOT_93);
    expect(result.root).toBe('edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40');
    expect(result.objects.map((object) => object.hash)).toEqual([
      'd99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2',
      '3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa',
      'edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40',
    ]);
  });

  it('than cac object khop spec §9.3', () => {
    const result = buildTree(SNAPSHOT_93);
    expect(result.objects[0]?.body).toBe(
      '{"objects":[["3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f","ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51"]],"t":"bucket","v":1}',
    );
    expect(result.objects[1]?.body).toBe(
      '{"buckets":[["3f","d99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2"]],"name":"Nha","props":{"color":"aci:3","linetype":"continuous","lineweight":"default"},"t":"layer","v":1}',
    );
    expect(result.objects[2]?.body).toBe(
      '{"layers":[["NHA","3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa"]],"t":"root","v":1}',
    );
  });

  it('cay rong (repo moi) co layers rong', () => {
    const result = buildTree({ layers: {}, objects: {} });
    expect(result.objects).toHaveLength(1);
    expect(result.objects[0]?.body).toBe('{"layers":[],"t":"root","v":1}');
  });

  it('khong phu thuoc thu tu khoa trong object', () => {
    const a = buildTree(SNAPSHOT_93);
    const b = buildTree({
      layers: { NHA: SNAPSHOT_93.layers.NHA as never },
      objects: { [E1_OID]: { layer: 'NHA', blob: E1_BLOB } },
    });
    expect(b.root).toBe(a.root);
  });

  it('layer rong duoc phep (buckets rong)', () => {
    const result = buildTree({
      layers: {
        NHA: { name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' } },
      },
      objects: {},
    });
    expect(result.objects[0]?.body).toBe(
      '{"buckets":[],"name":"Nha","props":{"color":"aci:7","linetype":"continuous","lineweight":"default"},"t":"layer","v":1}',
    );
  });
});

describe('validateSnapshot', () => {
  it('tu choi khoa layer khong bang layerKey(ten)', () => {
    try {
      validateSnapshot({
        layers: { nha: { name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' } } },
        objects: {},
      });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('invalid_snapshot');
    }
  });

  it('tu choi object o layer khong ton tai', () => {
    try {
      validateSnapshot({
        layers: {},
        objects: { [E1_OID]: { layer: 'NHA', blob: E1_BLOB } },
      });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('invalid_snapshot');
    }
  });

  it('tu choi oid khong hop le', () => {
    try {
      validateSnapshot({ layers: {}, objects: { 'khong-phai-oid': { layer: 'X', blob: E1_BLOB } } });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('invalid_snapshot');
    }
  });
});

describe('flatten (spec/format.md §7.5)', () => {
  it('flatten(buildTree(s)) = s', () => {
    const result = buildTree(SNAPSHOT_93);
    const store = makeStore([...result.objects]);
    const back = flatten(result.root, store.load);
    expect(back).toEqual(SNAPSHOT_93);
  });

  it('vong kin tren snapshot ngau nhien co seed co dinh', () => {
    const random = makeRandom(20261022);
    const snapshot = makeRandomSnapshot(random, 250, 12);
    const result = buildTree(snapshot);
    const store = makeStore([...result.objects]);
    const back = flatten(result.root, store.load);
    expect(back).toEqual(snapshot);
  });

  it('oid phan bo ca 256 bucket', () => {
    const random = makeRandom(7);
    const snapshot = makeRandomSnapshot(random, 2000, 5);
    const buckets = new Set(Object.keys(snapshot.objects).map((oid) => oid.slice(0, 2)));
    expect(buckets.size).toBe(256);
  });

  it('thi thieu object thi nem loi missing_reference', () => {
    const result = buildTree(SNAPSHOT_93);
    const store = makeStore([]);
    try {
      flatten(result.root, store.load);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
      expect((error as CoreError).details.reason).toBe('missing_reference');
    }
  });
});

describe('validateTree (spec/format.md §7.4)', () => {
  it('cay dung thi khong nem loi', () => {
    const result = buildTree(SNAPSHOT_93);
    const store = makeStore([
      ...result.objects,
      { hash: E1_BLOB, kind: 'blob', body: '{}' },
    ]);
    expect(() => validateTree(result.root, store.load)).not.toThrow();
  });

  it('bat bien 1: oid o hai layer', () => {
    const bucketBody = canonicalize({ objects: [[E1_OID, E1_BLOB]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerA = canonicalize({ buckets: [['3f', bucketHash]], name: 'A', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const layerB = canonicalize({ buckets: [['3f', bucketHash]], name: 'B', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const rootBody = canonicalize({ layers: [['A', hashObject('tree', layerA)], ['B', hashObject('tree', layerB)]], t: 'root', v: 1 });
    const store = makeStore([
      { hash: hashObject('tree', bucketBody), kind: 'tree', body: bucketBody },
      { hash: hashObject('tree', layerA), kind: 'tree', body: layerA },
      { hash: hashObject('tree', layerB), kind: 'tree', body: layerB },
      { hash: hashObject('tree', rootBody), kind: 'tree', body: rootBody },
      { hash: E1_BLOB, kind: 'blob', body: '{}' },
    ]);
    try {
      validateTree(hashObject('tree', rootBody), store.load);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
      expect((error as CoreError).details.reason).toBe('tree_invariant');
    }
  });

  it('bat bien 2: bucket cua oid sai', () => {
    const bucketBody = canonicalize({ objects: [[E1_OID, E1_BLOB]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({ buckets: [['aa', bucketHash]], name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const rootBody = canonicalize({ layers: [['NHA', hashObject('tree', layerBody)]], t: 'root', v: 1 });
    const store = makeStore([
      { hash: bucketHash, kind: 'tree', body: bucketBody },
      { hash: hashObject('tree', layerBody), kind: 'tree', body: layerBody },
      { hash: hashObject('tree', rootBody), kind: 'tree', body: rootBody },
      { hash: E1_BLOB, kind: 'blob', body: '{}' },
    ]);
    expect(() => validateTree(hashObject('tree', rootBody), store.load)).toThrow(CoreError);
  });

  it('bat bien 3: danh sach khong sap xep', () => {
    const oid2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
    const bucketBody = canonicalize({ objects: [[oid2, E1_BLOB], [E1_OID, E1_BLOB]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({ buckets: [['3f', bucketHash]], name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const rootBody = canonicalize({ layers: [['NHA', hashObject('tree', layerBody)]], t: 'root', v: 1 });
    const store = makeStore([
      { hash: bucketHash, kind: 'tree', body: bucketBody },
      { hash: hashObject('tree', layerBody), kind: 'tree', body: layerBody },
      { hash: hashObject('tree', rootBody), kind: 'tree', body: rootBody },
      { hash: E1_BLOB, kind: 'blob', body: '{}' },
    ]);
    expect(() => validateTree(hashObject('tree', rootBody), store.load)).toThrow(CoreError);
  });

  it('bat bien 4: bucket rong', () => {
    const bucketBody = canonicalize({ objects: [], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({ buckets: [['3f', bucketHash]], name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const rootBody = canonicalize({ layers: [['NHA', hashObject('tree', layerBody)]], t: 'root', v: 1 });
    const store = makeStore([
      { hash: bucketHash, kind: 'tree', body: bucketBody },
      { hash: hashObject('tree', layerBody), kind: 'tree', body: layerBody },
      { hash: hashObject('tree', rootBody), kind: 'tree', body: rootBody },
    ]);
    expect(() => validateTree(hashObject('tree', rootBody), store.load)).toThrow(CoreError);
  });

  it('bat bien 5: tham chieu bucket tro toi tree chua blob', () => {
    const bucketBody = canonicalize({ objects: [[E1_OID, E1_BLOB]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({ buckets: [['3f', bucketHash]], name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const rootBody = canonicalize({ layers: [['NHA', hashObject('tree', layerBody)]], t: 'root', v: 1 });
    const store = makeStore([
      { hash: bucketHash, kind: 'tree', body: bucketBody },
      { hash: hashObject('tree', layerBody), kind: 'tree', body: layerBody },
      { hash: hashObject('tree', rootBody), kind: 'tree', body: rootBody },
      { hash: E1_BLOB, kind: 'tree', body: '{}' },
    ]);
    try {
      validateTree(hashObject('tree', rootBody), store.load);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).details.reason).toBe('bad_reference_kind');
    }
  });

  it('bat bien 6: KEY khong khop ten layer', () => {
    const bucketBody = canonicalize({ objects: [[E1_OID, E1_BLOB]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({ buckets: [['3f', bucketHash]], name: 'Nha', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' }, t: 'layer', v: 1 });
    const rootBody = canonicalize({ layers: [['NHB', hashObject('tree', layerBody)]], t: 'root', v: 1 });
    const store = makeStore([
      { hash: bucketHash, kind: 'tree', body: bucketBody },
      { hash: hashObject('tree', layerBody), kind: 'tree', body: layerBody },
      { hash: hashObject('tree', rootBody), kind: 'tree', body: rootBody },
      { hash: E1_BLOB, kind: 'blob', body: '{}' },
    ]);
    expect(() => validateTree(hashObject('tree', rootBody), store.load)).toThrow(CoreError);
  });
});

describe('checkInvariantsIncremental (spec/protocol.md §3 buoc 6c)', () => {
  it('commit goc quet toan bo cay', () => {
    const result = buildTree(SNAPSHOT_93);
    const store = makeStore([...result.objects, { hash: E1_BLOB, kind: 'blob', body: '{}' }]);
    expect(() => checkInvariantsIncremental(null, result.root, store.load)).not.toThrow();
  });

  it('cay khong doi thi khong nem loi', () => {
    const result = buildTree(SNAPSHOT_93);
    const store = makeStore([...result.objects, { hash: E1_BLOB, kind: 'blob', body: '{}' }]);
    expect(() => checkInvariantsIncremental(result.root, result.root, store.load)).not.toThrow();
  });

  it('them mot object moi thi khong nem loi', () => {
    const before = buildTree(SNAPSHOT_93);
    const oid2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
    const after = buildTree({
      layers: SNAPSHOT_93.layers,
      objects: {
        [E1_OID]: { layer: 'NHA', blob: E1_BLOB },
        [oid2]: { layer: 'NHA', blob: 'b'.repeat(64) },
      },
    });
    const store = makeStore([...before.objects, ...after.objects, { hash: E1_BLOB, kind: 'blob', body: '{}' }]);
    expect(() => checkInvariantsIncremental(before.root, after.root, store.load)).not.toThrow();
  });
});
